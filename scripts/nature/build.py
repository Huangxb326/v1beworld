#!/usr/bin/env python3
"""Package a prepared landscape in the offline VibeWorld gallery."""
import argparse, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.join(HERE, '..', '..', 'assets')


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--scene'); ap.add_argument('--city'); ap.add_argument('--out')
    ap.add_argument('--nav', default='', help='tabs in the header: "Name=page.html,Name=page.html" (the page whose name matches this place is the current tab)')
    ap.add_argument('--site', default='', help='build every place in --places into this folder as <place>.html, with one tab per place')
    ap.add_argument('--places', help='a folder of places, each with scene.json and city.json')
    a = ap.parse_args()
    if a.site:
        if not a.places:
            ap.error('--site requires --places with prepared landscapes')
        os.makedirs(a.site, exist_ok=True)
        places = [p for p in sorted(os.listdir(a.places)) if all(os.path.exists(os.path.join(a.places, p, f)) for f in ('scene.json', 'city.json'))]
        nav = ','.join(json.load(open(os.path.join(a.places, p, 'city.json'), encoding='utf-8'))['name'] + '=' + p + '.html' for p in places)
        for p in places: build(os.path.join(a.places, p, 'scene.json'), os.path.join(a.places, p, 'city.json'), os.path.join(a.site, p + '.html'), nav)
        return
    if not (a.scene and a.city and a.out): ap.error('--scene, --city and --out are needed (or --site)')
    build(a.scene, a.city, a.out, a.nav)


def build(scene_path, city_path, out, nav=''):
    with open(scene_path, encoding='utf-8-sig') as stream:
        scene = json.load(stream)
    with open(city_path, encoding='utf-8-sig') as stream:
        city = json.load(stream)
    if not city.get('name') or not city.get('seasons'):
        sys.exit('landscape configuration needs a name and at least one sourced season')
    if city.get('defaultSeason') and not any(s.get('id') == city['defaultSeason'] for s in city['seasons']):
        sys.exit('defaultSeason must name a configured season')
    bad = [s.get('id') for s in city.get('seasons', []) + city.get('occasions', []) if not all((s.get('note') or {}).get(k) for k in ('text', 'source', 'url'))]
    if bad: sys.exit(f'every season and occasion needs a note with text, source and url (only sourced facts go on the card): {bad}')
    if not city.get('life') or str(city['life']).endswith('.py'):   # built-in add-ons change the picture by season id themselves
        look, seen = (lambda s: json.dumps({k: v for k, v in s.items() if k not in ('id', 'label', 'icon', 'note')}, sort_keys=True)), {}
        for s in city.get('seasons', []):
            if look(s) in seen: print(f"note: seasons '{seen[look(s)]}' and '{s['id']}' would look the same on screen: give each its own light, water, leaves, bushes, weather or crowd")
            else: seen[look(s)] = s['id']
    kit = lambda n: open(os.path.join(SKILL, 'kit', n + '.js'), encoding='utf-8').read()
    architecture = os.path.join(os.path.dirname(scene_path), 'buildings3d.json')
    if os.path.isfile(architecture):
        with open(architecture, encoding='utf-8') as surfaces: scene['architecture'] = json.load(surfaces)
        from facades import build_facades
        scene['facades'] = build_facades(scene)
    if str(city.get('life', '')).endswith('.py'):          # your own add-on, e.g. work/life.py: populate(scene, osm_path)
        import importlib.util
        spec = importlib.util.spec_from_file_location('life', os.path.join(os.path.dirname(os.path.abspath(city_path)), city['life']))
        life = importlib.util.module_from_spec(spec); spec.loader.exec_module(life)
        life.populate(scene, os.path.join(os.path.dirname(scene_path), 'osm.json'))
    elif city.get('life')=='snowpark':
        from snowpark import populate_park
        populate_park(scene)
    elif city.get('life')=='railway':
        from gorge_rail import populate_rail
        populate_rail(scene)
    elif city.get('life')=='rice':
        from ricefarm import populate_rice
        populate_rice(scene)
    elif city.get('life')=='tea':
        from teafarm import populate_tea
        populate_tea(scene)
    elif city.get('life')=='porec':
        from porec import populate_porec
        populate_porec(scene, os.path.join(os.path.dirname(scene_path), 'osm.json'))
    elif city.get('life') in ('furong','yulong'):
        from rivertowns import populate
        populate(scene, city['life'], os.path.join(os.path.dirname(scene_path), 'osm.json'))
    elif city.get('life'):
        from settlement import populate
        populate(scene, city['life'], os.path.join(os.path.dirname(scene_path), 'osm.json'))

    meta = scene['meta']
    city['brand'] = 'v1beworld'
    city['followView'] = 'rider' if scene.get('park') else 'boat'
    source = meta['dem']
    city['groundElevation'] = {
        'source': {'name': source['source'], 'url': source.get('url'), 'spacing': source.get('px')},
        'base': meta['low'], 'top': meta['high'], 'step': meta['cell'],
    }
    additions = (
        ' Source-guided elevation adjustments are illustrative.' if meta.get('shaped') else '',
        ' Some water or vegetation was added by hand.' if meta.get('added') else '',
        ' Riverbank plants and shoreline boulders are illustrative.' if scene.get('margins') else '',
        ' Woodland boundaries are joined outside the frame.' if meta.get('joinedWoodland') else '',
    )
    map_note = (
        f"The square is turned {meta['rotation']:g}°. Water, trails, roads, vegetation and named points "
        "come from OpenStreetMap. Rock and water colours, individual plants, lighting and weather are illustrative."
        + ''.join(additions)
    )
    local_notes = {
        'furong': 'Water levels at the mapped ledges are reconstructed. OpenStreetMap locates the shoreline and lanes. Lanes, planting, figures and architectural details are illustrative.',
        'yulong': 'Water levels at the mapped ledges are reconstructed. Shorelines and paths follow OpenStreetMap. Architectural details, planting and figures are illustrative.',
        'tea': 'Farm lanes and the viewpoint come from OpenStreetMap. Field boundaries are interpreted from GSI aerial imagery. Individual hedges, bench cuts, snow, equipment and people are illustrative.',
        'railway': 'The elevations include local cuts for the track and tunnel. Rail alignment, riverbanks and roads come from OpenStreetMap. The train, bridge span, portal details and planting are illustrative.',
        'rice': 'Roads come from OpenStreetMap. Terrace cuts, bunds, lanes, houses and workers are illustrative.',
    }
    city['mapNote'] = local_notes.get(city.get('life'), map_note)

    def asset(name):
        with open(os.path.join(SKILL, name), encoding='utf-8') as stream:
            return stream.read()

    def block(name, source):
        return f'<script type="text/plain" id="{name}">\n' + source.replace('</script', '<\\/script') + '\n</script>\n'

    def packed(data):
        return json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c')

    engine = asset('nature/nature.js')
    for enabled, script in ((city.get('life') == 'yulong', 'yulong'), (scene.get('railway'), 'railway'),
                            (scene.get('rice'), 'rice'), (scene.get('tea'), 'tea'), (scene.get('park'), 'snowpark')):
        if enabled:
            engine += '\n' + asset(f'nature/{script}.js')
    projection = kit('projection')
    if meta.get('sun') and meta['sun'] != [-.47, -.63, .91]:
        projection = projection.replace('const SUN=norm([-.47,-.63,.91]);', f'const SUN=norm({json.dumps(meta["sun"])});')
    page_meta = {key: meta[key] for key in ('lat', 'lon', 'size', 'rotation', 'osm_base')}
    parts = [
        block('projection', projection), block('models', kit('models')),
        block('data', f'const SCENE={packed(scene)}; const CITY={packed(city)};'),
        block('nature', engine), block('painter', kit('painter')),
        f'<script type="application/json" id="cityData">{packed(city)}</script>\n',
        f'<script type="application/json" id="sceneMeta">{packed(page_meta)}</script>\n',
    ]
    sys.path.insert(0, os.path.dirname(HERE))
    from gallery import render_gallery, write_gallery

    html = render_gallery(scene, city, parts, [], city_path, nav)
    write_gallery(out, html)
    print(f'Built {out} ({len(html) // 1024} KB)')


if __name__ == '__main__':
    main()
