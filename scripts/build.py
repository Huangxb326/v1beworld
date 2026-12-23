#!/usr/bin/env python3
"""Assemble a VibeWorld gallery page: one self-contained HTML file that works offline and from disk.

  python3 build.py --scene work/scene.json --city work/city.json [--landmarks work/landmarks.js] --out v1beworld.html

city.json is checked first (required fields, every season and occasion has a sourced note). The page carries the
shared drawing kit, the scene, city.json and landmarks.js; the atlas starts the renderer and photographs this scene.
"""
import argparse, json, math, os, re, sys
from plot_frame import FRAME_KEYS
from gallery import render_gallery, write_gallery
HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, '..', 'assets')

REQUIRED = ['name', 'seasons', 'styles']


def check_city(city, scene):
    problems, warnings = [], []
    for k in REQUIRED:
        if k not in city: problems.append(f'city.json needs "{k}"')
    ids = set()
    for s in city.get('seasons', []) + city.get('occasions', []):
        if 'id' not in s or 'label' not in s: problems.append(f'every season/occasion needs id and label: {s}'); continue
        if s['id'] in ids: problems.append(f'duplicate season id {s["id"]}')
        ids.add(s['id'])
        n = s.get('note') or {}
        if not (n.get('text') and n.get('source') and n.get('url')):
            problems.append(f'season "{s["id"]}" needs a note with text, source and url (only sourced facts go on the card)')
    months = city.get('months')
    if months and (len(months) != 12 or any(m not in ids for m in months)):
        problems.append('months must list 12 season ids, January first')
    # seasons must look different. A season shows through what it changes on screen; leaves only count where some trees shed them
    # the share of the scene's trees that shed their leaves, from each tree's species and its rule (a mix counts by its shares)
    tr = city.get('trees') or {}; default = tr.get('default') or {}; rules = tr.get('rules') or []
    def shed_share(species):
        r = next((r for r in rules if re.search(r.get('match', '^$'), species or '', re.I)), None)
        base = {**default, **(r or {})}; mix = base.get('mix') or [{}]; tot = sum(m.get('share', 1) for m in mix)
        return sum(m.get('share', 1) for m in mix if not {**base, **m}.get('evergreen')) / tot
    sp = scene.get('species') or []; trees = scene.get('trees') or []
    shed = sum(shed_share(sp[t[2]] if 0 <= t[2] < len(sp) else '') for t in trees) / len(trees) if trees else 0
    sheds = shed >= .25
    def look(x):
        keys = ('wet', 'snow', 'ice', 'haze', 'wx', 'umbrellas', 'coats', 'cafes', 'boats', 'night', 'lightFalls', 'petals', 'decor', 'dress', 'grass')
        return json.dumps([x.get(k) for k in keys] + ([x.get('leaves')] if sheds else []), sort_keys=True)
    chips = [x for x in city.get('seasons', []) if 'id' in x]
    for i, x in enumerate(chips):
        for y in chips[i + 1:]:
            if look(x) == look(y):
                warnings.append(f'seasons "{x["id"]}" and "{y["id"]}" will look the same on screen (only the crowd differs'
                                + ('' if sheds else f'; only {round(shed * 100)}% of the trees here shed their leaves, so the leaf season barely shows')
                                + '). Merge them, or give each something real that differs: see references/seasons-occasions.md')
    bids = {b['id'] for b in scene['buildings']}
    for bid in (city.get('buildings') or {}):
        if bid not in bids: warnings.append(f'buildings: id {bid} is not in the scene (cut away or a typo)')
    highlight_ids = bids | {b['of'] for b in scene['buildings'] if b.get('of')}
    for item in city.get('views', []) + city.get('legend', []):
        label = item.get('label') or item.get('name')
        if 'camera' not in item:
            problems.append(f'view/legend "{label}" needs a camera')
        if 'building' in item:
            target = item['building']
            if not isinstance(target, str) or target not in highlight_ids:
                problems.append(f'view/legend "{label}" needs a valid building ID from the plot')
    for n in city.get('notes', []):
        if not n.get('links'): warnings.append(f'field note "{n.get("title")}" has no source link')
    return problems, warnings


def read_terrain(path, meta):
    with open(path, encoding='utf-8') as stream:
        terrain = json.load(stream)
    frame = {key: meta[key] for key in FRAME_KEYS}
    if terrain.get('frame') != frame:
        raise ValueError('terrain and city must use the same plot centre, rotation and size')
    count, levels = terrain.get('grid'), terrain.get('heights')
    if (type(count) is not int or not 2 <= count <= 260 or not isinstance(levels, list)
            or len(levels) != count * count or any(type(z) not in (int, float) or not math.isfinite(z) for z in levels)):
        raise ValueError('terrain must contain a square grid of finite heights')
    base = terrain.get('baseElevation')
    if type(base) not in (int, float) or not math.isfinite(base) or not isinstance(terrain.get('source'), dict):
        raise ValueError('terrain must include a finite base elevation and a source')
    return terrain


def add_city_options(ap):
    ap.add_argument('--landmarks', default='', help='optional landmarks.js with hand-built famous buildings')
    ap.add_argument('--overview-only', action='store_true', help='build a single-style overview preview')
    indoors = ap.add_mutually_exclusive_group()
    indoors.add_argument('--interiors', action='store_true', help='generate walkable interiors (the street default)')
    indoors.add_argument('--no-interiors', dest='interiors', action='store_false', help='omit walkable interiors')
    ap.set_defaults(interiors=None)
    ap.add_argument('--interior-building', action='append', default=[], metavar='OSM_ID',
                    help='restrict generation to this building; may be repeated')
    ap.add_argument('--interior-limit', type=int, help='maximum interiors in this output (0 measures shared runtime only)')
    ap.add_argument('--interior-stage', choices=('shell', 'furniture', 'finish', 'complete'), default='complete',
                    help='preview the indoor layout through this stage')
    ap.add_argument('--interior-report', help='save stage geometry and building reports as JSON for review')
    ap.add_argument('--interior-edits', help='apply versioned local furniture translations from JSON')
    style = ap.add_mutually_exclusive_group()
    style.add_argument('--style', choices=('realistic', 'illustration'), default='realistic',
                       help='initial style for all city views (default: realistic)')
    style.add_argument('--realistic-overview', dest='style', action='store_const', const='realistic',
                       help=argparse.SUPPRESS)


def validate_city_options(a, ap):
    if a.interior_limit is not None and a.interior_limit < 0:
        ap.error('--interior-limit needs a nonnegative number')
    custom_interiors = (a.interior_building or a.interior_limit is not None or a.interior_stage != 'complete'
                        or a.interior_report or getattr(a, 'interior_edits', None))
    if a.overview_only and (a.interiors or custom_interiors):
        ap.error('overview previews do not include interiors')
    if a.interiors is False and custom_interiors:
        ap.error('interior options cannot be combined with --no-interiors')


def build_city(a, scene, city, terrain=None):
    from interior_edits import InteriorEditError, read_edits
    edit_path = getattr(a, 'interior_edits', None)
    if edit_path:
        paths = [edit_path, a.out]
        if a.interior_report:
            paths.append(a.interior_report)
        if len({os.path.realpath(path) for path in paths}) != len(paths):
            sys.exit('Use separate files for interior edits, the interior report, and the HTML output')
    try:
        edits = read_edits(edit_path) if edit_path else {}
    except InteriorEditError as error:
        sys.exit(f'Interior edits: {error}')
    city['renderStyle'] = a.style
    city.pop('terrainPreview', None)
    if a.overview_only:
        city['overviewOnly'] = True
    if terrain:
        from city_terrain import prepare_city_terrain
        scene['terrain'] = terrain
        prepare_city_terrain(scene, walk=not a.overview_only)
        city['terrainPreview'] = True
    else:
        scene.pop('terrain', None)
    problems, warnings = check_city(city, scene)
    for w in warnings: print('note:', w)
    if problems:
        for p in problems: print('PROBLEM:', p)
        sys.exit('Fix city.json and run again.')
    enabled = not a.overview_only and a.interiors is not False
    if edits and (not enabled or a.interior_limit == 0 or a.interior_stage == 'shell'):
        sys.exit('Interior edits require an enabled furniture, finish, or complete interior build')
    scene.pop('indoorEntrances', None)
    interiors = []
    report_data = None
    if enabled:
        from interiors import generate, public_index
        if a.interior_limit == 0:
            candidates, rejected = 0, {}
        else:
            try:
                interiors, candidates, rejected = generate(
                    scene, city, a.interior_building, a.interior_limit, bool(a.landmarks),
                    a.interior_stage, edits_by_building=edits)
            except InteriorEditError as error:
                sys.exit(f'Interior edits: {error}')
        print(f'Interiors ({a.interior_stage}): {len(interiors)} ready from {candidates} building records')
        missing_edits = set(edits) - {layout['id'] for layout in interiors}
        if missing_edits:
            sys.exit('Interior edit buildings were not built: ' + ', '.join(sorted(missing_edits)))
        if a.interior_report:
            report_data = dict(stage=a.interior_stage, candidates=candidates, rejected=dict(rejected), layouts=interiors)
        for reason, count in sorted(rejected.items()):
            print(f'  {count}: {reason}')
        missing = set(a.interior_building) - {p['id'] for p in interiors}
        if missing:
            sys.exit('Requested interiors could not be prepared: ' + ', '.join(sorted(missing)))
        if not interiors and a.interior_limit != 0:
            message = 'No usable interiors. Check entrance and footprint coverage.'
            if a.interiors:
                sys.exit(message)
            print('note:', message)
        scene['indoorEntrances'] = [public_index(layout, i) for i, layout in enumerate(interiors, 1)]
        if terrain:
            scene.setdefault('walk', []).extend([layout['door']['approach']] for layout in interiors if layout['door'].get('approach'))
        for layout in interiors:
            floor = layout['floor'] + layout.get('groundOffset', 0)
            print(f'  {layout["id"]}: {layout["purpose"]} at {floor:.2f} m, '
                  f'{layout["openArea"]:.0f}/{layout["grossArea"]:.0f} m2, {len(layout["furniture"])} furniture groups')
    include_interiors = bool(interiors) or (enabled and a.interior_limit == 0)
    highlight = include_interiors or any(item.get('building') for item in city.get('views', []) + city.get('legend', [])[:4])
    kit = lambda n: open(os.path.join(ASSETS, 'kit', n + '.js'), encoding='utf-8').read()
    lm = open(a.landmarks, encoding='utf-8').read() if a.landmarks else '/* no hand-built landmarks */'
    def block(i, t):
        t = t.replace('</script', '<' + chr(92) + '/script')
        return '<script type="text/plain" id="' + i + '">\n' + t + '\n</script>\n'

    def json_block(id, value):
        content = json.dumps(value, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c')
        return f'<script type="application/json" id="{id}">{content}</script>\n'

    meta = {k: scene['meta'][k] for k in FRAME_KEYS}
    meta['osm_base'] = scene['meta'].get('osm_base')
    parts = [block('projection', kit('projection')), block('models', kit('models')), block('streetFigures', kit('streetFigures')),
             block('landmarks', lm), block('city', kit('city')), block('foliage', kit('foliage')), block('painter', kit('painter')),
             block('firstPerson', kit('firstPerson')),
             block('reflections', kit('reflections')), block('realisticOverview', kit('realisticOverview')),
             *(['<script id="cityTerrain">\n' + kit('cityTerrain') + '\n</script>\n'] if terrain else []),
             json_block('sceneData', scene), json_block('cityData', city), json_block('sceneMeta', meta),
             *[json_block('interior-' + layout['id'], layout) for layout in interiors],
             *([json_block('interiorIndex', scene['indoorEntrances']), block('interiorRendering', kit('interiorRendering'))] if include_interiors else []),
             *(['<script>\n' + open(os.path.join(ASSETS, 'walk.js'), encoding='utf-8').read() + '\n</script>\n'] if not city.get('overviewOnly') else []),
             *(['<script id="buildingOverview">\n' + open(os.path.join(ASSETS, 'interior.js'), encoding='utf-8').read() + '\n</script>\n'] if highlight else [])]
    config_path = getattr(a, 'config', None) or getattr(a, 'city', None) or a.work / 'city.json'
    html = render_gallery(scene, city, parts, interiors, config_path)
    if report_data is not None:
        write_gallery(a.interior_report, json.dumps(report_data, ensure_ascii=False, indent=2) + '\n')
    write_gallery(a.out, html)
    print(f'Built {a.out} ({len(html) // 1024} KB). Open it in a browser, or check it with: node scripts/render.mjs {a.out} --out shots/')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--scene', default='work/scene.json'); ap.add_argument('--city', default='work/city.json')
    ap.add_argument('--terrain', help='city_terrain.py elevation grid')
    add_city_options(ap)
    ap.add_argument('--out', default='v1beworld.html')
    a = ap.parse_args()
    validate_city_options(a, ap)
    try:
        with open(a.scene, encoding='utf-8') as stream:
            scene = json.load(stream)
        with open(a.city, encoding='utf-8') as stream:
            city = json.load(stream)
        terrain = read_terrain(a.terrain, scene['meta']) if a.terrain else None
        build_city(a, scene, city, terrain)
    except (OSError, ValueError) as error:
        ap.error(str(error))


if __name__ == '__main__':
    main()
