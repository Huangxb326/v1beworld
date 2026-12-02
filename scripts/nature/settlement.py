"""Small, authored dioramas in local east/north metres. All figures and fittings are illustrative."""
import base64
import json
import math
import random
import struct
from pathlib import Path

from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union


class Model:
    def __init__(self, scene):
        self.scene = scene
        self.faces, self.roofs, self.colours, self.guests = [], [], [], []
        self.transform(0, 0, 0, 0)
        self.grid = scene['meta']['grid']
        self.half = scene['meta']['half']
        self.heights = struct.unpack('<' + str(self.grid**2) + 'H', base64.b64decode(scene['height']))

    def ground(self, x, y):
        def index(n):
            return min(self.grid-1.001, max(0, (n+self.half)*(self.grid-1)/(2*self.half)))
        u, v = index(x), index(y)
        i, j = int(u), int(v)
        return sum(self.heights[(j+dj)*self.grid+i+di] * (1-abs(u-i-di)) * (1-abs(v-j-dj))
                   for di in (0, 1) for dj in (0, 1)) / 10

    def transform(self, x, y, z, angle):
        self.origin = x, y, z
        self.co, self.si = math.cos(angle), math.sin(angle)

    def point(self, u, v, h):
        x, y, z = self.origin
        return [round(x+self.co*u-self.si*v, 3), round(y+self.si*u+self.co*v, 3), round(z+h, 3)]

    def face(self, colour, vertices, roof=False):
        if colour not in self.colours:
            self.colours.append(colour)
        pts = [self.point(*p) for p in vertices]
        self.faces.append([self.colours.index(colour), pts])
        if roof:
            for a, b in zip(pts[1:], pts[2:]):
                self.roofs.append([1, *pts[0], *a, *b])

    def block(self, x, y, z, w, d, h, colour, top=None):
        p = [(x,y),(x+w,y),(x+w,y+d),(x,y+d)]
        for a,b in zip(p,p[1:]+p[:1]):
            self.face(colour,[(*a,z),(*b,z),(*b,z+h),(*a,z+h)])
        self.face(top or colour,[(*a,z+h) for a in p])

    def guest(self, u, v, h, kind, angle):
        a = angle+math.atan2(self.si,self.co)
        self.guests.append([*self.point(u,v,h),kind,round(math.cos(a),3),round(math.sin(a),3)])

    def house(self, left, front, w, d, h, rise, wall, tile, floors, modern=False):
        right, back, mid = left+w, front+d, front+d/2
        depths=[self.ground(*self.point(x,y,0)[:2])-self.origin[2] for x in (left,right) for y in (front,back)]
        foot=min(-.4,min(depths)-.5)
        self.block(left,front,foot,w,d,-foot+.24,'#ab9e91')
        self.block(left,front,.24,w,d,h-.24,wall)
        if rise:
            for x in (left,right):
                self.face(wall,[(x,front,h),(x,mid,h+rise),(x,back,h)])
        for edge in (front-.4,back+.4):
            self.face(tile,[(left-.35,edge,h-.06),(right+.35,edge,h-.06),
                            (right+.35,mid,h+rise),(left-.35,mid,h+rise)],True)
        if rise:
            self.block(left-.38,mid-.1,h+rise-.04,w+.76,.20,.16,tile)
        # Model the entrance and sash in their own bays. No glass under the door.
        for side in range(4):
            length = w if side%2==0 else d
            def panel(a,b,c,e,offset,colour):
                def p(t,z):
                    return [(left+t,front-offset,z),(right+offset,front+t,z),
                            (right-t,back+offset,z),(left-offset,back-t,z)][side]
                self.face(colour,[p(a,b),p(c,b),p(c,e),p(a,e)])
            bays = max(2,round(length/(3.2 if modern else 3.0)))
            pitch = length/bays
            panel(0,h-.20,length,h-.08,.12,'#e0d1bc' if not modern else '#5e737b')
            for level in range(floors):
                for j in range(bays):
                    x=(j+.5)*pitch
                    door = side==0 and j==bays//2 and level==0
                    y=.02 if door else .85+level*2.8
                    bw=1.35 if door else pitch*(.83 if modern else .48)
                    bh=2.22 if door else 1.48
                    panel(x-bw/2-.09,y-.08,x+bw/2+.09,y+bh+.09,.035,'#574f4a')
                    panel(x-bw/2,y,x+bw/2,y+bh,.06,'#975f42' if door else '#8fc4ce')
                    panel(x-bw/2,y+bh*.63,x+bw/2,y+bh*.63+.065,.08,'#e7d9b9')
                    if not door:
                        panel(x-.035,y,x+.035,y+bh,.08,'#efdfbf')
                        if wall=='#e1c29c':
                            for a,b in [(x-bw*.82,x-bw*.52),(x+bw*.52,x+bw*.82)]:
                                panel(a,y,b,y+bh,.09,'#92705e')
                                panel(a,y+.19,b,y+.25,.11,'#af8772')
                        panel(x-bw/2-.13,y-.11,x+bw/2+.13,y-.025,.14,'#b5a28a')

    def table(self, u, v):
        for a in (-.74,.74):
            self.block(u+a-.07,v-.48,.03,.14,.96,.7,'#596567')
        self.block(u-1.07,v-.38,.73,2.14,.76,.1,'#c48d60')
        for side in (-1,1):
            for x in (-.74,.74):
                self.block(u+x-.06,v+side*.77-.095,0,.12,.19,.40,'#687271')
            self.block(u-1.03,v+side*.77-.15,.40,2.06,.3,.09,'#d2a179')
        self.block(u+.22,v+.08,.84,.14,.14,.19,'#d77954')
        self.block(u-.34,v-.17,.84,.38,.25,.025,'#f3deb0')


def mountain(m):
    # Long axis of the mapped hut, facing its downhill entrance.
    a=math.radians(41)
    m.transform(0,0,89.2,a)
    m.house(-18.35,-8,14.4,15.1,9.2,2.5,'#e1c29c','#63717d',3)
    m.house(-3.95,-7.95,13.7,12.4,8.95,.22,'#8295a0','#647480',3,True)
    m.house(9.76,-10,8.92,11.1,8.92,.22,'#8295a0','#647480',3,True)
    # Solar collectors follow the sunny pitch of the older building.
    for j in range(6):
        x=-17.8+j*2.16
        m.face('#446475',[(x,-7.2,9.53),(x+2.02,-7.2,9.53),(x+2.02,-2.9,10.92),(x,-2.9,10.92)])
    m.block(-18.5,-15,-7.2,27.8,7.0,7.2,'#9b958c','#c1b4a1')
    for u in [-17.9,-14.9,-11.9,-8.9,-5.9,-2.9,.1,3.1,6.1,9]:
        m.block(u,-15,0,.07,.08,1.08,'#535f66')
    for h in (.53,1.03):
        m.block(-17.9,-15,h,27,.07,.055,'#65747a')
    for i,u in enumerate([-15.9,-11.9,-7.9,-2.8,1.2,5.6]):
        m.table(u,-11.75)
        for j,(off,side) in enumerate([(-.57,-1),(.53,-1),(-.44,1),(.60,1)]):
            if (i+j)%5:
                m.guest(u+off,-11.75+side*.77,.5,'sit',-side*math.pi/2)
    for u,v,kind,ang in [(-14,-14,'photo',-1.45),(-6,-14,'photo',-1.7),(-5.1,-13.7,'stand',2.5),
                         (2.7,-9.1,'stand',.8),(3.6,-9,'stand',-2.3),(-10,-9.3,'stand',1.2)]:
        m.guest(u,v,0,kind,ang)
    # Boot packs by the entrance, a trail sign and a fabric Swiss flag.
    for i,c in enumerate(['#bc6252','#748958','#597f91']):
        m.block(-6.8+i*.52,-8.6,0,.36,.3,.58,c,'#695d52')
    m.block(-17.9,-14.7,0,.11,.11,5.6,'#6d7172')
    outline=[(0,0),(1.0,.13),(1.85,-.04),(1.85,-1.28),(.98,-1.09),(0,-1.24)]
    m.face('#cd5146',[(-17.84+u,-14.66+.12*math.sin(u*2),5.52+h) for u,h in outline])
    for u,v,w,h in [(.84,-.97,.23,.79),(.54,-.68,.83,.23)]:
        m.face('#fff4e1',[(-17.84+x,-14.81,5.52+z) for x,z in [(u,v),(u+w,v),(u+w,v+h),(u,v+h)]])
    m.block(8.85,-14,.0,.15,.15,2.35,'#82694f')
    for i,sign in enumerate([1,-1]):
        m.face('#e9b746',[(8.92,-14.02,2.31-i*.29),(8.92+sign*.88,-14.02,2.31-i*.29),
                          (8.92+sign*1.08,-14.02,2.20-i*.29),(8.92+sign*.88,-14.02,2.09-i*.29),(8.92,-14.02,2.09-i*.29)])

    # Angular trains of scree below the ridge. The snow-bearing top and its
    # chipped side share vertices, so the ink describes an actual rock face.
    rng=random.Random(32)
    paths=unary_union([LineString(l) for l in m.scene['lines']['path']])
    hut=Polygon(m.scene['buildings'][0]).buffer(5)
    terrace=Polygon([m.point(x,y,0)[:2] for x,y in [(-19,-16),(10,-16),(10,-7),(-19,-7)]])
    clear=hut.union(terrace).union(paths.buffer(1.8))
    for group in range(83):
        cx,cy=rng.uniform(-71,71),rng.uniform(-71,71)
        azimuth=rng.uniform(-.7,.35)
        for j in range(rng.randint(2,6)):
            x,y=cx+rng.uniform(-4,4),cy+rng.uniform(-3,3)
            size=rng.uniform(.34,1.7)*(1.35 if j==0 else .82)
            if clear.distance(Point(x,y))<size*1.4:continue
            m.transform(x,y,m.ground(x,y),azimuth+rng.uniform(-.2,.2))
            base=[];cap=[]
            for k in range(7):
                angle=2*math.pi*(k+rng.uniform(-.20,.20))/7
                u,v=size*math.cos(angle),size*.67*math.sin(angle)
                bx,by,_=m.point(u,v,0)
                z=m.ground(bx,by)-m.origin[2]
                base.append((u,v,z-.17*size))
                cap.append((u*.69-size*.14,v*.69,z+size*rng.uniform(.32,.58)))
            for k in range(7):
                j2=(k+1)%7
                m.face(rng.choice(['#64778c','#718196','#8395a7']),[base[k],base[j2],cap[j2],cap[k]])
                m.face('#b8c9ce' if k%4 else '#a5b7c2',[cap[k],cap[j2],(-size*.17,0,size*.66)])


def village(m, osm):
    meta=m.scene['meta']
    def xy(p):
        return (math.radians(p['lon']-meta['lon'])*6378137*math.cos(math.radians(meta['lat'])),
                math.radians(p['lat']-meta['lat'])*6378137)
    mapped=unary_union([Polygon([xy(p) for p in e['geometry']]).buffer(0) for e in osm['elements']
                       if e.get('tags',{}).get('landuse')=='residential' and e.get('geometry')])
    bounds=box(-m.half+2,-m.half+2,m.half-2,m.half-2)
    lanes=[LineString(path) for kind in ('path','road') for path in m.scene['lines'][kind]]
    usable=mapped.intersection(bounds).difference(unary_union(lanes).buffer(2.6))
    rng=random.Random(94)
    occupied=[]
    entries=[]
    for _ in range(560):
        x,y=rng.uniform(-90,90),rng.uniform(-17,90)
        near=min(lanes,key=lambda l:l.distance(Point(x,y)))
        if near.distance(Point(x,y))>27: continue
        s=near.project(Point(x,y)); p,q=near.interpolate(max(0,s-1)),near.interpolate(min(near.length,s+1))
        a=math.atan2(q.y-p.y,q.x-p.x)
        w,d=rng.uniform(6.8,11.8),rng.uniform(5.4,8.6)
        m.transform(x,y,0,a)
        corners=[m.point(i*w/2,j*d/2,0)[:2] for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]]
        shape=Polygon(corners)
        if not usable.contains(shape) or any(shape.distance(other)<2.3 for other in occupied):continue
        elevations=[m.ground(*p) for p in corners]
        if max(elevations)-min(elevations)>3.5:continue
        occupied.append(shape)
        # Face the lane when it runs along the long elevation.
        foot=near.interpolate(s)
        if (foot.x-x)*(-math.sin(a))+(foot.y-y)*math.cos(a)>0:a+=math.pi
        m.transform(x,y,sum(elevations)/4+.2,a)
        floors=rng.choice([1,2,2]);h=2.8*floors+.22
        wall=rng.choice(['#eed6b1','#e3b995','#ddc9ae','#e9cdb7'])
        tile=rng.choice(['#697571','#576771','#747383'])
        m.house(-w/2,-d/2,w,d,h,d*.31,wall,tile,floors)
        porch=m.point(0,-d/2-.05,.02)
        path=near.interpolate(near.project(Point(porch[:2])))
        delta=math.hypot(path.x-porch[0],path.y-porch[1])
        if 1<delta<21:
            tx,ty=(path.x-porch[0])/delta,(path.y-porch[1])/delta
            m.transform(0,0,0,0)
            for j in range(math.ceil(delta/1.2)):
                def stone(k,b):
                    dist=min(delta,k*1.2)
                    ex,ey=porch[0]+dist*tx-b*ty,porch[1]+dist*ty+b*tx
                    return (ex,ey,m.ground(ex,ey)+.08)
                m.face('#c4b59b',[stone(j,-.59),stone(j,.59),stone(j+1,.59),stone(j+1,-.59)])
            m.transform(x,y,sum(elevations)/4+.2,a)
        if len(occupied)%3==1:
            # Shaded porch with low produce trays and a visitor at the counter.
            m.block(-w*.28,-d/2-.71,.0,1.52,.53,.74,'#a17d5e','#d3ae83')
            for j in range(3):
                m.block(-w*.28+.09+j*.48,-d/2-.67,.74,.40,.37,.16,'#c19861',
                        ['#d49a52','#8ba460','#dcaa63'][j])
            ex,ey,_=m.point(-w*.21,-d/2-1.4,0)
            entries.append((ex,ey,-math.sin(a),math.cos(a)))
            m.face('#ae7654',[(-w*.38,-d/2,2.6),(w*.38,-d/2,2.6),(w*.38,-d/2-1.05,2.31),(-w*.38,-d/2-1.05,2.31)])
            for u in [-w*.35,w*.35]:m.block(u,-d/2-1,0,.12,.12,2.35,'#89674f')
    m.transform(0,0,0,0)
    for ex,ey,fx,fy in entries:
        if not any(h.contains(Point(ex,ey)) for h in occupied):
            m.guest(ex,ey,m.ground(ex,ey),'stand',math.atan2(fy,fx))
    m.scene['trees']=[t for t in m.scene['trees'] if all(h.distance(Point(t[:2]))>3.0 for h in occupied)
                      and all(l.distance(Point(t[:2]))>2.7 for l in lanes)]
    # Access lane ends above a mapped ferry terminal. The floating stage and
    # its gangway are illustrative. The ferry follows the mapped crossing.
    berth=next(e for e in osm['elements'] if e.get('tags',{}).get('name:en')=='Ergendi Pier')
    crossing=next(e for e in osm['elements'] if e.get('tags',{}).get('route')=='ferry' and berth['id'] in e.get('nodes',[]))
    line=LineString([xy(p) for p in crossing['geometry']])
    if Point(line.coords[-1]).distance(Point(xy(berth)))<1:line=LineString(list(line.coords)[::-1])
    clip=line.intersection(bounds)
    wet=base64.b64decode(m.scene['wd'])
    def in_water(pt):
        i,j=(round((v+m.half)*(m.grid-1)/(2*m.half)) for v in (pt.x,pt.y))
        return wet[j*m.grid+i]>0
    # The OSM crossing traverses a gravel bar at this water level. Only sail
    # the connected wet reach, allowing two boat half-lengths at the far end.
    near=clip.interpolate(11)
    end=next((k for k in range(12,int(clip.length)) if not in_water(clip.interpolate(k))),clip.length)
    far=clip.interpolate(end-4.7)
    dx,dy=far.x-near.x,far.y-near.y
    a=math.atan2(dy,dx)
    m.transform(near.x+math.sin(a)*1.06,near.y-math.cos(a)*1.06,.65,a)
    m.block(-2,-2.35,-.36,6,2.1,.36,'#716759','#c19465')
    for u in (-1.8,.8,3.8):m.block(u,-2.34,0,.09,.09,1.02,'#597573')
    m.block(-1.8,-2.34,1.0,5.7,.075,.07,'#77978e')
    for u in (-1,.8):m.guest(u,-1.25,0,'stand',.2)
    x,y=xy(berth);start=m.point(-2,-1.22,0)
    land=Point(x-.12,y+4.8)
    z=m.ground(land.x,land.y)+.12
    m.transform(0,0,0,0)
    for j in range(20):
        def rung(k,v):
            t=k/20
            return (land.x+(start[0]-land.x)*t+v,land.y+(start[1]-land.y)*t,z+(.65-z)*t)
        m.face('#ba9977' if j%3 else '#c5a786',[rung(j,-.78),rung(j,.78),rung(j+1,.78),rung(j+1,-.78)])
    m.scene['ferryRoute']=[[round(near.x,2),round(near.y,2)],[round(far.x,2),round(far.y,2)]]
    return len(occupied)


def populate(scene, place, osm_path):
    m=Model(scene)
    if place=='hut':
        mountain(m)
    else:
        count=village(m,json.loads(Path(osm_path).read_text()))
        print(f'Ergendi village: {count} illustrative homes')
    scene['life']={'faces':m.faces,'colours':m.colours,'guests':m.guests}
    scene['architecture']=m.roofs
