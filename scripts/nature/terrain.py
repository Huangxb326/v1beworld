#!/usr/bin/env python3
"""A square of real terrain as a height grid, with OpenStreetMap features for a canyon, mountain or reserve. The engine (nature.js) draws it as a continuous shaded surface.

  python3 terrain.py --lat 36.8791 --lon -111.5104 --size 1600 --out work/landscape.json [--rotate 20]

Elevation: Terrarium terrain tiles (AWS Open Data; in the USA mostly USGS 3DEP at 10 m, elsewhere mostly SRTM at 30 m).
Map: OpenStreetMap through Overpass. Plot coordinates are metres, x and y turned by --rotate like the city plots.
Where the data is too coarse (a waterfall smoothed into a ramp) or the map lacks something (a creek with no width, an
unmapped wood), a --shape file fixes it on this grid (see shape.py). Needs numpy, scipy, Pillow and shapely.
"""
import argparse, base64, io, json, math, os, subprocess, sys, tempfile, time, urllib.error, urllib.parse, urllib.request
import numpy as np
from PIL import Image
from scipy import ndimage
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Point, Polygon, box
from shapely.ops import polygonize, unary_union
from shapely.prepared import prep

R = 6378137.0
UA = 'v1beworld/1.0 (terrain and map extract for an illustrated nature diorama)'
OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter',
            'https://maps.mail.ru/osm/tools/overpass/api/interpreter']
HERE = os.path.dirname(os.path.abspath(__file__))


def get(url, data=None, timeout=120):
    try:
        req = urllib.request.Request(url, data=data, headers={'User-Agent': UA})
        with urllib.request.urlopen(req, timeout=timeout) as r: return r.read()
    except urllib.error.URLError as e:
        if 'SSL' not in str(e) and 'CERTIFICATE' not in str(e).upper(): raise
        cmd = ['curl', '-sS', '-f', '-m', str(timeout), '-A', UA, url]
        if data is not None: cmd[1:1] = ['--data-binary', '@-']
        r = subprocess.run(cmd, input=data, capture_output=True)
        if r.returncode: raise RuntimeError(r.stderr.decode('ascii', errors='backslashreplace')[:200] or f'curl exit {r.returncode}')
        return r.stdout


# ---------------------------------------------------------------- elevation
def merc_px(lat, lon, z):
    n = 2 ** z * 256
    return (lon + 180) / 360 * n, (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n


def dem(lat0, lon0, reach, z, cache, cached_only=False):
    """elevation mosaic covering a circle of `reach` metres round the centre: (array, x0 px, y0 px)"""
    dlat, dlon = math.degrees(reach / R), math.degrees(reach / (R * math.cos(math.radians(lat0))))
    xa, ya = merc_px(lat0 + dlat, lon0 - dlon, z); xb, yb = merc_px(lat0 - dlat, lon0 + dlon, z)
    tx0, ty0, tx1, ty1 = int(xa // 256), int(ya // 256), int(xb // 256), int(yb // 256)
    H = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256))
    os.makedirs(cache, exist_ok=True)
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            f = os.path.join(cache, f'{z}-{tx}-{ty}.png')
            try:
                with Image.open(f) as tile:
                    a = np.asarray(tile.convert('RGB'), dtype=float)
                if a.shape != (256, 256, 3):
                    raise ValueError("unexpected tile size")
            except (OSError, ValueError) as error:
                if cached_only:
                    raise OSError(f"missing or unreadable cached Terrarium tile {z}/{tx}/{ty}") from error
                if not 0 <= ty < 2 ** z:
                    raise ValueError("plot is outside Terrarium's Mercator coverage") from error
                raw = get(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{tx % (2 ** z)}/{ty}.png', timeout=25)
                with Image.open(io.BytesIO(raw)) as tile:
                    a = np.asarray(tile.convert('RGB'), dtype=float)
                if a.shape != (256, 256, 3):
                    raise ValueError("unexpected Terrarium tile size")
                with tempfile.NamedTemporaryFile(dir=cache, delete=False) as stream:
                    temporary = stream.name
                    stream.write(raw)
                try:
                    os.replace(temporary, f)
                finally:
                    if os.path.exists(temporary):
                        os.unlink(temporary)
                time.sleep(.15)
            H[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    return H, tx0 * 256, ty0 * 256


# ---------------------------------------------------------------- geometry helpers
def chaikin(ring, cap):
    """one pass of corner cutting: each corner loses a quarter of its edges, but never more than `cap` metres (a long
    straight edge keeps its length; only the stair-steps of the sampling are rounded)"""
    pts = list(ring.coords)[:-1]; out = []
    for i, p in enumerate(pts):
        q = pts[(i + 1) % len(pts)]; L = math.hypot(q[0] - p[0], q[1] - p[1])
        if L < 1e-9: continue
        c = min(.25, cap / L)
        out += [(p[0] + (q[0] - p[0]) * c, p[1] + (q[1] - p[1]) * c), (q[0] - (q[0] - p[0]) * c, q[1] - (q[1] - p[1]) * c)]
    return out if len(out) >= 3 else pts


def polys(g):
    if g is None or g.is_empty: return []
    if g.geom_type == 'Polygon': return [g]
    return [p for p in getattr(g, 'geoms', []) for p in polys(p)] if g.geom_type != 'Polygon' else [g]


def rings_of(g, min_area, nd=1):
    out = []
    for p in polys(g):
        if p.area < min_area: continue
        rs = [[[round(x, nd), round(y, nd)] for x, y in p.exterior.coords[:-1]]]
        rs += [[[round(x, nd), round(y, nd)] for x, y in h.coords[:-1]] for h in p.interiors if Polygon(h).area >= min_area]
        out.append(rs)
    return out


def lines_of(g):
    if g is None or g.is_empty: return []
    if g.geom_type == 'LineString': return [g]
    return [l for p in getattr(g, 'geoms', []) for l in lines_of(p)]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--lat', type=float); ap.add_argument('--lon', type=float)
    ap.add_argument('--plot', help='use a prepared v1beworld plot and its exact projection')
    ap.add_argument('--osm', help='use an existing OpenStreetMap extract')
    ap.add_argument('--cached-only', action='store_true', help='use only existing Terrarium tiles and map data')
    ap.add_argument('--size', type=float, default=1600, help='side of the square in metres (any size)')
    ap.add_argument('--rotate', type=float, default=0, help='turn the square (degrees), as in the city plots')
    ap.add_argument('--grid', type=int, default=200, help='samples across the square')
    ap.add_argument('--zoom', type=int, default=0, help='terrain tile zoom (default: finest useful, up to 14)')
    ap.add_argument('--smooth', type=float, default=None, help='blur of the elevation in grid samples (0 = none; default: about a third of the data\'s '
                    'resolution in samples, at least .7, so coarse data on a fine grid shows no facets)')
    ap.add_argument('--level-water', action='store_true', help='draw each lowland pool level using its median interior elevation')
    ap.add_argument('--scatter', default='', help='illustrative plants on open ground where the map has none: kind:spacing_m, e.g. shrub:22')
    ap.add_argument('--tree-spacing', type=float, default=0, help='metres between trees in mapped woods (default: fitted to about 4500 trees)')
    ap.add_argument('--sun', type=float, nargs=3, default=[-.47, -.63, .91], metavar=('X', 'Y', 'Z'), help='direction to the sun in plot coordinates (default: the drawing kit\'s light)')
    ap.add_argument('--copernicus', nargs='+', metavar='TIF', help='Copernicus GLO-30 WGS84 point-grid GeoTIFF tiles covering the padded plot')
    ap.add_argument('--geotiff', nargs='+', metavar='TIF', help='any other WGS84 (lat/lon) elevation GeoTIFFs covering the padded plot; name them with --dem-source')
    ap.add_argument('--dem-source', default='', help='the name of the elevation data, as it should appear on the page (with --geotiff)')
    ap.add_argument('--source-url', help='source link for the elevation dataset')
    ap.add_argument('--river-width', type=float, default=0, help='draw rivers mapped only as a centreline as water this many metres wide '
                    '(by default a centreline becomes water only when the plot has no mapped water areas at all)')
    ap.add_argument('--shape', default='', help='a shape file (JSON): falls the data has smoothed away, pools to level, water and woods the map lacks; '
                    'see shape.py and references/nature.md')
    ap.add_argument('--dem', default='', help='local elevation GeoTIFFs in Swiss LV95 (EPSG:2056), comma-separated, such as swissALTI3D 0.5 m tiles; '
                    'for small plots in Switzerland (default: Terrarium tiles)')
    ap.add_argument('--out', required=True)
    a = ap.parse_args()
    if __package__:
        from . import relief
    else:
        import relief
    frame = None
    if a.plot:
        sys.path.insert(0, os.path.dirname(HERE))
        from plot_frame import PlotFrame
        with open(a.plot, encoding='utf-8-sig') as stream:
            frame = PlotFrame(json.load(stream))
        a.lat, a.lon, a.size, a.rotate = frame.lat, frame.lon, frame.size, frame.data['rotation']
    if a.lat is None or a.lon is None or a.size <= 0:
        ap.error('provide --plot or a centre (--lat and --lon) and a positive size')
    work = os.path.dirname(os.path.abspath(a.out)); os.makedirs(work, exist_ok=True)
    half, rot = a.size / 2, math.radians(a.rotate)
    cr, sr = math.cos(rot), math.sin(rot)
    to_plot = lambda E, N: (E * cr + N * sr, -E * sr + N * cr)
    to_world = lambda u, v: (u * cr - v * sr, u * sr + v * cr)
    lat0, lon0 = a.lat, a.lon
    ll = lambda E, N: (lat0 + math.degrees(N / R), lon0 + math.degrees(E / (R * math.cos(math.radians(lat0)))))
    xy = lambda lat, lon: to_plot(math.radians(lon - lon0) * R * math.cos(math.radians(lat0)), math.radians(lat - lat0) * R)

    # ---- elevation on a grid a little wider than the square (so shadows and smoothing see past the plot's edge)
    n = max(60, min(a.grid, 260)); d = a.size / (n - 1); pad = 8
    px_at = lambda z: 156543.03 * math.cos(math.radians(lat0)) / 2 ** z
    z = a.zoom or next((k for k in range(9, 15) if px_at(k) <= d * 1.15), 14)
    reach = (half + pad * d) * 1.5
    idx = np.arange(-pad, n + pad) * d - half; NN = n + 2 * pad
    U, V = np.meshgrid(idx, idx)                                   # row j is y = idx[j], column i is x = idx[i]
    E, N_ = U * cr - V * sr, U * sr + V * cr
    LAT, LON = lat0 + np.degrees(N_ / R), lon0 + np.degrees(E / (R * math.cos(math.radians(lat0))))
    if frame:
        xy = frame.to_xy
        ll = lambda east, north: frame.to_latlon(*frame.rotate(east, north))
        LAT, LON = frame.to_latlon(U, V)
    tifs = (a.copernicus or []) + (a.geotiff or [])
    if tifs:
        Z = np.full(LAT.shape, np.nan); tif_px = []
        for path in tifs:
            if frame and path in (a.geotiff or []):
                from city_terrain import sample_geotiff
                sampled, spacing = sample_geotiff(path, LAT, LON, frame.kx, frame.ky)
                Z = np.where(np.isfinite(sampled), sampled, Z)
                tif_px.append(spacing)
                continue
            with Image.open(path) as img:
                dx, dy, _ = img.tag_v2[33550]
                tif_px.append(min(math.radians(dx) * R * math.cos(math.radians(lat0)), math.radians(dy) * R))
                west, north = img.tag_v2[33922][3:5]
                col, row = (LON-west)/dx, (north-LAT)/dy
                use = (col>=-.5)&(row>=-.5)&(col<img.width-.5)&(row<img.height-.5)
                if not use.any(): continue
                l = max(0, math.floor(col[use].min())); r = min(img.width, math.ceil(col[use].max())+1)
                t = max(0, math.floor(row[use].min())); b = min(img.height, math.ceil(row[use].max())+1)
                window = np.asarray(img.crop((l,t,r,b)), dtype=float)
                Z[use] = ndimage.map_coordinates(window,[row[use]-t,col[use]-l],order=1,mode='nearest')
        if not np.isfinite(Z).all() or Z.min() <= -32000: sys.exit('the GeoTIFF tiles do not cover the full plot')
        dem_meta = ({'source':'Copernicus DEM GLO-30 (2021 release)', 'px':30} if a.copernicus and not a.geotiff else
                    {'source': a.dem_source or 'local elevation GeoTIFF', 'px': round(min(tif_px), 1)})
    if a.dem:                                                      # local Swiss tiles: each grid point to LV95, sampled from whichever tile has it
        sys.path.insert(0, HERE); from geotiff import read_window, wgs84_to_lv95
        EA, NA = wgs84_to_lv95(LAT, LON); base_dem = Z if tifs else None; Z = np.full(EA.shape, np.nan); res_ = None
        for path in a.dem.split(','):
            T, (E0, N0, res_) = read_window(path.strip(), EA.min() - 3, NA.min() - 3, EA.max() + 3, NA.max() + 3)
            if T.size == 0 or np.isnan(T).all(): continue
            ok = ~np.isnan(T); T = np.where(ok, T, T[tuple(ndimage.distance_transform_edt(~ok, return_distances=False, return_indices=True))])
            if d > res_ * 1.5: T = ndimage.gaussian_filter(T, d / res_ / 2.5)      # no aliasing when the grid is coarser than the tile
            col, row = (EA - E0) / res_ - .5, (N0 - NA) / res_ - .5
            inside = (col >= 0) & (row >= 0) & (col <= T.shape[1] - 1) & (row <= T.shape[0] - 1) & np.isnan(Z)
            if base_dem is not None:
                valid = ndimage.map_coordinates(ok.astype(float), [row,col], order=1, mode='constant') > .999
                inside &= valid
            Z[inside] = ndimage.map_coordinates(T, [row[inside], col[inside]], order=1)
        if base_dem is not None:
            measured = np.isfinite(Z)
            blend = np.clip(ndimage.distance_transform_edt(measured)/3,0,1)
            Z = base_dem + blend*(np.where(measured,Z,base_dem)-base_dem)
        if np.isnan(Z).any(): sys.exit(f'the --dem tiles cover only {100 - np.isnan(Z).mean() * 100:.0f}% of the plot; add the neighbouring tiles')
        dem_meta = {'source': 'swissALTI3D (swisstopo) with Copernicus GLO-30 beyond coverage' if base_dem is not None else 'swissALTI3D (swisstopo), local tiles', 'px': res_}
    elif not tifs:
        H, X0, Y0 = dem(lat0, lon0, reach, z, os.path.join(work, 'tiles'), cached_only=a.cached_only)
        PX, PY = merc_px(LAT, LON, z)
        Z = ndimage.map_coordinates(H, [PY - Y0 - .5, PX - X0 - .5], order=1, mode='nearest')
        dem_meta = {'source': 'Terrarium terrain tiles (AWS Open Data)', 'zoom': z, 'px': round(px_at(z), 1),
                    'url': 'https://registry.opendata.aws/terrain-tiles/'}
    if a.source_url:
        dem_meta['url'] = a.source_url
    smooth = a.smooth if a.smooth is not None else max(.7, round(.35 * dem_meta['px'] / d, 2))
    if smooth > 0: Z = ndimage.gaussian_filter(Z, smooth)
    SQ = box(-half, -half, half, half)

    def raster(shapes):
        """shapes: [(geometry, value)] painted in order onto the padded grid; a vertex gets the value of the shape it is in"""
        from PIL import ImageDraw
        im = Image.new('L', (NN, NN), 0); dr = ImageDraw.Draw(im)
        tp = lambda c: [((x - idx[0]) / d, (y - idx[0]) / d) for x, y in c]
        for g, v in shapes:
            for pg in polys(g):
                dr.polygon(tp(pg.exterior.coords), fill=v)
                for h in pg.interiors: dr.polygon(tp(h.coords), fill=0)
        return np.asarray(im)

    # ---- OpenStreetMap
    cache = a.osm or os.path.join(work, 'osm.json')
    if a.osm or os.path.exists(cache):
        with open(cache, encoding='utf-8-sig') as stream:
            osm = json.load(stream)
    elif a.cached_only:
        sys.exit('no cached OpenStreetMap extract; supply --osm')
    else:
        rr = half * 1.5
        (s_, w_), (n_, e_) = ll(-rr, -rr), ll(rr, rr); bb = f'{s_:.6f},{w_:.6f},{n_:.6f},{e_:.6f}'
        q = f"""[out:json][timeout:150];(
 way["natural"]({bb});relation["natural"]({bb});way["waterway"]({bb});relation["waterway"]({bb});
 way["landuse"~"forest|meadow|grass|farmland|orchard|vineyard"]({bb});relation["landuse"~"forest|meadow"]({bb});
 way["highway"]({bb});way["railway"~"^(rail|narrow_gauge|funicular|light_rail)$"]({bb});way["building"]({bb});way["aerialway"]({bb});way["man_made"~"pier|bridge|tower|lighthouse"]({bb});
 node["natural"~"peak|saddle|volcano|spring|rock|stone|arch|cave_entrance"]({bb});node["waterway"="waterfall"]({bb});
 node["tourism"~"viewpoint|alpine_hut|wilderness_hut|information|camp_site|picnic_site|attraction"]({bb});
 way["tourism"~"viewpoint|alpine_hut|attraction"]({bb});node["place"~"locality|island|islet"]({bb});node["mountain_pass"]({bb});
);out geom;"""
        osm = None
        for srv in OVERPASS:
            try: osm = json.loads(get(srv, data=urllib.parse.urlencode({'data': q}).encode(), timeout=170)); break
            except Exception as ex: print('  overpass busy:', srv.split('/')[2], str(ex)[:80]); time.sleep(2)
        if osm is None: sys.exit('OpenStreetMap could not be reached; wait a minute and run again.')
        json.dump(osm, open(cache, 'w'))
    geo = lambda g: [xy(p['lat'], p['lon']) for p in g]
    AREA = {'water': lambda t: t.get('natural') in ('water', 'bay') or t.get('waterway') in ('riverbank', 'dock'),
            'glacier': lambda t: t.get('natural') == 'glacier',
            'wood': lambda t: t.get('natural') == 'wood' or t.get('landuse') == 'forest',
            'scrub': lambda t: t.get('natural') in ('scrub', 'heath'),
            'grass': lambda t: t.get('natural') in ('grassland', 'fell', 'tundra') or t.get('landuse') in ('meadow', 'grass', 'farmland', 'vineyard'),
            'scree': lambda t: t.get('natural') in ('scree', 'shingle'),
            'rock': lambda t: t.get('natural') == 'bare_rock',
            'sand': lambda t: t.get('natural') in ('sand', 'beach'),
            'wetland': lambda t: t.get('natural') == 'wetland'}
    areas = {k: [] for k in AREA}; conifer = []
    lines = {'path': [], 'road': [], 'stream': [], 'wash': [], 'river': [], 'lift': [], 'rail': []}; points = []; buildings = []
    stair_tags = {}
    cliffs, mapped_trees = [], []
    recovered_woods = False
    lines['steps'] = []; coast = []; sea_u = Polygon()
    for el in osm.get('elements', []):
        t = el.get('tags') or {}
        if el['type'] == 'node':
            x, y = xy(el['lat'], el['lon'])
            if abs(x) > half - 2 or abs(y) > half - 2: continue
            kind = ('peak' if t.get('natural') in ('peak', 'volcano') else 'saddle' if t.get('natural') == 'saddle' or t.get('mountain_pass') else
                    'waterfall' if t.get('waterway') == 'waterfall' else 'spring' if t.get('natural') == 'spring' else
                    'viewpoint' if t.get('tourism') == 'viewpoint' else 'hut' if t.get('tourism') in ('alpine_hut', 'wilderness_hut') else
                    'arch' if t.get('natural') == 'arch' else 'rock' if t.get('natural') in ('rock', 'stone') else
                    'place' if t.get('place') else t.get('tourism') or '')
            if t.get('natural') == 'tree':
                species = 'conifer' if t.get('leaf_type') == 'needleleaved' else 'wood'
                measured = relief.metres(t.get('height')) or (18 if species == 'conifer' else 14)
                mapped_trees.append([round(x, 1), round(y, 1), species,
                                     round(min(2., measured / (18 if species == 'conifer' else 14)), 2)])
            if kind: points.append({'x': round(x, 1), 'y': round(y, 1), 'kind': kind, 'name': t.get('name:en') or t.get('name') or '', 'ele': t.get('ele') or '', 'id': el['id']})
            if kind == 'waterfall':
                for tag, key in (('height', 'drop'), ('width', 'width')):
                    v = relief.metres(t.get(tag))
                    if v:
                        points[-1][key] = v
            continue
        shapes = []
        if el['type'] == 'way' and el.get('geometry'):
            c = geo(el['geometry'])
            shapes.append(('closed' if len(c) >= 4 and c[0] == c[-1] else 'open', c))
        elif el['type'] == 'relation':
            outer = [LineString(geo(mb['geometry'])) for mb in el.get('members', []) if mb.get('geometry') and mb.get('role') != 'inner' and len(mb['geometry']) >= 2]
            inn = [LineString(geo(mb['geometry'])) for mb in el.get('members', []) if mb.get('geometry') and mb.get('role') == 'inner' and len(mb['geometry']) >= 2]
            if outer:
                try:
                    g = unary_union(list(polygonize(unary_union(outer))))
                    if inn: g = g.difference(unary_union(list(polygonize(unary_union(inn)))))
                    if AREA['wood'](t) and not g.intersects(SQ):
                        local = relief.edge_woods(outer, inn, SQ)
                        if not local.is_empty:
                            g = g.union(local)
                            recovered_woods = True
                    shapes.append(('poly', g))
                except Exception: pass
        if t.get('natural') == 'coastline':                         # the sea: land lies to the left of a coastline way (OpenStreetMap rule)
            coast += [LineString(c) for kind, c in shapes if kind != 'poly' and len(c) >= 2]
            continue
        for kind, c in shapes:
            g = None
            if kind == 'poly': g = c
            elif kind == 'closed':
                try: g = Polygon(c).buffer(0)
                except Exception: g = None
            hit = next((k for k, f in AREA.items() if f(t)), None)
            if g is not None and hit and not g.is_empty:
                areas[hit].append(g)
                if hit == 'wood' and t.get('leaf_type') == 'needleleaved': conifer.append(g)
                continue
            if g is not None and t.get('building') and kind != 'poly':
                buildings.append(g); continue
            if kind == 'poly': continue
            if len(c) < 2:
                continue
            ln = LineString(c); hw = t.get('highway')
            if t.get('natural') == 'cliff':
                cliffs.append(ln)
            if t.get('waterway') and (t.get('tunnel') not in (None, 'no') or t.get('covered') == 'yes'):
                continue
            if hw and t.get('tunnel') not in (None, 'no'): continue
            if t.get('waterway') in ('river', 'canal'): lines['river'].append(ln)
            elif t.get('waterway') in ('stream', 'ditch', 'drain'): lines['wash' if t.get('intermittent') == 'yes' or t.get('seasonal') else 'stream'].append(ln)
            elif t.get('aerialway'): lines['lift'].append(ln)
            elif t.get('railway') in ('rail', 'narrow_gauge', 'funicular', 'light_rail'): lines['rail'].append(ln)
            elif hw == 'steps':
                lines['steps'].append(ln)
                stair_tags[id(ln)] = t
            elif hw in ('path', 'footway', 'track', 'bridleway', 'cycleway', 'pedestrian'): lines['path'].append(ln)
            elif hw: lines['road'].append(ln)

    # ---- what the map lacks: a shape file's features, and rivers given a width
    added = []; shaper = None
    if a.shape:
        sys.path.insert(0, HERE); from shape import Shaper
        shaper = Shaper(a.shape, osm, xy); added = shaper.add_features(areas)
    if a.river_width and lines['river']:
        mapped = unary_union(areas['water']).buffer(0) if areas['water'] else Polygon()
        wide = unary_union([l.buffer(a.river_width / 2, cap_style=2) for l in lines['river']]).difference(mapped)
        if not wide.is_empty: areas['water'].append(wide); added.append('river width')
    # ---- the sea: split the padded square along the coastline; a piece is sea when the points just right of the coastline fall in it
    if coast:
        big = box(idx[0], idx[0], idx[-1], idx[-1])
        cl = [g for l in coast for g in lines_of(l.intersection(big))]
        votes = {}
        pieces_ = list(polygonize(unary_union([big.exterior] + cl)))
        tree = [(k, prep(pg)) for k, pg in enumerate(pieces_)]
        for l in cl:
            cs = list(l.coords)
            for (x0, y0), (x1, y1) in zip(cs, cs[1:]):
                L = math.hypot(x1 - x0, y1 - y0)
                if L < .05: continue
                mx, my, nx, ny = (x0 + x1) / 2, (y0 + y1) / 2, (y1 - y0) / L, -(x1 - x0) / L
                for sgn in (1, -1):
                    pt = Point(mx + nx * .3 * sgn, my + ny * .3 * sgn)
                    k = next((k for k, pp in tree if pp.contains(pt)), None)
                    if k is not None: votes[k] = votes.get(k, 0) + sgn * L
        sea = [pieces_[k] for k, v in votes.items() if v > 0]
        if sea:
            sea_u = unary_union(sea).buffer(0); areas['water'].append(sea_u)
            print(f'sea: {sea_u.intersection(SQ).area / SQ.area * 100:.0f}% of the plot')
    # ---- still water lies flat: a lake or a slow river is pressed to one height, so its surface is level
    water_u = unary_union(areas['water']).buffer(0) if areas['water'] else Polygon()
    if lines['river'] and water_u.is_empty: water_u = unary_union([l.buffer(max(5, d * .7)) for l in lines['river']])
    still_mask = np.zeros_like(Z, bool)
    if not water_u.is_empty:
        lab, cnt = ndimage.label(raster([(water_u, 1)]) > 0)
        still = max(4, (float(Z.max()) - float(Z.min())) * .04)
        for c in range(1, cnt + 1):
            sel = lab == c; v = Z[sel]
            if a.level_water and v.size >= 4:
                # Near-bank DEM samples often include the adjacent cliff. Use the deeper interior.
                core = ndimage.binary_erosion(sel, iterations=2)
                Z[sel] = np.median(Z[core]) if core.any() else np.median(v)
                still_mask |= sel
            elif v.size >= 4 and np.percentile(v, 90) - np.percentile(v, 10) < still:
                Z[sel] = np.percentile(v, 25)
                still_mask |= sel
    if not sea_u.is_empty:                                                            # the sea surface is at sea level; land stays above it
        sea_m = raster([(sea_u, 1)]) > 0; Z[sea_m] = 0.0; Z[~sea_m] = np.maximum(Z[~sea_m], 1.0)
    shaped = []
    falls = []
    if shaper is None and not water_u.is_empty:
        wet = lab > 0
        if not sea_u.is_empty:
            still_mask &= ~sea_m
            stone = raster([(g, 1) for g in areas['rock']]) > 0
            breaks = raster([(ln.buffer(d*.65), 1) for ln in cliffs if ln.intersects(SQ)]) > 0
            if relief.coast_profile(Z, idx, sea_m, breaks, stone, dem_meta['px']):
                shaped.append('rock profile at mapped coast')
        if relief.bank_profile(Z, still_mask, d, dem_meta['px'], wet):
            shaped.append('blended still-water margins')
        falls = relief.cascades(Z, idx, wet, lines['river']+lines['stream'], points)
        shaped.extend('mapped waterfall, %g m drop' % f['drop'] for f in falls)
    if shaper is not None:
        wmask = raster([(water_u, 1)]) > 0 if not water_u.is_empty else np.zeros(Z.shape, bool)
        shaped = shaper.shape(Z, idx, d, lambda g: raster([(g, 1)]) > 0, wmask, lines['river'] + lines['stream'])
        for line in shaped: print('  shaped:', line)
    inner = Z[pad:pad + n, pad:pad + n]; lo, hi = float(inner.min()), float(inner.max())
    cut = lambda A: A[pad:pad + n, pad:pad + n]
    print(f'elevation {lo:.0f}-{hi:.0f} m (relief {hi - lo:.0f} m); grid {n} x {n} at {d:.1f} m; {dem_meta["source"]} at {dem_meta["px"]} m/px; smoothing {smooth} samples')

    # ---- cast shade: how much of the sun each point loses to higher ground (0 = full sun, 255 = full shade)
    sx, sy, sz = a.sun; hl = math.hypot(sx, sy); ux, uy, tan = sx / hl, sy / hl, sz / hl
    JJ, II = np.meshgrid(np.arange(NN), np.arange(NN), indexing='ij'); dark = np.zeros((NN, NN), bool)
    for dist in np.arange(d * 1.2, (hi - lo) / tan + d, d * 1.1):
        zs = ndimage.map_coordinates(Z, [JJ + uy * dist / d, II + ux * dist / d], order=1, mode='nearest')
        dark |= zs > Z + dist * tan + .6 + dist * .03
    shadow = np.clip(ndimage.gaussian_filter(dark.astype(float), .9) * 255, 0, 255).astype(np.uint8)

    # ---- land cover and water on the grid
    water_u = water_u.intersection(SQ).buffer(0)
    CLASSES = ['', 'wood', 'scrub', 'grass', 'scree', 'rock', 'sand', 'wetland', 'glacier']
    cov = raster([(unary_union(areas[c]), i) for i, c in enumerate(CLASSES) if i and areas[c]])
    wm = cut(raster([(water_u, 1)])) > 0 if not water_u.is_empty else np.zeros((n, n), bool)
    wd = np.clip(ndimage.distance_transform_edt(wm) * 8, 0, 255).astype(np.uint8)            # water: distance to the shore, in eighths of a cell
    ld = np.clip(ndimage.distance_transform_edt(~wm) * 4, 0, 255).astype(np.uint8) if wm.any() else np.full((n, n), 255, np.uint8)
    # each cell: the share of it under water (255 = all); the cells the shoreline crosses also get the exact water shape
    wfrac = np.zeros((n - 1, n - 1), np.uint8); pieces = []
    if wm.any():
        allin = wm[:-1, :-1] & wm[:-1, 1:] & wm[1:, :-1] & wm[1:, 1:]; anyin = wm[:-1, :-1] | wm[:-1, 1:] | wm[1:, :-1] | wm[1:, 1:]
        wfrac[allin] = 255; pw = prep(water_u)
        for j, i in zip(*np.nonzero(ndimage.binary_dilation(anyin) & ~ndimage.binary_erosion(allin))):
            x0, y0 = -half + i * d, -half + j * d; bx = box(x0, y0, x0 + d, y0 + d)
            if not pw.intersects(bx): wfrac[j, i] = 0; continue
            if pw.contains(bx): wfrac[j, i] = 255; continue
            g = water_u.intersection(bx); fr = g.area / (d * d)
            if fr < .03: wfrac[j, i] = 0; continue
            if fr > .97: wfrac[j, i] = 255; continue
            wfrac[j, i] = max(1, min(254, int(fr * 255)))
            for pg in polys(g):
                if pg.area >= d * d * .01: pieces.append([int(j * (n - 1) + i), [round(v, 1) for p in pg.exterior.coords[:-1] for v in p]])
    # ---- lines: trails, roads, streams, dry washes
    drape = {}
    for name, ls in lines.items():
        if name == 'river' and areas['water']:                      # the water shape already shows it; keep the centreline (drawn in
            drape['flow'] = [[[round(x, 1), round(y, 1)] for x, y in part.simplify(d * .3).coords] for ln in ls for part in lines_of(ln.intersection(SQ.buffer(d * 4))) if part.length >= d]
            continue                                                # the direction the river flows, as OpenStreetMap does) for the water's motion
        out = []
        for ln in ls:
            g = ln.intersection(SQ)
            if name in ('path', 'steps', 'road', 'wash') and not water_u.is_empty: g = g.difference(water_u.buffer(2))   # no trail is drawn across open water
            for part in lines_of(g):
                if part.length < d: continue
                pts = [[round(x, 1), round(y, 1)] for x, y in part.simplify(d * .2).coords]
                if name == 'steps':
                    tags = stair_tags[id(ln)]
                    stair = {'points': pts, 'handrail': tags.get('handrail') == 'yes'}
                    count = tags.get('step_count', '')
                    if count.isdigit() and int(count) > 0:
                        stair['count'] = max(1, round(int(count) * part.length / ln.length))
                    out.append(stair)
                else: out.append(pts)
        if out: drape[name] = out
    # ---- trees in mapped woods; illustrative plants on open ground if asked
    rng = np.random.default_rng(7); trees = list(mapped_trees)
    occupied = [water_u.buffer(1.6), *buildings]
    for name, clearance in (('road', 3.6), ('path', 1.6), ('steps', 1.6), ('stream', 1.4), ('rail', 3.)):
        occupied.extend(l.buffer(clearance) for l in lines[name] if l.intersects(SQ))
    occupied.extend(Point(x,y).buffer(3.8) for x,y,_,_ in mapped_trees)
    blocked = prep(unary_union(occupied))
    wood_u = unary_union(areas['wood']).intersection(SQ).buffer(0) if areas['wood'] else Polygon()
    if not wood_u.is_empty:
        sp = a.tree_spacing or max(9, math.sqrt(wood_u.area / 4500)); pw2 = prep(wood_u); pc = prep(unary_union(conifer)) if conifer else None
        for yy in np.arange(-half + sp / 2, half, sp):
            for xx in np.arange(-half + sp / 2, half, sp):
                x, y = xx + rng.uniform(-.42, .42) * sp, yy + rng.uniform(-.42, .42) * sp
                pt = Point(x, y)
                if not SQ.contains(pt) or not pw2.contains(pt) or blocked.covers(pt):
                    continue
                j, i = round((y+half)/d), round((x+half)/d)
                if 0 < j < n-1 and 0 < i < n-1:
                    gradient = math.hypot(inner[j+1,i]-inner[j-1,i], inner[j,i+1]-inner[j,i-1])/(2*d)
                    if gradient > 1.55:
                        continue
                trees.append([round(x, 1), round(y, 1), 'conifer' if pc and pc.contains(pt) else 'wood', round(float(rng.uniform(.75, 1.25)), 2)])
    scat = {}
    if a.scatter:
        kind, sp = a.scatter.split(':'); sp = float(sp)
        gy, gx = np.gradient(inner, d); slope = np.hypot(gx, gy)
        busy = unary_union([water_u, wood_u] + [l.buffer(3) for l in lines['road'] + lines['path'] + lines['steps']]); pb = prep(busy) if not busy.is_empty else None
        for yy in np.arange(-half + sp / 2, half, sp):
            for xx in np.arange(-half + sp / 2, half, sp):
                x, y = xx + rng.uniform(-.45, .45) * sp, yy + rng.uniform(-.45, .45) * sp
                i, j = int(round((x + half) / d)), int(round((y + half) / d))
                if not (0 <= i < n and 0 <= j < n) or slope[j, i] > .32 or (pb and pb.contains(Point(x, y))): continue
                trees.append([round(x, 1), round(y, 1), kind, round(float(rng.uniform(.6, 1.4)), 2)])
        scat = {'kind': kind, 'spacing': sp}
    blds = [[[round(x, 1), round(y, 1)] for x, y in pg.exterior.coords[:-1]] for g in buildings for pg in polys(g.intersection(SQ)) if pg.area >= 4]
    north = [round(math.sin(rot), 5), round(math.cos(rot), 5), 0]
    b64 = lambda A: base64.b64encode(np.ascontiguousarray(A).tobytes()).decode()
    scene = {'meta': {'lat': lat0, 'lon': lon0, 'rotation': a.rotate, 'size': a.size, 'half': half, 'north': north, 'low': round(lo, 1), 'high': round(hi, 1),
                      'grid': n, 'cell': round(d, 3), 'sun': list(a.sun), 'classes': CLASSES,
                      'dem': dem_meta, 'sea': not sea_u.is_empty, 'smooth': smooth, 'added': sorted(set(added)), 'shaped': shaped,
                      'osm_base': (osm.get('osm3s') or {}).get('timestamp_osm_base', ''), 'scatter': scat},
             'corners': [[half, -half], [half, half], [-half, half], [-half, -half]],
             'height': b64(np.round((inner - lo) * 10).astype('<u2')),          # decimetres above the lowest point, row by row from y = -half
             'shadow': b64(cut(shadow)), 'cover': b64(cut(cov).astype(np.uint8)), 'wd': b64(wd), 'ld': b64(ld), 'wfrac': b64(wfrac), 'shore': pieces,
             'lines': drape, 'trees': trees, 'points': points, 'buildings': blds}
    if shaper is None:
        scene['meta']['hydrology'] = {'drops': falls}
        shore_rocks, brush = relief.margins(inner, d, cut(cov), wm, blocked, not sea_u.is_empty)
        if shore_rocks or brush:
            scene['margins'] = {'rock': shore_rocks, 'brush': brush}
    if recovered_woods:
        scene['meta']['joinedWoodland'] = True
    if frame and frame.subject is not None:
        scene['meta']['subject'] = frame.subject
    json.dump(scene, open(a.out, 'w'), separators=(',', ':'))
    print(f'water {wm.mean() * 100:.1f}% of the plot, {len(pieces)} shoreline pieces; shade {(cut(shadow) > 127).mean() * 100:.1f}%; cover {({c: int((cut(cov) == i).sum()) for i, c in enumerate(CLASSES) if i and (cut(cov) == i).any()})}; '
          f'lines {({k: len(v) for k, v in drape.items()})}; {len(trees)} plants; {len(points)} named points; {len(blds)} buildings')
    print(f'Saved {a.out} ({os.path.getsize(a.out) // 1024} KB)')


if __name__ == '__main__':
    main()
