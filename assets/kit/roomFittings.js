// Architecture, fittings and objects used in both media. The floor plans own
// collision. Solid additions stay on a wall or inside a furniture footprint.
function roomFittings(layout, kit) {
  const {design, finish:f, floor, ceiling} = layout;
  const {solid, vessel, face, at, circle, emitters, realistic} = kit;
  const {detail, theme, seed, items} = design;
  const {wall, trim, furniture:wood, accent} = f;
  const paper = mix('#fff3dc',wall,.2), ink = mix(trim,'#201e23',.43);
  const brass = mix('#e7af55',wood,.24), glaze = mix(accent,'#fbebc7',.23);
  const complete = layout.stage === 'complete';
  const finished = complete || layout.stage === 'finish';
  const cell=256, sheet=makeSurface(4*cell,2*cell);
  const g=sheet.getContext('2d'),prints=streetBatch(sheet);
  prints.surface=4;
  const fill=(x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(x,y,w,h)};
  function ellipse(x,y,w,h,rotation,c) {
    g.beginPath();g.ellipse(x,y,w,h,rotation,0,Math.PI*2);
    g.fillStyle=c;g.fill();
  }
  function shape(points,c) {
    g.beginPath();for(const p of points)g.lineTo(...p);
    g.closePath();g.fillStyle=c;g.fill();
  }
  function panel(i,draw) {
    g.save();g.translate((i%4)*cell,Math.floor(i/4)*cell);
    g.beginPath();g.rect(0,0,cell,cell);g.clip();draw();g.restore();
  }
  // One recognisable illustration per programme. Keep the other cells for
  // secondary prints so repeated bays do not become rows of the same logo.
  function activityPrint() {
    const use=design.use, morning=theme%2===0;
    const line=(x,y,a,b,w,c)=>{
      const h=Math.max(.01,Math.hypot(a-x,b-y)),u=(a-x)*w/h/2,v=(b-y)*w/h/2;
      shape([[x-v,y+u],[a-v,b+u],[a+v,b-u],[x+v,y-u]],c);
    };
    if(use==='work'||use==='reading'||use==='reception'){
      fill(0,0,256,256,ink);
      for(let i=0;i<17;i++){
        fill(i*16,0,1,256,mix(ink,paper,.21));fill(0,i*16,256,1,mix(ink,paper,.21));
      }
      for(let i=0;i<3;i++){
        const x=49+i*61,y=98-((theme+i)%3)*24;
        shape([[x,y],[x+38,y-17],[x+38,168],[x,187]],mix(glaze,ink,.42));
        shape([[x-20,y-11],[x,y],[x,187],[x-20,175]],accent);
        shape([[x-20,y-11],[x,y],[x+38,y-17],[x+18,y-28]],paper);
        for(let j=y+13;j<180;j+=12)line(x,j,x+38,j-17,2,paper);
      }
      fill(29,212,196,2,detail);fill(29,219,43,7,paper);fill(76,219,24,7,glaze);
    }else if(use==='dining'||use==='pantry'){
      fill(0,0,256,256,morning?accent:ink);
      ellipse(100,110,74,75,0,detail);
      ellipse(128,199,94,14,0,paper);
      ellipse(181,143,35,28,0,paper);
      ellipse(181,143,24,17,0,ink);
      shape([[46,107],[190,107],[174,178],[154,197],[86,197],[63,180]],paper);
      ellipse(118,108,72,16,0,paper);ellipse(118,109,63,11,0,ink);
      for(let i=0;i<3;i++){
        let x=86+i*31;
        for(let y=35;y<90;y+=3){
          const u=86+i*31+6*Math.sin(y*.124+i*.6);
          line(x,y,u,y+3,5,paper);x=u;
        }
      }
      for(const [x,y] of [[60,228],[86,229],[201,77]])ellipse(x,y,11,6,x*.2,glaze);
    }else if(use==='textiles'||use==='craft'||use==='retail'){
      fill(0,0,256,256,ink);
      for(let j=0;j<3;j++)for(let i=0;i<4;i++){
        const x=41+58*i,y=53+74*j;
        for(let k=0;k<6;k++){
          const angle=k*Math.PI/3+theme*.36;
          ellipse(x+Math.sin(angle)*14,y+Math.cos(angle)*14,6,14,-angle,
                  [paper,glaze,detail,accent][(i+2*j+k%2)%4]);
        }
        ellipse(x,y,6,6,0,brass);
      }
    }else{
      const sky=morning?glaze:ink;
      fill(0,0,256,256,sky);
      ellipse(79+theme*28,82,42,42,0,morning?detail:paper);
      shape([[0,140],[43,76],[132,148],[208,85],[256,132],[256,202],[0,202]],mix(sky,trim,.45));
      fill(0,153,256,103,mix(ink,accent,.4));
      for(let i=0;i<12;i++){
        const w=(12-i)*6;
        fill(79+theme*28-w/2+Math.sin(i*4)*14,157+7*i,w,3,i%3?detail:paper);
      }
      for(const [x,y] of [[40,169],[206,207]]){
        shape([[x-18,y],[x+19,y],[x+9,y+7],[x-12,y+7]],trim);
        shape([[x-2,y-40],[x-2,y-2],[x-17,y-2]],paper);
        shape([[x+1,y-33],[x+1,y-2],[x+14,y-2]],glaze);
      }
    }
  }
  // Spare cells in the same atlas carry a botanical plate and a woven print.
  const pictures=[0,1,2,3,6,7];
  for(const [k,tile] of pictures.entries())panel(tile,()=>{
    const variant=(k+theme)%pictures.length;
    if(complete&&variant===0&&design.use!=='quiet'&&design.use!=='utilities'){
      activityPrint();return;
    }
    fill(0,0,256,256,variant===2?accent:paper);
    if(variant===0) {
      ellipse(160,75,45,45,0,detail);
      for(let j=0;j<4;j++) {
        const ridge=Array.from({length:18},(_,i)=>[i*16,
          110+j*34+Math.sin(i*.352+seed+j*2)*23+Math.cos(i*.656+j)*6]);
        shape([...ridge,[270,260],[0,260]],mix(glaze,ink,j*.3));
      }
    } else if(variant===1) {
      for(let j=0;j<4;j++) {
        const x=112+12*j, y=152+8*j, r=92-19*j;
        ellipse(x,y,r,r,0,[detail,paper,glaze,ink][j]);
        fill(x-r,y,2*r,118,[detail,paper,glaze,ink][j]);
      }
      ellipse(196,41,21,21,0,accent);
    } else if(variant===2) {
      for(const d of [-1,1]) {
        shape([[129,236],[125+43*d,32],[135,236]],paper);
        for(let n=0;n<5;n++){
          const sign=n%2?1:-1;
          ellipse(125+sign*22+(n+1)*d*7,183-n*32,34,12,.66*-sign,
            n===3?detail:mix(paper,accent,n*.12));
        }
      }
      fill(83,193,95,63,detail);
    } else if(variant===4) {
      const angle=seed%2?1:-1;
      for(let j=0;j<5;j++){
        const line=Array.from({length:12},(_,i)=>[128+angle*(j*40-68)*i/11+12*Math.sin(i*.24),238-i*(14+j*.94)]);
        shape([...line,[124,238]],ink);
        for(let n=6;n<=11;n+=2){
          const [x,y]=line[n];
          ellipse(x,y,6+n*.38,19,-.13*(2-j)+angle*(n%4?.52:-.52),
                  [glaze,accent,detail,ink][(n+j+theme)%4]);
        }
      }
      shape([[91,207],[165,207],[152,256],[101,256]],wood);
    } else if(variant===5) {
      for(let i=0;i<9;i++){
        const y=8+i*27;
        fill(0,y,256,24,[accent,detail,glaze,ink][(i+theme)%4]);
        for(let j=0;j<11;j++){
          const x=j*26+(i%2?0:13);
          shape([[x-12,y+13],[x,y+2],[x+12,y+13],[x,y+21]],paper);
          ellipse(x,y+12,3,3,0,trim);
        }
      }
    } else {
      fill(20,20,97,140,accent);fill(127,20,109,67,detail);
      ellipse(183,170,45,67,0,glaze);fill(20,179,97,57,ink);
      ellipse(66,66,28,28,0,paper);
    }
  });
  for(let k=4;k<=5;k++)panel(k,()=>{
    const border=k===4?accent:detail, field=k===4?detail:accent;
    fill(0,0,256,256,border);
    for(const [i,c] of [[5,paper],[8,ink],[12,border],[22,paper],[25,field]])
      fill(i,i,256-2*i,256-2*i,c);
    for(let i=0;i<12;i++)for(const v of [17,239]) {
      const x=18+i*20;
      shape([[x-5,v],[x,v-4],[x+5,v],[x,v+4]],paper);
      shape([[v-4,x],[v,x-5],[v+4,x],[v,x+5]],paper);
    }
    const weave=(theme+k+Math.floor(seed/71))%4;
    if(weave===2){
      for(let i=0;i<8;i++){
        const a=27+i*25;
        fill(a,25,i%2?4:12,206,mix(border,paper,i%2?.4:.12));
        fill(25,a,206,3,mix(paper,border,.4));
      }
    }else if(weave===3) {
      for(let j=0;j<5;j++)for(let i=0;i<5;i++){
        const x=28+i*40,y=28+j*40;
        shape([[x,y],[x+20,y+20],[x+40,y],[x+40,y+14],[x+20,y+34],[x,y+14]],j%2?paper:border);
      }
    }else if(weave===1) {
      for(let i=0;i<5;i++)for(let j=0;j<5;j++){
        const x=48+i*40,y=48+j*40;
        shape([[x,y-19],[x+18,y],[x,y+19],[x-18,y]],(i+j)%2?border:paper);
        fill(x-5,y-5,10,10,field);
      }
    } else {
      for(const [r,c] of [[98,border],[90,paper],[84,border],[62,ink],[50,field],[38,paper],[31,border]])
        shape([[128,128-r],[128+r,128],[128,128+r],[128-r,128]],c);
    }
    for(let i=0;i<256;i+=2)fill(0,i,256,1,'#4a301226');
  });
  function print(points,index,start=0,end=1) {
    const x=index%4*cell,y=Math.floor(index/4)*cell;
    const l=2+252*start,r=2+252*end;
    prints.face(points,'#ffffff',[[l,254],[r,254],[r,2],[l,2]].map(([u,v])=>[(x+u)/sheet.width,(y+v)/sheet.height]));
  }
  if(complete&&design.inlay){
    const [a,b,,d]=design.inlay;
    const q=(t,s)=>[a[0]+(b[0]-a[0])*t+(d[0]-a[0])*s,a[1]+(b[1]-a[1])*t+(d[1]-a[1])*s];
    const strip=(x,y,u,v,z,c)=>face(at([q(x,y),q(u,y),q(u,v),q(x,v)],floor+z),c);
    const home=['residence','lodging','reading','dining','textiles'].includes(design.use);
    const field=mix(accent,home?ink:f.floor,home?.23:.36);
    // Long, fine inlaid borders on public floors. A soft woven centre in homes.
    for(const j of [0,1]){
      const m=.035*j,n=.015*j,c=j?brass:trim;
      for(const x of [m,1-m-.014])strip(x,n,x+.014,1-n,.005,c);
      for(const y of [n,1-n-.007])strip(m+.014,y,1-m-.014,y+.007,.005,c);
    }
    if(home){
      strip(.05,.023,.95,.977,.005,field);
      for(let i=0;i<11;i++){
        const y=.088+i*.082;
        for(const x of [.105,.895]){
          face(at([q(x-.034,y),q(x,y-.023),q(x+.034,y),q(x,y+.023)],floor+.008),
               i%2?glaze:detail);
        }
        strip(.158,y,.842,y+.004,.008,mix(field,paper,.12));
      }
      for(const j of [0,1,2]){
        const y=.252+j*.248;
        for(const [k,s] of [1,.87,.41,.32].entries()){
          face(at([q(.5-.25*s,y),q(.5,y-.106*s),q(.5+.25*s,y),q(.5,y+.106*s)],floor+.008+.002*k),
               [glaze,field,detail,field][k]);
        }
      }
    }else{
      for(const y of [.049,.933])for(let i=0;i<9;i++){
        const x=.08+i*.094;
        strip(x,y,x+.085,y+.024,.005,i%2?field:brass);
      }
    }
  }
  let wallIndex=0,pictureIndex=seed%pictures.length,featured=false;
  function nearApproach([x,y]){
    const {inside,heading}=layout.door;
    if(!inside||!heading)return true;
    const u=x-inside[0],v=y-inside[1];
    if(u*heading[0]+v*heading[1]<.79*Math.hypot(u,v))return false;
    // The exterior walls are built first. Do not give the feature to a
    // far wall or the reverse of a partition hidden from the threshold.
    for(const ring of [...layout.outline,...layout.partitions]){
      for(let j=0;j<ring.length;j++){
        const [a,b]=ring[j],[c,d]=ring[(j+1)%ring.length],dx=c-a,dy=d-b;
        const det=u*dy-v*dx;
        if(Math.abs(det)<1e-8)continue;
        const m=a-inside[0],n=b-inside[1];
        const t=(m*dy-n*dx)/det,s=(m*v-n*u)/det;
        if(t>0&&t<.99999&&s>=0&&s<=1)return false;
      }
    }
    return true;
  }
  function bay(paint,point,left,right,offset,sill=ceiling,head=floor) {
    const width=right-left;
    if(!finished || width<.1)return;
    const n=wallIndex++;
    const low=floor+.09,top=Math.min(floor+.86,sill-.065),base=mix(trim,wall,.42);
    const slats=design.dado==='slats',tile=design.dado==='tile';
    if(design.dado!=='rail'&&top>low+.12){
      const colour=slats?wood:mix(accent,wall,design.dado==='panels'?.15:.54);
      paint(left,right,low,top,colour,offset);
      paint(left,right,top-.01,top+.035,trim,offset+.006);
      paint(left,right,top+.035,top+.051,mix(trim,paper,.43),offset+.008);
      const count=Math.min(88,Math.max(1,Math.round(width/(slats?.16:tile?.27:1.08))));
      for(let i=0;i<count;i++) {
        const x=left+i*width/count,end=left+(i+1)*width/count;
        paint(x,Math.min(end,x+(slats?.04:tile?.009:.024)),low,top,tile?paper:trim,offset+.004);
        if(!slats&&!tile&&end-x>.43) {
          paint(x+.085,end-.067,low+.09,top-.09,mix(colour,ink,.24),offset+.004);
          paint(x+.105,end-.087,low+.11,top-.11,mix(colour,paper,.09),offset+.006);
        }
      }
      if(tile)for(let i=1;low+i*.25+.016<top;i++)
        paint(left,right,low+i*.25,low+i*.25+.012,paper,offset+.005);
    }
    if(head<ceiling-.13)paint(left,right,ceiling-.12,ceiling-.086,base,offset+.004);
    if(sill<ceiling||head>floor)return;
    if(design.use==='quiet'||width<1.9||((n+seed)%4===2&&width<4))return;
    const spans=Math.min(8,Math.max(1,Math.round(width/(design.use==='exhibition'?4.6:6.1))));
    for(let i=0;i<spans;i++){
      // Count prints, not wall bays. Window and door gaps must not advance the sequence.
      let k=pictures[pictureIndex++%pictures.length];
      const mid=left+width*(i+.5)/spans;
      if(k===pictures[(6-theme)%6])k=pictures[pictureIndex++%pictures.length];
      // A recessed colour field and a rail of light give wide, unbroken
      // walls a focal plane. Use narrow pictures between real openings.
      if(!featured&&complete&&design.use!=='utilities'&&width/spans>=3.16&&ceiling-floor>2.48
         &&nearApproach(point(mid,floor+1.5,offset))){
        featured=true;
        const size=Math.min(1.38,width/spans*.324,ceiling-floor-1.327);
        const low=floor+1.578-size*.49,high=low+size;
        const d=offset+.019,edge=size*.51,wing=edge+.243;
        const art=pictures[(6-theme)%6];
        const style=(theme+Math.floor(seed/7))%3;
        const top=style?ceiling-.121:high+.173;
        paint(mid-wing,mid+wing,floor+.88,top,style===2?wood:mix(accent,ink,.47),offset+.009);
        for(const sign of [-1,1])for(let n=0;n<(style===2?4:1);n++){
          const x=mid+sign*(wing-.051-.04*n);
          paint(x-.009,x+.009,floor+.884,top,style===2?trim:brass,d);
        }
        paint(mid-edge-.024,mid+edge+.024,low-.036,high+.036,trim,d);
        paint(mid-edge,mid+edge,low-.012,high+.012,paper,d+.003);
        const l=mid-edge+.052,r=mid+edge-.052;
        print([point(l,low+.044,d+.009),point(r,low+.044,d+.009),
          point(r,high-.044,d+.009),point(l,high-.044,d+.009)],art);
        const h=high+.093;
        paint(mid-.348,mid+.348,h,h+.039,brass,d+.01);
        emitters.face([point(mid-.319,h-.013,d+.018),point(mid+.319,h-.013,d+.018),
          point(mid+.319,h,d+.018),point(mid-.319,h,d+.018)],'#ffdfa3');
        registerLamp(point(mid,h-.051,d+.07),true,.64);
        continue;
      }
      // Break up long, uninterrupted bays. The three panels share one print,
      // including its horizon. This light is registered in the room light rig.
      if(complete&&width/spans>4.35&&ceiling-floor>2.39&&(k+n+i+theme)%3!==1){
        const extent=Math.min(2.54,width/spans*.56);
        const h=Math.min(1.13,ceiling-floor-1.49);
        const lo=floor+1.53-h*.48,hi=lo+h;
        const d=offset+.018;
        const start=(pictureIndex+Math.floor(seed/31)+i*2)%6;
        const m=pictures[(start+((start+theme)%6===0?1:0))%6];
        for(let j=0;j<3;j++){
          const l=mid-extent*.5+j*extent/3+.039,r=l+extent/3-.078;
          const y=lo+(j===1?0:.063),z=hi-(j===1?0:.063);
          paint(l-.027,r+.031,y-.031,z+.025,base,d-.004);
          paint(l-.021,r+.021,y-.021,z+.021,trim,d);
          print([point(l,y,d+.005),point(r,y,d+.005),point(r,z,d+.005),point(l,z,d+.005)],
                m,j/3,(j+1)/3);
        }
        const y=hi+.124;
        paint(mid-.086,mid+.086,y-.06,y+.033,trim,d);
        paint(mid-.51,mid+.51,y,y+.036,brass,d+.009);
        emitters.face([point(mid-.47,y-.014,d+.011),point(mid+.47,y-.014,d+.011),
                       point(mid+.47,y,d+.011),point(mid-.47,y,d+.011)],'#ffeabe');
        registerLamp(point(mid,y-.027,d+.058),true,.54);
        continue;
      }
      const h=Math.min(1.06,ceiling-floor-1.54,design.use==='exhibition'?1.05:k%2?.8:.69);
      if(h<.4)continue;
      const w=Math.min(width/spans*.64,h*(k%2?.83:1.55));
      const y=floor+1.56-h*.46,l=mid-w*.5,r=mid+w*.5;
      const d=offset+.017;
      paint(l-.055,r+.059,y-.062,y+h+.04,base,d-.004);
      paint(l-.048,r+.048,y-.048,y+h+.048,ink,d);
      paint(l-.018,r+.018,y-.018,y+h+.018,paper,d+.005);
      const a=w*.056,b=h*.075;
      print([point(l+a,y+b,d+.008),point(r-a,y+b,d+.008),
             point(r-a,y+h-b,d+.008),point(l+a,y+h-b,d+.008)],k);
    }
  }
  function ceilingRails() {
    if(!finished||f.ceilingPattern!=='beams'||ceiling-floor<2.46)return;
    // Span each interval inside the actual footprint. Concavities and courtyard
    // holes split the beam. Never bridge over an opening or outdoor space.
    const {at:base,along:u,normal:v}=layout.door;
    const local=([x,y])=>[u[0]*(x-base[0])+u[1]*(y-base[1]),v[0]*(x-base[0])+v[1]*(y-base[1])];
    const rings=layout.outline.map(ring=>ring.map(local));
    const ys=rings[0].map(p=>p[1]),low=Math.min(...ys),high=Math.max(...ys);
    const count=Math.min(18,Math.round((high-low)/2.34));
    for(let i=0;i<count;i++){
      const y=low+(high-low)*(i+.5)/count,cuts=[];
      for(const ring of rings)for(let j=0;j<ring.length;j++){
        const [a,b]=ring[j],[c,d]=ring[(j+1)%ring.length];
        if((b>y)!==(d>y))cuts.push(a+(y-b)*(c-a)/(d-b));
      }
      cuts.sort((a,b)=>a-b);
      for(let j=1;j<cuts.length;j+=2) {
        const x=(cuts[j]+cuts[j-1])*.5, half=(cuts[j]-cuts[j-1])*.5-.16;
        if(half<.5)continue;
        const beam=kit.orientedRect(base[0]+u[0]*x+v[0]*y,base[1]+u[1]*x+v[1]*y,half,.068);
        solid(beam,ceiling-.118,ceiling,wood,true);
        face(at(beam,ceiling-.118),trim);
      }
    }
  }
  function windowTrim(point,left,right,low,high) {
    const width=right-left;
    if(!finished || width<.42 || high-low<.45)return;
    const pos=(a,b,d)=>point(a,b,d);
    if(low>floor+.36){
      const lip=[pos(left,low,.137),pos(right,low,.137),pos(right,low,.225),pos(left,low,.225)];
      solid(lip.map(([x,y])=>[x,y]),low-.031,low+.016,wood,true);
    }
    const home=design.use==='residence'||design.use==='lodging';
    if(home&&width>1.12&&high-low>1.05){
      const bottom=Math.max(floor+.24,low-.18),top=Math.min(high+.09,ceiling-.14);
      const rail=[pos(left,top,.134),pos(right,top,.134),pos(right,top,.197),pos(left,top,.197)];
      solid(rail.map(([x,y])=>[x,y]),top-.021,top+.017,trim,true);
      for(const sign of [-1,1]){
        const start=sign===1?left:right;
        const span=Math.min(.268,width*.118);
        for(let i=0;i<8;i++){
          const a=start+span*i*sign/8,b=start+span*(i+1)*sign/8;
          const offset=j=>.153+(j%2)*.045;
          const end=bottom+.012*(i%2);
          face([pos(a,end,offset(i)),pos(b,end,offset(i+1)),
                pos(b,top,offset(i+1)),pos(a,top,offset(i))],
                mix(i%2?paper:wall,accent,theme%2?.43:.21));
        }
      }
    }
    if(high-low>1.36 && design.dado==='slats'){
      const h=high-.245;
      face([pos(left,h,.133),pos(right,h,.133),pos(right,h+.024,.133),pos(left,h+.024,.133)],trim);
    }
  }
  function registerLamp(p,low,strength) {
    kit.rig?.lights.push({p,low,strength});
  }
  function smallLamp(pos,h) {
    const z=floor+h;
    vessel(pos,z,z+.032,.092,.082,trim);
    vessel(pos,z+.032,z+.245,.017,.013,brass);
    const low=at(circle(pos,.144),z+.218),high=at(circle(pos,.093),z+.398);
    for(let i=0;i<12;i++){
      const j=(i+1)%12;
      emitters.face([low[i],low[j],high[j],high[i]],'#ffe8a3');
    }
    face(high,brass);emitters.face(low,'#ffebaf');
    registerLamp([...pos,z+.264],true,.77);
  }
  function pendant(x,y,index) {
    const light='#fff1c8',point=[x,y],stem=ceiling-.035;
    const kind=design.lamp,drop=Math.min(kind==='strip'?.1:kind==='track'?.25:.54,ceiling-floor-2.06);
    const end=ceiling-drop;
    if(drop<.06)return;
    registerLamp([x,y,end-.018],false,kind==='strip'?.56:kind==='track'?.64:.82);
    if(kind==='strip'||kind==='track'){
      const rect=(w,d)=>kit.orientedRect(x,y,w,d);
      solid(rect(.57,.084),end,end+.068,trim);
      emitters.face(at(rect(.54,.067),end-.003),light);
      if(kind==='track')for(const side of [-1,1]){
        const [a,b]=layout.door.along;
        const p=[x+a*side*.41,y+b*side*.41];
        vessel(p,end-.083,ceiling,.081,.051,ink);
        emitters.face(at(circle(p,.071),end-.084),light);
      }
      return;
    }
    vessel(point,stem,ceiling,.09,.095,trim);
    vessel(point,end,stem,.011,.011,ink);
    const radius=kind==='dome'?.29:kind==='drum'?.225:.18;
    const h=Math.min(.24,drop*.73);
    if(kind==='globe'){
      for(let i=0;i<5;i++){
        const ring=j=>at(circle(point,radius*Math.sin((j+.12)*Math.PI/5.24)),end+j*h/5);
        const a=ring(i),b=ring(i+1);
        for(let j=0;j<12;j++)emitters.face([a[j],a[(j+1)%12],b[(j+1)%12],b[j]],light);
      }
    }else{
      vessel(point,end,end+h,radius,kind==='dome'?.07:radius*.94,
             kind==='lantern'?mix(detail,paper,.41):index%2?accent:trim);
      vessel(point,end-.009,end+.011,radius,radius,brass);
      if(kind==='lantern')for(let j=1;j<=2;j++)vessel(point,end+h*j/3,end+h*j/3+.012,radius,radius,wood);
      emitters.face(at(circle(point,radius*.92),end-.011),light);
    }
  }
  function furnishing(item,index,p,rect,table,seat) {
    const tag=items[index],{kind,height}=item;
    // Source coordinates, not a mutable index or translated world position.
    const xy=item.source_position_m||item.ring[0];
    const variant=hash(seed+'|'+kind+'|'+xy.join(','))%97;
    const fabric=variant%3?accent:mix(accent,detail,.54);
    const box=(x,y,r,t,a,b,c,timber=false)=>solid(rect(x,y,r,t),floor+a,floor+b,c,timber);
    const mat=(x0,y0,x1,y1)=>{
      if(variant%3!==1||tag==='floorSalon'){
        print(at(rect(x0,y0,x1,y1),floor+.008),4+variant%2);
        return;
      }
      // Quieter woven borders between patterned rugs in open rooms.
      for(const [k,c] of [trim,mix(wood,paper,.55),accent,mix(paper,accent,.35)].entries()){
        const a=[0,.009,.021,.028][k];
        face(at(rect(x0+a,y0+a,x1-a,y1-a),floor+.006+k*.003),c);
      }
    };
    const colour=i=>[accent,detail,glaze,trim,paper,'#ad5842','#506657'][(i+variant)%7];
    function pottery(x,y,h,size,c) {
      const a=p(x,y),z=floor+h;
      vessel(a,z,z+size*.55,size*.34,size*.43,c);
      vessel(a,z+size*.55,z+size*.89,size*.43,size*.21,c);
      vessel(a,z+size*.89,z+size,size*.21,size*.24,c);
      face(at(circle(a,size*.16),z+size+.001),ink);
    }
    function leaves(x,y,h,scale) {
      const [u,v]=p(x,y),z=floor+h;
      vessel([u,v],z,z+scale*.6,scale*.32,scale*.44,variant%2?detail:paper);
      face(at(circle([u,v],scale*.395),z+scale*.602),ink);
      const type=(variant+Math.round(x*53+y*29))%3;
      for(let i=0;i<(type===1?12:9);i++){
        const theta=2.4*i+variant,dx=scale*Math.cos(theta),dy=scale*Math.sin(theta);
        if(type!==0){
          const width=type===1?.166:.25,spread=type===1?.67:.56;
          const height=type===1?.84+(i%4)*.14:1.27+(i%3)*.26;
          const blade=(t,w,k)=>[u+dx*t*spread+dy*w,v+dy*t*spread-dx*w,z+scale*k];
          const base=blade(0,0,.58),tip=blade(1,0,height);
          const middle=blade(.69,0,height+.05);
          for(const sign of [-1,1]){
            const a=blade(.26,sign*width*.48,.68+(height-.83)*.56);
            const b=blade(.67,sign*width,height-.087);
            const c=blade(.9,sign*width*.58,height+.01);
            const tint=(sign===1?['#8ea94d','#729a6a','#629460']:['#38653f','#497e6d','#316446'])[i%3];
            face([base,a,middle],tint);
            face([middle,a,b],tint);face([middle,b,c],tint);face([middle,c,tip],tint);
          }
          continue;
        }
        const tip=[u+dx*.75,v+dy*.75,z+scale*(1.1+(i%3)*.38)];
        const base=[u,v,z+scale*.53];
        const mid=[u+.34*dx,v+.34*dy,z+scale*(1.12+(i%3)*.24)];
        for(const sign of [-1,1]){
          const edge=[mid[0]+sign*dy*.22,mid[1]-sign*dx*.22,mid[2]-.03];
          face([base,edge,mid],sign>0?'#425e41':'#678254');
          face([mid,edge,tip],sign>0?'#89a347':'#457053');
        }
      }
    }
    function stack(x,y,z,n) {
      for(let j=0;j<n;j++) {
        const a=z+j*.031,b=x+(j%2)*.018;
        box(b,y,b+.128,y+.142,a,a+.029,colour(j));
        box(b-.001,y+.008,b+.129,y+.137,a+.006,a+.023,paper);
      }
    }
    function tea(x,y,h,s=.061) {
      const pos=p(x,y),z=floor+h;
      vessel(pos,z,z+.012,s*1.22,s*1.3,paper);
      vessel(pos,z+.012,z+.087,s*.62,s,glaze);
      vessel(pos,z+.084,z+.092,s,s*1.03,paper);
      face(at(circle(pos,s*.86),z+.093),ink);
      const q=p(x+.03,y),scale=s/Math.hypot(q[0]-pos[0],q[1]-pos[1]);
      const handle=(i,j)=>{
        const dx=(q[0]-pos[0])*scale,dy=(q[1]-pos[1])*scale;
        const r=.73+.72*Math.sin(i*Math.PI/6);
        return [pos[0]+dx*r+dy*j,pos[1]+dy*r-dx*j,z+.055+s*.41*Math.cos(i*Math.PI/6)];
      };
      for(let i=0;i<6;i++)face([handle(i,-.14),handle(i,.14),handle(i+1,.14),handle(i+1,-.14)],glaze);
    }
    function tabletop(tag,h) {
      if(!complete||tag==='clear')return;
      const large=kind==='bistro';
      if(tag==='folio'||tag==='studio'){
        if(large)stack(.20,.42,h,2+variant%3);
        const a=large?.085:.22,d=large?.12:.2;
        for(const sign of [-1,1]){
          box(.52+sign*a-.96*a,.5-d,.52+sign*a+.96*a,.5+d,h,h+.018,paper);
          for(let i=0;i<4;i++) {
            const y=.5-d*.68+i*d*.38;
            box(.52+sign*a-a*.69,y,.52+sign*a+a*.64,y+.009,h+.018,h+.020,mix(ink,paper,.65));
          }
        }
        if(large&&tag==='studio')smallLamp(p(.764,.58),h);
        else if(large)pottery(.75,.61,h,.17,accent);
      } else if(tag==='fern'){
        leaves(.5,.48,h,large?.245:.18);
        if(large)stack(.24,.48,h,2);
      } else if(tag==='menu'&&large){
        box(.352,.346,.632,.632,h,h+.022,trim,true);
        box(.363,.353,.621,.625,h+.022,h+.032,paper);
        for(let i=0;i<4;i++)box(.398,.40+i*.051,.561,.411+i*.051,h+.032,h+.035,ink);
        tea(.717,.49,h);
      } else if(tag==='exhibit'){
        pottery(.5,.5,h,.38,accent);
      } else if(large && (tag==='supper'||tag==='setting')) {
        box(.35,.246,.65,.754,h,h+.005,mix(paper,detail,.44));
        for(const y of [.345,.65]){
          const pos=p(.49,y);
          vessel(pos,floor+h+.006,floor+h+.035,.106,.137,paper);
          face(at(circle(pos,.102),floor+h+.036),mix(glaze,paper,.73));
          if((variant+index)%3)for(let i=0;i<3;i++){
            const r=i*2.094,pos2=[pos[0]+Math.cos(r)*.052,pos[1]+Math.sin(r)*.052];
            vessel(pos2,floor+h+.037,floor+h+.067,.038,.03,['#bf602e','#eab764','#80a34e'][i]);
          }
          box(.594,y-.061,.605,y+.065,h+.007,h+.015,brass);
        }
        tea(.71,.38,h);
        leaves(.263,.5,h,.12);
      } else {
        tea(.37,.42,h);tea(.66,.51,h);
        if(large)pottery(.5,.615,h,.185,tag==='teapot'?accent:detail);
      }
    }
    const tools={variant,p,rect,box,mat,pottery,leaves,stack,tea,colour,smallLamp,
      wood,trim,brass,paper,ink,accent,detail,glaze,fabric,floor,kit,print,registerLamp,
      table,seat,height};
    if(kind==='island'){roomIsland(tag,tools);return true}
    if(complete&&roomVariation(tag,tools))return true;
    if(kind==='shelf'){
      const stock=tag==='store'||tag==='locker',show=tag==='plinth'||tag==='cabinetArt';
      const base=show?.44:stock?.08:variant%2?.24:.09;
      const finish=show?mix(wall,wood,.18):stock?mix(wood,trim,.55):wood;
      if(tag==='plinth'){
        box(.03,.08,.97,.92,0,.085,ink);
        box(.051,.12,.949,.88,.085,.67,finish);
        box(.018,.025,.982,.975,.67,.72,trim,true);
        for(const x of [.05,.92])box(x,.82,x+.027,.91,.72,height,brass);
        box(.04,.08,.96,.92,height-.035,height,trim,true);
        if(complete){
          emitters.face(at(rect(.16,.35,.84,.65),floor+height-.036),'#ffefa9');
          registerLamp([...p(.5,.5),floor+height-.037],true,.62);
          if(variant%3===0){
            box(.22,.12,.78,.83,.72,.785,ink);
            box(.275,.22,.725,.76,.78,1.39,trim,true);
            for(const side of [.213,.767])
              print([p(.30,side),p(.70,side),p(.70,side),p(.30,side)].map(
                (xy,i)=>[...xy,floor+(i<2?.81:1.365)]),variant%4);
          }else if(variant%3===1){
            box(.28,.06,.72,.94,.72,.79,paper);
            for(let i=0;i<4;i++){
              const x=.5+Math.sin(i*2)*.052;
              vessel(p(x,.5),floor+.79+.149*i,floor+.94+.149*i,i%2?.147:.067,i%2?.064:.15,i%2?glaze:brass);
            }
          }else for(const [x,h] of [[.3,.384],[.67,.285]]){
            box(x-.13,.05,x+.13,.95,.722,.81,paper);
            pottery(x,.5,.81,h,colour(Math.round(9*x)));
          }
        }
        return true;
      }
      const rows=show?2:stock?3:tag==='books'?4:3;
      if(base>.1)box(.025,.06,.975,.94,0,base,mix(finish,trim,.31),true);
      for(const x of [.008,.952])box(x,.045,x+.04,.96,0,height,finish,true);
      for(let j=0;j<=rows;j++) {
        const y=base+(height-base)*j/rows;
        box(.006,.03,.994,.97,y-.042,y,finish,true);
        if(!complete||j===rows)continue;
        const gap=(height-base)/rows-.066;
        if(show||tag==='wares'||tag==='botany') {
          const count=show?2:3+variant%2;
          for(let i=0;i<count;i++){
            const x=(i+.5)/count,h=Math.min(.31,gap)*(.65+.16*((i+j+variant)%3));
            if(tag==='botany')leaves(x,.5,y,.14);
            else pottery(x,.50,y,h,colour(i+3*j));
          }
        }else if(stock) {
          const count=tag==='locker'?3:2+(variant+j)%2;
          for(let i=0;i<count;i++){
            const a=.06+i*.89/count,b=a+.86/count;
            box(a,.08,b,.92,y,y+gap*(tag==='locker'?1:.72),tag==='locker'?mix(trim,wood,.31):mix(wood,paper,.46));
            for(const v of [.07,.921])box((a+b)/2-.036,v,(a+b)/2+.036,v+.01,y+.17,y+.205,paper);
          }
        }else if(tag==='folds'){
          for(let i=0;i<3;i++)for(let k=0;k<2+(i+j+variant)%3;k++){
            const a=.074+i*.303+.013*(k%2);
            box(a,.13,a+.253,.87,y+.078*k,y+.078*k+.075,colour(i+k+j));
          }
        }else if(tag==='books'){
          for(let i=0;i<12;i++){
            if((variant+j+i)%10>7)continue;
            const a=.06+i*.073;
            const high=y+gap*(.68+((variant+3*i+j)%5)*.07);
            box(a,.16,a+.068,.83,y,high,colour(i+j));
            box(a,.146,a+.066,.16,high-.076,high-.055,paper);
          }
        }else{
          for(let i=0;i<6;i++){
            const x=.127+.15*i;
            const pos=p(x,.5),h=gap*(.48+.12*((i+j)%3));
            vessel(pos,floor+y,floor+y+h,.075,.074,colour(i+j));
            vessel(pos,floor+y+h,floor+y+h+.028,.07,.068,brass);
          }
        }
      }
      return true;
    }
    if(kind==='lounge' && (tag==='settles'||tag==='waiting')){
      const waiting=tag==='waiting',frame=waiting?mix(trim,ink,.47):wood;
      for(const y of [.07,.566]){
        for(const x of [.092,.853])box(x,y+.033,x+.045,y+.283,0,.407,frame,true);
        box(.057,y+.018,.942,y+.287,.375,.435,frame,true);
        if(waiting){
          for(let j=0;j<4;j++){
            const x=.071+j*.218;
            box(x,y+.024,x+.203,y+.282,.414,.484,j===2?glaze:fabric,'cloth');
            box(x,y+.002,x+.203,y+.049,.448,.832,j===2?glaze:fabric,'cloth');
          }
        }else{
          for(const x of [.066,.493,.902])box(x,y,x+.028,y+.041,.375,.83,trim,true);
          box(.054,y+.011,.948,y+.033,.596,.826,wood,true);
          box(.049,y+.01,.954,y+.037,.799,.849,trim,true);
        }
      }
      return true;
    }
    if(kind==='lounge'&&tag==='guestBed'){
      if(finished)mat(.052,.046,.951,.954);
      box(.086,.166,.883,.862,.01,.274,trim,true);
      box(.079,.154,.884,.874,.26,.442,paper,'cloth');
      box(.055,.139,.11,.891,.013,.889,wood,true);
      box(.117,.17,.87,.867,.434,.496,mix(paper,glaze,.16),'cloth');
      box(.343,.14,.889,.892,.476,.549,mix(paper,glaze,.46),'cloth');
      box(.673,.131,.823,.899,.547,.569,accent,'cloth');
      for(const y of [.202,.536]){
        box(.137,y,.281,y+.291,.491,.604,paper,'cloth');
        if(complete)box(.23,y+.045,.305,y+.24,.557,.735,y<.5?detail:fabric,'cloth');
      }
      for(const y of [.145,.73])box(.892,y,.992,y+.141,.012,.419,wood,true);
      return true;
    }
    if(kind==='lounge'&&tag==='music'){
      if(finished)mat(.055,.12,.943,.921);
      for(const x of [.125,.799])for(const y of [.08,.266])box(x,y,x+.022,y+.035,0,.177,trim,true);
      box(.079,.041,.905,.336,.15,.602,wood,true);
      box(.108,.327,.876,.343,.178,.577,ink);
      for(let i=0;i<12;i++){
        const x=.344+.024*i;
        box(x,.148,x+.018,.355,.188,.47+.018*(i%4),colour(i));
      }
      for(const x of [.103,.694]){
        box(x,.072,x+.187,.315,.595,1.027,trim,true);
        box(x+.013,.058,x+.172,.071,.615,1.006,ink);
        box(x+.013,.316,x+.172,.329,.615,1.006,ink);
        for(let j=0;j<7;j++){
          const a=x+.021+j*.022;
          box(a,.324,a+.006,.333,.624,.996,mix(wood,paper,.21));
          box(a,.054,a+.006,.062,.624,.996,mix(wood,paper,.21));
        }
      }
      box(.338,.064,.649,.313,.602,.672,trim,true);
      const pos=p(.46,.188);
      vessel(pos,floor+.671,floor+.695,.182,.182,ink);
      if(complete){
        vessel(pos,floor+.696,floor+.701,.062,.062,detail);
        box(.55,.092,.56,.275,.688,.697,brass);
        box(.529,.253,.565,.282,.688,.719,paper);
      }
      for(const x of [.17,.74])box(x,.616,x+.058,.886,0,.368,wood,true);
      box(.128,.59,.849,.91,.345,.412,wood,true);
      box(.144,.608,.83,.895,.41,.495,fabric,'cloth');
      return true;
    }
    if(kind==='lounge'&&tag==='greenSeat'){
      for(const x of [.117,.743])box(x,.555,x+.044,.872,0,.45,trim,true);
      box(.072,.526,.843,.905,.36,.46,wood,true);
      box(.084,.554,.824,.889,.46,.554,mix(glaze,paper,.16),'cloth');
      for(const x of [.076,.368,.66]){
        const h=x<.3?.33:x>.6?.16:.484;
        box(x,.05,x+.254,.415,.013,h,wood,true);
        box(x-.008,.044,x+.262,.421,h-.064,h,paper);
        if(complete)leaves(x+.126,.233,h,x>.6?.435:.341);
      }
      return true;
    }
    if(kind==='lounge'&&(tag==='atelier'||tag==='libraryTable')){
      const studio=tag==='atelier';
      table(.094,.259,.906,.731,.766,studio?wood:mix(wood,paper,.26));
      for(const x of [.144,.647]){
        seat(x,.796,x+.198,.968,true);
        if(!studio)seat(x,.047,x+.198,.219,false);
      }
      if(complete&&studio){
        // A tilted drawing board with its own print and folding stays.
        for(const x of [.185,.47])box(x,.293,x+.019,.401,.765,1.151,trim,true);
        const panel=(lo,hi,extra)=>[p(lo,.565+extra),p(hi,.565+extra),p(hi,.39+extra),p(lo,.39+extra)]
          .map((q,i)=>[...q,floor+(i<2?.794:1.21)]);
        face(panel(.162,.517,0),paper);print(panel(.194,.484,.005),pictures[variant%6]);
        box(.151,.546,.525,.596,.766,.808,wood,true);
        const cup=p(.609,.476);
        vessel(cup,floor+.766,floor+.904,.056,.068,glaze);
        for(let j=0;j<4;j++){
          const x=.594+j*.009;
          box(x,.47,x+.005,.479,.89,.98+j*.019,colour(j));
        }
        box(.685,.352,.835,.626,.766,.78,paper);
        for(let j=0;j<4;j++){
          const spot=p(.723+j*.027,.404);
          vessel(spot,floor+.779,floor+.788,.025,.026,colour(j));
        }
      }else if(complete){
        smallLamp(p(.5,.5),.766);
        stack(.152,.432,.766,4);
        for(const x of [.621,.715])box(x,.395,x+.093,.564,.766,.793,paper);
        tea(.82,.574,.766);
      }
      return true;
    }
    if(kind==='lounge'||kind==='sofa'){
      const large=kind==='lounge',deep=large?.44:.94;
      if(finished&&large)mat(.03,.04,.97,.965);
      if(large&&tag==='reading'){
        // Two individual chairs flank a reading table. Keep a generous
        // separation so the silhouettes survive even in small card images.
        for(const x of [.035,.645]){
          for(const a of [x+.035,x+.25])for(const b of [.11,.427])
            box(a,b,a+.025,b+.032,0,.215,trim,true);
          box(x,.072,x+.31,.49,.173,.294,wood,true);
          box(x+.029,.111,x+.281,.475,.279,.458,mix(fabric,paper,.18),'cloth');
          box(x+.011,.06,x+.299,.164,.28,.838,fabric,'cloth');
          for(const a of [x,x+.28])box(a,.098,a+.03,.435,.26,.588,wood,true);
          box(x+.075,.165,x+.23,.241,.46,.735,x>.5?detail:paper,'cloth');
        }
        box(.39,.125,.604,.397,0,.53,wood,true);
        box(.376,.107,.618,.412,.52,.561,trim,true);
        if(complete)smallLamp(p(.499,.263),.561);
        table(.283,.637,.721,.889,.401);
        if(complete){stack(.338,.687,.401,3);tea(.61,.746,.401)}
        return true;
      }
      const left=.038;
      const right=.962;
      for(const x of [left+.02,right-.062])for(const y of [.075,deep-.08])
        box(x,y,x+.04,y+.05,0,.21,trim,true);
      box(left,.036,right,deep,.145,.29,wood,true);
      box(left,.031,right,deep*.27,.25,.78,fabric,'cloth');
      const count=tag==='daybed'?1:tag==='reading'?2:3;
      for(let i=0;i<count;i++){
        const x=left+.059+i*(right-left-.118)/count,to=x+(right-left-.118)/count-.008;
        box(x,.10,to,deep-.01,.27,.465,mix(fabric,paper,.24),'cloth');
        box(x,deep*.165,to,deep*.366,.456,.752,mix(fabric,paper,(i%2)*.13+.08),'cloth');
      }
      for(const x of [left,right-.062])box(x,.055,x+.062,deep,.265,.614,tag==='daybed'?wood:fabric,true);
      if(complete) {
        for(const i of [0,1]) {
          const x=i?right-.239:left+.082;
          box(x,deep*.371,x+.154,deep*.565,.464,.71,i?paper:detail,'cloth');
          box(x+.041,deep*.564,x+.12,deep*.583,.518,.673,i?accent:paper);
        }
      }
      if(large){
        if(tag==='daybed') {
          box(.04,.42,.409,.826,.151,.32,wood,true);
          box(.05,.421,.396,.824,.32,.457,fabric,'cloth');
          box(.126,.495,.359,.806,.457,.485,mix(detail,paper,.38),'cloth');
          table(.56,.62,.88,.893,.41);
          if(complete)leaves(.73,.74,.41,.193);
          for(const x of [.067,.34])box(x,.757,x+.035,.793,.014,.193,trim,true);
        } else {
          table(.28,.62,.74,.905,.435);
          if(complete) {
            stack(.36,.70,.435,3);
            tea(.61,.76,.435);
          }
        }
      }
      return true;
    }
    if(kind==='bistro'&&tag==='indoorGarden'){
      // Staggered potting stand. The high point stays below a seated sightline.
      box(.06,.08,.94,.88,.016,.08,trim,true);
      for(const [x,y,w,d,h] of [[.085,.11,.42,.43,.48],[.54,.17,.89,.52,.23],[.31,.55,.74,.85,.35]]){
        box(x,y,w,d,.08,h-.043,mix(wood,trim,.25),true);
        box(x-.016,y-.012,w+.016,d+.012,h-.043,h,wood,true);
        if(complete)leaves((x+w)/2,(y+d)/2,h,h>.4?.322:.236);
      }
      return true;
    }
    if(kind==='bistro'&&(tag==='nook'||tag==='chaise'||tag==='lowTea')){
      if(finished)mat(.022,.021,.98,.983);
      if(tag==='lowTea'){
        table(.16,.31,.84,.686,.33);
        for(const y of [.045,.735]){
          box(.34,y,.66,y+.22,.012,.119,fabric);
          box(.375,y+.019,.625,y+.185,.119,.14,glaze);
        }
        if(complete){
          tea(.39,.402,.33);tea(.61,.514,.33);
          pottery(.742,.55,.33,.179,detail);
        }
        return true;
      }
      const deep=tag==='chaise'?.77:.61, end=tag==='chaise'?.925:.635;
      for(const x of [.102,end-.07])for(const y of [.109,deep-.071])
        box(x,y,x+.049,y+.043,0,.21,trim,true);
      box(.073,.08,end,deep,.16,.258,wood,true);
      box(.102,.126,end-.034,deep-.012,.257,.436,fabric,'cloth');
      box(.076,.075,end,.169,.241,.77,wood,true);
      box(.103,.14,end-.034,.251,.438,.738,mix(fabric,paper,.18),'cloth');
      for(const x of [.072,end-.06])box(x,.13,x+.058,deep,.25,.555,wood,true);
      box(.157,.249,.371,.34,.441,.705,detail);
      if(tag==='nook'){
        table(.685,.22,.96,.635,.443);
        if(complete)smallLamp(p(.818,.418),.443);
        box(.173,.687,.541,.937,.024,.284,fabric);
        box(.187,.69,.529,.935,.284,.354,mix(fabric,paper,.33));
      }else{
        box(.516,.264,.795,deep,.437,.474,paper);
        box(.516,deep-.003,.795,deep+.014,.19,.474,paper);
        box(.516,deep+.014,.795,deep+.022,.205,.241,detail);
      }
      return true;
    }
    if(kind==='bistro'||kind==='smallTable'){
      if(kind==='smallTable'){
        table(.04,.055,.96,.94,height);
      }else{
        const domestic=design.use==='residence'||design.use==='lodging';
        const round=!domestic && (variant%3===1||theme===1);
        if(domestic&&finished&&['supper','folio','teapot'].includes(tag))mat(.06,.04,.94,.96);
        if(round) {
          const pos=p(.5,.5);
          vessel(pos,floor,floor+.046,.287,.23,trim);
          vessel(pos,floor+.046,floor+height,.055,.043,trim);
          vessel(pos,floor+height-.057,floor+height,.532,.538,wood);
        }else table(.12,.226,.88,.774,height);
        if(domestic&&tag==='supper'){
          for(const x of [.187,.549])for(const side of [false,true])
            seat(x,side?.79:.04,x+.27,side?.96:.21,side);
        }else if(domestic&&['folio','studio','fern'].includes(tag)){
          seat(.36,.04,.64,.211,false);
          box(.17,.796,.83,.963,.025,.44,wood,true);
          box(.16,.787,.84,.97,.44,.498,variant%2?accent:detail);
        }else{
          seat(.34,.026,.66,.206,false,theme!==3);
          seat(.34,.794,.66,.974,true,theme!==3);
        }
      }
      tabletop(tag,height);
      return true;
    }
    if(kind==='workstation'||kind==='desk'){
      const shared=kind==='workstation',deskHeight=height;
      const metal=mix(trim,'#263031',.48),top=mix(wood,paper,.35);
      const desk=(x,y,w,d,seatSide,k)=>{
        const X=n=>x+n*w,Y=n=>y+n*d;
        box(x,Y(seatSide?.43:.008),X(1),Y(seatSide?.992:.57),deskHeight-.038,deskHeight,top,true);
        for(const a of [.039,.913]){
          box(X(a),Y(seatSide?.474:.027),X(a+.038),Y(seatSide?.97:.525),.012,.06,metal);
          box(X(a),Y(seatSide?.655:.267),X(a+.038),Y(seatSide?.738:.346),.048,deskHeight-.03,metal);
        }
        const cx=X(.44),cy=Y(seatSide?.21:.79),p0=p(cx,cy);
        vessel(p0,floor,floor+.043,.186,.18,metal);
        vessel(p0,floor+.035,floor+.423,.031,.031,metal);
        box(X(.257),Y(seatSide?.045:.586),X(.62),Y(seatSide?.415:.955),.4,.493,fabric,'cloth');
        const back=seatSide?.04:.925;
        box(X(.299),Y(back),X(.581),Y(back+.039),.461,.896,metal);
        box(X(.264),Y(back-.008),X(.608),Y(back+.05),.57,.93,mix(fabric,metal,.43),'cloth');
        if(!complete)return;
        const front=seatSide?1:-1,z=deskHeight;
        if((k+variant)%5===0){
          stack(X(.30),Y(seatSide?.55:.125),z,3);
        }else{
          const screenY=Y(.5)+front*d*.26,sy=.019*d;
          box(X(.308),screenY-d*.086,X(.592),screenY+d*.086,z,z+.02,metal);
          box(X(.431),screenY-sy,X(.477),screenY+sy,z+.015,z+.154,metal);
          box(X(.225),screenY-sy,X(.675),screenY+sy,z+.138,z+.492,ink);
          const screenFront=screenY-front*sy*1.14;
          box(X(.24),screenFront-sy*.12,X(.66),screenFront+sy*.12,z+.155,z+.474,mix(glaze,'#203849',.52));
          const keys=Y(.5)+front*d*.096;
          box(X(.29),keys-d*.078,X(.61),keys+d*.078,z,z+.017,metal);
          if((variant+k)%3===1)for(let j=0;j<4;j++){
            const by=keys-d*.05+j*d*.031;
            box(X(.306),by,X(.59),by+d*.012,z+.017,z+.02,mix(paper,metal,.37));
          }
        }
        if((variant+k)%4===1)leaves(X(.834),Y(seatSide?.68:.32),z,.133);
        else if((variant+k)%4===2)tea(X(.823),Y(seatSide?.57:.43),z);
        else if((variant+k)%4===3)box(X(.705),Y(seatSide?.54:.224),X(.923),Y(seatSide?.776:.46),z,z+.023,paper);
      };
      if(shared){
        for(const [i,x] of [.04,.519].entries()){
          desk(x,.019,.441,.48,true,i);
          desk(x,.501,.441,.48,false,i+2);
        }
        box(.039,.489,.961,.511,deskHeight,1.015,mix(accent,paper,.39),'cloth');
      }else desk(.034,.037,.932,.926,false,0);
      return true;
    }
    if(kind==='bench'){
      const cushioned=design.use!=='exhibition'&&design.use!=='quiet';
      for(const x of [.08,.861])box(x,.08,x+.059,.92,0,.403,trim,true);
      box(.014,.035,.986,.965,.372,.441,wood,true);
      if(cushioned)for(const x of [.032,.505])
        box(x,.05,x+.46,.95,.44,.503,fabric,'cloth');
      return true;
    }
    if(kind==='counter'||kind==='cabinet'){
      const front=kind==='counter'?accent:mix(trim,wood,.74);
      box(.042,.056,.958,.944,0,.105,trim);
      box(.026,.04,.974,.96,.105,height-.066,front,true);
      for(const edge of [.023,.963])for(let i=0;i<3;i++){
        const x=.044+i*.308;
        box(x,edge,x+.294,edge+.015,.125,height-.094,mix(front,wood,.17),true);
        box(x+.1,edge-.012,x+.193,edge+.027,height-.22,height-.194,brass);
      }
      box(.013,.01,.987,.99,height-.07,height,paper,true);
      if(complete) {
        if(tag==='espresso'){
          // Brass boiler, drip tray, warming cups and two matching grinders.
          box(.184,.166,.614,.85,height,height+.041,ink);
          box(.192,.314,.608,.721,height+.04,height+.4,accent,true);
          box(.157,.113,.65,.895,height+.273,height+.446,trim);
          box(.156,.111,.652,.896,height+.434,height+.46,brass);
          for(const x of [.296,.483]){
            vessel(p(x,.249),floor+height+.218,floor+height+.274,.066,.076,brass);
            tea(x,.25,height+.041,.045);
            tea(x,.52,height+.46,.048);
          }
          for(const x of [.758,.881]){
            const q=p(x,.49);
            vessel(q,floor+height,floor+height+.197,.082,.064,ink);
            vessel(q,floor+height+.195,floor+height+.358,.055,.095,wood);
            vessel(q,floor+height+.35,floor+height+.38,.1,.101,trim);
          }
        }else if(tag==='pastries'){
          for(const x of [.082,.729])for(const y of [.119,.827])
            box(x,y,x+.016,y+.05,height,height+.483,brass);
          for(let j=0;j<2;j++){
            const h=height+.225*j;
            box(.062,.089,.79,.91,h,h+.039,wood,true);
            box(.1,.123,.748,.874,h+.039,h+.049,paper);
            for(let i=0;i<4;i++)for(let k=0;k<2;k++){
              const q=p(.184+i*.159,.311+k*.371);
              const tint=j?'#c07136':'#e4ad58',z=floor+h+.05;
              vessel(q,z,z+.073,.077,.092,tint);
              vessel(q,z+.073,z+.109,.092,.04,mix(tint,paper,.28));
              if(j)vessel(q,z+.109,z+.127,.028,.013,'#a74731');
            }
          }
          box(.04,.071,.796,.917,height+.46,height+.492,trim,true);
          pottery(.882,.476,height,.218,glaze);
        }else if(tag==='teaBar'){
          box(.185,.139,.817,.854,height,height+.034,trim,true);
          for(let j=0;j<4;j++)tea(.294+j*.121,.33,height+.034,.047);
          for(const [x,h] of [[.273,.148],[.457,.27],[.65,.214]])pottery(x,.652,height+.034,h,colour(Math.round(x*30)));
          leaves(.089,.48,height,.202);
        }else if(tag==='menuBar'||tag==='till'||tag==='receptionDesk'){
          const menu=tag==='menuBar',desk=tag==='receptionDesk';
          const x=menu?.21:.61;
          box(x,.23,x+.261,.78,height,height+.031,trim,true);
          box(x+.097,.42,x+.16,.58,height+.029,height+.176,trim);
          const bottom=height+(menu?.047:.139),top=height+(menu?.487:.395);
          box(x,.437,x+.264,.559,bottom,top,menu?wood:ink);
          for(const y of [.423,.562]){
            box(x+.011,y,x+.252,y+.014,bottom+.021,top-.021,menu?ink:mix(accent,trim,.48));
            if(menu)for(let i=0;i<5;i++){
              const h=top-.066-.069*i;
              box(x+.049,y-.004,x+(i%2?.196:.228),y+.018,h-.018,h,i?paper:detail);
            }
          }
          if(menu){pottery(.694,.501,height,.281,accent);tea(.836,.49,height)}
          else if(desk){smallLamp(p(.14,.44),height);stack(.291,.34,height,2)}
          else {leaves(.133,.47,height,.202);stack(.322,.36,height,3)}
        }else{
          leaves(.16,.47,height,.174);
          if(kind==='counter')stack(.64,.24,height,3);
          else if(variant%2)smallLamp(p(.81,.5),height);
          else pottery(.81,.5,height,.255,glaze);
        }
      }
      return true;
    }
    if(kind==='plant'){
      vessel(p(.5,.5),floor,floor+.25,.119,.164,variant%2?wood:glaze);
      leaves(.5,.5,.245,.245);
      return true;
    }
    return false;
  }
  return {bay, furnishing, pendant, prints, ceilingRails, windowTrim};
}
