"""Reconcile mapped features and sampled heights, in projected metres.

Operate on full grids before shading or moving the height datum. Withhold
inference on ambiguous features. The geometry and the camera share the
same surveyed anchors; none of these operations require a scene name.
"""
from math import isfinite
import re

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import linemerge, unary_union


def metres(v):
    match = re.fullmatch(r'\s*(\d+(?:\.\d+)?)\s*(m|metres?|meters?|ft|feet)?\s*',
                         str(v), re.IGNORECASE)
    if not match:
        return None
    x = float(match[1]) * (.3048 if (match[2] or '').lower() in ('ft', 'feet') else 1.)
    return round(x, 2) if 0 < x < 2000 and isfinite(x) else None


def edge_woods(outer, inner, square):
    """Recover a cropped boundary only when its closing chord stays offstage."""
    if not outer:
        return Polygon()
    fragments = []
    merged = linemerge(outer)
    for path in getattr(merged, 'geoms', [merged]):
        pts = list(path.coords)
        if (len(pts) < 3 or path.is_closed or not path.intersects(square)
                or LineString([pts[-1], pts[0]]).intersects(square)):
            continue
        # Do not guess an interior across a cut through the visible plot.
        clipped = Polygon(pts).buffer(0).intersection(square)
        if not clipped.is_empty:
            fragments.append(clipped)
    groves = unary_union(fragments)
    if fragments and inner:
        cuts = linemerge(inner)
        paths = getattr(cuts, 'geoms', [cuts])
        holes = [Polygon(line.coords).buffer(0) for line in paths if line.is_ring]
        groves = groves.difference(unary_union(holes))
    return groves


def smooth(t):
    t = np.clip(t, 0., 1.)
    return t*t*(3.-2.*t)


def coast_profile(z, axis, sea, cliffs, stone, pixel):
    """Recover crisp mapped ridges and broken intertidal rock from a blurred DEM.

    Compress an existing gradient towards a surveyed break. The two sides
    sample their own terrain, so the process cannot invent a drop on a flat
    coast. Roughness is bounded and confined to mapped bare rock.
    """
    if not sea.any() or sea.all() or not stone.any():
        return False
    cell = axis[1]-axis[0]
    y, x = np.meshgrid(axis, axis, indexing='ij')
    dist = ndimage.distance_transform_edt(~sea)*cell
    land = stone & ~sea
    if cliffs.any():
        gy, gx = np.gradient(ndimage.gaussian_filter(z, 1.5), cell)
        slope = np.hypot(gx, gy)
        away, ij = ndimage.distance_transform_edt(~cliffs, return_indices=True)
        j, i = np.indices(z.shape)
        length = max(2*cell, min(24., pixel*2.4))
        side = np.tanh(((j-ij[0])*gy+(i-ij[1])*gx)*cell/(np.maximum(.01, slope)*1.7*cell))
        span = length/(cell*np.maximum(.05, slope))*side*smooth((slope-.28)/.65)
        span *= smooth(1.-away*cell/(length*2.6))
        shifted = ndimage.map_coordinates(z, [j+gy*span, i+gx*span], order=1, mode='nearest')
        # Do not move the water or make a disconnected sink behind a ridge.
        keep = land & (dist > cell*1.5)
        z[keep] = np.maximum(1., shifted[keep])
    # At coarse DEM resolution a rock shore can be a single contour for
    # tens of metres. Low ledges break up that contour without changing land use.
    bands = np.sin(.24*x+.11*y+.8*np.sin(.17*y))+.6*np.sin(.51*x-.29*y)
    ridges = .5+.5*np.cos(.38*y-.16*x+.94*np.sin(.37*x))
    block = np.maximum(0., .46*bands+.54*ridges)
    bed = ((.8+block*2.65)*smooth(dist/(cell*2.5))+.04*dist)
    tide = land & (dist < 65.) & (z < 8.)
    z[tide] += (np.maximum(z, bed)-z)[tide]*smooth(1.-dist[tide]/65.)
    return bool(tide.any() or (cliffs & land).any())


def bank_profile(z, wet, cell, pixel, water=None):
    """Blend back to the DEM on both shallow and raised banks, without a rim."""
    if not wet.any() or wet.all():
        return False
    dist, idx = ndimage.distance_transform_edt(~wet, return_indices=True)
    dist *= cell
    reach = max(4*cell, min(36., pixel*3.))
    level = z[tuple(idx)]
    slope = np.maximum(.025, np.minimum(.33, (z-level)/np.maximum(dist, cell)))
    mix = smooth(1.-dist/reach)
    dry = (dist > 0) & (dist < reach)
    if water is not None:
        dry &= ~water
    # Do not flatten a genuine escarpment.
    mix *= 1.-smooth((z-level-dist*.45)/max(3., 2.*cell))
    target = level+np.minimum(1.4, slope*dist)
    z[dry] += ((target-z)*mix)[dry]
    return bool(dry.any())


def cascades(z, axis, water, lines, points):
    """Fit tagged drops to continuous reaches, including the pool and outlet.

    Heights alone are ambiguous: require a mapped fall on a watercourse,
    wet samples on both banks of the drop, space for a landing and evidence
    of downhill flow. Respect independent neighbouring reaches.
    """
    if not water.any() or not lines:
        return []
    candidates = [p for p in points if p.get('kind') == 'waterfall' and p.get('drop')]
    if not candidates:
        return []
    cell = float(axis[1]-axis[0])
    y, x = np.meshgrid(axis, axis, indexing='ij')
    terrain = z.copy()
    labels, _ = ndimage.label(water, np.ones((3, 3)))
    used = set()
    results = []
    for p in candidates:
        drop = float(p['drop'])
        if drop < max(3., cell*1.6) or drop > np.ptp(terrain)*1.35:
            continue
        pick = Point(p['x'], p['y'])
        river = min(lines, key=lambda l:l.distance(pick))
        centre = river.project(pick)
        width = float(np.clip(p.get('width') or 4*cell, 2*cell, 80.))
        if river.distance(pick) > max(width/2, 2*cell) or min(centre, river.length-centre) < 5*cell:
            continue
        q = river.interpolate(centre)
        if not (axis[0] < q.x < axis[-1] and axis[0] < q.y < axis[-1]):
            continue
        near = np.hypot(x-q.x, y-q.y)
        key = int(labels.ravel()[np.where(water, near, np.inf).argmin()])
        if key in used or near[labels == key].min() > max(2*cell, width):
            continue
        # Associate grid points to chainage, not to distance from the lip:
        # a bend or a switchback is not a second waterfall.
        reach = max(drop*3., 48., width*4)
        sample = np.linspace(max(0., centre-reach), min(river.length, centre+reach),
                             min(5000, max(40, int(6*reach/cell))))
        locations = np.array([river.interpolate(s).coords[0] for s in sample])
        distance, index = cKDTree(locations).query(np.stack((x,y), -1))
        s = sample[index]-centre
        wet = (labels == key) & (distance <= max(2.*width, .32*drop, 5.*cell))
        above = wet & (s < -cell*2)
        below = wet & (s > cell*3)
        if not above.any() or not below.any():
            continue
        upper = above & (s > -max(25., .7*drop, cell*8))
        if not upper.any():
            continue
        top = float(np.median(terrain[upper]))
        low = float(np.percentile(terrain[below], 2))
        if top-low < drop*.25:
            continue
        foot = top-drop
        if foot < terrain.min()-.15*drop:
            continue
        # Keep the full tagged height. Limit recalibration to the measured
        # reach by smoothly rejoining the unmodified downstream bed.
        half = max(1.35*cell, min(.052*drop, .55*width))
        downstream = np.minimum(foot, terrain)
        length = max(12., float(np.max(s[below]))*.70)
        down = foot-np.clip((s-half)/length, 0, 1)*max(0., foot-low)*.7
        lower = np.minimum(down, downstream)
        higher = top+np.minimum(np.maximum(-s, 0.)*.004, 1.5)
        level = higher + (lower-higher)*smooth((s+half)/(2.*half))
        level = terrain+(level-terrain)*smooth((reach-np.maximum(np.abs(s), near))/(reach*.26))
        z[wet] = level[wet]
        # Round the basin away from the crest. Use actual wetted widths
        # for both the plunge pool and the gorge, keeping a clear line of sight.
        shore, nearest = ndimage.distance_transform_edt(~wet, return_indices=True)
        shore *= cell
        edge = tuple(nearest)
        along = s[edge]
        span = np.clip(width*.95+drop*.43, cell*4., 78.)
        span = span*(.76+.24*smooth(along/max(12., drop)))
        radius = np.maximum(0., shore-cell*.55)
        # The walls have their own contours. Keep a gently sloping bench
        # right at the water and leave the outlying summits alone.
        bend = .09*np.sin(x*.32+y*.11)+.08*np.cos(y*.24-x*.17)
        u = radius/np.maximum(cell, span*(1.+bend))
        bath = smooth((u-.06)/.94)
        rim = level[edge]+np.minimum(radius, 8.)*.22
        corridor = np.where(along>0., span, np.minimum(span, max(8., 4*cell)))
        weight = smooth((1.-radius/corridor)*1.9)
        dry = (~water) & (weight>0.)
        bed = rim+(terrain-rim)*bath
        z[dry] += ((bed-z)*weight)[dry]
        used.add(key)
        def at(t):
            return [round(float(c), 3) for c in river.interpolate(centre+t).coords[0]]
        results.append(dict(lip=at(-half-cell), landing=at(min(river.length-centre, half+2.5*cell)),
                            drop=round(drop, 2), width=round(width, 2)))
    return results


def margins(height, cell, cover, wet, blocked, sea):
    """Small, deterministic clusters tied to mapped land cover and water.

    Locations are illustrative. Keep the footprint of every group member
    outside the buffered routes, wetted cells and buildings. Bound the number
    of candidates on large plots independently of the length of the shore.
    """
    if not wet.any() or wet.all():
        return [], []
    rng = np.random.default_rng(1409)
    half = (len(wet)-1)*cell/2
    distance = ndimage.distance_transform_edt(~wet)*cell
    gradients = np.hypot(*np.gradient(height, cell))
    woodland = np.isin(cover, (1, 2, 7))
    ecotone = ndimage.distance_transform_edt(~woodland)*cell if woodland.any() else None
    rock = np.isin(cover, (4, 5))
    near_wood = (ecotone < 11.) if ecotone is not None else woodland
    near_wood &= (cover <= 3) | (cover == 7)
    suitable = ((rock & (distance < 56.)) | (near_wood & (distance < 22.)))
    candidates = np.argwhere(suitable & ~wet & (gradients < .88))
    if not len(candidates):
        return [], []
    scrub, rocks = [], []
    step = max(1., cell)
    limit = min(340, round(len(candidates)*step**2/96)+2)
    sites = rng.choice(len(candidates), min(len(candidates), limit), replace=False)
    for j,i in candidates[sites]:
        stone = rock[j, i] or (distance[j, i] < 7 and rng.random() < .4)
        r = (.65 + rng.random()**2*(3. if sea else 1.6)) if stone else rng.uniform(.6, 1.6)
        for k in range(int(rng.integers(2, 6))):
            angle = rng.uniform(0, 2*np.pi)
            offset = rng.uniform(1.2, 2.8)*r if k else .5*cell
            x = round(i*cell-half+offset*np.cos(angle), 2)
            y = round(j*cell-half+offset*np.sin(angle), 2)
            size = round(r*(rng.uniform(.25, .66) if k else 1.), 2)
            if max(abs(x), abs(y))+size > half:
                continue
            a, b = round((y+half)/cell), round((x+half)/cell)
            if not suitable[a,b] or distance[a,b] < size+.25 or gradients[a,b] > .9:
                continue
            if blocked.intersects(Point(x,y).buffer(size, quad_segs=4)):
                continue
            target = rocks if stone else scrub
            target.append([float(x), float(y), float(size)])
    return rocks, scrub
