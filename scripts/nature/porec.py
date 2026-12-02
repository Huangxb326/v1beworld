"""Illustrate the mapped limestone waterfront and tiled roofs of Poreč."""
import json
import math
import random
from pathlib import Path
from shapely.geometry import LineString, Polygon, Point, box
from shapely.ops import split, triangulate, unary_union
from settlement import Model

WALLS = ['#f3e3cc','#f5ecd8','#efd2aa','#dbb59b','#f2d8bc','#e7dacf']
TILES = ['#cb6746','#c55438','#dc7951','#b45339','#e18a60','#c57353']

def surfaces(model, polygon, elevation, colour, roof=False):
    if polygon.is_empty or polygon.area < .08:
        return
    for tri in triangulate(polygon):
        if polygon.covers(tri):
            model.face(colour, [(x,y,elevation(x,y)) for x,y in list(tri.exterior.coords)[:3]], roof)

def draw_house(m, poly, tags, rng):
    ring = list(poly.exterior.coords)
    if poly.area < 6: return
    rect = list(poly.minimum_rotated_rectangle.exterior.coords)
    edges = [(b[0]-a[0],b[1]-a[1]) for a,b in zip(rect,rect[1:])]
    dx,dy = max(edges,key=lambda e:math.hypot(*e))
    length=math.hypot(dx,dy); dx,dy=dx/length,dy/length
    cx,cy=poly.centroid.coords[0]
    span=max(.5,poly.area/length)
    levels = tags.get('building:levels','')
    floors = min(5,max(1,int(levels))) if levels.isdigit() else rng.choice([2,2,3,3])
    stone=rng.choice(WALLS); tile=rng.choice(TILES)
    base=min(m.ground(x,y) for x,y in ring); eave=base+floors*2.85
    tower=tags.get('tower:type')=='bell_tower' or tags.get('building')=='bell_tower'
    if tower: eave=base+(32 if poly.area>40 else 18)
    glass=rng.choice(['#546e70','#4e6964','#4c666c'])
    timber=rng.choice(['#45695d','#557970','#626f59','#675e50'])
    door_face=max(range(len(ring)-1),key=lambda i: math.dist(ring[i],ring[i+1]))
    for side,((x,y),(a,b)) in enumerate(zip(ring,ring[1:])):
        m.face(stone,[(x,y,base-.3),(a,b,base-.3),(a,b,eave),(x,y,eave)])
        dist=math.hypot(a-x,b-y)
        if dist<1.7:continue
        ux,uy=(a-x)/dist,(b-y)/dist
        sign=1 if poly.exterior.is_ccw else -1
        def panel(start,end,z0,z1,colour,offset):
            def pt(v,z):return (x+v*ux+sign*offset*uy,y+v*uy-sign*offset*ux,z)
            m.face(colour,[pt(start,z0),pt(end,z0),pt(end,z1),pt(start,z1)])
        def ledge(lo,hi,z,projection):
            def at(v,h,off):return (x+v*ux+sign*off*uy,y+v*uy-sign*off*ux,h)
            front=[at(lo,z,projection),at(hi,z,projection)]
            m.face('#c2ae93',[at(lo,z-.20,projection),at(hi,z-.20,projection),front[1],front[0]])
            m.face('#e9dbbd',[at(lo,z,.09),at(hi,z,.09),front[1],front[0]])
        panel(0,dist,eave-.26,eave-.07,'#cbb897',.08)
        panel(0,dist,eave-.065,eave+.025,'#ead9bc',.16)
        bays=max(1,round(dist/(2.55 if tower else rng.uniform(3.1,4.0))))
        for k in range(bays):
            mid=(k+.5)*dist/bays
            if tower:
                panel(mid-.46,mid+.46,eave-5.9,eave-2.1,'#494d48',.07)
                continue
            w=min(.69,dist/bays*.22)
            pavement=m.ground(x+ux*mid,y+uy*mid)
            for j in range(floors):
                z=base+.87+j*2.85
                if side==door_face and k==bays//2 and j==0:
                    bottom=max(base,pavement)+.02
                    if bottom+2.35<eave:
                        panel(mid-1.06,mid+1.06,bottom,bottom+2.49,'#d4c4a7',.07)
                        panel(mid-.92,mid+.92,bottom,bottom+2.35,'#77523c',.12)
                        ledge(mid-1.04,mid+1.04,bottom+.13,.40)
                elif z+1.6>pavement+.35:
                    panel(mid-w,mid+w,z,z+1.55,glass,.08)
                    panel(mid-w-.10,mid+w+.10,z-.10,z+.025,'#e9dbbd',.18)
                    if j==1 and side==door_face and k==bays//2 and dist>6 and floors>1:
                        ledge(mid-1.17,mid+1.17,z-.49,.78)
                        panel(mid-1.16,mid+1.16,z+.22,z+.29,'#434e49',.76)
                        for rail in range(8):
                            u=mid-1.13+rail*.32
                            panel(u,u+.041,z-.48,z+.24,'#434e49',.75)
                    if dist>3.25 and j>0:
                        panel(mid-w-.44,mid-w-.05,z+.05,z+1.49,timber,.10)
                        panel(mid+w+.05,mid+w+.44,z+.05,z+1.49,timber,.10)
    if tower:
        for a,b in zip(ring,ring[1:]):m.face('#8a7765',[(*a,eave),(*b,eave),(cx,cy,eave+span*1.25)],True)
        return
    def height(x,y):return eave+max(0,span*.5-abs(-(x-cx)*dy+(y-cy)*dx))*.52
    ridgeline=LineString([(cx-2*length*dx,cy-2*length*dy),(cx+2*length*dx,cy+2*length*dy)])
    for part in split(poly,ridgeline).geoms:surfaces(m,part,height,tile,True)
    if poly.area>42 and rng.random()<.68:
        q=poly.representative_point()
        if q.distance(poly.boundary)>1.4:
            h=height(q.x,q.y)
            m.block(q.x-.38,q.y-.36,h-.55,.76,.72,1.65,'#d3bf9e')
            m.block(q.x-.47,q.y-.44,h+1.10,.94,.88,.16,'#95573d')
            m.block(q.x-.23,q.y-.23,h+1.26,.46,.46,.19,'#784e3b','#524b42')
    for a,b in zip(ring,ring[1:]):
        # Connect the gable ends to the two pitches.
        segment=LineString([a,b])
        for piece in split(segment,ridgeline).geoms if segment.crosses(ridgeline) else [segment]:
            q,r=list(piece.coords)[0],list(piece.coords)[-1]
            if max(height(*q),height(*r))>eave+.05:
                m.face(stone,[(*q,eave),(*r,eave),(*r,height(*r)),(*q,height(*q))])

def tied_boat(m,x,y,angle,scale,cabin):
    """Small launches tied to the two mapped island jetties, bows to the dock."""
    m.transform(x,y,.12,angle)
    hull=[(-2.75,-.77),(-.9,-1.01),(1.42,-.91),(2.95,0),(1.42,.91),(-.9,1.01),(-2.75,.77)]
    outer=[(u*scale,v*scale) for u,v in hull]
    for a,b in zip(outer,outer[1:]+outer[:1]):
        m.face('#eae6d8',[(a[0]*.90,a[1]*.78,0),(b[0]*.90,b[1]*.78,0),(*b,.78),(*a,.78)])
    m.face('#eee4cd',[(*q,.79) for q in outer])
    m.face('#b38763',[(a*scale*.85,b*scale*.76,.80) for a,b in hull])
    for a,b in zip(outer,outer[1:]+outer[:1]):
        m.face(cabin,[(*a,.50),(*b,.50),(*b,.61),(*a,.61)])
    if cabin in ['#405e81','#4f7883']:
        m.block(-.90*scale,-.60*scale,.80,1.55*scale,1.20*scale,.72,'#e4d2b4')
        for side in [-1,1]:
            v=side*(.60*scale+.012)
            m.face('#4d6870',[(-.76*scale,v,.96),(.49*scale,v,.96),(.49*scale,v,1.41),(-.76*scale,v,1.41)])
        m.block(-1.01*scale,-.70*scale,1.52,1.80*scale,1.40*scale,.12,cabin)
    else:
        for seat in [-1.6,-.38,.94]:
            m.block(seat*scale,-.67*scale,.80,.28*scale,1.34*scale,.17,'#926a49')
    m.block(-2.73*scale,-.18,.56,.41,.36,.59,'#555b57')
    tip=2.95*scale
    m.face('#85745d',[(tip,-.035,.78),(tip+.95,-.15,.65),(tip+.95,-.085,.65),(tip,.035,.78)])
    m.face('#85745d',[(tip+.95,-.15,.65),(tip+2.0,-.30,1.41),(tip+2.0,-.23,1.41),(tip+.95,-.085,.65)])
    m.transform(0,0,0,0)

def parts(geometry, kind):
    if geometry.is_empty:
        return
    if geometry.geom_type == kind:
        yield geometry
    else:
        for child in getattr(geometry,'geoms',()):
            yield from parts(child,kind)


def shore_rock(m,x,y,z,r,angle,rng):
    count=rng.randrange(5,8)
    outline=[]
    for i in range(count):
        t=math.tau*i/count
        u,v=math.cos(t)*r*rng.uniform(.80,1.12),math.sin(t)*r*.67
        outline.append((u*math.cos(angle)-v*math.sin(angle),v*math.cos(angle)+u*math.sin(angle)))
    h=r*rng.uniform(.14,.34)
    foot=[(x+u,y+v,z-r*.43) for u,v in outline]
    crown=[(x+.13*r+.74*u,y+.66*v,z+h+.13*v+.035*u) for u,v in outline]
    for i in range(count):
        j=(i+1)%count
        m.face('#aaa696',[foot[i],foot[j],crown[j],crown[i]])
    m.face(rng.choice(['#c8c3a9','#c0baa5','#d5cfb9']),crown)


def coast_edge(m,line,protected,rng):
    # OSM coastlines travel with the water on the right. Follow the mapped bends.
    n=max(1,math.ceil(line.length/2.8))
    stations=[]
    for i in range(n+1):
        d=i*line.length/n
        p=line.interpolate(d);before=line.interpolate(max(0,d-.60));after=line.interpolate(min(line.length,d+.60))
        dx,dy=after.x-before.x,after.y-before.y
        length=math.hypot(dx,dy) or 1;nx,ny=dy/length,-dx/length
        z=max(1.05,m.ground(p.x-nx*1.8,p.y-ny*1.8)+.12)
        stations.append((p.x,p.y,nx,ny,z))
    for i,(a,b) in enumerate(zip(stations,stations[1:])):
        x,y,nx,ny,z=a
        if x>48 and y>86:
            def point(row,off,h):
                X,Y,N,M,Z=row
                return (X+N*off,Y+M*off,h)
            m.face('#b3a388',[point(a,.90,-.7),point(b,.90,-.7),point(b,.90,b[4]),point(a,.90,z)])
            m.face('#dfceaa',[point(a,1.02,z+.08),point(b,1.02,b[4]+.08),point(b,-.80,b[4]+.08),point(a,-.80,z+.08)])
            if i%11==5 and not protected.contains(Point(x,y)):
                m.block(x-.21,y-.21,z+.08,.42,.42,.46,'#555b55')
                m.block(x-.30,y-.23,z+.54,.60,.46,.12,'#424b49')
        elif i%2==0 and not protected.contains(Point(x,y)):
            amount=math.sin(x*.045+y*.028)+.54*math.sin(y*.105-x*.033)
            if amount<-.20:continue
            for j in range(rng.randint(2,5)):
                off=rng.uniform(-1.6,3.3);slide=rng.uniform(-2.3,2.3)
                xx,yy=x+nx*off-ny*slide,y+ny*off+nx*slide
                h=max(-.10,m.ground(xx,yy)*.60-.16)
                shore_rock(m,xx,yy,h,rng.uniform(.42,1.48),math.atan2(-nx,ny),rng)


def harbour_plan(m,elements,project,bounds):
    buildings=[]; coast=[]; docks=[]; paving={'road':[],'lane':[],'square':[]}
    widths={'service':3.6,'residential':4.9,'unclassified':5.3,'pedestrian':3.2,'footway':1.7,
            'path':1.35,'living_street':4.0,'cycleway':2.1,'steps':1.5,'track':2.6}
    for e in elements:
        tags=e['tags'];pts=project(e)
        if len(pts)<2:continue
        closed=len(pts)>3 and pts[0]==pts[-1]
        ln=LineString(pts)
        if not bounds.intersects(ln.envelope):continue
        if tags.get('building') and closed:
            buildings.append(Polygon(pts).buffer(0).intersection(bounds))
        if tags.get('natural')=='coastline':
            coast.extend(parts(ln.intersection(bounds),'LineString'))
        if tags.get('man_made') in ('pier','breakwater'):
            docks.append((Polygon(pts).buffer(0) if closed else ln).buffer(3.0))
        hw=tags.get('highway')
        if hw not in widths or tags.get('tunnel','no')!='no' or tags.get('indoor')=='yes':continue
        if closed and tags.get('area')=='yes':
            paving['square'].append(Polygon(pts).buffer(0).intersection(bounds))
        else:
            try: width=float(tags.get('width',widths[hw]))
            except ValueError:width=widths[hw]
            paving['road' if hw in ('residential','unclassified','service') else 'lane'].append(ln.buffer(min(9,max(1,width))*.5,quad_segs=3).intersection(bounds))
    footprints=unary_union(buildings)
    mapped={}
    for kind,shapes in paving.items():
        area=unary_union(shapes).difference(footprints)
        mapped[kind]=[[[[round(x,2),round(y,2)] for x,y in r.coords] for r in [poly.exterior,*poly.interiors]]
                      for poly in parts(area,'Polygon') if poly.area>.1]
    m.scene['paving']=mapped
    clear=unary_union([footprints.buffer(2.2),*docks,*paving['road'],*paving['lane'],*paving['square']])
    m.scene['trees']=[t for t in m.scene['trees'] if not clear.contains(Point(t[0],t[1]))]
    for i,ln in enumerate(coast):
        coast_edge(m,ln,clear,random.Random(i+879))


def finish_pier(m,part,stone,rng):
    rect=list(part.minimum_rotated_rectangle.exterior.coords)
    a,b=max(zip(rect,rect[1:]),key=lambda pair:math.dist(*pair))
    angle=math.atan2(b[1]-a[1],b[0]-a[0])
    length=math.dist(a,b);w=part.area/length
    p=part.representative_point();ux,uy=math.cos(angle),math.sin(angle)
    # Each piece follows the actual perimeter, including the outer harbour arms.
    if stone:
        for a,b in zip(part.exterior.coords,list(part.exterior.coords)[1:]):
            dx,dy=b[0]-a[0],b[1]-a[1];d=math.hypot(dx,dy)
            if d<2:continue
            for i in range(math.ceil(d/2.2)):
                t=(i+.5)/math.ceil(d/2.2)
                shore_rock(m,a[0]+dx*t,a[1]+dy*t,.50,rng.uniform(.9,1.85),angle,rng)
    else:
        for i in range(-int(length/9)-1,int(length/9)+2):
            for side in [-1,1]:
                x=p.x+i*6.2*ux-side*uy*(w*.5-.30);y=p.y+i*6.2*uy+side*ux*(w*.5-.30)
                if not part.contains(Point(x,y)):continue
                m.block(x-.12,y-.12,-.50,.24,.24,2.25,'#756957')
                m.block(x-.16,y-.16,1.71,.32,.32,.07,'#555b55')


def populate_porec(scene,osm_path):
    m=Model(scene);meta=scene['meta'];rad=math.pi/180*6378137
    bounds=box(-m.half,-m.half,m.half,m.half)
    elements=json.loads(Path(osm_path).read_text())['elements']
    def project(el):
        return [((p['lon']-meta['lon'])*rad*math.cos(math.radians(meta['lat'])),(p['lat']-meta['lat'])*rad)
                for p in el.get('geometry',[])]
    harbour_plan(m,elements,project,bounds)
    for el in elements:
        t=el['tags']; label=t.get('man_made'); geom=el.get('geometry',[])
        if not geom or not (t.get('building') or label in ['pier','breakwater']):continue
        pts=project(el)
        closed=len(pts)>3 and pts[0]==pts[-1]
        if t.get('building') and not closed:continue
        poly=Polygon(pts).buffer(0) if closed else LineString(pts).buffer(1.45 if label=='pier' else 2.7,cap_style=2)
        poly=poly.intersection(bounds)
        for part in [poly] if poly.geom_type=='Polygon' else getattr(poly,'geoms',[]):
            if part.geom_type!='Polygon' or part.area<2:continue
            if t.get('building'):draw_house(m,part,t,random.Random(el['id']))
            else:
                z=1.4 if label=='pier' else 1.9
                surfaces(m,part,lambda x,y:z,'#c8af8c' if label=='pier' else '#ccc6b2',True)
                finish_pier(m,part,label=='breakwater' or t.get('natural')=='coastline',random.Random(el['id']))
                ring=list(part.exterior.coords)
                for a,b in zip(ring,ring[1:]):m.face('#b3a388' if label=='breakwater' else '#978774',[(*a,-.4 if label=='breakwater' else z-.32),(*b,-.4 if label=='breakwater' else z-.32),(*b,z),(*a,z)])
    for row,(cx,cy) in enumerate([(-251,14),(-245,-2)]):
        for i in range(4):
            tied_boat(m,cx-i*4.4-2.8,cy-i*1.8+4.8,-1.20,1.0+(i%2)*.15,
                      ['#4f7883','#d5b898','#405e81','#b5604d'][(i+row)%4])
    scene['buildings']=[]
    scene['life']={'faces':m.faces,'guests':[],'colours':m.colours}
    scene['architecture']=m.roofs
