#!/usr/bin/env python3
"""Sample a city elevation grid in the exact coordinate frame emitted by prep.py."""

import argparse
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

from nature.terrain import dem, merc_px
from plot_frame import PlotFrame

TERRARIUM_URL = "https://registry.opendata.aws/terrain-tiles/"


class TerrainHeight:
    """Sample the same two triangles as cityTerrain.js."""

    def __init__(self, terrain):
        self.grid = terrain['grid']
        self.heights = terrain['heights']
        self.half = terrain['frame']['size'] / 2
        self.cell = self.half * 2 / (self.grid - 1)
        self.bases = terrain.get('buildingBases', {})

    def at(self, x, y):
        def grid_coordinate(n):
            return min(self.grid - 1, max(0, (n + self.half) / self.cell))

        px, py = grid_coordinate(x), grid_coordinate(y)
        i, j = min(self.grid - 2, int(px)), min(self.grid - 2, int(py))
        u, v = px - i, py - j
        k = j * self.grid + i
        a, b = self.heights[k:k+2]
        c, d = self.heights[k+self.grid:k+self.grid+2]
        if u + v <= 1:
            return a + (b-a) * u + (c-a) * v
        return d + (c-d) * (1-u) + (b-d) * (1-v)

    def segment_heights(self, a, b):
        cuts = {0., 1.}
        for i, (a0, b0) in enumerate(zip([*a, sum(a)], [*b, sum(b)])):
            offset = self.half * (2 if i == 2 else 1)
            u, v = (a0 + offset) / self.cell, (b0 + offset) / self.cell
            for k in range(math.floor(min(u, v)) + 1, math.ceil(max(u, v))):
                cuts.add((k - u) / (v - u))
        for t in cuts:
            yield self.at(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)

    def facade_grade(self, a, b, normal):
        def out(p):
            return [p[0] + normal[0] * .24, p[1] + normal[1] * .24]

        return max(max(self.segment_heights(a, b)), max(self.segment_heights(out(a), out(b))))

    def footprint_levels(self, poly):
        from shapely import intersects_xy

        coords = list(poly.exterior.coords)
        boundary = [z for a, b in zip(coords, coords[1:]) for z in self.segment_heights(a, b)]
        left, bottom, right, top = poly.bounds
        def indices(a, b):
            return np.arange(max(0, math.ceil((a + self.half) / self.cell)),
                             min(self.grid - 1, math.floor((b + self.half) / self.cell)) + 1)
        cols, rows = np.meshgrid(indices(left, right), indices(bottom, top))
        inside = intersects_xy(poly, cols * self.cell - self.half, rows * self.cell - self.half)
        highest_grid = max((self.heights[i] for i in (rows * self.grid + cols)[inside]), default=-math.inf)
        return min(boundary), max(max(boundary), highest_grid)


def lower_datum(low, high):
    # Let the terrain cover the uphill part of the wall. Keep only a short exposed plinth downhill.
    return low + min(.60, (high - low) * .5)


def terrace_sections(poly, axis, terrain, levels):
    from shapely.geometry import LineString
    from shapely.ops import split
    from interiors import ring

    def children(piece, band, depth):
        low, high = band
        if depth and high - low > 4.2:
            best = None
            for (dx, dy) in (axis, (-axis[1], axis[0])):
                along = [x * dx + y * dy for x, y in piece.exterior.coords]
                left, right = min(along), max(along)
                if right - left < 15:
                    continue
                mid = (left + right) / 2
                x, y = mid * dx, mid * dy
                span = terrain.half * 3
                cut = LineString([(x - dy * span, y + dx * span), (x + dy * span, y - dx * span)])
                parts = list(split(piece, cut).geoms)
                if len(parts) < 2 or min(p.area for p in parts) < 10:
                    continue
                partition = [(p, terrain.footprint_levels(p)) for p in parts]
                relief = max(hi - lo for _, (lo, hi) in partition)
                if relief < high - low - .15 and (best is None or relief < best[0]):
                    best = relief, partition
            if best:
                for child, child_band in best[1]:
                    yield from children(child, child_band, depth - 1)
                return
        base = lower_datum(low, high)
        yield dict(ring=ring(piece.exterior.coords), base=round(base, 4),
                   wallMinimum=round(high - base + 1.2, 4))

    return list(children(poly, levels, 4))


def crossing_with_landings(crossing, routes, water, half):
    from shapely.geometry import LineString, Point
    from shapely.ops import substring

    coords = list(crossing['p'])
    if water.is_empty:
        return LineString(coords)
    for start in (True, False):
        end, neighbour = (0, 1) if start else (-1, -2)
        x, y = coords[end]
        origin = Point(x, y)
        # A clipped crossing ends at the plot edge. Inland landings must reach land with room for the player.
        if max(abs(x), abs(y)) >= half - .35 or water.distance(origin) > .35:
            continue
        outward = np.subtract(coords[end], coords[neighbour])
        candidates = []
        for path in routes:
            for points in (path, path[::-1]):
                if origin.distance(Point(points[0])) > .05:
                    continue
                trace = LineString([(x, y), *points[1:]])
                direction = np.subtract(trace.interpolate(.25).coords[0], (x, y))
                alignment = float(np.dot(outward, direction))
                if alignment > 0:
                    candidates.append((alignment, trace))
        landing = None
        for _, trace in sorted(candidates, key=lambda candidate: -candidate[0]):
            reach = min(3, trace.length)
            for distance in np.linspace(0, reach, math.ceil(reach / .25) + 1)[1:]:
                if water.distance(trace.interpolate(distance)) > .35:
                    landing = list(substring(trace, 0, distance).coords)[1:]
                    break
            if landing:
                break
        if landing:
            coords = landing[::-1] + coords if start else coords + landing
    return LineString(coords)


def prepare_crossings(scene, terrain):
    """Fit mapped pedestrian crossings to the local water and bank grades."""
    from shapely import make_valid
    from shapely.geometry import Point, Polygon
    from shapely.ops import unary_union
    from nature.terrain import rings_of

    water = unary_union([make_valid(Polygon(rings[0], rings[1:])) for rings in scene.get('water', [])])
    routes = [route['p'] for route in scene.get('routes', []) if route['kind'] == 'ped' and len(route['p']) > 1]
    decks = []
    for crossing in scene.get('crossings', []):
        line = crossing_with_landings(crossing, routes, water, terrain.half)
        length = line.length
        width = crossing['width']
        stones = crossing['kind'] == 'stones'
        distances = set(np.linspace(0, length, math.ceil(length / (.78 if stones else 2)) + 1))
        distances.update(line.project(Point(p)) for p in line.coords)
        distances = sorted({round(distance, 4) for distance in distances})
        points = [line.interpolate(distance).coords[0] for distance in distances]
        ground = np.array([terrain.at(*p) for p in points])
        wet = np.array([water.covers(Point(p)) for p in points])
        clearance = .28 if stones else .85
        if wet.any() and not stones:
            dry = np.flatnonzero(~wet)
            profile = np.interp(distances, np.array(distances)[dry], ground[dry]) if dry.size else ground
            ground = np.maximum(ground + np.where(wet, clearance, .04), profile)
        else:
            ground += np.where(wet, clearance, .04)
        if crossing.get('taiOWood') and len(points) > 2:
            # Lift only the interior samples, keeping the graded approaches and
            # every clearance constraint. Minimise changes of slope along the
            # deck so a water mask boundary cannot introduce a steep step.
            from scipy.optimize import nnls
            grades = np.diff(np.eye(len(points)), axis=0) / np.diff(distances)[:, None]
            bends = np.diff(grades, axis=0)
            lift, _ = nnls(bends[:, 1:-1], -(bends @ ground))
            ground[1:-1] += lift
        footprint = line.buffer(width / 2, cap_style='flat', join_style='bevel')
        decks.append({**crossing, 'points': [[round(x, 3), round(y, 3), round(z, 3)]
                                              for (x, y), z in zip(points, ground)],
                      'outline': rings_of(footprint, .01, nd=3),
                      'water': rings_of(footprint.intersection(water), .01, nd=3)})
    scene['bridgeDecks'] = decks


def prepare_city_terrain(scene, walk=False):
    from shapely import make_valid
    from shapely.geometry import LineString, Polygon, box
    from shapely.ops import unary_union
    from interiors import polygons, rings

    terrain = TerrainHeight(scene['terrain'])
    if scene.get('crossings'):
        prepare_crossings(scene, terrain)
    if scene.get('stairFlights'):
        scene.setdefault('bridgeDecks', []).extend(scene['stairFlights'])
    buildings = scene['buildings']
    survey, bases, wall_minimums, sections = {}, {}, {}, {}
    for b in [*buildings, *scene.get('buildingOutlines', [])]:
        geometry = make_valid(Polygon(b['ring'], b.get('holes', [])))
        parts = polygons(geometry)
        if not parts:
            continue
        bands = [terrain.footprint_levels(part) for part in parts]
        survey[b['id']] = parts, (min(lo for lo, _ in bands), max(hi for _, hi in bands))
    parents = {b['id'] for b in scene.get('buildingOutlines', [])}
    for b in buildings:
        bid = b['id']
        group = b.get('of') or bid
        if group in parents and group in survey:
            lo, hi = survey[group][1]
            bases[group] = lower_datum(lo, hi)
        elif bid in survey:
            lo, hi = survey[bid][1]
            bases[group] = min(bases.get(group, math.inf), lower_datum(lo, hi))
        else:
            bases.setdefault(group, terrain.at(*b['ring'][0]))
    for b in buildings:
        bid = b['id']
        if b.get('kind') == 'roof' or (b.get('min') or 0) > .01 or bid not in survey:
            continue
        parts, (low, high) = survey[bid]
        base = bases[b.get('of') or bid]
        if not b.get('of') and b.get('cut') and high - low > 7 and len(parts) == 1:
            tiers = terrace_sections(parts[0], b['obb']['ax'], terrain, (low, high))
            if len(tiers) > 1:
                sections[bid] = tiers
                continue
        wall_minimums[bid] = round(high - base + 1.2, 4)
    scene['terrain'].update(buildingBases=bases, buildingWallMinimums=wall_minimums, buildingSections=sections)
    if not walk:
        return

    # Pedestrian lanes in prep.py can describe a sidewalk even when its area is unmapped.
    lanes = [LineString(r['p']).buffer(1.30, cap_style='flat', join_style='bevel')
             for r in scene.get('routes', []) if r['kind'] == 'ped' and len(r['p']) > 1]
    if not lanes:
        return
    plot = box(-terrain.half, -terrain.half, terrain.half, terrain.half)
    obstacles = unary_union([
        *(make_valid(Polygon(b['ring'], b.get('holes', []))) for b in scene['buildings']),
        *(make_valid(Polygon(w[0], w[1:])) for w in scene.get('water', [])),
    ])
    sidewalks = unary_union(lanes).intersection(plot).difference(obstacles)
    scene.setdefault('walk', []).extend(rings(poly) for poly in polygons(sidewalks) if poly.area > .2)


def refine_terrain(ground):
    factor = min(259 // (ground.grid - 1), max(1, math.ceil(ground.cell / 1.5)))
    grid = (ground.grid - 1) * factor + 1
    axis = np.linspace(-ground.half, ground.half, grid)
    x, y = np.meshgrid(axis, axis)
    heights = np.array([ground.at(a, b) for a, b in zip(x.flat, y.flat)]).reshape(x.shape)
    return x, y, heights, ground.cell / factor


def grade_roads(scene, terrain, osm):
    """Fit mapped carriageways to a smoothed centre profile with a shallow crown."""
    from shapely import distance, intersects_xy, line_locate_point, points
    from shapely.geometry import LineString, box
    from shapely.ops import unary_union
    from nature.terrain import lines_of
    from prep import DRIVE, carriageway_width
    from world_landscape import polygon_union

    frame = PlotFrame(terrain['frame'])
    ground = TerrainHeight(terrain)
    half = ground.half
    shoulder = 3.0
    x, y, heights, cell = refine_terrain(ground)
    weights = np.zeros_like(x)
    targets = np.zeros_like(x)
    strength = np.zeros_like(x)
    graded = set()
    water = polygon_union(scene.get('water', []))
    crossings = [LineString(item['p']).buffer(item['width'] / 2 + 1) for item in scene.get('crossings', [])]
    protected = unary_union([water, *crossings])
    plot = box(-half, -half, half, half)

    for element in osm.get('elements', []):
        tags = element.get('tags', {})
        geometry = element.get('geometry', [])
        if (tags.get('highway') not in DRIVE or len(geometry) < 2
                or tags.get('bridge', 'no') != 'no' or tags.get('tunnel', 'no') != 'no'
                or tags.get('layer', '0').startswith('-')):
            continue
        edge = carriageway_width(tags) / 2
        # Adjacent grid vertices need the road profile too, or interpolation tilts its outer edge.
        reach = edge + cell + shoulder
        trace = LineString([frame.to_xy(p['lat'], p['lon']) for p in geometry])
        if trace.is_ring and tags.get('area') == 'yes':
            continue
        for line in lines_of(trace.intersection(plot.buffer(reach))):
            if line.length < 1:
                continue
            mask = intersects_xy(line.buffer(reach), x, y)
            if not mask.any():
                continue
            cells = points(x[mask], y[mask])
            offset = distance(line, cells)
            blend = np.clip((reach - offset) / shoulder, 0, 1)
            if not protected.is_empty:
                blend *= np.clip(distance(protected, cells) / 1.5, 0, 1)
            blend *= blend * (3 - 2 * blend)
            if not blend.any():
                continue
            chainage = np.linspace(0, line.length, math.ceil(line.length) + 1)
            centre = [ground.at(*line.interpolate(s).coords[0]) for s in chainage]
            profile = gaussian_filter(centre, 1.5)
            z = np.interp(line_locate_point(line, cells), chainage, profile) - .02 * np.minimum(offset, edge)
            weight = blend / (1 + offset)
            targets[mask] += z * weight
            weights[mask] += weight
            strength[mask] = np.maximum(strength[mask], blend)
            graded.add(element['id'])

    if not graded:
        return terrain, 0
    mask = weights > 0
    heights[mask] += strength[mask] * (targets[mask] / weights[mask] - heights[mask])
    heights += terrain['baseElevation']
    if scene.get('sea'):
        heights[intersects_xy(polygon_union(scene['sea']), x, y)] = 0
    result = {**terrain, **encode_terrain(frame.data, heights, terrain['source'])}
    return result, len(graded)


def grade_footways(scene, terrain, osm):
    """Bench mapped paths into slopes, keeping water and other travel surfaces intact."""
    from shapely import distance, intersects_xy, line_locate_point, points
    from shapely.geometry import LineString, box
    from shapely.ops import unary_union
    from nature.terrain import lines_of
    from prep import FOOT, num
    from world_landscape import polygon_union

    ground = TerrainHeight(terrain)
    frame = PlotFrame(terrain['frame'])
    x, y, heights, cell = refine_terrain(ground)
    plot = box(-ground.half, -ground.half, ground.half, ground.half)
    shoulder = 4.0
    weights = np.zeros_like(x)
    targets = np.zeros_like(x)
    strength = np.zeros_like(x)
    graded = set()
    protected = unary_union([
        polygon_union(scene.get('roads', [])), polygon_union(scene.get('water', [])),
        *(LineString(c['p']).buffer(c['width'] / 2 + .7) for c in scene.get('crossings', [])),
    ])
    stairs = polygon_union([rings for flight in scene.get('stairFlights', []) for rings in flight['outline']])

    for way in osm['elements']:
        tags = way.get('tags', {})
        kind = tags.get('highway')
        geometry = way.get('geometry', [])
        if (way['type'] != 'way' or kind not in ('footway', 'path', 'pedestrian') or len(geometry) < 2
                or tags.get('area') == 'yes' or tags.get('footway') in ('crossing', 'sidewalk')
                or tags.get('indoor') == 'yes' or tags.get('layer', '0') != '0'
                or any(tags.get(key, 'no') != 'no' for key in ('bridge', 'tunnel', 'ford'))):
            continue
        trace = LineString([frame.to_xy(p['lat'], p['lon']) for p in geometry])
        if kind == 'pedestrian' and trace.is_closed:
            continue
        # The prepared walking surface also includes a 2.6 m wide strip along pedestrian routes.
        edge = max(1.3, (num(tags.get('width')) or FOOT[kind]) / 2)
        reach = edge + cell * 1.5 + shoulder
        for line in lines_of(trace.intersection(plot.buffer(reach))):
            if line.length < 2:
                continue
            stations = np.linspace(0, line.length, math.ceil(line.length / .6) + 1)
            centre = np.asarray([line.interpolate(s).coords[0] for s in stations])
            directions = np.gradient(centre, axis=0)
            norms = np.linalg.norm(directions, axis=1)
            sides = directions[:, ::-1] * [-1, 1] * (edge / np.maximum(norms, 1e-6))[:, None]
            cross_slopes = [abs(ground.at(*a) - ground.at(*b)) / (2 * edge)
                            for a, b in zip(centre - sides, centre + sides)]
            # Avoid reshaping an ordinary path and its approaches because of an isolated DEM spike.
            if max(gaussian_filter(cross_slopes, 1.5 / stations[1])) < .42:
                continue
            mask = intersects_xy(line.buffer(reach), x, y)
            cells = points(x[mask], y[mask])
            offset = distance(line, cells)
            blend = np.clip((reach - offset) / shoulder, 0, 1)
            if not protected.is_empty:
                blend *= np.clip((distance(protected, cells) - cell * .55) / cell, 0, 1)
            if not stairs.is_empty:
                # A tread can sample any corner of the underlying grid cell.
                blend *= np.clip(distance(stairs, cells) / cell - math.sqrt(2), 0, 1)
            blend *= blend * (3 - 2 * blend)
            if not blend.any():
                continue
            profile = gaussian_filter([ground.at(*p) for p in centre], 3.0 / stations[1])
            # Average two slope-limited envelopes to smooth both bumps and dips without a directional bias.
            rise_limit = .24 * stations
            lower = np.minimum(np.minimum.accumulate(profile - rise_limit) + rise_limit,
                               np.minimum.accumulate((profile + rise_limit)[::-1])[::-1] - rise_limit)
            upper = np.maximum(np.maximum.accumulate(profile + rise_limit) - rise_limit,
                               np.maximum.accumulate((profile - rise_limit)[::-1])[::-1] + rise_limit)
            levels = (lower + upper) / 2
            z = np.interp(line_locate_point(line, cells), stations, levels) - .015 * np.minimum(offset, edge)
            weight = blend / (1 + offset)**2
            targets[mask] += z * weight
            weights[mask] += weight
            strength[mask] = np.maximum(strength[mask], blend)
            graded.add(way['id'])

    if not graded:
        return terrain, 0
    mask = weights > 0
    heights[mask] += strength[mask] * (targets[mask] / weights[mask] - heights[mask])
    result = {**terrain, **encode_terrain(frame.data, heights + terrain['baseElevation'], terrain['source'])}
    return result, len(graded)


def sample_geotiff(path, lat, lon, kx, ky):
    with Image.open(path) as image:
        tags = image.tag_v2
        directory = tags.get(34735, ())
        geokeys = dict((key, value) for key, loc, count, value
                       in zip(directory[4::4], directory[5::4], directory[6::4], directory[7::4])
                       if loc == 0 and count == 1)
        if geokeys.get(2048) != 4326 or 33550 not in tags or 33922 not in tags:
            raise ValueError("elevation GeoTIFF must be north-up WGS84 (EPSG:4326)")
        dx, dy, _ = tags[33550]
        i, j, _, west, north, _ = tags[33922][:6]
        offset = 0 if geokeys.get(1025) == 2 else .5
        cols = i + (lon - west) / dx - offset
        rows = j + (north - lat) / dy - offset
        elevations = np.asarray(image, dtype=np.float32)
        if elevations.ndim != 2:
            raise ValueError("elevation GeoTIFF must contain one band")
        if 42113 in tags:
            nodata = float(tags[42113])
            elevations = np.where(elevations == nodata, np.nan, elevations)
        heights = map_coordinates(elevations, [rows, cols], order=1, mode="constant", cval=np.nan)
        return heights, max(dx * kx, dy * ky)


def sample_terrain(meta, cache, grid=81, smooth=.65, geotiff=None, source=None, source_url=None, cached_only=False):
    if not 2 <= grid <= 260 or not math.isfinite(smooth) or smooth < 0:
        raise ValueError("grid must be 2–260 and smoothing must be finite and nonnegative")
    frame = PlotFrame(meta)
    half = frame.size / 2
    axis = np.linspace(-half, half, grid)
    x, y = np.meshgrid(axis, axis)
    lat, lon = frame.to_latlon(x, y)
    if geotiff:
        heights, pixel_size = sample_geotiff(geotiff, lat, lon, frame.kx, frame.ky)
        credit = {"name": source or "Local bare-earth elevation GeoTIFF", "url": source_url}
    else:
        zoom = 14
        elevation, x0, y0 = dem(frame.lat, frame.lon, frame.size, zoom, cache, cached_only=cached_only)
        px, py = merc_px(lat, lon, zoom)
        heights = map_coordinates(elevation, [py - y0 - .5, px - x0 - .5], order=1, mode='constant', cval=np.nan)
        pixel_size = 156543.03 * math.cos(math.radians(frame.lat)) / 2 ** zoom
        credit = {"name": "Terrarium terrain tiles (AWS Open Data)", "url": TERRARIUM_URL, "zoom": zoom}
    if not np.isfinite(heights).all() or np.any(heights <= -32000):
        raise ValueError("elevation raster has missing data or does not cover this plot")

    if smooth:
        heights = gaussian_filter(heights, smooth)
    return encode_terrain(frame.data, heights, {**credit, "spacing": round(pixel_size, 2)})


def encode_terrain(frame, heights, source):
    base = round(float(heights.min()), 2)
    levels = np.round(np.asarray(heights, dtype=np.float64) - base, 2).ravel().tolist()
    return {"frame": frame, "grid": heights.shape[0], "baseElevation": base, "heights": levels, "source": source}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scene", required=True, type=Path, help="city scene.json from prep.py")
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--grid", type=int, default=81, help="samples across the plot")
    parser.add_argument("--smooth", type=float, default=.65, help="smoothing in samples")
    parser.add_argument("--geotiff", type=Path, help="north-up WGS84 bare-earth elevation; default uses Terrarium")
    parser.add_argument("--source", help="source name for a local GeoTIFF")
    parser.add_argument("--source-url", help="attribution URL for a local GeoTIFF")
    args = parser.parse_args()
    try:
        scene = json.loads(args.scene.read_text(encoding="utf-8"))
        terrain = sample_terrain(scene['meta'], args.out.parent / 'tiles', args.grid, args.smooth,
                                 args.geotiff, args.source, args.source_url)
    except (OSError, RuntimeError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(terrain, separators=(",", ":")) + "\n", encoding="utf-8")
    base, relief = terrain['baseElevation'], max(terrain['heights'])
    print(f"{args.grid} × {args.grid} vertices, {base:.2f}–{base + relief:.2f} m, "
          f"relief {relief:.2f} m. Source sample spacing about {terrain['source']['spacing']:.1f} m.")


if __name__ == "__main__":
    main()
