"""Package a scene, its rendering engine and its multilingual atlas as one offline page."""
import base64
from html import escape
import json
import math
import os
import re
from stat import S_IMODE
from pathlib import Path
from string import Template
from uuid import uuid4
from urllib.parse import urlsplit

ASSETS = Path(__file__).resolve().parents[1] / 'assets' / 'gallery'


def install_viewer(page, *, site=False):
    """Give existing and newly built players the same self-contained controls.

    Upgrade only our own block. Keep the original renderer, tours, navigation
    and translated scene data byte-for-byte, including on repeated imports.
    """
    if 'id="stage"' not in page or 'id="views"' not in page:
        return page
    marker = '<!-- vw-viewer -->'
    end = '<!-- /vw-viewer -->'
    if marker in page:
        if page.count(marker) != 1 or page.count(end) != 1:
            raise ValueError('Invalid viewer block')
        page = re.sub(re.escape(marker) + '.*?' + re.escape(end) + '\n?', '', page, flags=re.S)
    if page.count('</head>') != 1:
        raise ValueError('Expected one gallery head')
    mode = ' data-site' if site else ''
    style = (ASSETS / 'viewer.css').read_text(encoding='utf-8')
    script = (ASSETS / 'viewer.js').read_text(encoding='utf-8')
    block = f'{marker}\n<style>{style}</style>\n<script{mode}>{script}</script>\n{end}\n'
    return page.replace('</head>', block + '</head>')


def json_block(name, data):
    content = json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    return f'<script type="application/json" id="{name}">{content}</script>\n'


def projection_data(scene, city, gallery):
    """Project the terrain and building bounds in the same orthographic basis as the painter."""
    meta = scene['meta']
    size = meta['size']
    camera = dict(yaw=-35, pitch=33, x=0, y=0, z=4, zoom=302 / (size * 1.62))
    authored = {**city.get('cameras', {}).get('iso', {}), **gallery.get('opening', {})}
    camera.update(authored)
    yaw, pitch = (math.radians(camera[k]) for k in ('yaw', 'pitch'))
    sin_y, cos_y = math.sin(yaw), math.cos(yaw)
    sin_p, cos_p = math.sin(pitch), math.cos(pitch)
    half = size / 2
    terrain = scene.get('terrain') or {}
    points = [(x, y, -2) for x in (-half, half) for y in (-half, half)]
    if terrain:
        grid = terrain['grid']
        step = size / (grid - 1)
        points.extend(((i % grid) * step - half, (i // grid) * step - half, z)
                      for i, z in enumerate(terrain['heights']))
    if 'height' in scene:  # Native landscape terrain is encoded relative to the lowest sample.
        relief = meta['high'] - meta['low']
        points.extend((x, y, relief) for x in (-half, half) for y in (-half, half))
    else:
        defaults = city.get('styles', {}).get('default', {})
        bases = terrain.get('buildingBases', {})
        for building in scene.get('buildings', []):
            style = {**defaults, **city.get('buildings', {}).get(building['id'], {})}
            levels = building.get('lv') or style.get('levels') or 3
            floor = style.get('floor') or city.get('level') or 3.2
            height = style.get('height') or building.get('h') or (levels * floor + (building.get('rh') or 2))
            base = (building.get('terrainSection') or {}).get('base', bases.get(building.get('of') or building['id'], 0))
            points.extend((p[0], p[1], base + height) for p in building['ring'])
    lo, hi, radius = math.inf, -math.inf, 0
    for x, y, z in points:
        dx, dy = x - camera['x'], y - camera['y']
        radius = max(radius, abs(-sin_y * dx + cos_y * dy))
        up = -sin_p * (cos_y * dx + sin_y * dy) + cos_p * z
        lo, hi = min(lo, up), max(hi, up)
    if 'z' not in authored:
        camera['z'] = (lo + hi) / (2 * cos_p)
    centre = cos_p * camera['z']
    scale = 2 * math.sqrt(1.5)
    frame = {'opening': camera, 'projectedExtents': [radius * scale, max(hi - centre, centre - lo) * scale]}
    if 'portraitPitch' in gallery:
        frame['portraitPitch'] = gallery['portraitPitch']
    return frame


def read_config(city_path):
    config_path = Path(city_path).with_suffix('.gallery.json')
    # A sibling gallery.json belongs to the conventional city.json in the same folder.
    if Path(city_path).name == 'city.json':
        config_path = Path(city_path).with_name('gallery.json')
    return json.loads(config_path.read_text(encoding='utf-8')) if config_path.is_file() else {}


def source_url(url):
    return url if url and urlsplit(url).scheme in ('https', 'http') else ''


# Keep accented place names. Source data can also contain Han place names
# and production notes intended for other editions.
HAN = re.compile(r'[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\U00020000-\U000323af]')


def english_place(edition, catalog=None):
    """Localize visible geography and the canvas label without altering citations."""
    def clean(value):
        return value if isinstance(value, str) and value.strip() and not HAN.search(value) else ''

    catalog = catalog or {}
    label = clean(edition.get('sceneLabel')) or 'Interactive model'
    subject = clean(catalog.get('name'))
    name = clean(edition.get('name'))
    if not name or name == label:
        name = subject or label
    region = clean(edition.get('region')) or clean(catalog.get('place'))
    scene = clean(edition.get('scene'))
    if not scene or scene == label:
        subject = subject or name
        scene = f'{label} · {subject}' if subject != label else label
    return {**edition, 'name': name, 'region': region, 'scene': scene}


def english_edition(edition, city, catalog=None):
    """Prepare the English display text without editing the source records."""
    result = english_place(edition, catalog)
    # Match conditionCopy in the player. A partial translation can inherit
    # the source name from the original season or special event.
    states = city.get('seasons', []) + city.get('occasions', [])
    sources = {state['id']: (state.get('note') or {}).get('source') for state in states}
    conditions = dict(edition.get('conditions', {}))
    for key, note in conditions.items():
        if 'source' in note:
            sources[key] = note['source']
    label = edition.get('sourceLabel')
    if not isinstance(label, str) or not label.strip() or HAN.search(label):
        label = 'Source'
    for key, source in sources.items():
        if isinstance(source, str) and HAN.search(source):
            conditions[key] = {**conditions.get(key, {}), 'source': label}
    if conditions:
        result['conditions'] = conditions
    return result


def editions_for(city, gallery, landscape, elevation):
    dictionary = json.loads((ASSETS / 'ui.json').read_text(encoding='utf-8'))
    states = city.get('seasons', []) + city.get('occasions', [])
    result = {}
    for code, ui in dictionary.items():
        authored = gallery.get('locales', {}).get(code, {})
        original = code == gallery.get('sourceLocale', 'en')
        titles = {v['id']: v['label'] if original else f"{ui['viewLabel']} {i}"
                  for i, v in enumerate(city.get('views', []), 1)}
        conditions = {}
        for i, state in enumerate(states, 1):
            note = state.get('note') or {}
            label = state['label'] if original else ui.get(state['id'], f"{ui['climate']} {i}")
            conditions[state['id']] = {'label': label, 'text': note.get('text', '') if original else ui['conditionHelp'],
                                       'source': note.get('source', '') if original else ui['sourceLabel'],
                                       'url': source_url(note.get('url'))}
        notes = []
        for i, note in enumerate(city.get('notes', []), 1):
            title = note.get('title', '') if original else f"{ui['referenceLabel']} {i}"
            notes.append({'title': title, 'text': note.get('text', '') if original else '',
                          'links': [{'label': link.get('label', '') if original else f"{ui['sourceLabel']} {j}",
                                     'url': source_url(link.get('url'))}
                                    for j, link in enumerate(note.get('links', []), 1)]})
        interpretation = ui['landscapeInterpret' if landscape else 'streetInterpret']
        legend = [{'name': item['name'] if original else f"{ui['mapKey']} {i}",
                   'source': item.get('source', '') if original else ''}
                  for i, item in enumerate(city.get('legend', []), 1)]
        edition = {
            **ui,
            'name': city['name'], 'region': city.get('region', ''),
            'description': (city.get('description') or city.get('place') or ui['placeIntro']) if original else ui['placeIntro'],
            'climate': (city.get('seasonLabel') or ui['climate']) if original else ui['climate'],
            'record': ui['landscapeRecord' if landscape else 'streetRecord'],
            'interpret': (city.get('mapNote') or interpretation) if original else interpretation,
            'elevation_source': elevation.get('source', {}).get('name', ''),
            'notes': notes, 'legend': legend, 'credits': city.get('credits') or [],
            **authored,
        }
        translations = authored.get('conditions', {})
        edition['conditions'] = {key: {**note, **translations.get(key, {})} for key, note in conditions.items()}
        # Apply display fallbacks only after merging authored translations.
        if code == 'en':
            edition = english_edition(edition, city)
        elif not authored.get('scene'):
            edition['scene'] = f"{ui['sceneLabel']} · {edition['name']}"
        if landscape:
            edition['credits'] = [*edition['credits'], {'label': ui['landscapeCredit'],
                                                        'url': 'https://april-zhu.com/pocketnature'}]
        edition['titles'] = {**titles, **authored.get('titles', {})}
        if city.get('terrainUnavailable'):
            edition['record'] += ' ' + ui['terrainUnavailable']
        if elevation and 'base' in elevation and 'top' in elevation:
            text = f"{elevation['base']:g}–{elevation['top']:g} {ui['metreUnit']} ({ui['datum']})."
            for value, key in ((elevation.get('step'), 'modelSpacing'), (elevation['source'].get('spacing'), 'sourceSpacing')):
                if value is not None:
                    text += f" {ui[key]} · {value} {ui['metreUnit']}."
            src = elevation['source']
            links = []
            if source_url(src.get('url')):
                links.append({'label': src.get('name') or ui['elevationLabel'], 'url': src['url']})
            edition['notes'] = [*edition['notes'], {'title': ui['elevationLabel'], 'text': text, 'links': links}]
        result[code] = edition
    return result


def render_gallery(scene, city, model_blocks, interiors, config_path, nav=''):
    gallery = read_config(config_path)
    elevation = city.get('groundElevation') or {}
    if not elevation and scene.get('terrain'):
        terrain = scene['terrain']
        elevation = {'source': terrain['source'], 'base': terrain['baseElevation'],
                     'top': terrain['baseElevation'] + max(terrain['heights']),
                     'step': scene['meta']['size'] / (terrain['grid'] - 1)}
    editions = editions_for(city, gallery, 'height' in scene, elevation)
    projection = projection_data(scene, city, gallery)
    initial_season = gallery.get('season', city.get('defaultSeason'))
    if initial_season in {state['id'] for state in city.get('seasons', [])}:
        projection['season'] = initial_season
    return assemble_gallery(scene, city, model_blocks, editions, projection, None, gallery, nav, interiors)


def assemble_gallery(scene, city, model_blocks, editions, projection, rooms, gallery, nav='', layouts=()):
    """Final packaging shared by new builds and offline editions of archived scenes."""
    from director import compile_director
    elevation = city.get('groundElevation') or {}
    if not elevation and scene.get('terrain'):
        elevation = {'source': scene['terrain']['source']}
    designs = {}
    if layouts:
        from room_design import compile_designs
        from room_space import visit_layout
        designs = compile_designs(scene, city, layouts, rooms or ())
        layouts = [visit_layout(room, designs.get(room['id'])) for room in layouts]
        schedules = {r['id']: r['design'] for r in layouts if 'design' in r}
    archived = rooms is not None
    if not archived:
        rooms = []
        if layouts:
            from gallery_rooms import choose_rooms
            rooms = choose_rooms(layouts, schedules)
    blocks = [*model_blocks, json_block('editions', editions), json_block('projectionData', projection),
              json_block('roomGalleryData', rooms)]
    if designs:
        from gallery_rooms import tour_views
        blocks.append(json_block('roomDesignData', designs))
        if archived:
            blocks.append(json_block('roomTourData', tour_views(layouts, schedules, rooms)))
        fittings = '\n'.join((ASSETS.parent / 'kit' / name).read_text(encoding='utf-8')
                             for name in ('roomLighting.js', 'roomIslands.js', 'roomVariations.js', 'roomFittings.js'))
        blocks.append('<script type="text/plain" id="roomFittings">' + fittings + '</script>\n')
    styles = (ASSETS / 'gallery.css').read_text(encoding='utf-8')
    scripts = ['edition.js', 'photographs.js']
    if layouts:
        scripts.append('roomGuide.js')
        blocks.append(json_block('roomLabels', json.loads((ASSETS / 'roomLabels.json').read_text(encoding='utf-8'))))
    scripts.append('page.js')
    if city.get('taiO'):
        styles += '\n' + (ASSETS / 'tai-o.css').read_text(encoding='utf-8')
        blocks.append((ASSETS / 'tai-o.html').read_text(encoding='utf-8'))
        scripts.extend(['harbour-audio.js', 'tai-o.js'])
    elif not city.get('overviewOnly') and gallery.get('director') is not False:
        plan = compile_director(scene, city, projection['opening'], gallery.get('director'))
        source = elevation.get('source') or {}
        if source.get('name'):
            plan['elevation'] = source['name']
        blocks.append(json_block('directorData', plan))
        blocks.append((ASSETS / 'cinema.html').read_text(encoding='utf-8'))
        styles += '\n' + (ASSETS / 'cinema.css').read_text(encoding='utf-8')
        scripts.extend(['lens.js', 'postcard.js', 'sequence.js', 'cinema.js'])
    runtime = '\n'.join((ASSETS / name).read_text(encoding='utf-8') for name in scripts)
    blocks.append('<script>\n' + runtime + '\n</script>\n')
    meta = scene['meta']
    license_bytes = (ASSETS.parents[1] / 'LICENSE').read_bytes()
    brand_mark = base64.b64encode((ASSETS / 'vibeworld-mark.png').read_bytes()).decode('ascii')
    strings = {key: escape(value, quote=True) for key, value in editions['en'].items() if isinstance(value, str)}
    tabs = []
    links = (item.split('=', 1) for item in nav.split(',') if item) if isinstance(nav, str) else nav
    for name, url in links:
        if not urlsplit(url).scheme and not url.startswith('//'):
            current = ' aria-current="page"' if name == city['name'] else ''
            tabs.append(f'<a href="{escape(url, quote=True)}"{current}>{escape(name)}</a>')
    page = Template((ASSETS / 'gallery.html').read_text(encoding='utf-8')).substitute(
        strings, css=styles, model=''.join(blocks),
        brand_mark='data:image/png;base64,' + brand_mark,
        place='sage' if gallery.get('palette') == 'sage' else 'paper',
        nav='<nav class="place-links">' + ' · '.join(tabs) + '</nav>' if tabs else '',
        extent=f"{meta['lat']:.5f}°, {meta['lon']:.5f}° · {meta['size']:g} × {meta['size']:g}",
        elevation_url=escape(source_url(elevation.get('source', {}).get('url')), quote=True),
        license_url='data:text/plain;charset=utf-8;base64,' + base64.b64encode(license_bytes).decode('ascii'))
    return install_viewer(page)


def write_gallery(output, html):
    target = Path(output)
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(f'.{target.name}.{uuid4().hex}.tmp')
    try:
        with temporary.open('x', encoding='utf-8') as stream:
            stream.write(html)
        if target.exists():
            os.chmod(temporary, S_IMODE(target.stat().st_mode))
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)
