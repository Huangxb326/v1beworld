"""The same camera compiler must work on new, unnamed and archived plots."""
from base64 import b64encode
from copy import deepcopy
import json
from math import isfinite
from pathlib import Path
import sys
import unittest

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from director import compile_director


class DirectorTest(unittest.TestCase):
    opening = {'x': 0, 'y': 0, 'z': 6, 'pitch': 31, 'yaw': -35, 'zoom': .75}
    street = {'meta': {'size': 200}, 'routes': [{'p': [[-35, -5], [-30, 25]]}]}

    def test_synthetic_focus_uses_map_and_keeps_it_immutable(self):
        snapshot = deepcopy(self.street)
        plan = compile_director(self.street, {}, self.opening)
        self.assertEqual(self.street, snapshot)
        self.assertEqual(plan, compile_director(self.street, {'name': 'Unrelated'}, self.opening))
        self.assertEqual(json.loads(json.dumps(plan)), plan)
        a, b = plan['shots']
        self.assertLess(a['camera']['x'], 0)
        self.assertNotEqual(a['camera']['yaw'], b['camera']['yaw'])
        mirrored = deepcopy(self.street)
        for point in mirrored['routes'][0]['p']:
            point[0] *= -1
        self.assertEqual(compile_director(mirrored, {}, self.opening)['shots'][0]['camera']['x'],
                         -a['camera']['x'])

    def test_authored_order_and_small_or_flat_plots(self):
        city = {'views': [{'id': key, 'camera': {'x': i, 'yaw': 40+i}}
                          for i, key in enumerate(['side', 'front', 'high'])]}
        result = compile_director(self.street, city, self.opening,
                                  {'views': ['front', 'side'], 'start': 'atlas'})
        self.assertEqual(result['start'], 'atlas')
        self.assertEqual([s['view'] for s in result['shots']], ['front', 'side'])
        self.assertEqual(result['shots'][0]['camera']['yaw'], 41)
        for size in (12, 200, 1200):
            shots = compile_director({'meta': {'size': size}}, {}, self.opening)['shots']
            self.assertTrue(all(isfinite(v) and v > 0 for s in shots for v in s['crops']))
            self.assertEqual(shots[0]['camera']['x'], 0)

    def test_landscape_uses_visible_model_height_and_checks_near_ridge(self):
        terrain = np.full((41, 41), 40, dtype='<u2')
        terrain[19:22, 27:31] = 310
        scene = {'height': b64encode(terrain).decode(), 'meta': {'size': 100, 'grid': 41}}
        city = {'terrain': {'exaggerate': 1.25}, 'views': [{'id': 'a', 'camera': {'yaw': 0, 'pitch': 19}}]}
        shot = compile_director(scene, city, self.opening)['shots'][0]
        self.assertEqual(shot['camera']['z'], 5)
        self.assertGreater(shot['camera']['pitch'], 30)
        self.assertEqual(len(shot['crops']), 4)

    def test_malformed_directions_do_not_silently_change_the_tour(self):
        for options in ({'start': 'unknown'}, {'views': 'main'}, {'views': ['missing']},
                        {'views': ['same', 'same']}, {'random': True}, []):
            with self.subTest(options=options), self.assertRaises(ValueError):
                compile_director(self.street, {'views': [{'id': 'same'}]}, self.opening, options)

    def test_motion_and_optics_follow_the_geometry(self):
        def make(x, z):
            mesh = [[0, [[x, 0, 0], [x+1, 0, 0], [x, 1, z]]] for _ in range(28)]
            sample = {'meta': {'size': 300, 'grid': 4},
                      'height': b64encode(bytes(32)).decode(), 'life': {'faces': mesh}}
            city = {'views': [{'id': 'v', 'camera': {'pitch': 31, 'zoom': 2}}]}
            return compile_director(sample, city, self.opening)['shots'][0]

        compact, flat, distant = make(6, 4), make(6, 0), make(122, 4)
        self.assertGreater(compact['camera']['zoom'], flat['camera']['zoom'])
        self.assertGreater(compact['camera']['x'], 0)
        self.assertEqual(distant['camera'], flat['camera'])
        self.assertLessEqual(abs(compact['arc']), 8)
        at_edge = {'views': [{'id': 'edge', 'camera': {'x': 99}}]}
        first = compile_director(self.street, at_edge, self.opening)['shots'][0]
        self.assertLess(abs(first['arc']), 1)

    def test_empty_view_list_requests_map_based_composition(self):
        selected = compile_director(self.street, {'views': [{'id': 'v'}]}, self.opening, {'views': []})
        self.assertTrue(all('view' not in s for s in selected['shots']))
        self.assertEqual(selected['start'], 'cinema')
