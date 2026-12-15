// A types in her add rows, B sees it live in read-only "ghost" rows (Google Sheets style): two Chrome clients joined through their fake
// Realtime channels. Checks: ghost rows appear when Thêm opens (nothing typed), the cell she is in is outlined with her name and moves with
// Tab, typed text shows (textContent only), the contract of every message (values ONLY in 'cells', capped), snapshots for late joiners,
// malformed input ignored, everything gone on cancel / expiry.
import { openApp, ok, done, sleep } from './cdp.mjs';

const FAKE = `window.alert=m=>{window.lastAlert=m};
window.handle=function(q){const has=op=>q.ops.find(o=>o[0]===op);
  if(q.t==='lenh_sx'&&has('filter'))return{data:[{ma_stt:'T1523'}],error:null};
  return{data:[],error:null,count:0};};
window.me={user:{id:'u',email:'an@x.vn'}};`;
const A = await openApp({ fake: FAKE }), B = await openApp({ fake: FAKE });
const L = '#panel-lsx';
for (const x of [A, B]) { await x.ev(`runHooks('login',me)`); await x.ev(`rt.up()`); await x.ev(`document.getElementById('app').inert=false;showTab('lsx')`); await x.idle(); }
const idA = await A.ev(`collab.id`);
await B.ev(`rt.peers({${JSON.stringify(idA)}:{email:'an@x.vn',tab:'lsx',loai:'GCN',adds:{lsx:0,bg:0,xk:0},locks:[],pxks:[]}})`);
const wire = [];
async function pump() { const sent = await A.ev(`rt.sent.splice(0)`); for (const x of sent) if (x.name === 'kho:live') { wire.push(x.msg); await B.ev(`rt.bcast(${JSON.stringify(x.msg.event)},${JSON.stringify(x.msg.payload)})`); } }
const COL = k => A.ev(`VIEWS.lsx.cols.filter(x=>x.list).findIndex(x=>x.k===${JSON.stringify(k)})`);
const ghosts = () => B.ev(`[...document.querySelectorAll('${L} tr.cx-ghost')].map(r=>[...r.cells].map(c=>c.textContent))`);
const box = () => B.ev(`[...document.querySelectorAll('${L} .cx-sel')].map(e=>{const r=e.getBoundingClientRect(),f=e.querySelector('.cx-flag').textContent;return{l:r.left,t:r.top,w:r.width,flag:f}})`);
const cellRect = (ri, c) => B.ev(`(r=>({l:r.left,t:r.top,w:r.width}))(document.querySelectorAll('${L} tr.cx-ghost')[${ri}].cells[${c + 1}].getBoundingClientRect())`);
const near = (a, b) => Math.abs(a - b) <= 2;
const setIn = (name, v, i = 0) => A.ev(`(e=>{e.focus();e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}))})(document.querySelectorAll('${L} tr.addrow')[${i}].querySelector('[name=${name}]'))`);
const flush = async () => { await sleep(300); await pump(); };

// ----- Thêm with nothing typed -----
await A.ev(`document.querySelector('${L} [data-act=add]').click()`);
await A.waitFor(`document.querySelector('${L} tr.addrow [name=ma_stt]').value`);
await sleep(300); await pump();
const ncol = await B.ev(`document.querySelectorAll('${L} thead th').length`);
ok('one ghost row under the activity text row, same number of cells as the grid, no inputs, aria-hidden, tinted', await B.ev(`(g=>g.length===1&&g[0].cells.length===${ncol}&&!g[0].querySelector('input')&&g[0].getAttribute('aria-hidden')==='true'&&g[0].style.getPropertyValue('--cx')!==''&&g[0].previousElementSibling.classList.contains('cx-act'))([...document.querySelectorAll('${L} tr.cx-ghost')])`));
const g0 = await ghosts();
ok('...the seeded Mã STT is already shown in it (snapshot), the other cells are empty', g0[0].includes('T1524') && g0[0].filter(Boolean).length === 2, g0);

// ----- her cell: outline + name flag, moves with Tab -----
const cTen = await COL('ten_mat_hang');
await A.ev(`document.querySelector('${L} tr.addrow [name=ten_mat_hang]').focus()`); await flush();
let [b] = await box(), r = await cellRect(0, cTen);
ok('she is in Tên mặt hàng: the outline sits on that ghost cell with her name flag', b && b.flag === 'an' && near(b.l, r.l) && near(b.t, r.t) && near(b.w, r.w), [b, r]);
const af = wire.filter(m => m.event === 'afocus').at(-1).payload;
ok('afocus carries only {id, tab, loai, ri, c}: a row index and a column number', JSON.stringify(Object.keys(af).sort()) === '["c","id","loai","ri","tab"]' && af.ri === 0 && af.c === cTen, af);
await A.key('Tab'); await flush();
[b] = await box(); r = await cellRect(0, cTen + 1);
ok('she presses Tab: the outline moves to the next ghost cell', b && near(b.l, r.l) && near(b.t, r.t), [b, r]);
await A.ev(`document.activeElement.blur()`); await flush();
ok('she leaves the add rows: the outline is gone, the ghost row stays', (await box()).length === 0 && (await ghosts()).length === 1);

// ----- typed text, live -----
await setIn('ten_mat_hang', 'Bản mã 200x10'); await flush();
ok('typed text appears in her ghost cell', (await ghosts())[0][cTen + 1] === 'Bản mã 200x10', (await ghosts())[0]);
await setIn('ten_mat_hang', 'Bản mã 200x1'); await setIn('ten_mat_hang', 'Bản mã 200x12'); await flush();
ok('the last value wins (trailing throttle)', (await ghosts())[0][cTen + 1] === 'Bản mã 200x12');
const cellsMsgs = wire.filter(m => m.event === 'cells');
ok('a "cells" message is {id, email, tab, loai, rows:[[row index, [texts]]]} (+ full for snapshots)', cellsMsgs.length > 0 && cellsMsgs.every(m => ['email', 'id', 'loai', 'rows', 'tab'].every(k => k in m.payload) && Object.keys(m.payload).every(k => ['email', 'id', 'loai', 'rows', 'tab', 'full'].includes(k))));
ok('typed text is in "cells" messages and in no other message', cellsMsgs.some(m => JSON.stringify(m.payload).includes('200x12')) && wire.filter(m => m.event !== 'cells').every(m => !JSON.stringify(m.payload).includes('200x1')), wire.filter(m => m.event !== 'cells').map(m => m.event));
// hostile text, long text
const HOSTILE = '<img src=x onerror="window.pwn=1"><b>x</b>';
await setIn('ghi_chu', HOSTILE); await flush();
const cGhi = await COL('ghi_chu');
ok('hostile text is shown as plain text: no element created, no script run', (await ghosts())[0][cGhi + 1] === HOSTILE && await B.ev(`!document.querySelector('${L} tr.cx-ghost img,${L} tr.cx-ghost b')&&window.pwn===undefined`));
await setIn('quy_cach', 'x'.repeat(2000)); await flush();
const cQc = await COL('quy_cach');
ok('a cell longer than 500 characters is cut to 500 (sender and receiver)', (await ghosts())[0][cQc + 1].length === 500 && wire.filter(m => m.event === 'cells').every(m => m.payload.rows.every(r => r[1].every(t => t.length <= 500))));

// ----- paste of 3 rows -> snapshot with 3 ghost rows -----
await A.ev(`paste('${L} tr.addrow [name=so_lenh_sx]','LSX-1\\nLSX-2\\nLSX-3')`); await flush();
const gh = await ghosts(), cSo = await COL('so_lenh_sx');
ok('pasting 3 lines: 3 ghost rows with their text', gh.length === 3 && gh.map(x => x[cSo + 1]).join() === 'LSX-1,LSX-2,LSX-3', gh.map(x => x[cSo + 1]));
ok('...the activity row says 3 dòng', await B.ev(`document.querySelector('${L} tr.cx-act').textContent.includes('đang nhập 3 dòng')`));

// ----- B's own add rows are not blocked -----
await B.ev(`document.querySelector('${L} [data-act=add]').click()`);
await B.ev(`(e=>{e.value='mine';e.dispatchEvent(new Event('input',{bubbles:true}))})(document.querySelector('${L} tr.addrow [name=ten_mat_hang]'))`);
ok('B can add and type in her own row while ghost rows are shown', await B.ev(`document.querySelectorAll('${L} tr.addrow').length===1&&document.querySelector('${L} tr.addrow [name=ten_mat_hang]').value==='mine'&&document.querySelectorAll('${L} tr.cx-ghost').length===3`));
await B.ev(`cancelAll('lsx')`);

// ----- malformed / hostile messages are ignored -----
const bad = [{ id: 'p9', tab: 'lsx', loai: 'GCN', rows: 'x' }, { id: 'p9', tab: 'nope', loai: 'GCN', rows: [[0, ['a']]] }, { id: idA, tab: 'lsx', loai: 'GCN', rows: [[0, ['own']]] },
  { id: 'p9', tab: 'lsx', loai: 'GCN', rows: [[-1, ['a']], [500, ['b']], ['x', ['c']], [0, 'str'], [0, [1, null, {}]], null, 5] }, null, 'str', { id: 5, tab: 'lsx', rows: [] },
  { id: 'p9', tab: 'lsx', loai: 'GCN', rows: Array.from({ length: 300 }, (_, i) => [i, ['z']]) }];
for (const m of bad) await B.ev(`rt.bcast('cells',${JSON.stringify(m)})`);
await B.ev(`rt.bcast('afocus',{id:'p9',tab:'lsx',loai:'GCN',ri:-3,c:'x'});rt.bcast('afocus',null)`);
ok('malformed shapes, out-of-range rows, own id: no exception, nothing drawn for them, at most 200 rows kept per person', (await B.errors()).length === 0 && await B.ev(`[...collab.cells.keys()].every(k=>k.startsWith(${JSON.stringify(idA)}.slice(0,64))||k.startsWith('p9'))&&(collab.cells.get('p9|lsx')?collab.cells.get('p9|lsx').rows.size:0)<=50&&!collab.cells.get(${JSON.stringify(idA + '|lsx')})?.rows.has(-1)`), await B.errors());
await B.ev(`collab.cells.delete('p9|lsx')`);
await B.ev(`rt.bcast('cells',{id:'p8',tab:'lsx',loai:'GCN',rows:[[0,['x'.repeat(2000),'<b>y</b>']]]})`);
ok('receiver side cap: 2000 characters sent by a hostile client are kept as 500', await B.ev(`collab.cells.get('p8|lsx').rows.get(0)[0].length===500`));
await B.ev(`collab.cells.delete('p8|lsx')`);

// ----- a late joiner converges on the next re-announce -----
await B.ev(`collab.cells=new Map();collab.acts=new Map();collab.afocus=new Map();cxPaint()`);
ok('(a client that just joined knows nothing)', (await ghosts()).length === 0);
await A.ev(`collab.now=()=>Date.now()+21000;collabTouch()`); // HB_MS later, still working
await sleep(100); await pump();
ok('the heartbeat re-sends the snapshot: the ghost rows and their text are back', (await ghosts()).length === 3 && (await ghosts())[0][cSo + 1] === 'LSX-1', await ghosts());

// ----- release / expiry -----
await B.ev(`collab.now=()=>Date.now()+600500;collab.sweep()`);
ok('10 minutes without news: ghost rows and values are gone on B', (await ghosts()).length === 0 && await B.ev(`collab.cells.size===0`));
await B.ev(`collab.now=()=>Date.now()`);
await A.ev(`collab.now=()=>Date.now()+42000;collabTouch()`); await sleep(100); await pump();
ok('(her next 20-second heartbeat brings them back)', (await ghosts()).length === 3);
await A.ev(`cancelAll('lsx')`); await sleep(300); await pump();
ok('she cancels: ghost rows, text and outline are gone', (await ghosts()).length === 0 && (await box()).length === 0 && await B.ev(`collab.cells.size===0&&collab.afocus.size===0&&!document.querySelector('${L} tr.cx-act')`));
ok('every message that carries text went through "cells"; presence tracks carry no text', await A.ev(`rt.tracked.every(x=>!JSON.stringify(x.payload).includes('LSX-'))`));
await done();
