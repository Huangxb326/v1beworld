"""Offline review must not silently pair a new tour with stale captures."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from zipfile import ZipFile

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from review_interiors import Blocks, publish


class ReviewTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.scene = self.root / 'worlds' / 'two rooms.html'
        self.scene.parent.mkdir()
        self.card = dict(id='w123', yaw=12, pitch=-5, at=[1, 1])
        self.old = dict(self.card, at=[2, 1])
        box = [[0, 0], [5, 0], [5, 6], [0, 6]]
        room = dict(outline=[box], walkable=[box], use='house', purpose='home', openArea=30,
                    door={'at': [2, 0]}, furniture=[], windows=[],
                    finish=dict.fromkeys(['wall', 'floor', 'furniture', 'accent'], '#328721'))
        blocks = {'editions': {'zh-Hans': dict(name='示例', roomTypes={'house': '住宅'}),
                               'en': {'name': 'Example'}},
                  'interiorIndex': [{'id': 'w123'}, {'id': 'w456'}],
                  'interior-w123': room, 'interior-w456': room,
                  'roomTourData': [self.card], 'roomGalleryData': [self.old]}
        self.scene.write_text(''.join(f'<script id="{k}">{json.dumps(v)}</script>' for k, v in blocks.items()))
        self.out = self.root / 'shelf.html'
        self.bundle = self.root / 'interiors.zip'
        for folder, card in [('before', self.old), ('now', self.card), ('walk', self.card)]:
            self.capture(folder, card)

    def capture(self, folder, card, weather='day', end=(1, 2)):
        location = self.root / folder / self.scene.stem
        location.mkdir(parents=True, exist_ok=True)
        visit = dict(room=card, walked=0, style=True, season=weather, dimensions=[128, 96])
        if folder == 'walk':
            visit.update(trace=[[0, 1, 1, 12, 1], [530, *end, 58, 10]],
                         steps=[[1, 1], [1, 1.5], list(end)], walked=1, style=False)
        record = dict(summary=dict(errors=[], cards=1), visits=[visit])
        (location / 'rooms.json').write_text(json.dumps(record))
        img = Image.new('RGB', (128, 96), '#663426')
        ImageDraw.Draw(img).ellipse((20, 16, 108, 80), fill='#D9D7DD')
        for name in ['arrival-0.png', 'card-0.jpg', 'turn.png', 'weather.png', 'illustration.png']:
            img.save(location / name)

    def publish(self):
        publish([self.scene], self.root / 'now', self.out, prior=self.root / 'before',
                walks=self.root / 'walk', bundle=self.bundle)

    def test_bundles_only_selected_files_and_keeps_other_doors(self):
        self.publish()
        shelf = Blocks(self.out.read_text()).data('data')
        self.assertEqual(len(shelf['cards']), 1)
        self.assertEqual(len(shelf['places'][0]['rooms']), 2)
        self.assertEqual(shelf['places'][0]['file'], 'worlds/two%20rooms.html')
        self.assertEqual(shelf['trails'][0]['turn'], 46)
        with ZipFile(self.bundle) as archive:
            self.assertIn('worlds/two rooms.html', archive.namelist())
            self.assertIn('walk/two rooms/turn.png', archive.namelist())
            self.assertNotIn('now/two rooms/turn.png', archive.namelist())
            self.assertFalse(any(p.endswith('.json') for p in archive.namelist()))

    def test_previous_tour_uses_its_own_poses(self):
        self.capture('before', self.card)
        with self.assertRaisesRegex(ValueError, 'Outdated capture'):
            self.publish()
        publish([self.scene], self.root / 'now', self.out, prior=self.root / 'before',
                prior_worlds=self.scene.parent)
        self.assertTrue(Blocks(self.out.read_text()).data('data')['cards'][0]['prior'])

    def test_comparison_shelf_requires_both_styles_and_consistent_angles(self):
        manifest = self.root / 'angles.json'
        rows = [dict(id='w123', scene='示例', key=str(i), realisticStyle=i<2, yaw=170 if i%2==0 else -158,
                     images=['now/two rooms/arrival-0.png'] * 4) for i in range(4)]
        manifest.write_text(json.dumps(rows))
        publish([self.scene], self.root / 'now', self.out, comparisons=manifest, walks=self.root / 'walk')
        data = Blocks(self.out.read_text()).data('data')
        self.assertEqual([v['item'] for v in data['fixed']], [0] * 4)
        manifest.write_text(json.dumps(rows[:-1]))
        with self.assertRaisesRegex(ValueError, 'matching angles'):
            publish([self.scene], self.root / 'now', self.out, comparisons=manifest)

    def test_rejects_stale_weather_pose_or_impossible_walk_before_publishing(self):
        self.capture('before', self.old, weather='night')
        with self.assertRaisesRegex(ValueError, 'same weather'):
            self.publish()
        self.capture('before', self.card)
        with self.assertRaisesRegex(ValueError, 'Outdated capture'):
            self.publish()
        self.capture('before', self.old)
        self.capture('walk', self.card, end=(10, 0))
        with self.assertRaisesRegex(ValueError, 'buffered floor'):
            self.publish()
        self.capture('walk', self.card)
        path = self.root / 'walk' / self.scene.stem / 'rooms.json'
        report = json.loads(path.read_text())
        report['visits'][0]['steps'][1] = [10, 10]
        path.write_text(json.dumps(report))
        with self.assertRaisesRegex(ValueError, 'collision'):
            self.publish()
        self.assertFalse(self.out.exists())
        self.assertFalse(self.bundle.exists())


if __name__ == '__main__':
    unittest.main()
