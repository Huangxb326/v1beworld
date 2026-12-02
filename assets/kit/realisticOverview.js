// Realistic city lighting and the orthographic renderer for the measured scene.
const REALISTIC_SUN=norm([-.48,-.61,.80]);
const realisticDaylight=()=>SEASON.night?.27:SEASON.wet?.77:1;
const realisticFallLight=()=>SEASON.night&&SEASON.lightFalls?1:0;
const WATERFALL_SHADER=`
float flowHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float flowNoise(vec2 p){
  vec2 cell=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(flowHash(cell),flowHash(cell+vec2(1,0)),f.x),
    mix(flowHash(cell+vec2(0,1)),flowHash(cell+vec2(1,1)),f.x),f.y);
}
vec3 waterfall(vec3 water,vec3 base,vec3 p,vec3 normal,float seconds,float daylight,float accent){
  float marked=smoothstep(.10,.20,base.b-base.g);
  if(marked<.002)return water;
  float drop=marked*smoothstep(.04,.29,1.-abs(normal.z));
  float stream=p.z*.24+seconds*1.7;
  float broad=flowNoise(vec2(p.x*.72+p.y*.15,stream*.33));
  float threads=flowNoise(vec2(p.x*4.8+p.y*1.15+2.*broad,stream*.85));
  float foamFlecks=flowNoise(vec2(p.x*9.2+p.y*2.7,stream*2.9));
  float sheet=.54+.16*broad+.19*threads+.10*foamFlecks;
  vec3 foam=mix(vec3(.20,.35,.44),vec3(.87,.95,.99),daylight);
  foam=mix(foam,vec3(.94,.76,.57),accent*(.63+.27*broad));
  return mix(water,foam,drop*sheet);
}
`;
const ROCK_SHADER=`
vec3 exposedRock(vec3 base,vec3 p,vec3 n){
  float incline=smoothstep(.69,.92,1.-abs(n.z));
  float beds=sin(p.z*2.1+.72*sin(p.x*.13+p.y*.16));
  vec3 limestone=mix(base,vec3(.56,.51,.43),.44)*(.96+.09*beds);
  return mix(base,limestone,incline);
}
`;
const REALISTIC_DAYLIGHT=`
vec3 overviewLight(vec3 n,float direct,float day){
  float skyFill=.5+.5*n.z;
  vec3 ambient=mix(vec3(.28,.34,.43),vec3(.47,.53,.62),skyFill);
  vec3 sunlit=ambient+vec3(.75,.66,.51)*direct;
  vec3 evening=vec3(.26,.33,.48)+vec3(.19,.13,.10)*direct;
  return mix(evening,sunlit,day);
}
`;

function cityGroundTexture(terrain,illustrated){
  const canvas=makeSurface(1024,1024),g=canvas.getContext('2d'),s=1024/(HALF*2);
  g.setTransform(s,0,0,s,512,512);
  const colour=(ink,shaded)=>illustrated||SEASON.snow?ink:shaded;
  function paint(groups,fill,outline=false){
    g.fillStyle=fill;
    for(const rings of groups){
      g.beginPath();
      for(const ring of rings){
        if(ring.length<3)continue;
        g.moveTo(...ring[0]);
        for(const p of ring.slice(1))g.lineTo(...p);
        g.closePath();
      }
      g.fill('evenodd');
      if(illustrated&&outline){g.strokeStyle='rgba(68,52,45,.24)';g.lineWidth=.20;g.stroke()}
    }
  }
  paint([[BASE_CORNERS]],colour(GROUND,mix('#8e8066',GROUND,.28)));
  paint(SCENE.lawns.map(l=>l.r),colour(GRASS,mix('#73774b',GRASS,.48)));
  for(const [kind,areas] of Object.entries(SCENE.landCover||{}))paint(areas,landColour(kind));
  const water=illustrated||SEASON.ice?WATER:'#247787';
  paint(WATERS,water,true);
  paint(SCENE.sand||[],SEASON.snow?snowy(PAL.sand,.8):mix('#b29a75',PAL.sand,.28));
  paint(SCENE.walk,colour(WALK,mix('#b9a78f',WALK,.28)));
  paint(SCENE.paths,colour(PAVE,mix('#a79882',PAVE,.28)));
  paint(SCENE.roads,colour(ROAD,mix('#686564',ROAD,.28)),true);
  if(terrain)for(const deck of SCENE.bridgeDecks||[])paint(deck.water,water);
  if(terrain&&!SEASON.ice)paint(SCENE.waterfalls||[],illustrated?mix(WATER,'#a1d9ee',.28):'#29639b');
  paint(SCENE.quay||[],SEASON.snow?'#f4f1ea':colour(PAL.quay,mix('#b0a18a',PAL.quay,.28)));
  paintStreetMarkings(g,SEASON.snow?'#f7f3ea':PAL.marking);
  return canvas;
}

function realisticGround(terrain,illustrated=false){
  const batch=streetBatch(cityGroundTexture(terrain,illustrated));
  if(terrain)terrain.addSurface(batch);
  else batch.face(atZ(BASE_CORNERS,-.035),'#ffffff',BASE_CORNERS.map(([x,y])=>[(x+HALF)/(2*HALF),(y+HALF)/(2*HALF)]));
  return batch;
}

function realisticCanopies(batch,terrain){
  for(const tree of TREES){
    const look=treeLook(tree);
    if(look.keep<.23)continue;
    const {x,y,h,ext,i}=tree;
    const ground=terrain?.heightAt(x,y)||0;
    const green=look.m?.m||tree.m.m;
    const base=mix(green,i%5===0?'#58613e':'#2d4222',.43+rnd(i*8.49)*.26);
    for(let j=0;j<7;j++){
      const angle=j*Math.PI/3+i,radius=j?ext*(.30+.20*rnd(i*2+j)):0;
      const centre=[x+radius*Math.cos(angle),y+radius*Math.sin(angle),ground+h*(j?.66+.16*rnd(i*5+j):.83)];
      const scale=j?.47+.14*rnd(i*.91+j):.64;
      const radii=[ext*scale,ext*scale*(.79+.33*rnd(i*3+j)),h*(j?.165:.218)];
      const rgb=streetRGB(mix(base,j%3===0?'#939d5e':'#253d24',.12+.18*rnd(i*33+j)));
      const vertex=(row,col)=>{
        const az=col*Math.PI/4,lat=(row-2)*Math.PI/4;
        const unit=[Math.cos(az)*Math.cos(lat),Math.sin(az)*Math.cos(lat),Math.sin(lat)];
        const edge=1+.18*(rnd(i*24.3+j*19+row*3.7+(row===0||row===4?0:col))-.5);
        const pos=unit.map((v,k)=>centre[k]+v*radii[k]*edge);
        const n=norm(unit.map((v,k)=>v/radii[k]));
        return [...pos,...rgb,...n];
      };
      const rings=Array.from({length:5},(_,row)=>Array.from({length:8},(_,col)=>vertex(row,col)));
      for(let row=0;row<4;row++)for(let col=0;col<8;col++){
        const next=(col+1)%8;
        const a=rings[row][col],b=rings[row][next],c=rings[row+1][next],d=rings[row+1][col];
        if(row>0)batch.vertices.push(...a,...b,...d);
        if(row<3)batch.vertices.push(...b,...c,...d);
      }
    }
  }
}

function createRealisticOverview(){
  const canvas=makeSurface(1,1),gl=canvas.getContext('webgl2',{alpha:true,antialias:true});
  if(!gl)return null;
  const terrain=SCENE.terrain?getCityTerrain():null;
  const vertex=`#version 300 es
layout(location=0) in vec3 pos;
layout(location=1) in vec3 colour;
layout(location=2) in vec2 uv;
layout(location=3) in float normalZ;
uniform vec3 centre,cameraRight,cameraUp,cameraToward;
uniform vec2 zoom;
uniform float worldRange;
out vec3 surface,world,smoothNormal;
out vec2 tex;
void main(){
  vec3 d=pos-centre;
  gl_Position=vec4(dot(d,cameraRight)*zoom.x,dot(d,cameraUp)*zoom.y,-dot(d,cameraToward)/worldRange,1.);
  surface=colour;tex=uv;world=pos;smoothNormal=vec3(uv,normalZ);
}`;
  const fragment=`#version 300 es
precision highp float;
uniform sampler2D image,shadowMap;
uniform vec3 sun,sunRight,sunUp,cameraToward;
uniform float worldRange,day,seconds,fallsLight;
uniform int material;
uniform bool illustrated;
in vec3 surface,world,smoothNormal;
in vec2 tex;
out vec4 pixel;
${REALISTIC_DAYLIGHT}
${WATERFALL_SHADER}
${ROCK_SHADER}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float grain(vec2 p){
  return noise(p*.19)*.42+noise(p*.76)*.34+noise(p*2.6)*.24;
}
float shadows(vec3 n){
  vec3 t=.5+.5*vec3(dot(world,sunRight),dot(world,sunUp),-dot(world,sun))/worldRange;
  if(any(lessThan(t,vec3(0.)))||any(greaterThan(t,vec3(1.))))return 1.;
  float result=0.,bias=mix(.00068,.00028,max(0.,dot(n,sun)));
  vec2 unit=1./vec2(textureSize(shadowMap,0));
  for(int row=-1;row<=1;row++)for(int col=-1;col<=1;col++){
    result+=t.z-bias<=texture(shadowMap,t.xy+vec2(col,row)*unit*1.1).r ? 1.:0.;
  }
  return result/9.;
}
float water(vec3 c){
  return smoothstep(.03,.17,c.b-c.r)*smoothstep(.03,.18,c.g-c.r);
}
vec3 sea(){
  float shore=0.;
  for(int i=1;i<=4;i++){
    float d=float(i)*.009;
    shore+=1.-water(texture(image,tex+vec2(d,0)).rgb);
    shore+=1.-water(texture(image,tex-vec2(d,0)).rgb);
    shore+=1.-water(texture(image,tex+vec2(0,d)).rgb);
    shore+=1.-water(texture(image,tex-vec2(0,d)).rgb);
  }
  vec2 p=world.xy;
  vec3 n=normalize(vec3(.09*cos(dot(p,vec2(.79,.51)))+.045*cos(dot(p,vec2(1.88,-1.72))),
                       .10*cos(dot(p,vec2(-.50,1.16)))+.048*cos(dot(p,vec2(1.51,2.17))),1.));
  float fresnel=pow(1.-clamp(dot(n,cameraToward),0.,1.),3.);
  float ripple=noise(p*1.9)+.5*noise(p*3.3);
  vec3 c=mix(vec3(.035,.20,.27),vec3(.11,.39,.39),smoothstep(0.,6.,shore));
  c*=.90+.14*ripple;
  c=mix(c,vec3(.46,.65,.73),.05+.54*fresnel);
  float shine=pow(max(0.,dot(reflect(-sun,n),cameraToward)),45.);
  c+=vec3(.64,.53,.37)*shine*.43*day;
  return c*mix(vec3(.27,.36,.54),vec3(1.),day);
}
void main(){
  vec3 n=material==3?normalize(smoothNormal):normalize(cross(dFdx(world),dFdy(world)));
  if(material!=3&&dot(n,cameraToward)<0.)n=-n;
  vec3 base=material<=1?texture(image,tex).rgb:surface;
  if(illustrated){
    float lit=floor(clamp(dot(n,sun)*.5+.5,0.,.999)*4.)/3.;
    float paper=.97+.06*noise(world.xy*3.8+world.z*.31);
    vec3 ink=mix(base,vec3(.98,.88,.72),.10);
    ink*=paper*(.76+.17*lit+.07*shadows(n));
    pixel=vec4(ink*mix(vec3(.39,.48,.66),vec3(1.),day),1.);
    return;
  }
  float wetSurface=material==0?water(base):0.;
  if(wetSurface>.995){
    pixel=vec4(waterfall(sea(),base,world,n,seconds,day,fallsLight)*(.89+.11*shadows(vec3(0,0,1))),1.);
    return;
  }
  float speck=grain(world.xy+vec2(world.z*1.13,world.z*.83));
  float detail=1.+(speck-.5)*.32;
  if(material==0){
    bool stone=base.r>base.b*1.24&&base.r>base.g*1.03&&base.g>.52&&abs(n.z)>.72;
    if(stone){
      vec2 tile=world.xy/.66;
      tile.x+=mod(floor(tile.y),2.)*.5;
      vec2 seam=min(fract(tile),1.-fract(tile));
      float width=max(fwidth(tile.x),fwidth(tile.y));
      float joint=(1.-smoothstep(.008,.027+width,min(seam.x,seam.y)))*clamp(.75-width,0.,.75);
      detail+=.16*(hash(floor(tile))-.5)-joint*.35;
    }
    if(wetSurface<.01)base=exposedRock(base,world,n);
    detail-=.09*noise(world.xy*.095+.2);
  }else if(material==1){
    detail=1.+(speck-.45)*.40;
    detail*=mix(.82,1.,smoothstep(-.1,1.45,world.z));
    base=mix(base,vec3(dot(base,vec3(.32,.54,.14))),.16);
  }else if(material==2){
    vec2 tile=world.xy/vec2(.42,.29);
    tile.x+=.46*mod(floor(tile.y),2.);
    float texel=max(fwidth(tile.x),fwidth(tile.y));
    float rows=1.-smoothstep(.06,.13+texel,fract(tile.y));
    float joint=1.-smoothstep(.015,.06+texel,min(fract(tile.x),1.-fract(tile.x)));
    detail+=clamp(1.25-texel,0.,.95)*(.23*(hash(floor(tile))-.5)-.14*rows-.15*joint);
  }else if(material==3){
    detail=1.+(speck-.53)*.65+.11*(noise(world.xy*1.2)-.5);
    base=mix(base,vec3(.20,.26,.11),.14);
  }
  float light=max(0.,dot(n,sun)),skyFill=.5+.5*n.z;
  float visibility=shadows(n);
  vec3 linear=pow(base,vec3(2.2))*detail*overviewLight(n,light*visibility,day);
  float bounce=.007*skyFill;
  vec3 c=pow(max(vec3(0.),linear+bounce),vec3(1./2.2));
  pixel=vec4(wetSurface>.004?mix(c,waterfall(sea(),base,world,n,seconds,day,fallsLight),wetSurface):c,1.);
}`;
  const depthVertex=`#version 300 es
layout(location=0) in vec3 pos;
uniform vec3 sun,sunRight,sunUp;
uniform float worldRange;
void main(){gl_Position=vec4(dot(pos,sunRight),dot(pos,sunUp),-dot(pos,sun),worldRange);}`;
  const depthFragment=`#version 300 es
precision highp float;
void main(){}`;
  function program(v,f){
    const shaders=[[v,gl.VERTEX_SHADER],[f,gl.FRAGMENT_SHADER]].map(([source,kind])=>{
      const shader=gl.createShader(kind);gl.shaderSource(shader,source);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
      return shader;
    });
    const p=gl.createProgram();
    for(const shader of shaders)gl.attachShader(p,shader);
    gl.linkProgram(p);
    for(const shader of shaders)gl.deleteShader(shader);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
    return p;
  }
  const colour=program(vertex,fragment),depth=program(depthVertex,depthFragment);
  const loc=(p,names)=>Object.fromEntries(names.split(' ').map(name=>[name,gl.getUniformLocation(p,name)]));
  const lightParams='sun sunRight sunUp worldRange';
  const u=loc(colour,'centre cameraRight cameraUp cameraToward zoom day seconds fallsLight material illustrated image shadowMap '+lightParams);
  const d=loc(depth,lightParams);
  const direction=REALISTIC_SUN,right=norm(cross([0,0,1],direction)),up=cross(direction,right);
  const range=Math.max(HALF*2,...models.map(m=>m.h+HALF))+(terrain?.top||0);
  const shadowSize=Math.min(2048,gl.getParameter(gl.MAX_TEXTURE_SIZE)),shadow=gl.createTexture(),target=gl.createFramebuffer();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D,shadow);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,shadowSize,shadowSize,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER,target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,shadow,0);
  gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Could not create overview shadow map');
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  gl.activeTexture(gl.TEXTURE0);
  const white=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,white);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  const moving={buffer:gl.createBuffer(),material:4,count:0};
  let batches=[],season=null,illustrated=null;
  function use(p,uniform){
    gl.useProgram(p);
    gl.uniform3fv(uniform.sun,direction);gl.uniform3fv(uniform.sunRight,right);gl.uniform3fv(uniform.sunUp,up);
    gl.uniform1f(uniform.worldRange,range);
  }
  function upload(batch,material){
    const buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(batch.vertices),gl.STATIC_DRAW);
    let image;
    if(batch.canvas){
      image=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,image);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,batch.canvas);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    return {buffer,image,material,count:batch.vertices.length/9};
  }
  function draw(batch,shadowsOnly=false){
    if(!batch.count)return;
    gl.bindBuffer(gl.ARRAY_BUFFER,batch.buffer);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,36,0);
    if(!shadowsOnly){
      gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.FLOAT,false,36,12);
      gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,2,gl.FLOAT,false,36,24);
      gl.enableVertexAttribArray(3);gl.vertexAttribPointer(3,1,gl.FLOAT,false,36,32);
      gl.uniform1i(u.material,batch.material);
      gl.bindTexture(gl.TEXTURE_2D,batch.image||white);
    }
    gl.drawArrays(gl.TRIANGLES,0,batch.count);
  }
  function rebuild(drawIllustration){
    for(const batch of batches){gl.deleteBuffer(batch.buffer);if(batch.image)gl.deleteTexture(batch.image);}
    const raw=[streetBatch()],roof=streetBatch(),foliage=streetBatch(),mesh=streetGeometry(raw);
    let building=false;
    mesh.face=function(points,tint){
      if(typeof tint!=='string')return;
      const normal=building?vNewell(points):null;
      const isRoof=normal&&Math.abs(normal[2])>.30&&points.every(p=>p[2]>2);
      const bucket=isRoof?roof:raw[0];
      bucket.face(points,tint);
    };
    function drawPlaced(item,offset){
      if(offset)drawAtTerrainHeight(raw,()=>item.draw(),offset,roof);
      else item.draw();
    }
    function groundUnder(item){
      if(!terrain)return 0;
      return terrain.heightAt(...avg(item.fp));
    }
    withStreetGeometry(mesh,()=>{
      building=true;
      for(const item of models){
        const base=terrain?.placement(item)||0;
        drawPlaced(item,base);
        terrain?.addFoundation(raw[0],item.building,base);
      }
      building=false;
      for(const item of streetFurniture)
        if(item.kind!=='cafe'||SEASON.cafes!==false)drawPlaced(item,groundUnder(item));
      for(const [i,item] of BOATS.entries())
        if(SEASON.boats==null||rnd(i*5.31+2.7)<SEASON.boats)drawPlaced(item,groundUnder(item));
      for(const item of decorations())if(!item.anim)drawPlaced({...item,draw:()=>item.draw(0)},groundUnder(item));
      for(const tr of TREES){
        const radius=Math.max(.08,Math.min(.25,tr.h*.022)),z=terrain?.heightAt(tr.x,tr.y)||0;
        mesh.rod([tr.x,tr.y,z],[tr.x,tr.y,z+tr.h*.82],radius,tr.rule.bark||'#725945');
      }
    });
    realisticCanopies(foliage,terrain);
    if(terrain){terrain.addSkirt(raw[0]);drawTerrainCrossings(raw[0])}
    else for(let i=0;i<BASE_CORNERS.length;i++){
      const a=BASE_CORNERS[i],b=BASE_CORNERS[(i+1)%BASE_CORNERS.length];
      raw[0].face([[...a,-.05],[...b,-.05],[...b,-1.9],[...a,-1.9]],'#5a534e');
    }
    batches=[upload(realisticGround(terrain,drawIllustration),0),upload(raw[0],4),upload(roof,2),upload(foliage,3),...raw.slice(1).map(b=>upload(b,1))];
    gl.bindFramebuffer(gl.FRAMEBUFFER,target);gl.viewport(0,0,shadowSize,shadowSize);
    gl.enable(gl.DEPTH_TEST);gl.clear(gl.DEPTH_BUFFER_BIT);use(depth,d);
    gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1.1,1.75);
    for(const batch of batches.slice(terrain?0:1))draw(batch,true);
    gl.disable(gl.POLYGON_OFFSET_FILL);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    season=SEASON_ID;illustrated=drawIllustration;
  }
  return function(m,width,height,pixelsPerUnit){
    if(gl.isContextLost())throw Error('Overview WebGL context lost');
    if(canvas.width!==width)canvas.width=width;
    if(canvas.height!==height)canvas.height=height;
    const drawIllustration=!m.realistic;
    if(SEASON_ID!==season||illustrated!==drawIllustration)rebuild(drawIllustration);
    gl.viewport(0,0,width,height);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    use(colour,u);
    gl.uniform3f(u.centre,m.camera.x,m.camera.y,m.camera.z);
    gl.uniform3fv(u.cameraRight,CAM_R);gl.uniform3fv(u.cameraUp,CAM_U);gl.uniform3fv(u.cameraToward,CAM_V);
    gl.uniform2f(u.zoom,2*CAM_K*pixelsPerUnit/m.width,2*CAM_K*pixelsPerUnit/m.height);
    gl.uniform1f(u.day,realisticDaylight());
    gl.uniform1i(u.illustrated,illustrated);
    gl.uniform1f(u.seconds,m.time);
    gl.uniform1f(u.fallsLight,realisticFallLight());
    gl.uniform1i(u.image,0);gl.uniform1i(u.shadowMap,1);
    for(const batch of batches)draw(batch);
    const actors=streetActors(m.time,a=>{
      const base=terrain?.walkHeight(...a.p)||0;
      return !offView(sq(...a.p,3),base,base+3);
    },m.walker,true);
    if(terrain)drapeTerrainVertices(actors.vertices,terrain);
    gl.bindBuffer(gl.ARRAY_BUFFER,moving.buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(actors.vertices),gl.DYNAMIC_DRAW);
    moving.count=actors.vertices.length/9;
    draw(moving);
    gl.flush();
    return canvas.transferToImageBitmap?canvas.transferToImageBitmap():canvas;
  };
}
let realisticPainter;
function renderRealisticOverview(m,width,height,pixelsPerUnit){
  realisticPainter??=createRealisticOverview();
  return realisticPainter?.(m,width,height,pixelsPerUnit);
}
