from copy import deepcopy
import math
from pathlib import Path
import sys
import unittest

from shapely.geometry import LineString, Point, Polygon

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from gallery_rooms import choose_rooms, tour_views


def rect(left, bottom, right, top):
    return [[left, bottom], [right, bottom], [right, top], [left, top]]


def room(index, use='home'):
    x = index * 15
    table = rect(x + 6, 4, x + 8, 6)
    return dict(id=f'room-{index}', use=use, purpose='home',
                walkable=[rect(x + .5, .5, x + 9.5, 9.5), rect(x + 5.6, 3.6, x + 8.4, 6.4)],
                outline=[rect(x, 0, x + 10, 10)], door=dict(inside=[x + 1, 1], heading=[1, 0]),
                furniture=[dict(kind='desk', height=.8, ring=table)], openArea=100)


class GalleryRoomsTest(unittest.TestCase):
    def test_selects_eight_distinct_and_varied_rooms_independently_of_input_order(self):
        rooms = [room(i, 'shop' if i == 9 else 'home') for i in range(10)]
        photos = choose_rooms([*rooms, rooms[1]])
        self.assertEqual(photos, choose_rooms([rooms[1], *reversed(rooms)]))
        self.assertEqual(len({p['id'] for p in photos}), 8)
        self.assertEqual({p['type'] for p in photos}, {'shop', 'home'})
        self.assertGreater(len({p['yaw'] for p in photos if p['type'] == 'home'}), 1)

    def test_activity_diversity_survives_a_shared_legacy_label(self):
        layouts = [room(i, use='shop') for i in range(12)]
        designs = {r['id']: dict(use='exhibition' if i == 5 else 'retail', theme=2, items=['desk'])
                   for i, r in enumerate(layouts)}
        photos = choose_rooms(layouts, designs)
        self.assertIn('room-5', [r['id'] for r in photos[:2]])
        self.assertEqual({p['type'] for p in photos}, {'shop'})
        self.assertEqual(photos, tour_views(layouts, designs, photos))

    def test_camera_is_walkable_and_looks_at_visible_furniture(self):
        layout = room(0)
        # The entrance opens into one side of a partition. The desk is on the other side.
        wall = rect(4, 0, 4.3, 7.8)
        layout['partitions'] = [wall]
        layout['walkable'][0] = [[.5, .5], [3.6, .5], [3.6, 8.2], [4.7, 8.2],
                                 [4.7, .5], [9.5, .5], [9.5, 9.5], [.5, 9.5]]
        photo, = choose_rooms([layout])
        at = photo['at']
        self.assertTrue(Polygon(layout['walkable'][0], layout['walkable'][1:]).contains(Point(at)))
        center = Polygon(layout['furniture'][0]['ring']).centroid.coords[0]
        ray = LineString([at, center])
        self.assertFalse(ray.intersects(Polygon(wall)))
        yaw = math.radians(photo['yaw'])
        self.assertAlmostEqual(at[0] - math.cos(yaw) * ray.length, center[0], places=3)
        self.assertAlmostEqual(at[1] - math.sin(yaw) * ray.length, center[1], places=3)
        self.assertLess(photo['pitch'], 0)

    def test_archived_tour_keeps_ids_and_original_photos_with_a_clear_first_step(self):
        layouts = [room(0), room(1), room(2)]
        photos = [dict(id=layout['id'], type='home', at=[i*15+5.52, 5], yaw=180, pitch=-17)
                  for i, layout in enumerate(layouts)]
        frozen = deepcopy((layouts, photos))
        plans = {r['id']: dict(use='residence', theme=i, items=['desk'])
                 for i, r in enumerate(layouts[:2])}
        tour = tour_views(layouts, plans, photos)
        self.assertEqual(tour, tour_views(list(reversed(layouts)), plans, photos))
        self.assertEqual((layouts, photos), frozen)
        self.assertEqual([q['id'] for q in tour], [q['id'] for q in photos])
        self.assertEqual(tour[2], photos[2])
        for q, layout in zip(tour[:2], layouts):
            walkable = Polygon(layout['walkable'][0], layout['walkable'][1:])
            x, y = q['at']
            yaw = math.radians(q['yaw'])
            step = [x-math.cos(yaw)*1.1, y-math.sin(yaw)*1.1]
            self.assertTrue(walkable.contains(LineString([q['at'], step])))
            self.assertEqual(q['subject'], 'desk')

    def test_fewer_rooms_and_unfurnished_legacy_shell(self):
        self.assertEqual(choose_rooms([]), [])
        shell = dict(id='old-shell', walkable=[rect(-2, -2, 2, 2)])
        photos = choose_rooms([shell, dict(id='no-room', walkable=[])])
        self.assertEqual(len(photos), 1)
        self.assertEqual(photos[0]['type'], 'generic')
        self.assertTrue(Polygon(shell['walkable'][0]).contains(Point(photos[0]['at'])))


if __name__ == '__main__':
    unittest.main()
