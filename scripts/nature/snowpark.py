"""Illustrative winter park on the surveyed Theodul Glacier. Units are metres."""
import base64
import math
import struct

from settlement import Model


def profile(stations, distance):
    for (a,h), (b,k) in zip(stations, stations[1:]):
        if a <= distance <= b:
            t=(distance-a)/(b-a)
            return h+(k-h)*t
    return 0


def populate_park(scene):
    # x, takeoff y, size. Riders use the same lip and landing coordinates.
    jumps=[(-6,-16,1.0),(-5,29,.72),(22,6,.63)]
    stations=[(-12,0),(-8,.42),(-4,1.65),(0,3.68),(.65,2.85),(6.4,2.60),(9.2,2.7),(12.5,1.85),(19,0)]
    m=Model(scene)
    n=m.grid
    heights=list(m.heights)
    for j in range(n):
        y=-m.half+2*m.half*j/(n-1)
        for i in range(n):
            x=-m.half+2*m.half*i/(n-1)
            # Raised pipe walls ease into the glacier at both ends.
            t=max(0,min(1,(y+9)/9,(62-y)/9))
            u=abs(x-49)/8
            wall=(u**2.8 if u<=1 else max(0,1-(u-1)/.52))
            heights[j*n+i]+=round(37*wall*t*t*(3-2*t))
            for cx,cy,size in jumps:
                across=abs(x-cx)/size
                blend=max(0,min(1,(7.3-across)/3.7))
                rise=profile(stations,(y-cy)/size)*size*blend*blend*(3-2*blend)
                heights[j*n+i]+=round(10*rise)
    scene['height']=base64.b64encode(struct.pack('<' + str(n*n) + 'H',*heights)).decode()
    scene['meta']['high']=round(scene['meta']['low']+max(heights)/10,1)
    m=Model(scene)
    signs=[]
    def line(a,b,width,col):
        x,y,z=a; X,Y,Z=b
        dx,dy,dz=X-x,Y-y,Z-z; length=math.hypot(dx,dy)
        if length<.015:
            m.block(x-width/2,y-width/2,min(z,Z),width,width,abs(Z-z),col)
            return
        nx,ny=-dy/length*width/2,dx/length*width/2
        q=[(x+nx,y+ny,z),(X+nx,Y+ny,Z),(X-nx,Y-ny,Z),(x-nx,y-ny,z)]
        m.face(col,q)
        m.face(col,[(x+nx,y+ny,z),(X+nx,Y+ny,Z),(X+nx,Y+ny,Z-width),(x+nx,y+ny,z-width)])
    def pole(x,y,h,colour,w=.11):
        z=m.ground(x,y)
        m.block(x-w/2,y-w/2,z-.12,w,w,h+.12,colour)
        return z
    def banner(x,y,w,h,col,number):
        z=pole(x,y,h+.7,'#b79168',.14)
        for j in range(4):
            def p(k,top):
                f=k/4
                return (x+w*f,y+.19*math.sin(f*4),z+.73+h*(1 if top else .2*f)-.2*f)
            m.face(col,[p(j,False),p(j+1,False),p(j+1,True),p(j,True)])
        signs.append([x+w*.48,y+.23,z+.75+h*.53,number,'flag'])
    def stripe(cx,y,half,col):
        for j in range(12):
            x=cx-half+2*half*j/12;X=x+2*half/12
            m.face(col,[(u,v,m.ground(u,v)+.06) for u,v in [(x,y-.12),(X,y-.12),(X,y+.12),(x,y+.12)]])
    for side in (-1,1):
        x=49+side*8
        for y in range(-3,58):
            m.face('#77a7bf',[(u,v,m.ground(u,v)+.065) for u,v in [(x-.12,y),(x+.12,y),(x+.12,y+1),(x-.12,y+1)]])
    banner(37.5,-1,1.6,1.6,'#53858e','PIPE')
    for i,(cx,cy,size) in enumerate(jumps):
        stripe(cx,cy-.78*size,3.5*size,'#71a5bb')
        stripe(cx,cy+10.5*size,3.8*size,'#92b5c5')
        banner(cx-8*size,cy,1.35,1.35,'#cf6651','%02d'%(i+1))
        for s in (-1,1):
            for t in (-4,11):
                x,y=cx+s*7.4*size,cy+t*size
                z=pole(x,y,.91,'#546e7b',.055)
                m.block(x-.035,y-.035,z+.55,.07,.07,.38,'#ed9065')
    # Rail heights are shared with the board animation.
    rails=[[-28,-18,13.5,.70,'flat'],[-28,21,9.5,.52,'box']]
    for x,y,length,h,kind in rails:
        colour='#de7756' if kind=='flat' else '#397b81'
        for j in range(6):
            ay=y+length*j/6;by=y+length*(j+1)/6
            za=m.ground(x,ay)+h;zb=m.ground(x,by)+h
            width=.25 if kind=='flat' else 1.1
            for side in (-1,1):
                u=x+side*width/2
                m.face(colour,[(u,ay,za-.20),(u,by,zb-.20),(u,by,zb),(u,ay,za)])
            m.face('#65838a' if kind=='flat' else '#efd596',[(x-width/2,ay,za),(x+width/2,ay,za),(x+width/2,by,zb),(x-width/2,by,zb)])
            if j%2==0:pole(x,ay+.2,h-.1,colour,.13 if kind=='flat' else .48)
        banner(x-3.8,y-.8,1.1,1.15,'#44858c','JIB')
    # A timber start gate and changing pen mark where each run begins.
    gy=-40
    top=max(m.ground(x,gy) for x in (-14,2))+4.4
    for gx in (-14,2):
        z=pole(gx,gy,top-m.ground(gx,gy),'#b18764',.32)
        m.block(gx-.27,gy-.27,z,.54,.54,1.4,'#39888a')
    m.block(-14.28,gy-.16,top-.15,16.55,.32,.32,'#a78060')
    m.block(-11.3,gy-.17,top-1.44,10.6,.34,1.36,'#326f73')
    m.block(-11.3,gy+.18,top-1.43,10.6,.045,.125,'#e2b57d')
    signs.append([-6.,gy+.22,top-.73,'SNOWPARK','gate'])
    for gx in (-13.7,1.3):
        for side in (-1,1):
            m.face('#e6b364',[(gx,gy+.22,top-.22),(gx+.70,gy+.22,top-.22),(gx+.32,gy+.22,top-.73)])
    # A low, banked S-turn in the learners' lane is picked out with dye.
    for y in range(26,55):
        def edge(v):
            x=18+2.8*math.sin(v*.15)+1.6*math.sin(v*.075+.8)+5.3
            h=1.05*max(0,math.sin(math.pi*(v-26)/29))**.8
            return [(x+d,v,m.ground(x+d,v)+q*h+.035) for d,q in [(-1.6,0),(-.1,.96),(.48,1),(2.3,0)]]
        a,b=edge(y),edge(y+1)
        for j,col in enumerate(['#d5e8ec','#93bdc9','#b4cddd']):
            m.face(col,[a[j],b[j],b[j+1],a[j+1]])
    # Tall fabric course markers alternate sides and give the line a rhythm.
    for j,(x,y) in enumerate([(-17,-26),(3,-2),(-15,17),(33,4),(-38,13),(9,41)]):
        z=pole(x,y,3.25,'#617a83',.085)
        for k in range(5):
            def feather(k,right):
                t=k/5
                return (x+(.12+.97*math.sin((.15+.82*t)*math.pi)**.6 if right else .02),
                        y+.10*math.sin(4*t),z+.8+2.55*t)
            m.face(('#2d868a' if j%2 else '#d87557') if k!=1 else '#f6d396',
                   [feather(k,0),feather(k,1),feather(k+1,1),feather(k+1,0)])
    # The face of the jump carries diagonal blue dye bars, like the takeoff lip.
    for cx,cy,size in jumps:
        for j in range(3):
            x=cx+5.35*size
            y=cy+(j*2.35+1)*size
            for k in range(6):
                def mark(k,w):
                    t=k/6;u=x+(.9-t*1.8)*size;v=y+t*1.65*size+w
                    return (u,v,m.ground(u,v)+.055)
                m.face('#7fa7b8',[mark(k,0),mark(k,.31),mark(k+1,.31),mark(k+1,0)])
    # Alpine timber park hut and deck: outside all three active lines.
    x,y=40,-33;z=max(m.ground(x+u,y+v) for u in (-4.5,4.5) for v in (-3,3))
    m.transform(x,y,z,0)
    m.block(-5.6,-3.7,-2.7,11.2,10.3,2.8,'#9e8b76','#c7a47d')
    m.block(-4.8,-3.2,.1,9.6,6.4,3,'#ad7954')
    for side in (-1,1):
        m.face('#cba37d',[(side*4.8,-3.2,3.1),(side*4.8,3.2,3.1),(side*4.8,0,4.5)])
        edge=side*3.8
        q=[(-5.3,0,4.56),(5.3,0,4.56),(5.3,edge,2.96),(-5.3,edge,2.96)]
        m.face('#eeeede',q,True)
        m.block(-5.3,edge-.07,2.81,10.6,.14,.15,'#657c78')
    for side in (-1,1):
        for u in [-3.8,-2.5,1.9,3.25]:
            m.block(u-.45,side*3.23-.07,1.05,.9,.14,1.25,'#50656a','#e0c19c')
            m.block(u-.36,side*3.23-.09,1.15,.72,.18,1.02,'#a2cdd2')
    m.block(-.69,3.2,.10,1.38,.12,2.25,'#48736e')
    m.block(-.48,3.31,1.07,.96,.05,.97,'#b8d1cc')
    m.block(-2,3.23,2.40,4,.14,.6,'#355f61')
    signs.append([x,y+3.43,z+2.70,'PARK CREW','hut'])
    for u in [-4.3,-2.2,.0,2.2,4.3]:
        m.block(u-.05,6.3,.1,.1,.1,1.04,'#977656')
    m.block(-4.3,6.28,1.09,8.7,.1,.08,'#9b7755')
    for u in [-3.3,2.45]:
        m.table(u,4.8)
        for off,side in [(-.52,1),(.56,-1)]:m.guest(u+off,4.8+side*.77,.59,'sit',-side*math.pi/2)
    for u in (-2.5,-1.8,.3,1.16):m.guest(u,5.85,.1,'stand',1.35)
    # Carved planks, eaves and a row of boards at the waxing bench.
    for v in (0,1):
        m.block(-4.83,3.26,.78+v*1.50,9.7,.09,.07,'#8c694e')
    m.block(-4.4,-.9,3.91,.49,.51,1.36,'#728084','#444f59')
    m.block(-5.15,4.92,.10,.14,.16,1.25,'#8e674a')
    m.block(-3.30,4.92,.10,.14,.16,1.25,'#8e674a')
    m.block(-5.15,4.92,1.12,1.99,.12,.11,'#656d69')
    for j,col in enumerate(['#d57655','#2e8e90','#e5bb65','#688cad']):
        x0=-5.15+j*.41
        m.face(col,[(x0+.07,4.70,.13),(x0+.29,4.70,.13),(x0+.32,5.06,1.58),
                    (x0+.27,5.08,1.72),(x0+.09,5.08,1.72),(x0+.04,5.06,1.58)])
    m.transform(0,0,0,0)
    # Porous warning fence, segmented so the posts hug the glacier.
    for x,y0,y1 in [(31,-47,-23),(-43,-53,38),(36,11,53)]:
        count=math.ceil((y1-y0)/4)
        for j in range(count+1):
            y=y0+(y1-y0)*j/count
            z=pole(x,y,1.13,'#b78761',.09)
            if j==count:break
            Y=y0+(y1-y0)*(j+1)/count;Z=m.ground(x,Y)
            for h in (.3,.67,1.01):
                line((x,y,z+h),(x,Y,Z+h),.031,'#d38364')
            for k in range(1,7):
                f=k/7
                line((x,y+(Y-y)*f,z+(Z-z)*f+.31),(x,y+(Y-y)*f+.20,z+(Z-z)*f+.99),.024,'#df9774')
    for x,y in [(33,-20),(33,-17),(34,-16),(35,-18),(31,2),(-35,-22),(-34,-24),(-35,16),(8,-18),(9,-18.8)]:
        m.guest(x,y,m.ground(x,y),'photo' if x in (31,9,-35) else 'stand',2.9)
    # Recompute cast shade after grooming and adding the buildings. Sample
    # the sunward horizon of the model in metres, along the survey sun vector.
    import numpy as np
    from scipy.ndimage import map_coordinates, gaussian_filter
    from PIL import Image, ImageDraw
    ground=np.array(heights).reshape(n,n)*.1
    top=ground.copy()
    for _,poly in m.faces:
        px=[((x+m.half)*(n-1)/(2*m.half),(y+m.half)*(n-1)/(2*m.half)) for x,y,z in poly]
        if max(x for x,y in px)-min(x for x,y in px)<.18 or max(y for x,y in px)-min(y for x,y in px)<.18:continue
        img=Image.new('1',(n,n));ImageDraw.Draw(img).polygon(px,fill=1)
        mask=np.asarray(img);top[mask]=np.maximum(top[mask],sum(p[2] for p in poly)/len(poly))
    jj,ii=np.indices(top.shape); shade=np.zeros_like(ground)
    sx,sy,sz=scene['meta']['sun']
    for dist in np.arange(.7,16,.72):
        u=ii+sx*dist/scene['meta']['cell'];v=jj+sy*dist/scene['meta']['cell']
        gap=map_coordinates(top,[v,u],order=1,mode='nearest')-ground-sz*dist
        shade=np.maximum(shade,np.clip(gap*2,0,1))
    scene['shadow']=base64.b64encode((gaussian_filter(shade,.69)*255).astype('uint8')).decode()
    scene['life']={'faces':m.faces,'colours':m.colours,'guests':m.guests}
    scene['architecture']=m.roofs
    scene['park']={'jumps':jumps,'rails':rails,'signs':signs}
