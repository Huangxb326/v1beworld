"""Shape a scene where the elevation data is too coarse or the map is missing something (used by terrain.py --shape).

Elevation data at 10-30 m smooths a waterfall into a ramp, and a creek mapped only as a line has no width. A shape file
fixes that on terrain.py's own grid, so nothing is resampled and the water levels stay exact.

    {
      "add": [                                         # map features the map lacks (drawn as illustrative)
        {"kind": "water", "line": "way/331523841", "width": 7},
        {"kind": "wood", "area": [[36.2551, -112.6990], [36.2556, -112.6984], [36.2549, -112.6979]]}
      ],
      "falls": [                                       # a falls the data has smoothed away
        {"at": "node/602137131", "lip": "way/637891860", "pool": "way/47265071", "drop": 28}
      ],
      "level": [                                       # still water that must lie flat (a pool joined to a river)
        {"area": "way/47265071", "z": "low"}
      ]
    }

References: "way/<id>" or "node/<id>" from the OpenStreetMap extract (osm.json), or a list of [lat, lon] points (a line;
an area when it is given as "area"). See references/nature.md ("Shaping the ground") for every option.
"""
import json, math
import numpy as np
from scipy import ndimage
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

KINDS = ('water', 'wood', 'scrub', 'grass', 'scree', 'rock', 'sand', 'wetland', 'glacier')


def smooth01(t):
    t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)


class Shaper:
    def __init__(self, path, osm, xy):
        self.spec = json.load(open(path, encoding='utf-8'))
        unknown = set(self.spec) - {'add', 'falls', 'level', 'note', 'notes'}
        if unknown: raise SystemExit(f'shape file: unknown keys {sorted(unknown)} (use add, falls, level)')
        self.el = {f"{e['type']}/{e['id']}": e for e in osm.get('elements', [])}
        self.xy = xy

    # ---- references
    def geom(self, ref, area=False):
        if isinstance(ref, str):
            e = self.el.get(ref)
            if e is None: raise SystemExit(f'shape file: {ref} is not in osm.json (fetch it first, or give [lat, lon] points)')
            if e['type'] == 'node': return Point(self.xy(e['lat'], e['lon']))
            if e['type'] == 'way':
                c = [self.xy(p['lat'], p['lon']) for p in e.get('geometry', [])]
                return Polygon(c).buffer(0) if area else LineString(c)
            raise SystemExit(f'shape file: {ref}: use a way or a node (or [lat, lon] points)')
        c = [self.xy(p[0], p[1]) for p in ref]
        if len(c) == 1: return Point(c[0])
        return Polygon(c).buffer(0) if area else LineString(c)

    def tag(self, ref, key):
        e = self.el.get(ref) if isinstance(ref, str) else None
        return ((e or {}).get('tags') or {}).get(key)

    # ---- features added to the map
    def add_features(self, areas):
        added = []
        for k, it in enumerate(self.spec.get('add', [])):
            kind = it.get('kind')
            if kind not in KINDS: raise SystemExit(f'shape file: add[{k}]: kind must be one of {KINDS}')
            if 'line' in it:
                w = float(it.get('width') or 0)
                if w <= 0: raise SystemExit(f'shape file: add[{k}]: a line needs a width in metres')
                g = self.geom(it['line']).buffer(w / 2, cap_style=2 if it.get('square_ends', True) else 1)
            elif 'area' in it: g = self.geom(it['area'], area=True)
            else: raise SystemExit(f'shape file: add[{k}]: give "area" or "line" (+ "width")')
            if g.is_empty: continue
            areas[kind].append(g); added.append(kind)
        return added

    # ---- heights
    def shape(self, Z, idx, d, raster, water_mask, flow_lines):
        """Z: the padded height grid (row j at y = idx[j], column i at x = idx[i]); raster(geom) -> bool mask on it;
        water_mask: bool mask of water cells; flow_lines: river and stream centrelines (shapely). Returns the ops done."""
        Z0 = Z.copy(); XX, YY = np.meshgrid(idx, idx); done = []
        for k, f in enumerate(self.spec.get('falls', [])):
            done.append(self.falls(k, f, Z, Z0, XX, YY, d, raster, water_mask, flow_lines))
        for k, lv in enumerate(self.spec.get('level', [])):
            g = self.geom(lv['area'], area=True); m = raster(g)
            if not m.any(): raise SystemExit(f'shape file: level[{k}] covers no cell of the plot')
            z = lv.get('z', 'low')
            if z == 'low':                                     # the ground just outside it: data often puts a bump on a pool
                ring = raster(g.buffer(20)) & ~raster(g.buffer(2))
                z = float(np.percentile(Z0[ring], 8)) if ring.any() else float(np.percentile(Z0[m], 10))
            elif z == 'median': z = float(np.median(Z0[m]))
            Z[m] = float(z); done.append(f'level {lv["area"] if isinstance(lv["area"], str) else "area"} at {float(z):.1f} m')
        return done

    def falls(self, k, f, Z, Z0, XX, YY, d, raster, water, flow_lines):
        name = f'falls[{k}]'
        if 'at' not in f: raise SystemExit(f'shape file: {name} needs "at" (the falls node or a [lat, lon] point)')
        F = self.geom(f['at']); F = F if F.geom_type == 'Point' else F.centroid
        drop = f.get('drop')
        if drop is None and isinstance(f['at'], str):
            h = (self.tag(f['at'], 'height') or '').replace('m', '').strip()
            try: drop = float(h)
            except ValueError: drop = None
        if drop is None: raise SystemExit(f'shape file: {name}: give "drop" in metres (the node has no height tag)')
        drop = float(drop); reach = float(f.get('reach', 30)); rim = float(f.get('rim', 0)); foot = float(f.get('foot', 24))
        pool = self.geom(f['pool'], area=True) if f.get('pool') else None
        # the river through the falls: its centreline nearest the node
        river = min(flow_lines, key=lambda l: l.distance(F)) if flow_lines else None
        if river is not None and river.distance(F) > max(15, reach): river = None
        # the lip: mapped (a cliff line) or a line across the river at the node
        if f.get('lip'): lip = self.geom(f['lip'])
        else:
            if river is None: raise SystemExit(f'shape file: {name}: give "lip" (no river line passes the falls)')
            t = river.project(F); a, b = river.interpolate(max(0, t - 3)), river.interpolate(min(river.length, t + 3))
            ux, uy = b.x - a.x, b.y - a.y; L = math.hypot(ux, uy) or 1; px, py = -uy / L, ux / L; hw = float(f.get('width', 24)) / 2
            lip = LineString([(F.x - px * hw, F.y - py * hw), (F.x + px * hw, F.y + py * hw)])
        if lip.geom_type != 'LineString': lip = max(getattr(lip, 'geoms', [lip]), key=lambda g: g.length)
        # signed distance to the lip (vectorised over the cells near it) and a weight that fades at the lip's two ends
        P = np.stack([XX.ravel(), YY.ravel()], 1); cs = np.asarray(lip.coords)
        A, B = cs[:-1], cs[1:]; AB = B - A; L2 = np.maximum((AB ** 2).sum(1), 1e-9); seg = np.sqrt(L2); cum = np.concatenate([[0], np.cumsum(seg)])
        best = np.full(len(P), np.inf); sgn = np.zeros(len(P)); along = np.zeros(len(P))
        for s in range(len(A)):
            t = np.clip(((P - A[s]) * AB[s]).sum(1) / L2[s], 0, 1); Q = A[s] + t[:, None] * AB[s]
            dist = np.hypot(*(P - Q).T); cr = AB[s, 0] * (P[:, 1] - A[s, 1]) - AB[s, 1] * (P[:, 0] - A[s, 0])
            upd = dist < best; best[upd] = dist[upd]; sgn[upd] = np.sign(cr[upd]); along[upd] = cum[s] + t[upd] * seg[s]
        D = (best * np.where(sgn == 0, 1, sgn)).reshape(Z.shape); along = along.reshape(Z.shape)
        fade = float(f.get('fade', 14)); ON = smooth01(np.minimum(along, lip.length - along) / fade) * (best.reshape(Z.shape) < reach * 2 + fade)
        # which side is downstream: the pool's side, else the river's flow (OpenStreetMap draws rivers downstream), else lower ground
        if pool is not None:
            low_side = np.sign(np.mean(D[raster(pool) & (ON > .3)]) if (raster(pool) & (ON > .3)).any() else -1)
        elif river is not None:
            t = river.project(F); q = river.interpolate(min(river.length, t + 8)); j, i = self.cell(q, XX, YY)
            low_side = np.sign(D[j, i]) or -1
        else:
            near = (np.abs(D) < reach) & (ON > .5)
            low_side = -1 if Z0[near & (D < 0)].mean() < Z0[near & (D > 0)].mean() else 1
        D = D * -low_side                                      # from here: D < 0 on the pool side, D > 0 above the falls
        # the pool level: given, read from the ground round the pool, or from the lower water near the falls
        if f.get('bottom') is not None: bottom = float(f['bottom'])
        elif pool is not None:
            ring = raster(pool.buffer(30)) & ~raster(pool.buffer(3)) & ~raster(lip.buffer(25))
            bottom = float(np.percentile(Z0[ring], 8)) if ring.any() else float(np.percentile(Z0[raster(pool)], 10))
        else:
            sel = water & (D < 0) & (D > -reach) & (ON > .3)
            if not sel.any(): sel = (D < -10) & (D > -reach) & (ON > .3)
            bottom = float(np.percentile(Z0[sel], 10))
        top = bottom + drop
        # above the lip: the ground at least at the lip height (+ rim), back to the data over `reach`
        w = smooth01((reach - D) / (reach * .4)) * ON
        hi_land = (D > 0) & (D < reach)
        Z[hi_land] = (Z0 + w * (np.maximum(Z0, top + rim + .04 * D) - Z0))[hi_land]
        # below the lip, on land: the cliff foot comes down to just above the pool
        wf = smooth01((foot + D) / (foot * .5)) * ON
        lo_land = (D <= 0) & (D > -foot) & ~water
        Z[lo_land] = (Z + wf * (np.minimum(Z0, bottom + 1.6 + .12 * (-D)) - Z))[lo_land]
        # the water above the falls: never rising downstream, arriving at the lip height (along the river line if there is one)
        up_water = water & (D > 0)
        if river is not None and up_water.any():
            t = river.project(F); up = self.upstream(river, t, D, XX, YY)
            if up is not None and up.length > 3:
                s = np.arange(0, up.length + .5, 1.0); pts = [up.interpolate(v) for v in s]
                zz = ndimage.map_coordinates(Z0, [[(p.y - YY[0, 0]) / d for p in pts], [(p.x - XX[0, 0]) / d for p in pts]], order=1)
                zz = ndimage.gaussian_filter1d(zz, max(1, 6 / max(d, .5)))
                zu = np.minimum.accumulate(np.maximum(zz, top + (s[-1] - s) * .004))
                zu = zu - (zu[-1] - top) * np.clip((s - (s[-1] - 60)) / 60, 0, 1)
                for j, i in zip(*np.nonzero(up_water & (np.hypot(XX - up.centroid.x, YY - up.centroid.y) < up.length / 2 + reach))):
                    Z[j, i] = float(np.interp(up.project(Point(XX[j, i], YY[j, i])), s, zu))
        else:
            near_up = up_water & (D < reach)
            Z[near_up] = np.maximum(Z[near_up], top)
        # the pool and the water below: at the pool level (the river below never rises above it)
        if pool is not None: Z[raster(pool)] = bottom
        below = water & (D <= 0) & (D > -reach * 3)
        Z[below] = np.minimum(Z[below], bottom)
        if pool is not None: Z[raster(pool)] = bottom
        return f'falls at ({F.x:.0f}, {F.y:.0f}) m: pool {bottom:.1f} m, lip {top:.1f} m, drop {drop:g} m'

    @staticmethod
    def cell(p, XX, YY):
        i = int(np.argmin(np.abs(XX[0] - p.x))); j = int(np.argmin(np.abs(YY[:, 0] - p.y))); return j, i

    def upstream(self, river, t, D, XX, YY):
        """the part of the river line above the falls, ordered so that it ends at the falls"""
        a = river.interpolate(max(0, t - 6)); j, i = self.cell(a, XX, YY)
        cs = list(river.coords); cum = np.concatenate([[0], np.cumsum([math.hypot(q[0] - p[0], q[1] - p[1]) for p, q in zip(cs, cs[1:])])])
        k = int(np.searchsorted(cum, t)); fpt = river.interpolate(t)
        before = cs[:k] + [(fpt.x, fpt.y)]; after = [(fpt.x, fpt.y)] + cs[k:]
        if D[j, i] > 0: part = before                          # the line arrives at the falls from upstream: OSM order
        else: part = after[::-1]
        return LineString(part) if len(part) >= 2 else None
