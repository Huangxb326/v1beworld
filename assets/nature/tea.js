// A clipped evergreen hedge has a low waist, curved shoulders and round ends.
// Keep only its centreline in the file; generate the shared solid mesh at startup.
function emitTeaRows(triangle,simple){
  for(const [tone,centerline] of SCENE.tea.rows){
    const points=simple?centerline.filter((_,i)=>i%3===0||i===centerline.length-1):centerline;
    const type=20+SCENE.tea.first+tone;
    let previous;
    for(let i=0;i<points.length;i++){
      const p=points[i],a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
      const len=Math.hypot(b[0]-a[0],b[1]-a[1])||1,nx=(a[1]-b[1])/len,ny=(b[0]-a[0])/len;
      const sections=i===0?[[-.59,.16],[0,.86]]:i===points.length-1?[[0,.86],[.59,.16]]:[[0,1]];
      for(const [along,scale] of sections){
        const x=p[0]+ny*along,y=p[1]-nx*along;
        const profile=simple?[[-.80,.44],[0,1.0],[.80,.44]]:
          [[-.70,-.10],[-.82,.45],[-.74,.72],[-.53,.90],[-.25,1.00],[.25,1.00],[.53,.90],[.74,.72],[.82,.45],[.70,-.10]];
        const ring=profile.map(([w,h])=>{
          const xx=x+nx*w*scale*p[2],yy=y+ny*w*scale*p[2];
          return [xx,yy,heightAt(xx,yy)+h*.78*(.70+.30*scale)+.045*Math.sin(x*2.4+y+w*3.7)];
        });
        if(previous){
          for(let j=1;j<ring.length;j++){
            const normal=[nx*(j-3.5)/3,ny*(j-3.5)/3,1];
            triangle([previous[j-1],previous[j],ring[j]],type,normal);
            triangle([previous[j-1],ring[j],ring[j-1]],type,normal);
          }
        }
        if((i===0&&along<0)||(i===points.length-1&&along>0))
          for(let j=2;j<ring.length;j++)triangle([ring[0],ring[j-1],ring[j]],type,[ny,-nx,0]);
        previous=ring;
      }
    }
  }
}
function drawTeaActivity(ctx,items,P,person,t){
  const season=SEASON_ID;
  for(const [idx,[x,y,z]] of SCENE.tea.fans.entries()){
    items.push({x,y,z,h:.9,d:x*VUX+y*VUY,f:()=>{
      const phase=idx*1.87+((season==='spring'||season==='winter')?t*2.9:0);
      for(let k=0;k<3;k++){
        const a=phase+k*2*Math.PI/3;
        const blade=[[.06,0],[.80,.08],[.89,.01],[.24,-.083]].map(([r,b])=>P(x+r*Math.cos(a)-b*Math.sin(a),y-.29,z+r*Math.sin(a)+b*Math.cos(a)));
        ctx.beginPath();blade.forEach(([u,v],i)=>i?ctx.lineTo(u,v):ctx.moveTo(u,v));ctx.closePath();ctx.fillStyle='#486c76';ctx.fill();
      }
    }});
  }
  for(const [idx,route] of SCENE.tea.work.entries()){
    if(season==='winter'&&idx!==1)continue;
    const phase=(1-Math.cos(t*.038+idx*1.32))*.5*(route.length-1);
    const i=Math.min(route.length-2,Math.floor(phase)),a=route[i],b=route[i+1],f=phase-i;
    const dist=Math.hypot(b[0]-a[0],b[1]-a[1]),dx=(b[0]-a[0])/dist,dy=(b[1]-a[1])/dist;
    const x=a[0]+(b[0]-a[0])*f,y=a[1]+(b[1]-a[1])*f;
    const z=heightAt(x,y),cut=season!=='winter';
    for(const side of cut?[-1,1]:[1]){
      const u=x-dy*1.04*side,v=y+dx*1.04*side,h=heightAt(u,v);
      const o={kind:'worker',h:1.67,c:season==='winter'?'#b85035':side===1?'#236a82':'#d67d32',t:'#394b60',s:'#e9b085',hat:side===1?'#eddfaa':'#fcf2d4',face:[side*dy,-side*dx],ph:t*.25+idx};
      items.push({x:u,y:v,z:h,h:o.h,d:u*VUX+v*VUY,f:()=>person(u,v,h,o,false)});
    }
    if(cut)items.push({x,y,z,h:1.45,d:x*VUX+y*VUY,f:()=>{
      const along=(s,r,h)=>P(x+dx*s-dy*r,y+dy*s+dx*r,z+h);
      const poly=(pts,col)=>{ctx.beginPath();pts.forEach((q,i)=>i?ctx.lineTo(...along(...q)):ctx.moveTo(...along(...q)));ctx.closePath();ctx.fillStyle=col;ctx.fill()};
      poly([[-.13,-.75,1.03],[-.13,.75,1.03],[.16,.63,1.23],[.16,-.62,1.23]],'#b35534');
      poly([[-.16,-.6,1.12],[-.18,.62,1.12],[-.97,.43,.95],[-1.12,-.25,.91]],'#d7cf99');
      ctx.beginPath();ctx.moveTo(...along(0,-.93,1.07));ctx.lineTo(...along(.11,0,1.30));ctx.lineTo(...along(0,.93,1.07));ctx.strokeStyle='#47615b';ctx.lineWidth=Math.max(.55*UPX,.065*CAM_K);ctx.stroke();
    }});
  }
}
