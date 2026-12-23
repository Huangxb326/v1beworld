"""Publish an offline, searchable shelf of first-person captures with live room links.

The archive is optional. Only local scenes, verified captures and the selected
review files belong in it. No maps, models, or network services are required.
"""
import argparse
import base64
import json
import math
import os
from pathlib import Path
from urllib.parse import quote
from uuid import uuid4
from zipfile import ZipFile, ZIP_DEFLATED

from gallery import ASSETS, write_gallery
from reframe import Blocks
from room_space import visit_layout


def checked_visits(directory, cards):
    report = json.loads((directory / 'rooms.json').read_text(encoding='utf-8'))
    summary = report['summary']
    visits = report['visits']
    if summary['errors'] or summary['cards'] != len(cards) or len(cards) != len(visits):
        raise ValueError(f'{directory.name} needs a clean --rooms --every capture')
    for i, (card, visit) in enumerate(zip(cards, visits)):
        if any(visit['room'][k] != card[k] for k in ('id', 'at', 'yaw', 'pitch')):
            raise ValueError(f'Outdated capture for {directory.name}, card {i+1}')
        if visit['walked'] != 0 or not visit['style']:
            raise ValueError(f'Expected a stationary realistic view in {directory.name}')
    return visits


def capture_path(directory, index):
    # Compact QA copies are optional. The lossless originals work too.
    jpg = directory / f'arrival-{index}.jpg'
    png = jpg.with_suffix('.png')
    return jpg if jpg.is_file() and (not png.exists() or jpg.stat().st_mtime >= png.stat().st_mtime) else png


def check_aspect(path, viewport):
    from PIL import Image
    with Image.open(path) as img:
        w, h = img.size
    width, height = viewport
    if min(w, h, width, height) <= 0 or abs(h - w * height / width) > 1:
        raise ValueError(f'Capture and viewport do not match for {path}')


def visual_signal(path):
    """Break ties between similar subjects, favouring visible mid-frame detail."""
    import numpy as np
    from PIL import Image

    with Image.open(path) as img:
        pixels = np.asarray(img, dtype=np.float32)[::3, ::3, :3]
    height, width = pixels.shape[:2]
    crop = pixels[height//8:-height//8, width//6:-width//6]
    grey = crop @ np.array([.21, .72, .07], dtype=np.float32)
    if not np.isfinite(grey).all() or grey.std() < 2.0:
        raise ValueError(f'{path} has a blank or invalid frame')
    detail = (np.abs(np.diff(grey, axis=0)).mean() + np.abs(np.diff(grey, axis=1)).mean())
    return round(float(min(58, grey.std()) + min(24, detail) + np.ptp(crop, axis=2).mean() * .6), 2)


def composition(layout, plan, card):
    """Prefer several activities at different depths over a tight shot of a single piece."""
    from shapely.geometry import LineString, Polygon
    x, y = card['at']
    theta = math.radians(card['yaw'])
    forward = (-math.cos(theta), -math.sin(theta))
    kinds, planes = set(), set()
    boundary = Polygon(layout['outline'][0], layout['outline'][1:])
    walls = [Polygon(ring) for ring in layout.get('partitions', [])]

    def visible(u, v):
        depth = (u-x)*forward[0] + (v-y)*forward[1]
        if depth < .9 or depth > 8 or abs((v-y)*forward[0] - (u-x)*forward[1]) > .71*depth:
            return False
        ray = LineString([(x, y), (u, v)])
        return boundary.covers(ray) and not any(wall.intersects(ray) for wall in walls)

    for prop, tag in zip(layout['furniture'], plan.get('items', [])):
        face = Polygon(prop['ring']).centroid
        if tag in ('clear', 'plant', 'bench') or not visible(face.x, face.y):
            continue
        kinds.add(tag)
        planes.add(int(math.hypot(face.x-x, face.y-y)/2))
    daylight = any(visible(*p) for p in layout.get('windowGoals', []))
    return 4 * min(3, len(kinds)) + 3 * min(3, len(planes)) + 4 * daylight


def sample_walk(folder, cards, page, designs, link):
    """Check the captured walk against the same floor and start that the link will use."""
    from shapely.geometry import LineString, Point, Polygon
    record = json.loads((folder / 'rooms.json').read_text(encoding='utf-8'))
    if not record.get('visits'):
        raise ValueError(f'Missing walk in {folder.name}')
    visit = record['visits'][0]
    trace, card = visit.get('trace') or [], visit['room']
    if record['summary']['errors'] or card not in cards or visit['style'] or len(trace) < 2:
        raise ValueError(f'{folder.name} needs a fresh --rooms --walk --weather visit')
    number = cards.index(card)
    design = designs.get(card['id'], {})
    layout = visit_layout(page.data('interior-' + card['id']), design)
    design = layout.get('design', design)
    floor = Polygon(layout['walkable'][0], layout['walkable'][1:])
    if not all(floor.covers(Point(p[1:3])) for p in trace):
        raise ValueError(f'Trace leaves the buffered floor in {folder.name}')
    steps = visit.get('steps')
    if steps:
        path = LineString(steps)
        if (steps[0] != card['at'] or not floor.covers(path)
                or abs(path.length - visit['walked']) > .001):
            raise ValueError(f'Inconsistent walk or collision in {folder.name}')
    labels = page.data('editions')['zh-Hans'].get('conditions', {})
    state = labels.get(visit['season'], {}).get('label', visit['season'])
    paths = [folder / (name + '.png') for name in (f'arrival-{number}', 'turn', 'weather', 'illustration')]
    for path in paths:
        check_aspect(path, visit['dimensions'])
    end = dict(at=steps[-1] if steps else trace[-1][1:3], yaw=trace[-1][3])
    detail = min(visual_signal(paths[0]), visual_signal(paths[1])) + composition(layout, design, end)
    return dict(images=[link(path) for path in paths], season=state, detail=detail,
                room=card['id'], start=card['at'], yaw=card['yaw'],
                distance=round(visit['walked'], 2), turn=round((trace[-1][3]-card['yaw']+180) % 360-180),
                trace=[row[1:4] for row in trace], steps=steps,
                outline=layout['outline'], partitions=layout.get('partitions', []),
                furniture=[p['ring'] for p in layout['furniture']], door=layout['door']['at'],
                windows=[[w['fromPoint'], w['toPoint']] for w in layout['windows']])


def publish(files, captures, output, prior=None, comparisons=None, bundle=None, notes=None, walks=None,
            prior_worlds=None):
    if prior_worlds and not prior:
        raise ValueError('Supply --before captures with --prior-worlds')
    base = output.parent.resolve()
    if any(path.resolve() == output.resolve() for path in files):
        raise ValueError('Write the shelf separately from its scenes')
    materials = {}

    def link(path):
        path = path.resolve()
        if not path.is_file() or path.stat().st_size == 0:
            raise ValueError(f'Missing file {path}')
        name = Path(os.path.relpath(path, base)).as_posix()
        if bundle and not path.is_relative_to(base):
            raise ValueError(f'Keep bundled files beside or below {base}')
        materials[name] = path
        return quote(name)

    entries = []
    featured = []
    islands = set()
    trails = []
    for scene in sorted(files):
        page = Blocks(scene.read_text(encoding='utf-8'))
        locale = page.data('editions')
        copy = locale['zh-Hans']
        original = page.data('roomGalleryData')
        cards = page.data('roomTourData') if 'roomTourData' in page.items else original
        if [c['id'] for c in original] != [c['id'] for c in cards]:
            raise ValueError(f'{scene.name} no longer uses the archived room order')
        index = page.data('interiorIndex') if 'interiorIndex' in page.items else []
        design = page.data('roomDesignData') if 'roomDesignData' in page.items else {}
        words = page.data('roomLabels')['zh-Hans'] if 'roomLabels' in page.items else {}
        world = dict(name=copy['name'], location=copy.get('region', ''), english=locale['en']['name'],
                     file=link(scene), rooms=[], count=len(cards), landscape='nature' in page.items)
        by_id = {}
        for entry in index:
            key = entry['id']
            plan = design.get(key, {})
            room = page.data('interior-' + key)
            usage = (copy['roomTypes'].get(room['use']) or words.get(plan.get('use'))
                     or copy['roomTypes'].get(room['purpose']) or copy['roomTypes']['generic'])
            by_id[key] = dict(id=key, name=copy.get('galleryNames', {}).get(key) or usage,
                              category=words.get(plan.get('use'), usage))
            world['rooms'].append(by_id[key])
        entries.append(world)
        if not cards:
            continue
        folder = captures / scene.stem
        current = checked_visits(folder, cards)
        if walks and (walks / scene.stem / 'rooms.json').is_file():
            tour = sample_walk(walks / scene.stem, cards, page, design, link)
            tour.update(world=len(entries)-1, use=by_id[tour['room']]['name'])
            trails.append(tour)
        if prior:
            if prior_worlds:
                previous = Blocks((prior_worlds / scene.name).read_text(encoding='utf-8'))
                original = previous.data('roomTourData' if 'roomTourData' in previous.items else 'roomGalleryData')
                if [c['id'] for c in original] != [c['id'] for c in cards]:
                    raise ValueError(f'Mismatched previous building list for {scene.name}')
            old = checked_visits(prior / scene.stem, original)
            if any((a['season'], a['dimensions']) != (b['season'], b['dimensions'])
                   for a, b in zip(current, old)):
                raise ValueError(f'Compare arrivals at the same weather and viewport for {scene.name}')
        for number, card in enumerate(cards):
            key = card['id']
            layout = page.data('interior-' + key)
            plan = design.get(key, {})
            layout = visit_layout(layout, plan)
            plan = layout.get('design', plan)
            skin = plan.get('finish', layout['finish'])
            arrival = capture_path(folder, number)
            check_aspect(arrival, current[number]['dimensions'])
            record = dict(world=len(entries)-1, **by_id[key], image=link(arrival),
                          thumb=link(folder / f'card-{number}.jpg'), subject=card.get('subject'),
                          area=layout['openArea'], windows=len(layout['windows']), swatch=plan.get('swatch'),
                          stops=len(layout.get('stops', [])),
                          colours=[skin[k] for k in ('wall', 'floor', 'furniture', 'accent')],
                          detail=visual_signal(arrival) + composition(layout, plan, card), number=number)
            if any(p.get('tag') == card.get('subject') and p['kind'] == 'island'
                   for p in layout['furniture']):
                islands.add((record['world'], key))
            if prior:
                comparison = capture_path(prior / scene.stem, number)
                check_aspect(comparison, old[number]['dimensions'])
                record['prior'] = link(comparison)
            featured.append(record)
    if not featured:
        raise ValueError('At least one scene with an indoor photograph is required')
    # Front-load different kinds of use, building and still life. Do not single
    # out any city or key. Secondary passes revisit the same street naturally.
    featured.sort(key=lambda row: -row['detail'])
    aligned_views = json.loads(comparisons.read_text(encoding='utf-8')) if comparisons else []
    aligned = {(f['scene'], f['id']) for f in aligned_views}
    # Lead the comparison with an actual new piece when it also has a
    # recorded route. Looking at a random corner can hide a large change.
    def tour_priority(item):
        world, key = item['world'], item['room']
        return ((entries[world]['name'], key) not in aligned,
                (world, key) not in islands, -item['detail'])
    trails.sort(key=tour_priority)
    # Where possible, let the visitor go from a matched photograph to a
    # recorded walk to the live room without changing buildings.
    for tour in trails:
        key = tour['room']
        if (entries[tour['world']]['name'], key) in aligned:
            first = next(i for i, row in enumerate(featured)
                         if row['world'] == tour['world'] and row['id'] == key)
            featured.insert(0, featured.pop(first))
            break
    ordered = []
    while featured:
        batch = []
        for row in featured:
            if any(row['world'] == prev['world'] or row['subject'] == prev['subject']
                   or row['category'] == prev['category'] for prev in batch):
                continue
            batch.append(row)
            if len(batch) == 8:
                break
        ordered.extend(batch)
        for row in batch:
            featured.remove(row)

    frames = []
    if aligned_views:
        for record in aligned_views:
            matches = [i for i, r in enumerate(ordered) if r['id'] == record['id']
                       and entries[r['world']]['name'] == record['scene']]
            if len(matches) != 1 or len(record['images']) != 4:
                raise ValueError(f"Expected one matching room and four frames for {record['scene']}")
            frames.append(dict(item=matches[0], style=record['realisticStyle'], yaw=record['yaw'],
                               key=record['key'], images=[link(comparisons.parent / f) for f in record['images']]))
        frames.sort(key=lambda f: f['item'])
        for item in {f['item'] for f in frames}:
            angles = [[f['yaw'] for f in frames if f['item'] == item and f['style'] == style]
                      for style in (True, False)]
            if (len(angles[0]) != 2 or angles[0] != angles[1]
                    or abs((angles[0][1] - angles[0][0]) % 360 - 32) > .01):
                raise ValueError('Each comparison needs both styles at matching angles, 32 degrees apart')
    if walks and not trails:
        raise ValueError('The selected walk folder contains no matching visits')
    data = dict(places=entries, cards=ordered, fixed=frames, trails=trails, notes=link(notes) if notes else '')
    serialized = json.dumps(data, ensure_ascii=False, separators=(',', ':'), allow_nan=False).replace('<', r'\u003c')
    mark = base64.b64encode((ASSETS / 'vibeworld-mark.png').read_bytes()).decode('ascii')
    source = (ASSETS / 'roomReview.html').read_text(encoding='utf-8')
    write_gallery(output, source.replace('@@MARK@@', mark).replace('@@INDOORS@@', serialized))
    if bundle:
        link(output)
        if bundle.resolve() in materials.values():
            raise ValueError('Choose a separate bundle name')
        bundle.parent.mkdir(exist_ok=True, parents=True)
        tmp = bundle.with_name('.' + uuid4().hex + '.zip')
        materials.setdefault('LICENSE', ASSETS.parents[1] / 'LICENSE')
        try:
            with ZipFile(tmp, 'w', compression=ZIP_DEFLATED, compresslevel=6) as archive:
                for name, path in sorted(materials.items()):
                    archive.write(path, name)
            with ZipFile(tmp) as archive:
                if archive.testzip() or len(materials) != len(archive.namelist()):
                    raise ValueError('Invalid shelf archive')
            os.replace(tmp, bundle)
        finally:
            tmp.unlink(missing_ok=True)
    print(f'{len(entries)} worlds, {len(ordered)} checked arrivals, {len(frames)} fixed views, {len(trails)} walks in {output}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('files', type=Path, nargs='+')
    parser.add_argument('--captures', type=Path, required=True, help='check-cinema --rooms --every output')
    parser.add_argument('--before', type=Path, help='optional earlier --rooms --every captures')
    parser.add_argument('--prior-worlds', type=Path, help='validate --before against tours from these worlds')
    parser.add_argument('--fixed', type=Path, help='optional same-camera comparison manifest')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--notes', type=Path)
    parser.add_argument('--walks', type=Path, help='optional --rooms --walk --weather captures')
    parser.add_argument('--bundle', type=Path)
    args = parser.parse_args()
    try:
        publish(args.files, args.captures, args.out, args.before, args.fixed, args.bundle, args.notes, args.walks,
                args.prior_worlds)
    except (ValueError, TypeError, KeyError, OSError) as exc:
        parser.exit(1, str(exc)+'\n')


if __name__ == '__main__':
    main()
