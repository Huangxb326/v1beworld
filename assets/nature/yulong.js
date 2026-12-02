// Lashings, chairs and umbrella all move with the pitch of the bamboo hull.
function drawYulongRaft(ctx,project,person,b,loc,t){
  const {cx,cy,dx,dy,z}=loc,level=visitorLayer.wlAt;
  const slope=(level(cx+dx*2.8,cy+dy*2.8)-level(cx-dx*2.8,cy-dy*2.8))/5.6;
  const at=(u,v,h)=>project(cx+dx*u-dy*v,cy+dy*u+dx*v,z+h+u*slope);
  const poly=(pts,col)=>{
    ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(...at(...p)):ctx.moveTo(...at(...p)));ctx.closePath();
    ctx.fillStyle=col;ctx.fill();ctx.strokeStyle=mix(col,'#334e48',.29);ctx.lineWidth=.37*UPX;ctx.stroke();
  };
  const line=(pts,col,width)=>{
    ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(...at(...p)):ctx.moveTo(...at(...p)));
    ctx.strokeStyle=col;ctx.lineWidth=Math.max(.39*UPX,width*CAM_K);ctx.lineCap='round';ctx.stroke();
  };
  for(const side of [-1,1])for(let i=0;i<6;i++){
    const u=(i+(t*.55+b.ph)%1)/6;
    ctx.globalAlpha=.52*(1-u);
    line([[-3.2-u*4,side*(.87+.87*u),.03],[-3.6-u*4,side*(.94+.93*u),.03]],'#e4edcb',.075);
  }
  ctx.globalAlpha=1;
  for(let i=0;i<9;i++){
    const v=(i-4)*.195;
    poly([[-3.45,v-.087,.19],[2.48,v-.087,.19],[3.56,v-.087,.5],[3.56,v+.087,.5],[2.48,v+.087,.19],[-3.45,v+.087,.19]],
      ['#bdad72','#d7c895','#b7a97b'][i%3]);
  }
  // Bamboo nodes and pale circular ends distinguish the individual bound culms up close.
  if(CAM_K/UPX>6)for(let i=0;i<9;i++){
    const v=(i-4)*.195;
    for(let u=-3.12+.18*(i%3);u<2.4;u+=.87)
      line([[u,v-.07,.207],[u+.018,v+.07,.207]],'#9f996d',.021);
    poly([[3.55,v-.087,.49],[3.55,v+.087,.49],[3.55,v+.076,.37],[3.55,v-.076,.37]],'#ac985f');
  }
  for(const u of [-2.6,-1.2,1.65,2.3])line([[u,-.88,.21],[u,.88,.21]],'#746a4a',.083);
  for(const v of [-.43,.43]){
    poly([[-.06,v-.33,.54],[.65,v-.33,.54],[.65,v+.33,.54],[-.06,v+.33,.54]],'#a17342');
    poly([[-.06,v-.32,.54],[-.06,v+.32,.54],[-.18,v+.32,1.02],[-.18,v-.32,1.02]],'#bc8d56');
    person(cx+.33*dx-dy*v,cy+.33*dy+dx*v,z+.54+.33*slope,{kind:'sit',face:[dx,dy],
      c:v>0?'#ec9c44':'#d98251',s:'#d1a482',t:'#4b666c',hat:v>0?'#f2d5a2':null},false);
  }
  const a=.20,phase=Math.sin(t*1.47+b.ph);
  const ru=-2.20,rv=.06;
  person(cx+dx*ru-dy*rv,cy+dy*ru+dx*rv,z+.20+ru*slope,{kind:'stand',face:[dx,dy],
    c:'#54788d',s:'#c7966e',t:'#435664',hat:'#dbbb80'},false);
  line([[ru-.8+1.52*phase,-1,-.05],[ru+.05,-.34,1.28],[ru+.5-.62*phase,-.13,2.07]],'#89724e',.066);
  line([[a,.08,.22],[a,.08,2.18]],'#785f49',.069);
  const colors=['#ed8369','#fae2a3','#70b6a7','#78a8c4','#f3ce57','#f6e3ba','#e88f83','#77b5a6'];
  for(let i=0;i<8;i++){
    const rim=k=>[a+1.21*Math.cos(k*Math.PI/4),.08+1.21*Math.sin(k*Math.PI/4),1.94];
    poly([[a,.08,2.38],rim(i),rim(i+1)],colors[(i+Math.floor(b.ph))%8]);
  }
}

// Paint translucent banks among the trees, with their low points following the river.
let riverMistArt;
function yulongMistItems(t){
  if(!riverMistArt){
    const lattice=new Float32Array(4096).map((_,i)=>rnd(i+.81));
    function noise(x,y){
      const a=Math.floor(x),b=Math.floor(y);
      let u=x-a,v=y-b;u*=u*(3-2*u);v*=v*(3-2*v);
      const get=(i,j)=>lattice[(i&63)+64*(j&63)];
      return (1-v)*((1-u)*get(a,b)+u*get(a+1,b))+v*((1-u)*get(a,b+1)+u*get(a+1,b+1));
    }
    const shapes=Array.from({length:4},(_,k)=>{
      const w=176,h=66,cv=new OffscreenCanvas(w,h),c=cv.getContext('2d'),img=c.createImageData(w,h);
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const u=x/w,v=y/h,detail=noise(7*u+k*11,4*v)*.55+noise(16*u+k,8*v+3)*.3+noise(33*u,14*v+k)*.15;
        const mid=.47+.19*(noise(4*u,3*k)-.5);
        const shape=Math.max(0,1-((u-.5)*2)**2-((v-mid)*2.16)**2);
        const a=4*(x+y*w);img.data[a]=223+20*detail;img.data[a+1]=236+13*detail;img.data[a+2]=236+12*detail;
        img.data[a+3]=Math.min(1,shape*shape*Math.max(0,detail-.23)*2.5)*210;
      }
      c.putImageData(img,0,0);return cv;
    });
    const banks=[];
    for(const line of SCENE.lines.flow){
      let carry=0;
      for(let j=1;j<line.length;j++){
        const [x,y]=line[j-1],dx=line[j][0]-x,dy=line[j][1]-y,len=Math.hypot(dx,dy);
        if(!len)continue;
        for(;carry<len;carry+=16){
          const i=banks.length;
          for(const side of [-1,0,1]){
            const offset=side*(17+15*rnd(i+side+.4));
            const cx=x+(dx*carry-dy*offset)/len,cy=y+(dy*carry+dx*offset)/len;
            if(Math.max(Math.abs(cx),Math.abs(cy))>HALF-3)continue;
            banks.push({x:cx,y:cy,z:heightAt(cx,cy)+2+3*rnd(i+side+.2),mist:true,i:banks.length});
          }
        }
        carry-=len;
      }
    }
    riverMistArt={banks,shapes};
  }
  return riverMistArt.banks;
}
function drawYulongMist(ctx,bank,SX,SY,t){
  const {x,y,z,i}=bank,ph=i*2.41;
  const xx=x+4*Math.sin(t*.048+ph),yy=y+1.7*Math.cos(t*.054+ph);
  const w=(58+27*rnd(i+.81))*CAM_K,h=CAM_K*(6+Math.abs(CAM_V[2])*14+3*rnd(i));
  ctx.save();ctx.globalCompositeOperation='source-atop';ctx.globalAlpha=.77+.16*Math.sin(t*.074+i);
  ctx.drawImage(riverMistArt.shapes[i%4],SX(xx,yy)-w/2,SY(xx,yy,z)-h/2,w,h);ctx.restore();
}
