import json,base64,sys,numpy as np
from PIL import Image,ImageDraw
sc=json.load(open(sys.argv[1]));m=sc['meta'];n=m['grid'];d=m['cell'];half=m['half'];S=int(sys.argv[3]) if len(sys.argv)>3 else 3
H=np.frombuffer(base64.b64decode(sc['height']),'<u2').reshape(n,n)/10+m['low']
wd=np.frombuffer(base64.b64decode(sc['wd']),np.uint8).reshape(n,n)
cov=np.frombuffer(base64.b64decode(sc['cover']),np.uint8).reshape(n,n)
gy,gx=np.gradient(H,d);sh=np.clip(.5+(-gx*.5+gy*.6)*.5,0,1)   # light from the north-west (y up)
img=np.stack([sh*230]*3,-1)
img[cov==1]=img[cov==1]*np.array([.6,.85,.55])
img[wd>0]=img[wd>0]*np.array([.55,.75,1.0])
img=img[::-1].astype(np.uint8)  # row 0 = north
im=Image.fromarray(img).resize((n*S,n*S),Image.NEAREST);dr=ImageDraw.Draw(im)
P=lambda x,y:((x+half)/d*S,(half-y)/d*S)
col={'path':(150,90,40),'road':(60,60,60),'rail':(200,0,0),'flow':(0,0,200),'stream':(0,120,255)}
for k,ls in sc['lines'].items():
    for l in ls: dr.line([P(*p[:2]) for p in l if isinstance(p,list)],fill=col.get(k,(255,0,255)),width=2 if k!='rail' else 3)
for b in sc['buildings']: dr.polygon([P(*p) for p in b],outline=(0,0,0),fill=(240,200,160))
for p in sc['points']:
    x,y=P(p['x'],p['y']);dr.ellipse([x-4,y-4,x+4,y+4],fill=(255,0,0));dr.text((x+6,y-6),(p['name'] or p['kind'])[:24],fill=(0,0,0))
im.save(sys.argv[2]);print('elev min/max',H.min(),H.max())
# water level profile along the river axis (x = east)
for x in range(-120,121,10):
    i=int((x+half)/d);col_=H[:,i][wd[:,i]>0]
    if col_.size: print(f'x {x:4d}: water {col_.size:3d} cells, z 10/50/90% {np.percentile(col_,10):6.1f} {np.percentile(col_,50):6.1f} {np.percentile(col_,90):6.1f}')
