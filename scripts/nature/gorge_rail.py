"""An illustrated passing train at the western approach to the Second Gōdo Tunnel."""
import base64
import math
import random
import numpy as np
from settlement import Model

def make_coach(m, leading):
    """Open excursion coach, with a glazed driving cab on the outer end."""
    wine, amber, red = '#78263b', '#f2ad39', '#d84d3a'
    steel, seal, alloy = '#394147', '#384043', '#c1b6a2'
    cab = -1 if leading else 1
    m.block(-8.10,-1.23,1.03,16.20,2.46,1.00,wine,'#aa7856')
    m.block(-7.88,-.97,.86,15.76,1.94,.19,steel)
    for x,w,h in [(-3.45,1.9,.48),(-.95,2.8,.57),(2.13,.97,.45)]:
        m.block(x,-.82,.85-h,w,1.64,h,'#505658')
    for x in (-5.65,5.65):
        m.block(x-1.24,-.82,.38,2.48,1.64,.26,steel)
        for side in (-1,1):
            for dx in (-.77,.77):
                spindle=x+dx
                for y,r,colour in [(side*.60,.397,'#33383a'),(side*.83,.23,'#646969'),(side*.88,.104,alloy)]:
                    m.face(colour,[(spindle+r*math.cos(t*math.tau/14),y,.395+r*math.sin(t*math.tau/14)) for t in range(14)])
            m.block(x-.83,side*.90-.055,.55,1.66,.11,.10,'#6d6f68')
            for dx in (-.46,.46):
                for z in (.61,.68,.75):
                    m.block(x+dx-.16,side*.91-.09,z,.32,.18,.035,'#9b9787')
    # Seat backs, seated travellers, and opposite openings are visible through the bays.
    for i in range(7):
        x=-5.25+i*1.73
        m.block(x-.15,-.98,1.85,.19,1.96,.45,'#895944','#bd8960')
        for side in (-1,1):
            if (i+side+int(leading))%4==0:continue
            y=side*.74;shirt=['#7d9b99','#b6684b','#65738a','#c5a264'][(i+side)%4]
            skin=['#c99b74','#b88260','#d8ac86'][i%3]
            def oval(z,rx,ry):
                return [(x+.24+rx*math.cos(t*math.tau/8),y+ry*math.sin(t*math.tau/8),z) for t in range(8)]
            def shell(lower,upper,colour):
                for a in range(8):
                    b=(a+1)%8
                    m.face(colour,[lower[a],lower[b],upper[b],upper[a]])
            waist=oval(2.03,.15,.15);shoulder=oval(2.38,.14,.205);neck=oval(2.46,.079,.088)
            shell(waist,shoulder,shirt);shell(shoulder,neck,shirt)
            jaw=oval(2.48,.085,.083);brow=oval(2.62,.119,.111);crown=oval(2.715,.066,.061)
            shell(jaw,brow,skin);shell(brow,crown,'#54413a');m.face('#54413a',crown)
    for side in (-1,1):
        y=side*1.23
        def panel(x,z,w,h,colour,offset=.012):
            yy=y+side*offset
            m.face(colour,[(x,yy,z),(x+w,yy,z),(x+w,yy,z+h),(x,yy,z+h)])
        panel(-8.1,1.82,16.2,.19,red)
        panel(-8.1,1.98,16.2,.16,amber)
        panel(-8.1,3.05,16.2,.20,amber)
        panel(-8.1,3.25,16.2,.13,wine)
        for end in (-1,1):
            left=-8.1 if end==-1 else 6.22
            panel(left,2.02,1.88,1.14,amber)
            panel(left+.19,1.17,1.23,1.93,seal,.028)
            panel(left+.24,1.20,1.13,1.86,amber,.036)
            panel(left+.31,2.13,.99,.82,seal,.042)
            panel(left+.37,2.19,.87,.70,'#547784',.05)
            panel(left+.37,2.69,.87,.15,'#9fb5b1',.055)
            panel(left+1.24,1.75,.046,.23,alloy,.057)
            m.block(left+.15,y-.14,.94,1.32,.28,.065,alloy)
        for i in range(8):
            x=-6.24+i*1.78
            panel(x,2.03,.16,1.17,amber)
            panel(x+.04,2.14,.046,.91,'#e6ce9d',.025)
        for z in (2.24,2.43):panel(-6.19,z,12.42,.045,alloy,.05)
        panel(-8.05,1.20,16.10,.035,'#deaa64')
        for x in (-3.22,2.9):
            m.face('#e2b267',[(x-.22,y+side*.022,1.56),(x,y+side*.022,1.70),(x+.22,y+side*.022,1.56),(x,y+side*.022,1.42)])
    for end in (-1,1):
        x=end*8.10
        def front(y,z,w,h,col,d):
            xx=x+end*d
            m.face(col,[(xx,y,z),(xx,y+w,z),(xx,y+w,z+h),(xx,y,z+h)])
        front(-1.23,2.03,2.46,1.33,amber,0)
        if end==cab:
            front(-1.10,2.12,2.20,1.05,seal,.015)
            for y in (-1.04,.09):
                front(y,2.21,.95,.80,'#44636c',.031)
                front(y,2.76,.95,.19,'#9dafa9',.038)
                m.face('#303a3f',[(x+end*.052,y+.09,2.25),(x+end*.052,y+.14,2.24),(x+end*.052,y+.63,2.63),(x+end*.052,y+.59,2.64)])
            front(-.34,3.04,.68,.18,'#383e40',.042)
            front(-.22,3.09,.44,.063,'#e9d5a1',.05)
            for y in (-.89,.89):
                for r,col,d in [(.158,seal,.029),(.114,alloy,.041),(.083,'#ffedb1',.048)]:
                    m.face(col,[(x+end*d,y+r*math.cos(t*math.tau/14),1.77+r*math.sin(t*math.tau/14)) for t in range(14)])
            # A projected bumper, coupler and paired hoses give the cab a sill
            # and a visible underframe silhouette as it crosses the portal.
            front(-1.15,1.06,2.30,.15,'#747c79',.045)
            front(-1.13,1.21,2.26,.045,'#d8c9a8',.055)
            for side in (-1,1):
                y=side*1.11
                front(y-.026,1.31,.052,.47,'#d8c9a8',.074)
                front(y-.061,1.31,.12,.044,seal,.054)
                front(y-.061,1.73,.12,.044,seal,.054)
                yy=side*.41
                m.face('#353b3b',[(x+end*.085,yy-.035,.98),(x+end*.085,yy+.041,.98),
                                  (x+end*.25,yy+side*.11,.69),(x+end*.22,yy+side*.13,.62),
                                  (x+end*.17,yy+side*.056,.69)])
            m.block(x-.22,-.22,.76,.44,.44,.25,'#353b3b')
            m.block(x+end*.27-.09,-.16,.82,.18,.32,.15,'#727573')
            # Circular excursion headmark below the centre mullion, in cream and wine.
            for radius,col,projection in [(.34,'#5c4140',.048),(.302,'#eedaa0',.061),(.243,wine,.071)]:
                m.face(col,[(x+end*projection,radius*math.cos(t*math.tau/22),1.60+radius*math.sin(t*math.tau/22)) for t in range(22)])
            m.face('#f4d695',[(x+end*.082,y,z) for y,z in [(-.18,1.66),(-.016,1.60),(.148,1.70),(.08,1.55),(-.03,1.50)]])
        else:
            for d in (.01,.11,.20):
                front(-.53,1.16,1.06,1.96,'#494849',d)
                front(-.45,1.22,.90,1.83,'#333638',d+.02)
        m.block(x-.20,-.17,.81,.40,.34,.21,steel)
    profile=[(-1.31,3.34),(-1.23,3.47),(-.84,3.61),(0,3.69),(.84,3.61),(1.23,3.47),(1.31,3.34)]
    for (a,z),(b,w) in zip(profile,profile[1:]):
        def roof(lo,hi,rise,colour):
            m.face(colour,[(lo,a,z+rise),(hi,a,z+rise),(hi,b,w+rise),(lo,b,w+rise)])
        roof(-8.18,8.18,0,'#b5aaa3')
        for x in (-7.2,-5.45,-2.20,-.5,1.12,4.98,6.73):roof(x,x+.048,.014,'#968d87')
    for end in (-1,1):
        m.face('#aba099',[(end*8.18,y,z) for y,z in profile])
    for x in (-4.8,1.65):
        m.block(x,-.64,3.61,2.60,1.28,.22,'#858b89','#c5c1b4')
        m.block(x+.13,-.48,3.84,1.08,.96,.018,'#626b6c')
        for i in range(7):m.block(x+.18+i*.144,-.44,3.865,.047,.88,.018,'#c2beb3')
        for r,col,h in [(.42,'#6d7777',3.856),(.31,'#989c95',3.866),(.115,'#656c68',3.881)]:
            m.face(col,[(x+1.88+r*math.cos(i*math.tau/18),r*math.sin(i*math.tau/18),h) for i in range(18)])

def populate_rail(scene):
    m=Model(scene); meta=scene['meta']; half=m.half; grid=m.grid
    path=np.array(sorted(scene['lines']['rail'][0]))
    def track(x):
        y=np.interp(x,path[:,0],path[:,1])
        return y,13.35+.009*x
    def pose(x):
        y,z=track(x);dy=track(x+.4)[0]-track(x-.4)[0]
        m.transform(x,y,z,math.atan2(dy,.8))
    mouth=19.; span=(-11.,8.)
    # The DEM contains the hillside above the tunnel. Cut only the exposed
    # approach, form the rockfall hood and lower the gully beneath the span.
    axis=np.linspace(-half,half,grid);xx,yy=np.meshgrid(axis,axis)
    centre=np.interp(xx,path[:,0],path[:,1]);cross=yy-centre;bed=13.35+.009*xx
    original=np.array(m.heights).reshape(grid,grid)*.1
    clear=np.clip((8.8-np.abs(cross))/5.1,0,1)*np.clip((mouth+9.-xx)/3,0,1)
    deck=bed-.40-6.3*np.clip(np.minimum(xx-span[0],span[1]-xx)/3.1,0,1)
    terrain=original+(deck-original)*clear
    # Open the downhill side of the cutting to daylight. A short wooded ravine
    # takes runoff from beneath the girder down to the river.
    daylight=np.clip((-cross-1.7)/2.8,0,1)*np.clip((xx+78)/12,0,1)*np.clip((mouth+13-xx)/12,0,1)
    grade=np.maximum(2.0,bed-.45+np.minimum(cross+2,0)*.53)
    terrain-=daylight*np.maximum(0,terrain-grade)
    gully_x=-1.5+1.7*np.sin((yy-10)*.12)
    gully=np.exp(-((xx-gully_x)/5.8)**2)*np.clip((15-yy)/7,0,1)*np.clip((yy+29)/6,0,1)
    terrain-=gully*np.maximum(0,terrain-np.maximum(1.65,5.9+(yy-10)*.17))
    hill=np.clip((xx-mouth-6)/5,0,1)*np.clip((15-np.abs(cross))/8,0,1)
    terrain += hill*np.maximum(0,bed+7-terrain)
    # The uphill shoulder beds the back of the hood into the cutting. The
    # daylight opening stays clear out to the thickness of the arch ring.
    shoulder=np.clip((cross-3.35)/4.5,0,1)*np.clip((xx-mouth+2.5)/4.5,0,1)*np.clip((mouth+14-xx)/5,0,1)
    terrain+=shoulder*np.maximum(0,bed+6.10-terrain)
    scene['height']=base64.b64encode(np.maximum(0,np.rint(terrain*10)).astype('<u2').tobytes()).decode()
    m=Model(scene)
    rng=random.Random(263);last=None
    m.transform(0,0,0,0)
    for y in np.arange(-29.,13.,.58):
        x=-1.5+1.7*math.sin((y-10)*.12);w=.64+.23*math.sin(y*.77)
        pair=[(x+d*w,y,m.ground(x+d*w,y)+.12) for d in (-1,1)]
        if last:m.face('#6ca8a1',[*last,*pair[::-1]])
        if last and rng.random()<.38:
            edge=pair[rng.randrange(2)]
            m.face('#cce3d7',[(edge[0],edge[1],edge[2]+.018),
                (edge[0]+.19,edge[1]-.11,edge[2]+.018),
                (edge[0]+.08,edge[1]-.23,edge[2]+.02)])
        last=pair
        for bank in (-1,1):
            if rng.random()<.34:continue
            for k in range(rng.randint(2,4)):
                bx=x+bank*(w+rng.uniform(-.27,2.9));by=y+rng.uniform(-.37,.37)
                r=rng.uniform(.16,.67);z=m.ground(bx,by)
                ring=[];cap=[]
                for i in range(6):
                    a=(i+rng.uniform(-.20,.20))*math.tau/6
                    dx=r*math.cos(a);dy=r*.64*math.sin(a)
                    ring.append((bx+dx,by+dy,m.ground(bx+dx,by+dy)-.07))
                    cap.append((bx+dx*.69,by+dy*.69,z+r*(.26+.13*math.cos(a))))
                m.face(rng.choice(['#afac94','#a8a589','#b1aca1']),cap)
                for i in range(6):
                    j=(i+1)%6
                    m.face('#888778',[ring[i],ring[j],cap[j],cap[i]])
            if rng.random()<.52:
                bx=x+bank*(w+rng.uniform(.5,3.1));by=y+rng.uniform(-.25,.25)
                z=m.ground(bx,by)
                for k in range(8):
                    a=rng.random()*math.tau;h=rng.uniform(.30,.76);dx,dy=math.cos(a),math.sin(a)
                    m.face(rng.choice(['#778545','#93984f','#a6a862']),[(bx-dy*.052,by+dx*.052,z-.07),
                        (bx+dy*.052,by-dx*.052,z-.07),(bx+dx*.44,by+dy*.44,z+h)])
    for x in np.arange(-half, mouth+4,.68):
        pose(x)
        m.block(0,-1.24,-.24,.22,2.48,.13,'#735849')
    for x in np.arange(-half,mouth+4,1.35):
        pose(x)
        if not span[0]<=x<span[1]:m.block(0,-1.45,-.48,1.37,2.90,.18,'#8e8270')
        for y in (-.5335,.5335):m.block(0,y-.043,-.12,1.39,.086,.12,'#77716f','#beb4a3')
    for x in span:
        pose(x);m.block(-.72,-2.,-6.9,1.44,4.,6.49,'#93897b','#b6a895')
    for x in np.arange(*span,1.0):
        pose(x)
        for y in (-1.35,1.22):
            m.block(0,y,-1.32,1.02,.13,1.02,'#477b6b')
            m.block(0,y-.09,-1.34,1.02,.31,.09,'#396452')
            m.block(0,y-.09,-.37,1.02,.31,.08,'#79a386')
            m.block(0,y-.035,-1.28,.075,.21,.93,'#668c70')
    # Narrow green maintenance walk alongside the girders, as seen from the bore.
    for x in np.arange(span[0]-.6,mouth,.9):
        pose(x)
        m.block(0,-2.10,-.25,.91,.73,.13,'#557767','#8faa8b')
        for z in (.40,.95):
            m.block(0,-2.10,z,.91,.055,.055,'#416d5b')
    for x in np.arange(span[0]-.6,mouth,1.84):
        pose(x);m.block(-.045,-2.12,-.15,.09,.09,1.17,'#3e6655')
    pose(mouth)
    # Horseshoe opening in a cut-stone headwall, with a recessed, shaded barrel.
    rad=2.32; spring=2.65; thickness=.52
    for side in (-1,1):
        y=-4.9 if side<0 else rad
        m.block(0,y,-.7,4.7,4.9-rad,spring+.7,'#918d80')
        m.block(-.26,-rad-thickness if side<0 else rad,-.37,.43,thickness,spring+.37,'#b1aa95')
    for side in (-1,1):
        y=side*rad
        m.face('#403f3a',[(0,y,-.32),(4.6,y,-.32),(4.6,y,spring),(0,y,spring)])
    m.face('#48453f',[(0,-rad,-.30),(4.6,-rad,-.30),(4.6,rad,-.30),(0,rad,-.30)])
    for i in range(18):
        a,b=math.pi*i/18,math.pi*(i+1)/18
        def point(x,r,t):return (x,r*math.cos(t),spring+r*math.sin(t))
        u=point(0,rad,a);v=point(0,rad,b)
        m.face('#929083',[u,v,(0,v[1],6.32),(0,u[1],6.32)])
        m.face('#79786c',[point(-.24,rad,a),point(-.24,rad,b),point(-.24,rad+thickness,b),point(-.24,rad+thickness,a)])
        m.face('#44403d',[u,v,point(4.5,rad,b),point(4.5,rad,a)])
    for side in (-1,1):
        y=-4.9 if side<0 else rad
        m.block(0,y,spring,4.7,4.9-rad,6.32-spring,'#969384')
    m.block(-.19,-5.07,6.31,5.22,10.14,.31,'#b8b2a3')
    # Splayed wing walls return into the banks on either side of the arch.
    for side,reach in [(-1,1.9),(1,3.6)]:
        inner,outer=side*3.35,side*4.68
        front,back=-reach,.02
        low,high=1.27,4.58
        m.face('#85877a',[(front,outer,-.54),(back,inner,-.54),(back,inner,high),(front,outer,low)])
        m.face('#969384',[(front,outer,-.54),(front,outer+.43*side,-.54),(front,outer+.43*side,low),(front,outer,low)])
        m.face('#a5a38d',[(front,outer,low),(back,inner,high),(back,inner+.43*side,high),(front,outer+.43*side,low)])
    # Slightly proud arch stones with returned edges; the masonry changes to
    # darker brick rings inside the hood as it recedes into the cutting.
    for i in range(19):
        a=(i+.038)*math.pi/19;b=(i+.962)*math.pi/19
        key=i==9;lip=-.34 if key else -.295
        r=rad+thickness+(.115 if key else -.05)
        colour=['#aaa697','#bbb6a2','#a6a492','#b6b09c'][i%4]
        m.face(colour,[point(lip,rad,a),point(lip,rad,b),point(lip,r,b),point(lip,r,a)])
        m.face('#77796c',[point(lip,rad,a),point(-.21,rad,a),point(-.21,rad,b),point(lip,rad,b)])
    for side in (-1,1):
        y=side*(rad+.24)
        m.block(-.37,y-.37,spring-.16,.42,.74,.19,'#a8a592')
        for j in range(5):
            m.block(-.288,y-.226,-.35+j*.54,.04,.452,.51,['#a6a18e','#afaa98'][j%2])
    for ring in range(5):
        x=.40+ring*.63
        for i in range(18):
            a,b=i*math.pi/18,(i+1)*math.pi/18
            m.face('#635346' if ring<2 else '#4a423c',
                   [point(x,rad-.035,a),point(x+.11,rad-.035,a),point(x+.11,rad-.035,b),point(x,rad-.035,b)])
    for side in (-1,1):
        m.block(-.036,side*4.42-.075,.14,.12,.15,5.98,'#666d62')
        for z in (.48,2.40,4.36,5.88):m.block(-.095,side*4.42-.12,z,.09,.24,.065,'#9c9988')
    # The end plane supplies darkness behind the stepped lining.

    m.face('#211f24',[(3.5,-rad,-.45),(3.5,rad,-.45)]+[(3.5,rad*math.cos(i*math.pi/18),spring+rad*math.sin(i*math.pi/18)) for i in range(19)])
    m.roofs.append([1,*m.point(0,-4.9,6.32),*m.point(4.7,-4.9,6.32),*m.point(4.7,4.9,6.32)])
    # Woody banks frame the train and leave a window across the small bridge.
    rng=random.Random(1719); trees=[]; wet=np.frombuffer(base64.b64decode(scene['wd']),dtype='uint8').reshape(grid,grid)
    for north in np.arange(-half+3,half-2,4.1):
        for east in np.arange(-half+3,half-2,4.1):
            x,y=east+rng.uniform(-1.8,1.8),north+rng.uniform(-1.8,1.8)
            i,j=[round((p+half)*(grid-1)/(2*half)) for p in (x,y)]
            rail_y=track(x)[0]; offset=y-rail_y
            if wet[j,i] or abs(offset)<5.5 and x<mouth+8:continue
            if -19<offset<0 and -33<x<32:continue
            if y<-52 and abs(x)<38 and rng.random()<.77:continue
            if rng.random()<.12:continue
            group=math.sin(x*.115+math.sin(y*.17))+math.cos(y*.16+x*.042)+rng.uniform(-.76,.76)
            kind='scarlet' if group>.70 else 'gold' if group>-.55 else 'copper' if group>-1.5 else 'wood'
            # Borrow the station's cherry and peach planting for the spring view.
            # Preserve broad green forest behind the strip of trackside blossoms.
            if kind!='wood' and x<mouth+12 and 5.5<abs(offset)<26:kind+='Bloom'
            trees.append([round(x,2),round(y,2),kind,round(rng.uniform(.76,1.23),2)])
    # Low irregular shrub masses fill the woodland floor and conceal the cutting toe.
    for _ in range(1700):
        x,y=rng.uniform(-83,83),rng.uniform(-83,83);i,j=[round((p+half)*(grid-1)/(2*half)) for p in (x,y)]
        d=y-track(x)[0]
        if wet[j,i] or (abs(d)<3.7 and x<mouth+9) or abs(x-mouth)<6 and abs(d)<7:continue
        if -19<d<-3.7 and -33<x<32 and rng.random()<.54:continue
        patch=math.sin(.19*x+.26*y)+.72*math.cos(.13*y-.17*x)
        if patch>.02:trees.append([round(x,2),round(y,2),'undergrowth',round(rng.uniform(.64,1.40),2)])
    # Maple and sumac thickets along the upper edge and river-facing embankment.
    # Shorter vegetation in front preserves the view of the carriage windows.
    for _ in range(420):
        x=rng.uniform(-81,81);off=rng.choice([rng.uniform(7,18),rng.uniform(-26,-11)])
        y=track(x)[0]+off
        i,j=[round((p+half)*(grid-1)/(2*half)) for p in (x,y)]
        if wet[j,i] or abs(x-mouth)<7 and off<10:continue
        if rng.random()<.29+.19*math.sin(.21*x):continue
        trees.append([round(x,2),round(y,2),'thicket',round(rng.uniform(.75,1.43),2)])
    scene['trees']=trees
    carriages=[]
    for leading in (True,False):
        coach=Model(scene);coach.colours=m.colours
        make_coach(coach,leading);carriages.append(coach.faces)
    scene['life']={'faces':m.faces,'colours':m.colours,'guests':[]}
    scene['architecture']=m.roofs
    scene['railway']={'portalX':mouth,'bridgeWest':span[0],'track':[[float(x),round(float(track(x)[0]),3),round(float(track(x)[1]),3)] for x in np.arange(-half-28,half+29,1)],'cars':carriages}
