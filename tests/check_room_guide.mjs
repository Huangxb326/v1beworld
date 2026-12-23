// Test the guide with a moving player and a delayed presentation frame.
// The native WebKit test checks the corresponding pixels in the actual page.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
const file=name=>readFileSync(new URL('../assets/gallery/'+name,import.meta.url),'utf8');
const labels=JSON.parse(file('roomLabels.json')),commands=[];
function element(tag){
  const classes=new Set(),attrs=new Map(),children=[];
  return {
    tag,attrs,children,
    appendChild(child){children.push(child);return child},
    setAttribute(name,value){attrs.set(name,value)},
    classList:{
      toggle(c){if(classes.has(c))classes.delete(c);else classes.add(c)},
      remove(c){classes.delete(c)},contains(c){return classes.has(c)}
    },
    getContext(){
      return new Proxy({},{get:(ctx,op)=>(...args)=>commands.push([op,...args])});
    },
    click(){if(!this.disabled)this.onclick()}
  };
}
let keyboard;
const env=createContext({
  document:{createElement:element},addEventListener:(name,listener)=>{if(name==='keydown')keyboard=listener}
});
runInContext(file('roomGuide.js'),env);
const stage=Object.assign(element('section'),{clientWidth:800,clientHeight:600});
const controls=element('div'),calls=[];
const walker={player:{p:[6,1]},routeTo(target,from){calls.push({target,from});return [from,target]}};
const guide=env.createRoomGuide(stage,controls,walker);
const [toggle]=controls.children,[map]=stage.children,[zoom,legend,destination]=map.children;
const [label,distance]=destination.children;
const key=options=>keyboard({target:{},preventDefault(){},code:'KeyM',...options});
const room={outline:[[[0,0],[12,0],[12,8],[0,8]]],door:{inside:[6,1],at:[6,0]},
  stops:[{key:'lounge',at:[9,5]}],windowGoals:[[1,4],[11,4]]};
guide.sync(null,labels.en);
assert.ok(toggle.hidden&&map.hidden);
guide.sync(room,labels.en);
assert.ok(!map.hidden&&!toggle.hidden);
assert.equal(calls.length,0,'wait for the first presented frame');
guide.draw([10,3],180);
assert.deepEqual(calls.at(-1).from,[10,3]);
assert.equal(calls.at(-1).target,room.stops[0].at);
assert.equal(distance.textContent,'2.2 m');
assert.equal(label.textContent,labels.en.lounge);
const arc=()=>commands.filter(a=>a[0]==='arc'&&a[3]===49).at(-1);
const facing=()=>.5*(arc()[4]+arc()[5]);
assert.ok(Math.abs(facing())<1e-6,'facing east');
guide.draw([10,3],90);
assert.ok(Math.abs(facing()-Math.PI/2)<1e-6,'facing south');
assert.equal(calls.length,1,'rotation alone does not replan');
zoom.click();assert.equal(zoom.attrs.get('aria-expanded'),'true');
key({shiftKey:true});assert.equal(calls.at(-1).target,room.windowGoals[1]);
guide.sync(room,labels['zh-Hans']);
assert.equal(label.textContent,'窗边');assert.equal(legend.children[1].textContent,'门口');
destination.click();assert.equal(calls.at(-1).target,room.door.inside);
guide.draw(room.door.inside,0);assert.equal(distance.textContent,'已到达');
key({metaKey:true});key({repeat:true});assert.ok(!map.hidden);
key();assert.ok(map.hidden);
guide.draw([4,5],0);
guide.sync(room,labels.en);
assert.ok(map.hidden,'language changes respect manual hiding');
key();assert.ok(!map.hidden);assert.deepEqual(calls.at(-1).from,[4,5]);
assert.equal(zoom.attrs.get('aria-expanded'),'false');
guide.sync(undefined,labels.en);assert.ok(map.hidden&&toggle.hidden);
guide.sync({...room,windowGoals:[],stops:[]},labels.en);
guide.draw([2,6],45);
assert.equal(label.textContent,'Door');
assert.ok(!map.hidden&&destination.disabled);
console.log('Passed automatic minimap, pose, heading, language, goal and exit checks.');
