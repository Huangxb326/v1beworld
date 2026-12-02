"""Choose walkable, furnished viewpoints for a generated city's indoor contact sheet."""

from math import atan2, degrees, dist, hypot, log, sqrt

from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union
from shapely.prepared import prep


ROOM_TYPES = {
    'home', 'office', 'shop', 'cafe', 'restaurant', 'hall', 'dentist', 'toilets',
    'bar', 'parking', 'place_of_worship', 'antiques',
}


def _room_type(layout):
    for key in ('use', 'purpose'):
        if layout.get(key) in ROOM_TYPES:
            return layout[key]
    return 'generic'


def _floor(rings):
    if not rings or any(len(ring) < 3 for ring in rings):
        return Polygon()
    shape = Polygon(rings[0], rings[1:])
    return shape if shape.is_valid else Polygon()


def _yaw(dx, dy):
    # renderStreetFrame's horizontal forward vector is (-cos(yaw), -sin(yaw)).
    return degrees(atan2(-dy, -dx))


def _viewpoint(layout, entry_yaw, previous_angles):
    walkable = _floor(layout.get('walkable'))
    if walkable.is_empty:
        return None
    floor = _floor(layout.get('outline') or layout['walkable'])
    walls = [_floor([ring]) for ring in layout.get('partitions', ())]
    if walls:
        floor = floor.difference(unary_union(walls))
    if floor.is_empty:
        return None
    visible_floor = prep(floor)

    # Shoot from navigation goals, the entrance and clear positions near the sides.
    # Include a guaranteed interior point for small, thin or concave floor plans.
    door = layout.get('door') or {}
    locations = [walkable.representative_point().coords[0], *layout.get('goals', ()),
                 *layout.get('windowGoals', ())]
    if door.get('inside'):
        locations.append(door['inside'])
    x0, y0, x1, y1 = walkable.bounds
    fractions = (.10, .33, .67, .90)
    locations.extend((x0 + u * (x1 - x0), y0 + v * (y1 - y0))
                     for u in fractions for v in fractions)
    cameras = [xy for xy in dict.fromkeys((round(x, 5), round(y, 5)) for x, y in locations)
               if walkable.contains(Point(xy)) and visible_floor.contains(Point(xy))]
    if not cameras:
        return None

    # A shelf can hide objects behind it at eye level. Lower furniture can be
    # photographed across, even though the player cannot walk through it.
    subjects, screens = [], []
    for prop in layout.get('furniture', ()):
        shape = _floor([prop['ring']])
        if shape.is_empty:
            continue
        center = shape.centroid.coords[0]
        height = prop.get('height', .8)
        weight = {'plant': .35, 'cabinet': .65, 'bench': .75, 'shelf': .95}.get(prop['kind'], 1.3)
        subjects.append((center, min(height, 1.15), weight))
        if height >= 1.45:
            screens.append((center, shape))
    # Doors and windows are useful secondary subjects, particularly for shell-stage builds.
    for xy in layout.get('windowGoals', ()):
        subjects.append((xy, 1.4, .40))
    for zone in layout.get('zones', ()):
        shape = _floor(zone.get('outline'))
        if not shape.is_empty:
            subjects.append((shape.representative_point().coords[0], 1.2, .24))
    if not subjects:
        subjects.extend((xy, 1.2, .25) for xy in cameras)

    ideal = max(2.0, min(7.5, sqrt(floor.area) * .60))
    best_score = float('-inf')
    pose = None
    for camera in cameras:
        visible = []
        for xy, height, weight in subjects:
            dx, dy = xy[0] - camera[0], xy[1] - camera[1]
            distance = hypot(dx, dy)
            if distance < .6:
                continue
            ray = LineString([camera, xy])
            if not visible_floor.covers(ray):
                continue
            if any(center != xy and ray.intersects(screen) for center, screen in screens):
                continue
            visible.append((dx / distance, dy / distance, distance, height, weight))
        clearance = min(.6, walkable.boundary.distance(Point(camera)))
        for ux, uy, distance, height, weight in visible:
            # Reward a legible main subject and neighboring objects inside a
            # conservative 54-degree cone, shared by both rendering styles.
            grouping = sum(w for vx, vy, d, _, w in visible
                           if ux * vx + uy * vy > .89 and .9 < d < ideal * 1.8)
            range_score = min(distance / ideal, ideal / distance)
            score = weight + 2.2 * range_score + .32 * min(grouping, 5) + .5 * clearance
            yaw = _yaw(ux, uy)
            if previous_angles:
                # Repeating floor plans benefit from a reverse or side view.
                # Compare relative to the entrance so rotated copies also vary.
                angle = yaw - entry_yaw
                separation = min(abs((angle - old + 180) % 360 - 180) for old in previous_angles)
                score += .65 * min(1, separation / 85)
            if score > best_score:
                best_score = score
                pitch = max(-14, min(-3, degrees(atan2(height - 1.65, distance))))
                pose = dict(at=list(camera), yaw=round(yaw, 3), pitch=round(pitch, 3))
    if pose:
        return pose
    # A tiny shell may have no subject beyond the camera's close-focus distance.
    return dict(at=list(cameras[0]), yaw=round(entry_yaw, 3), pitch=-5)


def choose_rooms(interiors):
    """Return at most eight distinct, repeatable photographs and matching entry poses."""
    candidates = []
    for layout in interiors:
        if not layout.get('id') or not layout.get('walkable'):
            continue
        kind = _room_type(layout)
        props = layout.get('furniture', ())
        kinds = frozenset(prop['kind'] for prop in props)
        center = layout.get('marker') or (layout.get('door') or {}).get('inside') or layout['walkable'][0][0]
        area = log(max(1, layout.get('openArea') or layout.get('grossArea') or 1))
        candidates.append((layout, kind, kinds, center, area))
    candidates.sort(key=lambda candidate: str(candidate[0]['id']))
    used_rooms, result, angles = [], [], {}

    def priority(candidate):
        layout, kind, kinds, center, area = candidate
        # Balance room uses first. For repeats, vary furnishings, scale and location.
        diversity = min((len(kinds ^ prev_kinds) * .55 + min(2, abs(area - prev_area))
                         + min(2, dist(center, prev_center) / 35)
                         for _, _, prev_kinds, prev_center, prev_area in used_rooms), default=0)
        richness = .25 * min(5, len(kinds)) + .06 * min(12, len(layout.get('furniture', ())))
        return bool(kinds), -len(angles.get(kind, ())), diversity + richness

    while candidates and len(result) < 8:
        choice = max(candidates, key=priority)
        layout, kind, *_ = choice
        candidates.remove(choice)
        entry_yaw = _yaw(*((layout.get('door') or {}).get('heading') or (1, 0)))
        view = _viewpoint(layout, entry_yaw, angles.get(kind, ()))
        if view is None:
            continue
        result.append(dict(id=layout['id'], type=kind, **view))
        angles.setdefault(kind, []).append(view['yaw'] - entry_yaw)
        used_rooms.append(choice)
        candidates = [item for item in candidates if item[0]['id'] != layout['id']]
    return result
