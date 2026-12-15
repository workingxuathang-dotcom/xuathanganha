// Shared browser-test helper: headless Chrome over CDP (Node's global WebSocket), the app in ../web, a fake `db`.
// No npm deps. Each *.test.mjs: `const app = await openApp({ fake })`, then ok(...) checks, then `await done()`.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const INDEX = pathToFileURL(path.join(import.meta.dirname, '..', 'web', 'index.html')).href;
const CALL_TIMEOUT = 30000, BOOT_TIMEOUT = 30000;
// The page's CDN libraries are served from ./vendor (see vendor/README.md); the browser still checks their SRI hashes.
const VENDOR = {
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js': 'supabase.js',
  'https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js': 'chart.umd.min.js',
};
const vendorBody = Object.fromEntries(Object.values(VENDOR).map(f => [f, fs.readFileSync(path.join(import.meta.dirname, 'vendor', f))]));
// No network at all: every host name fails to resolve (CDP still reaches 127.0.0.1 by address).
const NO_NET = '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1';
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
process.on('exit', code => {
  for (const a of apps) a.killSync();
  if (code === 13) console.error('FAIL the test stopped while still waiting on something that can never finish (unsettled top-level await)');
});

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
// cfg.delay (ms or q => ms) delays the answer; cfg.gate (q => promise or nothing) holds it until the promise settles. window.__idle() resolves when no query is in flight.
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
    if(w[0]==='insert'||w[0]==='upsert')inserts.push({t:q.t,payload:clone(w[1])}); // rows added (Xuất kho adds by upsert)
    const r=window.onWrite&&onWrite(q);return r!==undefined?r:fakeWrite(q,w);}
  return handle(q);}
function mk(q){const b=new Proxy({},{get(_,k){if(k==='then')return(res,rej)=>{__inflight++;const d=typeof cfg.delay==='function'?cfg.delay(q):cfg.delay;
  return new Promise(r=>setTimeout(r,d||0)).then(()=>cfg.gate&&cfg.gate(q)).then(()=>run(q)).finally(()=>__inflight--).then(res,rej);};
  return(...a)=>{q.ops.push([k,...a]);return b}}});return b}
window.db={from:t=>mk({t,ops:[]}),rpc:(f,a,o)=>mk({t:'rpc:'+f,args:a,opts:o,ops:[]}),auth:{signOut(){}}};
window.handle=q=>({data:[],error:null,count:0});
// Fake Realtime: db.channel(name, opts) records everything the app sends; rt.* drives what the "server" does.
//   rt.up() both channels SUBSCRIBED; rt.status(name, s); rt.peers({key: payload}) sets the presence state + fires sync;
//   rt.bcast(event, payload) delivers a broadcast on kho:live. rt.sent / rt.tracked hold what the app sent; rt.made lists channel names created.
window.rt={chs:{},sent:[],tracked:[],made:[],
  status:(n,s)=>rt.chs[n]&&rt.chs[n].cb&&rt.chs[n].cb(s),
  up:()=>{rt.status('kho:presence','SUBSCRIBED');rt.status('kho:live','SUBSCRIBED');},
  peers:m=>{const ch=rt.chs['kho:presence'];ch.state=Object.fromEntries(Object.entries(m).map(([k,p])=>[k,[clone(p)]]));ch.h.presence.filter(x=>x.f.event==='sync').forEach(x=>x.cb());},
  bcast:(event,payload)=>rt.chs['kho:live'].h.broadcast.filter(x=>x.f.event===event).forEach(x=>x.cb({type:'broadcast',event,payload:clone(payload)}))};
window.db.channel=(name,opts)=>{const h={presence:[],broadcast:[]},ch={name,opts:clone(opts),h,state:{},cb:null,
  on(t,f,cb){h[t==='presence'?'presence':'broadcast'].push({f,cb});return ch;},
  subscribe(cb){ch.cb=cb;return ch;},
  track(p){rt.tracked.push({name,payload:clone(p)});return Promise.resolve('ok');},
  send(m){rt.sent.push({name,msg:clone(m)});return Promise.resolve('ok');},
  presenceState(){return clone(ch.state);}};
  rt.made.push(name);rt.chs[name]=ch;return ch;};
window.db.removeChannel=ch=>{ch.removed=true;if(rt.chs[ch.name]===ch)delete rt.chs[ch.name];return Promise.resolve('ok');};
window.__progress=(cond,prog,stall)=>new Promise(res=>{let last=prog(),n=0;const f=()=>{if(cond())return res(true);const v=prog();if(v!==last){last=v;n=0;}else if(++n>stall)return res(false);requestAnimationFrame(f);};requestAnimationFrame(f);});
window.__idle=()=>new Promise(res=>{const chk=()=>__inflight?setTimeout(chk,5):requestAnimationFrame(()=>requestAnimationFrame(()=>__inflight?setTimeout(chk,5):res(true)));chk();});
window.paste=(sel,text)=>{const el=typeof sel==='string'?document.querySelector(sel):sel;el.focus();const dt=new DataTransfer();dt.setData('text/plain',text);return !el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));};
window.rowVals=(p,names)=>[...document.querySelectorAll(p+' tr.addrow')].map(tr=>names.map(n=>{const i=tr.querySelector('[name='+n+']');return i?i.value:(tr.querySelector('td[data-k='+n+']')||{}).textContent}));})();`;
const FAKE_BOOT = `db=window.db;document.getElementById('login').hidden=true;document.getElementById('app').hidden=false;state.user='u';setLoai('GCN');showTab('lsx');0`;

const KEYS = { Enter: [13, 'Enter'], Tab: [9, 'Tab'], Escape: [27, 'Escape'], ArrowDown: [40, 'ArrowDown'], ArrowUp: [38, 'ArrowUp'],
  ArrowLeft: [37, 'ArrowLeft'], ArrowRight: [39, 'ArrowRight'], End: [35, 'End'], Home: [36, 'Home'], PageUp: [33, 'PageUp'], PageDown: [34, 'PageDown'], ' ': [32, 'Space'] };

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
    '--no-first-run', '--no-default-browser-check', NO_NET, 'about:blank'], { stdio: 'ignore' });
  const spawnErr = new Promise((_, rej) => chrome.once('error', e => rej(new Error('Cannot start Chrome at ' + CHROME + ' (set CHROME_PATH): ' + e.message))));
  let ws, port, browserPath, closed = false;
  const app = {
    logs: [], bootLogs: [], netFails: [], served: [], width, tamper: null, blocked: [],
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
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = ws.onclose = () => rej(new Error('CDP WebSocket to Chrome failed to open')); });
  let id = 0; const pending = new Map();
  ws.onclose = () => { for (const [, p] of pending) p.reject(new Error('CDP connection closed')); pending.clear(); };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(p.method + ': ' + JSON.stringify(m.error))) : p.resolve(m.result); }
    if (m.method === 'Runtime.exceptionThrown') app.logs.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') app.logs.push('console.error ' + JSON.stringify(m.params.args.map(a => a.value ?? a.description)));
    if (m.method === 'Log.entryAdded') app.logs.push(m.params.entry.level + ' ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
    if (m.method === 'Network.requestWillBeSent') urls.set(m.params.requestId, m.params.request.url);
    if (m.method === 'Network.loadingFailed') app.netFails.push((urls.get(m.params.requestId) || '?') + ' ' + m.params.errorText + (m.params.blockedReason ? ' (' + m.params.blockedReason + ')' : ''));
    if (m.method === 'Fetch.requestPaused') serveCdn(m.params).catch(e => app.netFails.push('serving ' + m.params.request.url + ': ' + e.message));
  };
  const urls = new Map();
  async function serveCdn({ requestId, request: { url } }) { // answer cdn.jsdelivr.net from ./vendor; app.block() patterns and unknown files fail
    const file = VENDOR[url];
    if (!file || app.blocked.some(re => re.test(url))) return send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
    let body = vendorBody[file];
    if (app.tamper === file) body = Buffer.concat([body, Buffer.from('\n/* tampered */\n')]); // must be refused by the SRI check
    app.served.push(file + (app.tamper === file ? ' (tampered)' : ''));
    return send('Fetch.fulfillRequest', { requestId, responseCode: 200, body: body.toString('base64'), responseHeaders: [
      { name: 'Content-Type', value: 'application/javascript; charset=utf-8' }, { name: 'Access-Control-Allow-Origin', value: '*' }] });
  }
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
  // Navigate and wait until the app shows its login screen (supabase-js loaded, no session). One retry; on failure
  // the error carries what the page saw: its state, console errors and failed requests.
  async function boot() {
    const tries = [];
    for (let attempt = 1; attempt <= 2; attempt++) {
      app.logs.length = 0; app.netFails.length = 0;
      let step = 'Page.navigate';
      try {
        await send('Page.navigate', { url: INDEX });
        step = 'wait for the login screen';
        // the login screen, or the app's own error notice (e.g. a library failed to load): no point waiting 30 s for that
        await waitFor(`document.readyState==='complete'&&typeof setLoai==='function'&&(!document.getElementById('login').hidden||!document.getElementById('notice').hidden)`, BOOT_TIMEOUT);
        if (await ev(`!document.getElementById('login').hidden`)) return;
        throw new Error('the app showed its error notice instead');
      } catch (e) {
        const page = await ev(`JSON.stringify({url:location.href,ready:document.readyState,supabase:typeof window.supabase,Chart:typeof window.Chart,app:typeof setLoai,
          login:!document.getElementById('login')?.hidden,notice:document.getElementById('notice')?.hidden===false?document.getElementById('notice').textContent.trim().slice(0,200):null})`).catch(x => 'page not readable: ' + x.message);
        tries.push(`attempt ${attempt}: ${step} failed: ${e.message.split('\n')[0]}\n    page: ${page}\n    console: ${JSON.stringify(app.logs)}\n    failed requests: ${JSON.stringify(app.netFails)}\n    served from vendor: ${JSON.stringify(app.served)}`);
      }
    }
    throw new Error('App did not boot to its login screen (tried twice):\n  ' + tries.join('\n  '));
  }
  async function load() { // boot, check the supabase block, install the fake db
    await boot();
    app.bootLogs = [...app.logs];
    const blocked = await ev(`fetch(APP_CONFIG.SUPABASE_URL+'/rest/v1/').then(()=>false,()=>true)`);
    if (!blocked) throw new Error('*supabase.co* is not blocked');
    await ev(FAKE_BASE + '\n' + fake + '\n;' + FAKE_BOOT);
    await ev(`__idle()`);
    app.logs.length = 0;
  }
  Object.assign(app, {
    send, ev, key, waitFor, load,
    // Wait for something an animation-frame loop drives (drag auto-scroll): done when cond holds, failed only when
    // prog (e.g. scrollTop) stops changing for `stall` frames, so a slow, loaded machine just takes more frames.
    waitProgress: async (cond, prog, stall = 120) => {
      if (!(await ev(`__progress(()=>(${cond}),()=>(${prog}),${stall})`))) throw new Error(`waitProgress: no progress for ${stall} frames and still false: ${cond}  (progress: ${prog})`);
      return true;
    },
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
    block: (extra = []) => { // the supabase block always stays; extra patterns also fail the vendored CDN files
      app.blocked = extra.map(g => new RegExp('^' + g.split('*').map(x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$'));
      return send('Network.setBlockedURLs', { urls: ['*supabase.co*', ...extra] });
    },
    errors: (ignore = /favicon/) => app.logs.filter(l => !ignore.test(l)),
    shot: async name => {
      if (process.env.SHOTS !== '1') return;
      const dir = path.join(os.tmpdir(), 'kho-shots'); fs.mkdirSync(dir, { recursive: true });
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(dir, name), Buffer.from(r.data, 'base64'));
    },
  });
  for (const d of ['Page', 'Runtime', 'Log', 'Network']) await send(d + '.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: 'https://cdn.jsdelivr.net/*', requestStage: 'Request' }] });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }); // focus events fire even when a second Chrome (two clients in one test) has the OS focus
  await send('Network.setCacheDisabled', { cacheDisabled: true }); // every load goes through serveCdn (tamper / block cases)
  await app.block();
  await send('Emulation.setLocaleOverride', { locale: 'en-US' });
  await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Ho_Chi_Minh' });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: clockScript(now) });
  await app.vp(width, height);
  await load();
  return app;
}
