// Speed and request volume (fake db that COUNTS requests): Báo cáo results are cached in memory, a database event marks them stale and
// reloads the visible screen once after a 3 s window, "Tải lại" always refetches, a pager step reuses the row count, an unchanged
// search box makes no request, and nothing about the selection leaves a hidden tab.
import { openApp, ok, done, sleep } from './cdp.mjs';

const INIT = `window.role='admin';window.rpcN=[];window.sels=[];
window.handle=q=>{
  if(q.t==='rpc:ds_trang')return{data:null,error:{code:'PGRST202'}}; // database without 021d: the plain query runs (search.test.mjs covers ds_trang)
  if(q.t==='rpc:vai_tro_cua_toi')return{data:window.role,error:null};
  if(q.t.startsWith('rpc:')){const r=q.ops.find(o=>o[0]==='range');
    rpcN.push({f:q.t.slice(4),args:JSON.parse(JSON.stringify(q.args||{})),count:q.opts&&q.opts.count||null,range:r?[r[1],r[2]]:null});
    if(q.t==='rpc:bc_tong_quan')return{data:{days:[],soY:[],ctY:[],lhx:{XCT:[],DC:[],GCN:[]},ct30:[],ct30p:[],tong:[],phieu:[]},error:null};
    const big=r&&r[2]-r[1]===49; // a paged report: 120 rows
    const data=big?Array.from({length:Math.max(0,Math.min(50,120-r[1]))},(_,i)=>({loai:'GCN',so_pxk:'P'+(r[1]+i),ngay_xk:'2026-12-01',so_dong:1,sl:'1',kl:'1'})):[];
    return{data,error:null,count:q.opts&&q.opts.count?120:null};}
  const s=q.ops.find(o=>o[0]==='select');
  if(q.t.startsWith('v_')||q.t==='lenh_sx'){const r=q.ops.find(o=>o[0]==='range');sels.push({t:q.t,count:s&&s[2]&&s[2].count||null,range:r?[r[1],r[2]]:null,or:(q.ops.find(o=>o[0]==='or')||[])[1]||null});
    const from=r?r[1]:0;return{data:Array.from({length:Math.max(0,Math.min(50,120-from))},(_,i)=>({id:from+i+1,version:1,loai:'GCN',ma_stt:'T'+(from+i),so_luong:1})),error:null,count:s&&s[2]&&s[2].count?120:null};}
  return{data:[],error:null,count:0};};
window.me={user:{id:'u',email:'an@x.vn'}};sessionStorage.removeItem('bc');`;
const app = await openApp({ fake: INIT });
const { ev, idle, waitFor, send } = app;
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); // chart animations would skew timing
const X = '#panel-baocao';
const n = () => ev(`rpcN.length`);
const click = sel => ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const pick = async v => { await ev(`(()=>{const r=document.querySelector('${X} input[name=bc][value=${v}]');r.checked=true;r.dispatchEvent(new Event('change',{bubbles:true}))})()`); await idle(); };

// ----- the dashboard is fetched once, and again only when it must be -----
await ev(`showTab('baocao')`); await idle();
const first = await n();
ok('first open of Tổng quan: one call for the whole dashboard (bc_tong_quan)', first === 1 && (await ev(`rpcN[0].f`)) === 'bc_tong_quan', await ev(`rpcN`));
await pick('tm');
const tm = (await n()) - first;
ok('Tháng report: one call', tm === 1, tm);
await pick('dash');
ok('back on Tổng quan within the TTL: shown from memory, no call', (await n()) === first + tm, [await n(), first + tm]);
ok('...and its footer says when the numbers are from', /Số liệu lúc \d\d:\d\d/.test(await ev(`document.querySelector('${X} .dk-foot').textContent`)));
await pick('tm');
ok('Tháng report again: from memory too', (await n()) === first + tm);
await pick('dash');
const before = await n();
await click(`${X} .dk-foot [data-act=reload]`); await idle();
ok('"Tải lại" always refetches the whole dashboard', (await n()) - before === 1, (await n()) - before);
await ev(`bcCache.ttl=1`); await sleep(30);
await ev(`document.querySelector('${X} [data-act=yr][data-d="-1"]').click()`); await ev(`document.querySelector('${X} [data-act=yr][data-d="1"]').click()`); await idle();
ok('an expired entry (past the TTL) is fetched again', (await n()) - before - 1 > 0, (await n()) - before - 1);
await ev(`bcCache.ttl=300000`);
ok('the TTL is 5 minutes', await ev(`bcCache.ttl`) === 300000);

// ----- the same call is never in flight twice -----
await ev(`bcStale()`);
const b2 = await n();
await ev(`window.cfg.delay=60;loadBc();loadBc();loadBc()`); await idle(); await ev(`window.cfg.delay=0`);
ok('three loads started together share one call', (await n()) - b2 === 1, (await n()) - b2);

// ----- a Sổ change: one call per Sổ, and going back is served from memory -----
// (the per-part reuse of the old calls is checked on the fallback path in dashboard.test.mjs)
const b3 = await n();
await ev(`(()=>{const e=document.querySelector('#bc-loai');e.value='GCN';e.dispatchEvent(new Event('change',{bubbles:true}))})()`); await idle();
const sw = (await ev(`rpcN.slice(${b3})`)).map(x => x.f + ':' + x.args.p_loai);
ok('Sổ GCN: one call', sw.join() === 'bc_tong_quan:GCN', sw);
await ev(`(()=>{const e=document.querySelector('#bc-loai');e.value='';e.dispatchEvent(new Event('change',{bubbles:true}))})()`); await idle();
ok('back to Tất cả: from memory, no call', (await n()) - b3 === 1, (await n()) - b3);

// ----- database events -----
await ev(`runHooks('login',me)`); await idle(); await ev(`rt.up()`);
const b4 = await n();
await ev(`for(let i=0;i<5;i++)cxOnDb({t:'xuat_kho',op:'UPDATE',loai:'GCN'})`);
await sleep(2000);
ok('5 database events in 2 s: nothing is fetched yet (the window is 3 s)', (await n()) === b4, (await n()) - b4);
await waitFor(`rpcN.length>${b4}`, 6000); await idle(); await sleep(300);
ok('...then the visible Tổng quan is fetched once', (await n()) - b4 === 1, (await n()) - b4);
ok('the window setting is 3 s', await ev(`collab.REFRESH_MS`) === 3000);

await ev(`showTab('lsx')`); await idle();
const b5 = await n();
await ev(`cxOnDb({t:'lenh_sx',op:'INSERT',loai:'GCN'})`);
await sleep(3600); await idle();
ok('a database event while another tab is open: Báo cáo is not fetched', (await n()) === b5);
const b6 = await n();
await ev(`showTab('baocao')`); await idle();
ok('...it is marked stale and fetched when opened', (await n()) - b6 === 1, (await n()) - b6);
await ev(`showTab('lsx')`); await idle();
await ev(`showTab('baocao')`); await idle();
ok('opening Báo cáo again right after: no call', (await n()) - b6 === 1);

// ----- a hidden browser tab -----
await ev(`Object.defineProperty(document,'visibilityState',{get:()=>'hidden',configurable:true})`);
const b7 = await n();
await ev(`cxOnDb({t:'xuat_kho',op:'UPDATE',loai:'GCN'})`);
await sleep(3600); await idle();
ok('a database event while the browser tab is hidden: nothing is fetched', (await n()) === b7);
await ev(`delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'))`); await idle();
await waitFor(`rpcN.length>${b7}`, 3000);
ok('...it is fetched when the tab is visible again', true);
await idle();

// ----- lists: the row count is reused when only the page changes -----
await ev(`showTab('lsx')`); await idle();
await ev(`sels.length=0;state.lists.lsx.page=0;state.lists.lsx.stale=true;loadList('lsx')`); await idle();
ok('list page 1: exact count', (await ev(`sels.map(x=>x.count)`)).join() === 'exact', await ev(`sels`));
await click('#panel-lsx [data-act=next]'); await idle();
ok('list page 2 (Trang sau): no count asked, the pager still says 3 pages', (await ev(`sels[1].count`)) === null && (await ev(`document.querySelector('#panel-lsx .pages').textContent`)) === '3', await ev(`sels`));
await click('#panel-lsx [data-act=next]'); await idle();
ok('the last page asks for the exact count again', (await ev(`sels[2].count`)) === 'exact', await ev(`sels`));
await ev(`sels.length=0;state.lists.lsx.page=1;loadList('lsx')`); await idle();
ok('a reload that is not a page step (live refresh, after saving) asks the exact count', (await ev(`sels[0].count`)) === 'exact');

// ----- search boxes -----
const typeQ = v => ev(`(()=>{const i=document.querySelector('#panel-lsx input[type=search]');i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
await ev(`sels.length=0`);
await typeQ('abc'); await sleep(200); await typeQ('abcd'); await sleep(600); await idle();
ok('typing "abc" then "abcd" within 350 ms: one request, with the final text', (await ev(`sels.length`)) === 1 && /abcd/.test(await ev(`sels[0].or`)), await ev(`sels`));
await typeQ('abcd '); await sleep(600); await idle();
ok('the same text again (a trailing space): no request', (await ev(`sels.length`)) === 1);
await typeQ('abcde'); await sleep(200); await typeQ('abcd'); await sleep(600); await idle();
ok('typed and typed back within the delay: still no request', (await ev(`sels.length`)) === 1);

// ----- Báo cáo > Danh sách phiếu: the pager reuses the count -----
await ev(`showTab('baocao')`); await pick('ph');
await ev(`rpcN.length=0`);
await ev(`bcStale();bc.ph.page=0;loadBc()`); await idle();
await click(`${X} .toolbar[data-rep=ph] [data-act=next]`); await idle();
const ph = await ev(`rpcN.filter(x=>x.f==='bc_phieu')`);
ok('phiếu report: page 1 exact count, page 2 none', ph.length === 2 && ph[0].count === 'exact' && ph[1].count === null, ph);
ok('...the pager still reads the right number of pages', (await ev(`document.querySelector('${X} .toolbar[data-rep=ph] .pages').textContent`)) === '3');
await click(`${X} .toolbar[data-rep=ph] [data-act=prev]`); await idle();
ok('going back to page 1 is served from memory', (await ev(`rpcN.filter(x=>x.f==='bc_phieu').length`)) === 2);
ok('a "Tải lại" button on the report toolbars', await ev(`!!document.querySelector('${X} .toolbar[data-rep=ph] [data-act=reload]')`));

// ----- presence / selection: nothing leaves a hidden tab -----
await ev(`Object.defineProperty(document,'visibilityState',{get:()=>'hidden',configurable:true})`);
await ev(`rt.sent.length=0;collab.lastFocus='';state.tab='lsx';cxSelSend();cxAFSend()`);
ok('selection / add-row focus are not broadcast while the browser tab is hidden', (await ev(`rt.sent.length`)) === 0, await ev(`rt.sent`));
await ev(`delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'))`);
ok('...and are sent again once it is visible', (await ev(`rt.sent.some(x=>x.msg.event==='focus')`)));

ok('no console errors', app.errors().length === 0, app.errors());
await done();
