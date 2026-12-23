// Three static irradiance channels. They include *all* sources in the room.
// Only small view-dependent highlights use the eight hardware lamp slots.
function bakeRoomIrradiance(layout,lights,[left,bottom,width,height]) {
  const size=typeof PHONE_PROFILE!=='undefined'&&PHONE_PROFILE?256:384;
  const map=makeSurface(size,size),ctx=map.getContext('2d');
  ctx.fillStyle='#000';ctx.fillRect(0,0,size,size);
  ctx.setTransform(size/width,0,0,size/height,-left*size/width,-bottom*size/height);
  ctx.globalCompositeOperation='lighter';
  const walls=[];
  for(const ring of [...layout.outline,...layout.partitions]){
    for(let i=0;i<ring.length;i++){
      const [x,y]=ring[i],[u,v]=ring[(i+1)%ring.length];
      walls.push([x,y,u-x,v-y]);
    }
  }
  // Visibility polygon at the source. Clip the falloff at actual walls and let
  // light pass through doorways. Extra rays on both sides keep thin jambs intact.
  function visibility(x,y,radius){
    const angles=Array.from({length:48},(_,i)=>i*Math.PI/24-Math.PI);
    const near=[];
    for(const [ax,ay,dx,dy] of walls){
      const u=ax-x,v=ay-y;
      const t=Math.min(1,Math.max(0,-(u*dx+v*dy)/(dx*dx+dy*dy||1)));
      if((u+t*dx)**2+(v+t*dy)**2>radius*radius)continue;
      near.push([u,v,dx,dy]);
      for(const [a,b] of [[u,v],[u+dx,v+dy]]){
        const theta=Math.atan2(b,a);
        angles.push(theta-.0001,theta+.0001);
      }
    }
    ctx.beginPath();
    for(const a of angles.sort((a,b)=>a-b)){
      const dx=Math.cos(a),dy=Math.sin(a);
      let d=radius;
      for(const [u,v,s,t] of near){
        const denom=dx*t-dy*s;
        if(Math.abs(denom)<1e-7)continue;
        const along=(u*t-v*s)/denom,across=(u*dy-v*dx)/denom;
        if(along>.0001&&along<d&&across>=0&&across<=1)d=along;
      }
      ctx.lineTo(x+d*dx,y+d*dy);
    }
    ctx.closePath();
  }
  function pool(x,y,r,channel,energy) {
    visibility(x,y,r);
    const gradient=ctx.createRadialGradient(x,y,0,x,y,r);
    const stops=channel===0?[[0,1],[.26,.63],[.59,.21],[1,0]]:
      channel===1?[[0,1],[.29,.86],[.57,.34],[.81,.09],[1,0]]:
                  [[0,1],[.25,.75],[.51,.27],[.74,.06],[1,0]];
    for(const [at,strength] of stops){
      const rgb=[0,0,0];rgb[channel]=Math.round(Math.min(1,strength*energy)*255);
      gradient.addColorStop(at,'rgb('+rgb.join(',')+')');
    }
    ctx.fillStyle=gradient;ctx.fill();
  }
  for(const w of layout.windows){
    const [x,y]=w.fromPoint,[u,v]=w.toPoint;
    const length=Math.hypot(u-x,v-y);
    if(length<.01)continue;
    let ix=(y-v)/length,iy=(u-x)/length;
    if(!inside([(x+u)*.5+.16*ix,(y+v)*.5+.16*iy],layout.outline[0])){ix=-ix;iy=-iy}
    const count=Math.max(1,Math.min(4,Math.ceil(length/1.6)));
    for(let i=0;i<count;i++){
      const t=(i+.5)/count;
      pool(x+(u-x)*t+ix*.18,y+(v-y)*t+iy*.18,5.2+Math.min(2,length),0,
        Math.min(1,.32+.31*(w.high-w.low))*Math.min(1.4,length)/count);
    }
  }
  for(const {p:[x,y,z],low,strength} of lights)
    pool(x,y,low?2.25:Math.max(2.65,(z-layout.floor)*1.5),low?2:1,strength);
  return map;
}

// No sort-order pop in a large hall. The last few highlights fade into the
// baked pool as their distance approaches that of the ninth light.
function roomHighlights(lights,eye) {
  const candidates=[];
  for(const source of lights) {
    const [x,y,z]=source.p;
    const d=(x-eye[0])**2+(y-eye[1])**2+(z-eye[2])**2;
    if(d<144)candidates.push({d,source});
  }
  candidates.sort((a,b)=>a.d-b.d);
  const limit=candidates[8]?.d??144,points=[],power=[];
  for(const {source,d} of candidates.slice(0,8)) {
    points.push(...source.p);
    const fade=Math.max(0,Math.min(1,(limit-d)/Math.max(.01,limit*.42)));
    power.push((source.low?-1:1)*fade*source.strength);
  }
  return {points,power};
}
