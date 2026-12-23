"""Build a local screening room from checked offline worlds and optional comparison frames.

Every page, still and PNG link is relative to the HTML file. The screening room
uses the exported metadata, so a directory of unrelated scenes works as well.
"""
import argparse
import json
import os
from pathlib import Path
import re
from urllib.parse import quote
from uuid import uuid4
from zipfile import ZIP_DEFLATED, ZipFile

from gallery import ASSETS, write_gallery
from reframe import Blocks


def read_report(folder):
    records = json.loads((folder / 'results.json').read_text(encoding='utf-8'))
    frames = {}
    for frame in records:
        name = frame['shot']
        if frame.get('issues') or frame['network'] or frame.get('outside') or (frame.get('contrast') or 0) <= 1:
            raise ValueError(f'{folder.name} failed the {name} check')
        if name in frames:
            raise ValueError(f'{folder.name} has a duplicate {name} check')
        if frame.get('viewport') and frame.get('pixels'):
            w, h = frame['viewport']
            x, y = frame['pixels']
            if min(w,h,x,y) <= 0 or abs(x*h-y*w) > max(w,h):
                raise ValueError(f'{folder.name} captured the wrong aspect for {name}')
        frames[name] = frame
    if 'opening' not in frames:
        raise ValueError(f'{folder.name} has no opening frame')
    return frames


def state_delta(folder, frames):
    """Compare the same viewpoint without captions or control highlights."""
    opening = frames['opening']
    alternate = frames.get('condition')
    if alternate and opening.get('season') != alternate.get('season') and opening.get('camera') == alternate.get('camera'):
        import numpy as np
        from PIL import Image

        def central_band(name):
            # Sample pixels away from the overlaid title and weather controls.
            with Image.open(folder / (name + '.png')) as image:
                pixels = np.asarray(image)
                height, width = pixels.shape[:2]
                return pixels[round(height*.20):round(height*.63):8,
                              round(width*.06):round(width*.94):8, :3].astype(np.float32)

        a, b = central_band('opening'), central_band('condition')
        if a.shape == b.shape:
            return float(np.abs(a-b).mean())
    return None


def mesh_coverage(html, frames):
    """A diagnostic, never a pass/fail score. Sample projected face centres
    without assuming that all meshes are equally important or unoccluded."""
    if 'nature' not in html.items:
        return {}
    from framing import basis, dot, vector
    import numpy as np
    source = html.source('data')
    start = re.match(r'\s*const SCENE=', source)
    if not start:
        return {}
    scene, _ = json.JSONDecoder().raw_decode(source, start.end())
    faces = (scene.get('life') or {}).get('faces')
    if not faces:
        return {}
    points = np.array([np.mean(poly, axis=0) for _, poly in faces])
    counts = {}
    for key in ('opening', 'second', 'phone', 'phone-second'):
        if key not in frames:
            continue
        cam = frames[key]['camera']
        w,h = frames[key].get('viewport') or ((390,798) if key.startswith('phone') else (1366,844))
        scale = min(w/302,h/202)*1.5**.5*cam['zoom']
        right, up = basis(cam['yaw'], cam['pitch'])
        x = .5+dot(points-vector(cam), right)*scale/w
        y = .5-dot(points-vector(cam), up)*scale/h
        counts[key] = dict(inside=int(((x>=0)&(x<=1)&(y>=0)&(y<=1)).sum()),
                           central=int(((x>=.06)&(x<=.94)&(y>=.2)&(y<=.63)).sum()))
    return counts


def inspect_frames(folder, frames, mesh=None):
    """Surface review candidates without assigning a visual quality score."""
    notes = []
    local = ('opening', 'second', 'phone', 'phone-second', 'small', 'arc')
    moving = [name for name, frame in frames.items() if frame.get('cue') and frame['cue']['kind'] != 'overview']
    if min(frames[name]['fill'] for name in (*local,*moving) if name in frames) < .98:
        notes.append('近景可能露出模型边界')
    if any(frame.get('titleCoverage', 0) > .08 for frame in frames.values()):
        notes.append('片头文字与模型可能重叠')
    if frames['opening']['contrast'] < 15:
        notes.append('开场明暗对比较低')
    change = state_delta(folder, frames)
    if change is not None and change < 3:
        notes.append('两种状态在画面中部差别很小')
    if mesh and mesh['opening']['central'] and mesh.get('second', {}).get('central') == 0:
        notes.append('第二镜中部未见细节网格，检查是否为环境镜头')
    if 'clean' in frames and (folder/'cover.jpg').exists() and frames['clean'].get('viewport'):
        from PIL import Image
        w, h = frames['clean']['viewport']
        with Image.open(folder/'cover.jpg') as cover:
            if abs(cover.height-cover.width*h/w) > 1:
                raise ValueError(f'{folder.name} cover has the wrong aspect')
    return notes


def timeline(folder, frames, portrait=False, require=False):
    """Read cues that were actually shown, including a shortened programme."""
    prefix = 'vertical-' if portrait else ''
    order = {}
    for name, frame in frames.items():
        if name.startswith('vertical-') != portrait:
            continue
        cue = frame.get('cue')
        if not cue or name.endswith(('-in','-out')) or name == 'postcard':
            continue
        order[cue['step']] = (name, cue)
    if require:
        result = folder / (prefix+'sequence.json')
        if not result.is_file() or not order:
            raise ValueError(f'{folder.name} needs --motion --full --flow')
        meta = json.loads(result.read_text(encoding='utf-8'))
        change = meta.get('comparison') or {}
        count = meta['count'] - int(change.get('keep') is False)
        if sorted(order) != list(range(count)) or order[0][1]['kind'] != 'overview':
            raise ValueError(f'{folder.name} is missing a film cue')
        if change.get('reason') in ('unmatched','empty'):
            raise ValueError(f'{folder.name} could not match a condition to its subject')
        for i, (_,cue) in order.items():
            if not i:
                continue
            for suffix, at in [('in',0.), ('out',.97)]:
                if suffix == 'in' and cue['kind'] == 'reprise':
                    continue
                info = frames.get(f'{prefix}sample-{i}-{suffix}',{}).get('cue') or {}
                if (info.get('step') != i or info.get('shot') != cue['shot'] or
                        abs(info['position']-cue['seconds']*at) > .01):
                    raise ValueError(f'{folder.name} has an incomplete motion sample')
    return [order[i] for i in sorted(order)]


def screening_room(config):
    page = (ASSETS / 'screening.html').read_text(encoding='utf-8')
    payload = json.dumps(config, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    return page.replace('<!--SCENES-->', payload)


def pack_worlds(output, entries, selected, sources):
    """Keep independent pages and one cover each. Leave comparison material local."""
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = output.with_name(f'.{output.name}.{uuid4().hex}.tmp')
    compact = []
    try:
        with ZipFile(temporary, 'x', compression=ZIP_DEFLATED) as pack:
            pack.write(ASSETS.parents[1]/'LICENSE', 'LICENSE')
            for entry in entries:
                world, cover = sources[entry['id'].casefold()]
                page = f'worlds/{world.name}'
                image = f'covers/{world.stem}{cover.suffix}'
                pack.write(world, page)
                pack.write(cover, image)
                still = dict(id='', key='opening', src=quote(image))
                compact.append(dict(entry, src=quote(page), thumb=quote(image), states=[still],
                                    history=[], stages=[], notes=[], before=[], mesh={}, cards=[]))
            config = dict(entries=compact, selected=selected, stages=[], inspection=False, baseline=False)
            pack.writestr('index.html', screening_room(config))
        temporary.replace(output)
    finally:
        temporary.unlink(missing_ok=True)


def build(pages, checks, comparisons, output, cover=None, require_full=False, inspect=False,
          baseline=None, require_motion=False, bundle=None):
    def link(path):
        if not path.is_file():
            raise ValueError(f'Missing {path}')
        return quote(os.path.relpath(path.resolve(), output.parent.resolve()).replace(os.sep, '/'), safe='/.-_')

    entries = []
    sources = {}
    total = 0
    for path in pages:
        html = Blocks(path.read_text(encoding='utf-8'))
        if 'directorData' not in html.items:
            raise ValueError(f'{path.name} has no cinema')
        editions = html.data('editions')
        labels = editions['zh-Hans']
        plan = html.data('directorData')
        folder = checks / path.stem
        frames = read_report(folder)
        if require_full or require_motion:
            expected = {'opening', 'condition', 'second', 'model', 'phone', 'small',
                        'clean', 'atlas', 'establish', 'arc', 'postcard', 'mobile-card'}
            if expected - frames.keys():
                raise ValueError(f'{path.name} needs --full --flow')
        total += len(frames)
        cover_image = next((folder / name for name in ('cover.jpg', 'clean.png', 'opening.png')
                            if (folder / name).is_file()), folder / 'opening.png')
        if path.stem.casefold() in sources:
            raise ValueError(f'Duplicate scene name {path.stem}')
        sources[path.stem.casefold()] = path, cover_image
        versions, history = [], []
        for _, directory in comparisons:
            root = directory / path.stem
            versions.append(link(root / ('opening.png' if (root / 'opening.png').exists() else 'atlas.png')))
            history.append({key: link(root / f'{key}.png')
                            for key in ('opening','condition','second','phone','phone-second',
                                        'establish','arc','cutaway','reprise')
                            if (root / f'{key}.png').is_file()})
        states = []
        for key in ('opening', 'condition'):
            if key not in frames:
                continue
            season = frames[key].get('season', '')
            if states and season == states[0]['id']:
                continue
            name = labels.get('conditions', {}).get(season, {}).get('label') or season
            states.append(dict(id=season, label=name, key=key, src=link(folder / f'{key}.png')))
        for key, name in [('second','第二镜'),('phone','竖屏'),('phone-second','竖屏第二镜')]:
            if key in frames:
                states.append(dict(id=frames[key].get('season', ''), label=name, key=key,
                                   src=link(folder / f'{key}.png')))
        takes = timeline(folder, frames, require=require_motion)
        if require_motion:
            timeline(folder, frames, portrait=True, require=True)
        for key, cue in takes:
            states.append(dict(id=frames[key].get('season',''), key=key, cue=cue,
                               src=link(folder / f'{key}.png')))
        cards = []
        for key in ('postcard', 'mobile-card'):
            image = folder / f'{key}-export.png'
            if image.is_file() or require_full or require_motion:
                cards.append(link(image))
        number = re.search(r'_(\d+)$', path.stem)
        shots = plan['shots']
        mesh = mesh_coverage(html, frames) if inspect else {}
        before = []
        if baseline:
            old = baseline / path.stem
            before = inspect_frames(old, read_report(old))
        entry = dict(id=path.stem, number=number[1] if number else '', title=labels['name'],
                     region=labels.get('region', ''), description=labels.get('description', ''),
                     names=[item['name'] for item in editions.values()], nature='nature' in html.items,
                     rooms=len(html.data('interiorIndex')) if 'interiorIndex' in html.items else 0,
                     count=len(shots)+1, automatic=not any(shot.get('view') for shot in shots),
                     program=plan.get('version',1)>=3,
                     size=html.data('sceneMeta')['size'], src=link(path), thumb=link(cover_image),
                     stages=versions, history=history, states=states, cards=cards,
                     mesh=mesh, before=before,
                     notes=inspect_frames(folder, frames, mesh) if inspect else [])
        entries.append(entry)

    if not entries:
        raise ValueError('No offline scenes were supplied')
    entries.sort(key=lambda row: (int(row['number'] or 0), row['id']))
    selected = next((i for i, e in enumerate(entries) if cover in (e['number'], e['id'])), None)
    if cover and selected is None:
        raise ValueError(f'Unknown cover {cover}')
    config = {'stages': [name for name, _ in comparisons], 'selected': selected or 0,
              'entries': entries, 'inspection': inspect, 'baseline': bool(baseline)}
    if bundle:
        if bundle.suffix.lower() != '.zip' or bundle.resolve() == output.resolve():
            raise ValueError('Choose a separate .zip path for the bundle')
        pack_worlds(bundle, entries, config['selected'], sources)
    write_gallery(output, screening_room(config))
    print(f'{len(entries)} checked scenes and {total} rendered states in {output}')
    if inspect:
        for entry in entries:
            if entry['notes']:
                print(entry['id'], ' / '.join(entry['notes']))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('files', nargs='+', type=Path, help='one or more cinema HTML files')
    parser.add_argument('--checks', type=Path, required=True, help='output of check-cinema')
    parser.add_argument('--compare', action='append', default=[], metavar='LABEL=DIR',
                        help='earlier opening.png or atlas.png captures by filename')
    parser.add_argument('--cover', help='initial filename stem or number')
    parser.add_argument('--require-full', action='store_true', help='require --full --flow and both PNG exports')
    parser.add_argument('--require-motion', action='store_true', help='also verify completed desktop and portrait cues')
    parser.add_argument('--inspect', action='store_true', help='flag possible framing and condition issues in the index')
    parser.add_argument('--baseline', type=Path, help='keep the original inspection group available for comparison')
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--bundle', type=Path, help='optional portable .zip with live scenes and a compact index')
    args = parser.parse_args()
    if args.out.resolve() in {path.resolve() for path in args.files}:
        parser.error('Keep the screening room separate from its input pages')
    try:
        pairs = [item.split('=', 1) for item in args.compare]
        build(args.files, args.checks, [(name, Path(directory)) for name, directory in pairs],
              args.out, args.cover, args.require_full, args.inspect, args.baseline, args.require_motion, args.bundle)
    except (ValueError, KeyError, OSError) as error:
        parser.exit(1, f'{error}\n')


if __name__ == '__main__':
    main()
