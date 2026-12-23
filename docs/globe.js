// Orthographic locator. Coastline from Natural Earth via world-atlas@2.0.2/land-110m.json.
// Baked half-degree land spans (count, little-endian end points) keep file:// usable.
// All actual markers come from the centers of the catalog's published worlds.
function createWorldGlobe(all, smallCanvas, globe, onSelect) {
  'use strict';
  const clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
  const rad=Math.PI/180;
  const land=(()=>{
    const rows=atob("AAAAAAAAAAAAAAAAAAIZATYBBMMA6wAMAT4BBrkA6wABAQYBCgEuAQaxAOMA6wA8AUQBTQEGtADjAOoAOgE7AU8BDKkAsgC2AN8A5ABJAcUByQHKAc4BIQIsAgynALkAwgDcAOEAQwGLAZ0BxQHKASACLgIOqAC6ALsA2ADlAEMBfgGDAYYBjAGQAZ0BIgIwAg6VAJcArQC8AL4A0ADiAEIBfgGQASQCMAIzAjYCEIgAiwCXAJ8AowCnAKwAuAC6ANAA2wBBAX8BkAExAjoCEJsAoACjAKkAsQC0ALoA0ADWAEEBgQGOAZIBlgEwAjgCDoUAjACnAKwAuAC7AL0AzADZAEEBhQGMAZIBmAEKeAB/ALgAyQDdAEIBhAGLATQCOwIOdQB/AI0AjgCmALEAtQDMANsAPgHsAfEBMgI+AhJzAHoAgACFAIwAkACbAKUArQCyAMYAyADeAD8B4gHwASwCSgISfgCJAI0AlACbAKUArgC1AMEAxADxAEEB3QHpASECTAJ7AogCEn0AlACeAKQApwCsAK8AyADzAEEB2QHjARkCSwJ6AooCjAKSAhCFAIsAqACsALEAyAD1AEAB2AHgARUCRwJ9AoACkQKUAghuAHgA9gA+AdYB3QEVAkMCEnAAgACfAKAAqQCzALsAvADHAMgA+AA/AdMB2wELAkoCggKFAhpvAH8AgQCCAJMAlwCdAKUAqACxALYAuwC+AMUAxwDOAPkAOQHTAdoBCQJWAl4CaAKDAocCIG4AewB9AIMAhACIAIsAjQCQAJUAmwCeAJ8ApgCoAK4AtAC8AL0AxwD6ADsB0QHYAfIB+QH9Af8BCQJqAoAChAIcbQB5AHsAjwCQAJYAnQCnAKkArAC0AMcAyQDRAPoANwHRAdcB8gH6Af4B/wEDAggCCgJqAn8CkgIabQB3AHoAjwCQAJYAoACnAKkArAC0ANQA+QA7Ac8B1wHwAfgB/AH/AQACagJwAnECfwKUAhwAAAUALgAwAHEAdgB/AJcApwCuALQA2QD+ADUBNgE8AdIB2QHuAfgB+wEAAgECawJvApcCzgLQAhgpADMANAA4AHwAmQCnALAAtQDcAPsA/gAAATYBOAE8AZgBpAHUAdsB7QH5AfwBpgISJABAAGgAagCFAJwApwCxALoA4AD7ADMBlgGlAe4B+gH8AagCJCIATQBgAGsAbgBvAHIAdQB+AJ4AogCmAKkArwC9AMEAxQDGAM0A4QD7AAEBAgE5AY4BpgGnAakB4QHjAe4B+QH7AacCvALJAhwhAFMAWAB6AIAAgQCCAJsAoQCoAKsAswC9AMUAzwDiAAIBNgGMAa0B4QHqAfAB+QH8AbkCvQLOAiAAAAEAGwCCAIUAjQCTAJQAqwCzALQAtwC9AMYA0ADfAAEBMgGKAbMB0wHVAd0B3gHiAe0B8gH6Af4BuwK8AtACHAAABQAbAIMAjwCWAKMAqACrALgAvADEANQA4gD+AC0BhwG2AcABxAHOAdMB1gHwAfEB+wH9AdACGgAABwAfAIQAiACNAJAAnACfALgAuwDFAM4A0gDWAOcA/QAmAYUBuQHAAcYBygH6Af4B0AISAAAKACAAxQDOANEA1wDoAPwAJQGEAboBwAHDAcgB+QH8AdACEgAACgALABEAIwDDANUA7AD9ACQBgwG6AcEBxAHGAfgB/AHQAhoAABMAHAAhACQAvADUAOAA4wDsAP0AIQE5ATwBRgFLAYIBrAGyAbgBuwG/AcAB+AH5AdACEgIAEwAYALsA1ADgAOUA6gD+ABwBOAFLAYABlQGZAa4BuQHQAhYAAAEACAAPABoAugC8AMAAzADhAOcA6QD/ABgBPAFMAX8BkwGbAa4BuAHQAhYKAA8AGwAlACYAuQC8AMMAywDkAAABFwE5AUsBfgGTAZkBrgGxAbUBuQHPAhImALgAuwDFAMwAzQDVAOYAAAEXATwBSQF8AZIBlwGvAbIBzAIQJgCzALoAwADDAMgA2ADmAAEBFgE+AUUBegGQAZUBzQIQEwAXACMAswC9AL4A2ADgAOIA5wACARUBeAGOAZMBzgIOHgCwAMEAxADbAOIA5QDmAAMBEwF1AYwBkgHPAhQdAK4AwADCAMgAyQDMANEA0wDVAN8A4wAEARMBcwGLAZMBrgKxAskCEBwArQDIAMkAzADYAAUBEwFyAYsBkwGmAqcCrQKwAsUCDh0ArADMANkABgESAXIBigGTAaECpwKsAq8CwgISHQA4ADkAQABDAKsAzADdAAwBEgFyAYsBkwGfAqgCqQKuAr8CFhoAHQAfADcAOQBAAEYAqwDNAN0ADgERAXIBjQGVAZsBoQGeAqsCuAK7Ar0CEiQANgA4AD0ATgCrAM0A3QDlAOgAcwGNAaEBnAKqAq8CsQKyAhYkADQAOQA6AFEAqwDMAN0A5ADpAHMBfAF9AYwBlwGJAo4CkgKXAp4CqAKuAhQkACYAKQAtAC4ANQBTAK4AywDfAOQA6gBzAXoBfgGKAZcBgwKnAq0CEC0ANABWAK4AzQDrAF0BYQF1AXgBfwGJAZkBggKlAqwCEC0AMQA0ADcAXACvAM4A7ABcAWABfwGJAZkBgAKiAq0CFisALwAzADYAXQCvALIAswDPAO0AXAFkAXsBfQGAAYkBkwGWAZgBfgKhAq4CECkALQBeALYAzwDtAFwBYwF4AX0BgQGJAZIBfQKgAq4CECcAKwBgALkAzgDtAF0BYgF4AX4BgQGIAZIBewKfAq4CEiQAKgBgALwAzgDvAF0BZAF4AXwBfgGBAYIBhQGSAXoCnwKsAhAiACUAYQDBAMwA8QBeAWUBeQF8AX8BgQGTAXgCnwKrAhIfACIAYwDDAMkA9QBYAVwBXwFmAXkBfAGKAYwBkAF2Ap8CrAIQYwDDAMkA9gBWAVwBYgFnAXkBfgGAAYIBhwF6Ap8CqQIQXgBgAGUAwwDKAPYAVQFcAWIBaAF5AYEChQKGAqACqAIQXgBgAGYAxADKAPgAVQFcAV8BaAFyAYICgwKGAqACqAIOXwBgAGYAxADLAPkAVQFbAV8BawFxAYcCoAKlAgxoAMUAygD5AFUBWgFfAWsBcAGGAqECpQIOaADGAMoA9wBVAVcBXgFqAXABggKDAoYCoQKkAgxpAPQA9gD5AGABawFuAYEChAKHAqECogIKagDxAPUA+ABeAWYBawGBAoQChwIOaADkAOkA8AD1APcAXQFfAWABYQFrAYEChAKIAgxqAG4AbwDiAOcA6gD0APkAaAGBAoQCiAIObABvAHEA4ADqAOwA8wD9AGQBgQKEAoYChwKJAg5tAHEAcwDeAOEA6ADyAP0AYAFjAWUBgAKEAoYCDG8AcABzAN0A3wDmAPIA/gBfAYAChAKFAgxvAHIAcwDcAN0A5gDxAP4AYQF/AoQChQIMcADbANwA5gD5APoA/AD+AGMBfgKEAoYCDHAA6AD8AP4AZAGyAbQBzQHSAX0ChAKHAhBwAOcA6QDsAO4A7wBlAaUBqQGuAbQBygHSAXwChAKFAgpwAPAAZgGkAasBrgGzAckB0gF7Ag5wAOQA5wDuAGUBgQGDAaMBqQHHAc8BegKEAoUCEHAA4gDlAOoAZQGBAYYBogGrAa4BswHGAc8BeQKDAoYCEnAA3wDkAOcAZQF5AXoBgQGGAaEBtQHGAc0BeAKDAocCigKLAhBwANwA5ADmAGUBeAF9AYIBhwGhAbcBxwHOAXcCgwKLAhJvANsAVgFwAXMBdQF9AYMBigGgAbgBxwHPAXACcQJ1AoECiwIQbwDaAFYBbgF6AXsBfQGEAYwBoAG7AccB0QFvAoACiAISbwDaAFYBbgF5AXsBfwGFAY4BoAG7AcgB0QFuAoACgwKFAocCFHAA3ABWAW4BeQF7AYABiAGPAaABqQGwAbsByQHRAdIB1AFsAoACggIQcADXAFYBbAGCAYkBjwGiAacBsgG6AcoB1QFrAoECgwIWbwDWAFYBaQF4AXsBhAGLAY8BmAGcAZ8BogHLAdIB0wHUAVoCXAJrAoACgwIWbwDUAFYBaAF5AXwBhgGJAYwBjQGPAZUBlgGZAZ4BzQHSAVgCXAJpAoAChAIUcADUAFYBaAF5AXsBhwGJAZABlgGdAcsB0wFXAlsCXwJhAmcCgAKEAhZwANEA0gDTAFUBaAF5AXsBiAGKAZEBlwGdAcsB0gFWAlsCXQJjAmcCgAKEAhBxANIAVQFoAYgBiQGRAZYBnQHKAdQBUwJiAmgCfwKDAhJyAM8A0ADSAFYBZwGHAYkBkgGYAZ0BygHUAVQCYgJpAn8CggIWcwDPANAA0QBWAWcBgQGHAZMBlgGXAZgBngHKAdQBVgJZAloCZAJqAn0CggIWcwDPAFYBZQF6AXwBgwGHAZMBlgGfAc0B1AFXAlgCXQJlAmsCeQJ6AnwCggIUdADQAFsBZAFuAXIBcwF+AZQBlgGfAa0BrgHQAdEBWwJkAmsCeQKCAhB0ANAAXAFeAWkBfQGjAaUBqQGsAbABWgJlAmsCeAKBAgx1ANAAXAFeAWYBfgGwAVgCZQJrAngCgQIQdgDQAFwBYgFkAX4BlwGdAaoBrAGwAVcCZQJqAnECgQIMdwDPAFsBfQGpAasBsAFXAmUCaAJwAn4CDHkAzQBaAXwBrwFZAm4CcgJ0AnUCdgJ6Agx7AMsAWQF+Aa8BWQJtAm4CcQJ1AncCeAIKfQDKAFcBfgGuAVkCawJwAnECcwIKfgDIAFYBgwGSAZQBrgFaAmsCcAIKfgDHAFUBhwGQAZYBrgFbAm0CbwIMfgCCAIMAxgBVAYcBkAGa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"),grid=new Uint8Array(720*360);
    let off=0;
    const read=()=>rows.charCodeAt(off++)+256*rows.charCodeAt(off++);
    for(let row=0;row<360;row++){
      const count=rows.charCodeAt(off++);
      for(let i=0;i<count;i+=2)grid.fill(1,row*720+read(),row*720+read())
    }
    return grid
  })();
  function continents(ctx,d,angle,lon,r){
    const k=Math.min(380,d),img=document.createElement("canvas");
    img.width=k;img.height=k;
    const t=img.getContext("2d"),geo=t.createImageData(k,k),pixels=geo.data;
    const sin=Math.sin(angle),cos=Math.cos(angle),factor=100/(k*r);
    for(let y=0;y<k;y++){
      const y1=(k/2-y-.5)*factor,y2=y1*y1;
      for(let x=0;x<k;x++){
        const x1=(x+.5-k/2)*factor,z2=1-y2-x1*x1;
        if(z2<=.001)continue;
        const z=Math.sqrt(z2),latitude=Math.asin(z*sin+y1*cos)/rad,longitude=lon+Math.atan2(x1,z*cos-y1*sin)/rad;
        const c=(Math.floor((longitude+180)*2)%720+720)%720;
        if(!land[Math.floor((90-latitude)*2)*720+c])continue;
        const ix=(k*y+x)*4;
        pixels[ix]=210;pixels[ix+1]=112;pixels[ix+2]=52;pixels[ix+3]=Math.round(100+25*z+22*x1-15*y1)
      }
    }
    t.putImageData(geo,0,0);ctx.drawImage(img,-50,-50,100,100)
  }
  const rate=()=>clamp(window.devicePixelRatio||1,1.5,2);
  function fitCanvas(canvas,w,h){
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    const ctx=canvas.getContext("2d");ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);return ctx
  }
  const defaultAccent = '#f5a66f';
  function earth(canvas,lon,lat,index,small){
    const d=Math.round(canvas.clientWidth*rate());
    if(d<3)return [];
    const ctx=fitCanvas(canvas,d,d),r=small?42:44.7;
    ctx.setTransform(d/100,0,0,d/100,d/2,d/2);
    const a=lat*rad;
    const project=(x,y)=>{
      const dl=(x-lon)*rad,phi=y*rad,c=Math.cos(phi),s=Math.sin(phi),k=c*Math.cos(dl);
      return [r*c*Math.sin(dl),r*(k*Math.sin(a)-s*Math.cos(a)),k*Math.cos(a)+s*Math.sin(a)]
    };
    function dot(x,y,radius,color,edge,ink=1){
      ctx.beginPath();ctx.arc(x,y,radius,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();
      if(edge){ctx.strokeStyle=edge;ctx.lineWidth=ink;ctx.stroke()}
    }
    const shine=ctx.createRadialGradient(-17,-22,0,0,0,53);
    shine.addColorStop(0,"#fff6d9");shine.addColorStop(.68,"#ffdda8");
    // Styles can arrive after the first paint. Let Canvas validate the
    // current theme color without interrupting the scene preview.
    let accent = getComputedStyle(document.documentElement).getPropertyValue('--peach').trim() || defaultAccent;
    try {
      shine.addColorStop(1,accent);
    } catch (error) {
      if (error.name !== 'SyntaxError') throw error;
      accent = defaultAccent;
      shine.addColorStop(1,accent);
    }
    dot(0,0,r,shine,"#3b302b",small?3:1.2);
    ctx.save();
    ctx.clip();continents(ctx,d,a,lon,r);ctx.beginPath();
    function arc(get){
      let on=false;
      for(let t=-180;t<=180;t+=3){
        const [x,y,z]=get(t);
        if(z>0){if(on)ctx.lineTo(x,y);else ctx.moveTo(x,y)}
        on=z>0
      }
    }
    for(let n=-180;n<180;n+=small?40:20)arc(t=>project(n,t/2));
    for(let n=-80;n<=80;n+=small?40:20)arc(t=>project(t,n));
    ctx.strokeStyle=small?"#96592f64":"#aa683874";ctx.lineWidth=small?.85:.29;ctx.stroke();
    const pts=[];
    all.forEach((item,i)=>{
      if(!item.center)return;
      const [x,y,z]=project(...item.center);
      if(z<0)return;
      pts.push({x,y,i});
      if(i!==index)dot(x,y,small?1.48:.89,small?"#65391ccc":"#502e19d9")
    });
    ctx.restore();
    const current=pts.find(t=>t.i===index);
    if(current){
      const {x,y}=current;
      dot(x,y,small?8:3.6,accent,"#3b302b",small?2.8:.9);
      dot(x,y,small?3.2:1.45,"#fffef5")
    }
    ctx.beginPath();ctx.arc(0,0,r-3.6,3.74,4.4);ctx.strokeStyle="#fffaf1c4";ctx.lineCap="round";ctx.lineWidth=small?2.9:1.2;ctx.stroke();
    if(small){
      ctx.beginPath();ctx.ellipse(0,0,50,16,-.37,-.22,Math.PI+.19);ctx.strokeStyle="#3b302b";ctx.lineWidth=2.25;ctx.stroke()
    }
    return pts
  }
  let selected, candidate, lon, lat, pins = [], drag, pending;
  function draw() {
    pending = 0;
    if (globe.clientWidth && candidate) pins = earth(globe, lon, lat, all.indexOf(candidate), false);
  }
  function locate(world, center = true) {
    candidate = world;
    if (center) {
      const [x, y] = world.center;
      lon = x - 10;
      lat = y;
    }
    draw();
  }
  function badge(world) {
    selected = world;
    if (!world?.center) return;
    earth(smallCanvas, world.center[0] - 18, world.center[1] - 8, all.indexOf(world), true);
  }
  new ResizeObserver(() => badge(selected)).observe(smallCanvas);
  new ResizeObserver(draw).observe(globe);
  globe.addEventListener('pointerdown', e => {
    if (drag || e.button !== 0) return;
    globe.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, lon, lat };
  });
  globe.addEventListener('pointermove', e => {
    if (e.pointerId !== drag?.id) return;
    const k = 150 / globe.clientWidth;
    lon = drag.lon - (e.clientX - drag.x) * k;
    lat = clamp(drag.lat + (e.clientY - drag.y) * k, -84, 84);
    if (!pending) pending = requestAnimationFrame(draw);
  });
  globe.addEventListener('pointerup', e => {
    if (e.pointerId !== drag?.id) return;
    const tap = Math.hypot(drag.x - e.clientX, drag.y - e.clientY) < 5;
    drag = null;
    const rect = globe.getBoundingClientRect();
    const x = tap ? 100 * (e.clientX - rect.left) / rect.width - 50 : 0;
    const y = tap ? 100 * (e.clientY - rect.top) / rect.height - 50 : 0;
    draw();
    const nearest = pins.map(p => ({ i: p.i, d: Math.hypot(p.x-x, p.y-y) }))
      .sort((a,b) => a.d - b.d)[0];
    if (nearest && nearest.d < (tap ? 7 : 29)) onSelect(all[nearest.i], false);
  });
  globe.addEventListener('lostpointercapture', () => { drag = null; });
  return { badge, locate };
}
