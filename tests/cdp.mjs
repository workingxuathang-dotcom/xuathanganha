// Shared browser-test helper: headless Chrome over CDP (Node's global WebSocket), the app in ../web, a fake `db`.
// No npm deps. Each *.test.mjs: `const app = await openApp({ fake })`, then ok(...) checks, then `await done()`.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const INDEX = pathToFileURL(path.join(import.meta.dirname, '..', 'web', 'index.html')).href;
const CALL_TIMEOUT = 30000;
export const NOW = '2026-12-14T09:00:00+07:00';
export const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- results ----------
let passed = 0, failed = 0;
const apps = new Set();
export function ok(name, cond, extra) {
  if (cond) passed++; else failed++;
  if (!cond || process.env.VERBOSE) console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined && !cond ? '  ' + JSON.stringify(extra) : ''));
}
export async function done() {
  for (const a of [...apps]) await a.close();
  console.log(`${passed} passed, ${failed} failed`);
  if (failed || !passed) process.exitCode = 1;
}
// A thrown error (CDP timeout, waitFor timeout) ends the script: never leave Chrome or its profile behind.
process.on('exit', () => { for (const a of apps) a.killSync(); });

// ---------- page-side code ----------
// Frozen clock: Date starts at `now` and keeps running, so timers and debounces still work.
const clockScript = now => `(() => { const R = Date, off = R.parse(${JSON.stringify(now)}) - R.now();
  function D(...a) { if (!new.target) return new R(R.now() + off).toString(); return a.length ? new R(...a) : new R(R.now() + off); }
  D.prototype = R.prototype; D.now = () => R.now() + off; D.parse = R.parse; D.UTC = R.UTC;
  globalThis.Date = D; })();`;

// Fake supabase client. A query is a Proxy that records every chained call in q.ops; awaiting it runs:
//   writes (insert/upsert/update/delete): recorded in window.writes (inserts also in window.inserts), then
//     window.onWrite(q) if a test defines it and it returns a result, else the default below;
//   everything else: window.handle(q), defined by each test.
// cfg.delay (ms or q => ms) delays the answer. window.__idle() resolves when no query is in flight.
const FAKE_BASE = `(()=>{window.inserts=[];window.writes=[];window.qlog=[];window.store={};window.__inflight=0;window.cfg={};
window.confirmCalls=0;window.confirm=m=>{confirmCalls++;window.lastConfirm=m;return true};
window.__copied=null;window.addEventListener('copy',e=>{__copied=e.clipboardData.getData('text/plain')});
const WR=['insert','upsert','update','delete'], clone=v=>v===undefined?v:JSON.parse(JSON.stringify(v));
window.fakeWrite=function(q,w){const [op,arg,opt={}]=w,sel=q.ops.some(o=>o[0]==='select');
  if(op==='update'||op==='delete'){const e=q.ops.find(o=>o[0]==='eq'&&o[1]==='id');return{data:sel?(e?[{id:e[2]}]:[]):null,error:null};}
  const rows=[].concat(clone(arg)),tbl=store[q.t]=store[q.t]||[],key=op==='upsert'&&opt.onConflict;let out=rows;
  if(key){out=[];for(const r of rows){const i=tbl.findIndex(x=>x[key]===r[key]);
    if(i<0){tbl.push(r);out.push(r);}else if(!opt.ignoreDuplicates){tbl[i]={...tbl[i],...r};out.push(tbl[i]);}}}
  else tbl.push(...rows);
  return{data:sel?clone(out):null,error:null};};
function run(q){qlog.push(q.t+':'+q.ops.map(o=>o[0]).join(','));const w=q.ops.find(o=>WR.includes(o[0]));
  if(w){writes.push({t:q.t,op:w[0],payload:clone(w[1]),opts:clone(w[2]),ops:clone(q.ops.filter(o=>o!==w))});
    if(w[0]==='insert')inserts.push({t:q.t,payload:clone(w[1])});
    const r=window.onWrite&&onWrite(q);return r!==undefined?r:fakeWrite(q,w);}
  return handle(q);}
function mk(q){const b=new Proxy({},{get(_,k){if(k==='then')return(res,rej)=>{__inflight++;const d=typeof cfg.delay==='function'?cfg.delay(q):cfg.delay;
  return new Promise(r=>setTimeout(r,d||0)).then(()=>run(q)).finally(()=>__inflight--).then(res,rej);};
  return(...a)=>{q.ops.push([k,...a]);return b}}});return b}
window.db={from:t=>mk({t,ops:[]}),rpc:(f,a,o)=>mk({t:'rpc:'+f,args:a,opts:o,ops:[]}),auth:{signOut(){}}};
window.handle=q=>({data:[],error:null,count:0});
window.__idle=()=>new Promise(res=>{const chk=()=>__inflight?setTimeout(chk,5):requestAnimationFrame(()=>requestAnimationFrame(()=>__inflight?setTimeout(chk,5):res(true)));chk();});
window.paste=(sel,text)=>{const el=typeof sel==='string'?document.querySelector(sel):sel;el.focus();const dt=new DataTransfer();dt.setData('text/plain',text);return !el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));};
window.rowVals=(p,names)=>[...document.querySelectorAll(p+' tr.addrow')].map(tr=>names.map(n=>{const i=tr.querySelector('[name='+n+']');return i?i.value:(tr.querySelector('td[data-k='+n+']')||{}).textContent}));})();`;
const FAKE_BOOT = `db=window.db;document.getElementById('login').hidden=true;document.getElementById('app').hidden=false;state.user='u';setLoai('GCN');showTab('lsx');0`;

const KEYS = { Enter: [13, 'Enter'], Tab: [9, 'Tab'], Escape: [27, 'Escape'], ArrowDown: [40, 'ArrowDown'], ArrowUp: [38, 'ArrowUp'],
  ArrowLeft: [37, 'ArrowLeft'], ArrowRight: [39, 'ArrowRight'], End: [35, 'End'], Home: [36, 'Home'], ' ': [32, 'Space'] };

// ---------- Chrome ----------
async function waitPort(prof, chrome) {
  const file = path.join(prof, 'DevToolsActivePort');
  for (let t = Date.now(); Date.now() - t < CALL_TIMEOUT; await sleep(50)) {
    if (chrome.exitCode !== null) throw new Error('Chrome exited early (code ' + chrome.exitCode + ')');
    try { const [port, browser] = fs.readFileSync(file, 'utf8').split('\n'); if (+port && browser) return { port: +port, browser: browser.trim() }; } catch { }
  }
  throw new Error('Chrome did not write DevToolsActivePort within 30 s: ' + CHROME);
}

export async function openApp({ now = NOW, width = 1366, height = 768, fake = '' } = {}) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'kho-test-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + prof,
    '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
  const spawnErr = new Promise((_, rej) => chrome.once('error', e => rej(new Error('Cannot start Chrome at ' + CHROME + ' (set CHROME_PATH): ' + e.message))));
  let ws, port, browserPath, closed = false;
  const app = {
    logs: [], width,
    killSync() { if (closed) return; closed = true; try { chrome.kill(); } catch { } apps.delete(app);
      try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch { } },
    async close() {
      if (closed) return;
      const exited = chrome.exitCode !== null ? null : new Promise(r => chrome.once('exit', r));
      try { // Browser.close lives on the browser endpoint, not the page one; Chrome then exits and frees its profile
        const b = new WebSocket(`ws://127.0.0.1:${port}${browserPath}`);
        await Promise.race([new Promise((res, rej) => { b.onopen = res; b.onerror = rej; }), sleep(3000)]);
        b.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
      } catch { }
      if (exited) await Promise.race([exited, sleep(10000)]);
      app.killSync();
    },
  };
  apps.add(app);
  ({ port, browser: browserPath } = await Promise.race([waitPort(prof, chrome), spawnErr]));
  const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('CDP WebSocket failed')); });
  let id = 0; const pending = new Map();
  ws.onclose = () => { for (const [, p] of pending) p.reject(new Error('CDP connection closed')); pending.clear(); };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(p.method + ': ' + JSON.stringify(m.error))) : p.resolve(m.result); }
    if (m.method === 'Runtime.exceptionThrown') app.logs.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') app.logs.push('console.error ' + JSON.stringify(m.params.args.map(a => a.value ?? a.description)));
    if (m.method === 'Log.entryAdded') app.logs.push(m.params.entry.level + ' ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
  };
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const i = ++id;
      const t = setTimeout(() => { pending.delete(i); reject(new Error(`CDP call ${method} got no answer in ${CALL_TIMEOUT / 1000} s`)); }, CALL_TIMEOUT);
      pending.set(i, { method, resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } });
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  }
  const ev = async x => {
    const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text) + '\n  in: ' + x.slice(0, 300));
    return r.result.value;
  };
  async function waitFor(expr, ms = 5000) {
    let last;
    for (const t = Date.now(); Date.now() - t < ms; await sleep(25)) {
      try { const v = await ev(expr); if (v) return v; } catch (e) { last = e; }
    }
    throw new Error(`waitFor: still false after ${ms} ms: ${expr}` + (last ? '\n  last error: ' + last.message : ''));
  }
  async function key(k, mods = 0) {
    const [vk, code] = KEYS[k] || [k.toUpperCase().charCodeAt(0), 'Key' + k.toUpperCase()];
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers: mods });
    if (k === 'Enter') await send('Input.dispatchKeyEvent', { type: 'char', key: k, text: '\r', modifiers: mods });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers: mods });
  }
  async function load() { // navigate, wait for the login screen (supabase-js from the CDN, no session), install the fake db
    await send('Page.navigate', { url: INDEX });
    await waitFor(`document.readyState==='complete'&&typeof setLoai==='function'&&!document.getElementById('login').hidden`, 20000)
      .catch(e => { throw new Error('App did not reach its login screen (is cdn.jsdelivr.net reachable?)\n' + e.message); });
    const blocked = await ev(`fetch(APP_CONFIG.SUPABASE_URL+'/rest/v1/').then(()=>false,()=>true)`);
    if (!blocked) throw new Error('*supabase.co* is not blocked');
    await ev(FAKE_BASE + '\n' + fake + '\n;' + FAKE_BOOT);
    await ev(`__idle()`);
    app.logs.length = 0;
  }
  Object.assign(app, {
    send, ev, key, waitFor, load,
    idle: () => ev(`__idle()`),
    type: async t => { await send('Input.insertText', { text: t }); },
    mouse: (type, [x, y], mods = 0) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, modifiers: mods }),
    click: sel => ev(`document.querySelector(${JSON.stringify(sel)}).click()`),
    copy: async () => { await ev(`__copied=null`); // Ctrl+C; returns what the page put on the clipboard
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'c', code: 'KeyC', windowsVirtualKeyCode: 67, modifiers: 2, commands: ['copy'] });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'c', code: 'KeyC', windowsVirtualKeyCode: 67, modifiers: 2 });
      return ev(`__copied`); },
    vp: (w, h, mobile = false) => { app.width = w; return send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile }); },
    noScroll: () => ev(`document.documentElement.scrollHeight<=innerHeight && document.documentElement.scrollWidth<=innerWidth && innerWidth===${app.width}`),
    block: (extra = []) => send('Network.setBlockedURLs', { urls: ['*supabase.co*', ...extra] }), // the supabase block always stays
    errors: (ignore = /favicon/) => app.logs.filter(l => !ignore.test(l)),
    shot: async name => {
      if (process.env.SHOTS !== '1') return;
      const dir = path.join(os.tmpdir(), 'kho-shots'); fs.mkdirSync(dir, { recursive: true });
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(dir, name), Buffer.from(r.data, 'base64'));
    },
  });
  for (const d of ['Page', 'Runtime', 'Log', 'Network']) await send(d + '.enable');
  await app.block();
  await send('Emulation.setLocaleOverride', { locale: 'en-US' });
  await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Ho_Chi_Minh' });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: clockScript(now) });
  await app.vp(width, height);
  await load();
  return app;
}
