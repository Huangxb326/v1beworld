#!/usr/bin/env python3
"""Verify the 100 numbered offline VibeWorld release previews."""

import argparse
from base64 import b64decode
from collections import Counter
from html.parser import HTMLParser
import json
from math import isfinite
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from shapely.geometry import Point, Polygon

from gallery import HAN
from homepage.catalog import parse_catalog
from room_space import visit_layout


ROOT = Path(__file__).resolve().parents[1]
WORLDS = ROOT / 'docs' / 'worlds'
NUMBERS = set(range(1, 101))
ENTRY = re.compile(r'^(\d+)\. .*?生成 (\d+) × (\d+) 米.*?采用(街区|景观)模式', re.M)
FILENAME = re.compile(r'v1beworld-.+_(\d{3})\.html')


class LinkedAssets(HTMLParser):
    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        keys = ('src', 'poster', 'href') if tag == 'link' else ('src', 'poster')
        for key in keys:
            url = (attrs.get(key) or '').strip()
            if url and not url.startswith(('data:', '#')):
                raise ValueError(f'linked runtime asset {tag} {url}')


def catalog(path):
    entries = {}
    text = path.read_text(encoding='utf-8')
    if path.suffix == '.js':
        modes = {'street': '街区', 'landscape': '景观'}
        for world in parse_catalog(text):
            size, kind = world.get('size'), world.get('kind')
            if type(size) is not int or size <= 0 or kind not in modes:
                raise ValueError(f"Invalid size or kind for {world['file']}")
            entries[int(world['id'])] = size, modes[kind]
        if not NUMBERS.issubset(entries):
            raise ValueError('catalog must include worlds 001–100')
        return entries
    # Explicit --catalog paths can still point to the original Markdown format.
    for index, width, height, mode in ENTRY.findall(text):
        number = int(index)
        if number in entries or width != height:
            raise ValueError(f'invalid catalog entry {number:03d}')
        entries[number] = int(width), mode
    if entries.keys() != NUMBERS:
        raise ValueError('catalog must contain 100 entries numbered 001–100')
    return entries


def numbered_pages(directory, numbers):
    pages = {}
    for path in sorted(directory.glob('*.html')):
        if path.name == 'index.html':
            continue
        filename = FILENAME.fullmatch(path.name)
        if not filename:
            raise ValueError(f'{path.name}: expected a numbered VibeWorld HTML')
        number = int(filename[1])
        if number not in numbers or number in pages:
            raise ValueError(f'{path.name}: invalid or duplicate number {number:03d}')
        pages[number] = path
    missing = numbers - pages.keys()
    if missing:
        raise ValueError('missing previews: ' + ', '.join(f'{number:03d}' for number in sorted(missing)))
    return pages


def embedded(html, name):
    match = re.search(f'<script type="application/json" id="{re.escape(name)}">(.*?)</script>', html, re.S)
    if not match:
        raise ValueError(f'missing {name} in the offline HTML')
    return json.loads(match[1])


def verify_rooms(html, rooms, entrances):
    ids = {entry['id'] for entry in entrances}
    unique_rooms = {room['id'] for room in rooms}
    if len(rooms) != min(8, len(ids)) or len(unique_rooms) != len(rooms) or not unique_rooms <= ids:
        raise ValueError('room gallery must show up to eight distinct enterable buildings')
    designs = embedded(html, 'roomDesignData') if 'id="roomDesignData"' in html else {}
    for room in rooms:
        layout = visit_layout(embedded(html, 'interior-' + room['id']), designs.get(room['id']))
        rings = layout['walkable']
        if (layout['id'] != room['id'] or len(room['at']) != 2
                or not all(map(isfinite, [*room['at'], room['yaw'], room['pitch']]))
                or not Polygon(rings[0], rings[1:]).contains(Point(room['at']))):
            raise ValueError(f"invalid room gallery viewpoint for {room['id']}")


def verify_room_designs(html, designs, entrances):
    if not designs or 'id="roomFittings"' not in html:
        raise ValueError('room designs require the shared renderer')
    ids = {entry['id'] for entry in entrances}
    if not set(designs) <= ids:
        raise ValueError('unknown building in room designs')
    vocabularies = embedded(html, 'roomLabels')
    for key in ids:
        layout = embedded(html, 'interior-' + key)
        if layout['stage'] not in ('furniture', 'finish', 'complete'):
            continue
        design = designs.get(key, {})
        if (len(design.get('items', [])) != len(layout['furniture'])
                or not set(layout['finish']) <= set(design.get('finish', {}))
                or design.get('theme') not in range(4)
                or any(design.get('use') not in vocabularies[lang] for lang in ('en', 'zh-Hans', 'zh-Hant'))):
            raise ValueError(f'incomplete interior design for {key}')
        if design.get('extension'):
            live = visit_layout(layout, design)
            rings = live['walkable']
            floor = Polygon(rings[0], rings[1:])
            goals = [layout['door']['inside'], *layout['goals'], *layout['windowGoals'],
                     *[p['at'] for p in live['stops']]]
            if (not floor.is_valid or not all(floor.covers(Point(p)) for p in goals)
                    or any(floor.distance(Polygon(p['ring'])) < .25
                           for p in design['extension']['furniture'])):
                raise ValueError(f'bad clearance in extended interior {key}')


def verify(path, size, mode):
    html = path.read_text(encoding='utf-8')
    LinkedAssets().feed(html)
    city, meta = (embedded(html, key) for key in ('cityData', 'sceneMeta'))
    editions = embedded(html, 'editions')
    projection = embedded(html, 'projectionData')
    rooms = embedded(html, 'roomGalleryData')
    if 'id="roomDesignData"' in html:
        verify_room_designs(html, embedded(html, 'roomDesignData'), embedded(html, 'interiorIndex'))
    if 'id="roomTourData"' in html:
        tour = embedded(html, 'roomTourData')
        if [r['id'] for r in tour] != [r['id'] for r in rooms]:
            raise ValueError('indoor tour changed the archived buildings')
        verify_rooms(html, tour, embedded(html, 'interiorIndex'))
    landscape = 'id="nature"' in html
    if (city.get('brand') != 'v1beworld' or set(editions) != {'en', 'zh-Hans', 'zh-Hant'}
            or not projection or 'id="languageSelect"' not in html):
        raise ValueError('expected the VibeWorld gallery and its three language editions')
    for key in ('name', 'region', 'scene'):
        value = editions['en'].get(key)
        if not isinstance(value, str) or not value.strip() or HAN.search(value):
            raise ValueError(f'Invalid English gallery field: {key}')
    if meta['size'] != size or landscape != (mode == '景观'):
        raise ValueError(f'expected {size} m in {mode} mode')
    elevation = city['groundElevation']
    base, top, step = (elevation[key] for key in ('base', 'top', 'step'))
    if (not all(map(isfinite, (base, top, step))) or top < base or step <= 0
            or not elevation['source']['name']):
        raise ValueError('expected finite, sourced elevation')
    if landscape:
        native = re.search(r'<script type="text/plain" id="data">\s*const SCENE=', html)
        if not native or rooms:
            raise ValueError('expected the landscape renderer without a room gallery')
        scene, _ = json.JSONDecoder().raw_decode(html, native.end())
        grid = scene['meta']['grid']
        if grid < 2 or len(b64decode(scene['height'], validate=True)) != grid**2 * 2:
            raise ValueError('missing or invalid landscape elevation grid')
    else:
        scene = embedded(html, 'sceneData')
        terrain = scene['terrain']
        grid = terrain['grid']
        if grid < 2 or len(terrain['heights']) != grid**2 or not all(map(isfinite, terrain['heights'])):
            raise ValueError('missing or invalid street elevation grid')
        if 'id="renderStyle"' not in html:
            raise ValueError('missing the street rendering style control')
        verify_rooms(html, rooms, scene.get('indoorEntrances', ()))
    return len(rooms)


def check_webkit(pages, out):
    out.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix='webkit-', dir=out) as temporary:
        work = Path(temporary)
        env = {**os.environ, 'TMPDIR': temporary}
        checker = work / 'check-preview'
        subprocess.run(['xcrun', 'swiftc', '-parse-as-library', '-module-cache-path', work / 'swift-cache',
                        ROOT / 'scripts' / 'check_preview.swift', '-o', checker], check=True, env=env)
        if pages and pages[0].parent == WORLDS:
            pages = [WORLDS.parent / 'index.html', WORLDS / 'index.html', *pages]
        for path in pages:
            print(f'WebKit {path.name}', flush=True)
            with TemporaryDirectory(prefix='scene-', dir=work) as shots:
                subprocess.run([checker, path, shots], check=True, env=env, timeout=360)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--id', type=int, action='append', metavar='NUMBER', help='repeat to check selected pages (default all 100)')
    parser.add_argument('--preview-dir', type=Path, default=WORLDS)
    parser.add_argument('--catalog', type=Path, default=WORLDS / 'catalog-data.js')
    parser.add_argument('--out', type=Path, default=ROOT / 'temp_result' / 'acceptance', help='directory for temporary WebKit output')
    parser.add_argument('--webkit', action='store_true', help='render selected pages in macOS WebKit with HTTP(S) blocked')
    args = parser.parse_args()
    if args.webkit and (sys.platform != 'darwin' or not shutil.which('xcrun')):
        parser.error('--webkit requires the macOS Swift command-line tools')
    try:
        entries = catalog(args.catalog)
        ids = sorted(set(args.id) if args.id else entries)
        if any(number not in entries for number in ids):
            parser.error('--id must match a world in the catalog')
        pages = numbered_pages(args.preview_dir.resolve(), entries.keys())
        counts = Counter()
        for number in ids:
            size, mode = entries[number]
            page = pages[number]
            try:
                rooms = verify(page, size, mode)
            except (OSError, ValueError, KeyError, TypeError) as error:
                raise ValueError(f'{page.name}: {error}') from error
            counts[mode] += 1
            counts['room pages'] += rooms > 0
        print(f'Checked {len(ids)} offline previews: {counts["街区"]} streets, {counts["景观"]} landscapes, '
              f'{counts["room pages"]} with room galleries.', flush=True)
        if args.webkit:
            check_webkit([pages[number] for number in ids], args.out.resolve())
            print(f'Passed offline WebKit checks for {len(ids)} previews.', flush=True)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        parser.exit(1, f'{error}\n')


if __name__ == '__main__':
    main()
