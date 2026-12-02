"""Fit illustrative joinery into surveyed facades. All dimensions below are metres."""
import base64
from array import array
from math import hypot
from statistics import median

from shapely.geometry import Polygon, Point, MultiPoint, box
from shapely.ops import triangulate, unary_union
from shapely.strtree import STRtree


def build_facades(scene):
    survey = scene['architecture']
    meta = scene['meta']
    grid = array('H', base64.b64decode(scene['height']))
    def ground(x, y):
        i, j = [min(meta['grid']-1, max(0, round((v+meta['half'])/meta['cell']))) for v in (x,y)]
        return grid[j*meta['grid']+i]*.1

    roofs, elevations, walls, spare = [], [], [], []
    for kind, *coords in survey:
        a,b,c = [coords[i:i+3] for i in (0,3,6)]
        if kind:
            footprint = Polygon([p[:2] for p in (a,b,c)])
            if footprint.area > .001:
                roofs.append(footprint)
                elevations.append((a,b,c))
            continue
        p,q = max(((a,b),(a,c),(b,c)),key=lambda e:hypot(e[1][0]-e[0][0],e[1][1]-e[0][1]))
        length = hypot(q[0]-p[0],q[1]-p[1])
        if length < .01:
            spare.append([0,*coords])
            continue
        ux,uy = (q[0]-p[0])/length,(q[1]-p[1])/length
        if ux < -.001 or (abs(ux)<.001 and uy<0):
            ux,uy = -ux,-uy
        nx,ny = -uy,ux
        offset = nx*p[0]+ny*p[1]
        if max(abs(nx*v[0]+ny*v[1]-offset) for v in (a,b,c)) > .04:
            spare.append([0,*coords])
            continue
        for g in walls:
            if abs(g[0]*uy-g[1]*ux)<.003 and max(abs(-g[1]*v[0]+g[0]*v[1]-g[2]) for v in (a,b,c))<.045:
                break
        else:
            g = [ux,uy,offset,[]]
            walls.append(g)
        g[3].append((a,b,c))
    roof_index = STRtree(roofs)
    def roof_height(x,y):
        high=-1000
        for i in roof_index.query(Point(x,y),predicate='intersects'):
            a,b,c = elevations[i]
            det=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1])
            u=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/det
            v=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/det
            high=max(high,c[2]+u*(a[2]-c[2])+v*(b[2]-c[2]))
        return high

    # Some surveyed roof parts include a narrow return between two volumes
    # sharing one outside wall. Hide a return only when the plaster continues
    # both above and below its full projection, including the ends.
    wall_planes=[]
    for ux,uy,offset,faces in walls:
        patches=[Polygon([(ux*p[0]+uy*p[1],p[2]) for p in f]) for f in faces]
        solid=unary_union([p for p in patches if p.area>.00001]).buffer(.02,join_style=2)
        wall_planes.append((ux,uy,offset,solid))
    def backed_return(coords):
        points=[coords[i:i+3] for i in (0,3,6)]
        for ux,uy,offset,solid in wall_planes:
            distances=[-uy*x+ux*y-offset for x,y,z in points]
            if max(map(abs,distances))>.32 or max(distances)-min(distances)<.04:
                continue
            # Ignore the normal overhang at the eaves. This test requires
            # actual wall area at least 15 cm above and below the tile.
            strip=MultiPoint([(ux*x+uy*y,z+dz) for x,y,z in points for dz in (-.15,.15)]).convex_hull
            if solid.covers(strip):return True
            # At an adjoining gable a short tip can run into the corner reveal.
            if strip.area and solid.buffer(.28).covers(strip) and solid.intersection(strip).area>.94*strip.area:
                return True
        return False
    exterior_roofs=[r for r in survey if r[0] and not backed_return(r[1:])]
    cuts, openings, doors = list(spare), [], []
    for ux,uy,offset,faces in walls:
        nx,ny=-uy,ux
        def xy(u,d=0):
            return ux*u+nx*(offset+d),uy*u+ny*(offset+d)
        def project(p):
            return ux*p[0]+uy*p[1],p[2]
        polygons=[Polygon([project(p) for p in f]) for f in faces]
        wall=unary_union([p for p in polygons if p.area>.00001]).buffer(.012,join_style=2).buffer(-.012,join_style=2)
        if wall.is_empty:
            continue
        pieces=list(wall.geoms) if wall.geom_type=='MultiPolygon' else [wall]
        holes=[]
        for part in pieces:
            left,bottom,right,top=part.bounds
            span=right-left
            if span<2 or top-bottom<2.6:
                continue
            centre=(left+right)/2
            bays=max(1,round(span/3.35))
            stations=[left+span*(i+.5)/bays for i in range(bays)]
            sign=min((-1,1),key=lambda s:sum(roof_height(*xy(u,s*1.1)) for u in stations))
            terrain=[ground(*xy(u,sign*.65)) for u in stations]
            datum=max(bottom,median(terrain))
            eaves=median([max(p[1] for p in poly.exterior.coords) for poly in polygons if poly.area>.05] or [top])
            stories=max(1,round((min(top,eaves)-datum)/3.15))
            pitch=min(3.55,max(2.85,(min(top,eaves)-datum)/stories))
            entry=min(range(bays),key=lambda i:abs(stations[i]-centre)+abs(terrain[i]-datum)*1.3)
            for level in range(stories+1):
                attic=level==stories
                for i,u in enumerate(stations):
                    if attic and i!=entry:continue
                    x,y=xy(u)
                    door=level==0 and i==entry and span>=3 and all(hypot(x-a,y-b)>13 for a,b in doors)
                    w,h=(1.33,2.28) if door else ((.64,.83) if attic else (1.02,1.49))
                    sill=max(bottom+.025,terrain[i]+.05) if door else datum+level*pitch+(.35 if attic else .89)
                    shutter=not door and not attic and span/bays>=2.8
                    border=.54 if shutter else .17
                    guard=box(u-w/2-border,sill-(.008 if door else .22),u+w/2+border,sill+h+.34)
                    if not part.buffer(.002).covers(guard):continue
                    # Reject apertures hidden or cut by an adjoining wing or a sloping bank.
                    if any(min(roof_height(*xy(test,sign*d)) for d in (.65,1.35))>sill-.18 for test in (u-w/2-border,u,u+w/2+border)):
                        continue
                    if not door and max(ground(*xy(v,sign*.5)) for v in (u-w/2,u+w/2))>sill-.16:continue
                    hole=box(u-w/2,sill,u+w/2,sill+h)
                    if any(guard.intersects(old) for old in holes):continue
                    holes.append(hole)
                    openings.append([round(v,4) for v in [x,y,sill,ux,uy,sign,w,h,int(door),int(shutter)]])
                    if door: doors.append((x,y))
        # Slice each convex survey triangle at the jambs. Within a strip every
        # opening spans its full width, so the remaining fragments are convex.
        for face,tri in zip(faces,polygons):
            if tri.area<.00001:continue
            overlaps=[h for h in holes if tri.intersects(h)]
            if not overlaps:
                cuts.append([0,*sum((list(v) for v in face),[])])
                continue
            lo,bottom,hi,top=tri.bounds
            xs=sorted({lo,hi,*(v for h in overlaps for v in (h.bounds[0],h.bounds[2]) if lo<v<hi)})
            remainder=tri.difference(unary_union(overlaps))
            for l,r in zip(xs,xs[1:]):
                cell=remainder.intersection(box(l,bottom-.1,r,top+.1))
                for t in triangulate(cell):
                    if t.area<.00001 or not cell.covers(t.representative_point()):continue
                    row=[0]
                    for u,z in list(t.exterior.coords)[:3]:
                        row.extend(round(v,4) for v in (*xy(u),z))
                    cuts.append(row)
    return {'walls':cuts,'roofs':exterior_roofs,'openings':openings}
