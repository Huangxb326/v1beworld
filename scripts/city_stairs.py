"""Fit mapped street stairs and blend the terrain underneath their treads."""

import math

import numpy as np
from shapely import distance, intersects_xy, line_locate_point, make_valid, points
from shapely.geometry import LineString, Polygon, box
from shapely.ops import unary_union

from city_terrain import TerrainHeight, encode_terrain, refine_terrain
from nature.terrain import rings_of
from plot_frame import PlotFrame
from prep import FOOT, num
from world_landscape import polygon_union


def staircase(way, frame, ground, plot):
    tags = way.get('tags', {})
    geom = way.get('geometry', [])
    if (way['type'] != 'way' or tags.get('highway') != 'steps' or len(geom) < 2
            or any(tags.get(key, 'no') != 'no' for key in ('bridge', 'tunnel', 'ford'))
            or tags.get('layer', '0') != '0' or tags.get('indoor') == 'yes'):
        return None
    line = LineString([frame.to_xy(p['lat'], p['lon']) for p in geom]).simplify(.08)
    if line.length < .75 or not line.is_simple or line.is_ring or not plot.covers(line):
        return None
    # Very sharp turns and landings with a substantial change of direction need separate mapped ways.
    vectors = np.diff(np.asarray(line.coords), axis=0)
    lengths = np.linalg.norm(vectors, axis=1)
    if np.any(lengths <= 1e-6):
        return None
    vectors /= lengths[:, None]
    if np.any(np.sum(vectors[:-1] * vectors[1:], axis=1) < .35):
        return None
    low, high = [ground.at(*line.coords[i]) for i in (0, -1)]
    if low > high:
        line = line.reverse()
        low, high = high, low
    rise = high - low
    try:
        count = int(tags['step_count']) if 'step_count' in tags else round(rise / .17)
    except ValueError:
        return None
    if not 2 <= count <= 400 or not .095 <= rise / count <= .23 or line.length / count < .23:
        return None
    width = np.clip(num(tags.get('width')) or FOOT['steps'], .8, 9.)
    footprint = line.buffer(width/2, cap_style='flat', join_style='bevel')
    if not plot.covers(footprint):
        return None

    landing_count = min(3, count // 22) if tags.get('landing') == 'yes' else 0
    landing_size = min(1.62, (line.length - .23 * count) / max(1, landing_count) + .23)
    tread = (line.length - landing_count * landing_size) / (count - landing_count)
    depths = np.full(count, tread)
    for i in range(1, landing_count+1):
        depths[round(i*count/(landing_count+1))-1] = landing_size
    stations = np.r_[0., np.cumsum(depths)]
    stations[-1] = line.length
    levels = np.linspace(low, high, count+1)
    return line, footprint, float(width), stations, levels


def grade_stairs(scene, terrain, osm):
    ground = TerrainHeight(terrain)
    frame = PlotFrame(terrain['frame'])
    plot = box(-ground.half, -ground.half, ground.half, ground.half)
    available = [(way, result) for way in osm['elements']
                 if (result := staircase(way, frame, ground, plot)) is not None]
    if not available:
        return terrain, []

    x, y, heights, cell = refine_terrain(ground)
    grid = heights.shape[0]
    road = polygon_union(scene.get('roads', []))
    protected = unary_union([polygon_union(scene.get('water', [])),
                             *(LineString(c['p']).buffer(c['width']/2) for c in scene.get('crossings', []))])
    buildings = unary_union([make_valid(Polygon(b['ring'], b.get('holes', [])))
                             for b in scene.get('buildings', []) if b.get('kind') != 'roof' and not b.get('min')])
    blocked = intersects_xy(protected.buffer(cell*.45), x, y) if not protected.is_empty else np.zeros(x.shape, dtype=bool)
    supported = np.zeros(x.shape, dtype=bool)
    flights = []
    # Counted flights take priority when adjacent OSM ways touch.
    for way, (line, footprint, width, stations, levels) in sorted(available, key=lambda item: 'step_count' not in item[0]['tags']):
        if (footprint.intersects(protected) or footprint.intersection(road).area > footprint.area*.12
                or footprint.intersection(buildings).area > footprint.area*.12):
            continue
        shoulder = 2.65
        inset = width/2 + cell*1.18
        reach = inset + shoulder
        mask = intersects_xy(line.buffer(reach), x, y) & ~blocked & ~supported
        if not mask.any():
            continue
        cells = points(x[mask], y[mask])
        offset = distance(line, cells)
        along = line_locate_point(line, cells)
        lateral = np.clip((reach - offset)/shoulder, 0, 1)
        cap_distance = np.minimum(distance(cells, points(line.coords[0])), distance(cells, points(line.coords[-1])))
        end = (along < 1e-5) | (along > line.length-1e-5)
        weights = lateral * np.where(end, np.clip(1 - (cap_distance-width/2).clip(0)/4, 0, 1), 1)
        # Preserve vehicle surfaces outside the stair itself while allowing small landing connections.
        if not road.is_empty:
            weights *= np.where(intersects_xy(road, x[mask], y[mask]) & (offset > width/2), .12, 1)
        weights = weights**2 * (3-2*weights)
        profile = np.interp(along, stations, levels) - .14
        before = heights[mask].copy()
        heights[mask] += (profile - before)*weights

        trace = np.array([line.interpolate(d).coords[0] for d in stations])
        # Match the renderer's perpendiculars and verify all four corners and the middle of each tread.
        tangents = np.vstack((trace[1]-trace[0], trace[2:]-trace[:-2], trace[-1]-trace[-2]))
        normals = tangents[:, ::-1]*[-1, 1] / np.linalg.norm(tangents, axis=1)[:, None] * width/2
        checked = TerrainHeight({'frame': terrain['frame'], 'grid': grid, 'heights': heights.ravel()})
        edges = np.stack((trace-normals, trace+normals), axis=1)
        clearance = min(z - checked.at(*position)
                        for left, right, z in zip(edges[:-1], edges[1:], levels[1:])
                        for span in (left, (left+right)/2, right)
                        for position in (*span, span.mean(axis=0)))
        if clearance < -.085:
            heights[mask] = before
            continue
        supported |= intersects_xy(footprint.buffer(cell*1.04), x, y)
        tags = way['tags']
        flights.append({'id': f'w{way["id"]}', 'kind': 'stairs', 'name': tags.get('name:en', tags.get('name', '')),
                        'points': [(*point, z) for point, z in zip(trace, levels)], 'width': width,
                        'outline': rings_of(footprint, .01, nd=3), 'water': [],
                        'handrail': tags.get('handrail') in ('yes', 'both', 'left', 'right'),
                        'countSource': 'OSM' if 'step_count' in tags else 'estimated',
                        'landings': [int(i) for i in np.flatnonzero(np.diff(stations) > .95)]})
    if not flights:
        return terrain, []
    result = {**terrain, **encode_terrain(frame.data, heights + terrain['baseElevation'], terrain['source'])}
    for flight in flights:
        flight['points'] = [[round(x, 3), round(y, 3), round(z + terrain['baseElevation'] - result['baseElevation'], 3)]
                            for x, y, z in flight['points']]
    return result, flights
