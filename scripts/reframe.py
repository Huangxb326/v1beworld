"""Repackage trusted v14 offline scenes with the current shared atlas in a separate folder.

This does not run landmark code, re-download maps, or re-generate any interiors.
"""
import argparse
from html import escape
from html.parser import HTMLParser
import json
from pathlib import Path
import re

from gallery import ASSETS, assemble_gallery, english_edition, json_block, write_gallery


class Blocks(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.items = {}
        self.current = None
        self.navigation = []
        self.in_links = False
        self.link = None
        self.feed(source)
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag == 'nav' and 'place-links' in dict(attrs).get('class', '').split():
            self.in_links = True
        if self.in_links and tag == 'a':
            self.link = dict(attrs).get('href')
        if tag == 'script':
            self.current = dict(attrs).get('id')
            if self.current:
                if self.current in self.items:
                    raise ValueError('Duplicate script id ' + self.current)
                self.items[self.current] = []

    def handle_endtag(self, tag):
        if tag == 'nav':
            self.in_links = False
        if tag == 'a':
            self.link = None
        if tag == 'script':
            self.current = None

    def handle_data(self, data):
        if self.link:
            self.navigation.append((data, self.link))
        if self.current:
            self.items[self.current].append(data)

    def source(self, key):
        return ''.join(self.items[key])

    def data(self, key):
        return json.loads(self.source(key))


def upgrade_language(page, entry=None):
    """Refresh a trusted export's locale fields and shared menu, leaving model scripts intact."""
    tag = '<script type="application/json" id="editions">'
    if page.count(tag) != 1:
        raise ValueError('Expected one language dictionary')
    start = page.index(tag)
    end = page.index('</script>', start)
    blocks = Blocks(page)
    editions = blocks.data('editions')
    city = blocks.data('cityData') if 'cityData' in blocks.items else {}
    before = editions['en']
    after = english_edition(before, city, (entry or {}).get('en'))
    if before != after:
        editions['en'] = after
        page = page[:start] + json_block('editions', editions).rstrip() + page[end + len('</script>'):]
        # Keep the initial, script-free markup in sync with the live player.
        for key, prefix, suffix in (
            ('region', '<span data-i18n="region">', '</span>'),
            ('scene', '<canvas id="fig" tabindex="0" aria-label="', '"></canvas>'),
            ('name', '<title>VibeWorld · ', '</title>'),
            ('name', '<h1 id="placeName" data-i18n="name">', '</h1>'),
        ):
            if before.get(key) == after[key]:
                continue
            old = prefix + escape(before.get(key) or '') + suffix
            if page.count(old) != 1:
                raise ValueError(f'Unrecognized gallery markup for {key}')
            page = page.replace(old, prefix + escape(after[key]) + suffix, 1)

    # Only replace the edition controller, never the gallery or a site's custom scripts.
    controller = (ASSETS / 'edition.js').read_text(encoding='utf-8').strip()
    if controller not in page:
        first, last = controller.splitlines()[0], controller.splitlines()[-1]
        if page.count(first) != 1 or page.count(last) != 1:
            raise ValueError('Unrecognized language controller')
        start = page.index(first)
        end = page.index(last, start) + len(last)
        if '</script>' in page[start:end]:
            raise ValueError('Unexpected language controller boundary')
        page = page[:start] + controller + page[end:]
    return page


def check_preserved(before, after):
    """Fail before writing if any authored scene data or room references changed."""
    keys = ('cityData', 'sceneMeta', 'projectionData', 'roomGalleryData', 'editions')
    protected = ('projection', 'data') if 'nature' in before.items else ('projection', 'landmarks', 'sceneData')
    for key in (*keys, *protected, 'interiorIndex', *(k for k in before.items if k.startswith('interior-'))):
        if key not in before.items:
            continue
        if key in keys:
            if before.data(key) != after.data(key):
                raise ValueError('Repackaging changed ' + key)
        elif before.source(key) != after.source(key):
            raise ValueError('Repackaging changed ' + key)
    if before.navigation != after.navigation:
        raise ValueError('Repackaging changed place navigation')


def reframe(path, start='cinema'):
    """Keep embedded data and authored code. Upgrade shared components only."""
    html = path.read_text(encoding='utf-8')
    blocks = Blocks(html)
    city = blocks.data('cityData')
    if city.get('brand') != 'v1beworld' or city.get('overviewOnly') or 'harbour' in blocks.items or city.get('taiO'):
        raise ValueError('Expected a standard v14 interactive gallery')
    kit = ASSETS.parent / 'kit'
    parts = []
    layouts = []

    def script(key, text, kind='text/plain'):
        if key and not re.fullmatch(r'[\w:.-]+', key):
            raise ValueError('Unsupported script id ' + key)
        attrs = (f' type="{kind}"' if kind else '') + (f' id="{key}"' if key else '')
        parts.append('<script' + attrs + '>' + text.replace('</script', r'<\/script') + '</script>' + '\n')

    def current(key, kind='text/plain'):
        script(key, (kit / f'{key}.js').read_text(encoding='utf-8'), kind)

    # Projection may have a site-specific sun and nature may contain authored add-ons.
    script('projection', blocks.source('projection'))
    current('models')
    if 'nature' in blocks.items:
        data = blocks.source('data')
        prefix = re.match(r'\s*const SCENE=', data)
        if not prefix:
            raise ValueError('Unrecognized native landscape block')
        scene, _ = json.JSONDecoder().raw_decode(data, prefix.end())
        script('data', data)
        # The v14 native renderer ends at setSeason. Preserve all subsequent
        # extensions (e.g. railway and tea meshes) verbatim.
        _, marker, additions = blocks.source('nature').partition('setSeason(SEASON_Q||SEASONS[0].id);')
        if not marker:
            raise ValueError('Unrecognized landscape engine')
        engine = (ASSETS.parent / 'nature/nature.js').read_text(encoding='utf-8')
        script('nature', engine.rstrip('\n') + additions)
        current('painter')
    else:
        scene = blocks.data('sceneData')
        current('streetFigures')
        script('landmarks', blocks.source('landmarks'))
        for key in ('city', 'foliage', 'painter', 'firstPerson', 'reflections', 'realisticOverview'):
            current(key)
        if 'cityTerrain' in blocks.items:
            current('cityTerrain', '')
        script('sceneData', blocks.source('sceneData'), 'application/json')
        if 'interiorIndex' in blocks.items:
            for room in blocks.data('interiorIndex'):
                key = 'interior-' + room['id']
                script(key, blocks.source(key), 'application/json')
                layouts.append(blocks.data(key))
            script('interiorIndex', blocks.source('interiorIndex'), 'application/json')
            current('interiorRendering')
        script('', (ASSETS.parent / 'walk.js').read_text(encoding='utf-8'), '')
        if 'buildingOverview' in blocks.items:
            script('buildingOverview', (ASSETS.parent / 'interior.js').read_text(encoding='utf-8'), '')
    for key in ('cityData', 'sceneMeta'):
        script(key, blocks.source(key), 'application/json')
    settings = {'director': {'start': start}, 'palette': 'sage' if '<body class="sage"' in html else 'paper'}
    if 'directorData' in blocks.items:
        settings['director']['views'] = [s['view'] for s in blocks.data('directorData')['shots'] if 'view' in s]
    # A full rebuild replaces the player. Only read the old dictionary, so
    # older templates need not have the current menu or initial HTML labels.
    editions = blocks.data('editions')
    english = english_edition(editions['en'], city)
    if english != editions['en']:
        editions['en'] = english
        blocks.items['editions'] = [json.dumps(editions, ensure_ascii=False)]
    page = assemble_gallery(scene, city, parts, editions, blocks.data('projectionData'),
                            blocks.data('roomGalleryData'), settings, blocks.navigation, layouts)
    check_preserved(blocks, Blocks(page))
    return page


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('files', type=Path, nargs='+', help='trusted, self-contained v14 HTML files')
    parser.add_argument('--out', type=Path, required=True, help='separate output directory')
    parser.add_argument('--start', choices=['cinema', 'atlas'], default='cinema')
    args = parser.parse_args()
    names = set()
    inputs = {p.resolve() for p in args.files}
    for path in args.files:
        if path.name.casefold() in names or (args.out/path.name).resolve() in inputs:
            parser.error('Use distinct filenames and keep inputs outside the output folder')
        names.add(path.name.casefold())
    for path in args.files:
        try:
            page = reframe(path, args.start)
            write_gallery(args.out / path.name, page)
        except (OSError, ValueError, KeyError, TypeError) as error:
            parser.exit(1, f'{path.name}: {error}\n')
    print(f'Packaged {len(names)} worlds in {args.out}.')


if __name__ == '__main__':
    main()
