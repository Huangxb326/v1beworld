// Mirror scripts/room_space.visit_layout. The immutable source remains available
// to editors. Rendering, first-person motion, photos and the plan share one copy.
function applyRoomDesign(layout,plan){
  if(!plan||plan.items.length!==layout.furniture.length)return layout;
  const {extension,routeMesh,...design}=plan;
  const room={...layout,design,finish:design.finish};
  if(extension){
    room.furniture=layout.furniture.concat(extension.furniture);
    room.walkable=layout.walkable.concat(extension.holes);
    room.stops=extension.stops;
    design.items=plan.items.concat(extension.furniture.map(p=>p.tag));
  }
  if(routeMesh)room.routeMesh=routeMesh;
  if(plan.heading)room.door={...layout.door,heading:plan.heading};
  return room;
}

function indoorNavigation(layout){
  const path=new Path2D(),ctx=document.createElement('canvas').getContext('2d'),edges=[];
  // walkable is already inset by the player radius and includes furniture holes.
  for(const ring of layout.walkable){
    path.moveTo(...ring[0]);
    for(let i=0;i<ring.length;i++){
      const [x,y]=ring[i],[a,b]=ring[(i+1)%ring.length];
      path.lineTo(a,b);
      const length=Math.hypot(a-x,b-y);
      if(length>.00001)edges.push({x,y,u:(a-x)/length,v:(b-y)/length,length,
        left:Math.min(x,a),right:Math.max(x,a),low:Math.min(y,b),high:Math.max(y,b)});
    }
    path.closePath();
  }
  const contains=(x,y)=>ctx.isPointInPath(path,x,y,'evenodd');
  // Reject segments that cut a thin corner between the ordinary substeps.
  function firstHit(x,y,dx,dy){
    const left=Math.min(x,x+dx),right=Math.max(x,x+dx),bottom=Math.min(y,y+dy),top=Math.max(y,y+dy);
    let t=1,edge=null;
    for(const e of edges){
      if(e.left>right||e.right<left||e.low>top||e.high<bottom)continue;
      const denom=dx*e.v-dy*e.u;
      if(Math.abs(denom)<1e-10)continue;
      const ax=e.x-x,ay=e.y-y;
      const at=(ax*e.v-ay*e.u)/denom,along=(ax*dy-ay*dx)/denom;
      if(at>1e-7&&at<t&&along>=-1e-8&&along<=e.length+1e-8){t=at;edge=e}
    }
    return edge&&{edge,t};
  }
  function canWalk(x,y,fromX,fromY){
    return contains(x,y)&&contains((x+fromX)/2,(y+fromY)/2)&&!firstHit(fromX,fromY,x-fromX,y-fromY);
  }
  function move(x,y,dx,dy){
    const hit=firstHit(x,y,dx,dy);
    if(!hit)return contains(x+dx,y+dy)&&contains(x+dx*.5,y+dy*.5)?[x+dx,y+dy]:[x,y];
    const {edge:{u,v},t}=hit;
    const fraction=Math.max(0,t-.0006/Math.max(.0006,Math.hypot(dx,dy)));
    const px=x+dx*fraction,py=y+dy*fraction;
    // Keep the tangent component only. In particular, a head-on collision
    // at an oblique wall must not push the visitor along the global X or Y axis.
    const slide=(dx*u+dy*v)*(1-fraction);
    if(Math.abs(slide)>.00001&&canWalk(px+slide*u,py+slide*v,x,y))return [px+slide*u,py+slide*v];
    return contains(px,py)?[px,py]:[x,y];
  }
  // In larger buildings the packager already knows the connected triangles
  // of the inset floor. Index the shared edges once and route through their
  // midpoints, then cut only corners the player's normal movement can clear.
  let mesh;
  function corridorGuide(indices){
    const vertices=layout.walkable.flat(),cells=[],portals=[],keys=new Map();
    const key=(a,b)=>Math.min(a,b)*vertices.length+Math.max(a,b);
    const cross=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
    for(let k=0;k<indices.length;k+=3){
      const ids=indices.slice(k,k+3),cell={triangle:ids.map(i=>vertices[i]),links:[]};
      cells.push(cell);
      for(let i=0;i<3;i++){
        const a=ids[i],b=ids[(i+1)%3],id=key(a,b);
        if(!keys.has(id)){keys.set(id,cell);continue}
        const [x,y]=vertices[a],[u,v]=vertices[b];
        const portal={p:[(x+u)/2,(y+v)/2],near:[]};
        portals.push(portal);
        keys.get(id).links.push(portal);cell.links.push(portal);
      }
    }
    for(const {links} of cells)for(const a of links)for(const b of links){
      if(a!==b)a.near.push([b,dist(a.p,b.p)]);
    }
    function locate(p){
      return cells.find(({triangle:[a,b,c]})=>{
        const x=cross(a,b,p),y=cross(b,c,p),z=cross(c,a,p);
        return Math.min(x,y,z)>=-1e-9||Math.max(x,y,z)<=1e-9;
      });
    }
    let end;
    function solve(target){
      const cell=locate(target);
      if(!cell)return false;
      for(const n of portals){n.cost=Infinity;n.next=null;n.queued=false}
      const queue=[...cell.links];
      for(const n of queue){n.cost=dist(n.p,target);n.queued=true}
      for(let i=0;i<queue.length;i++){
        const n=queue[i];n.queued=false;
        for(const [other,length] of n.near){
          const cost=n.cost+length;
          if(cost>=other.cost)continue;
          other.cost=cost;other.next=n;
          if(!other.queued){queue.push(other);other.queued=true}
        }
      }
      end=target;
      return true;
    }
    return (from,target)=>{
      if((!end||dist(end,target)>1e-6)&&!solve(target))return null;
      let start=null,best=Infinity;
      for(const n of locate(from)?.links||[]){
        const cost=n.cost+dist(n.p,from);
        if(cost<best){best=cost;start=n}
      }
      if(!start)return null;
      const chain=[from],path=[from];
      for(let n=start;n;n=n.next)chain.push(n.p);
      chain.push(target);
      for(let i=0;i<chain.length-1;){
        let j=i+1;
        if(!canWalk(...chain[j],...chain[i]))return null;
        while(j+1<chain.length&&canWalk(...chain[j+1],...chain[i]))j++;
        path.push(chain[j]);i=j;
      }
      return path;
    };
  }
  // Small floors and earlier exports need no extra data. Relax edges outward
  // from the selected destination once, then connect the moving eye to it.
  let tree;
  const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  function makeTree(target) {
    const nodes=[target];
    for(const [j,ring] of layout.walkable.entries()){
      let twiceArea=0;
      for(let i=0;i<ring.length;i++){
        const a=ring[i],b=ring[(i+1)%ring.length];
        twiceArea+=a[0]*b[1]-b[0]*a[1];
      }
      const sign=(j?-1:1)*Math.sign(twiceArea);
      for(let i=0;i<ring.length;i++){
        const a=ring[(i+ring.length-1)%ring.length],p=ring[i],b=ring[(i+1)%ring.length];
        const d1=dist(a,p),d2=dist(p,b);
        if(Math.min(d1,d2)<.001)continue;
        const ux=(p[0]-a[0])/d1,uy=(p[1]-a[1])/d1,vx=(b[0]-p[0])/d2,vy=(b[1]-p[1])/d2;
        // Only reflex corners can turn a shortest path. Offset slightly to
        // the clear side of both edges so a line never grazes a furniture pad.
        if(sign*(ux*vy-uy*vx)>=-.0001)continue;
        for(const delta of [.046,.004]){
          const q=[p[0]-sign*(uy+vy)*delta,p[1]+sign*(ux+vx)*delta];
          if(contains(...q)){nodes.push(q);break}
        }
      }
    }
    const cost=new Float64Array(nodes.length).fill(Infinity),via=new Int32Array(nodes.length).fill(-1);
    const done=new Uint8Array(nodes.length);
    cost[0]=0;
    for(;;){
      let n=-1,best=Infinity;
      for(let i=0;i<nodes.length;i++)if(!done[i]&&cost[i]<best){best=cost[i];n=i}
      if(n<0)break;
      done[n]=1;
      const [x,y]=nodes[n];
      for(let i=1;i<nodes.length;i++){
        if(done[i])continue;
        const value=best+dist(nodes[n],nodes[i]);
        if(value<cost[i]&&!firstHit(x,y,nodes[i][0]-x,nodes[i][1]-y)){
          cost[i]=value;via[i]=n;
        }
      }
    }
    return {nodes,cost,via};
  }
  function route(from,target) {
    if(!target||!contains(...target)||!contains(...from))return [];
    if(canWalk(...target,...from))return [from,target];
    if(layout.routeMesh){
      mesh??=corridorGuide(layout.routeMesh);
      const path=mesh(from,target);
      if(path)return path;
    }
    if(!tree||dist(tree.nodes[0],target)>1e-6)tree=makeTree(target);
    const {nodes,cost,via}=tree;
    let n=-1,best=Infinity;
    for(let i=1;i<nodes.length;i++){
      const value=cost[i]+dist(from,nodes[i]);
      if(value<best&&canWalk(...nodes[i],...from)){best=value;n=i}
    }
    if(n===-1)return [];
    const path=[from];
    for(;n>=0;n=via[n])path.push(nodes[n]);
    return path;
  }
  return {contains,canWalk,move,route};
}

function buildingOverview(list,stage,canvas){
  const entries=new Map(list.map(entry=>[entry.meshId,entry]));
  const entriesById=new Map(list.map(entry=>[entry.id,entry]));
  const overlay=document.createElement('canvas'),mask=document.createElement('canvas'),
    trim=document.createElement('canvas'),hit=document.createElement('canvas').getContext('2d');
  overlay.className='interior-outline';
  overlay.setAttribute('aria-hidden','true');
  overlay.hidden=true;
  stage.appendChild(overlay);
  const outline=overlay.getContext('2d'),silhouette=mask.getContext('2d'),colour=trim.getContext('2d');
  const neighbours=[[1,0],[-1,0],[0,1],[0,-1],[.707,.707],[-.707,.707],[.707,-.707],[-.707,-.707]];
  let frame=null,pointer=null,selected=null,focused=null,outlinePosition=null;
  const paths=building=>building.compiled??=building.paths.map(([d,rule])=>({path:new Path2D(d),rule}));
  const discovery=(()=>{
    const layer=document.createElement('canvas');
    layer.className='discovery-mask';
    layer.setAttribute('aria-hidden','true');
    Object.assign(layer.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',zIndex:1});
    layer.hidden=true;
    stage.insertBefore(layer,overlay);
    const paint=layer.getContext('2d',{willReadFrequently:true});
    let active=false,lastKey=null;

    // Each building gets a unique opaque picking colour, even when several of
    // its walls and roof pieces are drawn separately. Black represents a blocker.
    const ids=new Map(),palette=[0],cssColours=new Map();
    for(const meshId of entries.keys()){
      const id=palette.length,colour=(id*2654435761) & 0xffffff;
      palette.push(colour);
      ids.set(colour,id);
      cssColours.set(meshId,'#'+colour.toString(16).padStart(6,'0'));
    }
    ids.set(0,0);

    function tint(image,width,height){
      const data=image.data,count=width*height,owners=new Int32Array(count);
      for(let p=0;p<count;p++){
        const k=p*4,rgb=(data[k]<<16)|(data[k+1]<<8)|data[k+2];
        owners[p]=ids.get(rgb)??-1;
      }
      // Subpixel coverage can blend two picking colours along a silhouette or
      // a seam. Recover the closest neighbouring owner before tracing edges.
      const neighbours=[-1,1,-width,width,-width-1,-width+1,width-1,width+1];
      for(let p=0;p<count;p++){
        if(owners[p]>=0)continue;
        const k=p*4;
        let best=Infinity,winner=0;
        for(const offset of neighbours){
          const q=p+offset,id=owners[q];
          if(q<0||q>=count||id<0)continue;
          const rgb=palette[id],dr=data[k]-(rgb>>16),dg=data[k+1]-((rgb>>8)&255),db=data[k+2]-(rgb&255);
          const distance=dr*dr+dg*dg+db*db;
          if(distance<best){best=distance;winner=id;}
        }
        owners[p]=winner;
      }
      // Keep both rims inside the clickable surface. The dark hairline reads
      // on bright façades; the light next to it separates overlapping rooftops.
      for(let p=0;p<count;p++){
        const id=owners[p],k=p*4;
        if(!id){data[k+3]=0;continue;}
        const x=p%width,y=Math.floor(p/width);
        const outside=(radius)=>(
          (x>=radius&&owners[p-radius]!==id)||(x+radius<width&&owners[p+radius]!==id)||
          (y>=radius&&owners[p-width*radius]!==id)||(y+radius<height&&owners[p+width*radius]!==id)
        );
        if(outside(1)){
          data[k]=77;data[k+1]=85;data[k+2]=67;data[k+3]=170;
        }else if(outside(2)){
          data[k]=255;data[k+1]=236;data[k+2]=187;data[k+3]=238;
        }else{
          data[k]=237;data[k+1]=218;data[k+2]=166;data[k+3]=65;
        }
      }
    }

    function sync(){
      if(!active||!frame){layer.hidden=true;return;}
      const w=canvas.clientWidth,h=canvas.clientHeight;
      if(!w||!h){layer.hidden=true;return;}
      // The pulse only changes the finished layer's opacity. Re-rasterize once
      // per camera frame and bound the buffer on exceptionally large monitors.
      const resolution=Math.min(1,Math.sqrt(1400000/(w*h)));
      const width=Math.max(1,Math.round(w*resolution)),height=Math.max(1,Math.round(h*resolution));
      if(lastKey!==frame.key||layer.width!==width||layer.height!==height){
        if(layer.width!==width)layer.width=width;
        if(layer.height!==height)layer.height=height;
        paint.setTransform(1,0,0,1,0,0);
        paint.fillStyle='#000';
        paint.fillRect(0,0,width,height);
        paint.setTransform(frame.scale*width/w,0,0,frame.scale*height/h,0,0);
        for(const building of frame.buildings){
          const [left,top,right,bottom]=building.bounds;
          if(right<=0||bottom<=0||left*frame.scale>=w||top*frame.scale>=h)continue;
          paint.fillStyle=cssColours.get(building.meshId)||'#000';
          for(const {path,rule} of paths(building))paint.fill(path,rule);
        }
        const image=paint.getImageData(0,0,width,height);
        tint(image,width,height);
        paint.putImageData(image,0,0);
        lastKey=frame.key;
      }
      layer.hidden=false;
    }
    return {canvas:layer,sync,setVisible(visible){active=Boolean(visible);sync();}};
  })();

  const at=(x,y)=>{
    if(!frame)return null;
    x/=frame.scale;y/=frame.scale;
    for(let i=frame.buildings.length-1;i>=0;i--){
      const building=frame.buildings[i],[left,top,right,bottom]=building.bounds;
      if(x<left||x>right||y<top||y>bottom)continue;
      if(paths(building).some(({path,rule})=>hit.isPointInPath(path,x,y,rule))){
        return entries.get(building.meshId)||null;
      }
    }
    return null;
  };
  function draw(selection){
    const buildings=frame?.buildings;
    if(selection==null||!buildings)return;
    const pinned=typeof selection==='string';
    const matches=building=>pinned?building.buildingIds?.includes(selection):building.meshId===selection;
    const parts=buildings.filter(matches);
    if(!parts.length)return;
    const scale=frame.scale,pad=5,dpr=Math.min(2,window.devicePixelRatio||1);
    const left=Math.max(0,Math.floor(scale*Math.min(...parts.map(part=>part.bounds[0])))-pad);
    const top=Math.max(0,Math.floor(scale*Math.min(...parts.map(part=>part.bounds[1])))-pad);
    const right=Math.min(canvas.clientWidth,Math.ceil(scale*Math.max(...parts.map(part=>part.bounds[2])))+pad);
    const bottom=Math.min(canvas.clientHeight,Math.ceil(scale*Math.max(...parts.map(part=>part.bounds[3])))+pad);
    if(right<=left||bottom<=top)return;
    const width=Math.ceil((right-left)*dpr),height=Math.ceil((bottom-top)*dpr);
    for(const surface of [mask,trim,overlay]){
      if(surface.width!==width||surface.height!==height){
        surface.width=width;surface.height=height;
      }
    }
    for(const context of [silhouette,outline,colour]){
      context.setTransform(1,0,0,1,0,0);
      context.globalCompositeOperation='source-over';
      context.clearRect(0,0,width,height);
    }
    silhouette.setTransform(dpr*scale,0,0,dpr*scale,-left*dpr,-top*dpr);
    silhouette.fillStyle='#fff';
    let painted=false;
    for(const building of buildings){
      const owns=matches(building),[x0,y0,x1,y1]=building.bounds;
      if(!owns&&(!painted||x0*scale>=right||x1*scale<=left||y0*scale>=bottom||y1*scale<=top))continue;
      silhouette.globalCompositeOperation=owns?'source-over':'destination-out';
      for(const {path,rule} of paths(building))silhouette.fill(path,rule);
      painted=true;
    }
    function edge(context,radius,tint){
      for(const [x,y] of neighbours)context.drawImage(mask,x*radius*dpr,y*radius*dpr);
      context.globalCompositeOperation='source-in';
      context.fillStyle=tint;
      context.fillRect(0,0,width,height);
    }
    edge(outline,pinned?5:3.2,'#304d42');
    edge(colour,pinned?3.4:2.1,'#ffe291');
    outline.globalCompositeOperation='source-over';
    outline.drawImage(trim,0,0);
    outline.globalCompositeOperation='destination-out';
    outline.drawImage(mask,0,0);
    Object.assign(overlay.style,{left:left+'px',top:top+'px',width:right-left+'px',height:bottom-top+'px'});
    outlinePosition={left,top,dpr};
    overlay.hidden=false;
  }
  function entryAt(x,y){
    const direct=at(x,y);
    if(direct||overlay.hidden)return direct;
    const entry=typeof selected==='string'?entriesById.get(selected):entries.get(selected);
    if(!entry)return null;
    const {left,top,dpr}=outlinePosition;
    const px=Math.floor((x-left)*dpr),py=Math.floor((y-top)*dpr);
    if(px<0||py<0||px>=overlay.width||py>=overlay.height)return null;
    return outline.getImageData(px,py,1,1).data[3]>32?entry:null;
  }
  function refresh(redraw=false){
    const hovered=pointer?at(...pointer):null;
    const id=hovered?.meshId??focused;
    canvas.classList.toggle('enterable-building',Boolean(hovered));
    if(id===selected&&!redraw)return;
    selected=id;
    overlay.hidden=true;
    draw(id);
  }
  function clear(){
    pointer=null;
    refresh();
  }
  return {
    discoveryCanvas:discovery.canvas,
    setDiscoveryVisible:discovery.setVisible,
    get key(){return frame?.key},
    update(picking){
      if(picking?.key===frame?.key)return Boolean(frame);
      frame=picking?.buildings?picking:null;
      discovery.sync();
      refresh(true);
      return Boolean(frame);
    },
    point(x,y){pointer=[x,y];refresh()},
    highlight(id){focused=id??null;refresh()},
    clear,
    reset(){frame=null;pointer=null;discovery.sync();refresh(true)},
    entryAt
  };
}
