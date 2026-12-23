"""Choose walkable, furnished viewpoints for a generated city's indoor contact sheet."""

from math import atan2, degrees, dist, hypot, log, sqrt

from shapely.geometry import Point, Polygon
import numpy as np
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


# A view should work as both a photograph and the first second of a walk.
# Distances are already in metres, after the player radius has been applied.
def _segments(rings):
    return np.array([(a, b) for ring in rings for a, b in zip(ring, ring[1:]+ring[:1])],
                    dtype=float).reshape(-1, 2, 2)


def _rays(origin, directions, segments, owners=None):
    """First boundary hit for a set of unit rays. Optionally ignore the subject itself."""
    origins = np.broadcast_to(origin, directions.shape)
    ignore = (np.arange(len(directions)), owners) if owners is not None else None
    return _depths(origins, directions, segments, ignore)


def _depths(points, axes, edges, ignore=None):
    """Nearest wall on independent rays. Batch only rays inside the view cone."""
    if not len(edges) or not len(points):
        return np.full(len(points), np.inf)
    a = edges[None, :, 0] - points[:, None, :]
    v = edges[:, 1] - edges[:, 0]
    dx, dy = axes[:, 0:1], axes[:, 1:2]
    cross = dx*v[:, 1] - dy*v[:, 0]
    with np.errstate(divide='ignore', invalid='ignore'):
        depth = (a[:, :, 0]*v[:, 1]-a[:, :, 1]*v[:, 0]) / cross
        edge = (a[:, :, 0]*dy-a[:, :, 1]*dx) / cross
    hit = (depth >= 0) & (edge >= 0) & (edge <= 1)
    if ignore is not None:
        ids, owners = ignore
        hit &= ids[:, None] != owners
    return np.min(np.where(hit, depth, np.inf), axis=1)


def _landmarks(layout):
    """Horizontal cues that survive a turn. Windows are real destinations too."""
    points, strength, fronts, one_sided = [], [], [], []
    design = layout.get('design') or {}
    items, turned = design.get('items', []), set(design.get('turned', []))
    walls = [*layout.get('outline', []), *layout.get('partitions', [])]
    owners = [-1]*sum(map(len, walls))
    for i, prop in enumerate(layout.get('furniture', [])):
        if prop['kind'] == 'plant':
            continue
        if prop.get('height', 0) >= 1.45:
            walls.append(prop['ring'])
            owners.extend([len(points)] * len(prop['ring']))
        points.append(np.mean(prop['ring'], axis=0))
        kind = prop['kind']
        tag = items[i] if i < len(items) else kind
        strength.append(.5 if tag in ('cabinet', 'bench', 'store', 'clear') else
                        .72 if kind in ('bench', 'cabinet') else
                        1.13 if kind in ('island', 'lounge', 'counter', 'workstation') else 1)
        front = np.asarray(prop['ring'][-1]) - prop['ring'][0]
        sided = kind in ('lounge', 'sofa') and tag not in ('guestBed', 'libraryTable')
        if sided or kind in ('shelf', 'counter', 'cabinet', 'island', 'bench'):
            fronts.append(front * (-1 if i in turned else 1) / max(.001, np.linalg.norm(front)))
        else:
            fronts.append((0, 0))
        one_sided.append(sided)
    for win in layout.get('windows', ()):
        if win['low'] < 1.55 and win['high'] >= 1.4:
            points.append(np.mean([win['fromPoint'], win['toPoint']], axis=0))
            strength.append(.54)
            fronts.append((0, 0))
            one_sided.append(False)
    return (np.asarray(points), np.asarray(strength), _segments(walls), np.asarray(owners),
            np.asarray(fronts), np.asarray(one_sided, dtype=bool))


def _sights(origins, axes, marks):
    centres, weights, walls, owners, fronts, one_sided = marks
    if not len(centres):
        return np.zeros(len(origins))
    delta = centres-origins[:, None, :]
    distance = np.linalg.norm(delta, axis=2)
    depth = np.einsum('ijk,ik->ij', delta, axes)
    # The narrowest field of view is 55 degrees. Avoid counting a glimpse
    # right at its edge, or a table that has already fallen below the eye.
    j, k = np.nonzero((distance > .92) & (distance < 8) & (depth > distance*.902))
    d = distance[j, k]
    rays = delta[j, k] / d[:, None]
    hits = _depths(origins[j], rays, walls, (k, owners))
    signal = np.zeros((len(origins), len(centres)))
    # The usable side of a sofa or the broad face of a bookcase tells
    # more than a narrow end at the edge of the field of view.
    facing = -np.einsum('ij,ij->i', rays, fronts[k])
    angle = np.where(one_sided[k], facing, np.abs(facing))
    face = np.where(np.any(fronts[k], axis=1), .51+.49*np.clip(angle/.71, 0, 1), 1.)
    central = .7+.3*np.clip((depth[j, k]/d-.902)/.075, 0, 1)
    scale = np.minimum(np.minimum(1, 5.7/d), d/1.92)
    signal[j, k] = (hits >= d-.005) * weights[k] * scale * face * central
    return np.max(signal, axis=1) + .16*np.minimum(2, np.maximum(0, np.count_nonzero(signal, axis=1)-1))


def _next_views(origins, axes, lanes, borders, marks):
    """Test a short walk and a turn either way, without ever steering the player."""
    ahead = origins + axes*np.minimum(.97, lanes*.94)[:, None]
    result = .69*_sights(origins + axes*np.minimum(1.78, lanes*.98)[:, None], axes, marks)
    openings = []
    structural = marks[2][marks[3] == -1]
    for side in (-1, 1):
        turned = axes*.731354 + np.column_stack((-axes[:, 1], axes[:, 0]))*(side*.681998)
        clear = _depths(ahead, turned, borders)
        future = ahead + turned*np.minimum(.78, clear*.94)[:, None]
        sight = _sights(future, turned, marks)
        depth = _depths(future, turned, structural)
        # A close blank wall on one side is easy to miss in an otherwise
        # excellent photograph. Preserve a short view onto a real window.
        space = np.clip((depth-1.4)/2.4, 0, 1)
        interest = sight + .19*np.minimum(1, clear/1.28)
        interest -= .92*(1-space)*np.maximum(0, 1-sight*1.25)
        openings.append(interest)
    return result + openings[0] + openings[1] + .42*np.minimum(*openings)


def arrival_heading(layout):
    """Choose an inward, walkable first step at the real street door."""
    door = layout['door']
    if not layout.get('walkable') or not door.get('normal') or not door.get('inside'):
        return None
    normal = -np.asarray(door['normal'], dtype=float)
    normal /= max(1e-6, np.linalg.norm(normal))
    entry = np.asarray(door['inside'])
    preferred = np.asarray(door.get('heading') or normal)
    def fan(step):
        angles = np.deg2rad(np.arange(-81, 81.01, step))
        side = np.array([-normal[1], normal[0]])
        return np.cos(angles)[:, None]*normal + np.sin(angles)[:, None]*side
    axes = np.vstack([preferred / max(.001, np.linalg.norm(preferred)), fan(4.5)])
    borders = _segments(layout['walkable'])
    lanes = _rays(entry, axes, borders)
    if lanes.max() < 1.55:
        axes = fan(.25)
        lanes = _rays(entry, axes, borders)
    viable = lanes >= min(1.45, lanes.max()-.014)
    axes, lanes = axes[viable], lanes[viable]
    origins = np.broadcast_to(entry, axes.shape)
    marks = _landmarks(layout)
    start = _sights(origins, axes, marks)
    # A clear centre ray can still leave half the phone screen full of
    # a partition. Check the edges of the inner cone from the actual door.
    side = np.column_stack((-axes[:, 1], axes[:, 0]))
    edge = np.minimum(*[_depths(origins, axes*.927 + sign*side*.375, marks[2])
                        for sign in (-1, 1)])
    score = (3.05*start + 1.29*_next_views(origins, axes, lanes, borders, marks)
             + .68*np.minimum(1, edge/2.25)
             + 1.19*np.minimum(lanes/2.45, 1) + .66*np.einsum('ij,j->i', axes, normal)
             + .36*np.einsum('ij,j->i', axes, preferred))
    # Give first priority to a full step, including in tight or oblique foyers.
    score -= 16*np.maximum(0, 1.52-lanes)
    choice = axes[np.argmax(score)]
    return [round(float(x), 6) for x in choice]


def _viewpoint(layout, entry_yaw, previous_angles, design=None, previous_subjects=()):
    walkable = _floor(layout.get('walkable'))
    if walkable.is_empty:
        return None
    floor = _floor(layout.get('outline') or layout['walkable'])
    if floor.is_empty:
        return None
    partitions = layout.get('partitions', ())
    obstacles = _segments([*(layout.get('outline') or layout['walkable']), *partitions])
    borders = _segments(layout['walkable'])
    entrance = layout.get('door') or {}
    goals = layout.get('goals', [])
    # Bound the work for halls that have hundreds of individual access points.
    locations = [walkable.representative_point().coords[0], *goals[:36], *layout.get('windowGoals', ())]
    if entrance.get('inside'):
        locations.append(entrance['inside'])
    x0, y0, x1, y1 = walkable.bounds
    fractions = (.075, .22, .39, .61, .78, .925)
    locations.extend((x0+u*(x1-x0), y0+v*(y1-y0)) for u in fractions for v in fractions)
    feasible = prep(walkable)
    cameras = [p for p in dict.fromkeys((round(x, 5), round(y, 5)) for x,y in locations)
               if feasible.contains(Point(p)) and floor.contains(Point(p))]
    if not cameras:
        return None

    # Volume, activity, and a broad visible face matter more than object count.
    dress = (design or {}).get('items', [])
    programme = (design or {}).get('use')
    theme = (design or {}).get('theme', 0)
    turned = set((design or {}).get('turned', []))
    sparse = bool(layout.get('stops')) or floor.area > 22 * max(1, len(layout.get('furniture', [])))
    preferences = {
        'residence': (('reading','studio'), ('salon','indoorGarden'), ('daybed','nook'), ('lowTea','chaise')),
        'dining': (('setting','menu'), ('teapot','window'), ('teaBar','wares'), ('pantry','setting')),
        'lodging': (('guestBed',),)*4,
        'work': (('workstation','desk'),('atelier',),('desk',),('meeting','workstation')),
        'exhibition': (('plinth',),('cabinetArt',),('plinth',),('cabinetArt',)),
    }.get(programme)
    focal = {
        'reading': 3.05, 'salon': 2.95, 'daybed': 2.8, 'nook': 2.8, 'lowTea': 2.45,
        'lounge': 2.75, 'sofa': 2.6, 'studio': 2.6, 'supper': 2.3, 'indoorGarden': 1.93,
        'chaise': 2.4, 'plinth': 3.3, 'cabinetArt': 2.85, 'books': 2.55, 'exhibit': 2.9,
        'setting': 2.13, 'bistro': 1.53, 'bench': .58, 'plant': .27, 'clear': .79,
        'store': .48, 'cabinet': .94, 'shelf': 1.65, 'smallTable': .95,
        'workstation': 2.52, 'desk': 2.3, 'meeting': 2.35, 'counter': 2.65,
        'music': 2.74, 'greenSeat': 2.61, 'guestBed': 2.95, 'atelier': 2.74, 'libraryTable': 2.66,
        'alcove': 3.16, 'floorSalon': 3.17, 'artStand': 3.2, 'loom': 3.11, 'rolls': 3.05,
        'ceramics': 3.16, 'potting': 2.93, 'periodicals': 2.7, 'provisions': 2.61, 'bottles': 2.72,
        'booth': 2.62, 'pastryTable': 2.73, 'teaRound': 2.46, 'roundMeeting': 2.81,
        'projectTable': 3.14, 'partners': 3.03, 'draftRoom': 3.14, 'buffet': 3.3,
        'writingDesk': 2.68, 'drawingDesk': 2.89,
        'artPier': 3.37, 'potteryBar': 2.9, 'pinDesk': 3.06, 'leafSeat': 2.17,
        'teaBooth': 2.93, 'clothRail': 3.15, 'folioStand': 2.69,
        'recordPlayer': 2.55, 'bookConsole': 2.14, 'printChest': 2.25,
        'readingBench': 3.35, 'longTable': 3.25, 'showcase': 3.38, 'market': 3.26,
        'winterGarden': 3.22, 'boltStand': 3.35, 'bookBank': 3.11,
        'settles': 2.63, 'waiting': 2.45, 'receptionDesk': 2.94, 'till': 2.34,
    }
    subjects, screens, owners = [], [], []
    compact = {'artPier', 'potteryBar', 'pinDesk', 'leafSeat', 'teaBooth', 'clothRail', 'folioStand'}
    for i, prop in enumerate(layout.get('furniture', [])):
        poly = _floor([prop['ring']])
        if poly.is_empty:
            continue
        xy = poly.centroid.coords[0]
        kind = prop['kind']
        tag = dress[i] if i < len(dress) else kind
        height = prop.get('height', .8)
        a, b = prop['ring'][0], prop['ring'][-1]
        front = np.asarray(b, dtype=float)-a
        front /= max(.001, np.linalg.norm(front))
        if i in turned:
            front *= -1
        priority = focal.get(tag, focal.get(kind, 1.88) if kind in ('counter', 'bench', 'cabinet') else 1.88)
        if preferences:
            if tag in preferences[theme]:
                priority += 1.86 if tag == 'guestBed' else .96
            if programme=='dining' and kind=='counter' and theme!=2:
                priority -= .65
            if programme=='residence' and tag in ('reading','salon','daybed') and theme==3:
                priority -= .41
        if kind == 'lounge' and tag == (design or {}).get('focus'):
            priority += .98
        # A striking side view must still say what kind of room this is.
        if programme == 'work' and kind in ('desk', 'workstation', 'meeting'):
            priority += .98
        if tag == 'receptionDesk' and programme in ('reception', 'lodging', 'care'):
            priority += 1.23
        if tag == 'guestBed' and programme == 'lodging':
            priority += 1.05
        if tag in ('plant', 'store', 'clear', 'cabinet', 'locker', 'bench'):
            priority -= 1.55
        if height >= 1.45:
            screens.append(prop['ring'])
            owners.extend([len(subjects)] * len(prop['ring']))
        if tag in ('espresso','pastries','teaBar','menuBar','till','receptionDesk',
                   'recordPlayer', 'bookConsole', 'printChest'):
            height += .15
        subjects.append((xy, min(1.23, height+.11), priority, tag, kind, front))
    for w in layout.get('windows', ()):
        xy = tuple((x+y)/2 for x,y in zip(w['fromPoint'], w['toPoint']))
        weight = 1.48 if w['high'] >= 1.5 and w['low'] < 1.45 else .46
        subjects.append((xy, min(1.54, (w['low']+w['high'])/2), weight, 'window', '', (0,0)))
    for zone in layout.get('zones', [])[:8]:
        poly = _floor(zone.get('outline'))
        if not poly.is_empty:
            subjects.append((poly.representative_point().coords[0], 1.16, .21, 'space', '', (0,0)))
    if not subjects:
        subjects.extend((xy, 1.2, .21, 'space', '', (0,0)) for xy in cameras)

    screens = _segments(screens)
    owners = np.array(owners)
    centres = np.asarray([p[0] for p in subjects])
    ideal = min(3.16 if sparse else 4.85, max(2.45, sqrt(floor.area)*.39))
    # A coarse floor grid misses the useful space in front of an isolated
    # display in a large hall. Sample a few near views along its local axes.
    if sparse:
        for xy, _, weight, tag, kind, normal in sorted(subjects, key=lambda s: -s[2])[:12]:
            if not kind or weight < 1.5:
                continue
            nx, ny = normal
            wide = kind == 'island' and tag not in compact
            setback = 3.69 if wide else 2.77
            shift = 1.89 if wide else 1.28
            for side in (-1, 1):
                for across in (-shift, shift):
                    p = (round(xy[0]+side*setback*nx-across*ny, 5),
                         round(xy[1]+side*setback*ny+across*nx, 5))
                    if feasible.contains(Point(p)) and floor.contains(Point(p)):
                        cameras.append(p)
    boundary = walkable.boundary
    candidates = []
    for camera in cameras:
        delta = centres-camera
        distances = np.linalg.norm(delta, axis=1)
        directions = delta/np.maximum(.0001, distances[:, None])
        visible = ((distances>.66) & (_rays(camera, directions, obstacles)>=distances-.005) &
                   (_rays(camera, directions, screens, owners)>=distances-.005))
        indices = np.flatnonzero(visible)
        if not len(indices):
            continue
        forward = _rays(camera, directions[indices], borders)
        clearance = min(.65, boundary.distance(Point(camera)))
        dot = np.einsum('ik,jk->ij', directions[indices], directions[indices])
        for j, idx in enumerate(indices):
            _, h, weight, tag, kind, front = subjects[idx]
            dx,dy = directions[idx]
            d = float(distances[idx])
            yaw = _yaw(dx, dy)
            # Count kinds and depth planes, so twenty copies of a table only
            # add one clue. The inner cone is shared with a portrait screen.
            visible_set = {subjects[other][3] for other, alignment in zip(indices, dot[j])
                           if alignment>.894 and .82<distances[other]<ideal*1.95}
            grouping = min(3, len(visible_set-{tag,'space','plant','clear'}))
            facing = -(dx*front[0]+dy*front[1])
            angle = abs(facing)
            score = weight + min(d/ideal,ideal/d)*2.28 + .31*grouping + .6*clearance
            score += .69*min(1,forward[j]/2.15)
            score -= 2.7*max(0,.25-clearance)
            directional = kind in ('lounge', 'sofa') and tag not in ('libraryTable', 'guestBed')
            if kind in ('sofa','lounge','bistro') and tag not in ('setting','clear','teapot'):
                score += .63*facing
            if directional and facing < .18:
                score -= 1.6 * (.18-facing)
            if entrance.get('inside'):
                score += .42*max(0, 1-dist(camera, entrance['inside'])/9)
            if sparse and tag != 'space':
                score -= .94*max(0, d-(5.4 if kind == 'island' else 3.85))
            if kind == 'island':
                spacing = 3.04 if tag in compact else 4.55
                score += .56*min(d/spacing, spacing/d) - .78*max(0, .76*spacing-d)
            if kind in ('shelf','counter','cabinet','workstation','island'):
                score += .78*angle - (1.95 if angle<.35 else 0)
            if kind:
                score += .43 * max(0,1-abs(angle-.77)/.34)
            if tag!='window' and 'window' in visible_set:
                score += .48
            if previous_angles:
                separation = min(abs((yaw-entry_yaw-a+180)%360-180) for a in previous_angles)
                score += .58*min(1,separation/75)
            score -= 1.92*min(2,previous_subjects.count(tag))
            # Do not send a player straight into furniture if a walkable,
            # furnished composition exists. A confined shell can still open.
            lane = float(forward[j])
            quality = (int(tag!='space' and lane>=1.12), int(lane>=1),
                       int(not directional or facing>=-.05), score-2*max(0,1.45-lane))
            candidates.append((quality, camera, directions[idx], lane, tag, h, d))
    if not candidates:
        return dict(at=list(cameras[0]), yaw=round(entry_yaw,3), pitch=-5, subject='space')
    candidates.sort(key=lambda item: item[0], reverse=True)
    # Never trade an open first step for a nicer turn. Limit ray tests to
    # competitive shots, including sparse halls with many similar shelves.
    top = candidates[0][0]
    shortlist = [item for item in candidates[:40] if item[0][:3] == top[:3]
                 and item[0][3] >= top[3]-3.1]
    origins = np.asarray([item[1] for item in shortlist])
    axes = np.asarray([item[2] for item in shortlist])
    lanes = np.asarray([item[3] for item in shortlist])
    marks = _landmarks(layout)
    future = _next_views(origins, axes, lanes, borders, marks)
    first = _sights(origins, axes, marks)
    # Keep the sides of a close shelf out of the first few steps. A centre
    # ray through a centimetre-wide gap alone cannot guarantee a useful view.
    side = np.column_stack((-axes[:, 1], axes[:, 0]))
    edges = np.minimum(*[_depths(origins, axes*.94+sign*side*.341, marks[2])
                         for sign in (-1, 1)])
    best = np.argmax([item[0][3] for item in shortlist] + 1.17*future + .63*first
                     + .92*np.minimum(1, edges/2.46))
    _, camera, direction, _, tag, h, d = shortlist[best]
    pitch = max(-17, min(-3, degrees(atan2(h-1.65,d))))
    return dict(at=list(camera), yaw=round(_yaw(*direction),3), pitch=round(pitch,3), subject=tag)


def tour_views(layouts, designs, cards):
    """Keep archived cards and their IDs intact. Publish a second list for interactive visits."""
    by_id = {item['id']:item for item in layouts}
    result, angles, subjects = [], {}, []
    for card in cards:
        layout = by_id[card['id']]
        plan = designs.get(layout['id'])
        if not plan:
            result.append(card)
            continue
        key = plan['use']
        entry = _yaw(*((layout.get('door') or {}).get('heading') or (1,0)))
        pose = _viewpoint(layout,entry,angles.get(key,()),plan,subjects)
        if pose:
            angles.setdefault(key,[]).append(pose['yaw']-entry)
            subjects.append(pose['subject'])
        result.append({**card, **(pose or {})})
    return result


def choose_rooms(interiors, designs=None):
    """Return at most eight distinct, repeatable photographs and matching entry poses."""
    candidates = []
    for layout in interiors:
        if not layout.get('id') or not layout.get('walkable'):
            continue
        props = layout.get('furniture', ())
        schedule = (designs or {}).get(layout['id']) or {}
        # Group by actual activity, even when several translated card labels
        # have to fall back to the same broad type in an earlier edition.
        kind = schedule.get('use') or _room_type(layout)
        kinds = frozenset(schedule.get('items') or (prop['kind'] for prop in props))
        center = layout.get('marker') or (layout.get('door') or {}).get('inside') or layout['walkable'][0][0]
        area = log(max(1, layout.get('openArea') or layout.get('grossArea') or 1))
        candidates.append((layout, kind, kinds, center, area))
    candidates.sort(key=lambda candidate: str(candidate[0]['id']))
    used_rooms, result, angles, subjects = [], [], {}, []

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
        view = _viewpoint(layout, entry_yaw, angles.get(kind, ()), (designs or {}).get(layout['id']), subjects)
        if view is None:
            continue
        result.append(dict(id=layout['id'], type=_room_type(layout), **view))
        subjects.append(view['subject'])
        angles.setdefault(kind, []).append(view['yaw'] - entry_yaw)
        used_rooms.append(choice)
        candidates = [item for item in candidates if item[0]['id'] != layout['id']]
    return result
