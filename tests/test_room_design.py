from copy import deepcopy
from pathlib import Path
import sys
import unittest

from shapely.geometry import Point, box

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from interiors import FINISHES, furnish_rooms, plan_rooms, rings, role
from room_design import assign, compile_designs


def sample(key, use='house', stage='complete'):
    def prop(x, kind):
        return dict(kind=kind, height=.75, ring=rings(box(x, 2, x+1, 3))[0])
    return dict(id=key, stage=stage, purpose='home', use=use, grossArea=90, storey=3,
                finish=FINISHES['house'].copy(), door={'inside': [1, 1]}, windowGoals=[[8, 1]],
                zones=[dict(use='dining', outline=rings(box(0, 0, 10, 6)))],
                furniture=[prop(i, 'bistro') for i in range(1, 9, 2)])


class DesignTest(unittest.TestCase):
    def test_different_neighbours_fixed_source_and_independent_of_visit_order(self):
        rooms = [sample('floor-'+str(i)) for i in range(8)]
        frozen = deepcopy(rooms)
        design = compile_designs({}, {}, rooms)
        self.assertEqual(design, compile_designs({}, {}, list(reversed(rooms))))
        self.assertEqual(frozen, rooms)
        self.assertGreaterEqual(len({p['swatch'] for p in design.values()}), 4)
        self.assertGreaterEqual(len({p['theme'] for p in design.values()}), 3)
        for plan in design.values():
            self.assertEqual(plan['items'].count('supper'), 1)
            self.assertEqual(len(set(plan['items'])), 4)
        rooms[0]['furniture'].reverse()
        new = compile_designs({}, {}, rooms)
        self.assertEqual(new['floor-0']['items'], design['floor-0']['items'][::-1])

    def test_large_groups_respond_to_programme_and_private_zones(self):
        floor = sample('rooms')
        floor['zones'] = [dict(use='living', outline=rings(box(0, 0, 5, 6))),
                          dict(use='living', outline=rings(box(5, 0, 10, 6)))]
        for prop in floor['furniture']:
            prop.update(kind='lounge', height=.78)
        plan = compile_designs({}, {}, [floor])['rooms']
        self.assertIn('guestBed', plan['items'][2:])
        self.assertGreaterEqual(len(set(plan['items'])), 3)
        self.assertNotIn('guestBed', plan['items'][:2])
        for use, expected in [('clinic', 'waiting'), ('place_of_worship', 'settles')]:
            other = compile_designs({}, {}, [{**floor, 'use': use}])['rooms']
            self.assertEqual(set(other['items']), {expected})
        authored = dict(interiors=dict(buildings={'rooms': dict(furniture={'living': {'lounge': 4}})}))
        custom = compile_designs({}, authored, [floor])['rooms']
        self.assertTrue(set(custom['items']) <= {'reading', 'salon', 'daybed'})

    def test_wall_facing_sofa_turns_inside_the_same_footprint(self):
        room = sample('wall')
        room['walkable'] = rings(box(0, 0, 8, 5))
        # The positive local Y edge is against the wall, the back faces the aisle.
        room['furniture'] = [dict(kind='sofa', ring=[[3, 5], [5, 5], [5, 5.78], [3, 5.78]], height=.78)]
        frozen = deepcopy(room)
        plan = compile_designs({}, {}, [room])['wall']
        self.assertEqual(plan['turned'], [0])
        self.assertEqual(room, frozen)
        room['furniture'][0]['ring'] = [[3, 5.78], [5, 5.78], [5, 5], [3, 5]]
        self.assertNotIn('turned', compile_designs({}, {}, [room])['wall'])

    def test_counter_dressing_and_room_labels_follow_uses(self):
        cases = [('museum', 'exhibition', 'counter'), ('bank', 'reception', 'receptionDesk'),
                 ('bakery', 'pantry', 'pastries'), ('clothes', 'textiles', 'till')]
        for use, purpose, tag in cases:
            floor = sample('counter', use)
            for prop in floor['furniture']:
                prop['kind'] = 'counter'
            plan = compile_designs({}, {}, [floor])['counter']
            self.assertEqual((plan['use'], set(plan['items'])), (purpose, {tag}))

    def test_exhibition_and_stock_differ_on_old_shop_geometry(self):
        old = sample('one', use='museum')
        old['purpose'] = 'shop'
        old['zones'] = [dict(use='display', outline=rings(box(0, 0, 5, 6))),
                        dict(use='stock', outline=rings(box(5, 0, 10, 6)))]
        for item in old['furniture']:
            item['kind'] = 'shelf'
        scheme = compile_designs({}, {}, [old])['one']
        self.assertEqual(scheme['use'], 'exhibition')
        self.assertEqual(scheme['items'], ['cabinetArt', 'plinth', 'store', 'store'])
        self.assertEqual(scheme['lamp'], 'track')

    def test_respects_custom_finish_brief_and_unfinished_stages(self):
        custom, plain, early = sample('my'), sample('normal'), sample('frame', stage='shell')
        custom['finish']['accent'] = '#123456'
        custom['finish']['pattern'] = 'tatami'
        city = dict(interiors=dict(buildings={'my': dict(furniture={'dining': {'bistro': 4}})}))
        scheme = compile_designs({}, city, [custom, plain, early])
        self.assertEqual(scheme['my']['finish'], custom['finish'])
        self.assertFalse(set(scheme['my']['items']) & {'nook', 'lowTea', 'chaise', 'indoorGarden'})
        self.assertNotIn('frame', scheme)
        self.assertEqual(scheme['normal'], compile_designs({}, city, [custom, plain])['normal'])

    def test_silhouettes_change_across_rooms_with_the_same_purpose(self):
        for role, kind, height in [('work', 'workstation', .76), ('dining', 'bistro', .75),
                                   ('craft', 'shelf', 1.55), ('textiles', 'shelf', 1.55),
                                   ('exhibition', 'shelf', 1.55)]:
            room = sample(role)
            for item in room['furniture']:
                item.update(kind=kind, height=height)
            programmes = {tuple(assign(room, role, theme)) for theme in range(4)}
            self.assertGreaterEqual(len(programmes), 3, role)

    def test_identical_shells_can_place_seats_in_different_bays(self):
        floor = box(0, 0, 12, 14)
        door, window = Point(6, .6), Point(3, 13)
        walls, portals, rooms = plan_rooms(floor, door, [window], 'home', None)

        def try_layout(key, brief):
            targets = [door, window, *portals]
            props = furnish_rooms(floor, rooms, walls, door, targets, [window, *portals], brief, 'home', key)
            return next(item['footprint'].centroid.coords[0] for item in props if item['kind']=='bistro')

        self.assertGreater(len({try_layout(str(i), {}) for i in range(12)}), 2)
        self.assertEqual(try_layout('a', {}), try_layout('a', {}))
        brief = {'dining': {'bistro': 1}}
        self.assertEqual(try_layout('a', brief), try_layout('b', brief))

    def test_new_layouts_plan_by_use_and_keep_existing_access_checks(self):
        self.assertEqual(role('museum'), 'exhibition')
        self.assertEqual(role('guest_house'), 'lodging')
        self.assertEqual(role('bank'), 'reception')
        self.assertNotEqual(role('unclassified'), 'shop')
        floor = box(0, 0, 12, 14)
        entry, window = Point(6, .6), Point(3, 13)
        walls, portals, rooms = plan_rooms(floor, entry, [window], 'home', None)
        self.assertIn('dining', [area for area, _ in rooms])
        targets = [entry, window, *portals]
        items = furnish_rooms(floor, rooms, walls, entry, targets, [window,*portals], {}, 'home')
        self.assertEqual(sum(p['kind']=='bistro' for p in items), 1)
        self.assertTrue(any(p['kind']=='lounge' for p in items))
        self.assertTrue(all(item['footprint'].distance(p)>.5 for item in items
                            for p in [entry, window, *portals]))


if __name__ == '__main__':
    unittest.main()
