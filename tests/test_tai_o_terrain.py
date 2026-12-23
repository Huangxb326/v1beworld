"""Check the Sun Ki Bridge upgrade against the archived 004, entirely offline."""

import json
from pathlib import Path
import re
import sys
import unittest

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from city_terrain import TerrainHeight, prepare_crossings


class SunKiBridgeTest(unittest.TestCase):
    def test_deck_preserves_all_clearances_and_landings(self):
        page = (ROOT / 'docs/worlds/v1beworld-tai-o-sun-ki-bridge_004.html').read_text(encoding='utf-8')
        scene = json.loads(re.search(r'id="sceneData">(.+?)</script>', page).group(1))
        terrain = TerrainHeight(scene['terrain'])
        original = scene['bridgeDecks'][0]
        prepare_crossings(scene, terrain)
        normal = scene['bridgeDecks'][0]
        self.assertEqual(normal['points'], original['points'])

        scene['crossings'][0]['taiOWood'] = True
        prepare_crossings(scene, terrain)
        deck = scene['bridgeDecks'][0]
        self.assertTrue(deck['taiOWood'])
        self.assertEqual(deck['outline'], normal['outline'])
        old, new = [np.array(d['points']) for d in (original, deck)]
        np.testing.assert_array_equal(new[:, :2], old[:, :2])
        np.testing.assert_array_equal(new[[0, -1], 2], old[[0, -1], 2])
        self.assertTrue((new[:, 2] >= old[:, 2]).all())
        grades = np.diff(new[:, 2]) / np.linalg.norm(np.diff(new[:, :2], axis=0), axis=1)
        self.assertLess(abs(grades).max(), .21)
        self.assertLess(abs(np.diff(grades)).max(), .05)


if __name__ == '__main__':
    unittest.main()
