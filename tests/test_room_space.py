"""The same floor, collision holes and paths must work for archive and fresh builds."""
from copy import deepcopy
from pathlib import Path
import subprocess
import sys
import unittest

from shapely.geometry import LineString, Point, Polygon, box

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from interiors import FINISHES, RADIUS, rings
from room_design import compile_designs
from room_space import visit_layout, route_mesh
from gallery_rooms import arrival_heading
from shapely.ops import unary_union


def hall():
    return dict(id='hall', stage='complete', purpose='shop', use='clothes', storey=3,
                outline=rings(box(0, 0, 40, 26)), finish=FINISHES['house'].copy(),
                door=dict(inside=[20, .7], at=[20, 0], along=[1, 0], normal=[0, -1], heading=[0, 1]),
                walkable=rings(box(.4, .4, 39.6, 25.6).difference(box(3.3, 7.4, 4.7, 11.6))),
                zones=[dict(use='sales', outline=rings(box(0, 0, 40, 26)))],
                furniture=[dict(kind='shelf', height=1.55, ring=rings(box(3.6, 7.7, 4.4, 11.3))[0],
                                access_point_m=[5, 9])],
                goals=[[19, 9], [12, 8]], windowGoals=[[20, 25]], interiorDoors=[[20, 13]])


def design(room, config=None, cameras=()):
    return compile_designs({}, config or {}, [room], cameras)['hall']


class RoomSpaceTest(unittest.TestCase):
    def test_live_guide_uses_the_presented_pose(self):
        subprocess.run(['node', str(Path(__file__).with_name('check_room_guide.mjs'))], check=True)

    def test_new_groups_keep_original_holes_aisle_goals_and_access(self):
        source = hall()
        frozen = deepcopy(source)
        plan = design(source)
        self.assertGreater(len(plan['extension']['furniture']), 3)
        live = visit_layout(source, plan)
        self.assertEqual(source, frozen)
        self.assertEqual(plan, design(source))
        self.assertEqual(len(live['design']['items']), len(live['furniture']))
        self.assertEqual(len(plan['items']), len(source['furniture']))
        rings_ = live['walkable']
        floor = Polygon(rings_[0], rings_[1:])
        self.assertTrue(floor.is_valid)
        self.assertFalse(floor.contains(Point(4, 9)))
        self.assertTrue(floor.contains(LineString([[20, .7], [20, 25]])))
        for p in [*live['goals'], [5, 9], *[s['at'] for s in live['stops']]]:
            self.assertTrue(floor.contains(Point(p)))
        for item in plan['extension']['furniture']:
            self.assertGreaterEqual(Polygon(item['ring']).distance(floor), RADIUS)

    def test_portal_mesh_covers_only_the_walkable_floor(self):
        holes = [rings(box(x, y, x+1, y+1))[0] for x in range(2, 19, 3) for y in range(2, 15, 3)]
        loops = rings(box(0, 0, 22, 18)) + holes
        mesh = route_mesh(loops)
        flat = [p for loop in loops for p in loop]
        self.assertEqual(len(mesh) % 3, 0)
        triangles = [Polygon([flat[j] for j in mesh[i:i+3]]) for i in range(0, len(mesh), 3)]
        self.assertTrue(unary_union(triangles).equals(Polygon(loops[0], holes)))
        self.assertIsNone(route_mesh(loops[:1]))

    def test_door_can_turn_away_from_a_close_obstacle(self):
        source = hall()
        source['walkable'] = rings(box(.5, .5, 39.5, 25.5).difference(box(19.65, 1.37, 20.38, 4.2)))
        original = deepcopy(source)
        x, y = source['door']['inside']
        dx, dy = arrival_heading(source)
        self.assertEqual(source, original)
        self.assertGreater(dy, 0)
        self.assertAlmostEqual(dx*dx+dy*dy, 1, places=5)
        path = LineString([(x, y), (x+1.4*dx, y+1.4*dy)])
        self.assertTrue(Polygon(source['walkable'][0], source['walkable'][1:]).covers(path))

    def test_skip_collision_with_archived_camera_and_keep_other_islands(self):
        source = hall()
        additions = design(source)['extension']['furniture']
        eye = Polygon(additions[0]['ring']).centroid
        revised = design(source, cameras=[dict(id='hall', at=list(eye.coords[0]))])
        self.assertEqual(revised['extension']['furniture'], additions[1:])
        new = visit_layout(source, revised)
        self.assertTrue(Polygon(new['walkable'][0], new['walkable'][1:]).contains(eye))

    def test_respect_authored_edited_quiet_small_and_partial_layouts(self):
        brief = dict(interiors=dict(buildings={'hall': dict(furniture={'sales': {'shelf': 1}})}))
        self.assertNotIn('extension', design(hall(), brief))
        for change in [dict(stage='finish'), dict(use='place_of_worship'),
                       dict(zones=[dict(use='sales', outline=rings(box(0, 0, 40, 3)))]),
                       dict(zones=[dict(use='sales', outline=rings(box(0, 0, 9, 9)))])]:
            self.assertNotIn('extension', design({**hall(), **change}))
        moved = hall()
        moved['furniture'][0].update(position_m=[4, 9], source_position_m=[4, 8])
        self.assertNotIn('extension', design(moved))
