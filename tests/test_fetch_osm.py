"""Verify the map providers with fixtures and an opt-in live Photon check."""
from http.client import IncompleteRead
import io
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import fetch_osm
import world


class MapSnapshotTest(unittest.TestCase):
    def test_referenced_geometry_is_expanded_for_ways_and_relations(self):
        nodes = [{'type': 'node', 'id': 1, 'lat': 1, 'lon': 2}, {'type': 'node', 'id': 2, 'lat': 3, 'lon': 4}]
        way = {'type': 'way', 'id': 3, 'nodes': [2, 1]}
        member = {'type': 'way', 'ref': 3, 'role': 'outer'}
        world.expand_snapshot_geometry({'elements': [*nodes, way, {'type': 'relation', 'id': 4, 'members': [member]}]})
        self.assertEqual(way['geometry'], [{'lat': 3, 'lon': 4}, {'lat': 1, 'lon': 2}])
        self.assertEqual(member['geometry'], way['geometry'])


class MapFallbackTest(unittest.TestCase):
    def test_interrupted_response_advances_to_next_mirror(self):
        partial = IncompleteRead(b'{"elements":[')
        with patch.object(fetch_osm, 'OVERPASS', ['first', 'second']), \
                patch.object(fetch_osm, 'get', side_effect=[partial, b'{"elements":[]}']) as request:
            data, provider = fetch_osm.fetch_map((21, 112, 22, 114))
        self.assertEqual([call.args[0] for call in request.call_args_list], ['first', 'second'])
        self.assertEqual((provider, data), ('second', {'elements': []}))

    def test_geocoder_fallback_preserves_coordinate_order(self):
        def respond(url, **kwargs):
            if url.startswith(fetch_osm.NOMINATIM):
                raise URLError('offline')
            self.assertEqual(parse_qs(urlsplit(url).query)['q'], ['太平山街, 香港'])
            return json.dumps({'features': [{'geometry': {'type': 'Point', 'coordinates': [114.15, 22.28]},
                                              'properties': {'name': '太平山街', 'country': '香港'}}]})

        with patch.object(fetch_osm, 'get', side_effect=respond):
            self.assertEqual(fetch_osm.geocode('太平山街, 香港'), (22.28, 114.15, '太平山街, 香港', 'Photon'))

    def test_overpass_error_and_partial_payload_fall_back_to_snapshot(self):
        raw = {'elements': [{'type': 'node', 'id': 1, 'lat': 21, 'lon': 112},
                            {'type': 'node', 'id': 2, 'lat': 22, 'lon': 114},
                            {'type': 'way', 'id': 7, 'nodes': [1, 2]}]}

        def download(url, data=None, timeout=None):
            if url == 'mirror-one':
                raise URLError('unavailable')
            if url == 'mirror-two':
                return '{"elements":[],"remark":"query timed out"}'
            self.assertIn('bbox=112.0000000,21.0000000,114.0000000,22.0000000', url)
            return json.dumps(raw)

        with patch.object(fetch_osm, 'OVERPASS', ['mirror-one', 'mirror-two']), patch.object(fetch_osm, 'get', side_effect=download):
            snapshot, provider = fetch_osm.fetch_map((21,112,22,114))
        self.assertEqual(provider, fetch_osm.OSM_MAP)
        self.assertEqual(world.expand_snapshot_geometry(snapshot)['elements'][-1]['geometry'],
                         [{'lat': 21, 'lon': 112}, {'lat': 22, 'lon': 114}])

    def test_truncated_snapshot_uses_only_complete_tiles_and_limits_retries(self):
        partial = IncompleteRead(b'{"elements":[')
        responses = [partial, b'{"elements":[{"type":"node","id":1}]}',
                     b'{"elements":[{"type":"node","id":2}]}']
        bounds = (22, 114, 22.01, 114.03)
        with patch.object(fetch_osm, 'get', side_effect=responses):
            data = fetch_osm.osm_snapshot(bounds, max_splits=1)
        self.assertEqual([item['id'] for item in data['elements']], [1, 2])
        for error, limit in [(partial, 0), (IncompleteRead(b''), 3)]:
            with patch.object(fetch_osm, 'get', side_effect=error) as request:
                with self.assertRaises(IncompleteRead):
                    fetch_osm.osm_snapshot(bounds, max_splits=limit)
                request.assert_called_once()

    def test_dense_snapshot_is_subdivided_and_deduplicated(self):
        def download(url, **kwargs):
            west, south, east, north = map(float, parse_qs(urlsplit(url).query)['bbox'][0].split(','))
            if east-west > .02:
                raise HTTPError(url, 400, 'Limit', {}, io.BytesIO(b'Too many nodes'))
            return json.dumps({'elements': [{'type': 'node', 'id': 1},
                                            {'type': 'way', 'id': 2+int(west>114)}]})

        with patch.object(fetch_osm, 'get', side_effect=download):
            info = fetch_osm.osm_snapshot((22,114,22.01,114.03))
        self.assertEqual([(item['type'], item['id']) for item in info['elements']], [('node', 1), ('way', 2), ('way', 3)])


@unittest.skipUnless(os.environ.get('V1BEWORLD_LIVE_PHOTON') == '1', 'requires live Photon and OpenStreetMap access')
class LivePhotonFallbackTest(unittest.TestCase):
    def test_place_to_prepared_map_after_nominatim_outage(self):
        request = fetch_osm.get
        run = world.run

        def simulate_nominatim_outage(url, *args, **kwargs):
            if url.startswith(fetch_osm.NOMINATIM + '?'):
                raise URLError('simulated Nominatim outage')
            return request(url, *args, **kwargs)

        def run_with_outage(script, *args):
            if script != 'fetch_osm.py':
                return run(script, *args)
            # Run the CLI in-process so only the Nominatim request is replaced.
            with patch('sys.argv', [script, *map(str, args)]), patch.object(fetch_osm, 'get', simulate_nominatim_outage):
                fetch_osm.main()

        with TemporaryDirectory() as directory:
            work = Path(directory)
            args = ['world.py', 'prepare', '--place', 'Miradouro das Portas do Sol, Lisboa',
                    '--size', '150', '--slide', '0', '--work', str(work)]
            with patch.object(world, 'run', run_with_outage), patch('sys.argv', args):
                world.main()
            meta = world.read_json(work / 'osm.json')['pocket_city']
            plot = world.read_json(work / 'plot.json')
            scene = world.read_json(work / 'scene.json')
            self.assertEqual(meta['geocoder'], 'Photon')
            self.assertIn('Portas do Sol', meta['place'])
            self.assertLess(abs(meta['lat'] - 38.71235), .001)
            self.assertLess(abs(meta['lon'] + 9.13037), .001)
            self.assertAlmostEqual(plot['lat'], meta['lat'], places=6)
            self.assertAlmostEqual(plot['lon'], meta['lon'], places=6)
            self.assertEqual(plot['size'], 150)
            self.assertTrue(scene['buildings'] and scene['routes'])
            print(f'Photon located {meta["place"]} at {meta["lat"]:.6f}, {meta["lon"]:.6f}. '
                  f'Map source: {meta["map_provider"]}. Prepared {len(scene["buildings"])} buildings '
                  f'and {len(scene["routes"])} routes.', flush=True)
