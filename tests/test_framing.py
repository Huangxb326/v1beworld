"""Compositions should follow the map when geometry moves or names change."""
from base64 import b64encode
from copy import deepcopy
import json
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from urllib.parse import unquote
from zipfile import ZipFile

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
from director import compile_director
from framing import Plot, basis, dot, support, vector
from reframe import Blocks
from review_cinema import pack_worlds, read_report, state_delta, timeline


def landscape():
    return {'meta': {'size': 300, 'grid': 81},
            'height': b64encode(bytes(81*81*2)).decode()}


def block(x, y, z=0., height=17., radius=6.):
    base = [[x+i*radius, y+j*radius, z] for i,j in ((1,1),(1,-1),(-1,-1),(-1,1))]
    top = [[a,b,z+height] for a,b,_ in base]
    faces = [[0,[base[i-1],base[i],top[i],top[i-1]]] for i in range(4)]
    return (faces+[[1,top]])*4


class FramingTest(unittest.TestCase):
    opening = dict(x=0.,y=0.,z=0.,yaw=-35.,pitch=32.,zoom=.8)

    def test_complementary_angles_retain_an_isolated_subject(self):
        scene = landscape()
        scene['life'] = {'faces': block(11,8)}
        before = deepcopy(scene)
        city = {'views':[{'id':'a','camera':dict(x=10,y=8,z=4)}]}
        shots = compile_director(scene,city,self.opening)['shots']
        self.assertEqual(scene,before)
        self.assertEqual(shots[0]['view'],'a')
        self.assertNotEqual(shots[0]['camera']['yaw'],shots[1]['camera']['yaw'])
        for shot in shots:
            cam = shot['camera']
            point = np.array([11,8,8.5])-vector(cam)
            right, up = basis(cam['yaw'],cam['pitch'])
            self.assertLess(abs(dot(point,right)*cam['zoom']), 90)
            self.assertLess(abs(dot(point,up)*cam['zoom']), 60)
        city['name'] = 'A completely different place'
        city['views'][0]['id'] = 'changed'
        self.assertEqual(compile_director(scene,city,self.opening)['shots'][0]['camera'],shots[0]['camera'])

    def test_water_anchor_moves_with_an_off_axis_basin(self):
        scene = landscape()
        wet = np.zeros((80,80), dtype='u1')
        wet[24:48,58:73] = 255
        for direction in [1, -1]:
            scene['wfrac'] = b64encode(wet[:,::direction].tobytes()).decode()
            plan = compile_director(scene,{},self.opening)
            self.assertGreater(plan['shots'][0]['camera']['x']*direction, 54)
            self.assertEqual(plan,json.loads(json.dumps(plan)))

    def test_occlusion_in_front_but_not_behind(self):
        heights = np.zeros((81,81))
        heights[36:44,46:49] = 50
        plot = Plot(landscape(),{},heights)
        points = np.array([[0,0,10.],[0,1,12.]])
        self.assertEqual(plot.sightlines(points,0,18),0.)
        self.assertEqual(plot.sightlines(points,180,18),1.)
        self.assertEqual(plot.sightlines(points,0,72),1.)

    def test_forest_clearance_uses_species_height_and_direction(self):
        scene = landscape()
        scene['trees'] = [[12,0,'grove',1.]]
        points = np.array([[0.,0.,.4]])
        plain = np.zeros((81,81))
        trees = Plot(scene,{'plants':{'grove':{'h':14.}}},plain)
        scrub = Plot(scene,{'plants':{'grove':{'like':'shrub'}}},plain)
        self.assertEqual(trees.sightlines(points,0,36),0.)
        self.assertEqual(trees.sightlines(points,180,36),1.)
        self.assertEqual(trees.sightlines(points,0,75),1.)
        self.assertEqual(scrub.sightlines(points,0,36),1.)

    def test_trail_clearance_follows_the_aim_and_preserves_the_atlas(self):
        for offset in (-41, 27):
            scene = landscape()
            scene['trees'] = [[offset+12, y,'wood',1.] for y in range(-30,31,6)]
            scene['lines'] = {'steps':[{'points':[[offset,-30],[offset,30]]}]}
            config = {'views':[dict(id='start',camera=dict(x=offset,y=0,z=0,yaw=0,pitch=36,zoom=2))]}
            original = deepcopy(config)
            first = compile_director(scene,config,self.opening)['shots'][0]
            self.assertEqual(config,original)
            self.assertEqual(first.get('anchor'),'path')
            self.assertGreater(first['camera']['pitch'],36)
            self.assertTrue(all(p[0]==offset for p in first['focus']))
            scene['lines'] = {'path':[[[offset+60,-30],[offset+60,30]]]}
            away = compile_director(scene,config,self.opening)['shots'][0]
            self.assertNotIn('anchor',away)
            self.assertEqual(away['camera']['pitch'],36)

    def test_mismatched_street_height_uses_ground_and_footprints(self):
        scene = {'meta':{'size':300}, 'terrain':{'grid':3,'heights':[80]*9},
                 'buildings':[{'id':'one','ring':[[-6,-4],[-6,4],[6,4],[6,-4]],'h':12}]}
        city = {'views':[{'id':'near','camera':dict(z=12)}]}
        shots = compile_director(scene,city,self.opening)['shots']
        self.assertTrue(all(s['camera']['z']>72 for s in shots))
        self.assertEqual(city['views'][0]['camera']['z'],12)

    def test_reject_cross_orientation_capture(self):
        frame = dict(shot='opening',contrast=30,network=0,viewport=[1000,700],pixels=[640,1280])
        with TemporaryDirectory() as folder:
            path = Path(folder)/'results.json'
            path.write_text(json.dumps([frame]))
            with self.assertRaisesRegex(ValueError,'aspect'):
                read_report(path.parent)
            frame['pixels'] = [1429,1000]
            path.write_text(json.dumps([frame]))
            self.assertEqual(read_report(path.parent)['opening'],frame)

    def test_focus_references_actual_vertices_at_each_angle(self):
        points = np.array([[x, y, x*x+.2*y] for x in range(-8, 8) for y in range(-5,5)], float)
        for yaw in (-78, 0, 42, 171):
            cam = dict(self.opening, yaw=yaw)
            outline = np.array(support(points, cam))
            self.assertLessEqual(len(outline), 12)
            self.assertTrue(all(p in points.round(3).tolist() for p in outline.tolist()))
            for axis in basis(yaw, cam['pitch']):
                self.assertAlmostEqual(max(dot(points,axis)),max(dot(outline,axis)))
                self.assertAlmostEqual(min(dot(points,axis)),min(dot(outline,axis)))

    def test_ignore_different_cameras_in_a_condition_comparison(self):
        opening = dict(season='summer',camera=self.opening)
        alternate = dict(season='winter',camera=dict(self.opening,zoom=2))
        self.assertIsNone(state_delta(Path('.'),{'opening':opening,'condition':alternate}))

    def test_portable_screening_keeps_local_links_and_omits_comparisons(self):
        with TemporaryDirectory() as name:
            path = Path(name)
            page = path/'An Island #2.html'
            page.write_text('offline world')
            cover = path/'cover.jpg'
            cover.write_bytes(b'cover')
            bundle = path/'local.zip'
            entry = dict(id=page.stem, history=['private capture'], notes=['review'])
            pack_worlds(bundle, [entry], 0, {page.stem.casefold():(page,cover)})
            with ZipFile(bundle) as archive:
                index = archive.read('index.html').decode('utf-8')
                self.assertNotIn('private capture', index)
                scene = Blocks(index).data('data')['entries'][0]
                self.assertEqual(archive.read(unquote(scene['src'])),b'offline world')
                self.assertEqual(archive.read(unquote(scene['thumb'])),b'cover')
                self.assertIn('LICENSE',archive.namelist())
                self.assertEqual(entry['history'],['private capture'])

    def test_motion_depends_on_shape_and_not_labels(self):
        scene = landscape()
        scene['life'] = {'faces':block(0,0,height=30,radius=1)}
        tower = compile_director(scene,{},self.opening)
        self.assertEqual(tower['shots'][0]['move']['kind'],'rise')
        renamed = compile_director(scene,{'name':'An arbitrary place'},self.opening)
        self.assertEqual(renamed,tower)
        scene['life'] = {'faces':block(0,0,height=9,radius=18)}
        house = compile_director(scene,{},self.opening)
        self.assertNotEqual(house['shots'][0]['move'],tower['shots'][0]['move'])
        for plan in [house,tower]:
            self.assertEqual(json.loads(json.dumps(plan,allow_nan=False)),plan)
            for s in plan['shots']:
                self.assertGreater(s['move']['seconds'],0)
                self.assertGreaterEqual(s['move']['zoom'],0)
                self.assertLessEqual(len(s['focus']),12)

    def test_check_complete_film_and_rejected_reprise(self):
        frames = {'establish':dict(cue=dict(kind='overview',step=0,shot=1))}
        cue = dict(kind='orbit',step=1,shot=0,seconds=5.)
        for name,position in [('sample-1-in',0),('arc',2.5),('sample-1-out',4.85)]:
            frames[name] = dict(cue=dict(cue,position=position))
        with TemporaryDirectory() as name:
            path = Path(name)
            result = path/'sequence.json'
            result.write_text(json.dumps(dict(count=3,comparison={'keep':False,'reason':'similar'})))
            self.assertEqual([n for n,_ in timeline(path,frames,require=True)],['establish','arc'])
            frames['sample-1-out']['cue']['position'] = 2.5
            with self.assertRaisesRegex(ValueError,'incomplete motion'):
                timeline(path,frames,require=True)
            result.write_text(json.dumps(dict(count=3,comparison={'keep':True})))
            with self.assertRaisesRegex(ValueError,'missing a film cue'):
                timeline(path,frames,require=True)

    @unittest.skipUnless(shutil.which('node'), 'Node is required to exercise the player')
    def test_player_math(self):
        subprocess.run(['node', str(Path(__file__).with_name('check_cinema.mjs'))],check=True)
