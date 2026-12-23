import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const context = createContext({});
function load(name) {
  const file = new URL('../assets/gallery/'+name+'.js', import.meta.url);
  runInContext(readFileSync(file, 'utf8'), context, {filename:name});
}
load('lens');
load('sequence');
const {focusStrip} = context;
const request = {
  width:1366, height:844,
  camera:{x:0,y:0,z:0,yaw:0,pitch:35,zoom:2}
};
for (const [width,height] of [[1366,844],[390,798],[320,544],[1500,630]]) {
  const view = {...request,width,height};
  // A diagonal ridge should tilt the band the opposite way after reflection.
  const ridge = [[-32,-42,0],[30,40,0]];
  const rising = focusStrip(ridge,view);
  const falling = focusStrip(ridge.map(([x,y,z])=>[-x,y,z]),view);
  assert.ok(rising[2] > 0 && falling[2] < 0);
  assert.ok(rising[2] <= .58 && falling[2] >= -.58);
  const tower = focusStrip([[0,0,0],[0,0,90]],view);
  assert.equal(tower[2],0);
  assert.ok(tower[3] >= rising[3] && tower[3] <= .32);
  assert.ok(focusStrip(null,view).every(Number.isFinite));
  assert.ok(focusStrip([[1,1,1]],view).every(Number.isFinite));
}

const {filmProgram,cameraMove,titleView,compareFilm}=context;
const fit=shot=>shot?.camera??{...request.camera,zoom:.55};
const subject={view:'one',role:'subject',camera:request.camera,
  focus:[[-8,0,0], [9,14,17]],
  move:{kind:'orbit',seconds:5.7,turn:-6,tilt:1,zoom:.065,pan:0,lift:0}};
const contextShot={role:'setting',camera:{...request.camera,zoom:.94,yaw:-80},
  move:{kind:'reveal',seconds:4.5,turn:3.5,tilt:1.2,zoom:.09,pan:.03,lift:.028}};
const repeat={...subject,camera:{...request.camera,yaw:359}};
const states=[{id:'a'},{id:'b',leaves:'spring'},{id:'c',night:true,wet:true}];
const program=filmProgram([subject,repeat,contextShot],'a',states,fit);
assert.equal(program.map(e=>e.shot).join(','),'3,2,0,0');
assert.equal(program.at(-1).season,'c');
const explicit=filmProgram([subject,{...contextShot,view:'two'}],'a',[states[0]],fit);
assert.equal(explicit.map(e=>e.shot).join(','),'2,0,1');
assert.ok(!explicit.some(e=>e.kind==='reprise'));
for(const [width,height] of [[320,640],[568,320],[844,390],[768,860],[1300,780],[1980,805]]){
  const title=titleView(fit(null),width,height,[400,310]);
  assert.ok(title.zoom<=fit(null).zoom && title.zoom>0);
  if(height<=500){
    const scale=Math.min(width/302,height/202);
    assert.ok(title.y<0 && title.zoom*310*scale<=.61*height+.01);
    assert.ok(title.zoom*400*scale<=.535*width+.01);
  }
  const movement=shot=>[0,.02,.32,.5,.8,.96,1].map(
    t=>cameraMove(fit(shot),shot,width,height,t));
  for(const shot of [subject,contextShot,null]){
    const poses=movement(shot);
    assert.deepEqual(poses[0],poses[1]);
    assert.deepEqual(poses.at(-1),poses.at(-2));
    assert.notDeepEqual(poses[0],poses.at(-1));
    assert.ok(poses.every(p=>Object.values(p).every(Number.isFinite)));
    if(shot?.role==='setting')assert.ok(poses[0].zoom>poses.at(-1).zoom);
  }
}

const pixels=new Uint8ClampedArray(40*26*4);
for(let i=0;i<pixels.length;i+=4)pixels.set([60+i%167,83+i%85,102,255],i);
const speck=pixels.slice();speck.fill(255,0,28);
const leaves=pixels.slice();
for(let i=0;i<leaves.length;i+=32)leaves[i]+=80;
assert.equal(compareFilm(pixels,pixels).keep,false);
assert.equal(compareFilm(pixels,speck).keep,false);
assert.equal(compareFilm(pixels,leaves).keep,true);
assert.equal(compareFilm(pixels,new Uint8ClampedArray(pixels.length)).reason,'empty');
assert.equal(compareFilm(pixels,new Uint8ClampedArray(pixels.length).fill(255)).reason,'flat');
