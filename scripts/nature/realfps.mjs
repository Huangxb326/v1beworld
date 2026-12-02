// node realfps.mjs <url> [w h dpr] : frames per second the page itself shows in its opening (Cinematic) view
import { spawn } from 'node:child_process';
const [url,w='1440',h='900',dpr='2']=process.argv.slice(2), DBG=9100+Math.floor(Math.random()*300), sleep=ms=>new Promise(r=>setTimeout(r,ms));
import fs from 'node:fs';
const chromePath=[process.env.CHROME,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Chromium.app/Contents/MacOS/Chromium','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].filter(Boolean).find(p=>{try{return fs.statSync(p).isFile()}catch{return false}});
if(!chromePath){console.log('No Chrome found. Set CHROME=/path/to/chrome.');process.exit(2)}
const chrome=spawn(chromePath,['--headless=new',`--remote-debugging-port=${DBG}`,`--user-data-dir=/tmp/.rf-${DBG}`,`--window-size=${w},${h}`,`--force-device-scale-factor=${dpr}`,'about:blank'],{stdio:'ignore'});
let ws;for(let i=0;i<80&&!ws;i++){await sleep(200);try{const t=(await (await fetch(`http://127.0.0.1:${DBG}/json/list`)).json()).find(t=>t.type==='page');if(t)ws=new WebSocket(t.webSocketDebuggerUrl)}catch{}}
await new Promise(r=>ws.addEventListener('open',r,{once:true}));let id=0;const pend=new Map();
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id)}});
const send=(method,params={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method,params}))});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,awaitPromise:true,returnByValue:true});return r.result?.result?.value??JSON.stringify(r.result?.exceptionDetails||'').slice(0,300)};
await send('Page.navigate',{url});
for(let i=0;i<120;i++){await sleep(500);if(await ev("typeof shown!=='undefined'&&shown>0"))break}
await ev("try{localStorage.setItem('pc-skill-shown','1')}catch(e){};document.querySelectorAll('dialog[open]').forEach(d=>d.close());1");
await sleep(9000);
console.log(url.replace(/^https?:\/\/[^/]+/,'').slice(0,46).padEnd(46),await ev(`(async()=>{const s0=shown,t0=performance.now();await new Promise(r=>setTimeout(r,7000));
 return ((shown-s0)/((performance.now()-t0)/1000)).toFixed(1)+' fps  '+canvas.width+'x'+canvas.height+'  workers '+workers.length+'  '+document.getElementById('viewName').textContent})()`));
chrome.kill();await sleep(400);try{(await import('node:fs')).rmSync(`/tmp/.rf-${DBG}`,{recursive:true,force:true})}catch{}   // leave no browser profile behind
process.exit(0);
