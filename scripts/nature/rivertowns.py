"""Photo-informed architecture and activity for two mapped river reaches. Units are metres."""
import base64
import json
import math
import random
from pathlib import Path

import numpy as np
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

from settlement import Model


def map_ways(scene, extract):
    lat, lon = scene['meta']['lat'], scene['meta']['lon']
    dx = 6378137*math.pi/180*math.cos(math.radians(lat))
    dy = 6378137*math.pi/180
    return {e['id']: [(dx*(p['lon']-lon), dy*(p['lat']-lat)) for p in e['geometry']]
            for e in extract['elements'] if e.get('geometry')}


def terrace_water(scene, ways, guilin):
    # Shape only the banks and river where the 30 m DSM cannot resolve the lip.
    meta = scene['meta']
    n, half = meta['grid'], meta['half']
    def band(key, dtype):
        return np.frombuffer(base64.b64decode(scene[key]), dtype).reshape(n,n)
    h = band('height','<u2').astype(float)/10
    xx,yy = np.meshgrid(*([np.linspace(-half,half,n)]*2))
    land_distance = band('ld','u1').astype(float)*meta['cell']/4
    w = np.clip(1-land_distance/(4 if guilin else 13),0,1)
    def above(way, run):
        coords=sorted(ways[way])
        edge=np.interp(xx,*zip(*coords))
        return np.clip((yy-edge)/run+1,0,1)
    if guilin:
        # Slight head across a low weir; its curved plan comes from the mapped way.
        level=1.1*above(314731931,2.0)
    else:
        scene["spillways"]=[]
        def spill(way,run):
            along,edge=zip(*sorted(ways[way]))
            # Keep the mapped crest, round its nose and vary the throw of the
            # unsupported sheet. The fall steepens as it approaches the basin.
            undulation=.55*np.sin(xx*.37)+.32*np.sin(xx*.84+.7)
            throw=run*(1+.16*np.sin(xx*.31))
            lip=np.interp(xx[0],along,edge)+undulation[0]
            scene["spillways"].append({"toe":np.round(lip-throw[0],3).tolist(),
                                      "extent":[along[0],along[-1]],"run":run})
            u=np.clip((lip-yy)/throw,0,1)
            return 1-u**3*(10+u*(-15+6*u))
        level=1+22*spill(1550693894,5.45)+17*spill(1550693893,4.9)
    terrain=h*(1-w)+(level+np.minimum(land_distance*.38,4))*w
    scene['height']=base64.b64encode(np.round(terrain*10).astype('<u2')).decode()
    scene['meta']['high']=round(meta['low']+float(terrain.max()),1)


def timber(m, start, end, width, colour):
    """A square timber with four visible faces, including diagonal knee braces."""
    start,end=np.array(start),np.array(end)
    axis=end-start
    length=np.linalg.norm(axis)
    if length<.001:return
    axis=axis/length
    ref=[0,0,1] if abs(axis[2])<.9 else [1,0,0]
    normal=np.cross(axis,ref);normal*=width/(2*np.linalg.norm(normal))
    side=np.cross(axis,normal)
    rim=[normal+side,normal-side,-normal-side,-normal+side]
    for i,a in enumerate(rim):
        b=rim[(i+1)%4]
        m.face(colour,[start+a,start+b,end+b,end+a])
    m.face(colour,[end+r for r in rim])


def gallery_trim(m,a,b,h,bays,stilt,rng):
    oak='#956442';teak='#5f453c';v=-b-1.32
    for floor in range(round(h/2.95)):
        z=.12+floor*2.95
        # Deliberate shadows under the lintel and gallery edge give the elevation depth.
        m.block(-a-.23,v-.13,z+2.57,2*a+.46,.28,.28,teak,oak)
        for k in range(bays+1):
            x=-a+k*2*a/bays
            for direction in [-1,1]:
                if not 0<=k+direction<=bays:continue
                timber(m,(x,v,z+2.02),(x+direction*.61,v,z+2.62),.115,oak)
        # Perforated fretwork between the upper posts, sized to the real bay.
        if floor:
            for k in range(bays):
                x=-a+k*2*a/bays
                span=2*a/bays
                for j in range(2):
                    u=x+(j+.5)*span/2
                    for sign in (-1,1):
                        timber(m,(u-.27,v-.06,z+.46),(u,v-.06,z+.46+sign*.24),.061,oak)
                        timber(m,(u,v-.06,z+.46+sign*.24),(u+.27,v-.06,z+.46),.061,oak)
        if floor==0:continue
        for k in range(bays):
            if (k+floor)%3!=0:continue
            x=-a+(k+.5)*2*a/bays
            m.block(x-.52,v-.19,z+.87,1.03,.30,.24,'#b07751')
            for j in range(8):
                u=x+rng.uniform(-.47,.47);y=v+rng.uniform(-.2,.075);r=rng.uniform(.10,.20)
                flower=rng.choice(['#699550','#83a04e','#a5b65a','#dc927d'])
                m.face(flower,[(u-r,y,z+1.10),(u,y-r*.6,z+1.29),(u+r,y,z+1.15),(u,y+r,z+1.10)])
    # Woven blinds sit within selected bays. The openings behind stay visible.
    for k in range(bays):
        if k%3!=1:continue
        span=2*a/bays;x=-a+(k+.5)*span
        z=h-.42
        drop=.45+.48*rng.random()
        m.face('#c6a174',[(x-span*.39,v+.15,z),(x+span*.39,v+.15,z),(x+span*.39,v+.12,z-drop),(x-span*.39,v+.12,z-drop)])
        timber(m,(x-span*.4,v+.11,z-drop),(x+span*.4,v+.11,z-drop),.075,teak)
    if stilt:
        # Wrapped gallery on the downhill gable, with joist ends and a real continuous rail.
        x=a+.97;z=h-2.95
        m.block(a-.06,-b-1.39,z,1.19,2*b+1.57,.17,oak)
        for v1 in np.linspace(-b-1.32,b,5):
            m.block(x-.10,v1-.10,z,.20,.20,2.78,teak)
            timber(m,(a-.08,v1,z-.97),(x,v1,z),.15,oak)
        for zz in [.49,.99,2.71]:
            m.block(x-.079,-b-1.34,z+zz,.158,2*b+1.49,.105,oak)
        for v1 in np.arange(-b-1.14,b,.56):m.block(x-.034,v1,z+.17,.068,.075,.84,teak)


def entry_gable(m,a,b,h,tile,stilt,wide):
    """A projecting cross-gable. Its rear pitches die into the main roof."""
    w=min(3.15,a*.48) if wide else 1.74
    x0=-a*.29 if stilt and wide else 0.
    eave=h+.33 if wide else 2.68
    rise=w*.66
    front=-b-(2.9 if wide else 2.35)
    rear=-.05 if wide else -b+.09
    pitch=[(-w,eave+.20),(-w*.72,eave+.24),(0,eave+rise),(w*.72,eave+.24),(w,eave+.20)]
    for (u,z),(v,zz) in zip(pitch,pitch[1:]):
        m.face(tile,[(x0+u,front,z),(x0+v,front,zz),(x0+v,rear,zz),(x0+u,rear,z)],True)
        timber(m,(x0+u,front-.03,z-.08),(x0+v,front-.03,zz-.08),.13,'#af8059')
    y=front+.30
    m.face('#d8bc94',[(x0-w*.91,y,eave+.05),(x0+w*.91,y,eave+.05),(x0,y,eave+rise-.15)])
    timber(m,(x0-w,y-.04,eave),(x0+w,y-.04,eave),.16,'#6d4c3d')
    for ratio in [-.55,0,.55]:
        u=ratio*w
        timber(m,(x0+u,y-.07,eave+.05),(x0+u,y-.07,eave+rise*(1-abs(ratio))-.12),.10,'#7e5840')
    for sign in (-1,1):
        u=x0+sign*(w-.38)
        timber(m,(u,y,eave-.94),(u,y,eave-.05),.17,'#684a39')
        timber(m,(u,y,eave-.63),(u,front-.18,eave-.04),.13,'#986444')
    # A raised ridge with visible cap ends.
    timber(m,(x0,front-.13,eave+rise+.02),(x0,rear,eave+rise+.02),.20,'#565956')


def shelter_roof(m,a,b,h,rise,tile,hip):
    """Swept eaves, tiled pitches, hip caps and an exposed timber soffit."""
    ridge=max(.65,a-b*.76) if hip else a+.46
    ex=a+1.12;ey=b+1.72
    def corner(sign_x,sign_y,t):
        return (sign_x*(ex+(ridge-ex)*t),sign_y*ey*(1-t),
                h+.08+rise*t**1.34+.43*(1-t)**4)
    for side in (-1,1):
        for row,stop in [(0,.18),(.18,.55),(.55,1)]:
            l=corner(-1,side,row);r=corner(1,side,row)
            ll=corner(-1,side,stop);rr=corner(1,side,stop)
            # Central eave is lower than the lifted corners.
            def middle(p,t):
                return (0,p[1],p[2]-.43*(1-t)**4)
            c=middle(l,row);cc=middle(ll,stop)
            for quad in [(l,c,cc,ll),(c,r,rr,cc)]:m.face(tile,quad,True)
        for end in (-1,1):
            p=corner(end,side,0);c=middle(p,0)
            m.face('#664b42',[c,p,(p[0],p[1],p[2]-.19),(0,c[1],c[2]-.19)])
            m.face('#977552',[(0,c[1],c[2]-.19),(p[0],p[1],p[2]-.19),(end*a,side*b,h-.11),(0,side*b,h-.11)])
            for j,k in [(0,.18),(.18,.55),(.55,1)]:
                p,q=corner(end,side,j),corner(end,side,k)
                m.face(tile,[(end*ex,0,h+.17),p,q],True)
                timber(m,p,q,.19,'#67716c')
    timber(m,(-ridge-.24,0,h+rise+.10),(ridge+.24,0,h+rise+.10),.25,'#626a62')
    for end in (-1,1):
        timber(m,(end*ridge,0,h+rise+.13),(end*(ridge+.48),0,h+rise+.41),.17,'#797d71')


def gatehouse(m,b,h,tile,stilt):
    """Tall transverse hall with occupied upper gallery, white gable or carved screen."""
    front=-b-2.75;back=b+.42;w=3.58
    sole=h-2.81; eave=h+1.63; peak=eave+2.54
    skin='#9a6244' if stilt else '#eedbb7'
    wood='#6c4938'
    # The raised wall penetrates the longitudinal roof; no valley gaps when orbiting.
    m.block(-w,front,sole,2*w,back-front,eave-sole,skin)
    for direction in [-1,1]:
        y=front-.03 if direction==-1 else back+.03
        m.face(skin,[(-w,y,eave),(w,y,eave),(0,y,peak-.20)])
        for u in [-w+.14,0,w-.14]:
            timber(m,(u,y+direction*.035,sole),(u,y+direction*.035,eave+.07),.18,wood)
        timber(m,(-w,y,eave-.03),(w,y,eave-.03),.17,wood)
        # Paired recessed doors below the lattice transom.
        for mid in (-1.79,1.79):
            def panel(left,right,z0,z1,offset,c):
                yy=y+direction*offset
                m.face(c,[(left,yy,z0),(right,yy,z0),(right,yy,z1),(left,yy,z1)])
            panel(mid-1.29,mid+1.29,sole+.28,eave-.66,.06,wood)
            panel(mid-1.11,mid+1.11,sole+.55,eave-.88,.08,'#c99b67' if stilt else '#7faaa1')
            for du in (-.72,0,.72):panel(mid+du-.045,mid+du+.045,sole+.49,eave-.80,.10,wood)
            for dz in (-1.48,-1.16):panel(mid-1.13,mid+1.13,eave+dz,eave+dz+.075,.10,wood)
        for u in (-1.45,-.96,-.48,0,.48,.96,1.45):
            top=peak-.65-abs(u)*.67
            timber(m,(u,y+direction*.095,eave+.25),(u,y+direction*.095,top),.11,wood)
    # Tile pitch curves out at the edge. Apricot bargeboards cap the two gables.
    edge=w+.78; yf=front-.97;yb=back+.81
    roof=[(-edge,eave+.34),(-w*.76,eave+.54),(0,peak+.06),(w*.76,eave+.54),(edge,eave+.34)]
    for (a,z),(c,zz) in zip(roof,roof[1:]):
        m.face(tile,[(a,yf,z),(c,yf,zz),(c,yb,zz),(a,yb,z)],True)
        for y in (yf,yb):
            timber(m,(a,y,z-.07),(c,y,zz-.07),.17,'#a27350')
    timber(m,(0,yf-.20,peak+.1),(0,yb+.20,peak+.1),.265,'#626a62')
    # The balcony projects in front of the upper windows; the ground-floor door is below it.
    m.block(-w-.09,front-1.09,sole-.15,2*w+.18,1.18,.22,wood)
    for u in (-w+.12,-w/2,0,w/2,w-.12):
        m.block(u-.09,front-.92,-.12,.18,.18,sole+.20,wood)
        timber(m,(u,front-.92,sole),(u,front-.92,eave+.11),.16,wood)
    for u in np.linspace(-w,w,18):m.block(u-.045,front-.99,sole,.09,.09,.91,wood)
    timber(m,(-w,front-.99,sole+.90),(w,front-.99,sole+.90),.12,'#af8459')


def garden_pavilion(m,x,y):
    m.transform(x,y,m.ground(x,y)+.17,.28)
    sides=8;radius=3.05
    def ring(r,z):
        return [(r*math.cos(i*math.tau/sides),r*math.sin(i*math.tau/sides),z) for i in range(sides)]
    foot=ring(radius*.80,.16);foundation=ring(radius*.80,-.9);mid=ring(radius*.80,2.58)
    eaves=ring(radius,2.84);hips=ring(radius*.62,3.08); peak=(0,0,4.48)
    m.face('#cdbb95',foot)
    for i,p in enumerate(foot):
        j=(i+1)%sides
        m.face('#ab9e91',[foundation[i],foundation[j],foot[j],p])
        timber(m,p,mid[i],.16,'#855b44')
        timber(m,mid[i],mid[j],.18,'#694c3e')
        if i not in (0,4):
            timber(m,(p[0],p[1],.59),(foot[j][0],foot[j][1],.59),.22,'#b3855b')
        m.face('#697571',[eaves[i],eaves[j],hips[j],hips[i]],True)
        m.face('#63717d',[hips[i],hips[j],peak],True)
        timber(m,hips[i],peak,.09,'#939984')
    m.block(-.12,-.12,4.45,.24,.24,.28,'#927158')
    m.guest(.5,-1.48,.2,'photo',-1.25)
    m.guest(-1.28,.64,.6,'sit',-.48)
    m.transform(0,0,0,0)


def lodge(m, x, y, length, depth, angle, floors, stilt, tile, lantern):
    m.transform(x,y,0,angle)
    a,b=length/2,depth/2
    bases=[m.ground(*m.point(u,v,0)[:2]) for u in (-a,0,a) for v in (-b,b)]
    z=float(np.percentile(bases,65 if stilt else 60))+(.40 if stilt else .08)
    m.transform(x,y,z,angle)
    wall='#98613e' if stilt else '#ebdbb8'
    wood='#694c3e'
    h=floors*2.95
    bays=max(2,round(length/3.4))
    for j in range(bays+1):
        u=-a+length*j/bays
        for v in (-b-1.15,b):
            foot=m.ground(*m.point(u,v,0)[:2])-z-.30
            if foot<0:
                m.block(u-.14,v-.14,foot,.28,.28,-foot+.10,wood)
                if stilt and foot < -3:
                    for dz in np.arange(-2.8,foot,-2.8):
                        if j<bays:
                            span=length/bays
                            m.face(wood,[(u,v,dz),(u,v,dz+.18),(u+span,v,dz+1.95),(u+span,v,dz+1.77)])
    if not stilt:
        m.block(-a,-b,min(bases)-z-.3,length,depth,z-min(bases)+.40,'#ab9e91')
    m.block(-a,-b,.05,length,depth,h,wall)
    for j in range(floors):
        floor=j*2.95+.12
        for side in (-1,1):
            v=side*b
            def panel(l,r,low,hi,off,c):
                vv=v+side*off
                m.face(c,[(l,vv,low),(r,vv,low),(r,vv,hi),(l,vv,hi)])
            panel(-a,a,floor+.01,floor+.19,.05,wood)
            for k in range(bays):
                mid=-a+(k+.5)*length/bays
                opening=.32*length/bays
                lower=floor+.08 if k==bays//2 and j==0 else floor+.78
                panel(mid-opening-.09,mid+opening+.09,lower,floor+2.53,.08,wood)
                glass=('#e3ae65' if (k+j)%4 else '#b89d78') if lantern else ['#81a9a1','#b5c3a6','#96b6ac'][(k*3+j+k//2)%3]
                panel(mid-opening,mid+opening,lower+.09,floor+2.41,.092,glass)
                if (k+j)%3==0:
                    panel(mid-opening,mid+opening,floor+2.11,floor+2.41,.098,'#d7bf8c')
                panel(mid-.04,mid+.04,lower,floor+2.5,.106,wood)
                panel(mid-opening,mid+opening,floor+1.94,floor+2.02,.11,wood)
            if side==1:continue
            m.block(-a-.24,-b-1.4,floor-.12,length+.48,1.49,.19,'#975f42')
            for k in range(bays+1):
                u=-a+length*k/bays
                m.block(u-.085,-b-1.32,floor,.17,.17,2.9,wood)
            for k in range(bays*3+1):
                if j==0 and abs(-a+length*k/(bays*3))<1.05:continue
                u=-a+length*k/(bays*3)
                m.block(u-.047,-b-1.29,floor,.094,.095,.89,wood)
            if j==0:
                for l,r in [(-a-.12,-1.12),(1.12,a+.12)]:
                    m.block(l,-b-1.33,floor+.88,r-l,.16,.11,'#b2885c')
            else:
                m.block(-a-.12,-b-1.33,floor+.88,length+.24,.16,.11,'#b2885c')
    for side in (-1,1):
        # End bays face the lanes. Each window has a timber sill and separate muntins.
        for f in range(floors):
            for cy in (-depth*.23,depth*.23):
                def sash(v0,v1,z0,z1,offset,col):
                    u=side*(a+offset);m.face(col,[(u,v0,z0),(u,v1,z0),(u,v1,z1),(u,v0,z1)])
                low=f*2.95+.87
                sash(cy-.79,cy+.79,low,low+1.51,.04,wood)
                sash(cy-.67,cy+.67,low+.09,low+1.42,.065,'#e3ae65' if lantern else '#9dbab2')
                sash(cy-.039,cy+.039,low,low+1.45,.077,wood)
                sash(cy-.67,cy+.67,low+.97,low+1.04,.08,wood)
    # Use the sampled grade to size each access stair. The top tread aligns with the gallery.
    if not stilt:
        travel=1.3
        for _ in range(6):
            front=m.point(0,-b-1.35-travel,0)
            diff=max(.17,z+.12-m.ground(*front[:2]))
            travel=min(8,max(.34,math.ceil(diff/.18)*.33))
        count=max(1,round(travel/.33))
        for j in range(count):
            v=-b-1.34-(j+1)*.33
            m.block(-1.14,v,-diff,2.28,.335,max(.14,diff+.12-j*diff/count),'#ab9e91','#d6c9ab')
    if not stilt:
        # A solid frame around the porch door and two timber leaves open onto the stair.
        for side in (-1,1):
            m.block(.86*side-.07,-b-.18,.13,.14,.16,2.25,wood)
            m.block(.60*side-.18,-b-.25,.12,.36,.18,2.22,'#975f42')
        m.face('#485a53',[(-.47,-b-.16,.14),(.47,-b-.16,.14),(.47,-b-.16,2.4),(-.47,-b-.16,2.4)])
    rng=random.Random(round(x*83+y*47))
    gallery_trim(m,a,b,h,bays,stilt,rng)
    rise=max(1.95,min(4.35,b*.68))
    shelter_roof(m,a,b,h,rise,tile,hip=length>18 or stilt and floors==3)
    if length>=27:
        gatehouse(m,b,h,tile,stilt)
    elif length>18 or not stilt:
        entry_gable(m,a,b,h,tile,stilt,wide=length>18)
    if floors>1 and length>14:
        # A lower tiled skirt shelters the first-floor walk around the front.
        edge,back=-b-2.20,-b+.005
        for left,right in ([(-a-.57,-3.65),(3.65,a+.57)] if length>=27 else [(-a-.57,a+.57)]):
            m.face(tile,[(left,edge,2.99),(right,edge,2.99),(right,back,3.67),(left,back,3.67)],True)
            m.face('#75553f',[(left,edge,2.87),(right,edge,2.87),(right,edge,2.99),(left,edge,2.99)])
    if lantern:
        for k in range(bays):
            u=-a+(k+.5)*length/bays;v=-b-1.32;high=h-.27
            m.block(u-.025,v-.025,high-.28,.05,.05,.28,wood)
            for top,bot,r1,r2 in [(high-.26,high-.43,.12,.28),(high-.43,high-.74,.28,.25),(high-.74,high-.85,.25,.105)]:
                for i in range(8):
                    def p(k,r,z):return (u+r*math.cos(k*math.pi/4),v+r*math.sin(k*math.pi/4),z)
                    m.face('#dc6444',[p(i,r1,top),p(i+1,r1,top),p(i+1,r2,bot),p(i,r2,bot)])
            m.block(u-.06,v-.06,high-1,.12,.12,.17,'#ebbd63')
    return Polygon([m.point(u,v,0)[:2] for u,v in [(-a-1,-b-2),(a+1,-b-2),(a+1,b+1),(-a-1,b+1)]])


def garden(m, scene, occupied):
    # A low river wall with coping, a narrow descending walk and small planted bays.
    edge=LineString([(-66,37),(-52,31),(-32,22),(-14,11),(9,1),(21,-4)])
    rng=random.Random(814)
    seats=[]
    samples=[edge.interpolate(s) for s in np.linspace(0,edge.length,85)]
    m.transform(0,0,0,0)
    for p,q in zip(samples,samples[1:]):
        dx,dy=q.x-p.x,q.y-p.y
        norm=math.hypot(dx,dy)
        nx,ny=-dy/norm,dx/norm
        def stone(pt,v,z):
            return pt.x+nx*v,pt.y+ny*v,m.ground(pt.x,pt.y)+z
        m.face('#ab9e91',[stone(p,0,-.58),stone(q,0,-.58),stone(q,0,.38),stone(p,0,.38)])
        m.face('#d6ceaf',[stone(p,-.08,.39),stone(q,-.08,.39),stone(q,.52,.39),stone(p,.52,.39)])
        m.face('#ddc9a3',[stone(p,.55,.35),stone(q,.55,.35),stone(q,2.1,.35),stone(p,2.1,.35)])
    for k in range(2,82,3):
        p=samples[k];q=samples[k+1]
        a=math.atan2(q.y-p.y,q.x-p.x)
        def local(u,v):
            return p.x+u*math.cos(a)-v*math.sin(a),p.y+u*math.sin(a)+v*math.cos(a)
        x,y=local(0,3+rng.uniform(0,.8))
        scene['trees'].append([round(x,2),round(y,2),'garden',rng.uniform(.66,1.15)])
        if k%12!=2:continue
        x,y=local(0,6.2)
        if any(poly.buffer(2).contains(Point(x,y)) for poly in occupied):continue
        m.transform(x,y,m.ground(x,y)+.13,a)
        seats.append(Point(x,y))
        m.table(0,0)
        m.guest(.48,-.78,.49,'sit',1.57)
        m.block(-.045,-.045,0,.09,.09,2.35,'#866347')
        for i in range(8):
            def rim(j):return (1.65*math.cos(j*math.pi/4),1.65*math.sin(j*math.pi/4),2.17)
            m.face('#d4bc82' if i%2 else '#b5aa78',[(0,0,2.63),rim(i),rim(i+1)])
        m.transform(0,0,0,0)

    return seats


def terrace_lanes(scene, occupied):
    """Fit the mapped lanes onto walkable benches between the reconstructed houses."""
    import heapq
    from shapely import distance, points
    from scipy.ndimage import gaussian_filter1d, gaussian_filter

    m=Model(scene)
    n=m.grid
    axis=np.linspace(-m.half,m.half,n)
    xx,yy=np.meshgrid(axis,axis)
    ground=np.array(m.heights,dtype=float).reshape(n,n)/10
    spacing=axis[1]-axis[0]
    bank=np.frombuffer(base64.b64decode(scene['ld']),np.uint8).reshape(n,n)* (spacing/4)
    gy,gx=np.gradient(ground,spacing)
    grid=points(xx,yy)
    houses=unary_union(occupied)
    clearance=distance(grid,houses)
    scene['laneObstacles']=[list(p.exterior.coords) for p in occupied]
    # Keep the best-supported centreline elevation for each bit of roadbed.
    best=np.full_like(ground,np.inf)
    result=ground.copy()
    for kind,radius,grade in [('road',2.,.095),('path',.8,.13)]:
        routes=[]
        for raw in scene['lines'][kind]:
            mapped=LineString(raw)
            deviation=distance(grid,mapped)
            allowed=(bank>radius+2.4)&(clearance>radius+1.5)&(deviation<(24 if kind=="road" else 17))&(np.hypot(gx,gy)<.69)
            js,ii=np.nonzero(allowed)
            if not len(ii):continue
            def anchor(t):
                p=mapped.interpolate(t)
                delta=(xx[js,ii]-p.x)**2+(yy[js,ii]-p.y)**2
                k=np.argmin(delta)
                return (js[k],ii[k]) if delta[k]<(23 if kind=="road" else 14)**2 else None
            def connect(src,dst):
                queue=[(0.,0.,src)]
                scores={src:0.};parent={}
                while queue:
                    _,cost,a=heapq.heappop(queue)
                    if a==dst:
                        route=[a]
                        while a!=src:
                            a=parent[a];route.append(a)
                        return route[::-1]
                    if cost>scores[a]:continue
                    j,i=a
                    for dj,di in ((1,0),(-1,0),(0,1),(0,-1),(1,-1),(1,1),(-1,-1),(-1,1)):
                        b=(j+dj,i+di)
                        if not(0<=b[0]<n and 0<=b[1]<n and allowed[b]):continue
                        length=spacing*math.hypot(di,dj)
                        slope=abs(ground[b]-ground[a])/length
                        if slope>(.50 if kind=="road" else grade+.12):continue
                        new=cost+length*(1+.018*deviation[b]**2+11*slope**2)
                        if new<scores.get(b,math.inf):
                            scores[b]=new;parent[b]=a
                            h=spacing*math.hypot(dst[0]-b[0],dst[1]-b[1])
                            heapq.heappush(queue,(new+h,new,b))
                return []
            chain=[]
            def finish():
                if len(chain)<8:return
                pts=np.array([[xx[p],yy[p]] for p in chain])
                for col in range(2):
                    pts[1:-1,col]=gaussian_filter1d(pts[:,col],1.1,mode='nearest')[1:-1]
                coords=np.asarray(LineString(pts).simplify(.13).coords)
                geom=LineString(coords)
                if geom.length<10:return
                dist=np.linspace(0,geom.length,math.ceil(geom.length/.66)+1)
                p=np.array([geom.interpolate(t).coords[0] for t in dist])
                if houses.distance(geom)<radius+.65:return
                z=gaussian_filter1d(np.array([m.ground(x,y) for x,y in p]),3)
                # Average upper and lower bounded-slope profiles, blending cut and fill.
                up=z.copy();low=z.copy()
                lim=grade*(dist[1]-dist[0])
                for sequence in (range(1,len(z)),range(len(z)-2,-1,-1)):
                    step=sequence.step
                    for k in sequence:
                        up[k]=max(up[k],up[k-step]-lim);low[k]=min(low[k],low[k-step]+lim)
                design=(up+low)/2
                if np.max(abs(design-z))>5:return
                for a,b,za,zb in zip(p,p[1:],design,design[1:]):
                    r=radius+2.5
                    i0,j0=np.maximum(0,np.floor((np.minimum(a,b)-r+m.half)/spacing).astype(int))
                    i1,j1=np.minimum(n,np.ceil((np.maximum(a,b)+r+m.half)/spacing).astype(int)+1)
                    sl=np.s_[j0:j1,i0:i1];dx,dy=b-a
                    if dx*dx+dy*dy<1e-9:continue
                    px=xx[sl]-a[0];py=yy[sl]-a[1]
                    u=np.clip((px*dx+py*dy)/(dx*dx+dy*dy),0,1)
                    d=np.hypot(px-dx*u,py-dy*u)
                    rel=d/(radius+.9)
                    take=(rel<best[sl])&(d<r)&(clearance[sl]>.35)&(bank[sl]>1.8)
                    t=np.clip((r-d)/1.6,0,1);w=t*t*(3-2*t)
                    blend=ground[sl]+w*(za+(zb-za)*u-ground[sl])
                    result[sl][take]=blend[take];best[sl][take]=rel[take]
                routes.append(np.round(coords,3).tolist())
            anchors=[anchor(t) for t in np.linspace(0,mapped.length,math.ceil(mapped.length/16)+1)]
            for a,b in zip(anchors,anchors[1:]):
                link=connect(a,b) if a is not None and b is not None else []
                if link:
                    chain.extend(link[1:] if chain else link)
                else:
                    finish();chain=[]
            finish()
        scene['lines'][kind]=routes
    # Roads and paths can meet or double back. Resolve their shared bed as one
    # surface so two independently graded lengths never leave a lip at a junction.
    paved=best<1.35
    upper=result.copy();lower=result.copy()
    for _ in range(100):
        change=0.
        for dj,di in [(1,0),(0,1),(1,1),(-1,1)]:
            left=np.s_[max(0,-dj):min(n,n-dj),max(0,-di):min(n,n-di)]
            right=np.s_[max(0,dj):min(n,n+dj),max(0,di):min(n,n+di)]
            use=paved[left]&paved[right]
            limit=.118*spacing*math.hypot(di,dj)
            for a,b in [(left,right),(right,left)]:
                d=np.where(use,np.maximum(upper[b]-upper[a]-limit,0.),0.)
                e=np.where(use,np.maximum(lower[a]-lower[b]-limit,0.),0.)
                change=max(change,float(d.max()),float(e.max()))
                upper[a]+=d;lower[a]-=e
        if change<.002:break
    joined=(upper+lower)*.5
    weights=gaussian_filter(paved.astype(float),1.5)
    shoulder=gaussian_filter(np.where(paved,joined-result,0.),1.5)/np.maximum(weights,.01)
    result=np.where(paved,joined,result+shoulder*np.minimum(1,2*weights)*(clearance>.5)*(bank>2))
    scene['height']=base64.b64encode(np.rint(np.maximum(0,result)*10).astype('<u2')).decode()


def populate(scene, kind, path):
    guilin=kind=='yulong'
    ways=map_ways(scene,json.loads(Path(path).read_text()))
    terrace_water(scene,ways,guilin)
    m=Model(scene)
    occupied=[]
    def add(x,y,w,d,degree,floors=2):
        occupied.append(lodge(m,x,y,w,d,math.radians(degree),floors,not guilin,
                              ['#576771','#697571','#63717d'][len(occupied)%3],not guilin))
    if guilin:
        # Separate wings follow the surveyed axes; the hotel footprint includes a small rear projection.
        for row in [(19,29,35.1,12.3,-23,2),(-3.7,40.35,14.6,10.4,-23,2),
                    (-27.2,50.8,16.4,12.1,-23,2),(-43.4,48.9,17,5.7,66,1)]:
            add(*row)
        seats=garden(m,scene,occupied)
        planted_court(m,scene,occupied,seats)
        garden_pavilion(m,27,2.5)
        scene['trees']=[t for t in scene['trees'] if math.hypot(t[0]-27,t[1]-2.5)>6.0]
        occupied.append(Point(27,2.5).buffer(3.15))
        scene['trees'].extend([[-35,37,'blossom',.95],[36,9,'blossom',.83]])
        # Model the whole mapped villa and let the plot boundary clip its roof and walls.
        villa=Polygon(ways[688317353]).minimum_rotated_rectangle
        corners=list(villa.exterior.coords)
        u,v=max(zip(corners,corners[1:]), key=lambda pair:math.dist(*pair))
        span=math.dist(u,v)
        heading=math.atan2(v[1]-u[1],v[0]-u[0])
        if math.cos(heading)<0:heading+=math.pi
        add(villa.centroid.x,villa.centroid.y,span,villa.area/span,math.degrees(heading),2)
    else:
        # Illustrative limestone shelves at the margins of the mapped crests.
        # Several tilted facets break the skyline and let the sheet fall between them.
        rng=random.Random(72351)
        for key,stations in [(1550693894,[(-25,2.9),(-21,1.25),(15,1.55),(20,2.9)]),
                             (1550693893,[(-10,2.8),(8,1.12),(26,2.3)])]:
            along,edge=zip(*sorted(ways[key]))
            for x,r in stations:
                y=float(np.interp(x,along,edge))+1.25+.43*r
                z=m.ground(x,y);m.transform(x,y,z,-.23+rng.random()*.45)
                ring=[]
                for i in range(8):
                    a=i*math.tau/8;radius=r*rng.uniform(.78,1.14)
                    ring.append((radius*math.cos(a),radius*.68*math.sin(a)))
                floor=[(u*.90,v*.88,-.52) for u,v in ring]
                ledge=[(u,v,.14+.18*u/r+.2*rng.random()) for u,v in ring]
                cap=[(.72*u-.12,.72*v+.08,.4+.24*u/r+.12*rng.random()) for u,v in ring]
                for i in range(8):
                    j=(i+1)%8
                    m.face('#737c72',[floor[i],floor[j],ledge[j],ledge[i]])
                    m.face('#a89d83',[ledge[i],ledge[j],cap[j],cap[i]])
                    m.face('#c3b89a',[cap[i],cap[j],(.1,.1,.55)])
        m.transform(0,0,0,0)
        # One group on either bank. Narrow balconies face down into the ravine.
        for row in [(43,0,30,9,-51,3),(77,30,20,11,-44,2),(-58,70,15,7,15,2),
                    (-44,18,15,8,-67,3),(-47,36,14,7,-72,2),(-52,52,17,10,-23,2),
                    (-65,31,14,10,12,2),(-70,11,15,10,-20,2),(-61,-9,14,8,-52,2),
                    (-56,-30,13,7,-71,2),(58,-26,18,7,-60,3),(68,-46,16,8,-62,2),
                    (54,20,15,8,-40,2),(37,80,19,9,-11,2),(9,78,15,8,11,2),
                    (-15,63,13,8,3,2),(-80,69,16,8,9,2)]:
            add(*row)
        terrace_lanes(scene,occupied)
        m.heights=Model(scene).heights
        scene['lines']['stream']=[]  # The mapped water polygon already renders this stream.
        scene['trees'].extend([[-62,19,'blossom',1.06],[61,-17,'blossom',1.03]])
        rng=random.Random(723)
        trails=unary_union([LineString(l).buffer(2) for l in scene['lines']['path']])
        woods=unary_union(occupied).buffer(2.4)
        for j in range(460):
            x,y=rng.uniform(-97,97),rng.uniform(-97,97)
            if m.ground(x,y)<6 or woods.contains(Point(x,y)) or trails.contains(Point(x,y)):continue
            if abs(x)<33 and y<45 or (y>43 and 3<x and y<69):continue
            scene['trees'].append([round(x,1),round(y,1),'wood',rng.uniform(.68,1.31)])
    # Suppress duplicate generic buildings; roof triangles also occlude figures.
    river_margin(m,scene,occupied,guilin)
    # Broad-canopied groves alternate with slender young trees and flowering garden accents.
    trees=[]
    for i,(x,y,kind,scale) in enumerate(scene['trees']):
        cluster=.58*math.sin(x*.078+y*.09)+.38*math.cos(y*.14-x*.041)
        if kind=='wood':
            kind='grove' if cluster>.05 else 'young'
            scale*=1.12+.27*cluster+.12*math.sin(i*1.67)
        trees.append([x,y,kind,round(scale,3)])
    scene['trees']=trees
    roofs=unary_union(occupied).buffer(.25)
    if not guilin:
        routes=[LineString(p).buffer(w) for kind,w in [('path',1.15),('road',2.4)] for p in scene['lines'][kind]]
        roofs=unary_union([roofs,*routes])
    scene['trees']=[t for t in scene['trees'] if not roofs.contains(Point(*t[:2]))]
    scene['buildings']=[]
    scene['life']={'faces':m.faces,'colours':m.colours,'guests':m.guests}
    scene['architecture']=m.roofs


def planted_court(m,scene,occupied,seats):
    """Garden beds, paved walks, bamboo clumps and a landing on the retreat bank."""
    rng=random.Random(575172)
    m.transform(0,0,0,0)
    paths=[
        [(-55,38),(-48,38),(-37,33),(-28,34),(-20,35),(-9,28),(1,23),(11,18),(24,16),(32,17)],
        [(-27,34),(-25,30),(-21,24),(-16,18)],[(10,18),(6,13),(5,9),(7,5)],
        [(-48,38),(-47,33),(-44,30)],[(25,16),(25,12),(20,9),(13,8)]]
    def walk(points):
        line=LineString(points)
        for j in range(math.ceil(line.length/.95)):
            p,q=[line.interpolate(s) for s in [j*.95,min(line.length,(j+1)*.95)]]
            dx,dy=q.x-p.x,q.y-p.y;L=math.hypot(dx,dy)
            if L<.01:continue
            corners=[(r.x-dy/L*w,r.y+dx/L*w) for r,w in [(p,.75),(p,-.75),(q,-.75),(q,.75)]]
            m.face(rng.choice(['#dacdb1','#d1c4a9','#ddd0b6']),[(x,y,m.ground(x,y)+.11) for x,y in corners])
    for path in paths:walk(path)
    paved=unary_union([LineString(path).buffer(1.2) for path in paths])
    plots=unary_union(occupied)
    for x,y,rx,ry in [(-43,35,3,1.2),(-34,33,3,1.5),(-24,25,3.2,1.5),(-16,24,4,1.55),
                       (-9,18,3.6,1.7),(1,14,3.2,1.65),(14,11,4.1,1.6),(30,10,3.4,1.7)]:
        for shift in [0,2.5,-2.5,4.5]:
            center=Point(x,y+shift)
            if all(center.distance(seat)>rx+1.35 for seat in seats) and paved.distance(center)>ry*.9:break
        else:continue
        y+=shift
        outline=[(x+rx*math.cos(i*math.pi/8),y+ry*math.sin(i*math.pi/8)) for i in range(16)]
        m.face('#9b966b',[(a,b,m.ground(a,b)+.1) for a,b in outline])
        for j in range(14):
            a=x+rng.uniform(-rx*.88,rx*.88);b=y+rng.uniform(-ry*.74,ry*.74)
            if paved.contains(Point(a,b)):continue
            z=m.ground(a,b)+.18;r=rng.uniform(.31,.63)
            ring=[(a+r*math.cos(i*math.pi/3),b+r*math.sin(i*math.pi/3),z+.14) for i in range(6)]
            col=rng.choice(['#92ad56','#729342','#a6b75a','#699751'])
            for i in range(6):m.face(col,[ring[i],ring[(i+1)%6],(a,b,z+r*.96)])
            if j%3==0:
                m.face(rng.choice(['#dfab87','#e2b8a0','#d69582']),[(a-r*.3,b,z+r*.87),(a,b-r*.28,z+r*.87),(a+r*.3,b,z+r*.87),(a,b+r*.28,z+r*.87)])
    for x,y,span in [(-45,34,4.5),(-29,28,5.8),(-18,25,5.0),(-3,15,4.8),(15,9,5.3),(33,7,3.8)]:
        for k in range(13):
            a=x+rng.uniform(-span,span);b=y-.32*(a-x)+rng.uniform(-1.2,1.2)
            pt=Point(a,b)
            if paved.distance(pt)<1.05 or plots.distance(pt)<.8 or any(pt.distance(q)<1.8 for q in seats):continue
            r=rng.uniform(.39,.81);z=m.ground(a,b)-.06
            lower=[];upper=[]
            for j in range(7):
                u=math.cos(j*math.tau/7);v=math.sin(j*math.tau/7)
                lower.append((a+u*r,b+v*r*.81,z+.16))
                upper.append((a+u*r*.76,b+v*r*.65,z+.49*r+.16))
            top=(a-r*.09,b-r*.12,z+.24+r*.61)
            leaf=rng.choice(['#7caa55','#97b762','#68934f','#87a552'])
            for j in range(7):
                e=(j+1)%7
                m.face('#698e50',[lower[j],lower[e],upper[e],upper[j]])
                m.face(leaf,[upper[j],upper[e],top])
            if k%2==0:
                for j in range(3):
                    u=a+rng.uniform(-.23,.23)*r;v=b+rng.uniform(-.2,.2)*r
                    m.face('#e6ab92',[(u-.085,v,top[2]),(u,v-.08,top[2]+.065),(u+.085,v,top[2]),(u,v+.075,top[2])])
    for x,y in [(-56,50),(-40,42),(-20,35),(39,17),(48,11),(-58,36),(-51,29)]:
        if plots.buffer(1).contains(Point(x,y)):continue
        scene['trees'].append([x,y,'bamboo',rng.uniform(.79,1.15)])
    for x,y in [(-70,39),(-59,43),(40,12),(49,-1),(78,-34),(70,-82),(-92,-43)]:
        bamboo(m,x,y,rng)
    # Low mooring platform beside the garden; planks follow the tangent of the bank.
    x,y=-16,12
    a=math.radians(-28)
    m.transform(x,y,1.48,a)
    for j in range(23):m.block(-3.6+j*.31,-1.4,-.17,.30,1.65,.17,'#a38357')
    for u in [-3.35,3.1]:
        m.block(u,-1.32,-.8,.15,.16,1.04,'#77674b')


def bamboo(m,x,y,rng):
    """A fan of jointed culms with pointed leaves against the broadleaf canopy."""
    m.transform(x,y,m.ground(x,y),rng.uniform(0,math.tau))
    for stem in range(9):
        angle=rng.uniform(0,math.tau);radius=rng.uniform(.15,1.14)
        ux,uy=math.cos(angle),math.sin(angle)
        height=rng.uniform(4,7.1);lean=rng.uniform(.55,2.1)
        def culm(t):
            return (ux*(radius+t*t*lean),uy*(radius+t*t*lean),height*t)
        for j in range(5):
            a,b=culm(j/5),culm((j+1)/5)
            m.face('#83995b',[(a[0]-.046,a[1],a[2]),(a[0]+.046,a[1],a[2]),(b[0]+.033,b[1],b[2]),(b[0]-.033,b[1],b[2])])
            if j<2:continue
            for k in range(4):
                phi=angle+rng.uniform(-1.9,1.9);dx,dy=math.cos(phi),math.sin(phi)
                reach=rng.uniform(.62,1.23)
                mid=(b[0]+dx*reach*.5,b[1]+dy*reach*.5,b[2]+.24)
                tip=(b[0]+dx*reach,b[1]+dy*reach,b[2]-.17)
                m.face(rng.choice(['#66934e','#5a884d','#99b362','#889d53']),
                       [b,(mid[0]-.13*dy,mid[1]+.13*dx,mid[2]),tip,(mid[0]+.13*dy,mid[1]-.13*dx,mid[2]-.10)])
    m.transform(0,0,0,0)


def river_margin(m, scene, occupied, guilin):
    """Clusters follow the shoreline-distance grid, with clear paths and open landing space."""
    rng=random.Random(8216 if guilin else 5319)
    masks=unary_union(occupied+[LineString(p).buffer(2) for p in scene['lines']['path']+scene['lines']['road']])
    n=m.grid;half=m.half;step=half*2/(n-1)
    wd=np.frombuffer(base64.b64decode(scene['wd']),dtype=np.uint8).reshape(n,n)*1.
    ld=np.frombuffer(base64.b64decode(scene['ld']),dtype=np.uint8).reshape(n,n)*1.
    signed=np.where(wd>0,(wd/8-.5)*step,-(ld/4-.5)*step)
    def distance(x,y):
        return signed[int(round((y+half)/step)),int(round((x+half)/step))]
    def clear(x,y):
        if max(abs(x),abs(y))>half-2.5 or masks.distance(Point(x,y))<1.5:return False
        # Cultivated garden bank, mooring platform and passenger lane stay open.
        return not (guilin and -70<x<27 and abs(y+.48*x-5)<5)
    def stone(x,y,r,wet):
        z=m.ground(x,y)-r*(.37 if wet else .24)
        m.transform(x,y,z,rng.uniform(0,6.28))
        rings=[[],[]]
        h=r*rng.uniform(.58,1.03);stretch=rng.uniform(1,1.55)
        for j in range(6):
            a=(j+rng.uniform(-.18,.18))*math.tau/6
            px=r*stretch*math.cos(a);py=r*math.sin(a)
            rings[0].append((px,py,0));rings[1].append((.70*px+.10*r,.73*py,h*rng.uniform(.71,1.0)))
        roof=(r*.10,-r*.12,h)
        for j in range(6):
            k=(j+1)%6
            m.face('#879187',[rings[0][j],rings[0][k],rings[1][k],rings[1][j]])
            m.face('#b4b29a' if j%4 else '#a2a495',[rings[1][j],rings[1][k],roof])
        m.transform(0,0,0,0)
    def reeds(x,y,s):
        m.transform(x,y,m.ground(x,y)-.14,rng.uniform(0,6.28))
        for j in range(15):
            ang=rng.uniform(0,math.tau);dx,dy=math.cos(ang),math.sin(ang)
            spread=rng.uniform(.15,.80)*s;bx,by=dx*spread,dy*spread
            h=s*rng.uniform(.65,1.65);lean=rng.uniform(.19,.66)*s
            w=.060*s;mx,my=bx+dx*lean*.38,by+dy*lean*.38
            m.face(['#607f4e','#839646','#a7aa5a'][j%3],[(bx-w*dy,by+w*dx,0),(bx+w*dy,by-w*dx,0),(mx+w*dy,my-w*dx,h*.68),(bx+dx*lean,by+dy*lean,h),(mx-w*dy,my+w*dx,h*.62)])
            if j%5==0:
                m.face('#ad9252',[(bx+dx*lean-w,by+dy*lean,h-.08),(bx+dx*lean,by+dy*lean-.04,h+.20),(bx+dx*lean+w,by+dy*lean,h)])
        m.transform(0,0,0,0)
    if not guilin:
        # Low spreading shrubs take root on benches in the bank. The parent patch
        # controls spacing, so exposed stretches of bedding stay visible.
        for y in np.arange(-half+3,half-3,2.4):
            for x in np.arange(-half+3,half-3,2.4):
                u=x+rng.uniform(-1,1);v=y+rng.uniform(-1,1)
                if not -14<distance(u,v)<-.65 or not clear(u,v):continue
                grade=math.hypot(m.ground(u+.6,v)-m.ground(u-.6,v),m.ground(u,v+.6)-m.ground(u,v-.6))/1.2
                patch=math.sin(u*.26+v*.12)+.67*math.sin(v*.36-u*.15)
                if .08<grade<1.85 and patch>.24 and rng.random()<.72:
                    scene['trees'].append([round(u,2),round(v,2),'garden',round(rng.uniform(.55,1.13),2)])
        scene['trees']=[tree for tree in scene['trees'] if tree[2]=='garden' or
                        math.hypot(m.ground(tree[0]+1,tree[1])-m.ground(tree[0]-1,tree[1]),
                                   m.ground(tree[0],tree[1]+1)-m.ground(tree[0],tree[1]-1))<2.5]
    # Use metre-scale stands and gravel bars. Adjacent groups leave long stretches of quiet bank.
    for y0 in np.arange(-half+4,half-4,5.2):
        for x0 in np.arange(-half+4,half-4,5.2):
            x=x0+rng.uniform(-1.7,1.7);y=y0+rng.uniform(-1.7,1.7)
            if not clear(x,y):continue
            d=distance(x,y)
            if not -6<d<3.6:continue
            patch=.6*math.sin(x*.081+y*.093)+.42*math.cos(y*.14-x*.031)
            if patch<-.20:continue
            slope=math.hypot(m.ground(x+1,y)-m.ground(x-1,y),m.ground(x,y+1)-m.ground(x,y-1))/2
            if slope>1.05:continue
            if slope<.44 and -3.8<d<.75 and patch>.14:
                for k in range(3):
                    u,v=x+rng.uniform(-1.1,1.1),y+rng.uniform(-1,1)
                    if clear(u,v):reeds(u,v,rng.uniform(.83,1.44))
            if rng.random()<.65 or slope>.68:
                radius=rng.uniform(.45,1.18) if guilin else rng.uniform(.74,2.15)
                for k in range(3):
                    u=x+rng.uniform(-1.1,1.1)*radius;v=y+rng.uniform(-1.1,1.1)*radius
                    if clear(u,v):stone(u,v,radius*(1 if k==0 else rng.uniform(.25,.62)),distance(u,v)>0)
                if not guilin:
                    for _ in range(7):
                        u,v=x+rng.uniform(-3.8,3.8),y+rng.uniform(-2.5,2.5)
                        if clear(u,v) and -2.7<distance(u,v)<1.4:
                            stone(u,v,rng.uniform(.12,.41),distance(u,v)>0)
