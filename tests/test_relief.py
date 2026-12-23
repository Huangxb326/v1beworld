"""Geometric invariants for automatic landscape preparation."""
from pathlib import Path
import sys
import unittest

import numpy as np
from shapely.geometry import Point, box, LineString
from shapely.prepared import prep

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
from nature.relief import metres, bank_profile, cascades, coast_profile, edge_woods, margins


class ReliefTest(unittest.TestCase):
    def test_units_and_missing_data(self):
        self.assertEqual(metres('15.4 m'), 15.4)
        self.assertEqual(metres('32 ft'), 9.75)
        for s in ('up to 8', '12;14', '-7', 'inf', 0, None):
            self.assertIsNone(metres(s))

    def test_partial_woodland_only_closes_off_frame(self):
        cut = box(-10,-10,10,10)
        outer = [LineString([(-15,15),(-12,0),(1,2)]), LineString([(1,2),(12,3),(12,16)])]
        hole = LineString([(-1,5),(1,5),(1,7),(-1,7),(-1,5)])
        g = edge_woods(outer, [hole], cut)
        self.assertTrue(g.contains(Point(0,4)))
        self.assertFalse(g.contains(Point(0,6)))
        self.assertFalse(g.contains(Point(0,-1)))
        self.assertTrue(edge_woods([LineString([(-12,0),(0,5),(12,0)])], [], cut).is_empty)
        self.assertTrue(edge_woods([], [], cut).is_empty)

    def test_bank_is_continuous_and_other_waters_are_untouched(self):
        z = np.full((30, 60), 6.)
        wet = np.zeros_like(z, bool)
        wet[:, :10] = True
        z[wet] = 11.
        other = np.zeros_like(wet)
        other[:4, 19:21] = True
        z[other] = 2.
        self.assertTrue(bank_profile(z, wet, 1., 7., wet | other))
        self.assertTrue((z[wet] == 11.).all() and (z[other] == 2.).all())
        self.assertLess(abs(np.diff(z[12])).max(), .6)
        self.assertTrue((z[:, 34:] == 6).all())

    def test_strong_surveyed_drop_requires_corroboration(self):
        axis = np.arange(-85.,86.)
        x, y = np.meshgrid(axis, axis)
        wet = abs(y) <= 6.
        river = LineString([(-90.,0.), (90.,0.)])
        point = dict(x=0., y=0., width=8., drop=36., kind='waterfall')
        plain = 70-18*np.tanh((x-15)/18.)
        for routes, markers in [([], [point]), ([river], []), ([river], [dict(point, y=30.)]),
                                ([river], [dict(point, drop=1000)]), ([river.reverse()], [point])]:
            z = plain.copy()
            self.assertFalse(cascades(z, axis, wet, routes, markers))
            np.testing.assert_array_equal(z, plain)
        z = plain.copy()
        drops = cascades(z, axis, wet, [river], [point])
        self.assertEqual(len(drops), 1)
        self.assertAlmostEqual(z[85,80]-z[85,90], 36., delta=.6)
        np.testing.assert_array_equal(z[0], plain[0])
        self.assertTrue(np.isfinite(z).all())
        self.assertLess(np.diff(z[85,62:130]).max(), .06)

    def test_no_cliff_inferred_on_an_unmarked_coast(self):
        a = np.arange(-50.,51.)
        x,y = np.meshgrid(a,a)
        sea = x<-15
        z = np.where(sea, 0., 1.)
        start = z.copy()
        self.assertFalse(coast_profile(z,a,sea,x==0,np.zeros_like(sea),7))
        np.testing.assert_array_equal(z,start)
        self.assertTrue(coast_profile(z,a,sea,x==0,~sea,7))
        self.assertEqual(z[sea].max(), 0.)
        self.assertLess(z.max(), 6.)

    def test_illustrative_stones_are_deterministic_and_clear(self):
        a = np.arange(-50.,51.)
        x,y = np.meshgrid(a,a)
        wet = x < -5.
        ground = np.where(wet, 0., 1.)
        route = box(-10,-5,50,5)
        blocked = prep(route.union(box(-50,-50,-4,50)))
        params = ground, 1., np.full_like(x,5), wet, blocked, True
        rocks, brush = margins(*params)
        self.assertTrue(rocks)
        self.assertFalse(brush)
        self.assertEqual((rocks,brush),margins(*params))
        for x,y,r in rocks:
            self.assertGreater(Point(x,y).distance(route),r-.01)
            self.assertGreater(x-r,-5.)


if __name__ == '__main__':
    unittest.main()
