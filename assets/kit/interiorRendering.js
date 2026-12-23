function realisticRoomTexture(colour,pattern){
  const size=256,canvas=makeSurface(size,size),ctx=canvas.getContext('2d');
  const pixels=ctx.createImageData(size,size),rgb=streetRGB(colour).map(v=>v*255);
  const tiles=pattern==='terracotta'||pattern==='tiles'||pattern==='grid';
  const timber=pattern==='boards'||pattern==='beams'||pattern==='tatami'||pattern==='wood';
  const cells=pattern==='terracotta'?5:pattern==='grid'?4:6,painted=pattern==='plaster';
  let seed=1812;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const tones=Array.from({length:cells*cells},random);
  const fields=[5,17,41].map(n=>({n,values:Array.from({length:n*n},random)}));
  function sample({n,values},u,v){
    const fx=u*n,fy=v*n,x=Math.floor(fx),y=Math.floor(fy),dx=fx-x,dy=fy-y;
    const a=dx*dx*(3-2*dx),b=dy*dy*(3-2*dy);
    const v00=values[y*n+x],v10=values[y*n+(x+1)%n];
    const v01=values[((y+1)%n)*n+x],v11=values[((y+1)%n)*n+(x+1)%n];
    return (v00+(v10-v00)*a)*(1-b)+(v01+(v11-v01)*a)*b-.5;
  }
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=x/size,v=y/size,grain=random()-.5;
    const mottling=sample(fields[0],u,v)*.92+sample(fields[1],u,v)*.52+sample(fields[2],u,v)*.27;
    let gain=1,offset=0;
    if(tiles){
      const tx=u*cells,ty=v*cells;
      const dx=tx%1,dy=ty%1,edge=Math.min(dx,1-dx,dy,1-dy);
      const variation=tones[Math.floor(ty)*cells+Math.floor(tx)]-.5;
      if(edge<.032){gain=.64+.17*mottling;offset=10;}
      else{
        const rim=edge<.065?.055:0;
        gain=1.+variation*.18+mottling*.064+grain*.09+rim;
      }
    }else if(timber){
      const phase=Math.PI*2*32*v+1.7*Math.sin(Math.PI*2*(u*2+v))+mottling*1.75;
      const knots=Math.sin(phase)*.025+Math.sin(phase*2.5)*.011;
      gain=.91+knots+mottling*.044+grain*.055;
      if(pattern!=='wood'){
        const row=v*(pattern==='tatami'?2:7);
        const j=Math.floor(row),seam=(u+tones[j%tones.length])%1;
        if(row%1<.026||seam<.005)gain*=.73;
        gain+=.13*(tones[j%tones.length]-.5);
        if(pattern==='tatami'){
          if(row%1<.055||u<.019)gain*=.46;
          gain+=.046*Math.sin(x*1.57);
        }
      }
    }else if(pattern==='weave'){
      gain=.96+.063*Math.sin(Math.PI*.5*x)*Math.sin(Math.PI*.5*y)+mottling*.035+grain*.11;
    }else if(painted)gain=1.+mottling*.055+grain*.060;
    else gain=.97+mottling*.054+grain*.105;
    const i=4*(y*size+x);
    for(let c=0;c<3;c++)pixels.data[i+c]=rgb[c]*gain+offset;
    pixels.data[i+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  return canvas;
}

function interiorSurfaceTexture(colour,pattern){
  const size=192,canvas=makeSurface(size,size),g=canvas.getContext('2d');
  g.fillStyle=colour;g.fillRect(0,0,size,size);
  const light=mix(colour,'#fff8e8',.24),dark=mix(colour,'#312b27',.33);
  let seed=229;
  const random=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296};
  const noise=(count,opacity,span)=>{
    g.save();g.globalAlpha=opacity;
    for(let i=0;i<count;i++){
      g.fillStyle=i%2?light:dark;
      g.fillRect(random()*size,random()*size,1+random()*span,1+random()*span);
    }
    g.restore();
  };
  if(pattern==='boards'||pattern==='tatami'||pattern==='beams'){
    const count=pattern==='tatami'?2:pattern==='beams'?4:8,width=size/count;
    for(let j=0;j<count;j++){
      g.fillStyle=mix(colour,j%2?light:dark,.21+(j%3)*.12);
      g.fillRect(j*width,0,width,size);
      g.fillStyle=dark;g.fillRect(j*width,0,1.2,size);
      g.fillRect(j*width,2+(j*47)%186,width,1.2);
      g.fillStyle=light;g.fillRect(j*width+1.2,0,1,size);
    }
    noise(1400,.13,1);
  }else if(pattern==='tiles'||pattern==='terracotta'||pattern==='grid'){
    const count=pattern==='terracotta'?5:4,cell=size/count;
    g.fillStyle=dark;g.fillRect(0,0,size,size);
    for(let y=0;y<count;y++)for(let x=0;x<count;x++){
      g.fillStyle=mix(colour,(x+y)%2?light:dark,random()*(pattern==='terracotta'?.42:.18));
      g.fillRect(x*cell+1.3,y*cell+1.3,cell-2.6,cell-2.6);
    }
    noise(pattern==='grid'?480:1750,.19,1.6);
  }else if(pattern==='acoustic'||pattern==='carpet'){
    const cell=48;
    for(let y=0;y<size;y+=cell)for(let x=0;x<size;x+=cell){
      g.fillStyle=mix(colour,(x+y)%96?light:dark,.10);
      g.fillRect(x+.6,y+.6,cell-1.2,cell-1.2);
    }
    noise(5700,.34,1);
  }else if(pattern==='plaster'){
    noise(480,.13,7);
    noise(3300,.21,1.6);
  }
  return canvas;
}

function interiorBatches(layout,realistic=false,rig=null){
  const {finish,floor,ceiling,door}=layout;
  const home=typeof taiOHomeDetails==='function' && CITY.taiO?.home===layout.id && layout.stage==='complete';
  const plain=streetBatch(),emitters=realistic?streetBatch():plain;
  plain.surface=4;
  if(realistic)emitters.surface=6;
  const textured=(colour,pattern,surface)=>{
    const texture=realistic?realisticRoomTexture(colour,pattern):interiorSurfaceTexture(colour,pattern);
    const batch=streetBatch(texture);
    batch.surface=surface;batch.repeat=true;
    return batch;
  };
  const ground=textured(finish.floor,finish.pattern,1),lid=textured(finish.ceiling,finish.ceilingPattern,3);
  const walls=textured(finish.wall,finish.wallPattern==='panels'?'plaster':finish.wallPattern,2);
  const timber=realistic?textured('#ffffff','wood',5):null;
  const ceramic=rig?streetBatch():plain;
  if(rig)ceramic.surface=9;
  const fabric=rig?textured('#ffffff','weave',10):null;
  const face=(points,colour)=>plain.face(points,colour);
  const at=(p,z)=>p.map(([x,y])=>[x,y,z]);
  const finished=layout.stage==='finish'||layout.stage==='complete';
  function picture(wall,mid,bottom,offset){
    if(home)return;
    wall(mid-.31,mid+.31,bottom,bottom+.53,finish.trim,offset);
    wall(mid-.277,mid+.277,bottom+.032,bottom+.50,mix(finish.accent,finish.wall,.40),offset+.008);
    wall(mid-.222,mid+.225,bottom+.095,bottom+.22,mix(finish.accent,finish.floor,.43),offset+.013);
    wall(mid-.17,mid+.14,bottom+.26,bottom+.405,mix(finish.wall,finish.ceiling,.33),offset+.013);
  }
  function solid(p,lo,hi,colour,wood=false){
    if(rig&&lo<=floor+.028&&hi>=floor+.04)rig.feet.push(p);
    const surface=wood==='cloth'?fabric:wood?timber:null;
    const w=Math.hypot(p[1][0]-p[0][0],p[1][1]-p[0][1]);
    const d=Math.hypot(p[2][0]-p[1][0],p[2][1]-p[1][1]);
    const bevel=rig&&p.length===4&&Math.min(w,d)>.11&&hi-lo>.029
      ?Math.min(w*.085,d*.085,(hi-lo)*.21,wood==='cloth'?.031:.009):0;
    const topRing=bevel?p.map(([x,y],i)=>{
      const [u,v]=p[(i+1)%4],[a,b]=p[(i+3)%4];
      return [x+bevel*((u-x)/(i%2?d:w)+(a-x)/(i%2?w:d)),
              y+bevel*((v-y)/(i%2?d:w)+(b-y)/(i%2?w:d))];
    }):p;
    const top=at(topRing,hi);
    if(surface)surface.face(top,colour,uv(topRing,1.33,.49));
    else face(top,realistic?colour:mix(colour,'#fff0d2',.14));
    for(let i=0;i<p.length;i++){
      const j=(i+1)%p.length,segment=[p[i],p[j]],edge=hi-bevel;
      const side=[...at(segment,lo),...at([...segment].reverse(),edge)];
      if(bevel)face([...at(segment,edge),top[j],top[i]],mix(colour,'#ffe6b2',.075));
      if(surface){
        const width=Math.hypot(segment[1][0]-segment[0][0],segment[1][1]-segment[0][1]);
        const uvs=hi-lo>width*1.3?[[lo,0],[lo,width],[hi,width],[hi,0]]:
          [[0,lo],[width,lo],[width,hi],[0,hi]];
        surface.face(side,colour,uvs);
      }else face(side,realistic?colour:mix(colour,'#4b3c39',i%2?.23:.12));
    }
  }
  function circle([x,y],radius,count=12){
    return Array.from({length:count},(_,i)=>{
      const angle=i*Math.PI*2/count;
      return [x+radius*Math.cos(angle),y+radius*Math.sin(angle)];
    });
  }
  function vessel(centre,lo,hi,lower,upper,colour){
    const a=circle(centre,lower),b=circle(centre,upper);
    if(rig&&lo<=floor+.028)rig.feet.push(a);
    for(let i=0;i<a.length;i++){
      const j=(i+1)%a.length;
      ceramic.face([[...a[i],lo],[...a[j],lo],[...b[j],hi],[...b[i],hi]],
        realistic?colour:mix(colour,'#423536',.085+.078*Math.sin(i*.524)));
    }
    ceramic.face(at(b,hi),colour);
  }
  const uv=(points,u,v)=>points.map(([x,y])=>{
    const dx=x-door.at[0],dy=y-door.at[1];
    return [(dx*door.along[0]+dy*door.along[1])/u,(dx*door.normal[0]+dy*door.normal[1])/v];
  });
  const [ux,uy]=door.along,[nx,ny]=door.normal;
  function orientedRect(x,y,w,d){
    return [[-w,-d],[w,-d],[w,d],[-w,d]].map(([a,b])=>[x+ux*a+nx*b,y+uy*a+ny*b]);
  }
  const fittings=layout.design&&!home?roomFittings(layout,
    {at,solid,face,vessel,circle,emitters,realistic,orientedRect,rig}):null;
  for(const tri of layout.triangles){
    ground.face(at(tri,floor),'#ffffff',uv(tri,finish.pattern==='boards'?1.7:2.25,2.4));
    lid.face(at(tri,ceiling),'#eeeeee',uv(tri,2.45,2.45));
  }

  fittings?.ceilingRails();
  for(const [index,boundary] of layout.outline.entries()){
    let twiceArea=0;
    for(let i=0;i<boundary.length;i++){
      const [ax,ay]=boundary[i],[bx,by]=boundary[(i+1)%boundary.length];
      twiceArea+=ax*by-ay*bx;
    }
    for(let edge=0;edge<boundary.length;edge++){
      const a=boundary[edge],b=boundary[(edge+1)%boundary.length];
      const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
      if(length<.02)continue;
      const ux=(b[0]-a[0])/length,uy=(b[1]-a[1])/length;
      const sign=Math.sign(twiceArea)*(index?-1:1),ix=-uy*sign,iy=ux*sign;
      const pt=(s,z,thickness=0)=>[a[0]+ux*s+ix*thickness,a[1]+uy*s+iy*thickness,z];
      const wall=(s0,s1,z0,z1,colour,thickness=.12)=>{
        if(s1-s0>.004&&z1-z0>.004)face([pt(s0,z0,thickness),pt(s1,z0,thickness),
          pt(s1,z1,thickness),pt(s0,z1,thickness)],colour);
      };
      // Adjacent wall faces are displaced into the room. At a re-entrant
      // corner (also around a courtyard) their displaced ends no longer meet.
      // Close the reveal in the wall skin, without widening any collision.
      const previous=boundary[(edge+boundary.length-1)%boundary.length];
      const sx=a[0]-previous[0],sy=a[1]-previous[1],span=Math.hypot(sx,sy);
      if(span>.001&&sign*(sx*uy-sy*ux)<-.0001){
        const prev=(z,t)=>[a[0]-sy*sign*t/span,a[1]+sx*sign*t/span,z];
        const cap=(z0,z1,c,t)=>face([prev(z0,t),pt(0,z0,t),pt(0,z1,t),prev(z1,t)],c);
        cap(floor,ceiling,finish.wall,.12);
        cap(floor,floor+.095,finish.trim,.147);
        cap(ceiling-.048,ceiling,mix(finish.trim,finish.ceiling,.48),.146);
        if(fittings&&finished&&layout.design.dado!=='rail'){
          cap(floor+.09,floor+.86,mix(finish.trim,finish.wall,.28),.147);
          cap(floor+.86, floor+.90,finish.trim,.153);
        }
      }
      const isDoor=!index&&edge===door.edge&&!layout.tall;
      const openings=index?[]:layout.windows.filter(w=>w.edge===edge);
      const gaps=[...openings];
      if(isDoor)gaps.push({s:door.offset-door.width/2,w:door.width,low:0,high:door.height,door:true});
      gaps.sort((x,y)=>x.s-y.s);
      let end=0;
      const timber=finish.wallPattern==='panels';
      const plaster=finish.wallPattern==='plaster';
      const surface=(left,right,bottom,top)=>{
        if(right-left<.004||top-bottom<.004)return;
        walls.face([pt(left,bottom,.12),pt(right,bottom,.12),pt(right,top,.12),pt(left,top,.12)],'#ffffff',
          [[left/2,bottom/2],[right/2,bottom/2],[right/2,top/2],[left/2,top/2]]);
      };
      let decorationCount=0;
      function wallBay(left,right){
        surface(left,right,floor,ceiling);
        wall(left,right,floor,floor+.095,finish.trim,.147);
        wall(left,right,ceiling-.048,ceiling,mix(finish.trim,finish.ceiling,.48),.146);
        if(fittings){
          fittings.bay(wall,pt,left,right,.147);
          return;
        }
        if(timber){
          wall(left,right,floor+.095,floor+.73,mix(finish.trim,finish.wall,.37),.15);
          for(let s=left+.14;s<right-.07;s+=.19)wall(s,s+.022,floor+.095,floor+.73,finish.trim,.158);
          wall(left,right,floor+.72,floor+.766,finish.trim,.165);
        }else if(plaster){
          wall(left,right,floor+.092,floor+.66,mix(finish.wall,finish.trim,.20),.125);
          wall(left,right,floor+.65,floor+.683,mix(finish.wall,finish.trim,.42),.145);
        }
        if(finished&&right-left>3&&decorationCount++===0&&(edge+index)%3!==1)
          picture(wall,(left+right)*.5,floor+1.36,.162);
      }
      for(const item of gaps){
        const left=item.s,right=item.s+item.w,bottom=floor+item.low,top=floor+item.high;
        wallBay(end,left);
        surface(left,right,floor,bottom);surface(left,right,top,ceiling);
        const trim=finish.trim;
        if(fittings){
          if(!item.door)wall(left,right,floor,Math.min(floor+.095,bottom),trim,.147);
          if(top<ceiling-.055)wall(left,right,ceiling-.048,ceiling,mix(trim,finish.ceiling,.48),.146);
          fittings.bay(wall,pt,left,right,.147,bottom,top);
        }
        wall(left-.036,left+.036,bottom,top,trim,.155);
        wall(right-.036,right+.036,bottom,top,trim,.155);
        wall(left,right,top-.039,top+.028,trim,.155);
        if(item.door){
          wall(left,right,bottom,top,mix(trim,'#211915',.13),.08);
          wall(left+.10,right-.1,bottom+1.16,top-.20,mix(trim,'#e7d3a7',.33),.10);
          wall(right-.19,right-.11,bottom+1,bottom+1.10,'#d3b47c',.17);
        }else{
          wall(left,right,bottom-.042,bottom+.032,trim,.16);
          for(const s of [left,right])face([pt(s,bottom,0),pt(s,bottom,.155),pt(s,top,.155),pt(s,top,0)],trim);
          face([pt(left,bottom,0),pt(right,bottom,0),pt(right,bottom,.155),pt(left,bottom,.155)],trim);
          face([pt(left,top,0),pt(right,top,0),pt(right,top,.155),pt(left,top,.155)],trim);
          fittings?.windowTrim(pt,left,right,bottom,top);
          const divisions=item.panel?Math.max(2,Math.round(item.w/1.18)):2;
          for(let j=1;j<divisions;j++){
            const s=left+item.w*j/divisions;
            wall(s-.027,s+.027,bottom,top,trim,.109);
          }
        }
        end=right;
      }
      wallBay(end,length);
    }
  }
  for(const partition of layout.partitions){
    const sign=Math.sign(partition.reduce((sum,[x,y],i)=>{
      const [u,v]=partition[(i+1)%partition.length];return sum+x*v-u*y;
    },0));
    for(const [edge,[x,y]] of partition.entries()){
      const [u,v]=partition[(edge+1)%partition.length],length=Math.hypot(u-x,v-y);
      if(length<.004)continue;
      const dx=(u-x)/length,dy=(v-y)/length,ox=dy*sign,oy=-dx*sign;
      const p=(s,z,offset)=>[x+dx*s+ox*offset,y+dy*s+oy*offset,z];
      const quad=(lo,hi,bottom,top,d)=>[p(lo,bottom,d),p(hi,bottom,d),p(hi,top,d),p(lo,top,d)];
      const paint=(lo,hi,bottom,top,colour,d)=>face(quad(lo,hi,bottom,top,d),colour);
      const base=floor+.09,bound=!fittings&&finish.wallPattern==='plaster'?floor+.71:base;
      const surface=(lo,hi,tint)=>walls.face(quad(0,length,lo,hi,0),tint,
        [[0,lo/2],[length/2,lo/2],[length/2,hi/2],[0,hi/2]]);
      surface(bound,ceiling,edge%2?'#fafafa':'#f2f2f2');
      paint(0,length,floor,base,finish.trim,0);
      if(bound>base){
        surface(base,bound,'#e7e0d6');
        paint(0,length,bound-.014,bound+.018,mix(finish.wall,finish.trim,.35),.007);
      }
      if(fittings)fittings.bay(paint,p,0,length,.006);
      else if(finished&&length>3.3){
        const count=Math.min(3,Math.max(1,Math.round(length/5.3)));
        for(let i=0;i<count;i++)picture(paint,length*(i+.5)/count,floor+1.41,.014);
      }
    }
  }
  for(const [x,y] of layout.interiorDoors){
    solid(orientedRect(x,y,.79,.095),floor+2.13,ceiling,finish.wall);
    solid(orientedRect(x,y,.81,.12),floor+2.10,floor+2.15,finish.trim);
    for(const sign of [-1,1]){
      const a=x+ux*sign*.78,b=y+uy*sign*.78;
      solid(orientedRect(a,b,.034,.12),floor,floor+2.13,finish.trim);
    }
  }

  const turned=new Set(layout.design?.turned);
  function furniture(item,index){
    // A half turn keeps the source polygon, centre, ID and collision unchanged.
    const [a,b,,d]=turned.has(index)?[...item.ring.slice(2),...item.ring.slice(0,2)]:item.ring,z=floor+item.height;
    const p=(x,y)=>[a[0]+(b[0]-a[0])*x+(d[0]-a[0])*y,a[1]+(b[1]-a[1])*x+(d[1]-a[1])*y];
    const rect=(x0,y0,x1,y1)=>[p(x0,y0),p(x1,y0),p(x1,y1),p(x0,y1)];
    const body=finish.furniture,accent=finish.accent;
    if(fittings?.furnishing(item,index,p,rect,table,seat))return;
    if(item.kind==='plant'){
      if(realistic){
        const centre=p(.5,.5);
        vessel(centre,floor,floor+.31,.172,.193,'#886450');
        solid(circle(centre,.158),floor+.308,floor+.315,'#423a2c');
        vessel(centre,floor+.3,z-.12,.025,.018,'#5c603a');
        for(let i=0;i<9;i++){
          const angle=i*2.399,dist=.073+.046*(i%3);
          const leaf=[centre[0]+Math.cos(angle)*dist,centre[1]+Math.sin(angle)*dist];
          const level=z-.31+.027*(i%6);
          vessel(leaf,level,level+.105,.067,.027,i%3?'#51613e':'#6a764a');
        }
        return;
      }
      solid(rect(.08,.08,.92,.92),floor,floor+.32,accent);
      solid(rect(.32,.27,.7,.72),floor+.27,z-.24,'#556d44');
      solid(rect(.14,.11,.87,.85),z-.38,z-.14,'#7d8c53');
      solid(rect(.38,.29,.74,.7),z-.22,z,'#93a263');
      return;
    }
    if(item.kind==='shelf'){
      for(const x of [0,.94])solid(rect(x,0,x+.06,1),floor,z,body,true);
      for(const ratio of [.08,.37,.67,1]){
        const h=floor+item.height*ratio;
        solid(rect(0,0,1,1),h-.042,h,body,true);
        if(layout.stage==='complete'&&ratio<.9)for(let j=0;j<5;j++){
          const x=.11+j*.16;
          solid(rect(x,.30,x+.085,.68),h,h+.09+(j%3)*.035,j%2?accent:'#bcb59c');
        }
      }
      return;
    }
    if(item.kind==='counter'||item.kind==='cabinet'){
      solid(rect(.015,.02,.985,.98),z-.072,z,mix(body,'#f2d2ad',.32),true);
      solid(rect(.04,.07,.96,.93),floor+.075,z-.07,item.kind==='counter'?accent:body);
      for(let i=1;i<4;i++)solid(rect(i*.22,.055,i*.22+.053,.078),z-.26,z-.218,finish.trim);
      if(layout.stage==='complete'&&item.kind==='counter'){
        solid(rect(.63,.33,.79,.62),z,z+.09,mix(body,'#efe4cb',.68));
        solid(rect(.12,.24,.21,.45),z,z+.15,finish.trim);
      }
      return;
    }
    function table(x0,y0,x1,y1,height,colour=body){
      const tx=t=>x0+(x1-x0)*t,ty=t=>y0+(y1-y0)*t,h=floor+height;
      solid(rect(x0,y0,x1,y1),h-.052,h,colour,true);
      for(const x of [.075,.85])for(const y of [.09,.82]){
        solid(rect(tx(x),ty(y),tx(x+.07),ty(y+.075)),floor,h-.05,body,true);
      }
    }
    function seat(x0,y0,x1,y1,reverse,back=true){
      const spread=y1-y0,edge=reverse?y1:y0,width=(x1-x0)*.07;
      solid(rect(x0+.015,y0+.018,x1-.015,y1-.018),floor+.405,floor+.48,accent,'cloth');
      for(const x of [x0+.035,x1-.06])for(const y of [y0+.025,y1-.065]){
        solid(rect(x,y,x+width,y+.040),floor,floor+.405,body,true);
      }
      if(back)solid(rect(x0+.02,edge-spread*.08,x1-.02,edge+spread*.08),floor+.47,floor+.87,finish.trim,true);
    }
    function small(x,y,height,office){
      if(layout.stage!=='complete')return;
      const h=floor+height;
      if(realistic&&!office){
        const centre=p(x,y),china='#ede1cc';
        vessel(centre,h,h+.014,.061,.068,china);
        vessel(centre,h+.014,h+.064,.028,.036,china);
        solid(circle(centre,.029),h+.062,h+.066,'#543d2c');
        solid(rect(x-.098,y-.025,x-.08,y+.058),h,h+.007,'#c4ad85');
        return;
      }
      solid(rect(x-.05,y-.05,x+.05,y+.052),h,h+.012,mix(body,'#efe9d4',.61));
      if(office){
        solid(rect(x-.026,y-.024,x+.026,y+.024),h+.012,h+.137,finish.trim);
        solid(rect(x-.112,y-.019,x+.112,y+.019),h+.13,h+.275,finish.trim);
        solid(rect(x-.104,y-.021,x+.104,y-.019),h+.139,h+.266,mix(finish.accent,'#b4c5cc',.58));
      }else{
        solid(rect(x+.079,y-.047,x+.115,y+.027),h,h+.072,mix(accent,'#eee1c2',.48));
        solid(rect(x-.10,y+.03,x-.07,y+.10),h,h+.034,finish.trim);
      }
    }
    const office=item.kind==='desk'||item.kind==='workstation'||item.kind==='meeting';
    if(item.kind==='workstation'){
      for(const x of [.04,.53]){
        table(x,.27,x+.43,.73,.76);
        seat(x+.12,.035,x+.31,.20,false);
        seat(x+.12,.80,x+.31,.966,true);
        small(x+.22,.43,.76,true);
      }
      solid(rect(.05,.487,.95,.513),floor+.76,floor+1.07,mix(accent,finish.wall,.26));
    }else if(item.kind==='meeting'||item.kind==='bistro'){
      table(.14,.24,.86,.76,.76);
      const spots=item.kind==='meeting'?[.15,.40,.65]:[.35];
      for(const x of spots){
        const width=item.kind==='meeting'?.17:.28;
        seat(x,.045,x+width,.225,false);
        seat(x,.775,x+width,.953,true);
      }
      small(.53,.47,.76,office);
    }else if(item.kind==='sofa'||item.kind==='bench'||item.kind==='lounge'){
      if(item.kind==='bench'){
        table(.025,.08,.975,.92,.46);
      }else{
        const deep=item.kind==='lounge'?.47:.94;
        solid(rect(.035,.04,.965,deep),floor+.13,floor+.47,accent);
        solid(rect(.035,.025,.965,deep*.24),floor+.42,floor+.80,finish.furniture);
        solid(rect(.045,.05,.126,deep),floor+.40,floor+.61,finish.furniture);
        solid(rect(.874,.05,.955,deep),floor+.40,floor+.61,finish.furniture);
        if(item.kind==='lounge'){
          table(.28,.65,.75,.93,.44);
          small(.52,.79,.44,false);
        }
      }
    }else{
      const top=item.kind==='desk'?.61:.93;
      table(.04,.06,.96,top,item.height);
      if(item.kind==='desk')seat(.34,.68,.66,.95,true);
      small(.53,.35,item.height,office);
    }
  }
  layout.furniture.forEach(furniture);
  if(home)taiOHomeDetails(layout,{solid,face,vessel,circle,emitters});
  else if(fittings)layout.fixtures.forEach(([x,y],i)=>fittings.pendant(x,y,i));
  else for(const [x,y] of layout.fixtures){
    const put=(w,d,lo,hi,colour)=>solid(orientedRect(x,y,w,d),lo,hi,colour);
    if(finish.ceilingPattern==='grid'){
      put(.72,.17,ceiling-.09,ceiling,finish.trim);
      emitters.face(at(orientedRect(x,y,.68,.146),ceiling-.091),'#fff0ce');
    }else{
      put(.023,.023,ceiling-.26,ceiling,finish.trim);
      put(.16,.14,ceiling-.37,ceiling-.256,mix(finish.trim,'#e7c785',.65));
      emitters.face(at(orientedRect(x,y,.14,.12),ceiling-.371),'#f9e2ae');
    }
  }
  const batches=realistic?[ground,lid,walls,plain,timber,emitters]:[ground,lid,walls,plain];
  if(rig&&ceramic.vertices.length)batches.push(ceramic);
  if(fabric?.vertices.length)batches.push(fabric);
  if(fittings?.prints.vertices.length)batches.push(fittings.prints);
  return batches;
}
