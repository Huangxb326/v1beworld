// Realistic city lighting and the orthographic renderer for the measured scene.
const REALISTIC_SUN=norm([-.48,-.61,.80]);
const realisticDaylight=()=>CITY.taiO?harbourWeather().day:SEASON.night?.27:SEASON.wet?.77:1;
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

// The overview, street view and room photographs share weather and clock.
const HARBOUR_SKIES={
  day:       {day:1,   horizon:'#d7eada',zenith:'#6ba6c7',dusk:0,night:0},
  rain:      {day:.70, horizon:'#afc3c4',zenith:'#627988',dusk:0,night:0},
  dusk:      {day:.57, horizon:'#f7b481',zenith:'#665d8b',dusk:1,night:0},
  blue:      {day:.31, horizon:'#af91a5',zenith:'#293a75',dusk:0,night:.68},
  rainnight: {day:.14, horizon:'#46617a',zenith:'#101c38',dusk:0,night:1},
};
function harbourWeather(){
  return HARBOUR_SKIES[SEASON.id]||HARBOUR_SKIES[SEASON.night?'rainnight':SEASON.wet?'rain':'day'];
}
function harbourRain(){
  if(SEASON.wx==='drizzle')return .38;
  return SEASON.wx==='rain'||(SEASON.wet&&!SEASON.wx)?1:0;
}
function harbourSun(){
  if(CITY.taiO)return harbourWeather().dusk?norm([-.87,-.41,.24]):REALISTIC_SUN;
  return SEASON.night?norm([-.79,-.55,.27]):REALISTIC_SUN;
}
function harbourLighting(gl,program){
  const anchors=new Float32Array([...CITY.taiO.lights,...taiOSmallLamps].flat());
  const loc=name=>gl.getUniformLocation(program,name);
  const lamps=loc('quayLights[0]'),count=loc('quayCount'),air=loc('harbourAir'),sky=loc('harbourSky');
  return ()=>{
    const weather=harbourWeather(),on=SEASON.lampsOn??!!SEASON.night;
    gl.uniform4f(air,weather.dusk,weather.night,SEASON.wet?1:0,harbourRain());
    gl.uniform3fv(sky,streetRGB(weather.horizon));
    gl.uniform1i(count,on?anchors.length/3:0);
    if(on&&anchors.length)gl.uniform3fv(lamps,anchors);
  };
}
const RAIN_RINGS=`
float rainRings(vec2 p,float t){
  // Only a sparse, changing subset of cells has a drop at any one time.
  vec2 g=p*.76;
  float cycle=t*1.74+flowHash(floor(g));
  float age=fract(cycle);
  vec2 cell=floor(g)+floor(cycle)*vec2(13.,29.);
  float seed=flowHash(cell+4.3);
  float width=fwidth(g.x)+fwidth(g.y);
  if(seed>.34||width>.22)return 0.;
  vec2 centre=.19+.62*vec2(flowHash(cell+1.7),flowHash(cell+6.2));
  float radius=length(fract(g)-centre);
  float ring=1.-smoothstep(.0,.012+min(.034,width*.54),abs(radius-(.11+.22*seed)*age));
  return ring*smoothstep(.0,.16,age)*(1.-age)*(1.-smoothstep(.04,.22,width));
}
`;
const HARBOUR_SHADER=`
uniform vec3 quayLights[18],harbourSky;
uniform int quayCount;
uniform vec4 harbourAir; // sunset, twilight, wet surfaces, rain intensity
const vec3 amber=vec3(1.,.58,.24);
vec4 harbourOverlay(vec2 uv,vec2 weights){
  float r=length(uv);
  float amount=weights.x*pow(max(0.,1.-r),2.);
  if(weights.y>.5)return vec4(amber*amount/(1.+6.*r*r),0.);
  return vec4(0.,0.,0.,amount);
}

// Streaks are aligned with the reflected view ray. Rough water widens
// highlights across the ray and breaks them up along its length.
float quayGlints(vec3 p,vec3 view,float wave,float roughness){
  float span=length(view.xy);
  vec2 axis=view.xy/max(.001,span);
  vec2 across=vec2(-axis.y,axis.x);
  float total=0.;
  for(int i=0;i<quayCount;i++){
    vec3 ray=quayLights[i]-p;
    float sq=dot(ray,ray);
    if(ray.z<0.||sq>560.)continue;
    float along=dot(ray.xy,axis);
    float lateral=dot(ray.xy,across)+wave*roughness*(1.+.19*abs(along));
    float error=along*max(.12,view.z)+ray.z*span;
    float line=1./(1.+lateral*lateral*mix(3.,1.25,roughness)+error*error*.18);
    float strength=i<12?1.:.48;
    total+=strength*line*line*(1.-smoothstep(0.,3.,along));
    // Rough water still catches a broad amber sheen off the mirror angle.
    total+=strength*.46*roughness*roughness*(1.-smoothstep(48.,244.,sq))/(1.+.21*lateral*lateral+.036*sq);
  }
  return total;
}
vec3 harbourWater(vec3 p,vec3 view,vec3 sun,float t,float direct){
  // Cross-channel wind ripples stay in place while the camera orbits.
  vec2 uv=vec2(dot(p.xy,vec2(.81,.58)),dot(p.xy,vec2(-.58,.81)));
  float swell=flowNoise(p.xy*.58+vec2(.12,.08)*t);
  float small=flowNoise(p.xy*2.2-vec2(.24,.42)*t);
  float wave=flowNoise(uv*vec2(1.2,5.1)+vec2(swell*.9,t*.75+swell*1.4))-.5;
  float fleck=flowNoise(uv*vec2(2.6,9.)+vec2(-.45*t,small+1.1*t));
  float ripple=.52*swell+.48*small-.5;
  float grazing=1.-clamp(view.z+.23*ripple,.0,1.);
  vec3 deep=mix(vec3(.055,.33,.32),vec3(.035,.145,.216),harbourAir.y);
  vec3 water=mix(deep,harbourSky,.065+.51*grazing*grazing+.13*wave);
  water*=.85+.15*direct+.35*ripple+.29*wave;
  water+=vec3(.078,.13,.16)*smoothstep(.65,.94,fleck+.45*wave)*(.7+.4*swell);
  vec3 n=normalize(vec3(.18*ripple,.16*wave,1.));
  float sunGlint=pow(max(0.,dot(reflect(-sun,n),view)),70.);
  water+=mix(vec3(.76,.88,.91),amber,harbourAir.x)*sunGlint*direct*(1.-harbourAir.y)*.55;
  if(harbourAir.w>0.)water+=vec3(.11,.16,.20)*rainRings(p.xy,t)*harbourAir.w;
  float streak=quayGlints(p,view,wave+ripple,.94);
  float shimmer=.20+1.46*smoothstep(.1,.72,wave+.58*fleck);
  return water+amber*min(1.28,streak*shimmer);
}
// UV.x is metres along the plank and UV.y counts planks across the span.
// Fade the fine fibres and nail heads before they alias in distant views.
vec3 harbourDeck(vec3 colour,vec2 uv,float wet,float gloss,float grazing){
  float row=floor(uv.y),depth=fract(uv.y);
  float pixelWidth=max(fwidth(uv.x)*5.,fwidth(uv.y));
  float nearDetail=1.-smoothstep(.035,.32,pixelWidth);
  float seed=flowHash(vec2(row,4.7));
  vec2 knot=vec2((uv.x-1.82*(seed-.5))*7.,(depth-.23-.49*fract(seed*13.))*3.);
  float centre=dot(knot,knot);
  float swirl=max(0.,1.-centre)*smoothstep(.52,.85,fract(seed*27.));
  float cut=uv.y+.12*swirl*sign(knot.y)+.19*flowNoise(vec2(uv.x*1.25,uv.y*1.75));
  float band=flowNoise(vec2(uv.x*1.8,cut*6.5));
  float fibre=flowNoise(vec2(uv.x*4.,cut*28.+band));
  float grain=.39*(band-.5)+.26*(fibre-.5)*(1.-smoothstep(.015,.065,pixelWidth));
  grain+=swirl*(.16*sin(centre*33.)-.25);
  float edge=min(depth,.951-depth);
  float bevel=1.-smoothstep(.0,.073,edge);
  vec2 bolt=vec2(abs(uv.x)-.985,(depth-.475)*.20);
  float nail=1.-smoothstep(.006,.012,length(bolt));
  colour*=1.+nearDetail*(grain-.30*bevel-.65*nail);
  float polish=clamp(.48+nearDetail*(band-.41+.20*fibre-bevel),.04,1.);
  colour=mix(colour,harbourSky,wet*grazing*(.12+.30*polish));
  return colour+amber*gloss*(.04+.26*wet)*polish;
}
vec3 harbourSurface(vec3 base,vec3 p,vec3 n,vec3 view,float direct,float detail,
                    bool shore,bool deck,vec2 uv){
  float wet=harbourAir.z;
  vec3 daylight=vec3(.69,.76,.83)+vec3(.58,.48,.33)*direct;
  vec3 dusk=vec3(.52,.50,.59)+vec3(.94,.52,.23)*direct;
  vec3 night=vec3(.23,.38,.56)+vec3(.16,.17,.21)*direct;
  vec3 light=mix(mix(daylight,dusk,harbourAir.x),night,harbourAir.y);
  vec3 c=base*light*sqrt(max(.0,detail))*(.84+.16*n.z)*(1.-.12*wet);
  float pool=0.,gloss=0.;
  for(int i=0;i<quayCount;i++){
    vec3 ray=quayLights[i]-p;
    float sq=dot(ray,ray);
    if(sq>=144.)continue;
    vec3 source=ray*inversesqrt(max(.01,sq));
    float falloff=(i<12?1.:.55)/(1.+.20*sq);
    pool+=falloff*(.24+max(0.,dot(n,source)));
    if(deck&&source.z>0.){
      // Broken, warm grazing highlights run along the two rows of fittings.
      // Only the planks nearest a post catch these narrow streaks.
      float along=dot(view.xy,ray.xy);
      float across=dot(vec2(-view.y,view.x),ray.xy);
      gloss+=1.35*falloff*(1.-smoothstep(-.6,1.,along))/(1.+7.*across*across);
      vec3 halfway=source+view;
      float cosine=dot(n,halfway)*inversesqrt(max(.001,dot(halfway,halfway)));
      gloss+=falloff*smoothstep(.86,1.,cosine);
    }
  }
  c+=amber*min(1.5,pool)*(.21+.72*base);
  float grazing=clamp(1.-dot(n,view),0.,1.);
  grazing*=grazing;
  if(deck)return harbourDeck(c,uv,wet,gloss,grazing);
  if(shore&&n.z>.68){
    // Land has diffuse lamp pools and damp, patchy stone. Only the channel
    // itself uses the ray-aligned reflections from quayGlints.
    float damp=flowNoise(p.xy*1.26);
    float grit=flowNoise(p.xy*14.+damp);
    c*=.92+.16*grit+.07*(damp-.5);
    if(base.r>base.b*1.14&&base.r>base.g*1.03){
      vec2 tile=p.xy/vec2(.67,.46);
      tile.x+=mod(floor(tile.y),2.)*.5;
      vec2 gap=min(fract(tile),1.-fract(tile));
      float width=max(fwidth(tile.x),fwidth(tile.y));
      float seam=1.-smoothstep(.003,.016+width,min(gap.x,gap.y));
      c*=1.+(.12*(flowHash(floor(tile))-.5)-.24*seam)*(1.-smoothstep(.05,.5,width));
    }
    c=mix(c,harbourSky,wet*(.018+.14*grazing)*(.45+.7*damp));
  }else if(wet>0.&&n.z>.68){
    c=mix(c,harbourSky,.024+.13*grazing);
  }
  // Keep the drawing kit's lit panes and paper lamps luminous after shading.
  float glow=smoothstep(.83,.99,base.r)*smoothstep(.17,.34,base.r-base.b)*smoothstep(.55,.70,base.g);
  return mix(c,max(c,base),glow);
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
  if(!illustrated){
    // Bake a narrow, diffuse occlusion band at the feet of the houses.
    g.save();g.beginPath();
    for(const {ring,min} of SCENE.buildings){
      if(min>0||ring.length<3)continue;
      g.moveTo(...ring[0]);for(const p of ring.slice(1))g.lineTo(...p);g.closePath();
    }
    g.lineJoin='round';g.strokeStyle='rgba(22,30,43,.16)';
    for(const width of [.5,1.4,2.6]){g.lineWidth=width;g.stroke()}
    g.restore();
    // The same warm pools appear below actual fittings from both cameras.
    if(SEASON.night&&!CITY.taiO){
      for(const [x,y] of LAMP_AT){
        const radius=(LAMP.height||5.2)*1.3;
        const glow=g.createRadialGradient(x,y,0,x,y,radius);
        glow.addColorStop(0,'rgba(255,212,129,.90)');glow.addColorStop(.43,'rgba(246,157,71,.44)');
        glow.addColorStop(1,'rgba(255,173,82,0)');g.fillStyle=glow;
        g.fillRect(x-radius,y-radius,radius*2,radius*2);
      }
    }
  }
  return canvas;
}

function realisticGround(terrain,illustrated=false){
  const batch=streetBatch(cityGroundTexture(terrain,illustrated));
  if(terrain)terrain.addSurface(batch);
  else batch.face(atZ(BASE_CORNERS,-.035),'#ffffff',BASE_CORNERS.map(([x,y])=>[(x+HALF)/(2*HALF),(y+HALF)/(2*HALF)]));
  return batch;
}

function realisticCanopies(batch,terrain,film){
  for(const tree of TREES){
    const look=treeLook(tree);
    if(look.keep<.23)continue;
    const {x,y,h,ext,i}=tree;
    const ground=terrain?.heightAt(x,y)||0;
    const green=look.m?.m||tree.m.m;
    // Keep the individual tree's foliage rule. A shade of evergreen on
    // every crown used to bury all of a deciduous tree's seasonal colour.
    const foliage=film&&!tree.rule.evergreen&&!!look.m&&!!SEASON.leaves;
    const base=foliage?(look.m.l||green):mix(green,i%5===0?'#58613e':'#2d4222',.43+rnd(i*8.49)*.26);
    for(let j=0;j<7;j++){
      const angle=j*Math.PI/3+i,radius=j?ext*(.30+.20*rnd(i*2+j)):0;
      const centre=[x+radius*Math.cos(angle),y+radius*Math.sin(angle),ground+h*(j?.66+.16*rnd(i*5+j):.83)];
      const scale=j?.47+.14*rnd(i*.91+j):.64;
      const radii=[ext*scale,ext*scale*(.79+.33*rnd(i*3+j)),h*(j?.165:.218)];
      const secondary=look.m2&&rnd(i*13.6+j)<look.share?look.m2.l:base;
      const tint=foliage?mix(secondary,j%3===0?'#fff1b2':look.m.d,.09+.19*rnd(i*33+j)):
        mix(base,j%3===0?'#939d5e':'#253d24',.12+.18*rnd(i*33+j));
      const rgb=streetRGB(tint);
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
  const harbour=Boolean(CITY.taiO);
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
${BOAT_MOTION}
void main(){
  world=mooredPosition(pos,uv,normalZ);
  vec3 d=world-centre;
  gl_Position=vec4(dot(d,cameraRight)*zoom.x,dot(d,cameraUp)*zoom.y,-dot(d,cameraToward)/worldRange,1.);
  surface=colour;tex=uv;smoothNormal=vec3(uv,normalZ);
}`;
  const fragment=`#version 300 es
precision highp float;
uniform sampler2D image,shadowMap;
uniform vec3 sun,sunRight,sunUp,cameraToward;
uniform float worldRange,day,seconds,fallsLight;
uniform vec2 filmSky;
uniform int material;
uniform bool illustrated;
in vec3 surface,world,smoothNormal;
in vec2 tex;
out vec4 pixel;
${REALISTIC_DAYLIGHT}
${WATERFALL_SHADER}
${ROCK_SHADER}
${RAIN_RINGS}
${harbour?HARBOUR_SHADER:STREET_SKY}
uniform vec3 cameraUp,centre;
uniform vec2 zoom;
uniform bool mirrorPass;
uniform sampler2D mirrorImage;
uniform vec4 mirrorViewport;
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
  ${harbour?'return harbourWater(world,cameraToward,sun,seconds,shadows(vec3(0,0,1)));':`
  float visibility=shadows(vec3(0,0,1));
  vec2 wave;
  vec3 colour=river(world,cameraToward,sun,seconds,visibility,wave);
  if(mirrorViewport.w<.5)return colour;
  vec2 uv=gl_FragCoord.xy*mirrorViewport.xy;
  uv.y+=(mirrorViewport.z-world.z)*cameraUp.z*zoom.y;
  vec2 bend=wave*vec2(.62,2.12)*zoom;
  uv+=bend;
  if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return colour;
  vec4 echo=texture(mirrorImage,uv);
  float rim=min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y));
  float strength=smoothstep(.0,.045,rim)*echo.a*(.55-.32*cameraToward.z);
  float panes=smoothstep(.12,.42,echo.r-echo.b)*smoothstep(.55,1.,echo.r);
  return mix(colour,echo.rgb*vec3(.74,.83,.90),strength)
    +panes*airState.x*vec3(.56,.29,.10)*(1.+wave.y);`}
}
void main(){
  ${harbour?'if(material==8){pixel=harbourOverlay(tex,surface.rg);return;}':''}
  if(mirrorPass && world.z < mirrorViewport.z-.3)discard;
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
    pixel=vec4(${harbour?'sea()':'waterfall(sea(),base,world,n,seconds,day,fallsLight)*(.89+.11*shadows(vec3(0,0,1)))'},1.);
    return;
  }
  float speck=grain(world.xy+vec2(world.z*1.13,world.z*.83));
  float detail=1.+(speck-.5)*.32;
  if(material==0){
    ${harbour?'':`
    bool stone=base.r>base.b*1.24&&base.r>base.g*1.03&&base.g>.52&&abs(n.z)>.72;
    if(stone){
      vec2 tile=world.xy/.66;
      tile.x+=mod(floor(tile.y),2.)*.5;
      vec2 seam=min(fract(tile),1.-fract(tile));
      float width=max(fwidth(tile.x),fwidth(tile.y));
      float joint=(1.-smoothstep(.008,.027+width,min(seam.x,seam.y)))*clamp(.75-width,0.,.75);
      detail+=.16*(hash(floor(tile))-.5)-joint*.35;
    }`}
    if(wetSurface<.01)base=exposedRock(base,world,n);
    detail-=.09*noise(world.xy*.095+.2);
  }else if(material==1){
    detail=1.+(speck-.45)*.40;
    detail*=mix(.82,1.,smoothstep(-.1,1.45,world.z));
    base=mix(base,vec3(dot(base,vec3(.32,.54,.14))),.16);
  }else if(material==2){
    ${harbour?`// Tai O's standing seams are geometry, so skip the tile pattern.
    detail+=.11*(noise(world.xy*.5)-.5);`:`
    vec2 tile=world.xy/vec2(.42,.29);
    tile.x+=.46*mod(floor(tile.y),2.);
    float texel=max(fwidth(tile.x),fwidth(tile.y));
    float rows=1.-smoothstep(.06,.13+texel,fract(tile.y));
    float joint=1.-smoothstep(.015,.06+texel,min(fract(tile.x),1.-fract(tile.x)));
    detail+=clamp(1.25-texel,0.,.95)*(.23*(hash(floor(tile))-.5)-.14*rows-.15*joint);`}
  }else if(material==3){
    detail=1.+(speck-.53)*.65+.11*(noise(world.xy*1.2)-.5);
    base=mix(base,vec3(.20,.26,.11),mix(.14,.03,filmSky.x));
  }
  float light=max(0.,dot(n,sun)),skyFill=.5+.5*n.z;
  float visibility=shadows(n);
  ${harbour?`
  bool deck=material==4&&smoothNormal.z<-.75&&smoothNormal.z> -1.25;
  vec3 litSurface=harbourSurface(base,world,n,cameraToward,light*visibility,detail,material==0,deck,tex);
  pixel=vec4(wetSurface>.004?mix(litSurface,sea(),wetSurface):litSurface,1.);
  `:`
  float cover=max(airState.y,airState.z);
  float clear=1.-cover;
  if(filmSky.x>.5&&cover>0.){
    vec2 drift=(world.xy-sun.xy*world.z*.51)*.033+vec2(.016,-.007)*seconds;
    visibility*=1.-.46*cover*smoothstep(.26,.74,noise(drift));
  }
  vec3 c=streetSurface(base,world,n,cameraToward,light*visibility,detail,material==0);
  if(filmSky.x>.5){
    float openSky=1.-airState.x;
    float sunlit=light*visibility;
    // Filter low sun through the crowns. Only the ambient bounce varies
    // on evergreens. Hard surfaces keep their own pigment and normal.
    vec3 beam=mix(vec3(1.,.99,.94),vec3(1.10,.98,.81),filmSky.y);
    vec3 fill=mix(vec3(.91,.965,1.025),vec3(.985,.96,.955),filmSky.y);
    c*=mix(vec3(1.),mix(fill,beam,smoothstep(.04,.77,sunlit)),openSky*clear);
    if(material==3){
      float tips=smoothstep(.42,.74,speck+.13*noise(world.xy*3.4+world.z));
      float through=pow(1.-clamp(dot(cameraToward,n),0.,1.),2.);
      vec3 leaf=mix(vec3(.86,1.,.51),vec3(1.,.57,.13),filmSky.y);
      c+=leaf*(.04+.125*tips)*(.27+through)*visibility*openSky*(.5+.5*clear);
      c*=.955+.10*smoothstep(.12,.77,n.z);
    }else if(material==2||material==0){
      // A raking glint on a tiled roof or a wet, lit paving stone.
      vec3 halfLight=normalize(sun+cameraToward);
      float gloss=pow(max(0.,dot(n,halfLight)),mix(23.,44.,airState.y));
      c+=mix(vec3(1.,.87,.66),vec3(.68,.80,1.),cover)*
        gloss*visibility*(material==2?.12:.029+.12*airState.y)*openSky;
    }
  }
  // Red and yellow wavelengths fall off faster through a long, hazy view.
  float air=smoothstep(.015,.42,-dot(world-centre,cameraToward)/worldRange);
  c=mix(c,mix(vec3(.71,.82,.86),vec3(.19,.26,.39),airState.x),air*(.18+.16*airState.y));
  pixel=vec4(wetSurface>.004?mix(c,waterfall(sea(),base,world,n,seconds,day,fallsLight),wetSurface):c,1.);`}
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
  const u=loc(colour,'centre cameraRight cameraUp cameraToward zoom day seconds fallsLight filmSky material illustrated image shadowMap '+lightParams);
  const d=loc(depth,lightParams);
  const applyHarbour=harbour&&harbourLighting(gl,colour);
  const applyClimate=!harbour&&streetClimate(gl,colour);
  const mirror=!harbour&&reflectionPass(gl,colour,terrain);
  const drawOverlays=harbour&&taiOOverlays(gl,terrain);
  let direction,right,up;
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
  let batches=[],season=null,illustrated=null,seasonalFoliage=false;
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
  function rebuild(drawIllustration,seasonal){
    direction=harbourSun();right=norm(cross([0,0,1],direction));up=cross(direction,right);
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
      placeMooredBoats(raw[0],drawPlaced,groundUnder);
      for(const item of decorations())if(!item.anim)drawPlaced({...item,draw:()=>item.draw(0)},groundUnder(item));
      for(const tr of TREES){
        const radius=Math.max(.08,Math.min(.25,tr.h*.022)),z=terrain?.heightAt(tr.x,tr.y)||0;
        mesh.rod([tr.x,tr.y,z],[tr.x,tr.y,z+tr.h*.82],radius,tr.rule.bark||'#725945');
      }
    });
    realisticCanopies(foliage,terrain,seasonal);
    seasonalFoliage=seasonal;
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
    const seasonal=!!(m.cinema&&SEASON.leaves&&SEASON.leaves!=='summer');
    if(SEASON_ID!==season||illustrated!==drawIllustration||seasonalFoliage!==seasonal)
      rebuild(drawIllustration,seasonal);
    gl.viewport(0,0,width,height);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    use(colour,u);
    if(harbour)applyHarbour();else applyClimate();
    gl.uniform3f(u.centre,m.camera.x,m.camera.y,m.camera.z);
    gl.uniform3fv(u.cameraRight,CAM_R);gl.uniform3fv(u.cameraUp,CAM_U);gl.uniform3fv(u.cameraToward,CAM_V);
    gl.uniform2f(u.zoom,2*CAM_K*pixelsPerUnit/m.width,2*CAM_K*pixelsPerUnit/m.height);
    gl.uniform1f(u.day,realisticDaylight());
    gl.uniform2f(u.filmSky,+!!m.cinema,SEASON.leaves==='autumn'?1:0);
    gl.uniform1i(u.illustrated,illustrated);
    gl.uniform1f(u.seconds,m.time);
    gl.uniform1f(u.fallsLight,realisticFallLight());
    gl.uniform1i(u.image,0);gl.uniform1i(u.shadowMap,1);
    if(mirror)mirror(m.camera,width,height,batches,draw,u,illustrated,white);
    for(const batch of batches)draw(batch);
    const actors=streetActors(m.time,a=>{
      const base=terrain?.walkHeight(...a.p)||0;
      return !offView(sq(...a.p,3),base,base+3);
    },m.walker,true);
    if(terrain)drapeTerrainVertices(actors.vertices,terrain,actors.groundEnd);
    gl.bindBuffer(gl.ARRAY_BUFFER,moving.buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(actors.vertices),gl.DYNAMIC_DRAW);
    moving.count=actors.vertices.length/9;
    draw(moving);
    if(harbour&&!illustrated)drawOverlays(actors.contacts,CAM_R,CAM_U,CAM_V,(buffer,count)=>draw({buffer,count,material:8}));
    gl.flush();
    return canvas.transferToImageBitmap?canvas.transferToImageBitmap():canvas;
  };
}
let realisticPainter;
function renderRealisticOverview(m,width,height,pixelsPerUnit){
  realisticPainter??=createRealisticOverview();
  return realisticPainter?.(m,width,height,pixelsPerUnit);
}
