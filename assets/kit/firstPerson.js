// Street view shares the atlas geometry and painted facades and projects them from the walker.
function streetTriangulate(points) {
  if(points.length<3)return [];
  const n=vNewell(points);
  if(!n)return [];
  const axis=[0,1,2].sort((a,b)=>Math.abs(n[b])-Math.abs(n[a]))[0];
  const xy=points.map(p=>[p[(axis+1)%3],p[(axis+2)%3]]);
  const side=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const signed=xy.reduce((sum,p,i)=>{
    const q=xy[(i+1)%xy.length];return sum+p[0]*q[1]-p[1]*q[0];
  },0);
  if(Math.abs(signed)<1e-8)return [];
  const direction=Math.sign(signed),left=xy.map((_,i)=>i),triangles=[];
  while(left.length>3){
    const ear=left.findIndex((b,i)=>{
      const a=left[(i+left.length-1)%left.length],c=left[(i+1)%left.length];
      return side(xy[a],xy[b],xy[c])*direction>1e-8 && !left.some(k=>
        k!==a&&k!==b&&k!==c&&side(xy[a],xy[b],xy[k])*direction>1e-8&&
        side(xy[b],xy[c],xy[k])*direction>1e-8&&side(xy[c],xy[a],xy[k])*direction>1e-8);
    });
    if(ear<0)break;
    triangles.push(left[(ear+left.length-1)%left.length],left[ear],left[(ear+1)%left.length]);
    left.splice(ear,1);
  }
  if(left.length===3)triangles.push(...left);
  return triangles;
}

const streetRGB=hex=>{
  const colour=/^#[\da-f]{3}$/i.test(hex)?'#'+[...hex.slice(1)].map(c=>c+c).join(''):hex;
  return [1,3,5].map(i=>(parseInt(colour.slice(i,i+2),16)||0)/255);
};

function streetBatch(canvas=null){
  const vertices=[];
  return {
    canvas,vertices,repeat:false,
    face(points,colour,uv,meshId=0){
      const rgb=streetRGB(colour);
      const indices=points.length===3?[0,1,2]:streetTriangulate(points);
      for(const i of indices)vertices.push(...points[i],...rgb,...(uv?.[i]||[0,0]),meshId);
    }
  };
}

function streetGeometry(batches){
  const plain=batches[0],size=2048;
  let atlas,ctx,left,top,row;
  function nextAtlas(){
    atlas=streetBatch(makeSurface(size,size));
    batches.push(atlas);ctx=atlas.canvas.getContext('2d');left=top=2;row=0;
  }
  return {
    meshId:0,
    face(points,colour){if(typeof colour==='string')plain.face(points,nightCol(colour),null,this.meshId)},
    elevation(id,colour){
      const F=facades[id],height=F.h-F.z;
      const end=[F.start[0]+F.along[0]*F.len,F.start[1]+F.along[1]*F.len];
      const quad=[[...F.start,F.h],[...end,F.h],[...end,F.z],[...F.start,F.z]];
      if(height<=0||F.len<=0)return;
      const w=Math.max(4,Math.min(640,Math.ceil(F.len*14))),h=Math.max(4,Math.min(640,Math.ceil(height*14)));
      if(!atlas)nextAtlas();
      if(left+w+2>size){left=2;top+=row+4;row=0}
      if(top+h+2>size)nextAtlas();
      ctx.setTransform(w/F.len,0,0,h/height,left,top);
      ctx.fillStyle=nightCol(colour);ctx.fillRect(0,0,F.len,height);
      paintSingaporeElevation(ctx,id,true);
      const x0=(left+.5)/size,x1=(left+w-.5)/size,y0=(top+.5)/size,y1=(top+h-.5)/size;
      atlas.face(quad,'#ffffff',[[x0,y0],[x1,y0],[x1,y1],[x0,y1]],this.meshId);
      left+=w+4;row=Math.max(row,h);
    },
    rod(a,b,r,colour){
      if(typeof colour!=='string'||r<.006||Math.hypot(...sub(b,a))<.002)return;
      const d=norm(sub(b,a)),u=norm(cross(d,Math.abs(d[2])>.9?[1,0,0]:[0,0,1])),v=cross(d,u);
      const rings=[a,b].map(p=>Array.from({length:6},(_,i)=>{
        const q=i*Math.PI/3;return p.map((x,j)=>x+r*(Math.cos(q)*u[j]+Math.sin(q)*v[j]));
      }));
      const [lo,hi]=rings,material=soft(colour);
      for(let i=0;i<6;i++){
        const j=(i+1)%6,q=(i+.5)*Math.PI/3;
        const n=u.map((x,k)=>x*Math.cos(q)+v[k]*Math.sin(q));
        this.face([lo[i],lo[j],hi[j],hi[i]],tone(n,material));
      }
      this.face(lo,material.d);this.face(hi,material.l);
    },
    round(c,r,material){
      const rings=Array.from({length:5},(_,i)=>Array.from({length:8},(_,j)=>{
        const a=(i-2)*Math.PI/4,b=j*Math.PI/4;
        return [c[0]+r[0]*Math.cos(a)*Math.cos(b),c[1]+r[1]*Math.cos(a)*Math.sin(b),c[2]+r[2]*Math.sin(a)];
      }));
      for(let i=0;i<4;i++)for(let j=0;j<8;j++){
        const k=(j+1)%8,a=(i-1.5)*Math.PI/4,b=(j+.5)*Math.PI/4;
        this.face([rings[i][j],rings[i][k],rings[i+1][k],rings[i+1][j]],
          tone([Math.cos(a)*Math.cos(b),Math.cos(a)*Math.sin(b),Math.sin(a)],material));
      }
    }
  };
}

function withStreetGeometry(geometry,draw){
  streetMesh=geometry;
  try{draw()}finally{streetMesh=null}
}

function paintStreetMarkings(ctx,colour){
  ctx.fillStyle=colour;
  for(const [lanes,step,start,width,length] of [[CENTER,7.4,3,.15,2.9],[CROSSING,1.1,.4,2.4,.46]]){
    for(const lane of lanes)for(let s=start;s<lane.len-length/2;s+=step){
      const {p,d}=tAt(lane,s);
      ctx.save();ctx.translate(...p);ctx.rotate(Math.atan2(d[1],d[0]));ctx.fillRect(-length/2,-width/2,length,width);ctx.restore();
    }
  }
}

function streetGround(){
  const size=2048,canvas=makeSurface(size,size),ctx=canvas.getContext('2d'),pixel=size/(2*HALF);
  ctx.setTransform(pixel,0,0,pixel,size/2,size/2);
  function paint(groups,colour){
    ctx.fillStyle=nightCol(colour);
    for(const rings of groups){
      ctx.beginPath();
      for(const ring of rings){
        if(ring.length<3)continue;
        ctx.moveTo(...ring[0]);for(let i=1;i<ring.length;i++)ctx.lineTo(...ring[i]);ctx.closePath();
      }
      ctx.fill('evenodd');
    }
  }
  paint([[BASE_CORNERS]],GROUND);
  paint(SCENE.lawns.map(l=>l.r),GRASS);paint(WATERS,WATER);
  paint(SCENE.sand||[],SEASON.snow?snowy(PAL.sand,.8):PAL.sand);
  paint(SCENE.walk,WALK);paint(SCENE.paths,PAVE);paint(SCENE.roads,ROAD);
  paint(SCENE.quay||[],SEASON.snow?'#f4f1ea':PAL.quay);
  paintGroundInk(ctx,true);
  paintStreetMarkings(ctx,nightCol(SEASON.snow?'#f7f3ea':PAL.marking));
  ctx.fillStyle=SEASON.night?'#28244140':'#5b4a6730';
  ctx.beginPath();
  for(const m of models){
    const dx=-SUN[0]*Math.min(m.h,24)*.6,dy=-SUN[1]*Math.min(m.h,24)*.6;
    const ring=hull(m.fp.concat(m.fp.map(([x,y])=>[x+dx,y+dy])));
    if(ring.length<3)continue;
    ctx.moveTo(...ring[0]);for(let i=1;i<ring.length;i++)ctx.lineTo(...ring[i]);ctx.closePath();
  }
  ctx.fill();
  const batch=streetBatch(canvas);
  batch.face(atZ(BASE_CORNERS,-.035),'#ffffff',BASE_CORNERS.map(([x,y])=>[(x+HALF)/(2*HALF),(y+HALF)/(2*HALF)]));
  return batch;
}

function streetTrees(mesh,terrain){
  for(const tr of TREES){
    const {x,y,h,ext,i}=tr,look=treeLook(tr),bark=tr.rule.bark||'#7c6555';
    const trunk=Math.max(.08,Math.min(.25,h*.022)),base=terrain?.heightAt(x,y)||0;
    mesh.rod([x,y,base],[x,y,base+h*.82],trunk,bark);
    for(let j=0;j<5;j++){
      const a=j*Math.PI*2/5+i,r=.44*ext;
      mesh.rod([x,y,base+h*(.36+j*.038)],[x+r*Math.cos(a),y+r*Math.sin(a),base+h*(.64+j*.03)],trunk*.52,bark);
    }
    if(look.keep<.23)continue;
    for(let j=0;j<7;j++){
      const a=j*Math.PI*2/6+i,r=j?ext*.43:0,scale=j?.51:.67;
      const z=base+h*(j?.65+rnd(i*2.1+j)*.17:.83);
      mesh.round([x+r*Math.cos(a),y+r*Math.sin(a),z],
        [ext*scale,ext*scale,h*(j?.19:.22)],(j%3===0&&look.m2)||look.m||tr.m);
    }
  }
}

function streetActors(time,visible,walker,animatedDecor=false){
  const actors=streetBatch(),mesh=streetGeometry([actors]);
  const people=[];
  const person=a=>people.push(a);
  withStreetGeometry(mesh,()=>{
    for(const a of TRAFFIC.to(time)){
      if(a.alpha<.3||!visible(a))continue;
      if(a.kind==='car')carDraw(a);
      else if(a.kind==='ped')person(a);
      else{
        bikeDraw(a,time);
        const [px,py]=a.p,[dx,dy]=a.d;
        for(const side of [-.55,.55])mesh.round([px+side*dx,py+side*dy,.34],[.32,.12,.33],soft('#504850'));
      }
    }
    if(animatedDecor)for(const item of decorations())if(item.anim)item.draw(time);
    if(walker){
      const ring=radius=>atZ(polygon(...walker.p,radius,16),.025);
      const outer=ring(.53),inner=ring(.46);
      for(let i=0;i<outer.length;i++){
        const j=(i+1)%outer.length;
        mesh.face([outer[i],outer[j],inner[j],inner[i]],'#fff3c4');
      }
      person({...PLAYER_LOOK,...walker});
    }
    if(people.length){
      // The figures are posed in world space, including each foot on sloped
      // planks. Drape only the vehicles and decorations that precede them.
      actors.groundEnd=actors.vertices.length;
      if(CITY.taiO)taiOWalkers(people,actors,mesh);
      else if(SCENE.terrain){
        const surface=getCityTerrain();
        for(const a of people)drawAtTerrainHeight([actors],()=>pedestrian(a,time),surface.walkHeight(...a.p));
      }else for(const a of people)pedestrian(a,time);
    }
  });
  return actors;
}

// Plain hulls don't need atlas coordinates. Pack the local bow/beam axes
// there and mark the batch with a negative id so a single mesh can bob and
// rock on the GPU. The cached shadow stays at the mooring.
function placeMooredBoats(batch,drawPlaced,groundUnder){
  const v=batch.vertices;
  for(const [i,boat] of BOATS.entries()){
    if(SEASON.boats!=null&&rnd(i*5.31+2.7)>=SEASON.boats)continue;
    const start=v.length;
    drawPlaced(boat,groundUnder(boat));
    const b=SCENE.boats[i],angle=b.a*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
    for(let j=start;j<v.length;j+=9){
      const dx=v[j]-b.x,dy=v[j+1]-b.y;
      v[j+6]=dx*c+dy*s;v[j+7]=-dx*s+dy*c;v[j+8]=-2-i;
    }
  }
}
const BOAT_MOTION=`
uniform float seconds;
vec3 mooredPosition(vec3 pos,vec2 offsets,float id){
  if(id<=-2.){
    float phase=seconds*1.37+id*2.39;
    pos.z+=-.17+.06*sin(phase)+dot(offsets,vec2(.014*sin(phase*.75),.044*cos(phase*1.48)));
  }
  return pos;
}
`;

// Draw sky only where the street left far depth untouched. Rain is a
// camera-centred volume of world-anchored streaks, occluded by the buildings.
function createStreetWeather(gl,link,uniforms){
  const sky=link(`#version 300 es
uniform vec3 forward,rightward,upward;
out vec3 ray;
void main(){
  vec2 q=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
  ray=forward+q.x*rightward+q.y*upward;
  gl_Position=vec4(q,1.,1.);
}`,`#version 300 es
precision highp float;
in vec3 ray;
uniform vec3 horizon,zenith,sun;
uniform float seconds,brightness;
out vec4 pixel;
${WATERFALL_SHADER}
void main(){
  vec3 d=normalize(ray);
  float high=smoothstep(-.04,.65,d.z);
  vec3 colour=mix(horizon,zenith,sqrt(high));
  vec2 cloud=d.xy/(.19+max(0.,d.z))*1.25+vec2(seconds*.008,0.);
  float mist=flowNoise(cloud)*.70+flowNoise(cloud*3.1)*.30;
  colour+=mix(horizon,vec3(1.),.3)*smoothstep(.4,.83,mist)*high*.17;
  float glow=max(.0,dot(d,sun));
  colour+=vec3(1.,.68,.29)*(pow(glow,20.)*.30+pow(glow,440.)*.42)*brightness;
  // Distant, illustrative ridgelines follow azimuth around the viewer.
  // Extend the lower slope to the bottom of the sky so no horizon gap opens.
  if(${Boolean(CITY.taiO)}&&d.z<.37){
    vec2 bearing=d.xy/max(length(d.xy),.001);
    float fine=flowNoise(bearing*41.);
    float ridge=.12+.17*flowNoise(bearing*4.2)+.046*flowNoise(bearing*18.)+.019*fine;
    float hill=.025+.14*flowNoise(bearing*6.5+11.)+.036*flowNoise(bearing*20.+1.)+.015*fine;
    float mistBand=1.-smoothstep(.0,.24,d.z);
    vec3 farTint=mix(zenith,horizon,.57+.23*mistBand);
    vec3 nearTint=mix(zenith,horizon,.21+.29*mistBand)*vec3(.78,.90,.92);
    colour=mix(colour,farTint,1.-smoothstep(ridge-.004,ridge+.004,d.z));
    colour=mix(colour,nearTint,1.-smoothstep(hill-.003,hill+.003,d.z));
  }
  pixel=vec4(colour,1.);
}`);
  const rain=link(`#version 300 es
uniform vec3 eye,rightward,upward,forward;
uniform vec2 planes;
uniform float seconds;
out vec2 worldXY;
out float opacity;
void main(){
  float id=float(gl_VertexID/2);
  vec3 seed=fract(sin((id+1.)*vec3(173.7,89.23,41.59))*28435.79);
  vec3 area=vec3(26.,26.,16.);
  vec3 speed=vec3(-1.3,.5,-9.-seed.x*2.5);
  vec3 p=mod((seed+.5)*area+speed*seconds-eye,area)-area*.5;
  float tail=float(gl_VertexID%2);
  p-=tail*.029*speed;
  worldXY=p.xy+eye.xy;
  float z=dot(p,forward);
  opacity=(.27-.18*tail)*smoothstep(.45,2.3,z)*(1.-smoothstep(7.,13.,length(p)));
  gl_Position=vec4(dot(p,rightward),dot(p,upward),planes.x*z+planes.y,z);
}`,`#version 300 es
precision highp float;
in float opacity;
in vec2 worldXY;
uniform vec4 bounds;
uniform sampler2D indoors;
out vec4 pixel;
void main(){
  if(bounds.z>0.){
    vec2 p=(worldXY-bounds.xy)/bounds.zw;
    if(all(greaterThanEqual(p,vec2(0.)))&&all(lessThanEqual(p,vec2(1.)))&&texture(indoors,p).r>.53)discard;
  }
  pixel=vec4(.79,.91,1.,opacity);
}`);
  const common=['forward','rightward','upward','seconds'];
  const s=uniforms(sky,[...common,'horizon','zenith','sun','brightness']);
  const r=uniforms(rain,[...common,'eye','planes','bounds','indoors']);
  return (m,inside,eye,forward,right,up,[fx,fy],planes,mask)=>{
    const weather=harbourWeather(),rainAmount=harbourRain();
    function camera(program,u,scaleX,scaleY){
      gl.useProgram(program);
      gl.uniform3fv(u.forward,forward);
      gl.uniform3fv(u.rightward,right.map(k=>k*scaleX));
      gl.uniform3fv(u.upward,up.map(k=>k*scaleY));
      gl.uniform1f(u.seconds,m.time);
    }
    gl.depthMask(false);gl.depthFunc(gl.LEQUAL);
    camera(sky,s,1/fx,1/fy);
    gl.uniform3fv(s.horizon,streetRGB(weather.horizon));
    gl.uniform3fv(s.zenith,streetRGB(weather.zenith));
    gl.uniform3fv(s.sun,harbourSun());
    gl.uniform1f(s.brightness,(1-weather.night)*(1-.86*rainAmount));
    gl.drawArrays(gl.TRIANGLES,0,3);
    if(rainAmount&&(!inside||mask)){
      camera(rain,r,fx,fy);
      gl.uniform1i(r.indoors,1);
      gl.uniform4fv(r.bounds,mask?.bounds||[0,0,0,0]);
      gl.uniform3fv(r.eye,eye);gl.uniform2fv(r.planes,planes);
      gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.LINES,0,2*Math.round(rainAmount*2100));
      gl.disable(gl.BLEND);
    }
    gl.depthMask(true);gl.depthFunc(gl.LESS);
  };
}

function createStreetRenderer(withRealism=typeof REALISTIC_DAYLIGHT==='string'){
  const canvas=makeSurface(1,1),gl=canvas.getContext('webgl2',{alpha:false,antialias:true});
  if(!gl)return null;
  const terrain=SCENE.terrain?getCityTerrain():null;
  const harbour=Boolean(CITY.taiO)&&withRealism;
  const windowUniforms=`
uniform float interiorBuilding;
uniform bool clipRoomVolume;
uniform int windowCount;
uniform sampler2D interiorMask;
uniform vec4 maskBounds;
uniform vec2 maskHeight;
uniform vec4 windowEnds[24];
uniform vec2 windowHeight[24];
`;
  const vert=`#version 300 es
layout(location=0) in vec3 pos;
layout(location=1) in vec3 colour;
layout(location=2) in vec2 uv;
layout(location=3) in float buildingId;
uniform vec3 eye,rightward,upward,forward;
uniform vec2 focal;
uniform vec2 planes;
out vec3 ink;
out vec2 tex;
out float distanceToEye;
out vec3 worldPosition;
flat out float mesh;
${BOAT_MOTION}
void main(){
  worldPosition=mooredPosition(pos,uv,buildingId);
  vec3 d=worldPosition-eye;
  float z=dot(d,forward);
  gl_Position=vec4(dot(d,rightward)*focal.x,dot(d,upward)*focal.y,planes.x*z+planes.y,z);
  distanceToEye=z;ink=colour;tex=uv;mesh=buildingId;
}`;
  const windowClipping=`bool roomMaskAt(vec2 xy){
  vec2 p=(xy-maskBounds.xy)/maskBounds.zw;
  return all(greaterThanEqual(p,vec2(0.))) && all(lessThanEqual(p,vec2(1.))) && texture(interiorMask,p).r>.53;
}
bool clippedFacade(vec3 worldPosition,float mesh){
  // Building parts, foundations and independently authored street props
  // can have different mesh IDs. Excise the occupied volume in both passes.
  if(clipRoomVolume && worldPosition.z>maskHeight.x && worldPosition.z<maskHeight.y
     && roomMaskAt(worldPosition.xy))return true;
  if(interiorBuilding>0. && mesh==interiorBuilding){
    for(int i=0;i<windowCount;i++){
      vec2 heights=windowHeight[i];
      if(worldPosition.z<heights.x || worldPosition.z>heights.y)continue;
      vec2 a=windowEnds[i].xy, side=windowEnds[i].zw-a, delta=worldPosition.xy-a;
      float along=dot(delta,side)/dot(side,side);
      if(along>=0. && along<=1. && length(delta-along*side)<.15)return true;
    }
  }
  return false;
}
`;
  const roomLightSource=`
uniform bool realisticScene;
uniform int surfaceType,lampsCount;
uniform float daylight,shadowRange,seconds,fallsLight;
uniform vec3 roomSun,roomSunRight,roomSunUp,shadowCentre;
uniform sampler2D roomShadow,contactMap,roomPools;
uniform bool hasPools;
uniform vec2 roomLevels;
uniform vec3 lampTint;
uniform float lampPower[8];
uniform vec4 contactBounds;
uniform vec3 lamps[8];
${harbour?'uniform int pendants;':''}
float litBySun(vec3 p,vec3 n){
  vec3 d=p-shadowCentre;
  vec3 spot=.5+.5*vec3(dot(d,roomSunRight),dot(d,roomSunUp),-dot(d,roomSun))/shadowRange;
  if(any(lessThan(spot,vec3(0.)))||any(greaterThan(spot,vec3(1.))))return 1.;
  vec2 texel=1./vec2(textureSize(roomShadow,0));
  float total=0.,bias=mix(.00105,.00038,max(0.,dot(n,roomSun)));
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    total+=spot.z-bias<=texture(roomShadow,spot.xy+vec2(x,y)*texel).r?1.:0.;
  }
  return total/9.;
}
vec3 roomColour(vec3 base){
  vec3 n=normalize(cross(dFdx(worldPosition),dFdy(worldPosition)));
  vec3 look=normalize(eye-worldPosition);
  if(dot(n,look)<0.)n=-n;
  float sun=max(0.,dot(n,roomSun))*litBySun(worldPosition,n);
  if(surfaceType==6)return mix(base,vec3(1.,.90,.68),.55);
  if(surfaceType==7&&base.b-base.r>.15&&base.g-base.r>.15){
    ${harbour?'return harbourWater(worldPosition,look,roomSun,seconds,sun);':`
    vec2 disturbance;
    vec3 water=river(worldPosition,look,roomSun,seconds,sun,disturbance);
    return waterfall(water,base,worldPosition,n,seconds,daylight,fallsLight);`}
  }
  if(surfaceType==0||surfaceType==7){
    if(surfaceType==7)base=exposedRock(base,worldPosition,n);
    ${harbour?`
    float detail=.90+.2*flowNoise(worldPosition.xy*2.1+worldPosition.z);
    return harbourSurface(base,worldPosition,n,look,sun,detail,surfaceType==7,mesh==-1.,tex);`:`
    return streetSurface(base,worldPosition,n,look,sun,1.,surfaceType==7);`}
  }
  if(hasPools){
    vec2 uv=clamp((worldPosition.xy-contactBounds.xy)/contactBounds.zw,vec2(0.),vec2(1.));
    vec2 border=n.xy*1.35/vec2(textureSize(roomPools,0));
    vec3 field=texture(roomPools,uv+border).rgb;
    float h=worldPosition.z-roomLevels.x,top=roomLevels.y-worldPosition.z;
    float down=max(0.,n.z),side=1.-abs(n.z);
    float ao=texture(contactMap,uv).r;
    float sky=field.r*(.18+.82*daylight);
    float cone=field.g*mix(1.30,.90,daylight);
    float low=field.b*mix(1.17,.81,daylight)*(1.-smoothstep(1.30,2.32,h)*.87);
    float glaze=surfaceType==9?.28:surfaceType==5?.071:surfaceType==1?.04:.021;
    // Even an enclosed room gets diffuse bounce. Cooler sky and warm pools
    // stay independent, and a wall can occlude one without killing the other.
    float fill=(.21+.105*daylight)*(.89+.17*down+.095*n.y-.05*n.x);
    vec3 light=vec3(.92,.96,1.04)*fill;
    light+=vec3(.58,.80,1.08)*sky*(.61+.29*down+.13*side);
    light+=vec3(1.,.853,.646)*sun*daylight;
    light+=lampTint*cone*(.30+.54*down+.19*side+.22*smoothstep(1.4,2.35,h));
    light+=vec3(1.38,.81,.35)*low*(.64+.34*down+.13*side);
    // Shadow under rails, close to skirting and at actual feet rather than
    // across the entire space reserved for chairs.
    light*=mix(.65,1.,smoothstep(0.,.24,min(top,h)))*side+(1.-side);
    light*=mix(.18+.82*ao,1.,smoothstep(.025,.42,h));
    float shine=pow(max(0.,dot(reflect(-roomSun,n),look)),21.)*glaze*sun*daylight;
    float bloom=0.,reach=length(worldPosition-eye);
    for(int i=0;i<lampsCount;i++){
      vec3 d=lamps[i]-worldPosition;
      float sq=max(.0001,dot(d,d)),power=abs(lampPower[i]);
      vec3 dir=d*inversesqrt(sq);
      bool task=lampPower[i]<0.;
      float local=task?low:cone;
      float angle=max(0.,dot(dir,n));
      float incidence=task?1.:smoothstep(.06,.88,dir.z);
      float g=power*incidence*min(1.,local*3.)/(1.+sq*(task?3.4:.61));
      light+=vec3(.77,.48,.24)*g*angle;
      shine+=glaze*pow(max(0.,dot(reflect(-dir,n),look)),surfaceType==9?27.:16.)*g;
      // The visible surface must lie behind the light along this view ray.
      float along=dot(d,look);
      if(along>.012&&along<reach-.1){
        vec3 drift=d-look*along;
        float width=task?.185:.279,falloff=dot(drift,drift)/(width*width);
        bloom+=power*(task?.32:.26)/((1.+falloff)*(1.+falloff*.42));
      }
    }
    vec3 lin=pow(base,vec3(2.2))*light+vec3(1.,.84,.59)*shine;
    // Soft shoulder protects light walls in the sliver of direct sun.
    vec3 shoulder=max(vec3(0.),lin-.60);
    lin=min(lin,vec3(.60))+shoulder/(1.+2.32*shoulder);
    vec3 colour=pow(max(vec3(0.),lin),vec3(1./2.2));
    return colour+vec3(1.,.69,.36)*bloom*(1.-.40*daylight);
  }
  float windows=0.;
  for(int i=0;i<windowCount;i++){
    vec4 ends=windowEnds[i];
    vec3 pos=vec3((ends.xy+ends.zw)*.5,(windowHeight[i].x+windowHeight[i].y)*.5);
    vec3 ray=pos-worldPosition;
    float sq=dot(ray,ray);
    float strength=min(1.55,length(ends.zw-ends.xy)*.29);
    windows+=strength*(.38+.62*max(0.,dot(n,normalize(ray))))/(1.+sq*.23);
  }
  float lamp=0.;
  ${harbour?'float bloom=0.,reach=length(worldPosition-eye);':''}
  for(int i=0;i<lampsCount;i++){
    vec3 d=lamps[i]-worldPosition;
    float sq=dot(d,d);
    ${harbour?`if(pendants>0){
      // A pendant throws light down through the shade. The two small
      // lanterns spill onto the cabinet, tea service and adjacent wall.
      bool low=i>=pendants;
      vec3 dir=d*inversesqrt(max(.001,sq));
      float angle=.19+.81*max(0.,dot(n,dir));
      float cone=low?1.:.10+.16*smoothstep(-.6,.18,dir.z)+.74*smoothstep(.24,.97,dir.z);
      lamp+=angle*cone*(low?2.24/(1.+sq*4.8):2.05/(1.+sq*.54));
      // Only scatter light when the visible fragment is behind the lamp.
      float along=dot(d,look);
      if(along>-.035&&along<reach-.1){
        vec3 drift=d-look*along;
        float width=low?.14:.295;
        float falloff=dot(drift,drift)/(width*width);
        bloom+=(low?.36:.55)/((1.+falloff)*(1.+falloff*.4));
      }
      continue;
    }`:''}
    float side=smoothstep(-.06,.56,d.z);
    lamp+=side*(.33+.67*max(0.,dot(n,normalize(d))))*.78/(1.+sq*1.02);
  }
  float natural=min(.83,windows)*daylight;
  float ambientTone=.21+.065*max(n.z,0.);
  vec3 light=vec3(ambientTone)*mix(.69,1.,daylight)+vec3(.51,.68,.79)*natural;
  light+=vec3(.89,.77,.63)*sun*daylight;
  light+=vec3(.95,.68,.43)*min(.85,lamp)*mix(.88,.71,daylight);
  ${harbour?`if(pendants>0){
    vec3 skyLight=vec3(.38,.56,.90)*min(1.,windows)*(.13+.75*daylight);
    vec3 fill=mix(vec3(.068,.078,.113),vec3(.15,.18,.225),daylight);
    vec3 brass=vec3(1.,.613,.299)*(1.17-.79*daylight);
    light=fill+skyLight+vec3(.96,.79,.54)*sun*daylight+brass*lamp;
  }`:''}
  if(surfaceType==1){
    vec2 uv=(worldPosition.xy-contactBounds.xy)/contactBounds.zw;
    float contact=texture(contactMap,clamp(uv,vec2(0.),vec2(1.))).r;
    light*=.23+.77*contact;
  }
  float glaze=surfaceType==1?.075:surfaceType==5?.049:.017;
  vec3 shine=vec3(.91,.85,.69)*pow(max(0.,dot(reflect(-roomSun,n),look)),15.)*glaze*sun*daylight;
  vec3 shaded=pow(max(vec3(0.),pow(base,vec3(2.2))*light+shine),vec3(1./2.2));
  ${harbour?'if(pendants>0)shaded+=vec3(1.,.61,.23)*bloom*(1.-.71*daylight);':''}
  return shaded;
}
`;
  const frag=`#version 300 es
precision highp float;
uniform bool textured;
uniform sampler2D image;
uniform vec3 sky;
${windowUniforms}
uniform vec3 eye;
uniform vec2 hazeRange;
in vec3 ink;
in vec2 tex;
in float distanceToEye;
in vec3 worldPosition;
flat in float mesh;
out vec4 pixel;
${windowClipping}
${withRealism?REALISTIC_DAYLIGHT+WATERFALL_SHADER+ROCK_SHADER+RAIN_RINGS+(harbour?HARBOUR_SHADER:STREET_SKY)+roomLightSource:''}
void main(){
  ${harbour?'if(surfaceType==8){pixel=harbourOverlay(tex,ink.rg);return;}':''}
  if(clippedFacade(worldPosition,mesh))discard;
  vec3 c=ink;
  if(textured)c*=texture(image,tex).rgb;
  ${withRealism?'if(realisticScene)c=roomColour(c);':''}
  pixel=vec4(mix(c,sky,smoothstep(hazeRange.x,hazeRange.y,distanceToEye)*.67),1.);
}`;
  function shader(type,source){
    const object=gl.createShader(type);
    gl.shaderSource(object,source);gl.compileShader(object);
    if(!gl.getShaderParameter(object,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(object));
    return object;
  }
  function link(v,f){
    const p=gl.createProgram(),vs=shader(gl.VERTEX_SHADER,v),fs=shader(gl.FRAGMENT_SHADER,f);
    gl.attachShader(p,vs);gl.attachShader(p,fs);gl.linkProgram(p);
    gl.deleteShader(vs);gl.deleteShader(fs);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
    return p;
  }
  const program=link(vert,frag);
  const maskNames=['interiorBuilding','clipRoomVolume','windowCount','interiorMask','maskBounds','maskHeight','windowEnds[0]','windowHeight[0]'];
  const lightNames=['roomSun','roomSunRight','roomSunUp','shadowRange','shadowCentre'];
  const uniforms=(p,names)=>Object.fromEntries(names.map(k=>[k,gl.getUniformLocation(p,k)]));
  const uniform=uniforms(program,['eye','rightward','upward','forward','focal','planes','textured','image','sky','hazeRange',...maskNames,...lightNames,'realisticScene','surfaceType','roomShadow','contactMap','contactBounds','daylight','seconds','fallsLight','lampsCount','lamps[0]','lampPower[0]','roomLevels','lampTint','hasPools','roomPools','pendants']);
  const actorBuffer=gl.createBuffer();
  const applyHarbour=harbour&&harbourLighting(gl,program);
  const applyClimate=!harbour&&withRealism&&streetClimate(gl,program);
  const drawWeather=withRealism&&createStreetWeather(gl,link,uniforms);
  const drawOverlays=harbour&&taiOOverlays(gl,terrain);
  // Bind a complete texture even when the mask branch is inactive.
  const emptyMask=gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D,emptyMask);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
  gl.activeTexture(gl.TEXTURE0);
  let homeLights,roomRig;
  let season,sceneRealism=false,staticBatches=[],ground,indoorId,indoorBatches=[],windowEnds,windowHeight,mask,lightMap,lightRoomId;
  function load(batch){
    const buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(batch.vertices),gl.STATIC_DRAW);
    let texture=null;
    if(batch.canvas){
      texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
      const wrap=batch.repeat?gl.REPEAT:gl.CLAMP_TO_EDGE,mipped=batch===ground||batch.repeat;
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,wrap);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,wrap);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,mipped?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,batch.canvas);
      if(mipped)gl.generateMipmap(gl.TEXTURE_2D);
    }
    return {buffer,texture,count:batch.vertices.length/9,surface:batch.surface||0};
  }
  function loadGround(realistic){
    ground=realistic||terrain?realisticGround(terrain,!realistic):streetGround();
    if(realistic)ground.surface=7;
    return load(ground);
  }
  function rebuild(realistic){
    for(const b of staticBatches){gl.deleteBuffer(b.buffer);if(b.texture)gl.deleteTexture(b.texture)}
    const plain=streetBatch(),batches=[plain],mesh=streetGeometry(batches);
    function drawPlaced(item,offset){
      if(offset)drawAtTerrainHeight(batches,()=>item.draw(0),offset);
      else item.draw(0);
    }
    withStreetGeometry(mesh,()=>{
      for(const model of models){
        mesh.meshId=model.meshId||0;
        const height=terrain?.placement(model)||0;
        drawPlaced(model,height);
        terrain?.addFoundation(plain,model.building,height);
      }
      mesh.meshId=0;
      for(const item of streetFurniture)
        if(item.kind!=='cafe'||SEASON.cafes!==false)drawPlaced(item,terrain?.placement(item)||0);
      placeMooredBoats(plain,drawPlaced,boat=>terrain?.placement(boat)||0);
      for(const item of decorations())if(item.draw)drawPlaced(item,terrain?.placement(item)||0);
      streetTrees(mesh,terrain);
    });
    terrain?.addSkirt(plain);
    if(terrain)drawTerrainCrossings(plain);
    staticBatches=[loadGround(realistic),...batches.map(load)];
    season=SEASON_ID;sceneRealism=realistic;
  }
  function draw(buffer,count,texture,surface=0){
    if(!count)return;
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    for(const [index,length,offset] of [[0,3,0],[1,3,12],[2,2,24],[3,1,32]]){
      gl.enableVertexAttribArray(index);gl.vertexAttribPointer(index,length,gl.FLOAT,false,36,offset);
    }
    gl.uniform1i(uniform.textured,Boolean(texture));
    gl.uniform1i(uniform.surfaceType,surface);
    gl.bindTexture(gl.TEXTURE_2D,texture||staticBatches[0].texture);
    gl.drawArrays(gl.TRIANGLES,0,count);
  }
  function makeInteriorMask(polygons){
    const cells=polygons.flat(2),side=320;
    const x=Math.min(...cells.map(p=>p[0]))-.01,y=Math.min(...cells.map(p=>p[1]))-.01;
    const w=Math.max(...cells.map(p=>p[0]))-x+.01,h=Math.max(...cells.map(p=>p[1]))-y+.01;
    const surface=makeSurface(side,side),context=surface.getContext('2d');
    context.fillStyle='#000';context.fillRect(0,0,side,side);
    context.fillStyle='#fff';
    for(const polygon of polygons){
      context.beginPath();
      for(const ring of polygon){
        for(const [i,[px,py]] of ring.entries()){
          const point=[(px-x)*side/w,(py-y)*side/h];
          if(i)context.lineTo(...point);else context.moveTo(...point);
        }
        context.closePath();
      }
      context.fill('evenodd');
    }
    const texture=gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,surface);
    gl.activeTexture(gl.TEXTURE0);
    return {texture,bounds:[x,y,w,h]};
  }
  function clearIndoor(){
    for(const b of indoorBatches){gl.deleteBuffer(b.buffer);if(b.texture)gl.deleteTexture(b.texture)}
    if(mask){
      gl.deleteTexture(mask.texture);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D,emptyMask);
      gl.activeTexture(gl.TEXTURE0);
    }
    mask=null;
    indoorBatches=[];indoorId=undefined;homeLights=null;roomRig=null;
  }
  function applyWindowMask(u,inside){
    gl.uniform1f(u.interiorBuilding,inside?.meshId||0);
    gl.uniform1i(u.windowCount,inside?.windows.length||0);
    gl.uniform1i(u.interiorMask,1);
    gl.uniform2f(u.maskHeight,inside?inside.floor-.02:0,inside?inside.ceiling+.02:0);
    if(mask)gl.uniform4fv(u.maskBounds,mask.bounds);
    if(inside?.windows.length){
      gl.uniform4fv(u['windowEnds[0]'],windowEnds);
      gl.uniform2fv(u['windowHeight[0]'],windowHeight);
    }
  }
  function createLightMap(){
    const vertex=`#version 300 es
layout(location=0) in vec3 pos;
layout(location=3) in float buildingId;
uniform vec3 roomSun,roomSunRight,roomSunUp,shadowCentre;
uniform float shadowRange;
out vec3 worldPosition;
flat out float mesh;
void main(){
  vec3 p=pos-shadowCentre;
  gl_Position=vec4(dot(p,roomSunRight),dot(p,roomSunUp),-dot(p,roomSun),shadowRange);
  worldPosition=pos;mesh=buildingId;
}`;
    const fragment=`#version 300 es
precision highp float;
${windowUniforms}
in vec3 worldPosition;
flat in float mesh;
${windowClipping}
void main(){if(clippedFacade(worldPosition,mesh))discard;}
`;
    const p=link(vertex,fragment),u=uniforms(p,[...maskNames,...lightNames]);
    const resolution=Math.min(1024,gl.getParameter(gl.MAX_TEXTURE_SIZE));
    const texture=gl.createTexture(),contact=gl.createTexture(),fbo=gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,resolution,resolution,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,texture,0);
    gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
    const valid=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.activeTexture(gl.TEXTURE0);
    if(!valid)throw Error('Could not create room shadow map');
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D,contact);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
    gl.activeTexture(gl.TEXTURE0);
    const pools=gl.createTexture();
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D,pools);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
    gl.activeTexture(gl.TEXTURE0);
    let direction,right,up;
    let centre,range,bounds=[0,0,1,1];
    function contactShadows(layout,bounds){
      const size=roomRig?Math.min(768,Math.max(384,Math.round(Math.max(bounds[2],bounds[3])*24))):384;
      const canvas=makeSurface(size,size),g=canvas.getContext('2d');
      const [x,y,w,h]=bounds;
      g.fillStyle='#fff';g.fillRect(0,0,size,size);
      g.setTransform(size/w,0,0,size/h,-x*size/w,-y*size/h);
      for(const object of layout.furniture){
        const [a,b,c,d]=object.ring;
        const mw=Math.hypot(b[0]-a[0],b[1]-a[1]),mh=Math.hypot(d[0]-a[0],d[1]-a[1]);
        if(mw<.1||mh<.1)continue;
        g.save();
        g.translate((a[0]+c[0])*.5,(a[1]+c[1])*.5);
        g.rotate(Math.atan2(b[1]-a[1],b[0]-a[0]));
        if((harbour&&layout.id===CITY.taiO.home)||(roomRig&&['shelf','cabinet','counter'].includes(object.kind))){
          // Fade around the full footprint, including long cabinet edges.
          for(const [spread,tint] of [[.66,'#00000016'],[.39,'#00000035'],[.18,'#00000060']]){
            g.fillStyle=tint;
            g.beginPath();
            g.roundRect(-(mw+spread)/2,-(mh+spread)/2,mw+spread,mh+spread,spread*.48);
            g.fill();
          }
        }
        g.scale(mw*.59+.055,mh*.59+.055);
        const shade=g.createRadialGradient(0,0,.10,0,0,1);
        shade.addColorStop(0,roomRig?'#00000043':'#00000074');shade.addColorStop(.52,roomRig?'#0000002d':'#00000056');shade.addColorStop(1,'#00000000');
        g.fillStyle=shade;g.fillRect(-1,-1,2,2);
        g.restore();
      }
      if(roomRig)for(const ring of roomRig.feet){
        g.beginPath();g.moveTo(...ring[0]);
        for(let i=1;i<ring.length;i++)g.lineTo(...ring[i]);
        g.closePath();g.lineJoin='round';
        for(const [width,tint] of [[.26,'#00000019'],[.145,'#00000036'],[.064,'#00000061']]){
          g.lineWidth=width;g.strokeStyle=tint;g.stroke();
        }
      }
      g.beginPath();
      for(const ring of [...layout.outline,...layout.partitions]){
        g.moveTo(...ring[0]);for(const pt of ring.slice(1))g.lineTo(...pt);g.closePath();
      }
      for(const [width,colour] of [[.65,'#0000000e'],[.39,'#00000012'],[.18,'#00000023']]){
        g.strokeStyle=colour;g.lineWidth=width;g.lineJoin='round';g.stroke();
      }
      gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,contact);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
      gl.activeTexture(gl.TEXTURE0);
    }
    function apply(light){
      gl.uniform3fv(light.roomSun,direction);
      gl.uniform3fv(light.roomSunRight,right);
      gl.uniform3fv(light.roomSunUp,up);
      gl.uniform3fv(light.shadowCentre,centre);
      gl.uniform1f(light.shadowRange,range);
      if(light.contactBounds){
        gl.uniform1i(light.contactMap,3);
        gl.uniform1i(light.roomPools,4);
        gl.uniform4fv(light.contactBounds,bounds);
      }
    }
    function bake(layout){
      direction=harbourSun();right=norm(cross([0,0,1],direction));up=cross(direction,right);
      if(layout){
        const points=layout.outline.flat(),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
        const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
        centre=[(x0+x1)*.5,(y0+y1)*.5,(layout.floor+layout.ceiling)*.5];
        range=12+Math.hypot(x1-x0,y1-y0)*.53;
        bounds=[x0-.25,y0-.25,x1-x0+.5,y1-y0+.5];
        contactShadows(layout,bounds);
        if(roomRig){
          const map=bakeRoomIrradiance(layout,roomRig.lights,bounds);
          gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,pools);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,map);
          gl.activeTexture(gl.TEXTURE0);
        }
      }else{
        centre=[0,0,0];
        range=Math.max(HALF*2,...models.map(m=>m.h+HALF))+(terrain?.top||0);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.viewport(0,0,resolution,resolution);
      gl.enable(gl.DEPTH_TEST);gl.clear(gl.DEPTH_BUFFER_BIT);gl.useProgram(p);
      apply(u);applyWindowMask(u,layout);
      gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1.3,1.6);
      const exterior=staticBatches.slice(terrain?0:1);
      gl.uniform1i(u.clipRoomVolume,Boolean(layout&&mask));
      for(const [i,batch] of [...exterior,...indoorBatches].entries()){
        if(i===exterior.length)gl.uniform1i(u.clipRoomVolume,false);
        if(!batch.count||batch.surface===6)continue;
        gl.bindBuffer(gl.ARRAY_BUFFER,batch.buffer);
        gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,36,0);
        gl.enableVertexAttribArray(3);gl.vertexAttribPointer(3,1,gl.FLOAT,false,36,32);
        gl.drawArrays(gl.TRIANGLES,0,batch.count);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    }
    return {apply,bake};
  }
  function render(m,width,height){
    if(gl.isContextLost())return null;
    const layout=m.interior,base=layout?.groundOffset||0;
    const inside=base?{...layout,floor:layout.floor+base,ceiling:layout.ceiling+base}:layout;
    const realistic=Boolean(m.realistic&&withRealism);
    const styleChanged=realistic!==sceneRealism;
    const rebuildWorld=season!==SEASON_ID,rebuildRoom=styleChanged||inside?.id!==indoorId;
    if(rebuildWorld)rebuild(realistic);
    else if(styleChanged){
      const {buffer,texture}=staticBatches[0];
      gl.deleteBuffer(buffer);if(texture)gl.deleteTexture(texture);
      staticBatches[0]=loadGround(realistic);
      sceneRealism=realistic;
    }
    if(rebuildRoom){
      clearIndoor();
      roomRig=inside?.design&&realistic?{lights:[],feet:[]}:null;
      indoorBatches=inside?interiorBatches(inside,realistic,roomRig).map(load):[];
      indoorId=inside?.id;
      homeLights=harbour&&indoorId===CITY.taiO.home&&inside.stage==='complete'?taiOHomeLights(inside):null;
      if(homeLights)roomRig=null;
      if(inside)mask=makeInteriorMask([inside.outline]);
      windowEnds=inside && new Float32Array(inside.windows.flatMap(w=>[...w.fromPoint,...w.toPoint]));
      windowHeight=inside && new Float32Array(inside.windows.flatMap(w=>[inside.floor+w.low,inside.floor+w.high]));
    }
    if(canvas.width!==width)canvas.width=width;
    if(canvas.height!==height)canvas.height=height;
    if(realistic&&(rebuildWorld||rebuildRoom||lightRoomId!==inside?.id)){
      lightMap??=createLightMap();
      lightMap.bake(inside);
      lightRoomId=inside?.id;
    }
    gl.viewport(0,0,width,height);
    gl.enable(gl.DEPTH_TEST);
    const sky=streetRGB(realistic?harbourWeather().horizon:SEASON.night?'#424653':SEASON.wet?'#abbcc0':'#c7dcd8');
    gl.clearColor(...sky,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.useProgram(program);
    const yaw=m.camera.yaw*Math.PI/180,pitch=m.camera.pitch*Math.PI/180;
    const sx=Math.cos(yaw),sy=Math.sin(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch);
    const elevation=inside?.floor||0;
    const eyeHeight=(inside?.floor??m.walker.z??0)+1.65;
    const [x,y]=m.walker.p,near=.085,far=Math.max(180,2*HALF,elevation*2.3);
    const focal=1/Math.tan(55*Math.PI/360),aspect=width/height;
    const eye=[x,y,eyeHeight],right=[-sy,sx,0],up=[sx*sp,sy*sp,cp],forward=[-sx*cp,-sy*cp,sp];
    const focus=[focal/Math.max(1,aspect),focal*Math.min(1,aspect)];
    const planes=[(far+near)/(far-near),-2*far*near/(far-near)];
    gl.uniform3fv(uniform.eye,eye);
    gl.uniform3fv(uniform.rightward,right);
    gl.uniform3fv(uniform.upward,up);
    gl.uniform3fv(uniform.forward,forward);
    gl.uniform2fv(uniform.focal,focus);
    gl.uniform2fv(uniform.planes,planes);
    gl.uniform3fv(uniform.sky,sky);gl.uniform1i(uniform.image,0);
    if(realistic&&SEASON.wet)gl.uniform2f(uniform.hazeRange,12,86);
    else gl.uniform2f(uniform.hazeRange,23+elevation*.4,145+elevation*.85);
    applyWindowMask(uniform,inside);
    gl.uniform1i(uniform.realisticScene,realistic);
    gl.uniform1f(uniform.seconds,m.time);
    if(realistic){
      if(harbour)applyHarbour();else applyClimate();
      lightMap.apply(uniform);
      gl.uniform1i(uniform.roomShadow,2);
      gl.uniform1f(uniform.daylight,realisticDaylight());
      gl.uniform1f(uniform.fallsLight,realisticFallLight());
      if(harbour)gl.uniform1i(uniform.pendants,homeLights?inside.fixtures.length:0);
      gl.uniform1i(uniform.hasPools,Boolean(roomRig));
      if(roomRig){
        const {points,power}=roomHighlights(roomRig.lights,eye);
        gl.uniform2f(uniform.roomLevels,inside.floor,inside.ceiling);
        gl.uniform3fv(uniform.lampTint,inside.design.lamp==='strip'?[.91,1.,1.06]:
          inside.design.lamp==='track'?[1.04,.91,.76]:[1.17,.81,.51]);
        gl.uniform1i(uniform.lampsCount,power.length);
        if(power.length){
          gl.uniform3fv(uniform['lamps[0]'],points);
          gl.uniform1fv(uniform['lampPower[0]'],power);
        }
      }else{
        const nearby=homeLights||(inside?.fixtures||[]).slice().sort((a,b)=>
          Math.hypot(a[0]-x,a[1]-y)-Math.hypot(b[0]-x,b[1]-y)).slice(0,8)
          .map(([lx,ly])=>[lx,ly,inside.ceiling-.39]);
        gl.uniform1i(uniform.lampsCount,nearby.length);
        if(nearby.length)gl.uniform3fv(uniform['lamps[0]'],nearby.flat());
      }
    }
    const [land,...world]=staticBatches;
    gl.uniform1i(uniform.clipRoomVolume,Boolean(inside&&mask));
    draw(land.buffer,land.count,land.texture,land.surface);
    for(const batch of world)draw(batch.buffer,batch.count,batch.texture,batch.surface);
    gl.uniform1i(uniform.clipRoomVolume,false);
    for(const batch of indoorBatches)draw(batch.buffer,batch.count,batch.texture,batch.surface);
    const actors=streetActors(m.time,a=>{
      const dx=a.p[0]-x,dy=a.p[1]-y;
      if(inside&&inRings(a.p,[inside.outline])){
        const level=terrain?.walkHeight(...a.p)||0;
        if(level<inside.ceiling&&level+2.4>inside.floor)return false;
      }
      if(a.kind==='ped'){
        const ahead=-dx*sx-dy*sy,side=dy*sx-dx*sy;
        // Leave room for a passing umbrella, especially on the bridge.
        if(dx*dx+dy*dy<4||(ahead>0&&ahead<3.4&&Math.abs(side)<.72))return false;
      }
      return dx*dx+dy*dy<=6000&&-dx*sx-dy*sy>=-4;
    });
    if(terrain)drapeTerrainVertices(actors.vertices,terrain,actors.groundEnd);
    gl.bindBuffer(gl.ARRAY_BUFFER,actorBuffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(actors.vertices),gl.DYNAMIC_DRAW);
    // A wide animated mesh can straddle the footprint with its centre
    // outside. Clip the overhang too, while keeping street activity visible.
    gl.uniform1i(uniform.clipRoomVolume,Boolean(inside&&mask));
    draw(actorBuffer,actors.vertices.length/9,null);
    gl.uniform1i(uniform.clipRoomVolume,false);
    if(harbour&&realistic&&!inside)drawOverlays(actors.contacts,right,up,forward.map(x=>-x),(buffer,count)=>draw(buffer,count,null,8));
    if(realistic)drawWeather(m,inside,eye,forward,right,up,focus,planes,mask);
    gl.flush();
    const n=NORTH;
    const angle=Math.atan2(n[0]*sx+n[1]*sy,-n[0]*sy+n[1]*sx)*180/Math.PI+90;
    return {angle,scale:0,bitmap:canvas.transferToImageBitmap?canvas.transferToImageBitmap():canvas};
  }
  render.clearIndoor=clearIndoor;
  return render;
}

let renderFirstPerson,streetRealismError;
function renderStreetFrame(m,width,height){
  try{
    if(renderFirstPerson===undefined)renderFirstPerson=createStreetRenderer();
    const frame=renderFirstPerson?.(m,width,height);
    return frame&&m.realistic&&streetRealismError?{...frame,realisticError:streetRealismError}:frame;
  }catch(error){
    const shaderFailed=renderFirstPerson===undefined;
    if(!shaderFailed&&!m.realistic)throw error;
    if(shaderFailed){
      streetRealismError=error.message;
      renderFirstPerson=createStreetRenderer(false);
    }
    const fallback=renderFirstPerson?.({...m,realistic:false},width,height);
    return fallback&&m.realistic?{...fallback,realisticError:error.message}:fallback;
  }
}
function clearStreetInterior(){renderFirstPerson?.clearIndoor()}
