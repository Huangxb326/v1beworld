// One reflected orthographic view per camera pose. Store the view without
// the ground or people. Per-fragment water height corrects the lookup on
// uneven rivers. Wave motion uses simulation time, even on a stationary shot.
function reflectionPass(gl, program, terrain) {
  const location = name => gl.getUniformLocation(program,name);
  const sampler = location('mirrorImage'), drawing = location('mirrorPass');
  const viewport = location('mirrorViewport');
  const available = WATERS.length && sampler!==null;
  const levels = [];
  if (available && terrain) for (const [outer] of WATERS) {
    const stride = Math.max(1, Math.ceil(outer.length/24));
    for(let i=0;i<outer.length;i+=stride) levels.push(terrain.heightAt(...outer[i]));
  }
  const level = levels.length ? levels.sort((a,b)=>a-b)[levels.length>>1] : 0;
  let texture, target, depth, last='', w=0,h=0;
  function allocate(width,height) {
    if(!texture) {
      texture=gl.createTexture();target=gl.createFramebuffer();depth=gl.createRenderbuffer();
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
    }
    if(w===width&&h===height)return;
    w=width;h=height;
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,w,h);
    gl.bindFramebuffer(gl.FRAMEBUFFER,target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Incomplete reflection target');
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  }
  return function(camera,width,height,batches,draw,u,illustrated,placeholder) {
    if(!sampler)return;
    const enabled=available&&!illustrated&&!SEASON.ice;
    gl.uniform1i(sampler,2);
    gl.uniform4f(viewport,1/width,1/height,level,enabled?1:0);
    gl.activeTexture(gl.TEXTURE2);
    if(enabled) {
      const key=[SEASON_ID,width,height,camera.x,camera.y,camera.z,camera.yaw,camera.pitch,camera.zoom].join('/');
      if(key!==last){
        const scale=Math.min(.48,(PHONE?640:1024)/Math.max(width,height));
        allocate(Math.max(1,Math.ceil(width*scale)),Math.max(1,Math.ceil(height*scale)));
        // Never sample the texture attached to the active colour target.
        gl.bindTexture(gl.TEXTURE_2D,placeholder);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindFramebuffer(gl.FRAMEBUFFER,target);gl.viewport(0,0,w,h);
        gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        gl.uniform1i(drawing,1);
        gl.uniform3f(u.centre,camera.x,camera.y,2*level-camera.z);
        gl.uniform3f(u.cameraUp,CAM_U[0],CAM_U[1],-CAM_U[2]);
        gl.uniform3f(u.cameraToward,CAM_V[0],CAM_V[1],-CAM_V[2]);
        for(let i=1;i<batches.length;i++)draw(batches[i]);
        gl.uniform1i(drawing,0);
        gl.uniform3f(u.centre,camera.x,camera.y,camera.z);
        gl.uniform3fv(u.cameraUp,CAM_U);gl.uniform3fv(u.cameraToward,CAM_V);
        gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,width,height);
        gl.activeTexture(gl.TEXTURE2);
        last=key;
      }
    }
    gl.bindTexture(gl.TEXTURE_2D,enabled?texture:placeholder);
    gl.activeTexture(gl.TEXTURE0);
  };
}

// Sun and sky are shared by the free camera and street level. The weather
// snapshot comes from the scene's own conditions, never from its title.
function streetClimate(gl,program) {
  const air=gl.getUniformLocation(program,'airState');
  const pigment=gl.getUniformLocation(program,'riverTint');
  return ()=>{
    const rain=SEASON.wx==='drizzle'?.42:SEASON.wx==='rain'||SEASON.wet?1:0;
    gl.uniform3f(air,Math.min(1,+SEASON.night||0),rain,SEASON.clouds?1:0);
    gl.uniform3fv(pigment,streetRGB(WATER));
  };
}

const STREET_SKY=`
uniform vec3 airState,riverTint;
vec3 streetSurface(vec3 base,vec3 p,vec3 n,vec3 look,float sun,float detail,bool pavement){
  float dusk=airState.x,rain=airState.y;
  float cover=max(airState.z,rain);
  float tilt=clamp(n.z*.5+.5,0.,1.);
  vec3 ambient=mix(vec3(.34,.42,.55),vec3(.48,.56,.65),tilt);
  vec3 direct=vec3(.96,.78,.52)*sun;
  vec3 light=mix(ambient+direct,ambient*1.22+direct*.32,cover);
  vec3 evening=vec3(.105,.165,.305)+vec3(.59,.255,.103)*sun*(1.-.5*cover);
  vec3 linear=pow(base,vec3(2.2))*detail*mix(light,evening,dusk);
  vec3 c=pow(max(vec3(.00001),linear+vec3(.002,.003,.005)*tilt),vec3(.454545));
  // Protect the atlas's emissive colours from a second night multiplier.
  float lamp=smoothstep(.80,.99,base.r)*smoothstep(.15,.31,base.r-base.b)*smoothstep(.55,.77,base.g);
  c=mix(c,max(c,base*vec3(1.09,.98,.84)),lamp*dusk);
  if(pavement && rain>0. && n.z>.68){
    float pool=smoothstep(.35,.72,flowNoise(p.xy*.37)+.19*flowNoise(p.xy*2.7));
    float glancing=pow(1.-max(0.,dot(look,n)),2.);
    vec3 sky=mix(vec3(.58,.71,.8),vec3(.13,.24,.38),dusk);
    c=mix(c*(1.-.18*rain),sky,rain*(.05+glancing*.38)*pool);
  }
  return c;
}

vec3 river(vec3 p,vec3 view,vec3 sun,float t,float light,out vec2 disturbance){
  vec2 uv=vec2(dot(p.xy,vec2(.73,.68)),dot(p.xy,vec2(-.68,.73)));
  float swell=flowNoise(uv*.49+vec2(t*.22,0.))-.5;
  float chop=flowNoise(uv*vec2(.88,3.8)+vec2(-.26*t,t*.86)+swell*1.7)-.5;
  float small=flowNoise(uv*vec2(2.3,8.4)+chop+vec2(t*.16,t*1.21))-.5;
  float distant=smoothstep(.13,.77,length(fwidth(uv)));
  disturbance=vec2(chop+.42*small,swell+.52*chop+.23*small)*(1.-.48*distant);
  vec3 normal=normalize(vec3(disturbance*.31,1.));
  float grazing=pow(1.-clamp(dot(view,normal),.0,1.),2.6);
  vec3 deep=mix(vec3(.028,.245,.276),riverTint*.71,.43);
  float night=airState.x,cloud=max(airState.y,airState.z);
  vec3 sky=mix(vec3(.49,.74,.87),vec3(.64,.71,.76),cloud);
  vec3 water=mix(deep,mix(sky,vec3(.38,.41,.58),night),.10+.64*grazing);
  water*=mix(vec3(1.),vec3(.29,.42,.66),night)*(.86+.25*swell+.2*chop+.14*light);
  float fleck=smoothstep(.25,.58,small+.38*chop);
  float gleam=pow(max(0.,dot(reflect(-sun,normal),view)),64.);
  vec3 glow=mix(vec3(.79,.94,.94),vec3(1.,.54,.24),night);
  water+=glow*(.17*fleck+.7*gleam)*(.45+.55*light)*(1.-.65*cloud);
  if(airState.y>0.)water+=vec3(.10,.16,.21)*rainRings(p.xy,t)*airState.y;
  return water;
}
`;
