"""Ishitera, facing the tea fields. Parcels traced from GSI's seamless aerial layer.
The rows, small bench cuts, farm fittings and people are illustrative."""
import base64
import math
import random

import numpy as np
from shapely.geometry import LineString, Polygon, Point, box
import shapely
from scipy.ndimage import gaussian_filter
from shapely.ops import unary_union, linemerge
from settlement import Model

# Vertices in the 714 px reference crop, north up. Bearings describe the planting,
# not a surveyed centreline. Boundaries at the plot edge continue beyond it.
FIELDS = [
 (68,[(82,-8),(116,-8),(127,55),(107,72)]),
 (87,[(117,-9),(208,-8),(216,42),(146,88),(135,83)]),
 (22,[(215,-8),(321,-8),(318,15),(227,49)]),
 (-15,[(150,98),(228,59),(236,146),(219,186),(195,164)]),
 (27,[(236,55),(326,15),(355,23),(360,-8),(425,-8),(433,58),(421,91),(343,124),(248,146)]),
 (23,[(464,1),(648,-8),(688,2),(509,69),(453,85)]),
 (6,[(518,76),(711,2),(723,4),(725,83),(667,85)]),
 (75,[(455,108),(477,95),(564,91),(598,125),(627,205),(618,244),(569,301),(534,371),(519,364),(523,213),(490,153)]),
 (74,[(579,92),(701,92),(718,110),(718,197),(640,230),(620,157)]),
 (35,[(143,177),(200,199),(202,232),(175,264),(144,270),(128,253),(122,234)]),
 (-13,[(85,286),(122,252),(146,286),(174,285),(214,263),(207,313),(208,337),(163,334),(112,322)]),
 (6,[(224,225),(249,150),(323,140),(309,199),(285,292),(258,301),(221,304)]),
 (-13,[(339,144),(422,122),(454,135),(470,171),(454,199),(425,237),(347,249),(325,207)]),
 (65,[(421,256),(474,199),(491,212),(507,270),(507,351),(494,393),(472,395),(439,339),(416,318)]),
 (31,[(80,311),(164,344),(215,352),(197,375),(150,383),(75,351)]),
 (87,[(82,374),(143,390),(144,464),(115,457),(80,437),(66,407)]),
 (78,[(154,387),(206,380),(218,437),(241,495),(242,568),(224,602),(157,579)]),
 (40,[(217,387),(252,333),(295,310),(373,344),(396,354),(314,406),(251,476)]),
 (64,[(258,486),(321,410),(402,363),(424,376),(414,426),(365,450),(302,477),(291,545),(251,602)]),
 (29,[(309,477),(383,442),(403,498),(389,530),(308,549)]),
 (20,[(397,444),(433,447),(460,493),(448,511),(410,520)]),
 (53,[(440,446),(479,458),(509,487),(493,504),(466,504)]),
 (64,[(251,610),(300,558),(365,550),(338,587),(314,640),(272,646),(251,630)]),
 (67,[(323,642),(346,592),(390,547),(398,569),(384,613),(371,681),(350,677)]),
 (37,[(467,425),(510,394),(581,303),(629,276),(654,357),(634,420),(572,474),(533,485),(506,457)]),
 (52,[(548,488),(630,427),(652,365),(653,465),(620,510),(562,540)]),
 (79,[(657,474),(671,394),(657,359),(711,328),(723,323),(726,443),(685,476)]),
 (21,[(584,543),(644,512),(686,484),(728,454),(726,538),(671,571)]),
 (59,[(605,715),(625,651),(659,588),(676,581),(697,708)]),
 (91,[(699,708),(685,589),(724,557),(729,720)])]

def xy(p):
    return ((p[0]-357)*.327,(357-p[1])*.327)

def contour_runs(values, axis, level):
    """Join sub-cell crossings of a height contour into continuous planting lines."""
    below=values<level
    cross=(below[:-1,:-1]!=below[1:,:-1])|(below[:-1,:-1]!=below[:-1,1:])|(below[:-1,:-1]!=below[1:,1:])
    segments=[]
    for j,i in zip(*np.nonzero(cross)):
        corners=[(j,i),(j,i+1),(j+1,i+1),(j+1,i)]
        hits=[]
        for a,b in zip(corners,corners[1:]+corners[:1]):
            if below[a]==below[b]:continue
            t=(level-values[a])/(values[b]-values[a])
            hits.append((round(axis[a[1]]+t*(axis[b[1]]-axis[a[1]]),5),
                         round(axis[a[0]]+t*(axis[b[0]]-axis[a[0]]),5)))
        segments.extend((a,b) for a,b in zip(hits[::2],hits[1::2]) if a!=b)
    if not segments:return []
    merged=linemerge(segments)
    return list(getattr(merged,'geoms',[merged]))


def planted_shelves(scene, model, parcels, excluded):
    # Continuous steps cross several fields. Their edges bend around the DEM's
    # spurs and hollows; farm roads keep the smoother original gradients.
    n=model.grid;axis=np.linspace(-model.half,model.half,n)
    xx,yy=np.meshgrid(axis,axis)
    original=np.array(model.heights).reshape(n,n)*.1
    folded=gaussian_filter(original,2.1)
    drainage=.018*xx-.014*yy
    contour=folded-drainage
    step=5.4
    phase=contour/step+.32
    f=phase%1
    rise=np.clip((f-.815)/.185,0.,1.)
    profile=np.floor(phase)+.09*f+.91*rise*rise*(3.-2.*rise)
    tier=(profile-.32+.40)*step+drainage
    sites=shapely.points(xx,yy)
    estate=unary_union(parcels)
    feather=np.clip(1-shapely.distance(sites,estate)/10,0,1)
    ramp=np.clip(shapely.distance(sites,excluded)/3.8,0,1)
    weight=feather*ramp*ramp*(3-2*ramp)
    result=original+(tier-original)*weight
    scene['height']=base64.b64encode(np.maximum(0,np.rint(result*10)).astype('<u2').tobytes()).decode()
    rows=[];work=[]
    usable=estate.buffer(-.68)
    for level in range(math.floor(phase.min()),math.ceil(phase.max())):
        # Leave the outer grass lip open. The tea occupies the tread, not the riser.
        for j,fraction in enumerate((.10,.235,.37,.505,.64,.755)):
            paths=contour_runs(contour,axis,(level+fraction-.32)*step)
            for path in paths:
                for part in lines_only(path.intersection(usable)):
                    if part.length<3.2:continue
                    line=part.simplify(.13)
                    count=math.ceil(line.length/1.85)
                    pts=[list(map(lambda v:round(v,2),line.interpolate(k/count,normalized=True).coords[0])) for k in range(count+1)]
                    # Narrow the crown where contour spacing tightens on a steep spur.
                    points=[]
                    for x,y in pts:
                        i=np.clip(round((x+model.half)/(axis[1]-axis[0])),1,n-2)
                        k=np.clip(round((y+model.half)/(axis[1]-axis[0])),1,n-2)
                        slope=math.hypot(contour[k,i+1]-contour[k,i-1],contour[k+1,i]-contour[k-1,i])/(2*(axis[1]-axis[0]))
                        points.append([x,y,round(np.clip(.30/max(.12,slope),.37,1.08),2)])
                    rows.append([(level+int(line.centroid.x/36))%5,points])
                    if j==2 and line.length>17:work.append(pts[2:-2])
    return rows,work


def lines_only(geom):
    if geom.geom_type=='LineString':yield geom
    elif hasattr(geom,'geoms'):
        for item in geom.geoms:yield from lines_only(item)


def populate_tea(scene):
    rng=random.Random(89773)
    m=Model(scene);square=box(-m.half+.35,-m.half+.35,m.half-.35,m.half-.35)
    lanes=[LineString([p[:2] for p in l]).buffer(2.55 if k=='road' else 1.55)
           for k in ('path','road') for l in scene['lines'].get(k,[]) if len(l)>1]
    for ring in scene['buildings']:lanes.append(Polygon(ring).buffer(2))
    excluded=unary_union(lanes)
    original=m
    parcels=[]
    for angle,outline in FIELDS:
        field=Polygon([xy(p) for p in outline]).buffer(2.1).intersection(square).difference(excluded)
        if not field.is_empty:parcels.append(field)
    rows,candidates=planted_shelves(scene,m,parcels,excluded)
    # Put crews on separate benches, well away from the terrace faces.
    work=[]
    for target in [(-52,-48),(14,24),(58,58)]:
        if candidates:
            route=min(candidates,key=lambda line:LineString(line).centroid.distance(Point(*target)))
            candidates.remove(route);work.append(route)
    m=Model(scene)
    for ring in scene['buildings']:
        p=Polygon(ring);x,y=p.centroid.coords[0];edge=max(zip(ring,ring[1:]+ring[:1]),key=lambda pair:math.dist(*pair))
        ang=math.atan2(edge[1][1]-edge[0][1],edge[1][0]-edge[0][0])
        m.transform(x,y,m.ground(x,y),ang);m.house(-6.4,-2.8,12.8,5.6,3.1,1.25,'#e3d3a6','#576771',1)
    # Low stone retaining faces step down to the farm lanes. Only face the
    # downhill side, and bury the footing in the undisturbed ground.
    m.transform(0,0,0,0)
    for outline in [[(220,316),(249,308),(278,299),(302,297),(329,306),(352,318),(382,332)],
                    [(420,342),(434,364),(442,385),(451,406),(469,429),(496,445)],
                    [(251,147),(278,139),(315,132),(355,124),(399,111)]]:
        bank=LineString([xy(p) for p in outline]);last=None
        for j in range(math.ceil(bank.length)+1):
            t=min(j,bank.length);p=bank.interpolate(t)
            a=bank.interpolate(max(0,t-.4));b=bank.interpolate(min(bank.length,t+.4))
            d=a.distance(b);nx,ny=(a.y-b.y)/d,(b.x-a.x)/d
            if original.ground(p.x+nx,p.y+ny)<original.ground(p.x-nx,p.y-ny):nx,ny=-nx,-ny
            z=m.ground(p.x,p.y);cap=z+.78*min(1,(.25+min(t,bank.length-t))/2.5)
            row=[(p.x,p.y,z-.22),(p.x+.2*nx,p.y+.2*ny,cap),(p.x+.75*nx,p.y+.75*ny,max(cap-.07,m.ground(p.x+.75*nx,p.y+.75*ny)))]
            if last:
                for k,col in enumerate(['#93886c','#afa386']):
                    m.face(col,[last[k],row[k],row[k+1],last[k+1]])
            last=row
    # A weathered red field shed with a dark open loading bay and stacked crates.
    x,y=xy((397,327));m.transform(x,y,m.ground(x,y),-.34)
    m.block(-3.9,-2.0,-.65,7.8,4.,.85,'#aa9981')
    for u in [-3.7,3.55]:m.block(u,-1.84,.18,.16,3.7,2.65,'#974b42')
    m.block(-3.7,1.68,.18,7.4,.17,2.65,'#984d45')
    for u,w in [(-3.7,2.15),(1.2,2.5)]:m.block(u,-1.9,.18,w,.18,2.65,'#ab534b')
    for j in range(33):
        u=-3.66+j*.218
        if u<-1.53 or u>1.21:m.block(u,-1.94,.2,.035,.06,2.53,'#c07160')
    for end in [-3.72,3.72]:m.face('#b26452',[(end,-1.85,2.8),(end,0,4.03),(end,1.85,2.8)])
    for v in (-2.24,2.24):
        m.face('#535f63',[(-4.1,v,2.73),(4.1,v,2.73),(4.1,0,4.03),(-4.1,0,4.03)],True)
    for j in range(6):
        u=-.84+j%3*.64;v=.38+j//3*.49
        m.block(u,v,.21,.58,.4,.35,'#c78a50','#94a54e')
        m.block(u-.02,v-.02,.47,.62,.045,.055,'#e9c9a1')
    all_fields=unary_union(parcels)
    for outline in [[(2,3),(86,0),(129,103),(125,196),(69,262),(0,239)],
                    [(394,621),(433,536),(521,562),(599,625),(567,707),(419,708)],
                    [(599,284),(705,202),(711,257),(645,317),(550,406)],
                    [(6,463),(72,451),(104,544),(68,596),(0,633)]]:
        wood=Polygon([xy(p) for p in outline]).intersection(square);bounds=wood.bounds
        for _ in range(round(wood.area/26)):
            x=rng.uniform(bounds[0],bounds[2]);y=rng.uniform(bounds[1],bounds[3]);pt=Point(x,y)
            if wood.contains(pt) and not excluded.contains(pt) and all_fields.distance(pt)>1:
                scene['trees'].append([round(x,2),round(y,2),'margin' if rng.random()<.45 else 'wood',round(rng.uniform(.74,1.14),2)])
    fans=[]
    for p in [(389,345),(245,629),(523,194),(221,177),(604,425),(322,34)]:
        x,y=xy(p);z=m.ground(x,y);m.transform(x,y,z,0);m.block(-.23,-.23,-.18,.46,.46,.49,'#b2ab94');m.block(-.074,-.074,.22,.148,.148,5.9,'#80989b')
        m.block(-.21,-.28,5.91,.42,.57,.37,'#abc2bc');fans.append([round(x,2),round(y,2),round(z+6.1,2)])
    m.colours+=['#438a36','#6ca23b','#397a45','#8bb43f','#499746']
    scene['tea']={'rows':rows,'work':work,'fans':fans,'first':len(m.colours)-5}
    scene['life']={'faces':m.faces,'colours':m.colours,'guests':m.guests};scene['architecture']=m.roofs
