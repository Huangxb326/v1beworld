"""Rice benches on the Lao Chải hillside. The DEM and two road stubs locate the
plot. Paddy banks, access lanes, farmsteads and workers are an illustration."""
import base64
import math
import random

import numpy as np
from scipy.ndimage import gaussian_filter
from shapely import points, distance
from shapely.geometry import LineString, Point
from shapely.ops import unary_union

from settlement import Model


def populate_rice(scene):
    model = Model(scene)
    axis = np.linspace(-model.half, model.half, model.grid)
    x, y = np.meshgrid(axis, axis)
    sites = points(x, y)
    original = np.array(model.heights).reshape(x.shape) * .1
    lanes = [[(-37,79),(-30,67),(-34,57),(-51,47),(-72,39),(-82,30),(-80,23),
              (-67,17),(-38,11),(-13,6),(5,-2),(9,-9),(2,-14),(-24,-22),
              (-54,-25),(-75,-33),(-82,-44),(-78,-51),(-61,-55),(-28,-58),
              (2,-62),(34,-71),(73,-76),(105,-81)],
             [(47,93),(44,84),(31,74),(10,70),(-12,69),(-30,67)]]
    scene['lines']['path'] = lanes
    roads = unary_union([LineString(line) for line in lanes + scene['lines']['road']])
    houses = [(-39,65,9,5.6,-.22), (22,81,12,6.2,.18), (35,83,6,4.2,.32)]
    clearings = unary_union([Point(a,b).buffer(w*.69) for a,b,w,_,_ in houses])
    corridor = np.minimum(distance(sites, roads)-1.1, distance(sites, clearings))
    # On each tread the soil is level enough to hold irrigation water. Transition
    # back to the DEM at lanes and yards so the access route does not inherit steps.
    soft = gaussian_filter(original, 2.2)
    relief = 2.5*np.sin(x/33 + y/43) + 1.1*np.sin(x/18-y/31)
    level = (soft + relief) / 2.45
    phase = level % 1
    rise = np.clip((phase-.77)/.23, 0, 1)
    top = (np.floor(level) + .042*phase + .958*rise**2*(3-2*rise) + .4)*2.45
    blend = np.clip(corridor/4.8, 0, 1)
    blend = blend*blend*(3-2*blend)
    height = original + (top-original)*blend
    scene['height'] = base64.b64encode(np.maximum(0,np.rint(height*10)).astype('<u2').tobytes()).decode()
    # Ground material and geometry share the same phase. Leave a grassy bund
    # beyond the crop at both ends of the flat bench, continuous around the turn.
    crop = np.minimum(np.clip((phase-.045)/.064,0,1), np.clip((.755-phase)/.066,0,1))*blend
    scene['rice'] = {'crop':base64.b64encode(np.rint(crop*255).astype('u1').tobytes()).decode()}
    m = Model(scene)
    for i,(a,b,w,d,angle) in enumerate(houses):
        m.transform(a,b,m.ground(a,b),angle)
        m.house(-w/2,-d/2,w,d,3.2,1.7,'#a16a42',['#595e60','#954f39','#77736a'][i],1)
        for u in (-w*.42,0,w*.42):
            m.block(u-.08,-d/2-1.28,-.36,.16,.16,3.15,'#69472e')
        m.face('#8c7761',[(-w/2,-d/2-1.55,2.72),(w/2,-d/2-1.55,2.72),
                            (w/2,-d/2,3.15),(-w/2,-d/2,3.15)],True)
    rng=random.Random(579)
    m.transform(0,0,0,0)
    for a,b in [(-43,70),(-49,62),(44,85),(18,89),(-88,-44),(61,-78)]:
        for j in range(6):
            u,v=a+rng.uniform(-3,3),b+rng.uniform(-3,3)
            if roads.distance(Point(u,v))>1.7 and clearings.distance(Point(u,v))>.5:
                scene['trees'].append([round(u,2),round(v,2),'margin' if j%3 else 'wood',round(rng.uniform(.65,1.1),2)])
    # Put each small working group on one continuous, planted tread.
    for cx,cy in [(-22,-26),(18,17),(55,45),(-51,29)]:
        placed=[]
        for _ in range(120):
            a,b=cx+rng.uniform(-7,7),cy+rng.uniform(-4,4)
            j,i=[round((v+m.half)/(axis[1]-axis[0])) for v in (b,a)]
            if crop[j,i]<.94 or any(math.dist((a,b),p)<1.65 for p in placed): continue
            m.guest(a,b,m.ground(a,b),'worker',rng.uniform(-1.9,-.7))
            placed.append((a,b))
            if len(placed)==3:break
    scene['life']={'faces':m.faces,'colours':m.colours,'guests':m.guests}
    scene['architecture']=m.roofs
