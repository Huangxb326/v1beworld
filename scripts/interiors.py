"""Generate and validate compact single-floor layouts from city scene data."""
import math
import re
from collections import Counter, defaultdict
from hashlib import blake2s

from shapely import constrained_delaunay_triangles, make_valid, set_precision
from shapely.affinity import affine_transform
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import nearest_points, unary_union


RADIUS = .25
FINISHES = {
    'timber': dict(wall='#e5d8bc', trim='#765642', floor='#b99b72', ceiling='#eee4cc',
                   furniture='#96704e', accent='#943e3d', pattern='boards', wallPattern='panels', ceilingPattern='beams'),
    'painted': dict(wall='#f1e3ca', trim='#795a43', floor='#bb9277', ceiling='#f2e9d6',
                    furniture='#8c6448', accent='#516c55', pattern='terracotta', wallPattern='plaster', ceilingPattern='plaster'),
    'glass': dict(wall='#e2ded4', trim='#586771', floor='#b8aea0', ceiling='#ebe7dd',
                  furniture='#746456', accent='#365e6b', pattern='carpet', wallPattern='acoustic', ceilingPattern='grid'),
    'house': dict(wall='#e8dcc7', trim='#8a6d52', floor='#bd9d79', ceiling='#efe7d6',
                  furniture='#927052', accent='#426b70', pattern='boards', wallPattern='plaster', ceilingPattern='plaster'),
}


def polygons(shape):
    if shape.geom_type == 'Polygon':
        return [] if shape.is_empty else [shape]
    return [part for part in getattr(shape, 'geoms', []) if part.geom_type == 'Polygon']


def point(x, y):
    return [round(x, 3), round(y, 3)]


def ring(coords):
    return [point(x, y) for x, y in list(coords)[:-1]]


def rings(poly):
    return [ring(poly.exterior.coords), *[ring(h.coords) for h in poly.interiors]]


def projected(a, vector, distance):
    return [a[0] + vector[0] * distance, a[1] + vector[1] * distance]


def style_for(city, building, area, level):
    styles = city.get('styles', {})
    style = dict(styles.get('default', {}))
    height = building.get('h') or (building.get('lv') * level if building.get('lv') else None)
    levels = building.get('lv') or (height / level if height else None)
    quantities = {'H': height, 'Levels': levels, 'Area': area}
    for rule in styles.get('rules', []):
        conditions = rule.get('if') or {}
        matches = True
        for key, value in conditions.items():
            if key in ('type', 'use', 'mat'):
                matches &= building.get(key) in (value if isinstance(value, list) else [value])
            elif key in ('famous', 'cut'):
                matches &= bool(building.get(key)) == value
            elif key == 'name':
                matches &= bool(re.search(value, building.get('n', ''), re.I))
            elif key == 'unknownHeight':
                matches &= (height is None) == value
            elif key[:3] in ('min', 'max') and key[3:] in quantities:
                actual = quantities[key[3:]]
                matches &= actual is not None and (actual >= value if key[:3] == 'min' else actual <= value)
            else:
                matches = False
        if matches:
            style.update(rule.get('set', {}))
            if not rule.get('more'):
                break
    style.update(city.get('buildings', {}).get(building['id'], {}))
    return style


def building_floor(building, style, level):
    base = building.get('min', 0)
    levels = building.get('lv')
    explicit = building.get('h')
    storey = style.get('floor', level)
    height = style.get('height') or explicit or (levels or style.get('levels', 3)) * storey
    target = base + height / 3
    tall = height >= 24 or (levels or 0) >= 8
    if not tall:
        return base, round(min(storey, height), 3), False, False
    if levels:
        storey = height / levels
    elevations = sorted(z for z in building.get('floorElevations', []) if base <= z <= base + height - 2.25)
    if elevations:
        z = min(elevations, key=lambda floor: abs(floor - target))
        next_floor = next((floor for floor in elevations if floor > z), z + storey)
        return z, round(next_floor - z, 3), True, False
    return target, round(min(storey, height * 2 / 3), 3), True, True


def select_use(building, area, pois, tall):
    if building.get('detailedUse'):
        return building['detailedUse'], 'OSM building:use', False
    local = [p for p in pois if area.covers(Point(p['x'], p['y']))]
    matched = [p for p in local if p.get('level') in ('0', 0) or p.get('level') is None]
    if not tall and building.get('use'):
        return building['use'], 'OSM building tags; street-level layout inferred', True
    if not tall and matched:
        return matched[0]['kind'], 'OSM place within the footprint; floor association inferred', True
    if building.get('type') in ('office', 'house', 'apartments', 'retail', 'commercial'):
        return building['type'], 'OSM building type; current use inferred', True
    return ('office' if tall else 'house'), 'Illustrative use inferred from the building type and streetscape', True


# Keep the broad function useful even when only the original raw use survives.
PROGRAMMES = {
    'residence': 'home house apartment apartments residential detached terrace yes',
    'lodging': 'hotel hostel motel guest_house guesthouse inn',
    'exhibition': 'museum art gallery artwork arts_centre exhibition cultural_centre',
    'reading': 'library books school university educational_institution',
    'textiles': 'clothes shoes fabric leather boutique bag carpet sewing fashion_accessories',
    'pantry': 'bakery deli pastry beverages cheese supermarket greengrocer confectionery convenience wine food',
    'botanical': 'florist garden_centre',
    'dining': 'restaurant cafe bar pub ice_cream fast_food',
    'work': 'office company commercial',
    'reception': 'bank public townhall post_office government information ticket police travel_agency',
    'care': 'hospital dentist clinic pharmacy veterinary optician',
    'quiet': 'place_of_worship church shrine temple',
    'utilities': 'toilets public_bath parking storage_rental luggage_locker',
    'craft': 'jeweller jewelry crafts craft handicraft pottery antiques watches gift souvenir houseware',
}
PROGRAMME = {name: group for group, names in PROGRAMMES.items() for name in names.split()}


def programme(layout):
    use = re.split('[;,&]', layout.get('use') or '')[0].strip().lower().replace(' ', '_')
    return PROGRAMME.get(use, {'home': 'residence', 'office': 'work', 'shop': 'retail',
                               'cafe': 'dining', 'hall': 'public'}.get(layout.get('purpose'), 'public'))


def role(use):
    activity = programme({'use': use})
    return {
        'work': 'office', 'dining': 'cafe', 'residence': 'home', 'reading': 'reading',
        'lodging': 'lodging', 'exhibition': 'exhibition', 'reception': 'reception',
        'care': 'reception', 'quiet': 'hall', 'utilities': 'utility',
        'botanical': 'shop', 'textiles': 'shop', 'craft': 'shop', 'pantry': 'shop',
    }.get(activity, 'shop' if use in ('retail', 'shop', 'general', 'mall', 'variety_store',
                                      'marketplace', 'supermarket', 'wholesale') else 'hall')


def legacy_role(use):
    if use in ('office', 'commercial'):
        return 'office'
    if use in ('restaurant', 'cafe', 'bar', 'pub', 'fast_food', 'ice_cream'):
        return 'cafe'
    if use in ('house', 'apartments', 'residential', 'detached', 'terrace', 'yes', 'hotel'):
        return 'home'
    if use in ('place_of_worship', 'shrine', 'church', 'dentist', 'hospital', 'school'):
        return 'hall'
    return 'shop'


TERRAIN_ENTRANCE_FAILURES = (
    'no usable street-facing facade',
    'no pedestrian surface within entrance reach',
    'entrance approach obstructed, too steep or outside plot',
)
PREFERRED_DOOR_RISE = .22
WINDOW_GROUND_CLEARANCE = .18


def terrain_approach(at, doorstep, normal, outer, direction, distance, angled, shape, other, water, terrain):
    end = projected(outer, direction, max(.98 - distance, .34))
    bends = [doorstep] if angled else []
    apron = LineString([at, *bends, end]).buffer(.75, cap_style='flat', join_style='bevel')
    if max(abs(v) for v in apron.bounds) > terrain.half:
        return None
    clear = LineString([projected(at, normal, .035), *bends, end]).buffer(.75, cap_style='flat', join_style='bevel')
    if clear.intersects(other) or clear.intersects(water) or clear.intersection(shape).area > .015:
        return None
    if angled:
        # Inferred connections stay on walkable ground. Check local grade along the new path.
        span = math.dist(doorstep, end)
        samples = math.ceil(span / .35)
        previous = terrain.at(*doorstep)
        for i in range(1, samples + 1):
            level = terrain.at(*projected(doorstep, direction, span * i / samples))
            if abs(level - previous) > .25 * span / samples:
                return None
            previous = level
    return dict(approach=ring(apron.exterior.coords),
                approachKind='angled' if angled else 'direct',
                approachRoute=[point(*outer), point(*doorstep)])


def entrance(building, shape, walkable, other, water, mapped, terrain=None, extended=False):
    coords = building['ring']
    directions = 1 if shape.exterior.is_ccw else -1
    candidates = []
    progress = 0
    distances = (.45, .7, 1, 1.3, 1.6, 1.85)
    if terrain:
        distances += tuple(.45*i for i in range(5, 19))
        threshold = terrain.bases[building['id']] + building.get('min', 0)
    leans = (0, -.35, .35, -.75, .75, -1, 1) if extended else (0,)
    for i, a in enumerate(coords):
        b = coords[(i + 1) % len(coords)]
        length = math.dist(a, b)
        if length < 2:
            continue
        along = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
        normal = [along[1] * directions, -along[0] * directions]
        positions = [(length * fraction, False) for fraction in (.3, .5, .7, .2, .8)]
        if extended:
            intervals = math.ceil((length - 1.24) / .65)
            positions.extend((.62 + (length - 1.24) * j / intervals, False) for j in range(intervals + 1))
        line = LineString([a, b])
        for anchor in mapped:
            p = Point(anchor['p'])
            if line.distance(p) <= .45 and anchor.get('kind') not in ('emergency', 'service', 'exit', 'no'):
                positions.append((line.project(p), True))
        for offset, surveyed in positions:
            if not .62 <= offset <= length - .62:
                continue
            at = projected(a, along, offset)
            inner = projected(at, normal, -.76)
            if not shape.covers(Point(inner).buffer(RADIUS + .19)):
                continue
            progress = max(progress, 1)
            width = min(1.04, length * .38)
            height_gap = 0
            if terrain:
                doorstep = projected(at, normal, .62)
                outside_level = terrain.at(*doorstep)
                height_gap = abs(threshold - outside_level)
            for lean in leans:
                direction = [(n + lean * t) / math.hypot(1, lean) for n, t in zip(normal, along)]
                for distance in distances:
                    if lean and distance < 1.3:
                        continue
                    lateral = lean * (distance - .62)
                    reach = math.hypot(distance, lateral)
                    if lean and reach > distances[-1]:
                        break
                    outer = projected(projected(at, normal, distance), along, lateral)
                    if not walkable.covers(Point(outer)):
                        continue
                    details = {}
                    score = reach + abs(offset - length / 2) / length - (4 if surveyed else 0)
                    if terrain:
                        progress = max(progress, 2)
                        details = terrain_approach(at, doorstep, normal, outer, direction, distance, bool(lean),
                                                   shape, other, water, terrain)
                        if details is None:
                            continue
                        grade = terrain.facade_grade(projected(at, along, -width / 2 - .07),
                                                     projected(at, along, width / 2 + .07), normal)
                        sill = max(threshold, grade + .035)
                        details.update(thresholdZ=round(threshold, 3), outsideZ=round(outside_level, 3),
                                       facadeSill=round(sill - terrain.bases[building['id']], 3))
                        score += height_gap * 4
                        outer = doorstep
                    else:
                        approach = LineString([projected(at, normal, .08), outer]).buffer(.18, cap_style='flat')
                        if other.intersects(approach) or water.intersects(approach):
                            continue
                    item = dict(edge=i, at=point(*at), outside=point(*outer), inside=point(*inner),
                                along=along, normal=normal, offset=offset, width=width,
                                height=2.12, source='OSM entrance' if surveyed else 'Street approach inferred',
                                **details)
                    # A near-level doorway takes priority. Entry itself switches to the indoor floor.
                    candidates.append(((height_gap > PREFERRED_DOOR_RISE, score), item))
                    break
    winner = min(candidates, default=None, key=lambda item: item[0])
    return winner[1] if winner else None, progress


def make_windows(coords, door, height, curtain, storefront, ground_level, other, terrain=None, floor_z=0):
    segments = []
    shell = Polygon(coords)
    sign = 1 if shell.exterior.is_ccw else -1
    for i, a in enumerate(coords):
        b = coords[(i + 1) % len(coords)]
        length = math.dist(a, b)
        if length < 1.6:
            continue
        glazed = curtain or (storefront and ground_level and i == door['edge'])
        along = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
        normal = [along[1] * sign, -along[0] * sign]
        probes = [Point(projected([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], normal, d)) for d in (.2, .55)]
        if any(shell.covers(p) or other.intersects(p) for p in probes):
            continue
        slots = [(.23, length - .23)]
        if i == door['edge'] and ground_level:
            extent = door['width'] / 2 + .22
            slots = [(.23, door['offset'] - extent), (door['offset'] + extent, length - .23)]
        for low, high in slots:
            if high - low < 1.05:
                continue
            width = high - low if glazed else min(2.6, (high - low) * .86)
            start = (low + high - width) / 2
            # On a slope, use a run of separate panes so one uphill end cannot hide an entire storefront.
            bays = math.ceil(width / 2.8) if terrain and glazed else 1
            bay_width = width / bays
            for bay in range(bays):
                inset = .065 if bays > 1 else 0
                s = start + bay * bay_width + inset
                w = bay_width - inset * 2
                from_point = projected(a, along, s)
                to_point = projected(a, along, s + w)
                sill = .12 if glazed else .75
                lintel = round(height - .28 if glazed else min(2.2, height - .35), 3)
                if terrain:
                    grade = terrain.facade_grade(projected(from_point, along, -.05),
                                                 projected(to_point, along, .05), normal)
                    sill = max(sill, math.ceil((grade - floor_z + WINDOW_GROUND_CLEARANCE) * 1000) / 1000)
                    if lintel - sill < .55:
                        continue
                segments.append(dict(edge=i, s=round(s, 3), w=round(w, 3),
                                     fromPoint=point(*from_point), toPoint=point(*to_point),
                                     low=sill, high=lintel, panel=glazed,
                                     priority=0 if ground_level and i == door['edge'] else 1))
    segments.sort(key=lambda window: (window['priority'], -window['w']))
    return segments if curtain or storefront else segments[:2]


def open_section(shape, entry, windows, transform, inverse, max_area):
    local = affine_transform(shape, transform)
    local_entry = affine_transform(entry, transform)
    x, y = local_entry.x, local_entry.y
    required = local_entry.buffer(.56)
    glass = [affine_transform(LineString([w['fromPoint'], w['toPoint']]), transform) for w in windows]
    options = []
    for depth in (math.sqrt(max_area) * .65, math.sqrt(max_area), math.sqrt(max_area) * 1.38):
        width = max_area / depth
        for dx in (-.70, -.50, -.30):
            for dy in (-.65, -.35, -.12):
                frame = box(x + dx * width, y + dy * depth, x + (dx + 1) * width, y + (dy + 1) * depth)
                for section in polygons(local.intersection(frame)):
                    if not section.covers(required):
                        continue
                    views = sum(section.buffer(.006).intersection(line).length for line in glass)
                    if glass and views < 1.5:
                        continue
                    score = section.area / max_area + min(.5, views / 65)
                    options.append((score, section))
    if not options:
        return None
    return affine_transform(max(options, key=lambda option: option[0])[1], inverse)


def openings_in_section(shape, source_windows):
    result = []
    coords = ring(shape.exterior.coords)
    for edge, a in enumerate(coords):
        b = coords[(edge + 1) % len(coords)]
        line = LineString([a, b])
        if line.length < 1.02:
            continue
        for window in source_windows:
            ux, uy = [(v - u) / line.length for u, v in zip(a, b)]
            ax, ay = window['fromPoint']
            bx, by = window['toPoint']
            if max(abs((x - a[0]) * uy - (y - a[1]) * ux) for x, y in ((ax, ay), (bx, by))) > .015:
                continue
            offsets = sorted(((x - a[0]) * ux + (y - a[1]) * uy for x, y in ((ax, ay), (bx, by))))
            low, high = max(.10, offsets[0]), min(line.length - .10, offsets[1])
            if high - low < 1:
                continue
            result.append({**window, 'edge': edge, 's': round(low, 3), 'w': round(high - low, 3),
                           'fromPoint': point(*projected(a, (ux, uy), low)),
                           'toPoint': point(*projected(a, (ux, uy), high))})
    return sorted(result, key=lambda window: window['w'], reverse=True)[:24]


def clear_floor(floor, obstacles, targets, preserve=None):
    area = floor.difference(unary_union(obstacles)).buffer(-RADIUS - .025, join_style='mitre')
    parts = polygons(area)
    connected = next((p for p in parts if all(p.covers(goal) for goal in targets)), None)
    if connected is not None and preserve is not None:
        if any(p is not connected and p.area > 4 and p.intersection(preserve).area > 4 for p in parts):
            return None
    return connected


def plan_rooms(floor, entry, window_goals, purpose, requested):
    """Try cross walls with passable doorways. Keep the entrance and at least one window connected."""
    xlo, ylo, xhi, yhi = floor.bounds
    width, depth = xhi - xlo, yhi - ylo
    walls, portals = [], []
    splits = (.31, .61) if floor.area > 230 else (.61,) if floor.area > 56 else ()
    # Keep enough depth and area for doors, furniture and access in each requested room.
    room_count = min(len(requested or ()), int(depth / 5.8), int(floor.area / 45))
    expanded = room_count > 3
    connected = clear_floor(floor, [], [entry, *window_goals])
    if expanded:
        splits = tuple(i / room_count for i in range(1, room_count))
    for fraction in splits:
        if depth < 7.8 or width < 4.2:
            break
        nominal = ylo + depth * fraction
        spacing = depth / room_count if expanded else 0
        shift = min(2, spacing * .22)
        for y in (nominal, nominal-shift, nominal+shift) if expanded else (nominal,):
            if abs(y - entry.y) < 2.5:
                continue
            band = floor.intersection(box(xlo - .1, y - .075, xhi + .1, y + .075))
            if band.area < .40:
                continue
            points = [0, (xlo + xhi) / 2, xlo + width * .32, xlo + width * .68]
            if expanded:
                crossing = floor.intersection(LineString([(xlo - .1, y), (xhi + .1, y)]))
                if crossing.geom_type == 'LineString':
                    segments = [crossing]
                else:
                    segments = [part for part in getattr(crossing, 'geoms', ()) if part.geom_type == 'LineString']
                for segment in sorted(segments, key=lambda part: part.length, reverse=True):
                    if segment.length >= 2.2:
                        points.extend(segment.interpolate(ratio, normalized=True).x for ratio in (.5, .25, .75))
                if portals:
                    points.insert(0, portals[-1].x)
            for x in points:
                doors = [Point(x, y - .70), Point(x, y + .70)]
                if not floor.covers(LineString(doors).buffer(.56)):
                    continue
                # A cut across a concave floor can cross several disconnected wings.
                # Install this wall on the wing that contains its doorway.
                strip = next((p for p in polygons(band) if p.covers(Point(x, y))), None)
                if strip is None:
                    continue
                solid = polygons(strip.difference(box(x - .78, y - .25, x + .78, y + .25)))
                goals = [entry, *window_goals, *portals, *doors]
                if solid:
                    walkable = clear_floor(floor, [*walls, *solid], goals, preserve=connected)
                    if walkable is not None:
                        walls.extend(solid)
                        portals.extend(doors)
                        connected = walkable
                        break
            else:
                continue
            break
    # Rooms are identified using the doorway positions even though the rendered walls have passable gaps.
    divisions = sorted({round((a.y + b.y) / 2, 4) for a, b in zip(portals[::2], portals[1::2])})
    bounds = [ylo-.01, *divisions, yhi+.01]
    rooms = []
    for low, high in zip(bounds, bounds[1:]):
        parts = sorted(polygons(floor.intersection(box(xlo-.01, low, xhi+.01, high))),
                       key=lambda part: part.area, reverse=True)
        if connected is not None:
            parts = [part for part in parts if part.intersection(connected).area >= 1]
        if parts:
            rooms.append(parts[0])
            rooms.extend(part for part in parts[1:] if part.area >= 12)
    if not rooms:
        rooms = [floor]
    arrival = next((i for i, region in enumerate(rooms) if region.covers(entry)), 0)
    room_order = sorted(range(len(rooms)), key=lambda i: abs(i - arrival))
    defaults = {
        'office': ('work', 'meeting', 'lounge'),
        'cafe': ('service', 'dining', 'dining'),
        'shop': ('sales', 'display', 'stock'),
        'home': ('living', 'dining', 'living'),
        'hall': ('hall', 'lounge', 'hall'),
        'reading': ('library', 'study', 'lounge'),
        'exhibition': ('exhibit', 'exhibit', 'lounge'),
        'reception': ('lobby', 'work', 'meeting'),
        'lodging': ('lobby', 'lounge', 'study'),
        'utility': ('utility', 'utility', 'stock'),
    }[purpose]
    if len(rooms) == 1:
        defaults = ({'cafe':'dining', 'shop':'sales'}.get(purpose, defaults[0]),)
    labels = requested or defaults
    return walls, portals, [(labels[min(index, len(labels)-1)], rooms[i]) for index, i in enumerate(room_order)]


FURNITURE = {
    'counter': (1.8, .55, .96), 'shelf': (1.45, .36, 1.55), 'cabinet': (1.38, .40, .89),
    'desk': (1.45, .94, .75), 'workstation': (3.1, 2.7, .76), 'meeting': (3.5, 2.6, .76),
    'bistro': (1.68, 1.56, .75), 'smallTable': (.73, .65, .72), 'bench': (1.28, .41, .46),
    'sofa': (1.85, .78, .78), 'lounge': (2.7, 1.9, .78), 'plant': (.42, .42, .91),
}


def furniture_access(free, room, x, y, width, depth):
    options = [Point(x-width/2-.48, y), Point(x+width/2+.48, y),
               Point(x, y-depth/2-.48), Point(x, y+depth/2+.48)]
    return next((point for point in options if free.covers(point) and room.covers(point)), None)


def furnish_rooms(floor, rooms, walls, entry, targets, reserved, requests, purpose=None, layout_key=None):
    from interior_edits import furniture_id

    style = None
    if layout_key is not None and not requests:
        style = int.from_bytes(blake2s(str(layout_key).encode(), digest_size=4).digest(), 'little')
    props = []
    # Access cores remain available before any large pieces are tried.
    keep_clear = unary_union([p.buffer(.58) for p in [entry, *reserved]])
    for index, (use, room) in enumerate(rooms):
        xlo, ylo, xhi, yhi = room.bounds
        width, depth = xhi - xlo, yhi - ylo
        area = room.area
        if use == 'dining' and purpose == 'home':
            defaults = [('bistro' if area > 17 else 'smallTable', 1), ('cabinet', 1),
                        ('shelf', int(area > 27)), ('plant', 1)]
        elif use == 'living' and purpose == 'home':
            defaults = [('lounge' if area > 25 else 'sofa' if area > 12 else 'bench', 1),
                        ('cabinet', 1), ('desk', int(area > 32)), ('shelf', int(area > 42)), ('plant', 1)]
        elif use == 'exhibit':
            defaults = [('shelf', max(1, min(7, int(area/24)))), ('bench', int(area > 32)),
                        ('smallTable', min(2, int(area/65)))]
        elif use == 'library':
            defaults = [('shelf', min(8, max(1, int(area/14)))), ('desk', min(4, max(1, int(area/28))))]
        elif use == 'study':
            defaults = [('desk', min(5, max(1, int(area/24)))), ('shelf', 2), ('plant', 1)]
        elif use == 'lobby':
            defaults = [('counter', 1), ('sofa' if area > 30 else 'bench', 1), ('plant', 1)]
        elif use == 'utility':
            defaults = [('cabinet', 2), ('bench', 1)]
        elif use == 'display' and purpose == 'shop':
            defaults = [('shelf', min(6, max(1, int(area/20)))), ('smallTable', 1), ('bench', int(area > 30))]
        elif use == 'stock' and purpose == 'shop':
            defaults = [('shelf', min(10, max(1, int(area/12)))), ('cabinet', 1)]
        elif use in ('work', 'office'):
            defaults = [('workstation' if area > 85 else 'desk', min(13, max(1, int(area / 27)))),
                        ('cabinet', min(2, max(1, int(area / 105)))), ('plant', 2 if area > 45 else 1)]
        elif use == 'meeting':
            defaults = [('meeting' if area > 32 else 'desk', min(3, max(1, int(area / 75)))),
                        ('cabinet', 2), ('plant', 2)]
        elif use in ('service', 'dining'):
            defaults = [('counter', int(index == 0)), ('shelf', int(index == 0)),
                        ('bistro' if area > 33 else 'smallTable', min(24, max(1, int(area / 8)))),
                        ('bench', min(4, max(1, int(area / 28)))), ('plant', min(4, max(1, int(area / 40))))]
        elif use in ('sales', 'display', 'stock'):
            defaults = [('counter', int(index == 0)), ('shelf', min(18, max(1, int(area / 10)))), ('plant', 1)]
        else:
            defaults = [('lounge' if area > 48 else 'sofa' if area > 25 else 'bench', min(8, max(1, int(area / 24)))),
                        ('cabinet', min(5, max(1, int(area / 28)))), ('plant', 1)]
            if use == 'living' and 15 < area < 44:
                defaults.append(('smallTable', 1))
        requested = requests.get(use, {})
        if requested:
            defaults = [(kind, max(0, min(30, int(count)))) for kind, count in requested.items() if kind in FURNITURE]
        for kind, count in defaults:
            length, deep, height = FURNITURE[kind]
            wall_item = kind in ('counter', 'shelf', 'cabinet', 'bench', 'plant', 'sofa', 'smallTable')
            slots = []
            for turn in (False, True):
                w, d = (deep, length) if turn else (length, deep)
                cols = max(1, min(13, int(width / (w + 1.05))))
                rows = max(1, min(13, int(depth / (d + 1.05))))
                xs = [xlo + width * (i + .5) / cols for i in range(cols)]
                ys = [ylo + depth * (i + .5) / rows for i in range(rows)]
                side = [(x, y) for x in (xlo+w/2+.25, xhi-w/2-.25) for y in ys]
                ends = [(x, y) for x in xs for y in (ylo+d/2+.25, yhi-d/2-.25)]
                grid = [(x, y) for y in ys for x in xs]
                if wall_item:
                    positions = side + ends + grid
                else:
                    positions = grid + ends
                slots.extend((x, y, w, d, turn) for x, y in positions)
            if not requested and purpose and slots:
                # A domestic focal group faces the open floor. Shelving runs along
                # the wall. Leave aisles on the direct approach to an opening.
                if style is not None:
                    # Pick a side bay, a crossing or a window end. The key only
                    # ranks candidates. The same geometric/access tests follow.
                    bias = ((style >> (index % 6)*4) + index) % 9
                    ax = (.23, .5, .77)[bias % 3]
                    ay = (.26, .5, .74)[bias // 3]
                    if wall_item:
                        ax, ay = 1-ax, 1-ay
                    focal_x, focal_y = xlo+width*ax, ylo+depth*ay
                    across = (style >> (index+7)) & 1

                    def score(slot):
                        x, y, w, d, turned = slot
                        gap = min(x-xlo, xhi-x)-w/2 if turned else min(y-ylo, yhi-y)-d/2
                        offset = math.hypot((x-focal_x)/width, (y-focal_y)/depth)
                        return offset + .14*(turned != across) + (.65*max(0, gap-.25) if wall_item else 0)

                    slots.sort(key=score)
                elif (purpose == 'home' and kind in ('lounge', 'bistro')) or use == 'exhibit':
                    centre = room.representative_point()
                    slots.sort(key=lambda p: math.hypot(p[0]-centre.x, p[1]-centre.y))
                elif kind in ('shelf', 'cabinet', 'sofa'):
                    def wall_gap(slot):
                        x, y, w, d, turn = slot
                        return min(x-xlo, xhi-x)-w/2 if turn else min(y-ylo, yhi-y)-d/2
                    slots.sort(key=wall_gap)
            added = 0
            for x, y, w, d, turn in slots:
                if added >= count:
                    break
                footprint = box(x-w/2, y-d/2, x+w/2, y+d/2)
                if not room.covers(footprint.buffer(.09)) or footprint.intersects(keep_clear):
                    continue
                obstacles = [*walls, *(p['footprint'] for p in props)]
                if any(o.intersects(footprint.buffer(.22)) for o in obstacles):
                    continue
                access = None
                free = clear_floor(floor, [*obstacles, footprint], targets)
                if free is None:
                    continue
                if kind not in ('plant', 'cabinet', 'shelf'):
                    access = furniture_access(free, room, x, y, w, d)
                    if access is None:
                        continue
                    targets.append(access)
                props.append(dict(id=furniture_id(kind, x, y, w, d), kind=kind, footprint=footprint,
                                  height=height, turn=turn, room=index, access=access))
                added += 1
    return props


def furniture_position(footprint, to_scene):
    center = affine_transform(footprint.centroid, to_scene)
    return tuple(round(coordinate, 6) for coordinate in center.coords[0])


def translate_furniture(rooms, walls, entry, reserved, props, edits, building_id, to_room):
    from interior_edits import InteriorEditError

    furniture = {prop['id']: prop for prop in props}
    if len(furniture) != len(props):
        raise InteriorEditError(f'{building_id} has ambiguous source furniture IDs')
    keep_clear = unary_union([point.buffer(.58) for point in [entry, *reserved]])
    # A scene displacement uses only the linear part of the scene-to-room transform.
    ux, uy, ix, iy = to_room[:4]
    for object_id, edit in edits.items():
        target = f'{building_id}/{object_id}'
        if object_id not in furniture:
            raise InteriorEditError(f'unknown furniture {target}')
        prop = furniture[object_id]
        source = prop['source_position_m']
        if any(abs(a - b) > 1e-6 for a, b in zip(source, edit.expected_position_m)):
            raise InteriorEditError(f'source position mismatch for {target}. Current source is {source}')

        dx, dy = edit.translation_m
        local_dx, local_dy = ux * dx + uy * dy, ix * dx + iy * dy
        xlo, ylo, xhi, yhi = prop['footprint'].bounds
        moved_bounds = (xlo + local_dx, ylo + local_dy, xhi + local_dx, yhi + local_dy)
        room = rooms[prop['room']][1]
        left, bottom, right, top = room.bounds
        if not (left <= moved_bounds[0] <= moved_bounds[2] <= right
                and bottom <= moved_bounds[1] <= moved_bounds[3] <= top):
            raise InteriorEditError(f'{target} would leave its room')
        footprint = box(*moved_bounds)
        if not room.covers(footprint.buffer(.09)):
            raise InteriorEditError(f'{target} would leave its room or its required boundary clearance')
        if footprint.intersects(keep_clear):
            raise InteriorEditError(f'{target} would block an entry or interior doorway')
        furniture[object_id] = {**prop, 'footprint': footprint}

    for object_id in edits:
        clearance = furniture[object_id]['footprint'].buffer(.22)
        if any(wall.intersects(clearance) for wall in walls):
            raise InteriorEditError(f'{building_id}/{object_id} would collide with a wall')
        for other_id, other in furniture.items():
            if other_id != object_id and other['footprint'].intersects(clearance):
                raise InteriorEditError(f'{building_id}/{object_id} would collide with furniture {other_id}')
    return list(furniture.values())


def edited_furniture_targets(walkable, rooms, props, edits, building_id):
    from interior_edits import InteriorEditError

    targets = []
    for prop in props:
        access = prop['access']
        if access is None:
            continue
        if prop['id'] in edits or not walkable.covers(access):
            xlo, ylo, xhi, yhi = prop['footprint'].bounds
            access = furniture_access(walkable, rooms[prop['room']][1],
                                      (xlo+xhi)/2, (ylo+yhi)/2, xhi-xlo, yhi-ylo)
        if access is None:
            raise InteriorEditError(f'{building_id}/{prop["id"]} would have no reachable access point')
        prop['access'] = access
        targets.append(access)
    return targets


def street_view(scene, windows, floor, transform, z, walkable, building_id):
    # Find a pane and angle that can see mapped street geometry below a high floor.
    eye = z + 1.65
    blockers = []
    for building in scene['buildings']:
        if building['id'] == building_id or building.get('of') == building_id:
            continue
        footprint = Polygon(building['ring'], building.get('holes', []))
        if footprint.is_valid:
            height = building.get('h') or (building.get('lv') or 3) * scene['meta'].get('level', 3.2)
            blockers.append((footprint, height))
    choices = []
    for window in windows:
        a, b = window['fromPoint'], window['toPoint']
        length = math.dist(a, b)
        along = [(v - u) / length for u, v in zip(a, b)]
        for ratio in (.5, .24, .76):
            mid = projected(a, along, length * ratio)
            for sign in (1, -1):
                normal = (along[1]*sign, -along[0]*sign)
                origin = Point(projected(mid, normal, -.50))
                if not floor.covers(affine_transform(origin, transform)):
                    continue
                for angle in (0, 18, -18, 36, -36, 50, -50):
                    bearing = math.atan2(normal[1], normal[0]) + math.radians(angle)
                    direction = (math.cos(bearing), math.sin(bearing))
                    for pitch in (57, 61, 65, 53):
                        slope = math.tan(math.radians(pitch))
                        pane_distance = .5 / math.cos(math.radians(angle))
                        pane_point = projected(origin.coords[0], direction, pane_distance)
                        along_pane = (pane_point[0]-a[0])*along[0] + (pane_point[1]-a[1])*along[1]
                        if not .06 < along_pane < length - .06:
                            continue
                        pane_height = 1.65 - pane_distance * slope
                        if not window['low'] + .025 < pane_height < window['high'] - .025:
                            continue
                        target = Point(projected(origin.coords[0], direction, eye / slope))
                        if not walkable.covers(target):
                            continue
                        line = LineString([origin.coords[0], target.coords[0]])
                        obscured = False
                        for footprint, height in blockers:
                            if line.intersects(footprint):
                                obstruction = line.intersection(footprint)
                                if eye - slope * line.project(nearest_points(target, obstruction)[1]) < height + .35:
                                    obscured = True
                                    break
                        if not obscured:
                            score = min(3, walkable.boundary.distance(target)) - abs(angle)*.023 - abs(pitch-59)*.045
                            choices.append((score, origin, target, pitch))
    return max(choices, default=None, key=lambda item: item[0])


def layout_for(scene, city, building, shape, other, walkable, water, parts=(), above_ground=(), stage='complete', terrain=None, entrance_blockers=None, edits=None):
    level = scene['meta'].get('level', 3.2)
    style = style_for(city, building, shape.area, level)
    floor_z, storey, tall, inferred_level = building_floor(building, style, level)
    floor_z = round(floor_z, 3)
    blockers = entrance_blockers if terrain else other
    mapped = scene.get('entrances', [])
    door, progress = entrance(building, shape, walkable, blockers, water, mapped, terrain)
    if terrain and (not door or abs(door['thresholdZ'] - door['outsideZ']) > PREFERRED_DOOR_RISE):
        alternate, extended_progress = entrance(building, shape, walkable, blockers, water, mapped, terrain, extended=True)
        door = alternate or door
        if not door:
            return None, TERRAIN_ENTRANCE_FAILURES[max(progress, extended_progress)]
    if not door:
        return None, 'no reachable entrance'
    config = city.get('interiors') or {}
    design = (config.get('buildings') or {}).get(building['id'], {})
    if tall and parts:
        section = unary_union([part for b, part in parts
                               if b.get('min', 0) <= floor_z + .05 and (b.get('h') or 0) >= floor_z + storey - .05])
        if not polygons(section):
            return None, 'no building parts span the representative floor'
        shape = max(polygons(section), key=lambda p: p.area)
    building_outline = ring(shape.exterior.coords)
    gross_area = shape.area
    if storey < 2.25:
        return None, 'insufficient usable space'
    use, evidence, inferred = select_use(building, shape, scene.get('pois', []), tall)
    if design.get('use'):
        use, evidence, inferred = design['use'], 'Project brief', False
    purpose = role(use)
    curtain = style.get('facade') == 'glass' or building.get('mat') == 'glass'
    storefront = (style.get('shop') in ('street', 'poi') and purpose in ('shop', 'cafe') and
                  style.get('facade') not in ('timber', 'temple', 'civic'))
    height = min(storey, max(2.25, design.get('netHeight', 3.05 if tall else storey)))
    ceiling = round(floor_z + height, 3)
    finish_key = 'glass' if curtain else style.get('facade')
    if finish_key not in FINISHES:
        finish_key = {'office': 'glass', 'civic': 'painted', 'temple': 'timber',
                      'shophouse': 'painted'}.get(finish_key, 'house')
    finish = {**FINISHES[finish_key], **config.get('finish', {}),
              **config.get('facades', {}).get(finish_key, {}), **design.get('finish', {})}
    neighbours = unary_union([p for b, p in above_ground
                              if (b.get('h') or 0) >= floor_z + height * .5]) if tall else other
    world_floor = floor_z + terrain.bases[building['id']] if terrain else floor_z
    source_windows = make_windows(building_outline, door, height, curtain, storefront, not tall, neighbours,
                                  terrain, world_floor)
    if not source_windows and not terrain:
        return None, 'no exposed window'

    ux, uy = door['along']
    ix, iy = [-v for v in door['normal']]
    x0, y0 = door['at']
    if tall:
        safe = shape.buffer(-.93)
        if safe.is_empty:
            return None, 'no safe representative floor standing point'
        desired = Point(projected(door['at'], door['normal'], -1.7))
        inside = desired if safe.covers(desired) else nearest_points(desired, safe)[1]
        x0, y0 = projected(inside.coords[0], door['normal'], .76)
    transform = [ux, uy, ix, iy, -x0 * ux - y0 * uy, -x0 * ix - y0 * iy]
    inverse = [ux, ix, uy, iy, x0, y0]
    entry = Point(0, .76)
    target_area = design.get('maxOpenArea', config.get('maxOpenArea', 820 if tall else None))
    if target_area is not None and not design.get('fullFloor', False):
        max_area = max(50, float(target_area))
        if gross_area > max_area * 1.35:
            arrival = affine_transform(entry, inverse)
            for scale in (1, 1.25, 1.55, 1.9, 2.35):
                if max_area * scale >= gross_area * .88:
                    break
                section = open_section(shape, arrival, source_windows, transform, inverse, max_area * scale)
                if section is not None and (not source_windows or openings_in_section(section, source_windows)):
                    shape = section
                    break
    partial = shape.area < gross_area - .1
    coords = ring(shape.exterior.coords)
    windows = openings_in_section(shape, source_windows) if partial else source_windows[:24]
    if not windows and not terrain:
        return None, 'no exposed window in the open section'
    if partial and not tall:
        segments = [LineString([a, coords[(i+1) % len(coords)]]) for i, a in enumerate(coords)]
        edge = min(range(len(segments)), key=lambda i: segments[i].distance(Point(door['at'])))
        if segments[edge].distance(Point(door['at'])) > .018:
            return None, 'open section does not keep the street entrance'
        door['edge'] = edge
        door['offset'] = segments[edge].project(Point(door['at']))
    floor = affine_transform(shape.buffer(-.17, join_style='mitre'), transform)
    floor = next((p for p in polygons(floor) if p.covers(entry.buffer(RADIUS + .027))), None)
    if floor is None:
        return None, 'no safe interior standing point'
    safe = floor.buffer(-RADIUS - .045)
    window_goals = []
    street_sightline = None
    if tall:
        view = street_view(scene, windows, safe, transform, floor_z, walkable, building['id'])
        if view:
            _, window_origin, street_target, pitch = view
            local_origin = affine_transform(window_origin, transform)
            if clear_floor(floor, [], [entry, local_origin]) is not None:
                window_goals.append(local_origin)
                street_sightline = {'at': point(*window_origin.coords[0]), 'target': point(*street_target.coords[0]), 'pitch': -pitch}
    for window in sorted(windows, key=lambda w: math.dist(w['fromPoint'], door['at'])):
        if len(window_goals) >= (2 if floor.area > 80 else 1):
            break
        a, b = [affine_transform(Point(window[k]), transform) for k in ('fromPoint', 'toPoint')]
        mid = LineString([a, b]).interpolate(.5, normalized=True)
        dx, dy = b.x - a.x, b.y - a.y
        length = math.hypot(dx, dy)
        if length < .1:
            continue
        for sign in (-1, 1):
            goal = Point(mid.x - sign * dy * .64 / length, mid.y + sign * dx * .64 / length)
            if safe.covers(goal) and clear_floor(floor, [], [entry, goal]) is not None:
                if not window_goals or all(p.distance(goal) > 4 for p in window_goals):
                    window_goals.append(goal)
                break

    if not window_goals and not terrain:
        return None, 'no walkable viewing point at a window'
    walls, portals, rooms = plan_rooms(floor, entry, window_goals, purpose, design.get('zones'))
    room_goals = []
    base_targets = [entry, *window_goals, *portals]
    reachable = clear_floor(floor, walls, base_targets)
    if reachable is None:
        return None, 'no connected walkable floor'
    for _, room in rooms:
        inside = polygons(reachable.intersection(room.buffer(-.30)))
        if not inside:
            inside = polygons(reachable.intersection(room))
        if inside:
            room_goals.append(max(inside, key=lambda component: component.area).representative_point())
    targets = [*base_targets, *room_goals]
    reserved = [*window_goals, *portals]
    fixed_targets = targets[:]
    props = []
    if stage != 'shell':
        requests = design.get('furniture', {})
        layout_key = None if requests or design.get('zones') else building['id']
        props = furnish_rooms(floor, rooms, walls, entry, targets, reserved, requests, purpose, layout_key)
        if edits and layout_key is not None and not set(edits).issubset(p['id'] for p in props):
            # Edits exported before bay selection address the former base plan.
            targets = fixed_targets[:]
            props = furnish_rooms(floor, rooms, walls, entry, targets, reserved, requests, purpose)
        if edits and not set(edits).issubset(p['id'] for p in props):
            # A v1 overlay can still address a piece from the original placement
            # scheme. All existing source/clearance validations still apply.
            _, _, legacy = plan_rooms(floor, entry, window_goals, legacy_role(use), design.get('zones'))
            targets = fixed_targets[:]
            rooms = legacy
            props = furnish_rooms(floor, rooms, walls, entry, targets, reserved, requests)
        for prop in props:
            prop['source_position_m'] = furniture_position(prop['footprint'], inverse)
    if edits:
        from interior_edits import InteriorEditError
        props = translate_furniture(rooms, walls, entry, reserved, props, edits, building['id'], transform)
        targets = fixed_targets
    free = clear_floor(floor, [*walls, *(p['footprint'] for p in props)], targets)
    if edits:
        if free is None:
            raise InteriorEditError(f'{building["id"]} would lose access to a doorway or window')
        targets.extend(edited_furniture_targets(free, rooms, props, edits, building['id']))
    if free is None or free.area < 1.1:
        return None, 'no connected walkable floor'

    def world(geometry):
        return affine_transform(geometry, inverse)

    def world_point(p):
        return point(*world(p).coords[0])

    doors = [world_point(Point(a.x, (a.y + b.y) / 2)) for a, b in zip(portals[::2], portals[1::2])]
    if not shape.buffer(.001).covers(world(free)) or any(not shape.covers(world(p['footprint'])) for p in props):
        return None, 'geometry outside the building'
    # The browser reads coordinates rounded to millimetres. Apply the same grid
    # to the polygon as a whole so rounding cannot leave crossovers or slivers.
    published = polygons(set_precision(world(free), .001))
    rounded_goals = unary_union([Point(world_point(p)) for p in targets])
    free_geometry = next((section for section in published if section.covers(rounded_goals)), None)
    if free_geometry is None:
        return None, 'no connected walkable floor at export precision'
    world_props = []
    for prop in props:
        lo_x, lo_y, hi_x, hi_y = prop['footprint'].bounds
        corners = [(lo_x, lo_y), (hi_x, lo_y), (hi_x, hi_y), (lo_x, hi_y)]
        if prop['turn']:
            corners = corners[1:] + corners[:1]
        item = dict(id=prop['id'], kind=prop['kind'], ring=[world_point(Point(p)) for p in corners],
                    height=prop['height'], source_position_m=prop['source_position_m'],
                    position_m=furniture_position(prop['footprint'], inverse))
        if prop['access'] is not None:
            item['access_point_m'] = world_point(prop['access'])
        world_props.append(item)
    entry_directions = [(math.sin(math.radians(a)), math.cos(math.radians(a)))
                        for a in (0, 18, -18, 36, -36, 54, -54, 70, -70, 82, -82)]
    def entry_clearance(d):
        ray = LineString([entry.coords[0], (entry.x + d[0]*9, entry.y + d[1]*9)])
        hit = ray.intersection(free.boundary)
        return 8 if hit.is_empty else min(8, entry.distance(hit))
    partitions = unary_union(walls)
    visible = []
    for prop in props:
        centre = prop['footprint'].centroid
        length = entry.distance(centre)
        ray = LineString([entry, centre])
        if .9 < length < 15 and floor.buffer(.001).covers(ray) and not partitions.intersects(ray):
            visible.append(((centre.x-entry.x)/length, (centre.y-entry.y)/length, length))

    def entry_score(d):
        clearance = entry_clearance(d)
        if clearance < .65:
            return -1
        content = sum(max(0, x*d[0]+y*d[1]-.71)*6/(1+distance*.17) for x, y, distance in visible)
        return min(4.5, clearance) + min(4, content)*(2.9 if tall else 1.3) - (1-d[1])*.65

    fx, fy = max(entry_directions, key=entry_score)
    entry_heading = [round(ux*fx+ix*fy, 5), round(uy*fx+iy*fy, 5)]
    fixtures = []
    if stage in ('finish', 'complete'):
        entry_lamp = Point(entry.x + fx*1.8, entry.y + fy*1.8)
        has_entry_lamp = floor.buffer(-.65).covers(entry_lamp) and (
            partitions.is_empty or partitions.distance(entry_lamp) > .7)
        if has_entry_lamp:
            fixtures.append(world_point(entry_lamp))
        for _, room in rooms:
            lo_x, lo_y, hi_x, hi_y = room.bounds
            cols = max(1, min(6, math.ceil((hi_x-lo_x)/5.8)))
            rows = max(1, min(6, math.ceil((hi_y-lo_y)/5.8)))
            previous_count = len(fixtures)
            safe_area = room.buffer(-.78)
            for col in range(cols):
                for row in range(rows):
                    p = Point(lo_x + (hi_x-lo_x)*(col+.5)/cols, lo_y + (hi_y-lo_y)*(row+.5)/rows)
                    if safe_area.covers(p) and (not has_entry_lamp or p.distance(entry_lamp) > 1.65):
                        fixtures.append(world_point(p))
            if len(fixtures) == previous_count and room.area > 5:
                fixtures.append(world_point(room.representative_point()))
    triangles = [ring(p.exterior.coords) for p in constrained_delaunay_triangles(shape).geoms]
    door['inside'] = world_point(entry)
    door['heading'] = entry_heading
    door['width'] = round(door['width'], 3)
    label = design.get('label') or building.get('n') or next((p['name'] for p in scene.get('pois', [])
                                      if shape.covers(Point(p['x'], p['y'])) and p['kind'] == use), None) or {
                                          'home': 'House', 'shop': 'Shop', 'cafe': 'Dining room',
                                          'office': 'Office', 'hall': 'Hall', 'reading': 'Reading room',
                                          'lodging': 'Lodging', 'exhibition': 'Exhibition',
                                          'reception': 'Reception', 'utility': 'Utility room'}[purpose]
    body = style.get('wall', ['#e7d8c0'])
    if isinstance(body, list):
        body = body[0]
    zones = [dict(use=purpose_, outline=rings(world(room)), area=round(room.area, 1))
             for purpose_, room in rooms]
    if stage in ('shell', 'furniture'):
        finish.update(wall='#dedbd3', floor='#aca89f', ceiling='#eeeae0',
                      pattern='plain', wallPattern='plain', ceilingPattern='plain')
    layout = dict(id=building['id'], label=label, door=door, outline=rings(shape), floor=floor_z, ceiling=ceiling,
                  storey=round(storey, 3), stage=stage, partial=partial, use=use, purpose=purpose, evidence=evidence,
                  inferred=inferred, inferredLevel=inferred_level, tall=tall, windows=windows, triangles=triangles,
                  walkable=rings(free_geometry), partitions=[rings(world(p))[0] for p in walls],
                  interiorDoors=doors, windowGoals=[world_point(p) for p in window_goals], streetSightline=street_sightline,
                  furniture=world_props, fixtures=fixtures, goals=[world_point(p) for p in targets], finish=finish, wall=body,
                  facadeMask=[rings(p) for p in polygons(shape.buffer(-.21))] if tall and parts else [],
                  zones=zones, grossArea=round(gross_area, 1), openArea=round(shape.area, 1),
                  buildingOutline=building_outline,
                  roof=round(max(floor_z + storey, building.get('h') or (building.get('lv') or style.get('levels', 3)) *
                                 style.get('floor', scene['meta'].get('level', 3.2))), 3),
                  marker=point(*shape.representative_point().coords[0]))
    if terrain:
        layout['groundOffset'] = terrain.bases[building['id']]
    return layout, None


def generate(scene, city, selected=(), limit=None, custom_landmarks=False, stage='complete', edits_by_building=None):
    terrain = None
    if scene.get('terrain'):
        from city_terrain import TerrainHeight
        terrain = TerrainHeight(scene['terrain'])
    shapes = {b['id']: Polygon(b['ring'], b.get('holes', [])) for b in scene['buildings']}
    buildings = unary_union([p for p in shapes.values() if p.is_valid and p.area])
    def surface(keys):
        parts = []
        for key in keys:
            for r in scene.get(key, []):
                p = Polygon(r[0], r[1:])
                parts.extend(polygons(p if p.is_valid else make_valid(p)))
        return unary_union(parts)

    transport = surface(('walk', 'paths', 'roads'))
    walkable = transport.difference(buildings).buffer(-RADIUS)
    water = surface(('water',))
    groups = defaultdict(list)
    for b in scene['buildings']:
        shape = shapes[b['id']]
        if b.get('of') and shape.is_valid:
            groups[b['of']].append((b, shape))
    parents = {}
    for source in scene.get('buildingOutlines', []):
        parts = groups.get(source['id'], [])
        if not parts or any(part.get('cut') for part, _ in parts):
            continue
        tallest = max((b for b, _ in parts), key=lambda b: b.get('h') or 0)
        parents[source['id']] = {**source, 'h': source.get('h') or tallest.get('h'),
                                 'lv': source.get('lv') or tallest.get('lv')}
        shapes[source['id']] = Polygon(source['ring'], source.get('holes', []))
    candidates = [b for b in [*scene['buildings'], *parents.values()]
                  if (not selected or b['id'] in selected) and b.get('of') not in parents]
    layouts, reasons = [], Counter()
    for b in candidates:
        poly = shapes[b['id']]
        if b.get('cut') or b.get('of') or b['id'].count('.') or b.get('kind') in ('part', 'roof') or b.get('min', 0) > .4:
            reasons['clipped, raised or building part'] += 1
            continue
        if (custom_landmarks and b.get('famous')) or not poly.is_valid or poly.area < 12:
            reasons['custom landmark, invalid or insufficient area'] += 1
            continue
        # Work with individual neighbours to preserve shared boundary segments.
        own = {b['id'], *(item['id'] for item, _ in groups.get(b['id'], []))}
        neighbours = unary_union([p for key, p in shapes.items() if key not in own and p.is_valid and poly.distance(p) <= 2])
        upper_neighbours = [(n, shapes[n['id']]) for n in scene['buildings']
                            if n['id'] not in own and shapes[n['id']].is_valid and poly.distance(shapes[n['id']]) <= 2]
        blockers = (unary_union([p for key, p in shapes.items() if key not in own and p.is_valid and poly.distance(p) <= 10])
                    if terrain else None)
        layout, failure = layout_for(scene, city, b, poly, neighbours, walkable, water, groups.get(b['id'], []),
                                     upper_neighbours, stage, terrain, blockers,
                                     edits=(edits_by_building or {}).get(b['id']))
        if not layout:
            reasons[failure] += 1
            continue
        layouts.append(layout)
    layouts.sort(key=lambda p: (p['inferred'], p['purpose'] == 'home', math.hypot(*p['marker']), p['id']))
    if limit is not None and len(layouts) > limit:
        reasons['deferred by room budget'] += len(layouts) - limit
        layouts = layouts[:limit]
    return layouts, len(candidates), reasons


def public_index(layout, mesh_id):
    keep = ('id', 'label', 'door', 'floor', 'ceiling', 'tall', 'partial', 'windows', 'roof', 'marker')
    return {**{key: layout[key] for key in keep}, 'meshId': mesh_id,
            'outline': layout['buildingOutline'] if layout['tall'] else None,
            **({'roomWalls': layout['outline'][0]} if 'groundOffset' in layout else {})}
