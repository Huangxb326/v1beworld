// Live floor plan. Keep the same north-up coordinates as the building, and
// publish the pose of the frame on screen (the renderer may be a frame behind).
function createRoomGuide(stage, movement, walk) {
  const make=(tag,parent)=>parent.appendChild(document.createElement(tag));
  const toggle=make('button',movement),panel=make('div',stage);
  const zoom=make('button',panel),map=make('canvas',zoom);
  const legend=make('div',panel),keys=['you','exit','windows'].map(key=>[key,make('i',legend)]);
  legend.className='plan-legend';
  const destination=make('button',panel);
  const text=make('span',destination),range=make('span',destination);
  toggle.type=zoom.type=destination.type='button';
  toggle.id='planToggle';
  toggle.className='quiet';
  toggle.setAttribute('aria-keyshortcuts','M');
  toggle.setAttribute('aria-controls',panel.id='roomPlan');
  destination.setAttribute('aria-keyshortcuts','Shift+M');
  panel.className='room-plan';
  panel.setAttribute('role','group');
  zoom.className='plan-zoom';
  destination.className='plan-route';
  toggle.hidden=panel.hidden=true;
  const base=document.createElement('canvas');
  const w=504,h=300;
  map.width=base.width=w*2;
  map.height=base.height=h*2;
  map.setAttribute('aria-hidden','true');
  const paint=map.getContext('2d'),paper=base.getContext('2d');
  for(const ctx of [paint,paper]){
    ctx.scale(2,2);
    ctx.lineCap=ctx.lineJoin='round';
  }
  const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const chalk='#f3ecda',mint='#80f2de',gold='#ffcf83';
  let layout,words,north,goals,index,trail,prev,pose;
  function project(rings) {
    const points=rings.flat(),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
    const x=Math.min(...xs),y=Math.min(...ys);
    const dx=Math.max(...xs)-x,dy=Math.max(...ys)-y;
    const s=Math.min((w-52)/dx,(h-44)/dy);
    return ([u,v])=>[w/2+s*(u-x-dx/2),h/2-s*(v-y-dy/2)];
  }
  function line(ctx,points,close=false) {
    ctx.moveTo(...north(points[0]));
    for(let i=1;i<points.length;i++)ctx.lineTo(...north(points[i]));
    if(close)ctx.closePath();
  }
  function circle(ctx,point,radius,colour,width=0) {
    ctx.beginPath();ctx.arc(...north(point),radius,0,2*Math.PI);
    if(width){ctx.lineWidth=width;ctx.strokeStyle=colour;ctx.stroke()}
    else {ctx.fillStyle=colour;ctx.fill()}
  }
  // Only the route and view cone move. Rasterize the architecture once per visit.
  function drawFloor() {
    north=project(layout.outline);
    paper.fillStyle='#163e38';paper.fillRect(0,0,w,h);
    paper.beginPath();
    for(const ring of layout.outline)line(paper,ring,true);
    paper.fillStyle='#2d5048';paper.fill('evenodd');
    paper.strokeStyle=chalk;paper.lineWidth=3.1;paper.stroke();
    paper.beginPath();
    for(const item of layout.furniture||[])line(paper,item.ring,true);
    paper.fillStyle='#728577';paper.fill();
    paper.beginPath();
    for(const ring of layout.partitions||[])line(paper,ring,true);
    paper.lineWidth=2.6;paper.stroke();
    paper.beginPath();
    for(const win of layout.windows||[])line(paper,[win.fromPoint,win.toPoint]);
    paper.lineWidth=6;paper.strokeStyle='#7bd8cf';paper.stroke();
    circle(paper,layout.door.at,8.4,gold,3.5);
  }
  function label() {
    const goal=goals[index],change=goals.length>1;
    text.textContent=words[goal.key];
    destination.disabled=!change;
    destination.title=change?words.switch+' · Shift+M':'';
    destination.setAttribute('aria-description',destination.title);
    zoom.title=panel.classList.contains('large')?words.shrink:words.enlarge;
    zoom.setAttribute('aria-label',zoom.title);
    zoom.setAttribute('aria-expanded',String(panel.classList.contains('large')));
  }
  function start(eye) {
    const door=layout.door.inside;
    const windows=[...(layout.windowGoals||[])].sort((a,b)=>dist(a,eye)-dist(b,eye));
    const windowSeat=windows.find(p=>dist(p,eye)>1)||windows[0];
    goals=[];
    const stop=[...(layout.stops||[])].filter(s=>dist(eye,s.at)>1.6)
      .sort((a,b)=>dist(eye,a.at)-dist(eye,b.at))[0];
    if(stop)goals.push(stop);
    if(windowSeat)goals.push({at:windowSeat,key:'light'});
    goals.push({at:door,key:'exit'});
    index=dist(eye,goals[0].at)<1?goals.length-1:0;
    label();
  }
  function draw(eye,yaw) {
    if(!layout)return;
    pose={eye,yaw};
    if(panel.hidden)return;
    if(!goals)start(eye);
    const target=goals[index];
    if(!prev||dist(prev,eye)>.001){
      trail=walk.routeTo(target.at,eye);prev=[...eye];
    }
    paint.drawImage(base,0,0,w,h);
    const distance=trail.slice(1).reduce((n,p,i)=>n+dist(p,i?trail[i]:eye),0);
    if(distance>.5){
      paint.beginPath();line(paint,[eye,...trail.slice(1)]);
      paint.setLineDash([4,8]);paint.lineWidth=3.4;paint.strokeStyle='#ffdf9ce6';paint.stroke();
      paint.setLineDash([]);
      if(target.key!=='exit')circle(paint,target.at,6,gold);
    }
    const theta=Math.PI-yaw*Math.PI/180;
    const aperture=Math.atan(Math.tan(55*Math.PI/360)*Math.max(1,stage.clientWidth/Math.max(1,stage.clientHeight)));
    const [x,y]=north(eye);
    paint.beginPath();paint.moveTo(x,y);paint.arc(x,y,49,theta-aperture,theta+aperture);paint.closePath();
    paint.fillStyle='#73efd27d';paint.fill();
    circle(paint,eye,10.2,'#0c2f2c');
    circle(paint,eye,8.1,mint);
    const remaining=!trail.length?'':distance<.5?words.here:distance.toFixed(1)+' m';
    if(range.textContent!==remaining)range.textContent=remaining;
  }
  function refresh(){
    if(pose)draw(pose.eye,pose.yaw);
  }
  function open(show) {
    panel.hidden=!show;
    toggle.setAttribute('aria-pressed',String(show));
    if(!show){panel.classList.remove('large');return}
    if(!north)drawFloor();
    if(goals)label();
    refresh();
  }
  toggle.onclick=()=>{if(layout)open(panel.hidden)};
  zoom.onclick=()=>{if(goals){panel.classList.toggle('large');label()}};
  destination.onclick=()=>{
    if(!goals)return;
    index=(index+1)%goals.length;
    prev=null;label();refresh();
  };
  addEventListener('keydown',e=>{
    if(!layout||e.code!=='KeyM'||e.metaKey||e.ctrlKey||e.altKey||e.repeat||
       e.target.closest?.('input, textarea, select, [contenteditable], dialog'))return;
    e.preventDefault();
    if(e.shiftKey&&!panel.hidden)destination.click();
    else toggle.click();
  });
  return {
    draw,
    sync(current,copy){
      const changed=layout!==current;
      const translated=words!==copy;
      words=copy;
      toggle.hidden=!current;
      if(translated){
        toggle.textContent=copy.map;toggle.title=copy.map+' · M';
        panel.setAttribute('aria-label',copy.map);
        for(const [key,node] of keys)node.textContent=copy[key];
      }
      if(changed){
        layout=current;
        goals=prev=pose=trail=north=null;
        range.textContent=text.textContent='';
        open(Boolean(layout));
      }else if(translated&&goals){label();refresh()}
    }
  };
}
