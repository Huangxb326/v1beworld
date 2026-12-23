"""Compile a small, deterministic furnishing schedule next to the immutable floor plans.

All choices describe types of objects, not a claim about an actual owner or collection.
No per-frame decisions or shared RNG state between the photographer and the walker.
"""
from collections import defaultdict
from hashlib import blake2s
from math import dist
import re

from shapely.geometry import Point, Polygon

from interiors import FINISHES, programme, style_for
from room_space import entrance_inlay, extend_floor, route_mesh, visit_layout
from gallery_rooms import arrival_heading


# Wall, floor, cabinet, trim, upholstery, secondary textile, floor construction, dado.
# A facade limits neighbouring interiors to a related group of materials.
SWATCHES = {
    'cedar': ('#eadbbf', '#b2835d', '#955632', '#523930', '#236866', '#dc9953', 'boards', 'rails'),
    'indigo': ('#e7dec7', '#c8aa77', '#714933', '#43312a', '#294c70', '#b9553c', 'tatami', 'slats'),
    'lacquer': ('#efe1c9', '#a97958', '#623f35', '#402b24', '#973e31', '#d4a858', 'boards', 'slats'),
    'linen': ('#f5e9d3', '#d2ad80', '#a6744c', '#685841', '#557962', '#b66640', 'boards', 'rail'),
    'celadon': ('#e5ebd9', '#c49f74', '#885443', '#365951', '#286962', '#d8834a', 'boards', 'panels'),
    'ocean': ('#e9efec', '#d1c9ac', '#976b47', '#34576b', '#285784', '#ce7441', 'tiles', 'tile'),
    'clay': ('#f7deb5', '#be7354', '#905636', '#673c2b', '#236965', '#dfa238', 'terracotta', 'tile'),
    'sand': ('#f4e1c1', '#debc8f', '#9b6743', '#634633', '#9e4034', '#36736d', 'tiles', 'border'),
    'chalk': ('#f2eee1', '#c7beb0', '#ab8659', '#444542', '#364b53', '#b75a33', 'tiles', 'rail'),
    'slate': ('#dde2df', '#8b9a9e', '#a27754', '#2e414a', '#386872', '#d89643', 'carpet', 'panels'),
    'oxide': ('#e7d5c0', '#a47a5c', '#85563f', '#393537', '#a7402c', '#466a64', 'boards', 'rails'),
    'juniper': ('#ebe5cf', '#bd9a72', '#74523f', '#243f41', '#214e4b', '#c98a50', 'boards', 'panels'),
}

def stable(*values):
    return int.from_bytes(blake2s(repr(values).encode(), digest_size=4).digest(), 'little')


def blend(a, b, amount):
    if not isinstance(b, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', b):
        return a
    return '#' + ''.join(f'{round(int(a[i:i+2], 16)*(1-amount)+int(b[i:i+2], 16)*amount):02x}'
                         for i in (1, 3, 5))


def families(style, room, use):
    facade = style.get('facade')
    if facade in ('timber', 'temple') or style.get('slat'):
        pool = ['cedar', 'indigo', 'lacquer', 'linen']
    elif facade in ('glass', 'office') or room.get('finish', {}).get('ceilingPattern') == 'grid':
        pool = ['slate', 'chalk', 'juniper', 'celadon']
    elif facade in ('brick', 'warehouse', 'industrial'):
        pool = ['oxide', 'juniper', 'chalk', 'cedar']
    elif facade in ('plain', 'stucco', 'painted', 'shophouse'):
        pool = ['sand', 'clay', 'ocean', 'linen']
    else:
        pool = ['linen', 'celadon', 'cedar', 'juniper', 'ocean']
    if use in ('care', 'work', 'exhibition', 'utilities'):
        pool = list(dict.fromkeys(['chalk', *pool, 'slate']))
    return pool


# Rotate a leading silhouette and two supporting pieces, not just colours on
# identical rows. The second and third pieces come from the same programme.
SHELVES = {
    'textiles': ('loom', 'rolls', 'folds', 'loom'),
    'craft': ('ceramics', 'plinth', 'artStand', 'cabinetArt'),
    'exhibition': ('plinth', 'artStand', 'ceramics', 'cabinetArt'),
    'retail': ('wares', 'books', 'folds', 'botany'),
    'pantry': ('provisions', 'pantry', 'bottles', 'provisions'),
    'dining': ('bottles', 'pantry', 'provisions', 'ceramics'),
    'botanical': ('potting', 'botany', 'potting', 'botany'),
    'reading': ('books', 'artStand', 'books', 'periodicals'),
    'work': ('books', 'locker', 'periodicals', 'artStand'),
    'lodging': ('periodicals', 'books', 'artStand', 'locker'),
    'reception': ('periodicals', 'locker', 'artStand', 'books'),
    'care': ('books', 'locker', 'periodicals', 'potting'),
    'residence': ('books', 'ceramics', 'potting', 'artStand'),
}
LIVING = ('reading', 'salon', 'daybed', 'alcove', 'atelier', 'music', 'greenSeat', 'floorSalon')


def assign(room, use, theme, explicit=False, arrangement=None):
    """Attach roles in source order. Group by actual polygon, even on pre-ID exports."""
    if arrangement is None:
        arrangement = theme
    explicit = explicit or room.get('stage', 'complete') != 'complete'
    props = room.get('furniture', [])
    zones = room.get('zones') or []
    shapes = [Polygon(z['outline'][0], z['outline'][1:]) for z in zones]
    windows = room.get('windowGoals', [])
    entry = room['door']['inside']
    groups = defaultdict(list)
    for i, prop in enumerate(props):
        a, _, c, _ = prop['ring']
        xy = prop.get('source_position_m') or [(x+y)/2 for x, y in zip(a, c)]
        pos = Point(xy)
        zone = next((j for j, poly in enumerate(shapes) if poly.covers(pos)), None)
        if zone is None and shapes:
            zone = min(range(len(shapes)), key=lambda j: shapes[j].distance(pos))
        # Place activities near daylight. Source positions survive furniture edits.
        near = min((dist(xy, w) for w in windows), default=dist(xy, entry))
        groups[zone, prop['kind']].append((near, *xy, i))

    # A legacy plan may contain many identical 2.7 × 1.9 m seating groups.
    # Rank across the whole floor as well as within each zone. Adjacent rooms
    # should not each open with the same arrangement of furniture.
    lounges = sorted(m for (zone, kind), group in groups.items() if kind == 'lounge' for m in group)
    order = {member[-1]: k for k, member in enumerate(lounges)}
    living = [j for j, z in enumerate(zones) if z['use'] in ('living', 'sleeping', 'bedroom')]
    private = max(living, key=lambda j: shapes[j].distance(Point(entry))) if len(living) > 1 else None
    items = [None] * len(props)
    for (zone, kind), members in groups.items():
        area = zones[zone]['use'] if zone is not None else ''
        for rank, (*_, i) in enumerate(sorted(members)):
            tag = kind
            if kind == 'shelf':
                if area == 'stock' or use == 'utilities':
                    tag = 'store'
                elif (not explicit and use in SHELVES and props[i].get('height', 0) >= 1.38):
                    # Short book ledges cannot support the full-height fittings.
                    line = SHELVES[use]
                    tag = line[(theme + (0, 1, 0, 2, 1)[rank % 5]) % len(line)]
                elif use == 'exhibition':
                    tag = 'plinth' if rank % 3 != 1 else 'cabinetArt'
                elif use in ('reception', 'work', 'care', 'lodging'):
                    tag = 'locker' if rank % 3 else 'books'
                elif use == 'textiles':
                    tag = 'folds'
                elif use in ('pantry', 'dining', 'botanical'):
                    tag = 'botany' if use == 'botanical' else 'pantry'
                elif use == 'reading':
                    tag = 'books'
                elif area == 'display' or use == 'craft':
                    tag = 'cabinetArt' if rank % 3 else 'plinth'
                else:
                    tag = ('wares', 'books', 'folds', 'pantry')[(rank//3+theme) % 4]
            elif kind in ('bistro', 'smallTable'):
                if use in ('residence', 'lodging'):
                    if not rank and area == 'dining':
                        tag = 'supper'
                    elif kind == 'bistro' and not explicit:
                        # Reuse the whole legacy two-top envelope for a seated activity.
                        # Keep the upper silhouette below eye level for archived cameras.
                        tag = ('nook', 'studio', 'indoorGarden', 'chaise', 'lowTea')[(theme+rank) % 5]
                    else:
                        tag = ('folio', 'teapot', 'studio', 'fern', 'clear')[(theme+rank) % 5]
                elif use == 'exhibition':
                    tag = 'exhibit'
                elif use in ('dining', 'pantry'):
                    if not explicit and kind == 'bistro':
                        choices = (('setting', 'booth', 'menu'), ('teaRound', 'teapot', 'clear'),
                                   ('booth', 'setting', 'teaRound'), ('pastryTable', 'menu', 'teapot'))
                        tag = choices[theme][(0, 1, 0, 2, 1)[rank % 5]]
                    else:
                        tag = ('setting', 'teapot', 'clear', 'menu', 'clear', 'setting')[(rank+theme) % 6]
                else:
                    tag = 'folio'
            elif kind == 'workstation' and not explicit:
                banks = ('workstation', 'projectTable', 'draftRoom', 'partners')
                tag = banks[(theme + (rank % 3 == 2)) % 4]
            elif kind == 'meeting' and not explicit:
                tag = ('meeting', 'roundMeeting', 'projectTable', 'roundMeeting')[(theme+rank) % 4]
            elif kind == 'desk' and not explicit:
                tag = ('desk', 'writingDesk', 'drawingDesk', 'desk')[(rank+theme) % 4]
            elif kind == 'counter':
                if use == 'dining':
                    tag = ('espresso', 'pastries', 'teaBar', 'menuBar')[theme]
                elif use in ('reception', 'lodging', 'work', 'care'):
                    tag = 'receptionDesk'
                elif use == 'pantry':
                    tag = 'pastries'
                elif use in ('craft', 'retail', 'botanical', 'textiles'):
                    tag = 'till'
            elif kind in ('sofa', 'lounge'):
                tag = ('reading', 'salon', 'daybed')[(rank+theme) % 3]
                if kind == 'lounge' and not explicit:
                    k = order[i]
                    if use == 'quiet':
                        tag = 'settles'
                    elif use in ('care', 'reception'):
                        tag = 'waiting'
                    elif use == 'public':
                        tag = ('waiting', 'libraryTable', 'greenSeat', 'salon', 'reading')[(k+theme) % 5]
                    elif use in ('work', 'reading'):
                        tag = ('libraryTable', 'reading', 'atelier', 'greenSeat')[(k+theme) % 4]
                    elif use in ('residence', 'lodging'):
                        if (not k and use == 'lodging') or (not rank and zone is not None and zone == private):
                            tag = 'guestBed'
                        elif not k:
                            tag = LIVING[arrangement % len(LIVING)]
                        else:
                            sequence = (*LIVING, 'libraryTable')
                            tag = sequence[(arrangement+5*k) % len(sequence)]
            elif kind == 'bench' and use == 'exhibition':
                tag = 'gallerySeat'
            elif kind == 'bench' and not explicit and use in ('dining', 'textiles', 'craft', 'retail'):
                tag = ('bench', 'slattedSeat', 'bench', 'cushionSeat')[(theme+rank) % 4]
            items[i] = tag
    return items


# Select a related activity for the long side of the room. Each entry has
# a different silhouette and function in the renderer, within the old footprint.
SIDEBOARDS = {
    'residence': ('bookConsole', 'teaService', 'linenChest', 'recordPlayer', 'printChest', 'flowerTable'),
    'lodging': ('linenChest', 'teaService', 'bookConsole', 'flowerTable'),
    'work': ('printChest', 'mailSlots', 'bookConsole', 'coffeeTray'),
    'public': ('bookConsole', 'flowerTable', 'printChest', 'mailSlots'),
    'care': ('mailSlots', 'linenChest', 'bookConsole'),
    'reception': ('mailSlots', 'printChest', 'flowerTable', 'bookConsole'),
    'exhibition': ('printChest', 'flowerTable', 'bookConsole'),
    'reading': ('bookConsole', 'printChest', 'mailSlots'),
    'retail': ('printChest', 'linenChest', 'flowerTable'),
    'textiles': ('linenChest', 'printChest'),
    'craft': ('printChest', 'flowerTable'),
    'pantry': ('teaService', 'coffeeTray'),
}


def dress_sideboards(room, design, centre, previous):
    """Put the main piece in daylight and coordinate it with the seating.

    Rotate the lead piece and its companion together. Penalise the same
    combination nearby, especially where both rooms have the same footprint.
    """
    pool = SIDEBOARDS.get(design['use'])
    if not pool or room['stage'] != 'complete':
        return
    slots = []
    for i, prop in enumerate(room.get('furniture', [])):
        if prop['kind'] != 'cabinet' or prop.get('height', 0) < .76:
            continue
        a, b, c, d = prop['ring']
        if dist(a, b) < 1.22 or dist(a, d) < .37:
            continue
        xy = prop.get('source_position_m') or [(x+y)/2 for x, y in zip(a, c)]
        near = min((dist(xy, w) for w in room.get('windowGoals', [])), default=dist(xy, room['door']['inside']))
        slots.append((near, *xy, i))
    if not slots:
        return
    slots.sort()
    favourite = {'music': 'recordPlayer', 'reading': 'bookConsole', 'atelier': 'printChest',
                 'floorSalon': 'teaService', 'daybed': 'linenChest', 'greenSeat': 'flowerTable'}.get(design.get('focus'))
    neighbours = sorted(previous, key=lambda pair: dist(centre, pair[0]))[:12]
    def schedule(k):
        # Repeated bays keep functional closed storage between accents.
        result = design['items'].copy()
        for rank, (*_, i) in enumerate(slots[:3]):
            result[i] = pool[(k+rank) % len(pool)]
        return result

    def cost(k):
        lead = pool[k]
        composition = sorted(schedule(k))
        penalty = sum((.76*(other == lead) + 3.5*(inventory == composition))/(1+dist(centre, p)/28)
                      for p, other, inventory in neighbours)
        return penalty - .38*(lead == favourite) + (stable(design['seed'], lead) % 1009)/3300

    choice = min(range(len(pool)), key=cost)
    design['items'] = schedule(choice)
    previous.append((centre, pool[choice], sorted(design['items'])))


def turn_seats(room, items):
    """Face a one-sided group towards an accessible aisle. Never change its footprint."""
    rings = room.get('walkable')
    if not rings:
        return []
    floor = Polygon(rings[0], rings[1:])
    result = []
    for i, (p, role) in enumerate(zip(room.get('furniture', []), items)):
        if role in ('libraryTable', 'guestBed') or (p['kind'] not in ('sofa', 'lounge') and role != 'cushionSeat'):
            continue
        a, b, c, d = p['ring']
        length = max(.01, dist(a, d))
        centre = [(x+y)/2 for x, y in zip(a, c)]
        along = [u-v for u, v in zip(b, a)]
        normal = [(u-v)/length for u, v in zip(d, a)]

        def clearance(side):
            score = 0
            for f in (-.33, 0, .33):
                x, y = [v+f*u for v, u in zip(centre, along)]
                for step in (.45, .84, 1.38):
                    delta = side*(length/2 + step)
                    if not floor.contains(Point(x + delta*normal[0], y + delta*normal[1])):
                        break
                    score += 1
            return score

        forward = clearance(1)
        if forward <= 2 and clearance(-1) >= forward+3:
            result.append(i)
    return result


def compile_designs(scene, city, layouts, archived=()):
    """Use local neighbours as a repeat penalty. Traversal, locale and weather never affect design."""
    cameras = {r['id']: r.get('at') for r in archived}
    buildings = {b['id']: b for b in scene.get('buildings', [])}
    for b in scene.get('buildings', []):
        if b.get('of'):
            buildings.setdefault(b['of'], b)
    config = city.get('interiors') or {}
    schemes = {}
    neighbours = defaultdict(list)
    approaches = defaultdict(list)
    sideboards = defaultdict(list)
    ground = (city.get('palette') or {}).get('ground')
    for room in sorted(layouts, key=lambda r: str(r['id'])):
        if room.get('stage') not in ('furniture', 'finish', 'complete'):
            continue
        key = room['id']
        use = programme(room)
        building = buildings.get(key, {'id': key})
        style = style_for(city, building, room.get('grossArea', 0), scene.get('meta', {}).get('level', 3.2))
        pool = families(style, room, use)
        centre = room.get('marker') or room['door']['inside']
        seed = stable(key, room.get('use'), room.get('storey'), len(room.get('windows', [])), ground)
        near = sorted(neighbours[use], key=lambda other: dist(centre, other[0]))[:6]
        window_width = sum(w.get('w', 0) for w in room.get('windows', []))
        def cost(candidate):
            swatch, theme = candidate
            penalty = sum((int(swatch == s) + .55 * (theme == t) + 3 * (candidate == (s, t))) /
                          (1 + dist(centre, p) / 22) for p, s, t in near)
            daylight = .22 if window_width < 2 and swatch in ('slate', 'lacquer', 'juniper') else 0
            return penalty + daylight + .04 * pool.index(swatch) + (stable(seed, swatch, theme) % 1009)/2500
        swatch, theme = min(((s, t) for s in pool for t in range(4)), key=cost)
        neighbours[use].append((centre, swatch, theme))
        wall, floor, furniture, trim, accent, detail, pattern, dado = SWATCHES[swatch]
        timber = style.get('wood')
        wall = blend(wall, room.get('wall'), .15)
        trim = blend(trim, timber, .35)
        floor = blend(floor, ground, .14)
        finish = dict(wall=wall, floor=floor, furniture=furniture, trim=trim, accent=accent,
                      ceiling=blend(wall, '#fffaf0', .58), pattern=pattern,
                      wallPattern='panels' if dado=='slats' else 'plaster',
                      ceilingPattern='beams' if dado=='slats' else 'plaster')
        # Never overwrite a specified colour, custom material, or an unfinished surface.
        original = room['finish']
        explicit = (config.get('buildings') or {}).get(key, {})
        families_used = [k for k, v in FINISHES.items() if v == original]
        if not families_used or room['stage'] == 'furniture':
            finish = dict(original)
            dado = 'slats' if original.get('wallPattern') == 'panels' else 'rail'
        else:
            finish.update(config.get('finish', {}))
            finish.update((config.get('facades') or {}).get(families_used[0], {}))
            finish.update(explicit.get('finish', {}))
        if finish.get('ceilingPattern') == 'grid':
            lamp = 'strip'
        elif use == 'exhibition':
            lamp = 'track'
        elif use in ('work', 'care', 'utilities'):
            lamp = 'strip'
        else:
            lamp = ('dome', 'drum', 'lantern', 'globe')[theme]
        authored = bool(explicit.get('furniture'))
        arrangement = theme
        if not authored and use in ('residence', 'lodging') and any(
                p['kind'] == 'lounge' for p in room.get('furniture', [])):
            nearby = sorted(approaches[use], key=lambda other: dist(centre, other[0]))[:10]
            def repetition(k):
                repeated = sum(1/(1+dist(centre, p)/35) for p, code in nearby if k == code)
                return repeated + .09*(k % 4 != theme) + (stable(seed, k) % 1009)/8200
            arrangement = min(range(len(LIVING)), key=repetition)
            approaches[use].append((centre, arrangement))
        items = assign(room, use, theme, authored, arrangement)
        schemes[key] = dict(use=use, swatch=swatch, theme=theme, arrangement=arrangement, seed=seed, finish=finish,
                            dado=dado, lamp=lamp, detail=detail, items=items)
        if not authored and use in ('residence', 'lodging'):
            schemes[key]['focus'] = LIVING[arrangement % len(LIVING)]
        if not authored:
            dress_sideboards(room, schemes[key], centre, sideboards[use])
        turned = [] if authored else turn_seats(room, items)
        if turned:
            schemes[key]['turned'] = turned
        if not authored and not explicit.get('zones'):
            extra = extend_floor(room, schemes[key], cameras.get(key))
            if extra:
                schemes[key]['extension'] = extra
        live = visit_layout(room, schemes[key])
        if room['stage'] == 'complete':
            if (not authored and not explicit.get('zones') and families_used
                    and not explicit.get('finish') and use not in ('quiet', 'utilities')):
                inlay = entrance_inlay(live)
                if inlay:
                    schemes[key]['inlay'] = inlay
            heading = arrival_heading(live)
            if heading:
                schemes[key]['heading'] = heading
        mesh = route_mesh(live.get('walkable'))
        if mesh:
            schemes[key]['routeMesh'] = mesh
    return schemes
