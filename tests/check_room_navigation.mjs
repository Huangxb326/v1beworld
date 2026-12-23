// node tests/check_room_navigation.mjs [scene.html ...]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { context, key, listeners } from './walk_harness.mjs';

const {indoorNavigation, createCityWalk}=context;
const box=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
const square=box(-6,-6,12,12);
const hole=box(-.8,-1.5,1.6,3);
const near=(a,b,eps=.001)=>assert.ok(Math.abs(a-b)<eps,a+' != '+b);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function verify(nav,from,to){
  const path=nav.route(from,to);
  assert.ok(path.length>=2,'no path');
  near(distance(path[0],from),0);near(distance(path.at(-1),to),0);
  for(let i=1;i<path.length;i++){
    assert.ok(nav.canWalk(...path[i],...path[i-1]),'guide crosses a wall');
  }
  return path.length;
}
for(const ring of [hole,[...hole].reverse()]){
  const nav=indoorNavigation({walkable:[square,ring]});
  assert.ok(!nav.canWalk(2,0,-2,0));
  assert.ok(!nav.route([-2,0],[0,0]).length);
  assert.equal(verify(nav,[-2,0],[2,0]),4);
  assert.equal(verify(nav,[-2,2],[2,0]),3);
  assert.equal(verify(nav,[-2,-2],[2,-2]),2);
  assert.ok(nav.move(-1,0,3,.2)[0]<-.799);
}
const bevel=indoorNavigation({walkable:[[[-3,-3],[3,-3],[-3,3]]]});
const front=bevel.move(-.4,-.4,.9,.9);
near(front[0],front[1]);near(front[0],0);
const side=bevel.move(-.4,-.4,1.2,0);
near(side[0],.6);near(side[1],-.6);
const thin=indoorNavigation({walkable:[square,box(-.015,-.1,.004,.2)]});
assert.ok(!thin.canWalk(.035,0,-.035,0));
assert.ok(thin.move(-.035,0,.07,0)[0]<-.015);
const scene={meta:{size:16},walk:[[square]]},room={floor:5,walkable:[square]};
const media={matches:false};
context.matchMedia=()=>media;
const pad=['up','right'].map(direction=>({dataset:{direction},setPointerCapture(){}}));
const controls={querySelectorAll:()=>pad,contains:p=>pad.includes(p)};
const walk=createCityWalk({textContent:JSON.stringify(scene)},{setAttribute(){}},controls,()=>{});
function trial(fps,diagonal=false,sprint=false){
  walk.relocate([0,0],[1,0],room);
  key('keydown','KeyW');
  if(diagonal)key('keydown','KeyD');
  if(sprint)key('keydown','ShiftLeft');
  for(let i=0;i<fps;i++)walk.step(1/fps,180);
  const d=walk.player.walked;
  near(distance([0,0],walk.player.p),d);
  for(const code of ['KeyW','KeyD','ShiftLeft'])key('keyup',code);
  for(let i=0;i<fps;i++)walk.step(1/fps,180);
  return [d,walk.player.walked];
}
const [held,settled]=trial(60);
assert.ok(held>1.30&&held<1.34&&settled-held<.08&&settled-held>.07);
for(const fps of [10,20,30,90,144]){
  const [a,b]=trial(fps,true);
  near(a,held);near(b,settled);
}
near(trial(90,false,true)[0]/held,2.45/1.47);
media.matches=true;
for(const d of trial(60))near(d,1.47);
walk.relocate([0,0],[1,0],room);
const finger={button:0,pointerId:5,preventDefault(){}};
pad[0].onpointerdown(finger);walk.step(.2,180);
context.document.elementFromPoint=()=>({closest:()=>pad[1]});
pad[0].onpointermove(finger);walk.step(.2,180);
pad[0].onpointercancel(finger);walk.step(.2,180);
near(walk.player.p[0],.294);near(walk.player.p[1],-.294);
media.matches=false;
key('keydown','KeyW');walk.step(.14,132);
const stop=walk.player.walked;
for(const f of listeners.get('blur'))f();
walk.step(.1,132);near(stop,walk.player.walked);
walk.exit();
assert.equal(walk.routeTo([0,1]).length,0);

// Repeat the same input with the same motion model at each old and new
// photograph. Short walks are diagnostic only. A very small floor is valid.
const probes={original:[],current:[],door:[]};
function probe(layout,nav,photo,turn){
  walk.relocate(photo.at,[1,0],layout);
  key('keydown','KeyW');
  for(let frame=0;frame<52;frame++){
    if(frame===38)key('keyup','KeyW');
    const from=walk.player.p;
    const yaw=photo.yaw+turn*Math.min(1,Math.max(0,(frame-20)/8));
    walk.step(1/30,yaw);
    const to=walk.player.p;
    assert.ok(distance(from,to)<=1.47/30+1e-6,'unexpected step length');
    assert.ok(nav.canWalk(...to,...from),'walk leaves the buffered floor');
  }
  const walked=walk.player.walked;
  walk.exit();
  return walked;
}
let count=0,routes=0,longest=0;
for(const file of process.argv.slice(2)){
  const html=readFileSync(file,'utf8');
  const read=k=>JSON.parse(html.split('id="'+k+'">')[1].split('</script>')[0]);
  if(!html.includes('id="interiorIndex"'))continue;
  const original=read('roomGalleryData');
  const designs=html.includes('id="roomDesignData"')?read('roomDesignData'):{};
  const revised=html.includes('id="roomTourData"');
  const photos=revised?read('roomTourData'):original;
  for(const {id} of read('interiorIndex')){
    const layout=context.applyRoomDesign(read('interior-'+id),designs[id]),nav=indoorNavigation(layout);
    const door=layout.door.inside;
    const photo=photos.find(r=>r.id===id),eye=photo?.at;
    const heading=layout.door.heading||layout.door.normal.map(n=>-n);
    const entrance={at:door,yaw:Math.atan2(-heading[1],-heading[0])*180/Math.PI};
    for(const turn of [-46,0,46])probes.door.push(probe(layout,nav,entrance,turn));
    if(eye){
      try{
        for(const turn of [-46,0,46]){
          probes.current.push(probe(layout,nav,photo,turn));
          if(revised)probes.original.push(probe(layout,nav,original.find(r=>r.id===id),turn));
        }
      }catch(e){console.error(file,id);throw e}
    }
    const window=[...layout.windowGoals].sort((a,b)=>distance(b,door)-distance(a,door))[0];
    for(const [from,to] of [[eye,door],[eye||door,window],...(layout.stops||[]).map(s=>[s.at,door])]){
      if(!from||!to)continue;
      try{longest=Math.max(longest,verify(nav,from,to));routes++}
      catch(e){console.error(file,id,from,to);throw e}
    }
    count++;
  }
}
console.log('Passed motion, diagonal walls, doorway, input and route checks.',{count,routes,longest});
for(const [name,walks] of Object.entries(probes)){
  if(!walks.length)continue;
  console.log(name,'walks',walks.length,'under 1 metre',walks.filter(d=>d<1).length,
    'minimum',Math.min(...walks).toFixed(3));
}
