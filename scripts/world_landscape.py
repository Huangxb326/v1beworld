"""Add mapped landforms to a prepared city in its final plot frame."""

from collections import defaultdict

import numpy as np
from scipy.ndimage import binary_erosion
from shapely import intersects_xy, make_valid
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import polygonize, unary_union

from city_terrain import encode_terrain
from nature.shape import Shaper
from nature.terrain import polys, rings_of
from plot_frame import PlotFrame


COVER = {
    'bare_rock': 'rock', 'scree': 'scree', 'shingle': 'scree',
    'wetland': 'wetland', 'glacier': 'glacier',
}
STILL_WATER = {'lake', 'pond', 'reservoir', 'basin', 'lagoon'}


def osm_area(element, line):
    if element['type'] == 'way' and element.get('geometry'):
        edge = line(element['geometry'])
        if edge.is_closed and len(edge.coords) >= 4:
            return make_valid(Polygon(edge))
    if element['type'] == 'relation':
        members = defaultdict(list)
        for member in element.get('members', []):
            if member.get('role') in ('outer', 'inner') and len(member.get('geometry', [])) >= 2:
                members[member['role']].append(line(member['geometry']))
        outer = unary_union(list(polygonize(unary_union(members['outer']))))
        return outer.difference(unary_union(list(polygonize(unary_union(members['inner'])))))
    return Polygon()


def polygon_union(groups):
    return unary_union([make_valid(Polygon(rings[0], rings[1:])) for rings in groups])


def add_landscape(scene, terrain, osm, shape_path=None):
    frame = PlotFrame(scene['meta'])
    half = frame.size / 2
    plot = box(-half, -half, half, half)
    cover, flow, falls, pools = defaultdict(list), [], [], []
    shaped_edges = set(terrain.get('waterfallEdges', [])) if terrain else set()
    crests = []
    mapped_water = polygon_union(scene.get('water', []))
    sea = polygon_union(scene.get('sea', []))

    def line(geometry):
        return LineString([frame.to_xy(p['lat'], p['lon']) for p in geometry])

    for element in osm.get('elements', []):
        tags = element.get('tags', {})
        natural, waterway, landuse = tags.get('natural'), tags.get('waterway'), tags.get('landuse')
        if element['type'] == 'node':
            if waterway == 'waterfall':
                point = Point(frame.to_xy(element['lat'], element['lon']))
                if plot.covers(point):
                    falls.append((point, tags.get('name:en') or tags.get('name') or 'Waterfall', False))
            continue
        geometry = element.get('geometry', [])
        if len(geometry) >= 2:
            if waterway in ('river', 'stream', 'canal') and tags.get('tunnel') in (None, 'no'):
                river = line(geometry)
                if river.intersects(plot):
                    flow.append(river)
            if natural == 'cliff':
                cliff = line(geometry).intersection(plot)
                cover['rock'].append(cliff.buffer(2.5, cap_style='flat').intersection(plot))
                if element['id'] in shaped_edges and not cliff.is_empty:
                    crests.append(cliff)
        kind = COVER.get(natural)
        if landuse in ('farmland', 'vineyard') or tags.get('terrace') == 'yes':
            kind = 'fields'
        still = tags.get('water') in STILL_WATER or landuse in ('reservoir', 'basin')
        if kind or still:
            area = osm_area(element, line).intersection(plot)
            if kind:
                cover[kind].append(area)
            if still:
                pools.extend(polys(area))

    shaped = []
    water = mapped_water
    shaper = Shaper(shape_path, osm, frame.to_xy) if shape_path else None
    if shaper:
        added = defaultdict(list)
        added_kinds = shaper.add_features(added)
        water = unary_union([mapped_water, *added.pop('water', [])]).intersection(plot)
        if not water.equals(mapped_water):
            scene['water'] = rings_of(water, .1, nd=2)
            scene['trees'] = [tree for tree in scene['trees'] if not water.covers(Point(tree[:2]))]
        for kind, geometries in added.items():
            cover[kind].extend(geometry.intersection(plot) for geometry in geometries)
        scene['landscapeAdded'] = sorted(set(added_kinds))
        for fall in shaper.spec.get('falls', []):
            feature = shaper.geom(fall['at'])
            point = feature if feature.geom_type == 'Point' else feature.centroid
            if not plot.covers(point):
                raise ValueError('a configured waterfall is outside the selected plot')
            name = next((name for mapped, name, _ in falls if mapped.distance(point) < 2),
                        'Reconstructed waterfall')
            falls.append((point, name, True))

    masks = {}
    if terrain:
        grid = terrain['grid']
        axis = np.linspace(-half, half, grid)
        x, y = np.meshgrid(axis, axis)
        cell = frame.size / (grid - 1)
        heights = np.asarray(terrain['heights']).reshape(grid, grid) + terrain['baseElevation']

        def raster(area):
            return intersects_xy(area, x, y)

        if not sea.is_empty:
            heights[raster(sea)] = 0
        for pool in pools:
            if flow and any(pool.intersects(river) and river.intersection(pool).length > 2 * cell for river in flow):
                continue
            mask = raster(pool.intersection(water).difference(sea))
            if np.count_nonzero(mask) >= 4:
                core = binary_erosion(mask)
                heights[mask] = np.median(heights[core if core.any() else mask])
        if shaper:
            shaped = shaper.shape(heights, axis, cell, raster, raster(water), flow)
        if not np.isfinite(heights).all():
            raise ValueError('source-guided shaping produced undefined elevations; check the lip, water and pool geometry')
        water_cells = raster(water)
        dy, dx = np.gradient(heights, cell)
        steep_water = water_cells & (np.hypot(dx, dy) >= .32)
        spacing = terrain['source'].get('spacing', cell)
        for crest in crests:
            zone = water.intersection(crest.buffer(9, cap_style='flat'))
            if (raster(zone) & steep_water).any():
                name = 'Reconstructed cascade'
                masks[name] = zone if name not in masks else masks[name].union(zone)
        if masks:
            shaped.append('water surface reconstructed along mapped cliff edges')
        for point, name, reconstructed in sorted(falls, key=lambda fall: not fall[2]):
            radius = min(25, max(7, 4 * cell, 2 * spacing))
            area = water.intersection(point.buffer(radius))
            local = raster(area)
            if any(zone.distance(point) <= 4 for zone in masks.values()):
                continue
            if not reconstructed:
                if spacing > radius / 2 or np.count_nonzero(local & steep_water) < 2:
                    continue
                if np.ptp(heights[local]) < 3:
                    continue
            elif not (local & steep_water).any():
                raise ValueError('waterfall shaping needs a water surface and a grid fine enough to show the drop')
            masks[name] = area if name not in masks else masks[name].union(area)
        terrain = encode_terrain(frame.data, heights, terrain['source'])

    fall_zones = unary_union(list(masks.values()))
    if not fall_zones.is_empty:
        scene['boats'] = [boat for boat in scene.get('boats', [])
                          if not fall_zones.intersects(Point(boat['x'], boat['y']).buffer(boat['l'] / 2))]
    scene['landCover'] = {kind: rings for kind, areas in cover.items()
                          if (rings := rings_of(unary_union(areas), 1, nd=2))}
    scene['waterfalls'] = rings_of(fall_zones, .1, nd=2)
    scene['landscapeFeatures'] = {
        'waterfalls': sorted({name for _, name, rebuilt in falls if not rebuilt}),
        'renderedWaterfalls': sorted(masks),
        'resolvedWaterfalls': sorted({name for point, name, rebuilt in falls
                                      if not rebuilt and any(zone.distance(point) <= 4 for zone in masks.values())}),
        'shaped': shaped,
    }
    return terrain
