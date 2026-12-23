#!/usr/bin/env node
// Screenshot a built VibeWorld scene in headless Chrome, to check it without opening a browser.
//   node render.mjs vibeworld-place.html --out shots/ [--style realistic,illustration] [--season winter] [--view iso,bird] [--size 1440x900] [--zoom 3]
// Writes one PNG per view (and per season if you give several, comma separated) and prints any page errors.
// Needs Google Chrome or Chromium (set CHROME=/path/to/chrome if it is somewhere unusual). Node 18+ (built-in WebSocket
// from Node 22; on older Node it falls back to the "ws" package if installed).
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const args = process.argv.slice(2), file = args.find(a => !a.startsWith('--') && /\.html?$/.test(a));
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };
if (!file) { console.log('usage: node render.mjs page.html --out shots/ [--style realistic,illustration] [--season id,id] [--view id,id] [--size WxH] [--zoom k]'); process.exit(1); }
const out = opt('out') || 'shots', [W, H] = (opt('size') || '1440x900').split('x').map(Number);
const seasons = (opt('season') || '').split(',').filter(Boolean), views = (opt('view') || 'iso').split(',');
const styles = (opt('style') || '').split(',').filter(Boolean);
if (styles.some(style => !['realistic', 'illustration'].includes(style))) {
  console.error('--style must be realistic or illustration'); process.exit(1);
}
const zoom = opt('zoom') ? +opt('zoom') : null;
fs.mkdirSync(out, { recursive: true });
const candidates = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
  'C:/Program Files/Google/Chrome/Application/chrome.exe'].filter(Boolean);
const chromePath = candidates.find(p => { try { return fs.statSync(p).isFile(); } catch { return false; } });
if (!chromePath) { console.log('No Chrome found. Set CHROME=/path/to/chrome, or open the page in a browser to check it.'); process.exit(2); }
const port = 9300 + Math.floor(Math.random() * 400), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-'));
const chrome = spawn(chromePath, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', '--hide-scrollbars', `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let WS = globalThis.WebSocket; if (!WS) { try { WS = (await import('ws')).default; } catch { console.log('Node 22+ needed (or npm i ws).'); process.exit(2); } }
let ws; for (let i = 0; i < 100 && !ws; i++) { await sleep(150); try { const t = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page'); if (t) ws = new WS(t.webSocketDebuggerUrl); } catch {} }
if (!ws) { console.log('Chrome did not start.'); chrome.kill(); process.exit(2); }
await new Promise(r => ws.addEventListener ? ws.addEventListener('open', r, { once: true }) : ws.on('open', r));
let id = 0; const pend = new Map(), errors = [];
const onMsg = e => { const m = JSON.parse(e.data ?? e); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errors.push(m.params.args.map(a => a.value ?? a.description).join(' ')); };
ws.addEventListener ? ws.addEventListener('message', onMsg) : ws.on('message', onMsg);
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expression => {
  const {result, error} = await send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
  if (error || result?.exceptionDetails) {
    throw new Error(error?.message || result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  }
  return result.result.value;
};
async function waitUntil(expression, description) {
  for (let i = 0; i < 360; i++) {
    if (await ev(expression)) return;
    await sleep(250);
  }
  throw new Error('Timed out waiting for ' + description);
}
const shots = [];
try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: W, height: H, deviceScaleFactor: 1, mobile: W < 700});
  await send('Page.navigate', {url: pathToFileURL(path.resolve(file)).href});
  await waitUntil("typeof shown==='number' && shown>0 && document.getElementById('loading')?.hidden", 'the scene');
  await ev("if(typeof cinema!=='undefined' && cinema?.active)cinema.leave();true");
  for (const style of styles.length ? styles : [null]) {
    if (style) {
      await ev(`(() => {
        const want = ${JSON.stringify(style)};
        if (realisticStyle === (want === 'realistic')) return;
        const button = document.querySelector('#renderStyle button[data-style="'+want+'"]') ||
          (typeof styleToggle === 'undefined' ? null : styleToggle);
        if (!button || button.disabled || !button.getClientRects().length) throw new Error('Unavailable rendering style: '+want);
        button.click();
      })()`);
    }
    for (const season of seasons.length ? seasons : [null]) {
      if (season) await ev(`selectSeason(${JSON.stringify(season)})`);
      for (const view of views) {
        const before = await ev('shown');
        await ev(`setView(${JSON.stringify(view)});camera={...goal}${zoom ? `;goal.zoom=camera.zoom=iso.zoom*${zoom}` : ''};redraw()`);
        await waitUntil(`shown>${before} && document.getElementById('loading').hidden${style ? ' && realisticStyle === '+(style === 'realistic') : ''}`, 'view '+view);
        // Wait for the scene's actual photographs on the new atlas. Legacy
        // pages have no gallery, and landscape pages have no indoor cards.
        await waitUntil(`[...document.querySelectorAll('#roomCards img, #views .frame-card img')].every(
          img=>img.complete && img.naturalWidth>0 && img.naturalHeight>0)`, 'gallery photographs');
        const shot = await send('Page.captureScreenshot', {format: 'png'});
        if (!shot.result?.data) throw new Error(shot.error?.message || 'Screenshot unavailable');
        const tokens = [path.basename(file, '.html'), style, season, view, zoom && 'x'+zoom].filter(Boolean);
        const name = path.join(out, tokens.join('-')+'.png');
        fs.writeFileSync(name, Buffer.from(shot.result.data, 'base64')); shots.push(name);
      }
    }
  }
} catch (e) {
  errors.push(e.message);
}
console.log('Saved', shots.join(', '));
if (errors.length) { console.log('Page errors:'); for (const e of [...new Set(errors)].slice(0, 12)) console.log('  ' + String(e).slice(0, 400)); }
chrome.kill(); await sleep(400); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
process.exit(errors.length ? 1 : 0);
