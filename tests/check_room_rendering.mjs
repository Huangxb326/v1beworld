// Smoke-test the actual mesh generators, independent of browser/GPU availability.
// node tests/check_room_rendering.mjs [archived-v14.html ...]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { context } from './walk_harness.mjs';

const paths=[];
function makeSurface(width,height){
  const brush=new Proxy({
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    createRadialGradient:()=>({addColorStop(){}}),
    beginPath(){paths.push([])},
    lineTo(x,y){paths.at(-1).push([x,y])}
  },{get:(object,k)=>object[k]??(()=>{})});
  return {width,height,getContext:()=>brush};
}
// Use the same isolated function as the main-thread renderer. Only trusted
// engine source from the checkout is evaluated, never code from a preview.
const source=['projection','models','firstPerson','roomLighting','roomIslands','roomVariations','roomFittings','interiorRendering']
  .map(name=>readFileSync(new URL('../assets/kit/'+name+'.js',import.meta.url),'utf8')).join('\n');
const env=new Function('makeSurface','self','CITY','hash','inside',
  source+'\nreturn {interiorBatches,roomHighlights,bakeRoomIrradiance};')(
    makeSurface,{PAGE_SEARCH:''},{},s=>[...s].reduce((h,c)=>(h*31+c.charCodeAt(0))>>>0,7),()=>true);
function rect(x,y,w,h){return [[x,y],[x+w,y],[x+w,y+h],[x,y+h]]}
const demo={id:'example',floor:4,ceiling:7,stage:'complete',outline:[rect(0,0,12,8)],
  triangles:[[[0,0],[12,0],[12,8]],[[0,0],[12,8],[0,8]]],
  partitions:[rect(8,0,.1,8)],interiorDoors:[],
  windows:[],door:{at:[1,0],normal:[0,-1],along:[1,0],offset:1,width:1,height:2.1,edge:0},
  fixtures:Array.from({length:10},(_,i)=>[1+i%5*2,1+Math.floor(i/5)*5]),
  furniture:[{kind:'bistro',ring:rect(2,2,1.68,1.56),height:.75},
    {kind:'lounge',ring:rect(5,3,2.7,1.9),height:.78},{kind:'shelf',ring:rect(10,4,1.45,.36),height:1.55}],
  finish:{trim:'#456769',wall:'#eedd99',furniture:'#a66745',floor:'#e2be99',accent:'#bd6922',
    ceiling:'#f5efde',pattern:'boards',wallPattern:'plaster',ceilingPattern:'beams'},
  design:{seed:914,theme:2,detail:'#d48b75',dado:'panels',use:'residence',items:['studio','reading','plinth']}};

function check(room){
  const frozen=JSON.stringify(room);
  for(const real of [true,false]){
    paths.length=0;
    const rig=real?{lights:[],feet:[]}:null;
    const batches=env.interiorBatches(room,real,rig);
    assert.ok(batches.length>=4);
    for(const batch of batches){
      assert.ok(batch.vertices.every(Number.isFinite),room.id+' contains a non-finite vertex');
      assert.equal(batch.vertices.length%27,0);
    }
    if(real){
      assert.equal(rig.lights.filter(x=>!x.low).length,room.fixtures.length);
      assert.ok(rig.lights.every(({p})=>p.every(Number.isFinite)&&p[2]>room.floor&&p[2]<room.ceiling));
      const near=env.roomHighlights(rig.lights,[3,2,5]);
      assert.ok(near.power.length<=8&&near.power.every(Number.isFinite));
      env.bakeRoomIrradiance(room,rig.lights,[0,0,12,8]);
    }
  }
  assert.equal(frozen,JSON.stringify(room));
}
for(const lamp of ['drum','lantern','globe','strip','dome','track']){
  demo.design.lamp=lamp;check(demo);
}
// Distinct roles must produce distinct geometry, in both renderers.
// Include full and partial approaches to the same room.
const activities=[
  ['cabinet',1.38,.40,.89,['recordPlayer','teaService','coffeeTray','printChest','flowerTable','mailSlots','bookConsole','linenChest']],
  ['bench',1.28,.41,.46,['slattedSeat','cushionSeat']],
  ['island',1.72,.94,1.4,['leafSeat','clothRail','folioStand','pinDesk','teaBooth','potteryBar','artPier']]
];
for(const [kind,w,d,height,tags] of activities){
  const geometry=new Set();
  for(const tag of tags){
    const test={...demo,furniture:[{kind,height,ring:rect(4,3,w,d)}],
      design:{...demo.design,items:[tag],inlay:rect(2,1,1.5,3)}};
    check(test);
    const batches=env.interiorBatches(test,false,null);
    const signature=batches.map(batch=>batch.vertices.length).join('-');
    const samples=batches.map(batch=>batch.vertices.reduce((sum,x,i)=>i%9<3?sum+x*(i%7+1):sum,0).toFixed(2));
    geometry.add(signature+'|'+samples.join(','));
  }
  assert.equal(geometry.size,tags.length,'duplicate or unhandled '+kind+' geometry');
}
paths.length=0;
env.bakeRoomIrradiance(demo,[{p:[7.3,4,6],low:true,strength:1}],[0,0,12,8]);
assert.equal(paths.length,1);
assert.ok(paths[0].length>=48&&paths[0].every(([x])=>x<=8.0001),'lamp leaks through partition');
let count=0;
const pairs={sameUse:0,sameFurniture:0,sameActivities:0,sameActivitiesAndSwatch:0};
const swatches=new Set(),uses=new Set();
function matches(counts,values){
  const key=JSON.stringify(values);
  const seen=counts.get(key)||0;
  counts.set(key,seen+1);
  return seen;
}
for(const path of process.argv.slice(2)){
  const src=readFileSync(path,'utf8');
  const data=key=>JSON.parse(src.split('id="'+key+'">')[1].split('</script>')[0]);
  if(!src.includes('id="roomDesignData"'))continue;
  // Compare only rooms on this street that share the same programme.
  // Keep multiplicities and ignore position, colour and order in the first two comparisons.
  const groups=new Map();
  for(const [id,design] of Object.entries(data('roomDesignData'))){
    const room=data('interior-'+id);
    assert.equal(design.items.length,room.furniture.length,id+' has stale dressing');
    const live=context.applyRoomDesign(room,design);
    check(live);count++;
    const {use,swatch}=design;
    const items=[...live.design.items].sort();
    swatches.add(swatch);uses.add(use);
    pairs.sameUse+=matches(groups,[use]);
    pairs.sameFurniture+=matches(groups,[use,'kind',room.furniture.map(p=>p.kind).sort()]);
    pairs.sameActivities+=matches(groups,[use,'role',items]);
    pairs.sameActivitiesAndSwatch+=matches(groups,[use,'role',items,swatch]);
  }
}
console.log('Checked six lamp shapes, partition occlusion and both styles for',count,'additional rooms.');
if(count)console.log('Uses',uses.size,'material families',swatches.size,'within-street pairs',pairs);
