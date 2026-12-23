"""Exercise the v1beworld CLI without network access."""

import json
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from nature.terrain import merc_px
from plot_frame import FRAME_KEYS, PlotFrame
from city_terrain import TerrainHeight, encode_terrain, grade_roads
from city_stairs import grade_stairs
from reframe import Blocks, reframe, check_preserved


class OfflineWorldBuildTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        inputs = TemporaryDirectory()
        cls.addClassCleanup(inputs.cleanup)
        cls.source = Path(inputs.name)
        cls.meta = {'lat': 0.2, 'lon': 0.2, 'rotation': 0, 'size': 80}
        frame = PlotFrame(cls.meta)
        cls.city = cls.source / 'city.json'
        cls.landscape_city = cls.source / 'landscape-city.json'
        state = {
            'id': 'day', 'label': 'Day',
            'note': {'text': 'Synthetic landscape for the offline regression.',
                     'source': 'Test input', 'url': 'https://www.openstreetmap.org/copyright'},
        }
        land = {'name': 'Test landscape', 'seasons': [state], 'defaultSeason': 'day'}
        cls.landscape_city.write_text(json.dumps(land), encoding='utf-8')
        city = {**land, 'name': 'Test street', 'styles': {'default': {'levels': 2}}}
        cls.city.write_text(json.dumps(city), encoding='utf-8')
        (cls.source / 'gallery.json').write_text(json.dumps({
            'season': 'day', 'locales': {'zh-Hans': {'name': '测试街区'}},
        }), encoding='utf-8')

        def way(number, tags, coordinates):
            return {'type': 'way', 'id': number, 'tags': tags, 'geometry': [
                dict(zip(('lat', 'lon'), frame.to_latlon(x, y))) for x, y in coordinates
            ]}

        (cls.source / 'input-osm.json').write_text(json.dumps({'elements': [
            way(1, {'building': 'house'}, [(-6, -4), (6, -4), (6, 8), (-6, 8), (-6, -4)]),
            way(2, {'highway': 'footway'}, [(-25, -5.1), (25, -5.1)]),
            way(3, {'natural': 'water', 'water': 'pond'}, [(12, 10), (22, 10), (22, 23), (12, 23), (12, 10)]),
            way(4, {'highway': 'footway', 'bridge': 'boardwalk'}, [(8, 14), (26, 14)]),
            way(5, {'highway': 'footway', 'ford': 'stepping_stones'}, [(8, 19), (26, 19)]),
        ]}), encoding='utf-8')
        (cls.source / 'input-plot.json').write_text(json.dumps(cls.meta), encoding='utf-8')
        result = cls.world('prepare', '--osm', cls.source / 'input-osm.json',
                           '--plot', cls.source / 'input-plot.json', '--work', cls.source)
        if result.returncode:
            raise AssertionError(result.stderr or result.stdout)

    def setUp(self):
        work = TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.work = Path(work.name)
        self.output = self.work / 'world.html'

    @staticmethod
    def world(*args):
        command = [sys.executable, '-B', str(ROOT / 'scripts' / 'world.py'), *map(str, args)]
        return subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf-8', errors='replace')

    def build(self, *args, scene=None, config=None):
        return self.world('build', '--scene', scene or self.source / 'scene.json', '--config', config or self.city,
                          '--work', self.work, '--out', self.output, '--cached-only', *args)

    def embedded(self, name):
        html = self.output.read_text(encoding='utf-8')
        match = re.search(r'<script type="application/json" id="' + name + r'">(.*?)</script>', html, re.S)
        self.assertIsNotNone(match, f'page is missing {name}')
        return json.loads(match.group(1))

    def assert_success(self, result):
        self.assertEqual(result.returncode, 0, result.stderr or result.stdout)

    def test_interior_edits_move_one_piece_and_preserve_outputs_on_rejection(self):
        config = self.work / 'furnished-city.json'
        city = json.loads(self.city.read_text(encoding='utf-8'))
        city['interiors'] = {'buildings': {'w1': {
            'zones': ['living', 'dining'],
            'furniture': {'living': {'bench': 2}, 'dining': {'bench': 2}},
        }}}
        config.write_text(json.dumps(city), encoding='utf-8')
        report = self.work / 'interiors.json'
        overlay = self.work / 'interior-edits.json'
        options = ('--interior-building', 'w1', '--interior-report', report)
        self.assert_success(self.build(*options, config=config))
        before = self.embedded('interior-w1')
        source, other = before['furniture'][:2]
        edit = {'building_id': 'w1', 'furniture_id': source['id'],
                'expected_position_m': source['source_position_m'], 'translation_m': [.10, 0]}

        def build_with_edits(*edits):
            overlay.write_text(json.dumps({'version': 1, 'edits': edits}), encoding='utf-8')
            return self.build(*options, '--interior-edits', overlay, config=config)

        self.assert_success(build_with_edits(edit))
        after = self.embedded('interior-w1')
        self.assertEqual(after, json.loads(report.read_text(encoding='utf-8'))['layouts'][0])
        moved = after['furniture'][0]
        self.assertEqual(moved['id'], source['id'])
        self.assertEqual(moved['source_position_m'], source['source_position_m'])
        self.assertAlmostEqual(moved['position_m'][0], source['position_m'][0] + .10)
        self.assertEqual(moved['position_m'][1], source['position_m'][1])
        self.assertNotEqual(moved['access_point_m'], source['access_point_m'])
        for (old_x, old_y), (new_x, new_y) in zip(source['ring'], moved['ring']):
            self.assertAlmostEqual(new_x - old_x, .10, places=3)
            self.assertEqual(new_y, old_y)
        self.assertEqual(after['furniture'][1:], before['furniture'][1:])
        for field in ('partitions', 'windows', 'triangles'):
            self.assertEqual(after[field], before[field])
        self.assertEqual({key: value for key, value in after['door'].items() if key != 'heading'},
                         {key: value for key, value in before['door'].items() if key != 'heading'})
        self.assertNotEqual(after['walkable'], before['walkable'])

        html_bytes = self.output.read_bytes()
        report_bytes = report.read_bytes()
        overlap = [end - start for start, end in zip(source['position_m'], other['position_m'])]
        cases = [
            ('unknown furniture', (edit, {**edit, 'furniture_id': 'missing'})),
            ('Interior edit buildings were not built', (edit, {**edit, 'building_id': 'w999999'})),
            ('duplicate furniture target', (edit, edit)),
            ('two finite numbers', ({**edit, 'translation_m': [float('nan'), 0]},)),
            ('source position mismatch', ({**edit, 'expected_position_m': moved['position_m']},)),
            ('leave its room', ({**edit, 'translation_m': [10_000, 0]},)),
            ('collide with furniture', ({**edit, 'translation_m': overlap},)),
        ]
        for message, invalid_edits in cases:
            with self.subTest(message=message):
                result = build_with_edits(*invalid_edits)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(message, result.stderr or result.stdout)
                self.assertEqual(self.output.read_bytes(), html_bytes)
                self.assertEqual(report.read_bytes(), report_bytes)

        alias_result = self.build(*options, '--interior-edits', report, config=config)
        self.assertNotEqual(alias_result.returncode, 0)
        self.assertIn('Use separate files', alias_result.stderr or alias_result.stdout)
        self.assertEqual(self.output.read_bytes(), html_bytes)
        self.assertEqual(report.read_bytes(), report_bytes)

        overlay.write_text(json.dumps({'version': 1, 'edits': [edit]}), encoding='utf-8')
        shell_result = self.build(*options, '--interior-stage', 'shell', '--interior-edits', overlay, config=config)
        self.assertNotEqual(shell_result.returncode, 0)
        self.assertIn('Interior edits require', shell_result.stderr or shell_result.stdout)
        self.assertEqual(self.output.read_bytes(), html_bytes)
        self.assertEqual(report.read_bytes(), report_bytes)

        landscape = self.build('--focus', 'landscape', '--interior-edits', overlay, config=self.landscape_city)
        self.assertNotEqual(landscape.returncode, 0)
        self.assertIn('--interior-edits requires a street build', landscape.stderr or landscape.stdout)
        self.assertEqual(self.output.read_bytes(), html_bytes)

    def test_director_is_shared_across_new_and_archived_streets(self):
        self.assert_success(self.build('--flat'))
        data = self.embedded('directorData')
        self.assertEqual(data['start'], 'cinema')
        self.assertGreaterEqual(len(data['shots']), 2)
        original = self.output.read_text(encoding='utf-8')
        renewed = reframe(self.output, 'atlas')
        self.assertEqual(original, self.output.read_text(encoding='utf-8'))
        before, after = Blocks(original), Blocks(renewed)
        check_preserved(before, after)
        self.assertEqual(after.data('directorData'), {**data, 'start': 'atlas'})
        self.assertEqual(before.data('roomDesignData'), after.data('roomDesignData'))
        self.assertEqual(before.data('roomGalleryData'), after.data('roomTourData'))
        self.assertIn('function createRoomGuide', renewed)
        self.assertIn('function bakeRoomIrradiance', renewed)
        self.assertIn('function createLens', renewed)
        self.assertIn('function createPostcard', renewed)
        damaged = Blocks(renewed)
        damaged.items['roomGalleryData'] = ['null']
        with self.assertRaises(ValueError):
            check_preserved(before, damaged)

    def test_gallery_can_disable_the_director_or_open_in_atlas(self):
        config = self.work / 'custom.json'
        config.write_bytes(self.city.read_bytes())
        options = self.work / 'custom.gallery.json'
        options.write_text(json.dumps({'director': {'start': 'atlas', 'views': []}}), encoding='utf-8')
        self.assert_success(self.build('--flat', config=config))
        self.assertEqual(self.embedded('directorData')['start'], 'atlas')
        options.write_text(json.dumps({'director': False}), encoding='utf-8')
        self.assert_success(self.build('--flat', config=config))
        self.assertNotIn('directorData', Blocks(self.output.read_text(encoding='utf-8')).items)
        self.assertNotIn('function createPostcard', self.output.read_text(encoding='utf-8'))
        self.assert_success(self.build('--flat', '--overview-only'))
        self.assertNotIn('directorData', Blocks(self.output.read_text(encoding='utf-8')).items)

    def test_explicit_flat_city(self):
        self.assert_success(self.build('--flat'))
        self.assertEqual(self.embedded('cityData')['brand'], 'v1beworld')
        self.assertNotIn('terrain', self.embedded('sceneData'))
        self.assertNotIn('terrainUnavailable', self.embedded('cityData'))
        entries = {entry['id'] for entry in self.embedded('interiorIndex')}
        rooms = self.embedded('roomGalleryData')
        self.assertEqual(len(rooms), min(8, len(entries)))
        self.assertEqual(len({room['id'] for room in rooms}), len(rooms))
        self.assertTrue(all(room['id'] in entries for room in rooms))
        self.assertEqual(self.embedded('editions')['zh-Hans']['name'], '测试街区')
        self.assertEqual(self.embedded('projectionData')['season'], 'day')

    def test_street_interiors_can_be_disabled(self):
        self.assert_success(self.build('--flat', '--no-interiors'))
        self.assertNotIn('indoorEntrances', self.embedded('sceneData'))
        self.assertNotIn('id="interiorIndex"', self.output.read_text(encoding='utf-8'))
        self.assertEqual(self.embedded('roomGalleryData'), [])
        for feature in ('roomDesignData', 'roomTourData', 'roomFittings', 'roomLabels'):
            self.assertNotIn(feature, Blocks(self.output.read_text(encoding='utf-8')).items)

    def test_road_grading_retains_longitudinal_slope(self):
        frame = PlotFrame({'lat': 35, 'lon': 135, 'rotation': 17, 'size': 60})
        axis = np.linspace(-30, 30, 21)
        x, y = np.meshgrid(axis, axis)
        terrain = encode_terrain(frame.data, 30 + .1 * x + .6 * y, {'name': 'Inclined terrain fixture'})
        geometry = [dict(zip(('lat', 'lon'), frame.to_latlon(px, 0))) for px in (-30, 30)]
        way = {'id': 1, 'type': 'way', 'tags': {'highway': 'secondary', 'width': '5'}, 'geometry': geometry}
        graded, count = grade_roads({}, terrain, {'elements': [way]})
        self.assertEqual(count, 1)
        road = TerrainHeight(graded)
        absolute = lambda px, py: road.at(px, py) + graded['baseElevation']
        self.assertAlmostEqual(absolute(0, -2), absolute(0, 2), places=2)
        self.assertAlmostEqual(absolute(10, 0) - absolute(-10, 0), 2.0, places=2)
        self.assertAlmostEqual(absolute(0, 10), 36.0, places=2)

    def test_counted_stairs_fit_ground_and_exclude_protected_crossings(self):
        frame = PlotFrame({'lat': 22, 'lon': 114, 'rotation': 0, 'size': 60})
        axis = np.linspace(-30, 30, 61)
        x, y = np.meshgrid(axis, axis)
        terrain = encode_terrain(frame.data, 25 + .35*x + .21*y, {'name': 'Fixture'})
        geometry = [dict(zip(('lat', 'lon'), frame.to_latlon(px, 0))) for px in (-22, 22)]
        way = {'id': 1, 'type': 'way', 'tags': {'highway': 'steps', 'step_count': '86', 'landing': 'yes'},
               'geometry': geometry[::-1]}
        graded, flights = grade_stairs({}, terrain, {'elements': [way]})
        self.assertEqual(len(flights), 1)
        flight = flights[0]
        self.assertEqual(flight['countSource'], 'OSM')
        self.assertEqual(len(flight['points']), 87)
        self.assertTrue(flight['landings'])
        self.assertLess(flight['points'][0][0], flight['points'][-1][0])
        ground = TerrainHeight(graded)
        for a, b in zip(flight['points'], flight['points'][1:]):
            self.assertAlmostEqual(b[2]-a[2], 15.4/86, places=2)
            self.assertLessEqual(ground.at((a[0]+b[0])/2, 0), b[2]+.01)
        protected = {'crossings': [{'p': [[-1, -2], [-1, 2]], 'width': 2}]}
        self.assertEqual(grade_stairs(protected, terrain, {'elements': [way]}), (terrain, []))

    def test_prepared_slopes_grade_roads_by_default_with_opt_out(self):
        frame = PlotFrame(self.meta)
        axis = np.linspace(-frame.size/2, frame.size/2, 61)
        x, y = np.meshgrid(axis, axis)
        input_terrain = self.work / 'incline.json'
        input_terrain.write_text(json.dumps(encode_terrain(frame.data, 35 + .15*x + .45*y, {'name': 'Fixture'})))
        geometry = [dict(zip(('lat', 'lon'), frame.to_latlon(px, 0))) for px in (-20, 20)]
        osm = {'elements': [{'type': 'way', 'id': 1, 'tags': {'highway': 'secondary', 'width': '6'}, 'geometry': geometry}]}
        (self.work / 'osm.json').write_text(json.dumps(osm))
        self.assert_success(self.build('--terrain', input_terrain, '--no-interiors'))
        prepared = TerrainHeight(self.embedded('sceneData')['terrain'])
        self.assertLess(abs(prepared.at(0, 2)-prepared.at(0, -2)), .16)
        self.assert_success(self.build('--terrain', input_terrain, '--no-interiors', '--no-grade-roads'))
        untouched = TerrainHeight(self.embedded('sceneData')['terrain'])
        self.assertGreater(abs(untouched.at(0, 2)-untouched.at(0, -2)), 1.5)

    def test_prepared_slopes_grade_footways_by_default_with_opt_out(self):
        frame = PlotFrame({'lat': 35, 'lon': 135, 'rotation': 17, 'size': 80})
        axis = np.linspace(-40, 40, 57)
        x, y = np.meshgrid(axis, axis)
        terrain = self.work / 'incline.json'
        terrain.write_text(json.dumps(encode_terrain(frame.data, 35 + .12*x + .60*y, {'name': 'Fixture'})))
        plot = self.work / 'input-plot.json'
        plot.write_text(json.dumps(frame.data))
        snapshot = self.work / 'input-osm.json'
        path = [dict(zip(('lat', 'lon'), frame.to_latlon(px, 0))) for px in (-22, 22)]
        steps = [dict(zip(('lat', 'lon'), frame.to_latlon(-21, py))) for py in (-4, 2)]
        snapshot.write_text(json.dumps({'elements': [
            {'type': 'way', 'id': 1, 'tags': {'highway': 'footway', 'width': '2.4'}, 'geometry': path},
            {'type': 'way', 'id': 2, 'tags': {'highway': 'steps', 'step_count': '18'}, 'geometry': steps},
        ]}))
        self.assert_success(self.world('prepare', '--osm', snapshot, '--plot', plot, '--work', self.work))
        options = ('build', '--work', self.work, '--config', self.city, '--terrain', terrain,
                   '--out', self.output, '--no-interiors')
        self.assert_success(self.world(*options))
        graded_scene = self.embedded('sceneData')
        graded = TerrainHeight(graded_scene['terrain'])
        self.assertLess(abs(graded.at(0, 1.2) - graded.at(0, -1.2)), .08)
        self.assertAlmostEqual(graded.at(10, 0) - graded.at(-10, 0), 2.4, delta=.08)
        self.assert_success(self.world(*options, '--no-grade-footways'))
        untouched_scene = self.embedded('sceneData')
        untouched = TerrainHeight(untouched_scene['terrain'])
        self.assertGreater(abs(untouched.at(0, 1.2) - untouched.at(0, -1.2)), 1.3)
        for scene in (graded_scene, untouched_scene):
            self.assertEqual(len(scene['bridgeDecks']), 1)
            self.assertEqual(len(scene['bridgeDecks'][0]['points']), 19)
        for a, b in zip(graded_scene['bridgeDecks'][0]['points'], untouched_scene['bridgeDecks'][0]['points']):
            self.assertEqual(a[:2], b[:2])
            self.assertAlmostEqual(a[2] + graded_scene['terrain']['baseElevation'],
                                   b[2] + untouched_scene['terrain']['baseElevation'], places=3)
            self.assertAlmostEqual(graded.at(*a[:2]) - a[2], untouched.at(*b[:2]) - b[2], places=2)

    def cache_elevation(self, frame):
        tiles = self.work / 'tiles'
        tiles.mkdir()
        zoom = 14
        px, py = merc_px(frame['lat'], frame['lon'], zoom)
        col, row = int(px // 256), int(py // 256)
        for y in range(row - 1, row + 2):
            for x in range(col - 1, col + 2):
                # A small synthetic ramp encoded as Terrarium RGB.
                image = np.empty((256, 256, 3), dtype=np.uint8)
                image[:, :, 0] = 128
                image[:, :, 1] = 64 + (y - row) * 32 + np.arange(256)[:, None] // 8
                image[:, :, 2] = 0
                Image.fromarray(image).save(tiles / f'{zoom}-{x}-{y}.png')

    def test_cached_elevation_is_used_by_default(self):
        self.cache_elevation(self.meta)
        self.assert_success(self.build('--require-terrain'))
        terrain = self.embedded('sceneData')['terrain']
        self.assertEqual(terrain['frame'], {key: self.meta[key] for key in FRAME_KEYS})
        self.assertGreater(max(terrain['heights']), 0)
        self.assertEqual(self.embedded('cityData')['groundElevation']['source']['name'],
                         terrain['source']['name'])

    def test_missing_elevation_falls_back_to_flat_preview(self):
        result = self.build()
        self.assert_success(result)
        self.assertIn('building a flat preview', result.stderr)
        self.assertTrue(self.embedded('cityData')['terrainUnavailable'])
        self.assertNotIn('terrain', self.embedded('sceneData'))

    def test_require_terrain_fails_without_replacing_existing_output(self):
        self.output.write_text('previous build', encoding='utf-8')
        result = self.build('--require-terrain')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('elevation unavailable', result.stderr)
        self.assertEqual(self.output.read_text(encoding='utf-8'), 'previous build')

    def test_rejects_terrain_from_a_different_plot(self):
        grid = self.work / 'terrain.json'
        for field, difference in (('lat', .01), ('lon', .01), ('rotation', 1), ('size', 10)):
            with self.subTest(field=field):
                frame = {key: self.meta[key] for key in FRAME_KEYS}
                frame[field] += difference
                grid.write_text(json.dumps({'frame': frame, 'grid': 2, 'heights': [0, 1, 1, 2],
                                            'baseElevation': 60, 'source': {'name': 'Fixture'}}), encoding='utf-8')
                result = self.build('--terrain', grid)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn('same plot centre, rotation and size', result.stderr)
                self.assertFalse(self.output.exists())

    def prepare_landscape(self):
        self.assert_success(self.world('prepare', '--osm', self.source / 'osm.json',
                                       '--plot', self.source / 'plot.json', '--work', self.work))
        self.cache_elevation(self.meta)
        self.assert_success(self.build('--focus', 'landscape', '--grid', 61, config=self.landscape_city))
        return self.work / 'landscape.json'

    def test_packaged_landscape_uses_native_terrain_offline(self):
        scene = self.prepare_landscape()
        self.assert_success(self.build('--focus', 'landscape', scene=scene, config=self.landscape_city))
        self.assertIn('<script type="text/plain" id="nature">', self.output.read_text(encoding='utf-8'))
        self.assertEqual(self.embedded('directorData')['start'], 'cinema')
        edition = reframe(self.output)
        self.output.write_text(edition, encoding='utf-8')
        self.assertEqual(reframe(self.output), edition)
        self.assertIn('groundElevation', self.embedded('cityData'))
        self.assertEqual(self.embedded('roomGalleryData'), [])
        for feature in ('roomDesignData', 'roomTourData', 'roomFittings', 'roomLabels'):
            self.assertNotIn(feature, Blocks(self.output.read_text(encoding='utf-8')).items)
        self.assertEqual(set(self.embedded('editions')), {'en', 'zh-Hans', 'zh-Hant'})
        self.assertEqual(self.embedded('cityData')['brand'], 'v1beworld')

    def test_prepared_landscape_builds_from_map_and_cached_elevation(self):
        scene = self.prepare_landscape()
        landscape = json.loads(scene.read_text(encoding='utf-8'))
        self.assertEqual({key: landscape['meta'][key] for key in FRAME_KEYS}, self.meta)
        self.assertEqual(landscape['meta']['grid'], 61)
        self.assertIsInstance(landscape['height'], str)
        self.assertIn('Terrarium', self.embedded('cityData')['groundElevation']['source']['name'])

    def test_crossings_and_doorway_follow_the_outdoor_elevation(self):
        heights = np.tile(np.linspace(30, 32, 41), (41, 1))
        elevation = self.work / 'terrain.json'
        elevation.write_text(json.dumps(encode_terrain(self.meta, heights, {'name': 'Test slope'})), encoding='utf-8')
        self.assert_success(self.build('--require-terrain', '--terrain', elevation))
        scene = self.embedded('sceneData')
        ground = TerrainHeight(scene['terrain'])
        bridges = {deck['kind']: deck for deck in scene['bridgeDecks']}
        self.assertEqual(bridges.keys(), {'boardwalk', 'stones'})
        for kind, minimum in (('stones', .27), ('boardwalk', .84)):
            deck = bridges[kind]
            wet = [z - ground.at(x, y) for x, y, z in deck['points'] if 12 < x < 22]
            self.assertTrue(wet)
            self.assertGreaterEqual(min(wet), minimum)
        entrance, = self.embedded('interiorIndex')
        interior = self.embedded('interior-' + entrance['id'])
        door = interior['door']
        self.assertLess(abs(door['thresholdZ'] - door['outsideZ']), .55)
        self.assertTrue(door['approachRoute'])
        fixture = self.work / 'navigation.json'
        fixture.write_text(json.dumps({'scene': scene, 'interior': interior}), encoding='utf-8')
        result = subprocess.run(['node', ROOT / 'tests' / 'check_walk_navigation.mjs', fixture],
                                cwd=ROOT, capture_output=True, encoding='utf-8', errors='replace')
        self.assert_success(result)

    def test_source_guided_waterfall_shares_the_street_elevation(self):
        self.assert_success(self.world('prepare', '--osm', self.source / 'osm.json',
                                       '--plot', self.source / 'plot.json', '--work', self.work))
        frame = PlotFrame(self.meta)
        osm_path = self.work / 'osm.json'
        snapshot = json.loads(osm_path.read_text(encoding='utf-8'))
        lat, lon = frame.to_latlon(17, 16)
        snapshot['elements'].append({'type': 'node', 'id': 6, 'lat': lat, 'lon': lon,
                                     'tags': {'waterway': 'waterfall', 'name': 'Test waterfall'}})
        osm_path.write_text(json.dumps(snapshot), encoding='utf-8')
        shaping = self.work / 'shape.json'
        shaping.write_text(json.dumps({'falls': [{
            'at': 'node/6', 'lip': [frame.to_latlon(17, y) for y in (8, 24)],
            'pool': [frame.to_latlon(x, y) for x, y in ((18, 11), (21, 11), (21, 22), (18, 22))],
            'bottom': 30, 'drop': 6, 'fade': 2,
        }]}), encoding='utf-8')
        elevation = self.work / 'terrain.json'
        terrain = encode_terrain(self.meta, np.full((81, 81), 30.), {'name': 'Test terrain'})
        elevation.write_text(json.dumps(terrain), encoding='utf-8')
        self.assert_success(self.build('--terrain', elevation, '--shape', shaping, '--no-interiors',
                                       scene=self.work / 'scene.json'))
        scene = self.embedded('sceneData')
        self.assertIn('Test waterfall', scene['landscapeFeatures']['resolvedWaterfalls'])
        ground = TerrainHeight(scene['terrain'])
        self.assertAlmostEqual(ground.at(15, 16) - ground.at(20, 16), 6, delta=.12)

    def test_landscape_site_uses_the_current_gallery_and_relative_links(self):
        scene = self.prepare_landscape()
        places = self.work / 'places'
        for slug, title in (('first', 'First landscape'), ('second', 'Second landscape')):
            inputs = places / slug
            inputs.mkdir(parents=True)
            (inputs / 'scene.json').write_bytes(scene.read_bytes())
            city = json.loads(self.landscape_city.read_text(encoding='utf-8'))
            city['name'] = title
            (inputs / 'city.json').write_text(json.dumps(city), encoding='utf-8')
        destination = self.work / 'site'
        result = subprocess.run([sys.executable, '-B', ROOT / 'scripts' / 'nature' / 'build.py',
                                 '--site', destination, '--places', places],
                                capture_output=True, encoding='utf-8', errors='replace')
        self.assert_success(result)
        self.output = destination / 'first.html'
        self.assertEqual(self.embedded('cityData')['brand'], 'v1beworld')
        self.assertEqual(set(self.embedded('editions')), {'en', 'zh-Hans', 'zh-Hant'})
        html = self.output.read_text(encoding='utf-8')
        self.assertIn('href="second.html">Second landscape</a>', html)
        self.assertIn('href="second.html">Second landscape</a>', reframe(self.output))
        self.assertIn('href="first.html" aria-current="page">First landscape</a>', html)
