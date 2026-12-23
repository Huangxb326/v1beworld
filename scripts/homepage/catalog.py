"""Prepare self-contained gallery exports for both direct and homepage visits."""
import argparse
import json
from pathlib import Path
import re
import sys

DOCS = Path(__file__).resolve().parents[2] / 'docs'
OFFLINE = DOCS.parent / 'offline' / 'VibeWorld'
sys.path.insert(0, str(DOCS.parent / 'scripts'))
from reframe import Blocks, check_preserved, upgrade_language
from gallery import HAN, install_viewer

EMBED = "window.parent !== window && params.get('embed') === '1'"
LANGUAGE = "showEdition(Object.hasOwn(editions,params.get('lang'))?params.get('lang'):'en');"
ROOM_LINK = """if (params.has('room')) {
  const entry = entranceById.get(params.get('room'));
  if (entry && canSelectBuilding()) {
    const tile = roomTiles.find(t => t.room.id === entry.id);
    if (tile) openRoomCard(tile.room, entry, tile.button, false);
    else enterBuilding(entry);
  }
}"""
PHOTO_GUARD = f'if (!photographs && !({EMBED})) {{'
HOOK = """<script>
if (EMBED) {
  const preview = document.createElement('script');
  preview.src = '../scene-preview.js?v=' + encodeURIComponent(params.get('v') || '7');
  preview.onerror = () => parent.postMessage({type:'v1beworld-preview-error'}, location.origin === 'null' ? '*' : location.origin);
  document.head.append(preview);
}
</script>""".replace('EMBED', EMBED)


def cinema_bridge(page):
    """Share the export's actual crop interpolation, lighting and lens with the embed.

    Keep the standalone Cinema closed so the gallery still owns walking and rooms.
    """
    if 'id="directorData"' not in page:
        return page
    markers = (
        ('select, leave, sync, frame, painted', 'fitted, lens, select, leave, sync, frame, painted'),
        ('cinema:Boolean(cinema?.active)', 'cinema:Boolean(cinema?.active || (cinema?.preview && !walker))'),
        ('const source=cinema?.present(img,request)||img;',
         'const source=cinema?.preview?.(img,request)||cinema?.present(img,request)||img;'),
    )
    for old, new in markers:
        if page.count(new) == 1:
            continue
        if page.count(old) != 1:
            raise ValueError(f'Unsupported Cinema player at {old!r}')
        page = page.replace(old, new)
    return page


def surface_tracks(page):
    """Paint existing tram lines on any street export with that OSM layer."""
    if 'function paintTramLines(' in page or 'id="sceneData"' not in page:
        return page
    if not re.search(r'"kind"\s*:\s*"tram"', page):
        return page
    layer = Path(__file__).with_name('tram.js').read_text(encoding='utf-8')
    start, line = 'function cityGroundTexture(', 'paintStreetMarkings(g,'
    if page.count(start) != 1 or page.count(line) != 1:
        raise ValueError('Check the street texture layer in the gallery template')
    return page.replace(start, layer + '\n' + start).replace(line, 'paintTramLines(g, SCENE.rails);\n  ' + line)


def embedded(page):
    """Keep direct visits self-contained and honour the home language on older exports."""
    # Older galleries ignore both parameters. Current exports already
    # implement these links and must keep their own initialisation order.
    for initial in ("showEdition('en');", LANGUAGE):
        page = page.replace(initial + "\n\n</script>", LANGUAGE + "\n" + ROOM_LINK + "\n\n</script>")
    page = install_viewer(cinema_bridge(surface_tracks(page)), site=True)
    # The native walk listener runs in capture phase, before the preview.
    # Let its existing lock / room exit handler keep priority in those states.
    escape = 'function escapeWalk(){'
    if escape in page and 'stage.onPreviewEscape' not in page:
        page = page.replace(escape, escape + '\n  if(stage.onPreviewEscape?.())return;')
    # Upgrade pages which already have the guarded v6 entry point.
    page = page.replace("preview.src = '../scene-preview.js?v=6';",
                        "preview.src = '../scene-preview.js?v=' + encodeURIComponent(params.get('v') || '7');")
    if HOOK in page:
        if page.count('scene-preview.js') != 1 or PHOTO_GUARD not in page:
            raise ValueError('Inconsistent embedded preview')
        return page
    guard = 'if (!photographs) {'
    if page.count(guard) + page.count(PHOTO_GUARD) != 1 or page.count('</body>') != 1:
        raise ValueError('Unsupported gallery player. Check the photo renderer and body.')
    page = page.replace(guard, PHOTO_GUARD)
    # Upgrade the original embed entry point if it already existed.
    previous = re.compile(r"<script>\s*if \(window\.parent !== window && (?:new URLSearchParams\(location.search\)|params)"
                          r"\.get\('embed'\) === '1'\) \{[^{}]*scene-preview\.js[^{}]*\}\s*</script>\s*")
    page = previous.sub('', page)
    if 'scene-preview.js' in page:
        raise ValueError('Unknown preview entry point')
    return page.replace('</body>', HOOK + '\n</body>')


def parse_catalog(text):
    """Read the site's data assignment without executing JavaScript."""
    name, _, payload = text.partition('=')
    if name.strip() != 'const CATALOG_WORLDS':
        raise ValueError('Expected the CATALOG_WORLDS assignment')
    # The site allows trailing commas on the last line of each object and array.
    worlds = json.loads(re.sub(r',(?=[ \t]*\n\s*[}\]])', '', payload.strip().removesuffix(';')))
    if not isinstance(worlds, list) or not worlds:
        raise ValueError('Expected a non-empty list of catalog worlds')
    ids = set()
    for world in worlds:
        if not isinstance(world, dict):
            raise ValueError('Expected a catalog world')
        number, filename = world.get('id'), world.get('file')
        if (not isinstance(number, str) or not re.fullmatch(r'[0-9]{3}', number)
                or number in ids or not isinstance(filename, str)
                or not re.fullmatch(r'v1beworld-[^/\\]+_' + number + r'\.html', filename)):
            raise ValueError(f'Invalid or duplicate catalog world: {number!r}, {filename!r}')
        english = world.get('en')
        if not isinstance(english, dict):
            raise ValueError(f'Missing English edition in catalog entry {number}')
        for field in ('name', 'place'):
            value = english.get(field)
            if not isinstance(value, str) or not value.strip() or HAN.search(value):
                raise ValueError(f'Expected an English {field} in catalog entry {number}')
        ids.add(number)
    return worlds


def prepare(directory=DOCS / 'worlds', source=None):
    catalog = directory / 'catalog-data.js'
    text = catalog.read_text(encoding='utf-8')
    worlds = parse_catalog(text)
    changes = {}
    locations = {}
    for world in worlds:
        filename = world['file']
        path = directory / filename
        current = path.read_text(encoding='utf-8')
        page = current if source is None else (source / 'worlds' / filename).read_text(encoding='utf-8')
        # Normalize both sides before the strict scene and translation comparison.
        page = upgrade_language(page, world)
        original = Blocks(page)
        if source:
            # Never overwrite a different map or an edited room with an older export.
            check_preserved(Blocks(upgrade_language(current, world)), original)
            if not original.data('directorData')['shots']:
                raise ValueError(f'Missing director cameras in {filename}')
            if 'interiorIndex' in original.items and original.data('interiorIndex'):
                if 'function createRoomGuide(' not in page or not original.data('roomTourData'):
                    raise ValueError(f'Incomplete room guide in {filename}')
        number = Path(filename).stem.rsplit('_', 1)[-1]
        media = directory.parent / 'media' / 'frames'
        if source:
            for label, asset in [('opening', source / 'media' / 'covers' / f'{number}.jpg'),
                                 ('second', source / 'media' / 'cinema' / number / 'final' / 'second.jpg')]:
                target = media / f'{number}-{label}.jpg'
                content = asset.read_bytes()
                if not target.exists() or content != target.read_bytes():
                    changes[target] = content
        meta = original.data('sceneMeta')
        location = (meta['lon'], meta['lat'], meta['size'])
        locations.setdefault(location, []).append(world)
        coords = json.dumps([meta['lon'], meta['lat']], allow_nan=False)
        item = r'("file"\s*:\s*"' + re.escape(filename) + r'",)(?:\s*"center": \[[^\]]+\],)?(?:\s*"stills": true,)?'
        stills = source or all((media / f'{number}-{k}.jpg').exists() for k in ('opening','second'))
        flags = '\n    "stills": true,' if stills else ''
        text, n = re.subn(item, lambda m: m[1] + '\n    "center": ' + coords + ',' + flags, text)
        if n != 1:
            raise ValueError(f'Expected one catalog entry for {filename}')
        updated = embedded(page)
        if current != updated:
            after = Blocks(updated)
            check_preserved(original, after)
            if Blocks(surface_tracks(page)).items != after.items:
                raise ValueError(f'Preview integration changed embedded resources in {filename}')
            changes[path] = updated.encode('utf-8')
    # Other editions (including standalone tours) own their camera hooks.
    # Match only unambiguous footprints, without inferring places from filenames.
    for path in directory.parent.glob('*/*.html'):
        if path.parent == directory:
            continue
        current = path.read_text(encoding='utf-8')
        if 'id="editions"' not in current or 'id="sceneMeta"' not in current:
            continue
        meta = Blocks(current).data('sceneMeta')
        matches = locations.get((meta['lon'], meta['lat'], meta['size']), [])
        localized = upgrade_language(current, matches[0] if len(matches) == 1 else None)
        updated = install_viewer(localized, site=True) if HOOK in current else localized
        if current != updated:
            if Blocks(localized).items != Blocks(updated).items:
                raise ValueError(f'Viewer changed featured resources in {path.name}')
            changes[path] = updated.encode('utf-8')
    for path, updated in changes.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(updated)
    if text != catalog.read_text(encoding='utf-8'):
        catalog.write_text(text, encoding='utf-8')
    print(f'{len(worlds)} catalog worlds, {len(changes)} files updated.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--from-offline', action='store_true', help='Sync the optimized galleries and their original stills.')
    prepare(source=OFFLINE if parser.parse_args().from_offline else None)
