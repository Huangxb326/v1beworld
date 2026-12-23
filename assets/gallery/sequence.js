// Editing and camera calculations are pure. They use only the compiled
// shots, current viewport and conditions already provided by the world.
function filmProgram(shots,initial,states,fit){
  const wide=shots.length;
  const lead=shots[0];
  const sameView=(a,b)=>{
    const heading=Math.abs((a.yaw-b.yaw+540)%360-180);
    return heading<12&&Math.abs(a.pitch-b.pitch)<7&&Math.abs(Math.log(a.zoom/b.zoom))<.13&&
      Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)*Math.max(a.zoom,b.zoom)<13;
  };
  const local=[];
  shots.forEach((s,i)=>{
    if(!local.some(e=>sameView(fit(shots[e.shot]),fit(s))))
      local.push({shot:i,season:initial,seconds:s.move.seconds,kind:s.move.kind});
  });
  // A distant, generated context shot can introduce the close subject.
  // Keep the order of all named views, even in a longer custom programme.
  const broad=local.findIndex(e=>{
    const s=shots[e.shot];
    return !s.view&&s.role==='setting'&&fit(s).zoom<fit(lead).zoom*.72;
  });
  if(broad>0)local.unshift(local.splice(broad,1)[0]);
  const range=Math.log2(Math.max(1,fit(shots[local[0].shot]).zoom/fit(null).zoom));
  const sequence=[{shot:wide,seconds:Math.round(10*(3.2+Math.min(1.35,range*.40)))/10,
    kind:'overview',season:initial},...local];
  const current=states.find(s=>s.id===initial)||{};
  const difference=s=>{
    let d=0;
    for(const [key,w] of Object.entries({night:5,snow:4,ice:4,leaves:4,water:3,wet:2,
        wx:2,clouds:1,warm:1,cool:1,mist:1,blossoms:3})){
      if(s[key]!==current[key])d+=w;
    }
    return d;
  };
  const state=states.filter(s=>s.id!==initial).sort((a,b)=>difference(b)-difference(a))[0];
  if(state){
    // This is a candidate. Confirm it against two rendered frames before
    // revealing it. A description or state label alone cannot justify a cut.
    const seconds=Math.round(10*Math.min(5.5,3.6+difference(state)*.22))/10;
    sequence.push({shot:0,seconds,kind:'reprise',season:state.id});
  }
  return sequence;
}

// Lay out the actual model beside its title, leaving the atlas pose alone.
// Offset in the camera plane so a tall terrain keeps its original elevation.
function titleView(pose,width,height,extents){
  const scale=Math.min(width/302,height/202);
  // A phone in landscape has room beside the model but little below it.
  // Match the compact title layout in cinema.css, including short windows.
  const compact=width>=540&&height<=500&&width/height>=1.28;
  const beside=compact||(width>=920&&height>=510&&width/height>=1.28);
  const above=width/height<.83;
  const [span,rise]=extents||[];
  const zoom=Math.min(pose.zoom,
    beside&&span ? .535*width/(scale*span) : Infinity,
    rise ? (above ? .42 : compact ? .61 : .73)*height/(scale*rise) : Infinity);
  const a=pose.yaw*Math.PI/180,b=pose.pitch*Math.PI/180;
  const unit=Math.sqrt(1.5)*scale*zoom;
  const dx=beside ? .17*width/unit : 0;
  const dy=above?Math.min(.15*height,.28*width)/unit:0;
  return {...pose,zoom,x:pose.x+dx*Math.sin(a)+dy*Math.sin(b)*Math.cos(a),
    y:pose.y-dx*Math.cos(a)+dy*Math.sin(b)*Math.sin(a),z:pose.z-dy*Math.cos(b)};
}

function cameraMove(base,shot,width,height,progress){
  const v=Math.max(0,Math.min(1,(progress-.065)/.85));
  const t=v*v*v*(v*(v*6-15)+10);
  if(!shot){
    return {...base,yaw:base.yaw+8*(t-.5),pitch:base.pitch+2*(1-t),zoom:base.zoom*(.968+.038*t)};
  }
  const move=shot.move;
  const direction=move.kind==='reveal'?1-t:t;
  const scale=Math.sqrt(1.5)*Math.min(width/302,height/202);
  const rad=Math.PI/180;
  const s=Math.sin(base.yaw*rad),c=Math.cos(base.yaw*rad);
  const p=base.pitch*rad;
  const project=factor=>{
    const offset=(t-.5)*factor;
    const dx=move.pan*width*offset/(scale*base.zoom);
    const dy=move.lift*height*offset/(scale*base.zoom);
    return {...base,
      x:base.x-s*dx-c*Math.sin(p)*dy,
      y:base.y+c*dx-s*Math.sin(p)*dy,
      z:base.z+Math.cos(p)*dy,
      yaw:base.yaw+move.turn*offset,
      pitch:Math.min(78,base.pitch+move.tilt*(1-direction)*factor),
      zoom:base.zoom*(1+move.zoom*direction*factor)};
  };
  // Limit screen travel near a protected tip or bridge end. If a street
  // already fills the picture, constrain just the vertices visible at rest.
  if(!shot.focus?.length)return project(1);
  function location(cam,[x,y,z]){
    const a=cam.yaw*rad,b=cam.pitch*rad,k=scale*cam.zoom;
    x-=cam.x;y-=cam.y;z-=cam.z;
    return [(y*Math.cos(a)-x*Math.sin(a))*k/width,
      (z*Math.cos(b)-Math.sin(b)*(x*Math.cos(a)+y*Math.sin(a)))*k/height];
  }
  const moved=project(1);
  let reach=1;
  for(const point of shot.focus){
    const at=location(base,point),to=location(moved,point);
    for(let i=0;i<2;i++){
      const distance=Math.abs(at[i]),travel=Math.abs(to[i])-distance;
      if(distance>.465||travel<=0)continue;
      reach=Math.min(reach,Math.max(.008,.458-distance)/travel);
    }
  }
  return reach>=1?moved:project(reach);
}

// Measure one small copy at the end of the subject shot and one at the
// identical pose in the candidate season. No canvas readback in the frame loop.
function sampleFilm(source){
  const tile=document.createElement('canvas');
  tile.width=40;tile.height=26;
  const g=tile.getContext('2d',{willReadFrequently:true});
  const {width:w,height:h}=source;
  g.drawImage(source,.06*w,.15*h,.88*w,.6*h,0,0,tile.width,tile.height);
  return g.getImageData(0,0,tile.width,tile.height).data;
}
function compareFilm(a,b){
  let count=0,delta=0,strong=0,red=0,green=0,blue=0,sum=0,squares=0;
  for(let i=0;i<b.length;i+=4){
    if(a[i+3]<170||b[i+3]<170)continue;
    const r=b[i]-a[i],g=b[i+1]-a[i+1],v=b[i+2]-a[i+2];
    const change=(Math.abs(r)+Math.abs(g)+Math.abs(v))/3;
    const value=b[i]*.21+b[i+1]*.72+b[i+2]*.07;
    count++;delta+=change;red+=r;green+=g;blue+=v;
    if(change>=12)strong++;
    sum+=value;squares+=value*value;
  }
  if(!count)return {keep:false,reason:'empty'};
  const average=delta/count,area=strong/count;
  const tint=(Math.abs(red)+Math.abs(green)+Math.abs(blue))/(3*count);
  const contrast=Math.sqrt(Math.max(0,squares/count-(sum/count)**2));
  // Suppress moving specks and barely perceptible regrades. Retain a
  // localized change, such as leaves turning or sky reflected in small pools.
  const keep=contrast>5&&((average>=3&&(tint>1.8||area>.16))||(area>.08&&average>2));
  return {keep,reason:keep?'distinct':contrast<=5?'flat':'similar',
    average:+average.toFixed(2),area:+area.toFixed(3),contrast:+contrast.toFixed(2)};
}
