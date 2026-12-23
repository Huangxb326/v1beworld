// The UI, navigation and render worker all sample this same triangulated surface.
function cityTerrainHeight({grid,heights,frame}){
  const half=frame.size/2,meters=frame.size/(grid-1);
  const coord=n=>Math.max(0,Math.min(grid-1,(n+half)/meters));
  return function heightAt(x,y){
    const p=coord(x),q=coord(y),i=Math.min(grid-2,Math.floor(p)),j=Math.min(grid-2,Math.floor(q));
    const u=p-i,v=q-j,k=j*grid+i;
    const a=heights[k],b=heights[k+1],c=heights[k+grid],d=heights[k+grid+1];
    // Sample the same two triangles that are drawn in addSurface.
    return u+v<=1?a+(b-a)*u+(c-a)*v:d+(c-d)*(1-u)+(b-d)*(1-v);
  };
}

function insideCrossingRing(x,y,ring){
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [ax,ay]=ring[j],[bx,by]=ring[i];
    if(x>=Math.min(ax,bx)&&x<=Math.max(ax,bx)&&y>=Math.min(ay,by)&&y<=Math.max(ay,by)&&
       Math.abs((x-ax)*(by-ay)-(y-ay)*(bx-ax))<1e-6)return true;
    if((ay>y)!==(by>y)&&x<ax+(bx-ax)*(y-ay)/(by-ay))inside=!inside;
  }
  return inside;
}

function cityWalkingHeight(ground,decks){
  if(!decks?.length)return ground;
  const spans=decks.map(({points,width,outline,kind})=>{
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),r=width/2;
    const segments=points.slice(1).map((b,i)=>{
      const [x,y,z]=points[i],dx=b[0]-x,dy=b[1]-y;
      return {x,y,z,dx,dy,dz:b[2]-z,length2:dx*dx+dy*dy};
    }).filter(segment=>segment.length2>0);
    return {segments,outline,kind,left:Math.min(...xs)-r,right:Math.max(...xs)+r,
      bottom:Math.min(...ys)-r,top:Math.max(...ys)+r,radius2:r*r};
  });
  return (x,y)=>{
    let nearest=Infinity,level;
    for(const span of spans){
      if(x<span.left||x>span.right||y<span.bottom||y>span.top)continue;
      if(span.outline&&!span.outline.some(([edge,...holes])=>
        insideCrossingRing(x,y,edge)&&!holes.some(hole=>insideCrossingRing(x,y,hole))))continue;
      for(const s of span.segments){
        const px=x-s.x,py=y-s.y,along=(px*s.dx+py*s.dy)/s.length2;
        if(!span.outline&&(along<0||along>1))continue;
        // The outside of a bevel is supported by the shared end of two deck segments.
        const t=Math.max(0,Math.min(1,along));
        const distance2=(px-s.dx*t)**2+(py-s.dy*t)**2;
        if(distance2<=span.radius2&&distance2<nearest){
          nearest=distance2;
          level=s.z+(span.kind==='stairs'?1:t)*s.dz;
        }
      }
    }
    return level??ground(x,y);
  };
}

let cityTerrainGeometry;
function getCityTerrain(){
  if(!SCENE.terrain)return null;
  return cityTerrainGeometry??=cityOverviewTerrain(SCENE.terrain);
}

function cityOverviewTerrain(data){
  const {grid,heights,buildingBases}=data;
  const meters=2*HALF/(grid-1);
  const heightAt=cityTerrainHeight(data);
  const walkHeight=cityWalkingHeight(heightAt,SCENE.bridgeDecks);
  const top=heights.reduce((a,b)=>Math.max(a,b),-Infinity);
  const bottom=heights.reduce((a,b)=>Math.min(a,b),Infinity)-1.9;
  const vertex=(i,j)=>[i*meters-HALF,j*meters-HALF,heights[j*grid+i]];
  function addSurface(batch){
    for(let j=0;j<grid-1;j++)for(let i=0;i<grid-1;i++){
      const a=vertex(i,j),b=vertex(i+1,j),c=vertex(i,j+1),d=vertex(i+1,j+1);
      const uv=points=>points.map(([x,y])=>[(x+HALF)/(2*HALF),(y+HALF)/(2*HALF)]);
      const near=[a,b,c],far=[b,d,c];
      batch.face(near,'#ffffff',uv(near));
      batch.face(far,'#ffffff',uv(far));
    }
  }
  function addSkirt(batch){
    function side(a,b){
      batch.face([a,b,[b[0],b[1],bottom],[a[0],a[1],bottom]],'#5a534e');
    }
    for(let i=0;i<grid-1;i++){
      const last=grid-1;
      side(vertex(i,0),vertex(i+1,0));
      side(vertex(last,i),vertex(last,i+1));
      side(vertex(i+1,last),vertex(i,last));
      side(vertex(0,i+1),vertex(0,i));
    }
  }
  function segmentSamples(a,b){
    // Split at grid and triangle edges, where the terrain changes its slope.
    const cuts=new Set([0]);
    const start=[a[0]+HALF,a[1]+HALF,a[0]+a[1]+2*HALF];
    const end=[b[0]+HALF,b[1]+HALF,b[0]+b[1]+2*HALF];
    for(let k=0;k<start.length;k++){
      const u=start[k]/meters,v=end[k]/meters;
      for(let i=Math.floor(Math.min(u,v))+1;i<Math.ceil(Math.max(u,v));i++)cuts.add((i-u)/(v-u));
    }
    return [...cuts].sort((u,v)=>u-v).map(t=>a.map((v,k)=>v+(b[k]-v)*t));
  }
  function facadeGrade(a,b,normal,projection=.24){
    const offset=p=>[p[0]+normal[0]*projection,p[1]+normal[1]*projection];
    const nearA=offset(a),nearB=offset(b);
    return Math.max(...[...segmentSamples(a,b),b,...segmentSamples(nearA,nearB),nearB].map(p=>heightAt(...p)));
  }
  function placement(model){
    const b=model.building;
    if(b)return b.terrainSection?.base??buildingBases[b.of||b.id];
    const [x,y]=avg(model.fp);
    return heightAt(x,y);
  }
  function addFoundation(batch,building,base){
    if(!building||building.kind==='roof'||(building.min||0)>.01)return;
    const ring=building.ring.flatMap((a,i,points)=>segmentSamples(a,points[(i+1)%points.length]));
    const colour=mix(building.body,'#68584d',.50);
    for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length];
      const loA=Math.min(base,heightAt(...a)-.03),loB=Math.min(base,heightAt(...b)-.03);
      if(loA===base&&loB===base)continue;
      const face=[[...a,loA],[...b,loB]];
      if(loB<base)face.push([...b,base]);
      if(loA<base)face.push([...a,base]);
      batch.face(face,colour);
    }
  }
  return {heightAt,walkHeight,top,addSurface,addSkirt,placement,addFoundation,facadeGrade};
}

let terrainInk;
function drawTerrainGround(g,terrain){
  const key=[SEASON_ID,pictureBook,GROUND,ROAD,WATER].join('|');
  if(terrainInk?.key!==key){
    const source=cityGroundTexture(terrain,true),size=source.width;
    const pixels=source.getContext('2d').getImageData(0,0,size,size).data;
    const scale=size/(2*HALF),faces=[];
    const add=(ring,colour)=>{
      const centre=avg(ring),normal=vNewell(ring);
      const texel=(x,y)=>Math.min(size-1,Math.max(0,Math.floor((x+HALF)*scale)))+
        size*Math.min(size-1,Math.max(0,Math.floor((y+HALF)*scale)));
      if(!colour){
        const k=4*texel(...centre);
        colour='#'+Array.from(pixels.subarray(k,k+3),n=>n.toString(16).padStart(2,'0')).join('');
      }
      const tint=tone(normal,soft(colour));
      faces.push({ring,centre,colour:SEASON.night?nightCol(tint):tint});
    };
    const steps=Math.min(64,SCENE.terrain.grid-1);
    const nodes=Array.from({length:steps+1},(_,j)=>Array.from({length:steps+1},(_,i)=>{
      const x=i*2*HALF/steps-HALF,y=j*2*HALF/steps-HALF;
      return [x,y,terrain.heightAt(x,y)];
    }));
    for(let j=0;j<steps;j++)for(let i=0;i<steps;i++){
      const a=nodes[j][i],b=nodes[j][i+1],c=nodes[j+1][i],d=nodes[j+1][i+1];
      add([a,b,c]);add([b,d,c]);
    }
    terrain.addSkirt({face:add});
    drawTerrainCrossings({face:add});
    terrainInk={key,faces};
  }
  const visible=terrainInk.faces.map(face=>({face,depth:depthOf(face.centre)})).sort((a,b)=>a.depth-b.depth);
  for(const {face:{ring,colour}} of visible){
    g.beginPath();
    g.moveTo(...P(...ring[0]));
    for(const p of ring.slice(1))g.lineTo(...P(...p));
    g.closePath();
    g.fillStyle=colour;g.fill();
  }
}

function drawTerrainCrossings(batch){
  const interpolate=(a,b,t)=>a.map((value,i)=>value+(b[i]-value)*t);
  const down=(p,h)=>[p[0],p[1],p[2]-h];
  for(const deck of SCENE.bridgeDecks||[]){
    const {points,width,kind}=deck,wood=kind==='boardwalk',stones=kind==='stones';
    const sections=points.map(([x,y,z],i)=>{
      const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
      const dx=b[0]-a[0],dy=b[1]-a[1],scale=width/(2*(Math.hypot(dx,dy)||1));
      return [[x-dy*scale,y+dx*scale,z],[x+dy*scale,y-dx*scale,z]];
    });
    if(kind==='stairs'){
      drawTerrainStairs(batch,sections,deck.handrail);
      continue;
    }
    let plankIndex=0;
    for(let i=1;i<sections.length;i++){
      let [a,b]=sections[i-1],[c,d]=sections[i];
      if(stones){
        [a,c]=[interpolate(a,c,.10),interpolate(a,c,.90)];
        [b,d]=[interpolate(b,d,.10),interpolate(b,d,.90)];
      }
      const top=stones?(i%2?'#a99f87':'#908774'):wood?(i%2?'#9e744c':'#ad855b'):'#aba093';
      const sides=wood||deck.taiOWood?'#71523d':'#6b6558',depth=stones?.31:.17;
      if(deck.taiOWood){
        // Planks subdivide the graded top, leaving both the deck surface and
        // its elevations unchanged. Handrails belong to the bridge landmark.
        const rows=Math.max(1,Math.round(Math.hypot(c[0]-a[0],c[1]-a[1])/.20));
        // Untiled local coordinates keep each board's grain aligned across
        // the bend. The -1 marker is reserved for the wooden deck top.
        const strip=(lo,hi,colour)=>{
          const u=width/2,v=plankIndex;
          batch.face([interpolate(a,c,lo/rows),interpolate(b,d,lo/rows),
            interpolate(b,d,hi/rows),interpolate(a,c,hi/rows)],colour,
            [[-u,v+lo],[u,v+lo],[u,v+hi],[-u,v+hi]],-1);
        };
        const plank=['#b88151','#a66c48','#bc8a60','#b07950','#a66e4a'];
        for(let j=0;j<rows;j++){
          strip(j,j+.951,plank[(i+j*3)%plank.length]);
          strip(j+.951,j+1,'#51382a');
        }
        plankIndex+=rows;
      }else batch.face([a,b,d,c],top);
      batch.face([a,c,down(c,depth),down(a,depth)],sides);
      batch.face([b,d,down(d,depth),down(b,depth)],sides);
      if(stones){
        batch.face([a,b,down(b,depth),down(a,depth)],sides);
        batch.face([c,d,down(d,depth),down(c,depth)],sides);
      }else if(wood&&!deck.taiOWood){
        for(const [u,v,inside] of [[a,c,b],[b,d,a]]){
          batch.face([down(u,-.90),down(v,-.90),down(v,-.83),down(u,-.83)],sides);
          const k=.07/width;
          const post=interpolate(u,inside,k);
          batch.face([u,post,down(post,-.9),down(u,-.9)],sides);
        }
      }
    }
  }
}

function drawTerrainStairs(batch,sections,handrail){
  const terrain=getCityTerrain();
  const atZ=(p,z)=>[p[0],p[1],z];
  const foot=p=>atZ(p,Math.min(p[2]-.05,terrain.heightAt(p[0],p[1])));
  for(let i=1;i<sections.length;i++){
    const [lowLeft,lowRight]=sections[i-1], [upperLeft,upperRight]=sections[i];
    const left=atZ(lowLeft,upperLeft[2]),right=atZ(lowRight,upperRight[2]);
    batch.face([left,upperLeft,upperRight,right],i%2?'#aea89a':'#b9b1a0');
    batch.face([lowLeft,left,right,lowRight],'#898274');
    batch.face([left,foot(left),foot(upperLeft),upperLeft],'#9b8d7b');
    batch.face([upperRight,foot(upperRight),foot(right),right],'#9b8d7b');
    if(handrail){
      for(const side of [0,1]){
        const a=sections[i-1][side],b=sections[i][side];
        const rail=p=>atZ(p,p[2]+.91);
        batch.face([rail(a),rail(b),atZ(b,b[2]+.86),atZ(a,a[2]+.86)],'#55584e');
        if(i%8===1||i===sections.length-1){
          const p=a.map((v,k)=>v+(b[k]-v)*.12);
          const t=atZ(a,a[2]+.88),q=atZ(p,a[2]+.88);
          batch.face([a,t,q,atZ(p,a[2])],'#55584e');
        }
      }
    }
  }
}

function drawAtTerrainHeight(batches,draw,offset,roof){
  if(!offset){draw();return}
  const starts=batches.map(batch=>batch.vertices.length),roofStart=roof?.vertices.length;
  draw();
  function lift(vertices,start){
    for(let i=start+2;i<vertices.length;i+=9)vertices[i]+=offset;
  }
  for(const [i,batch] of batches.entries())lift(batch.vertices,starts[i]||0);
  if(roof)lift(roof.vertices,roofStart);
}

function drapeTerrainVertices(vertices,terrain,end=vertices.length){
  for(let i=0;i<end;i+=9)vertices[i+2]+=terrain.walkHeight(vertices[i],vertices[i+1]);
}
