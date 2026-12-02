// One rigid body per coach. Sample both bogies so each coach follows the bend.
function forEachRailCoach(time,draw){
  const {portalX,bridgeWest,cars}=SCENE.railway;
  const coachHalf=8.16, centres=16.65;
  const overallLength=2*coachHalf+(cars.length-1)*centres;
  // At handoff, the previous tail clears the west abutment just as the
  // next cab reaches daylight. Both consists travel west on the single track.
  const spacing=overallLength+portalX-bridgeWest;
  const start=-HALF-overallLength;
  const phase=((-13-3.35*time-start)%spacing+spacing)%spacing;
  for(let lead=start+phase;lead<portalX+coachHalf+1;lead+=spacing){
    cars.forEach((_,index)=>{
      const x=lead+index*centres;
      if(x+coachHalf>=-HALF && x-coachHalf<=portalX+1)draw(index,railPose(x));
    });
  }
}
function railPose(x){
  const track=SCENE.railway.track;
  function at(s){
    const u=Math.max(0,Math.min(track.length-1.001,s-track[0][0]));
    const i=Math.floor(u),f=u-i,a=track[i],b=track[i+1];
    return [s,a[1]+f*(b[1]-a[1]),a[2]+f*(b[2]-a[2])];
  }
  const p=at(x),a=at(x-5.66),b=at(x+5.66);
  return [...p,Math.atan2(b[1]-a[1],b[0]-a[0])];
}
function railMesh(vao,faces){
  const p=[],n=[],t=[];
  for(const [colour,v] of faces){
    for(let j=2;j<v.length;j++)for(const q of [v[0],v[j-1],v[j]]){
      p.push(...q);n.push(0,0);t.push(20+colour,q[0],q[2],0);
    }
  }
  return vao(new Float32Array(p),new Float32Array(n),new Float32Array(t),null,
    Uint32Array.from({length:p.length/3},(_,i)=>i));
}
function railFallback(time){
  const surface=[];
  forEachRailCoach(time,(i,[x,y,z,a])=>{
    const faces=SCENE.railway.cars[i],c=Math.cos(a),s=Math.sin(a);
    for(const [id,v] of faces){
      const pts=v.map(([u,w,h])=>[x+u*c-w*s,y+u*s+w*c,z+h]);
      const mid=pts.reduce((m,p)=>m.map((k,j)=>k+p[j]/pts.length),[0,0,0]);
      if(Math.abs(mid[0])>HALF||mid[2]<heightAt(mid[0],mid[1]))continue;
      surface.push({pts,x:mid[0],y:mid[1],z:mid[2],c:SCENE.life.colours[id]});
    }
  });
  return surface;
}

// A flowering spray is a fan of woody spurs. Paint a small atlas on demand;
// the branch tips remain open to the scenery behind the crown.
const railBloomArt=new Map();
function railBloomSpray(base,shade,variant){
  const key=base+':'+shade+':'+variant;
  if(railBloomArt.has(key))return railBloomArt.get(key);
  const tile=new OffscreenCanvas(192,192),g=tile.getContext('2d');
  const random=k=>rnd(variant*151.71+k*3.37);
  const colour=mix(base,'#76516b',.11*shade), buds=mix(colour,'#984467',.32);
  const petals=[mix(colour,'#fff5e3',.43),colour,mix(colour,'#fff1f1',.71),mix(colour,'#b55c80',.23)];
  const flowers=[];
  g.lineCap='round';
  for(let limb=0;limb<9;limb++){
    const seed=limb*37;
    const a=-2.96+limb*.35+.23*(random(seed)-.5);
    const x=95+Math.cos(a)*(64+24*random(seed+1)),y=131+Math.sin(a)*(89+28*random(seed+2));
    const mx=95+.46*(x-95), my=133+.33*(y-133)+9;
    g.beginPath();g.moveTo(94+5*random(seed+3),158);g.quadraticCurveTo(mx,my,x,y);
    g.strokeStyle=shade?'#795765':'#8e6970';g.lineWidth=2.1;g.stroke();
    for(let j=0;j<7;j++){
      const t=.22+.76*j/6, v=1-t, px=v*v*95+2*v*t*mx+t*t*x,py=v*v*158+2*v*t*my+t*t*y;
      const ex=px+(j%2?1:-1)*(7+10*random(seed+j+4)),ey=py-7-11*random(seed+2*j+5);
      g.beginPath();g.moveTo(px,py);g.quadraticCurveTo(px+(ex-px)*.82,py-1,ex,ey);
      g.strokeStyle=buds;g.lineWidth=1.1;g.stroke();
      for(let b=0;b<5;b++)flowers.push([ex+(random(seed+j*13+b)-.5)*17,ey+(random(seed+j*17+b+.6)-.5)*15,1.5+2.4*random(seed+j*7+b+.3)]);
    }
  }
  for(let k=0;k<flowers.length;k++){
    const [x,y,r]=flowers[k];g.fillStyle=petals[k%4];g.beginPath();
    for(let petal=0;petal<5;petal++){
      const a=petal*1.257+k*.58,cx=x+Math.cos(a)*r*.55,cy=y+Math.sin(a)*r*.54;
      g.moveTo(cx,cy);g.ellipse(cx,cy,.53*r,.87*r,a+Math.PI/2,0,Math.PI*2);
    }
    g.fill();
    if(r>2.9){g.fillStyle='#d39579';g.fillRect(x-.58,y-.58,1.16,1.16)}
  }
  railBloomArt.set(key,tile);return tile;
}

// Drift belongs to the emitting crown in world space. The same clock drives
// the train and falling foliage, including pause and camera changes.
function railLitter(time,season,SX,SY,width,height){
  const petals=!!season.blossoms,items=[];
  if(!petals&&season.id!=='autumn')return items;
  for(const tr of TREES){
    if(petals?!tr.K.flowering:(tr.h<5||tr.K===KIND.wood||tr.i%3===0))continue;
    const rad=(tr.r+5)*CAM_K, cx=SX(tr.x,tr.y),cy=SY(tr.x,tr.y,tr.z+.5*tr.h);
    if(cx<-rad||cx>width+rad||cy<-2*rad||cy>height+2*rad)continue;
    const count=petals?(PHONE?6:11):(PHONE?3:6);
    for(let k=0;k<count;k++){
      const seed=tr.i*47.3+k*3.71, phase=(time*(petals?.104:.134)*(.78+.44*rnd(seed))+rnd(seed+.32))%1;
      const a=rnd(seed+1.1)*Math.PI*2, r=tr.r*(.35+.62*rnd(seed+2.1));
      const pulse=a+time*1.26,drift=(petals?3.9:2.9)*phase;
      const x=tr.x+Math.cos(a)*r+drift+.48*Math.sin(pulse+phase*4);
      const y=tr.y+Math.sin(a)*r+drift*.33+.36*Math.cos(.73*pulse);
      if(Math.max(Math.abs(x),Math.abs(y))>=HALF)continue;
      const ground=heightAt(x,y),z=ground+(1-phase)*(tr.z+tr.h*(.55+.39*rnd(seed+3.2))-ground);
      if(z<ground+.04)continue;
      const rx=petals?.11:.19;
      items.push({x,y,z,petals,flutter:pulse*2.3,radius:rx*(.74+.46*rnd(seed+2.6)),alpha:Math.min(1,phase*16,(1-phase)*14),
        paper:petals?['#fff2f0','#ffc8dd','#f596bd'][k%3]:['#d64b29','#f4b83f','#c77732','#eb7931'][k%4]});
    }
  }
  return items;
}
function drawRailLitter(g,o,x,y){
  const r=Math.max(.86*UPX,o.radius*CAM_K);
  g.save();g.translate(x,y);g.rotate(o.flutter*.64);
  g.scale(r*(.38+.62*Math.abs(Math.cos(o.flutter))),r);g.globalAlpha=o.alpha*.94;
  g.fillStyle=o.paper;g.beginPath();
  if(o.petals){
    g.moveTo(0,1);g.bezierCurveTo(-1.2,.21,-.93,-.99,-.32,-.96);
    g.lineTo(.02,-.61);g.lineTo(.28,-1);g.bezierCurveTo(.96,-.85,1.01,.25,0,1);
  }else{
    g.moveTo(0,1);g.lineTo(-.70,.46);g.lineTo(-.49,.06);g.lineTo(-.95,-.47);
    g.lineTo(-.32,-.28);g.lineTo(0,-1.13);g.lineTo(.30,-.31);g.lineTo(.79,-.63);
    g.lineTo(.54,.05);g.lineTo(.70,.43);g.closePath();
  }
  g.fill();g.restore();
}
