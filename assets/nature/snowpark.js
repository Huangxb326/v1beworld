// Pose, tracks and camera share one simulation clock. Each queue uses separate
// terrain and equal release intervals. Positive local y runs downhill.
const PARK_COATS=['#d86b49','#297f88','#dea844','#526ba4','#cd6a82','#468e69'];
function parkRider(lane,index,time) {
  const count=[4,4,5,3][lane],speed=[5.6,4.4,4.85,4.2][lane];
  const y=((time*speed+(index+.30)*132/count+(lane===0?41:lane*8))%132)-66;
  function lineAt(v) {
    if(lane===3){
      const entrance=Math.max(0,Math.min(1,(v+24)/16));
      return 56+(49+7.7*Math.sin(.157*v+index*.12)-56)*entrance;
    }
    if(lane===2){
      const bend=18+2.8*Math.sin(v*.15)+1.6*Math.sin(v*.075+.8);
      const ease=Math.max(0,1-Math.max(0,-3-v,v-18)/8);
      return bend+(22-bend)*ease;
    }
    const features=lane===0?SCENE.park.jumps.slice(0,2).map(([x,lip,s])=>[x,lip-10*s,lip+17*s]):
      SCENE.park.rails.map(([x,a,l])=>[x,a-2,a+l+2]);
    const center=lane===0?-6:-28;
    let x=center+3.35*Math.sin(v*.12+index*.27);
    for(const [cx,a,b] of features) {
      const f=Math.max(0,1-Math.max(0,a-v,v-b)/8);
      x+=(cx-x)*f*f*(3-2*f);
    }
    return x;
  }
  const x=lineAt(y);
  let z=visitorLayer.zg(x,y),air=0,twist=0,tuck=0,slide=false;
  let slope=(visitorLayer.zg(x,y+.26)-visitorLayer.zg(x,y-.26))/.52;
  const jump=lane===0?SCENE.park.jumps.slice(0,2):lane===2?SCENE.park.jumps.slice(2):[];
  for(const [cx,lip,size] of jump){
    const t=(y-lip)/(11.7*size);
    if(t>0&&t<1){
      const h0=visitorLayer.zg(cx,lip),h1=visitorLayer.zg(cx,lip+11.7*size);
      z=Math.max(z,h0+(h1-h0)*t+4*t*(1-t)*2.0*size);
      air=Math.max(0,z-visitorLayer.zg(x,y));tuck=Math.sin(t*Math.PI);
      twist=(index%2?0:2*Math.PI)*t*t*(3-2*t);
      slope=(h1-h0)/(11.7*size)+.32*(1-2*t);
    } else if(t>-.32&&t<=0)tuck=.46*(1+t/.32);
  }
  if(lane===1)for(const [,entry,length,h] of SCENE.park.rails){
    const off=y-entry,d=Math.min(off,length-off);
    if(d> -1.7){
      const ease=Math.min(1,Math.max(0,1+d/1.7));
      z+=h*ease+.14*Math.sin(Math.PI*ease); slide=d>=0;tuck=.32*ease;twist=1.28*ease;
    }
  }
  const dx=(lineAt(y+.08)-lineAt(y-.08))/.16;
  const heading=Math.atan2(1,dx)+twist,lean=Math.sin(y*.12+index*.27)*.20*(1-Math.min(1,air));
  return {x,y,z,slope,air,heading,lean,tuck,slide,lane,index};
}
function parkFollow(time){
  const p=parkRider(0,0,time);
  return {x:p.x,y:p.y+1,z:p.z+1.05,yaw:24,pitch:23,zoom:10.6};
}
function drawSnowpark(ctx,queue,project,time) {
  const g=visitorLayer.zg,k=CAM_K;
  for(const [lane,count] of [4,4,5,3].entries())for(let i=0;i<count;i++){
    const r=parkRider(lane,i,time),{x,y,z,heading,slope,lean,tuck,air}=r;
    if(Math.abs(y)>64.4)continue;
    const ax=Math.cos(heading),ay=Math.sin(heading);
    const crossSlope=(g(x+.26,y)-g(x-.26,y))/.52*(1-Math.min(1,air));
    function local(u,v,h){
      const a=x+u*ax-v*ay,b=y+u*ay+v*ax;
      return project(a,b,z+h+(b-y)*slope+(a-x)*crossSlope);
    }
    const coat=PARK_COATS[(i+lane*2)%PARK_COATS.length],pants=['#35495b','#67617b','#496672'][(lane+i)%3];
    function draw(){
      function stroke(p,c,w){
        ctx.beginPath();p.forEach((v,j)=>j?ctx.lineTo(...v):ctx.moveTo(...v));ctx.strokeStyle=c;
        ctx.lineWidth=Math.max(.35*UPX,k*w);ctx.lineCap=ctx.lineJoin='round';ctx.stroke();
      }
      function fill(p,c,edge){
        ctx.beginPath();p.forEach((v,j)=>j?ctx.lineTo(...v):ctx.moveTo(...v));ctx.closePath();ctx.fillStyle=c;ctx.fill();
        if(edge){ctx.strokeStyle=edge;ctx.lineWidth=Math.max(.36*UPX,.016*k);ctx.stroke()}
      }
      function oval(p,w,h,colour){
        ctx.beginPath();ctx.ellipse(...p,w*k,h*k,0,0,Math.PI*2);ctx.fillStyle=colour;ctx.fill();
      }
      const shadeZ=g(x,y),shadow=project(x+.44+air*.38,y+.38,shadeZ+.025);
      ctx.save();ctx.globalAlpha=.19/(1+air*.18);oval(shadow,.70,.21,'#555e83');ctx.restore();
      const tips=[[-.82,0,.13],[-.79,-.10,.09],[-.67,-.15,.04],[-.34,-.14,.034],[0,-.124,.03],[.58,-.14,.04],[.74,-.13,.085],[.83,-.055,.14],[.83,.065,.14],[.74,.14,.085],[.58,.145,.04],[0,.124,.03],[-.55,.14,.035],[-.73,.13,.07],[-.81,.08,.13]];
      fill(tips.map(p=>local(...p)),['#559ea3','#e49e59','#d66d68'][(i+lane)%3],'#40586a');
      for(const a of [-.59,.46])stroke([local(a,-.11,.071),local(a+.07,.11,.071)],'#fff0c8',.064);
      const h=.73-.22*tuck,shoulder=h+.42,bodyV=lean-.04-tuck*.09;
      for(const sign of [-1,1]){
        const heel=local(sign*.286,.018,.12),knee=local(sign*.215,-.145-tuck*.08,h*.59);
        stroke([local(sign*.11,bodyV,h),knee,heel],pants,.16);
        stroke([heel,local(sign*.30,-.12,.115)],'#394757',.133);
        stroke([local(sign*.285,-.045,.17),local(sign*.285,-.101,.16)],'#cdc3a2',.07);
      }
      const chest=local(.05,bodyV-.04,shoulder),hip=local(0,bodyV,h);
      stroke([hip,chest],coat,.31);
      for(const sign of [-1,1]){
        const wrist=local(sign*(.47-tuck*.16),bodyV-.12,shoulder-.13+sign*(lean+.05)-tuck*.19);
        stroke([local(sign*.12,bodyV,shoulder),local(sign*.31,bodyV-.035,shoulder-.105),wrist],coat,.115);
        oval(wrist,.061,.061,'#415064');
      }
      const head=local(.075,bodyV-.085,shoulder+.205);
      oval(head,.137,.15,'#405469');
      oval([head[0],head[1]-.046*k],.145,.118,['#f3e4c8','#425d73','#b45843'][(i+lane)%3]);
      const face=(-ay*CAM_R[0]+ax*CAM_R[1]);
      oval([head[0]-.046*k*face,head[1]+.003*k],.107,.047,'#85cfdb');
      if(!air&&!r.slide&&Math.abs(lean)>.14&&k>2.3*UPX){
        ctx.save();ctx.globalAlpha=.64;
        for(let n=0;n<6;n++){
          const f=(time*2.1+n/6+i*.17)%1,side=Math.sign(lean);
          const p=project(x+side*(.2+f*.58),y-.32-f*.91,g(x,y-.8)+.10+.31*Math.sin(Math.PI*f));
          oval(p,.035+.025*f,.036,'#ffffff');
        }
        ctx.restore();
      }
    }
    queue.push({d:x*VUX+y*VUY,x,y,z,h:1.7,f:draw});
  }
  for(const [x,y,z,label,kind] of SCENE.park.signs){
    if(k/UPX<(kind==='gate'?1.3:kind==='hut'?4.5:7))continue;
    // Lettering lies on the fabric or front wall and turns with it.
    const o=project(x,y,z),px=project(x+1,y,z),up=project(x,y,z+1);
    if(Math.abs(px[0]-o[0])<k*.3||(kind==='hut'&&VUY<=0))continue;
    queue.push({x,y,z,h:.7,d:x*VUX+y*VUY,f:()=>{
      ctx.save();const f=px[0]<o[0]?-1:1;
      ctx.transform((px[0]-o[0])*f,(px[1]-o[1])*f,o[0]-up[0],o[1]-up[1],...o);
      ctx.fillStyle='#fff4da';ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.font='bold '+(kind==='gate'?'.93':kind==='hut'?'.41':'.53')+'px sans-serif';ctx.fillText(label,0,0);ctx.restore();
    }});
  }
}
