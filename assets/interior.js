function indoorNavigation(layout){
  const path=new Path2D(),ctx=document.createElement('canvas').getContext('2d');
  for(const ring of layout.walkable){
    path.moveTo(...ring[0]);
    for(const p of ring.slice(1))path.lineTo(...p);
    path.closePath();
  }
  return {
    canWalk(x,y,fromX,fromY){
      return ctx.isPointInPath(path,x,y,'evenodd') &&
        ctx.isPointInPath(path,(x+fromX)/2,(y+fromY)/2,'evenodd');
    }
  };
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
