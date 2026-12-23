// Fit a sharp strip to a set of real, projected vertices. Re-evaluate for
// the camera of the displayed frame, even when the worker is a step behind.
function focusStrip(points,{width,height,camera:c}){
  if(!points?.length)return [.5,.47,0,.17];
  const a=c.yaw*Math.PI/180,b=Math.max(6,Math.min(78,c.pitch))*Math.PI/180;
  const ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b);
  const scale=Math.sqrt(1.5)*Math.min(width/302,height/202)*c.zoom;
  const projected=points.map(([x,y,z])=>{
    x-=c.x;y-=c.y;z-=c.z;
    return [.5+(ca*y-sa*x)*scale/width,.5+(sb*(ca*x+sa*y)-cb*z)*scale/height];
  });
  const mean=i=>projected.reduce((v,p)=>v+p[i],0)/projected.length;
  const mx=mean(0),my=mean(1);
  let xx=0,xy=0;
  for(const [x,y] of projected){xx+=(x-mx)**2;xy+=(x-mx)*(y-my);}
  // A nearly vertical tower wants a wider band, not a ninety-degree tilt.
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const slope=clamp(xy/(xx+.006*projected.length),-.58,.58);
  const x=clamp(mx,.22,.78);
  const cuts=projected.map(p=>p[1]-slope*(p[0]-x));
  const lo=Math.min(...cuts),hi=Math.max(...cuts);
  const y=clamp((lo+hi)/2,.27,.64);
  return [x,y,slope,clamp(Math.max(y-lo,hi-y)+.023,.14,.32)];
}

// A single presentation pass shared by all workers. Atlas bypasses the pass.
function createLens(){
  let surface,gl,tex,inv,power,strip,unavailable=false;
  function init(){
    surface=document.createElement('canvas');
    gl=surface.getContext('webgl2',{depth:false,stencil:false,antialias:false,premultipliedAlpha:true});
    if(!gl){unavailable=true;return;}
    const program=gl.createProgram();
    function shader(type,source){
      const unit=gl.createShader(type);
      gl.shaderSource(unit,source);
      gl.compileShader(unit);
      if(!gl.getShaderParameter(unit,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(unit));
      gl.attachShader(program,unit);
      gl.deleteShader(unit);
    }
    shader(gl.VERTEX_SHADER,`#version 300 es
void main(){
  vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(p*2.-1.,0.,1.);
}`);
    shader(gl.FRAGMENT_SHADER,`#version 300 es
precision highp float;
uniform vec2 pixel;
uniform sampler2D frame;
uniform vec3 strength;
uniform vec4 focus;
out vec4 result;
float luminance(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
void main(){
  vec2 uv=gl_FragCoord.xy*pixel;
  uv.y=1.-uv.y;
  vec2 p=uv-mix(vec2(.5),focus.xy,strength.x*.75);
  float dist=abs(uv.y-focus.y-focus.z*(uv.x-focus.x));
  float edge=smoothstep(focus.w,focus.w+.34,dist);
  float spread=edge*strength.x*clamp(.0046/pixel.y,1.4,7.);
  vec4 sample0=textureLod(frame,uv,0.);
  if(sample0.a<.01){
    // A soft shadow and bounced light follow the projected silhouette of
    // the model. Reuse the mip pyramid already required by the close lens.
    if(strength.x<.01){
      vec2 under=uv+vec2(.008,-.039);
      float lod=log2(max(2.,.023/pixel.y));
      float shadow=textureLod(frame,under,lod).a;
      vec4 bounce=textureLod(frame,uv,lod+2.1);
      float alpha=.38*shadow+.18*bounce.a;
      result=vec4(vec3(.009,.019,.023)*shadow+bounce.rgb*.096*(1.-shadow),alpha);
    }else result=sample0;
    return;
  }
  vec3 c=sample0.rgb;
  if(spread>.12){
    float level=log2(max(1.,spread));
    vec2 a=pixel*spread*.63;
    vec2 b=vec2(a.x,-a.y);
    vec4 taps=textureLod(frame,uv+a,level)+textureLod(frame,uv-a,level)
             +textureLod(frame,uv+b,level)+textureLod(frame,uv-b,level);
    c=mix(c,taps.rgb/max(.01,taps.a),smoothstep(.12,1.5,spread));
  }
  // A soft shoulder, deeper cool midtones and restrained halation. Mask the
  // halo by local colour so bright stone and snow retain their texture.
  vec3 neighbourhood=textureLod(frame,uv,3.35).rgb;
  vec3 small=textureLod(frame,uv,1.45).rgb;
  c+=(c-small)*.23*(1.-edge);
  float l=luminance(c);
  c=mix(vec3(l),c,1.14);
  c+=.24*c*(1.-c)*(2.*c-1.);
  vec3 split=mix(vec3(-.008,.003,.021),vec3(.042,.016,-.018),smoothstep(.08,.82,l));
  c+=split*(1.-smoothstep(.76,1.,l));
  if(strength.z>0.){
    c=mix(c,vec3(l)*vec3(.87,.97,1.08),.15*strength.z);
  }
  float warmth=smoothstep(.025,.18,neighbourhood.r-neighbourhood.b);
  c+=neighbourhood*max(0.,luminance(neighbourhood)-.58)*.24*(1.-smoothstep(.73,.97,l));
  c+=vec3(1.,.53,.17)*strength.y*warmth*smoothstep(.22,.65,neighbourhood.r)*(1.-smoothstep(.27,.72,l))*.20;
  c*=1.03-.27*dot(p,p);
  result=vec4(clamp(c,0.,1.)*sample0.a,sample0.a);
}`);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    tex=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,tex);
    for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    inv=gl.getUniformLocation(program,'pixel');
    power=gl.getUniformLocation(program,'strength');
    strip=gl.getUniformLocation(program,'focus');
    surface.addEventListener('webglcontextlost',e=>e.preventDefault());
    surface.addEventListener('webglcontextrestored',()=>{gl=null;redraw();});
  }
  return (source,focus,state,points,request)=>{
    if(unavailable) return source;
    try {
      if(!gl)init();
      if(!gl||gl.isContextLost())return source;
      const {width,height}=source;
      if(surface.width!==width || surface.height!==height){
        surface.width=width;
        surface.height=height;
        gl.viewport(0,0,width,height);
      }
      gl.uniform2f(inv,1/width,1/height);
      gl.uniform4fv(strip,focusStrip(points,request));
      gl.uniform3f(power,focus,state?.night?(landscapeMode?.24:1):0,state?.wet||state?.wx==='rain'?1:0);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.drawArrays(gl.TRIANGLES,0,3);
      return surface;
    }catch(error){
      unavailable=true;
      console.warn('Lens:',error.message);
      return source;
    }
  };
}
