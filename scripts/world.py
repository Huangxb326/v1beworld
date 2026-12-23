#!/usr/bin/env python3
"""Prepare and build a v1beworld from one OpenStreetMap plot."""

import argparse
import gzip
import json
import math
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from build import add_city_options, build_city, read_terrain, validate_city_options
from plot_frame import FRAME_KEYS, PlotFrame


SCRIPTS = Path(__file__).resolve().parent


def read_json(path):
    if path.suffix == '.gz':
        with gzip.open(path, 'rt', encoding='utf-8-sig') as stream:
            return json.load(stream)
    return json.loads(path.read_text(encoding='utf-8-sig'))


def run(script, *args):
    subprocess.run([sys.executable, '-B', str(SCRIPTS / script), *map(str, args)], check=True)


def expand_snapshot_geometry(data):
    """Accept map JSON with referenced nodes as well as Overpass 'out geom' extracts."""
    elements = data['elements']
    node_ways = [e for e in elements if e['type'] == 'way' and not e.get('geometry') and e.get('nodes')]
    if not node_ways:
        return data
    nodes = {e['id']: {'lat': e['lat'], 'lon': e['lon']} for e in elements if e['type'] == 'node' and 'lat' in e}
    for way in node_ways:
        if all(node in nodes for node in way['nodes']):
            way['geometry'] = [nodes[node] for node in way['nodes']]
    ways = {e['id']: e['geometry'] for e in elements if e['type'] == 'way' and e.get('geometry')}
    for relation in (e for e in elements if e['type'] == 'relation'):
        for member in relation.get('members', []):
            if member['type'] == 'way' and not member.get('geometry') and member['ref'] in ways:
                member['geometry'] = ways[member['ref']]
    return data


def prepare(args):
    work = args.work
    work.mkdir(parents=True, exist_ok=True)
    if (args.lat is None) != (args.lon is None):
        raise ValueError('provide both --lat and --lon')
    if args.size is not None and (not math.isfinite(args.size) or args.size <= 0):
        raise ValueError('--size must be a finite positive number')
    if not math.isfinite(args.slide) or args.slide < 0:
        raise ValueError('--slide must be finite and nonnegative')
    if args.plot and (args.place or args.lat is not None or args.size is not None):
        raise ValueError('--plot supplies the centre and size')
    plot = read_json(args.plot) if args.plot else None
    if plot:
        PlotFrame(plot)
    with TemporaryDirectory(prefix='prepare-', dir=work) as temporary:
        staging = Path(temporary)
        osm_path, plot_path, scene_path = (staging / name for name in ('osm.json', 'plot.json', 'scene.json'))
        if not args.osm:
            if plot:
                centre = ['--lat', plot['lat'], '--lon', plot['lon']]
            elif args.lat is not None:
                centre = ['--lat', args.lat, '--lon', args.lon]
            elif args.place:
                centre = ['--place', args.place]
            else:
                raise ValueError('provide --place, --lat/--lon, --plot or --osm')
            run('fetch_osm.py', *centre, '--size', plot['size'] if plot else args.size or 200, '--out', osm_path)
        data = expand_snapshot_geometry(read_json(args.osm or osm_path))
        osm_path.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        if plot:
            shutil.copyfile(args.plot, plot_path)
        else:
            meta = read_json(osm_path).get('pocket_city', {})
            if args.lat is None and not {'lat', 'lon'} <= meta.keys():
                raise ValueError('this OpenStreetMap extract needs --lat and --lon (or --plot)')
            centre = ['--lat', args.lat, '--lon', args.lon] if args.lat is not None else []
            size = ['--size', args.size] if args.size is not None else []
            run('plot.py', '--osm', osm_path, '--out', plot_path, *centre, *size,
                '--rotate', args.rotate, '--slide', args.slide, '--keep', args.keep)
        run('prep.py', '--osm', osm_path, '--plot', plot_path, '--out', scene_path, '--drive', args.drive,
            '--green-open', args.green_open, '--bank-trees', args.bank_trees)
        for file in staging.iterdir():
            file.replace(work / file.name)
        if args.plot:
            print(f'Used the supplied plot {args.plot}')


def build_landscape(args, scene_path, scene, config, native_scene):
    if (args.flat or args.terrain or args.interiors or args.interior_building
            or args.interior_limit is not None or args.interior_report or args.interior_stage != 'complete'
            or args.landmarks or args.overview_only or args.style or args.grade_roads is not None
            or args.grade_footways is not None or args.grade_stairs is not None):
        raise ValueError('landscape focus uses the landscape renderer; city-only options require --focus street')
    if not native_scene:
        output = args.work / 'landscape.json'
        plot_path = args.work / 'plot.json'
        if not plot_path.is_file() or not (args.work / 'osm.json').is_file():
            raise ValueError('landscape generation needs the plot.json and osm.json from prepare')
        plot = read_json(plot_path)
        if any(plot[key] != scene['meta'][key] for key in FRAME_KEYS):
            raise ValueError('the scene and prepared plot describe different areas')
        options = []
        for flag, value in (('--grid', args.grid), ('--smooth', args.smooth), ('--geotiff', args.geotiff),
                            ('--dem-source', args.source), ('--source-url', args.source_url), ('--shape', args.shape)):
            if value is not None:
                options.extend([flag, value])
        if args.cached_only:
            options.append('--cached-only')
        run('nature/terrain.py', '--plot', plot_path, '--osm', args.work / 'osm.json', '--out', output, *options)
        scene_path = output
    elif any(value is not None for value in (args.geotiff, args.shape, args.grid, args.smooth, args.source, args.source_url)):
        raise ValueError('elevation and shaping options need a prepared plot; this landscape scene already contains its terrain')
    run('nature/build.py', '--scene', scene_path, '--city', config, '--out', args.out)


def build(args):
    config = args.config or args.work / 'city.json'
    scene_path = args.scene or args.work / 'scene.json'
    scene, city = read_json(scene_path), read_json(config)
    native_scene = isinstance(scene.get('height'), str) and 'grid' in scene.get('meta', {})
    landscape = args.focus == 'landscape' or (args.focus == 'auto' and (native_scene or 'styles' not in city))
    if landscape:
        if getattr(args, 'interior_edits', None):
            raise ValueError('--interior-edits requires a street build')
        return build_landscape(args, scene_path, scene, config, native_scene)
    if native_scene or 'buildings' not in scene:
        raise ValueError('street focus needs the street scene from prepare')
    if args.flat and (args.require_terrain or args.shape or args.geotiff or args.terrain
                      or args.grade_roads or args.grade_footways or args.grade_stairs):
        raise ValueError('--flat cannot be combined with requested terrain, elevation data or shaping')
    if args.terrain and (args.geotiff or args.smooth is not None or args.grid is not None):
        raise ValueError('--terrain supplies the sampled grid; remove the elevation sampling options')

    # Older prepared maps kept the initial pick only in plot.json. Reuse
    # it for this exact frame, never for a different --scene.
    if not args.scene and 'subject' not in scene['meta'] and (args.work / 'plot.json').is_file():
        plot = read_json(args.work / 'plot.json')
        if all(scene['meta'].get(k) == plot.get(k) for k in FRAME_KEYS):
            point = PlotFrame(plot).subject
            if point is not None:
                scene['meta']['subject'] = point
    city['brand'] = 'v1beworld'
    terrain = None
    if not args.flat:
        from city_terrain import sample_terrain
        if args.terrain:
            terrain = read_terrain(args.terrain, scene['meta'])
        else:
            grid, smooth = args.grid if args.grid is not None else 81, args.smooth if args.smooth is not None else .65
            if not 2 <= grid <= 260 or not math.isfinite(smooth) or smooth < 0:
                raise ValueError('grid must be 2–260 and smoothing must be finite and nonnegative')
            try:
                terrain = sample_terrain(scene['meta'], args.work / 'tiles', grid, smooth, args.geotiff,
                                         args.source, args.source_url, args.cached_only)
            except (OSError, RuntimeError, ValueError) as error:
                if args.require_terrain or args.geotiff or args.shape:
                    raise ValueError(f'elevation unavailable for this plot: {error}') from error
                print(f'note: elevation unavailable; building a flat preview ({error})', file=sys.stderr)
                city['terrainUnavailable'] = True
    osm = args.work / 'osm.json'
    if args.shape and not osm.is_file():
        raise ValueError('--shape needs the osm.json extract from prepare')
    if (args.grade_roads or args.grade_footways or args.grade_stairs) and (not terrain or not osm.is_file()):
        raise ValueError('grading needs elevation and the osm.json extract from prepare')
    if osm.is_file():
        from world_landscape import add_landscape
        map_data = expand_snapshot_geometry(read_json(osm))
        terrain = add_landscape(scene, terrain, map_data, args.shape)
        has_relief = terrain and max(terrain['heights']) > .05
        if terrain and (args.grade_roads is True or (args.grade_roads is None and has_relief)):
            from city_terrain import grade_roads
            terrain, count = grade_roads(scene, terrain, map_data)
            print(f'Road grading: {count} mapped road ways')
            if count:
                city.setdefault('notes', []).append({
                    'title': 'Road grades',
                    'text': 'Street profiles follow the sampled terrain along mapped centre lines. The shallow cross '
                            'slopes and transitions to the adjacent terrain are reconstructed. Bridge decks retain '
                            'their separate profiles.',
                    'links': [{'label': 'OpenStreetMap', 'url': 'https://www.openstreetmap.org/'}],
                })
        if terrain and (args.grade_stairs is True or (args.grade_stairs is None and has_relief)):
            from city_stairs import grade_stairs
            terrain, flights = grade_stairs(scene, terrain, map_data)
            if flights:
                scene['stairFlights'] = flights
                print(f'Stair grading: {len(flights)} mapped flights, {sum(len(f["points"])-1 for f in flights)} risers')
                city.setdefault('notes', []).append({
                    'title': 'Street stairs',
                    'text': 'Mapped steps use sampled landing elevations. The risers, landings and ground transitions are '
                            'reconstructed. Flights whose map and elevation data do not support a plausible profile follow the ground.',
                    'links': [{'label': 'OpenStreetMap', 'url': 'https://www.openstreetmap.org/'}],
                })
        if terrain and (args.grade_footways is True or (args.grade_footways is None and has_relief)):
            from city_terrain import grade_footways
            previous_base = terrain['baseElevation']
            terrain, count = grade_footways(scene, terrain, map_data)
            height_shift = previous_base - terrain['baseElevation']
            if height_shift:
                for flight in scene.get('stairFlights', []):
                    flight['points'] = [[x, y, round(z + height_shift, 3)] for x, y, z in flight['points']]
            print(f'Footway grading: {count} mapped paths')
            if count:
                city.setdefault('notes', []).append({
                    'title': 'Footway grades',
                    'text': 'Hillside footways follow the mapped alignment. Path grades and the ground transitions '
                            'beside them are reconstructed from the elevation grid.',
                    'links': [{'label': 'OpenStreetMap', 'url': 'https://www.openstreetmap.org/'}],
                })
    if terrain:
        city['groundElevation'] = {
            'source': terrain['source'], 'base': terrain['baseElevation'],
            'top': round(terrain['baseElevation'] + max(terrain['heights']), 2),
            'step': round(terrain['frame']['size'] / (terrain['grid'] - 1), 2),
        }
    if 'landscapeFeatures' in scene:
        city['landscapeFeatures'] = scene['landscapeFeatures']
        city['landscapeAdded'] = scene.get('landscapeAdded', [])
    args.style = args.style or 'realistic'
    build_city(args, scene, city, terrain)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    prep = commands.add_parser('prepare', help='fetch or reuse a map extract and choose the final plot')
    prep.add_argument('--work', type=Path, default=Path('work'))
    prep.add_argument('--osm', type=Path, help='use a local OpenStreetMap JSON extract')
    prep.add_argument('--plot', type=Path, help='reuse the exact centre, rotation and size from a plot.json')
    prep.add_argument('--place')
    prep.add_argument('--lat', type=float)
    prep.add_argument('--lon', type=float)
    prep.add_argument('--size', type=float)
    prep.add_argument('--rotate', default='auto')
    prep.add_argument('--slide', default=.4, type=float)
    prep.add_argument('--keep', default='')
    prep.add_argument('--drive', choices=('left', 'right'), default='right')
    prep.add_argument('--green-open', default=0, type=float)
    prep.add_argument('--bank-trees', default=0, type=float)
    package = commands.add_parser('build', help='generate a single offline v1beworld HTML file')
    package.add_argument('--work', type=Path, default=Path('work'))
    package.add_argument('--scene', type=Path, help='reuse an existing prepared scene instead of work/scene.json')
    package.add_argument('--config', '--city', type=Path, help='scene configuration (default: work/city.json)')
    package.add_argument('--out', type=Path, default=Path('v1beworld.html'))
    package.add_argument('--focus', choices=('auto', 'street', 'landscape'), default='auto')
    package.add_argument('--grid', type=int, help='height samples across the plot')
    package.add_argument('--smooth', type=float, help='elevation smoothing in grid samples')
    package.add_argument('--source', help='dataset name for a local GeoTIFF')
    package.add_argument('--source-url', help='dataset attribution URL')
    package.add_argument('--shape', type=Path, help='source-based water or terrain adjustments')
    package.add_argument('--grade-roads', action=argparse.BooleanOptionalAction,
                         help='fit road cross slopes (default on for prepared street maps with relief)')
    package.add_argument('--grade-footways', action=argparse.BooleanOptionalAction,
                         help='fit mapped hillside footways (default on for prepared street maps with relief)')
    package.add_argument('--grade-stairs', action=argparse.BooleanOptionalAction,
                         help='fit mapped outdoor steps (default on for prepared street maps with relief)')
    package.add_argument('--require-terrain', action='store_true', help='fail if the default elevation cannot be fetched')
    package.add_argument('--cached-only', action='store_true', help='use only locally cached elevation tiles')
    elevation = package.add_mutually_exclusive_group()
    elevation.add_argument('--flat', action='store_true', help='build an explicitly flat street scene')
    elevation.add_argument('--terrain', type=Path, help='reuse a city_terrain.py grid for this exact plot')
    elevation.add_argument('--geotiff', type=Path, help='use a local north-up WGS84 elevation GeoTIFF')
    add_city_options(package)
    package.set_defaults(style=None)
    args = parser.parse_args()
    try:
        if args.command == 'prepare':
            prepare(args)
        else:
            validate_city_options(args, package)
            build(args)
    except subprocess.CalledProcessError as error:
        parser.exit(error.returncode, f'v1beworld could not finish {args.command}.\n')
    except (OSError, ValueError, KeyError) as error:
        parser.error(str(error))


if __name__ == '__main__':
    main()
