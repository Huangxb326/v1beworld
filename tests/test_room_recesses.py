"""Space planning and entrance composition for automatically dressed rooms."""
from copy import deepcopy
from pathlib import Path
import sys
import unittest

import numpy as np
from shapely.geometry import LineString, Point, Polygon, box

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from gallery_rooms import _landmarks, _sights
from interiors import FINISHES, RADIUS, rings
from room_design import compile_designs, SIDEBOARDS
from room_space import CORNERS, entrance_inlay, reserve_aisles, visit_layout


def wing(key='lobby'):
    floor = box(.4, .4, 22.6, 6.6)
    return dict(id=key, use='hotel', purpose='hall', stage='complete', grossArea=161,
                finish=FINISHES['house'].copy(), outline=rings(box(0, 0, 23, 7)),
                door=dict(inside=[11.5, .77], normal=[0, -1], along=[1, 0], heading=[0, 1]),
                walkable=rings(floor), zones=[dict(use='lobby', outline=rings(box(0, 0, 23, 7)))],
                furniture=[], goals=[[11.5, .77], [11.5, 4.3]],
                windowGoals=[[11.5, 6]], interiorDoors=[])


def schedule(room, camera=()):
    return compile_designs({}, {}, [room], camera)[room['id']]


class RecessTests(unittest.TestCase):
    def test_lobby_wings_are_walkable_and_do_not_block_the_window(self):
        source = wing()
        before = deepcopy(source)
        live = visit_layout(source, schedule(source))
        self.assertEqual(source, before)
        self.assertGreaterEqual(len(live['furniture']), 2)
        self.assertTrue(set(live['design']['items']) <= set(CORNERS['lodging']))
        reserved = reserve_aisles(source, Polygon(source['walkable'][0]))
        floor = Polygon(live['walkable'][0], live['walkable'][1:])
        self.assertTrue(floor.is_valid)
        self.assertTrue(floor.contains(LineString([[11.5, .77], [11.5, 6]])))
        for item, pad, stop in zip(live['furniture'], live['walkable'][1:], live['stops']):
            self.assertGreaterEqual(Polygon(item['ring']).distance(floor), RADIUS)
            self.assertGreater(Polygon(pad).distance(reserved), .49)
            self.assertTrue(floor.contains(Point(stop['at'])))
        for j, pad in enumerate(live['walkable'][1:]):
            for other in live['walkable'][j+2:]:
                self.assertGreater(Polygon(pad).distance(Polygon(other)), 1)

    def test_original_camera_veto_only_removes_conflicting_piece(self):
        room = wing()
        plan = schedule(room)['extension']
        at = list(Polygon(plan['furniture'][0]['ring']).centroid.coords[0])
        other = schedule(room, [dict(id=room['id'], at=at)])['extension']
        for key in ('furniture', 'holes', 'stops'):
            self.assertEqual(plan[key][1:], other[key])

    def test_small_slices_circulation_and_private_space_are_preserved(self):
        room = wing()
        for activity in ('bedroom', 'sleeping', 'circulation', 'hall'):
            room['zones'][0]['use'] = activity
            self.assertNotIn('extension', schedule(room))
        for purpose in ('place_of_worship', 'toilets'):
            plan = schedule({**wing(), 'use': purpose})
            self.assertNotIn('extension', plan)
            self.assertNotIn('inlay', plan)
        room['zones'] = [dict(use='lobby', outline=rings(box(0, 0, 12, 7)))]
        self.assertNotIn('extension', schedule(room))

    def test_runner_never_crosses_an_obstacle_or_a_portal(self):
        room = wing()
        runner = Polygon(entrance_inlay(room))
        self.assertGreater(runner.area, 8)
        room['interiorDoors'] = [[11.5, 5.7]]
        self.assertLess(Polygon(entrance_inlay(room)).area, runner.area)
        room['walkable'].append(rings(box(11, 2.5, 12, 3.1))[0])
        self.assertIsNone(entrance_inlay(room))

    def test_actual_sideboard_activities_vary_without_moving_any_piece(self):
        rooms = [wing(str(i)) for i in range(6)]
        for r in rooms:
            r.update(use='house', walkable=[], furniture=[
                dict(kind='cabinet', ring=[[1, 2], [2.38, 2], [2.38, 2.4], [1, 2.4]], height=.89)])
        original = deepcopy(rooms)
        designs = compile_designs({}, {}, rooms)
        self.assertEqual(rooms, original)
        self.assertEqual(designs, compile_designs({}, {}, list(reversed(rooms))))
        activities = {v['items'][0] for v in designs.values()}
        self.assertGreaterEqual(len(activities), 4)
        self.assertTrue(activities <= set(SIDEBOARDS['residence']))
        custom = dict(interiors=dict(buildings={'0': dict(furniture={'lobby': {'cabinet': 1}})}))
        self.assertEqual(compile_designs({}, custom, rooms)['0']['items'], ['cabinet'])
        rooms[0]['stage'] = 'finish'
        self.assertEqual(schedule(rooms[0])['items'], ['cabinet'])

    def test_sight_distinguishes_front_back_and_partition(self):
        room = wing()
        room['furniture'] = [dict(kind='sofa', ring=[[10, 3], [13, 3], [13, 4], [10, 4]], height=.78)]
        origins = np.asarray([[11.5, .77], [11.5, 6.23]])
        axes = np.asarray([[0., 1.], [0., -1.]])
        a, b = _sights(origins, axes, _landmarks(room))
        self.assertGreater(b, a)
        room['design'] = dict(turned=[0], items=['salon'])
        a, b = _sights(origins, axes, _landmarks(room))
        self.assertGreater(a, b)
        room['partitions'] = [rings(box(9, 2, 14, 2.1))[0]]
        self.assertEqual(_sights(origins, axes, _landmarks(room))[0], 0)
