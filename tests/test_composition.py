"""Synthetic regression fixtures for automatic, location-independent shots."""
from base64 import b64encode
from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from composition import Scout, ROOF, OPEN
from director import compile_director
from framing import Plot, basis, dot, vector, WIDTHS, HEIGHTS
from plot_frame import PlotFrame


class SubjectTest(unittest.TestCase):
    first = dict(x=0., y=0., z=0., yaw=40., pitch=33., zoom=1.)

    def test_requested_location_after_rotation_and_slide(self):
        data = dict(lat=47., lon=11., rotation=67., size=300.)
        frame = PlotFrame(data)
        self.assertIsNone(frame.subject)
        for x, y in [(0., 0.), (-42., 129.), (14., 155.)]:
            lat, lon = frame.to_latlon(x, y)
            result = PlotFrame(dict(data, asked=dict(lat=lat, lon=lon)))
            self.assertEqual(result.subject, [x, y] if y < 150 else None)
            self.assertEqual(result.data, data)
        for bad in [[], {}, {'lon':11.,'lat':float('nan')}, {'lon':True,'lat':47.}]:
            self.assertIsNone(PlotFrame(dict(data, asked=bad)).subject)

    def assert_fits(self, shot, point):
        c = shot['camera']
        right, up = basis(c['yaw'], c['pitch'])
        rel = np.asarray(point)-vector(c)
        zoom = np.asarray(shot['crops'])
        self.assertTrue((zoom > 0).all())
        self.assertLess(max(abs(dot(rel, right))*zoom/WIDTHS), .5)
        self.assertLess(max(abs(dot(rel, up))*zoom/HEIGHTS), .5)

    def test_unlabelled_street_and_near_boundary(self):
        for xy in [[0.,0.], [126., -41.], [-125., 114.]]:
            sc = dict(meta=dict(size=300.,subject=xy), buildings=[],
                      roads=[[[[-140,-10],[140,-10],[140,10],[-140,10]]]])
            before = deepcopy(sc)
            plan = compile_director(sc, {}, self.first)
            self.assertEqual(sc, before)
            json.dumps(plan, allow_nan=False)
            self.assertEqual(plan, compile_director(sc, {'name':'Elsewhere'}, self.first))
            self.assert_fits(plan['shots'][0], [*xy, 0.])
            a, b = plan['shots']
            self.assertNotEqual(a['camera']['yaw'], b['camera']['yaw'])

    def test_courtyard_and_tall_foreground(self):
        building = dict(ring=[[10,-42],[38,-42],[38,42],[10,42]],
                        holes=[[[17,-5],[30,-5],[30,5],[17,5]]], h=82)
        sc = dict(meta=dict(size=300.,subject=[0,0]), buildings=[building])
        scout = Scout(Plot(sc, {}, np.zeros((61,61))), [0,0])
        self.assertEqual(scout.material[scout.index(23,0)], OPEN)
        self.assertEqual(scout.material[scout.index(12,0)], ROOF)
        c = scout.compose()[0]['camera']
        self.assertLess(np.cos(np.deg2rad(c['yaw'])), .40)

    def test_projected_drop_and_authored_sequence(self):
        z = np.repeat(np.linspace(0., 105., 81)[:,None], 81, axis=1)
        wet = np.zeros((80,80), dtype='u1')
        wet[:30,35:45] = 255
        sc = dict(meta=dict(size=300.,grid=81,subject=[1,6]),
                  height=b64encode((z*10).astype('<u2').tobytes()).decode(),
                  wfrac=b64encode(wet.tobytes()).decode(),
                  points=[dict(kind='waterfall', x=1., y=6.)])
        for s in compile_director(sc, {}, self.first)['shots']:
            self.assertEqual(s['anchor'], 'cascade')
            for p in s['focus']:
                self.assert_fits(s, p)
        views = [dict(id=name,camera=dict(x=x)) for name,x in [('a', -33.), ('b', 54.)]]
        shots = compile_director(sc, dict(views=views), self.first)['shots']
        self.assertEqual([s['view'] for s in shots], ['a','b'])


if __name__ == '__main__':
    unittest.main()
