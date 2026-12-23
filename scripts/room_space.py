"""Add usable islands in unusually open regions without rewriting source floor plans."""
from math import hypot

from shapely import get_parts, maximum_inscribed_circle
from shapely.geometry import LineString, MultiPoint, Point, Polygon
from shapely.ops import unary_union

from interiors import RADIUS, point, ring


# Length, depth and visible height in metres. Every piece includes its solid
# base/seating. The surrounding aisle and the route to it stay walkable.
ISLANDS = {
    'readingBench': (3.36, 1.74, 1.32, 'desk'),
    'longTable': (3.98, 1.78, .93, 'desk'),
    'winterGarden': (3.54, 1.72, 1.64, 'lounge'),
    'showcase': (3.08, 1.36, 1.76, 'display'),
    'market': (3.62, 1.58, 1.39, 'island'),
    'buffet': (3.64, 1.55, 1.54, 'island'),
    'boltStand': (3.24, 1.54, 1.84, 'display'),
    'bookBank': (3.52, 1.28, 1.51, 'display'),
    'leafSeat': (1.72, .94, 1.33, 'lounge'),
    'folioStand': (1.56, .76, 1.31, 'display'),
    'teaBooth': (2.22, 1.21, 1.16, 'lounge'),
    'pinDesk': (2.14, 1.22, 1.38, 'desk'),
    'clothRail': (1.8, .83, 1.57, 'display'),
    'artPier': (1.56, .86, 1.54, 'display'),
    'potteryBar': (1.64, .86, 1.28, 'display'),
}
COLLECTIONS = {
    'reading': ('readingBench', 'bookBank', 'winterGarden'),
    'work': ('readingBench', 'winterGarden', 'longTable'),
    'lodging': ('winterGarden', 'readingBench', 'bookBank'),
    'residence': ('winterGarden', 'readingBench', 'bookBank'),
    'dining': ('longTable', 'buffet', 'winterGarden'),
    'pantry': ('market', 'longTable', 'market'),
    'retail': ('market', 'showcase', 'boltStand'),
    'textiles': ('boltStand', 'showcase', 'boltStand'),
    'craft': ('showcase', 'market', 'boltStand'),
    'exhibition': ('showcase', 'winterGarden', 'showcase'),
    'botanical': ('winterGarden', 'market', 'winterGarden'),
    'care': ('winterGarden', 'readingBench'),
    'reception': ('winterGarden', 'readingBench', 'showcase'),
}


def visit_layout(room, design):
    """Materialise exactly what applyRoomDesign gives the browser and photo worker."""
    if not design:
        return room
    extra = design.get('extension')
    result = dict(room, finish=design['finish'],
                  design={k: v for k, v in design.items() if k not in ('extension', 'routeMesh')})
    if design.get('routeMesh'):
        result['routeMesh'] = design['routeMesh']
    if extra:
        pieces = extra['furniture']
        result.update(furniture=room['furniture'] + pieces, walkable=room['walkable'] + extra['holes'],
                      stops=extra['stops'])
        result['design']['items'] = design['items'] + [p['tag'] for p in pieces]
    if design.get('heading'):
        result['door'] = dict(room['door'], heading=design['heading'])
    return result


def reserve_aisles(room, floor):
    """Keep passage through portals, an arrival lane and every legacy access point."""
    door = room['door']
    entry = door['inside']
    aims = [entry, *room.get('goals', []), *room.get('windowGoals', []),
            *[f['access_point_m'] for f in room['furniture'] if f.get('access_point_m')]]
    reserved = [MultiPoint(aims).buffer(.78, quad_segs=3)]
    heading = door.get('heading') or [-x for x in door['normal']]
    reserved.append(LineString([entry, [x+3*u for x, u in zip(entry, heading)]]).buffer(.85))
    for p in room.get('interiorDoors', []):
        a, b = ([x+t*n for x, n in zip(p, door['normal'])] for t in (-2, 2))
        reserved.append(LineString([a, b]).buffer(.89, quad_segs=3))
    # Preserve a direct line of travel where the old plan actually had one.
    for p in [*room.get('interiorDoors', []), *room.get('windowGoals', [])]:
        line = LineString([entry, p])
        if floor.covers(line):
            reserved.append(line.buffer(.57, quad_segs=2))
    return unary_union(reserved)


def collection(use, zone):
    if use in ('quiet', 'utilities') or zone in ('hall', 'circulation', 'bedroom', 'sleeping'):
        return ()
    if zone == 'stock':
        if use in ('reading', 'work', 'residence', 'lodging', 'reception', 'care'):
            return ('bookBank',)
        if use in ('textiles', 'pantry', 'botanical'):
            return COLLECTIONS[use][:1]
        return ('showcase',)
    if zone == 'service':
        return ('buffet', 'longTable')
    if zone == 'dining' and use in ('residence', 'lodging'):
        return ('longTable', 'winterGarden')
    if zone == 'lounge':
        return ('winterGarden', 'readingBench')
    return COLLECTIONS.get(use, ())


def island(tag, x, y, along, turn, scale):
    """Return a rectangular grouping, its exact navigation hole and a viewing stop."""
    width, depth, height, label = ISLANDS[tag]
    u, v = along
    if turn:
        u, v = -v, u

    def at(a, b):
        return point(x+u*a+v*b, y+v*a-u*b)

    w, d = width*scale/2, depth/2
    corners = [at(-w, -d), at(w, -d), at(w, d), at(-w, d)]
    # Millimetre quantisation happens before the clearance test. These pads are
    # disjoint holes in the *already* inset source floor, never a second inset.
    pad = Polygon(ring(Polygon(corners).buffer(RADIUS+.012, join_style='mitre').exterior.coords))
    prop = dict(kind='island', tag=tag, height=height, ring=corners)
    return prop, pad, dict(at=at(0, d+1.14), key=label)


# Smaller two-sided groupings for recesses and the ends of long rooms.
# Keep work surfaces, seating and planted edges in one footprint.
CORNERS = {
    'residence': ('teaBooth', 'leafSeat', 'folioStand'),
    'lodging': ('leafSeat', 'folioStand', 'teaBooth'),
    'work': ('pinDesk', 'folioStand', 'leafSeat'),
    'care': ('leafSeat', 'folioStand'),
    'reception': ('folioStand', 'leafSeat'),
    'reading': ('pinDesk', 'folioStand', 'leafSeat'),
    'public': ('leafSeat', 'folioStand'),
    'dining': ('teaBooth', 'leafSeat'),
    'botanical': ('leafSeat',),
    'pantry': ('teaBooth', 'potteryBar'),
    'textiles': ('clothRail', 'leafSeat'),
    'retail': ('clothRail', 'potteryBar', 'leafSeat'),
    'craft': ('potteryBar', 'clothRail'),
    'exhibition': ('artPier', 'potteryBar', 'leafSeat'),
}


def furnish_recesses(floor, zones, reserved, room, design, along, placed):
    """Find space left between the existing uses, keeping both sides accessible.

    A wide room may have narrow wings after its axes of travel are protected.
    Find the cores of those wings, then fit a real rectangle in both orientations.
    Small rooms and deliberately open circulation areas have no such programme.
    """
    use = design['use']
    if use not in CORNERS or sum(z.area for z, _, _ in zones) < 95:
        return
    groups = [Polygon(f['ring']) for f in room['furniture'] if f['kind'] != 'plant']
    groups.extend(Polygon(p['ring']) for p, _, _ in placed)
    # Use the original floor and the *planned* placements here. An old camera
    # vetoes only its own conflicting piece when the final plan is materialised.
    occupied = [reserved, *(p.buffer(.58, quad_segs=3) for _, p, _ in placed)]
    occupied.extend(Point(s['at']).buffer(.62) for _, _, s in placed)
    free = floor.difference(unary_union(occupied))
    if free.is_empty or free.area < 20:
        return
    reach = unary_union([g.buffer(3.15, quad_segs=4) for g in groups])
    if free.difference(reach).area < 8:
        return
    limit = min(36, len(placed)+20)
    for zone, _, activity in sorted(zones, key=lambda z: -z[0].area):
        if activity in ('stock', 'service', 'circulation', 'bedroom', 'sleeping'):
            continue
        if activity == 'hall' and use != 'public':
            continue
        choices = CORNERS[use]
        if activity == 'dining' and use == 'residence':
            choices = ('teaBooth', 'leafSeat')
        elif activity == 'lobby':
            choices = ('leafSeat', 'folioStand')
        space = free.intersection(zone)
        # A fit in a thin strip is not an invitation to occupy a corridor.
        if space.is_empty or space.buffer(-1.42, quad_segs=2).is_empty:
            continue
        for _ in range(min(12, max(1, int(zone.area/58)))):
            if len(placed) >= limit:
                return
            gaps = space.difference(reach)
            if gaps.area < 8:
                break
            cores = space.buffer(-1.12, quad_segs=3).difference(reach)
            if cores.is_empty:
                break
            pockets = sorted(get_parts(cores), key=lambda part: -part.area)
            start = (design['seed'] + len(placed)) % len(choices)
            fit = None
            for pocket in pockets[:6]:
                if pocket.area < .4:
                    break
                centre = maximum_inscribed_circle(pocket, tolerance=.09).coords[0]
                fit = fit_corner(space, centre, choices[start:]+choices[:start], along,
                                 design['theme'] + len(placed))
                if fit:
                    break
            if not fit:
                break
            prop, pad, stop = fit
            placed.append(fit)
            clearance = pad.buffer(.58, quad_segs=3).union(Point(stop['at']).buffer(.62))
            space = space.difference(clearance)
            free = free.difference(clearance)
            reach = reach.union(Polygon(prop['ring']).buffer(3.35, quad_segs=5))


def fit_corner(space, centre, tags, along, phase):
    for tag in tags:
        for turn in (phase % 2, 1-phase % 2):
            for sign in (1, -1):
                axis = (along[0]*sign, along[1]*sign)
                group = island(tag, *centre, axis, turn, 1)
                _, pad, stop = group
                if (space.contains(pad.buffer(.52, quad_segs=3))
                        and space.contains(Point(stop['at']).buffer(.12))):
                    return group
    return None


def extend_floor(room, design, camera=None):
    """Find successive pockets of real empty space, independent of the room's item count."""
    if (room.get('stage') != 'complete' or not room.get('walkable') or not room.get('zones')
            or not room.get('door', {}).get('along') or design['use'] not in CORNERS
            or any(p.get('position_m') != p.get('source_position_m') for p in room['furniture'])):
        return None
    zones = []
    for zone in room['zones']:
        tags = collection(design['use'], zone['use'])
        if ((not tags and not (design['use'] == 'public' and zone['use'] == 'hall'))
                or zone.get('area', 150) < 45):
            continue
        rings = zone['outline']
        shape = Polygon(rings[0], rings[1:])
        if shape.is_valid and shape.area >= 45:
            zones.append((shape, tags, zone['use']))
    if not zones:
        return None
    rings = room['walkable']
    floor = Polygon(rings[0], rings[1:])
    if not floor.is_valid or floor.is_empty:
        return None
    u, v = room['door']['along']
    along = (u/hypot(u, v), v/hypot(u, v))
    placed = []
    reserved = reserve_aisles(room, floor)
    # Largest clear disc first, so a side wing gets a focal point before a
    # second row appears in a furnished bay. The cap bounds geometry on phones.
    large = [(z, tags) for z, tags, _ in zones if tags and z.area >= 95]
    for j, (zone, tags) in enumerate(sorted(large, key=lambda z: -z[0].area)):
        space = floor.intersection(zone).difference(reserved)
        count = min(22, int(zone.area/69))
        for k in range(count):
            if len(placed) >= 36 or space.is_empty or space.area < 32:
                break
            disc = maximum_inscribed_circle(space, tolerance=.13)
            if disc.length < (3.25 if k else 3.48):
                break
            x, y = disc.coords[0]
            tag = tags[(j + k + design['theme']) % len(tags)]
            scale = min(1.16, max(.9, (disc.length-.95)/2.7))
            turn = (design['seed'] + j + k//2) % 2
            prop, pad, stop = island(tag, x, y, along, turn, scale)
            # Fully separated from every original and new obstacle, including
            # rounded corners. Inserting a hole cannot split a corridor.
            safe = pad.buffer(.68, quad_segs=2)
            if not space.contains(safe) or not space.contains(Point(stop['at'])):
                break
            space = space.difference(safe)
            placed.append((prop, pad, stop))
        if len(placed) >= 36:
            break
    furnish_recesses(floor, zones, reserved, room, design, along, placed)
    if camera is not None:
        eye = Point(camera)
        placed = [group for group in placed if not group[1].covers(eye)]
    if placed:
        pieces = [p for p, _, _ in placed]
        holes = [ring(pad.exterior.coords) for _, pad, _ in placed]
        stops = [s for _, _, s in placed]
        result = Polygon(rings[0], rings[1:]+holes)
        if result.is_valid and all(result.contains(Point(s['at'])) for s in stops):
            return dict(furniture=pieces, holes=holes, stops=stops)
    return None


def entrance_inlay(room):
    """Fit a flush runner in a broad approach, aligned to the actual threshold."""
    door, loops = room['door'], room.get('walkable')
    if not loops or not door.get('normal') or not door.get('inside'):
        return None
    floor = Polygon(loops[0], loops[1:])
    if floor.area < 54 or not floor.is_valid:
        return None
    x, y = door['inside']
    u, v = door['normal']
    size = hypot(u, v)
    if size < .01:
        return None
    u, v = u/size, v/size

    def at(across, inward):
        return point(x-u*inward-v*across, y-v*inward+u*across)

    portals = [Point(p) for p in room.get('interiorDoors', ())]
    for length in (5.25, 4.16, 3.24):
        for width in (1.04, .76):
            corners = [at(-width, .38), at(width, .38), at(width, length), at(-width, length)]
            inset = Polygon(corners).buffer(.16, join_style='mitre')
            if floor.contains(inset) and all(inset.distance(p) > .4 for p in portals):
                return corners
    return None


def route_mesh(rings):
    """Index triangles of larger walkable floors in source ring order.

    The rendering triangles cover ground under furniture too. Only this mesh
    uses the buffered floor with its obstacles, so portal shortcuts can be
    checked by exactly the same segment test as an ordinary step.
    """
    if not rings or sum(map(len, rings)) < 88:
        return None
    from shapely import constrained_delaunay_triangles, get_coordinates
    floor = Polygon(rings[0], rings[1:])
    if not floor.is_valid or floor.is_empty:
        return None
    vertices = [tuple(p) for loop in rings for p in loop]
    indices = {p: i for i, p in enumerate(vertices)}
    coords = get_coordinates(constrained_delaunay_triangles(floor)).reshape(-1, 4, 2)
    return [indices[tuple(p)] for triangle in coords for p in triangle[:3]]
