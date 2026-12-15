// Several people saving at once: version checks on Sửa / Xóa, a friendlier Mã STT collision (23505), Số PXK issued by
// the database (one placeholder per save, the real number put into the next row, retries never make a second phiếu),
// a typed Số PXK that already has lines (one confirm), and the heldElsewhere stub.
import { openApp, ok, done } from './cdp.mjs';

// The fake database plays the live triggers: a '#...' Số PXK becomes AH26/12-<cfg.pxk> (one number per placeholder per request;
// a retried line keeps its stored number); an upsert that skips a stored line does not return it (ignoreDuplicates).
const FAKE = `window.mx=41;Object.assign(cfg,{lose:false,stale:false,err:null,pxk:150,yes:true});window.pxkChecks=0;window.cidChecks=0;
const LSX={T0001:{ma_stt:'T0001',ten_mat_hang:'Bản mã',so_luong:12,trong_luong_rieng:'94.2'},T0002:{ma_stt:'T0002',ten_mat_hang:'B2',so_luong:1,trong_luong_rieng:'1'}};
const ROWS=[{id:100,version:3,loai:'GCN',ma_stt:'T0040',so_lenh_sx:'LSX-01',ten_mat_hang:'Bản mã',so_luong:12,trong_luong_rieng:94.2,tong_khoi_luong:1130.4},
  {id:99,version:0,loai:'GCN',ma_stt:'T0039',so_lenh_sx:'LSX-01',ten_mat_hang:'Bản mã',so_luong:3,trong_luong_rieng:0.09,tong_khoi_luong:0.27}];
window.confirm=m=>{confirmCalls++;window.lastConfirm=m;return cfg.yes};
window.alert=m=>{window.lastAlert=m};
window.onWrite=q=>{const w=q.ops.find(o=>['insert','upsert','update','delete'].includes(o[0]));
  if(w[0]==='update'||w[0]==='delete')return cfg.stale?{data:[],error:null}:undefined;
  if(cfg.err&&q.t==='lenh_sx')return{data:null,error:cfg.err};
  if(q.t==='xuat_kho'&&w[0]==='upsert'){const tbl=store.xuat_kho||[],seen={};
    const rows=JSON.parse(JSON.stringify([].concat(w[1]))).map(r=>{
      if(typeof r.so_pxk==='string'&&r.so_pxk[0]==='#'){const old=tbl.find(x=>x.client_id===r.client_id);
        let n=old?old.so_pxk:seen[r.so_pxk];if(!n)n='AH26/12-'+(cfg.pxk++);seen[r.so_pxk]=n;r.so_pxk=n;}
      return r;});
    const res=fakeWrite(q,[w[0],rows,w[2]]);
    if(cfg.lose){cfg.lose=false;throw new TypeError('Failed to fetch');}
    return res;}
  if(cfg.lose&&w[0]!=='update'){cfg.lose=false;fakeWrite(q,w);throw new TypeError('Failed to fetch');}};
window.handle=function(q){const has=op=>q.ops.find(o=>o[0]===op);
  if(q.t.startsWith('rpc:'))return{data:[],error:null,count:0};
  if(q.t==='lenh_sx'&&has('filter')){const n=+has('filter')[3].match(/\\{(\\d)\\}/)[1];return{data:n===4?[{ma_stt:'T'+String(mx).padStart(4,'0')}]:[],error:null};}
  if(q.t==='lenh_sx'&&has('in'))return{data:has('in')[2].filter(m=>LSX[m]).map(m=>LSX[m]),error:null};
  if(q.t==='lenh_sx'&&has('maybeSingle')){const e=q.ops.filter(o=>o[0]==='eq').find(o=>o[1]==='ma_stt');return{data:LSX[e[2]]||null,error:null};}
  if(q.t==='xuat_kho'){const i=has('in'),t=store.xuat_kho||[];
    if(i&&i[1]==='so_pxk'){pxkChecks++;window.lastPxkOps=JSON.parse(JSON.stringify(q.ops));return{data:t.filter(r=>i[2].includes(r.so_pxk)),error:null};}
    if(i&&i[1]==='client_id'){cidChecks++;return{data:t.filter(r=>i[2].includes(r.client_id)),error:null};}
    return{data:[],error:null};}
  if(q.t==='ban_giao')return{data:[],error:null};
  return{data:ROWS,error:null,count:ROWS.length};};`;
const L = '#panel-lsx', P = '#panel-xk', B = '#panel-bg';
const LOST = 'Mất kết nối khi lưu; có thể đã lưu. Bấm Lưu lại: không tạo dòng trùng.';
const STALE = 'Dòng này vừa được người khác sửa hoặc xóa. Danh sách đã tải lại, hãy mở Sửa lại.';
const COLLIDE = 'Mã STT tự động đã có người khác dùng; đã đổi số mới, hãy bấm Lưu lại.';

const app = await openApp({ fake: FAKE });
const { ev, key, type, click, idle, waitFor } = app;
const status = (p = P) => ev(`document.querySelector('${p} .status').textContent`);
const toastText = () => ev(`document.getElementById('toast').textContent`);
const val = (p, i, name) => ev(`document.querySelectorAll('${p} tr.addrow')[${i}].querySelector('[name=${name}]').value`);
const setIn = (p, i, name, v) => ev(`(e=>{e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}))})(document.querySelectorAll('${p} tr.addrow')[${i}].querySelector('[name=${name}]'))`);
const typeIn = async (p, name, t) => { await ev(`(i=>{i.focus();i.select()})(document.querySelector('${p} .addrow [name=${name}]'))`); await type(t); };
const xkw = () => ev(`writes.filter(w=>w.t==='xuat_kho')`);
const nRows = p => ev(`document.querySelectorAll('${p} tr.addrow').length`);
const ranges = () => ev(`qlog.filter(s=>s.includes('range')).length`);
const confirms = () => ev(`confirmCalls`);
const stored = () => ev(`(store.xuat_kho||[]).map(r=>r.ma_stt+'/'+r.so_pxk)`);
const isPh = s => /^#[0-9a-f-]{36}$/.test(s);
async function freshXk() {
  await ev(`showTab('xk');cancelAll('xk');store.xuat_kho=[];writes.length=0;cfg.pxk=150;cfg.lose=false;cfg.yes=true;window.heldElsewhere=()=>new Set()`); await idle();
  await click(P + ' [data-act=add]'); await idle();
}

// ===== 1. version check on Sửa =====
await ev(`showTab('lsx');cancelAll('lsx')`); await idle();
ok('list rows carry data-id and data-ver', (await ev(`[...document.querySelectorAll('${L} tbody tr[data-r]')].map(t=>t.dataset.id+':'+t.dataset.ver).join()`)) === '100:3,99:0',
  await ev(`document.querySelector('${L} tbody').innerHTML.slice(0, 200)`));
await ev(`openForm('lsx',state.lists.lsx.rows[0])`); await idle();
await ev(`document.querySelector('#dlg form').requestSubmit()`); await idle();
let up = await ev(`writes.at(-1)`);
ok('Sửa: update .eq id .eq version (the version the row was loaded with) .select id,version',
  up.op === 'update' && JSON.stringify(up.ops.filter(o => o[0] === 'eq')) === '[["eq","id",100],["eq","version",3]]' && up.ops.some(o => o[0] === 'select' && o[1] === 'id,version'), up);
ok('Sửa saved: success toast, dialog closed', (await toastText()) === 'Đã lưu thay đổi.' && !(await ev(`document.getElementById('dlg').open`)));
await ev(`toast('');cfg.stale=true;openForm('lsx',state.lists.lsx.rows[1])`); await idle();
let r0 = await ranges();
await ev(`document.querySelector('#dlg form').requestSubmit()`); await idle();
ok('Sửa when the row changed meanwhile: the "người khác sửa hoặc xóa" message in the dialog, no success toast, dialog stays',
  (await ev(`document.querySelector('#dlg .error').textContent`)) === STALE && (await toastText()) === '' && await ev(`document.getElementById('dlg').open`), await ev(`document.querySelector('#dlg .error').textContent`));
ok('...and the list is reloaded', (await ranges()) > r0, [r0, await ranges()]);
await ev(`cfg.stale=false;document.getElementById('dlg').close()`);

// ===== 2. version check on Xóa =====
await ev(`toast('');window.lastAlert=null`);
await ev(`delRow('lsx',state.lists.lsx.rows[0])`); await idle();
await ev(`document.querySelector('#dlg form').requestSubmit()`); await idle(); // the Xóa dialog is a dialog now, not a confirm
let dw = await ev(`writes.at(-1)`);
ok('Xóa: delete .eq id .eq version .select id', dw.op === 'delete' && JSON.stringify(dw.ops.filter(o => o[0] === 'eq')) === '[["eq","id",100],["eq","version",3]]' && dw.ops.some(o => o[0] === 'select'), dw);
ok('Xóa done: toast "Đã xóa dòng T0040."', (await toastText()) === 'Đã xóa dòng T0040.', await toastText());
await ev(`toast('');cfg.stale=true`); r0 = await ranges();
await ev(`delRow('lsx',state.lists.lsx.rows[1])`); await idle();
await ev(`document.querySelector('#dlg form').requestSubmit()`); await idle(); // the Xóa dialog is a dialog now, not a confirm
ok('Xóa when the row changed meanwhile: alert says "không còn, vừa bị sửa hoặc không có quyền", no "Đã xóa", list reloaded',
  (await ev(`lastAlert`)) === 'Không xóa được dòng T0039: dòng không còn, vừa bị sửa hoặc không có quyền xóa. Danh sách sẽ được tải lại.' && (await toastText()) === '' && (await ranges()) > r0, [await ev(`lastAlert`), await toastText()]);
await ev(`cfg.stale=false`);

// ===== 3. Lệnh SX: Mã STT collision (23505) =====
await ev(`showTab('lsx');cancelAll('lsx');writes.length=0`); await idle();
for (let i = 0; i < 3; i++) { await click(L + ' [data-act=add]'); await idle(); }
await waitFor(`[...document.querySelectorAll('${L} tr.addrow [name=ma_stt]')].every(i=>i.value)`);
ok('3 add rows are seeded T0042, T0043, T0044 and remember it', JSON.stringify(await ev(`[...document.querySelectorAll('${L} tr.addrow')].map(r=>r.querySelector('[name=ma_stt]').value+'='+r.dataset.seeded)`)) === '["T0042=T0042","T0043=T0043","T0044=T0044"]',
  await ev(`[...document.querySelectorAll('${L} tr.addrow')].map(r=>r.querySelector('[name=ma_stt]').value+'='+r.dataset.seeded)`));
for (let i = 0; i < 3; i++) await setIn(L, i, 'ten_mat_hang', 'Bản mã');
await setIn(L, 2, 'ma_stt', 'T0099'); // typed by hand
await ev(`mx=50;cfg.err={code:'23505',message:'duplicate key value violates unique constraint'}`);
await click(L + ' [data-act=saveall]'); await idle();
await waitFor(`document.querySelector('${L} tr.addrow [name=ma_stt]').value==='T0051'`);
await idle();
ok('23505 on the batch: the seeded rows get new numbers (T0051, T0052), the hand-typed T0099 is not touched',
  JSON.stringify(await ev(`[...document.querySelectorAll('${L} tr.addrow [name=ma_stt]')].map(i=>i.value)`)) === '["T0051","T0052","T0099"]', await ev(`[...document.querySelectorAll('${L} tr.addrow [name=ma_stt]')].map(i=>i.value)`));
ok('...with the friendly message and no list-wide failure text', (await status(L)) === COLLIDE, await status(L));
ok('...and nothing was sent again by itself (one insert attempt)', (await ev(`writes.filter(w=>w.t==='lenh_sx').length`)) === 1, await ev(`writes.filter(w=>w.t==='lenh_sx').length`));
ok('...all 3 rows are still open', (await nRows(L)) === 3);
await ev(`cfg.err=null`);
await click(L + ' [data-act=saveall]'); await idle();
ok('Lưu lại then saves the renumbered batch', JSON.stringify(await ev(`writes.filter(w=>w.t==='lenh_sx').at(-1).payload.map(p=>p.ma_stt)`)) === '["T0051","T0052","T0099"]' && (await nRows(L)) === 0, await ev(`writes.filter(w=>w.t==='lenh_sx').at(-1).payload.map(p=>p.ma_stt)`));
// only hand-typed codes: the plain "đã có trong sổ" message, nothing renumbered
await ev(`cancelAll('lsx')`); await idle();
await click(L + ' [data-act=add]'); await idle();
await waitFor(`document.querySelector('${L} tr.addrow [name=ma_stt]').value`);
await setIn(L, 0, 'ma_stt', 'T0077'); await setIn(L, 0, 'ten_mat_hang', 'Bản mã');
await ev(`cfg.err={code:'23505',message:'duplicate key'}`);
await key('Enter'); await idle();
ok('23505 with only a hand-typed Mã STT: the usual message, the typed code stays', (await status(L)).startsWith('Mã STT này đã có trong sổ') && (await val(L, 0, 'ma_stt')) === 'T0077', [await status(L), await val(L, 0, 'ma_stt')]);
await ev(`cfg.err=null;cancelAll('lsx')`); await idle();

// ===== 4. Xuất kho: Số PXK issued by the database =====
await freshXk();
ok('an Xuất kho add row shows "Tự cấp khi lưu" in an empty Số PXK cell', (await ev(`(i=>i.placeholder==='Tự cấp khi lưu'&&i.value==='')(document.querySelector('${P} .addrow [name=so_pxk]'))`)) &&
  (await ev(`(i=>i.placeholder!=='Tự cấp khi lưu')(document.querySelector('${P} .addrow [name=tham_chieu]'))`)));
await ev(`paste('${P} tr.addrow [name=ma_stt]', 'T0001\\nT0002')`); await idle();
await click(P + ' [data-act=saveall]'); await idle();
let xw = await xkw();
ok('Lưu tất cả, 2 empty-Số-PXK lines: ONE write, both lines carry the SAME #uuid placeholder, upsert asks for the number back',
  xw.length === 1 && xw[0].payload.length === 2 && isPh(xw[0].payload[0].so_pxk) && xw[0].payload[0].so_pxk === xw[0].payload[1].so_pxk && xw[0].op === 'upsert' &&
  xw[0].ops.some(o => o[0] === 'select' && /so_pxk/.test(o[1])), xw);
ok('...stored under one real number, never a placeholder', JSON.stringify(await stored()) === '["T0001/AH26/12-150","T0002/AH26/12-150"]', await stored());
ok('...status says "Đã lưu 2 dòng vào phiếu AH26/12-150"', (await status()) === 'Đã lưu 2 dòng vào phiếu AH26/12-150', await status());

// two lines, one after the other with Enter
await freshXk();
await typeIn(P, 'ma_stt', 'T0001'); await key('Enter'); await idle();
ok('Enter on line 1: empty Số PXK sent as a placeholder', (await xkw()).length === 1 && isPh((await xkw())[0].payload[0].so_pxk), await xkw());
ok('...the next add row has the REAL number in its Số PXK cell', (await val(P, 0, 'so_pxk')) === 'AH26/12-150', await val(P, 0, 'so_pxk'));
ok('...and the status line names the phiếu (not overwritten by the typing hint)', (await status()) === 'Đã lưu 1 dòng vào phiếu AH26/12-150', await status());
const c0 = await confirms(), k0 = await ev(`pxkChecks`);
await typeIn(P, 'ma_stt', 'T0002'); await key('Enter'); await idle();
xw = await xkw();
ok('Enter on line 2: it carries the real number and NO placeholder', xw.length === 2 && xw[1].payload[0].so_pxk === 'AH26/12-150' && !xw[1].payload.some(p => String(p.so_pxk).startsWith('#')), xw[1]);
ok('...no confirm and no database check for a number this tab saved itself', (await confirms()) === c0 && (await ev(`pxkChecks`)) === k0, [await confirms() - c0, await ev(`pxkChecks`) - k0]);
ok('...both lines are in one phiếu', JSON.stringify(await stored()) === '["T0001/AH26/12-150","T0002/AH26/12-150"]', await stored());
ok('...the third row also carries the number', (await val(P, 0, 'so_pxk')) === 'AH26/12-150');

// mixed save: one typed number, one empty
await freshXk();
await ev(`paste('${P} tr.addrow [name=ma_stt]', 'T0001\\nT0002')`); await idle();
await setIn(P, 0, 'so_pxk', 'PXK-TAY');
await click(P + ' [data-act=saveall]'); await idle();
xw = await xkw();
ok('Lưu tất cả with one typed and one empty Số PXK: typed kept, empty gets the placeholder, status counts the issued line only',
  xw[0].payload[0].so_pxk === 'PXK-TAY' && isPh(xw[0].payload[1].so_pxk) && (await status()) === 'Đã lưu 1 dòng vào phiếu AH26/12-150' && JSON.stringify(await stored()) === '["T0001/PXK-TAY","T0002/AH26/12-150"]', [xw, await status()]);

// ===== 5. retries: a lost answer never makes a second phiếu =====
await freshXk();
await typeIn(P, 'ma_stt', 'T0001');
await ev(`cfg.lose=true`); await key('Enter'); await idle();
ok('lost answer: the lost-connection message, row stays', (await status()) === LOST && (await val(P, 0, 'ma_stt')) === 'T0001', await status());
await key('Enter'); await idle();
xw = await xkw();
ok('retry: the stored number is read back first, so the retry sends the REAL number (no new placeholder) and the SAME client_id', xw.length === 2 && isPh(xw[0].payload[0].so_pxk) &&
  xw[1].payload[0].so_pxk === 'AH26/12-150' && xw[0].payload[0].client_id === xw[1].payload[0].client_id, xw);
ok('retry: exactly one phiếu, one line, one number used (150, not 151)', JSON.stringify(await stored()) === '["T0001/AH26/12-150"]' && (await ev(`cfg.pxk`)) === 151, [await stored(), await ev(`cfg.pxk`)]);
ok('retry: the answer lists no line (already stored), so the number is read back by client_id: next row has it, status says it', (await val(P, 0, 'so_pxk')) === 'AH26/12-150' && (await status()) === 'Đã lưu 1 dòng vào phiếu AH26/12-150', [await val(P, 0, 'so_pxk'), await status()]);
// an EDITED retry is a new line
await freshXk();
await typeIn(P, 'ma_stt', 'T0001');
await ev(`cfg.lose=true`); await key('Enter'); await idle();
await typeIn(P, 'ghi_chu', 'sửa'); await key('Enter'); await idle();
xw = await xkw();
ok('edited retry: a NEW client_id, so the edited line is stored too (a visible duplicate, as before)', xw.length === 2 && xw[0].payload[0].client_id !== xw[1].payload[0].client_id && (await stored()).length === 2 &&
  (await ev(`store.xuat_kho.every(r=>!String(r.so_pxk).startsWith('#'))`)), [xw.map(w => w.payload[0].client_id), await stored()]);
ok('...and it joins the SAME phiếu as the stored line (no split into 150 / 151)', JSON.stringify(await stored()) === '["T0001/AH26/12-150","T0001/AH26/12-150"]' && (await val(P, 0, 'so_pxk')) === 'AH26/12-150' && (await ev(`cfg.pxk`)) === 151, [await stored(), await val(P, 0, 'so_pxk')]);
// the signature itself
const sig = await ev(`(()=>{const a=clientId({},{x:1,so_pxk:'#aaa'}),m={};const c1=clientId(m,{x:1,so_pxk:'#aaa'}),c2=clientId(m,{x:1,so_pxk:'#bbb'}),c3=clientId(m,{x:1,so_pxk:'PXK-1'}),c4=clientId(m,{x:1,so_pxk:'PXK-2'}),c5=clientId(m,{x:2,so_pxk:'PXK-2'});
  return {ph:c1===c2,typed:c3!==c2&&c3!==c4&&c4!==c5,same:clientId(m,{x:2,so_pxk:'PXK-2'})===c5}})()`);
ok('clientId: a placeholder counts as a constant; a typed Số PXK or any other edited cell is a change', sig.ph && sig.typed && sig.same, sig);

// ===== 6. bulk dialog =====
await freshXk(); await ev(`cancelAll('xk')`); await idle();
await click(P + ' [data-act=bulk]'); await idle();
await ev(`(f=>{f.elements.list.value='T0001, T0002'})(document.querySelector('#dlg form'))`);
await ev(`document.querySelector('#dlg form').requestSubmit()`); await idle();
xw = await xkw();
ok('bulk with empty Số PXK: ONE request, both lines carry the same placeholder, the number is asked back', xw.length === 1 && xw[0].payload.length === 2 && isPh(xw[0].payload[0].so_pxk) &&
  xw[0].payload[0].so_pxk === xw[0].payload[1].so_pxk && xw[0].ops.some(o => o[0] === 'select' && /so_pxk/.test(o[1])), xw);
ok('bulk: stored under one real number, toast says it, dialog closed', JSON.stringify(await stored()) === '["T0001/AH26/12-150","T0002/AH26/12-150"]' && (await toastText()) === 'Đã thêm 2 dòng xuất kho vào phiếu AH26/12-150.' && !(await ev(`document.getElementById('dlg').open`)), [await stored(), await toastText()]);
await freshXk(); await ev(`cancelAll('xk')`); await idle();
await click(P + ' [data-act=bulk]'); await idle();
await ev(`(f=>{f.elements.list.value='T0001, T0002'})(document.querySelector('#dlg form'))`);
await ev(`cfg.lose=true;document.querySelector('#dlg form').requestSubmit()`); await idle();
await ev(`document.querySelector('#dlg form').requestSubmit()`); await idle();
xw = await xkw();
ok('bulk, answer lost, Thêm again: real number on the retry, same client_ids, still ONE phiếu with 2 lines (no number burnt)', xw.length === 2 && xw[1].payload[0].so_pxk === 'AH26/12-150' &&
  JSON.stringify(xw[0].payload.map(p => p.client_id)) === JSON.stringify(xw[1].payload.map(p => p.client_id)) && JSON.stringify(await stored()) === '["T0001/AH26/12-150","T0002/AH26/12-150"]' && (await ev(`cfg.pxk`)) === 151 &&
  (await toastText()) === 'Đã thêm 2 dòng xuất kho vào phiếu AH26/12-150.', [await stored(), await toastText()]);
// bulk with a typed number that already has lines
await freshXk(); await ev(`cancelAll('xk');store.xuat_kho=[{client_id:'old1',loai:'GCN',ma_stt:'T0001',so_pxk:'PXK-77'},{client_id:'old2',loai:'GCN',ma_stt:'T0002',so_pxk:'PXK-77'}]`); await idle();
await click(P + ' [data-act=bulk]'); await idle();
await ev(`(f=>{f.elements.list.value='T0001';f.elements.so_pxk.value='PXK-77'})(document.querySelector('#dlg form'))`);
await ev(`cfg.yes=false;confirmCalls=0;document.querySelector('#dlg form').requestSubmit()`); await idle();
ok('bulk with a typed Số PXK that has lines: one confirm, No saves nothing and keeps the dialog', (await confirms()) === 1 && (await xkw()).length === 0 && await ev(`document.getElementById('dlg').open`), [await confirms(), await xkw()]);
await ev(`cfg.yes=true;document.querySelector('#dlg form').requestSubmit()`); await idle();
ok('...Yes saves it', (await xkw()).length === 1 && (await xkw())[0].payload[0].so_pxk === 'PXK-77' && !(await ev(`document.getElementById('dlg').open`)), await xkw());

// ===== 7. a typed Số PXK that already has lines =====
await freshXk();
await ev(`store.xuat_kho=[1,2,3].map(i=>({client_id:'old'+i,loai:'GCN',ma_stt:'T0001',so_pxk:'PXK-90'}))`);
await typeIn(P, 'so_pxk', 'PXK-90'); await typeIn(P, 'ma_stt', 'T0001');
await ev(`cfg.yes=false;confirmCalls=0;lastConfirm=null;pxkChecks=0`); await key('Enter'); await idle();
ok('typed Số PXK with 3 lines: exactly one confirm with the exact question', (await confirms()) === 1 && (await ev(`lastConfirm`)) === 'Số PXK PXK-90 đã có 3 dòng trong sổ. Thêm các dòng này vào phiếu PXK-90?', await ev(`lastConfirm`));
ok('...one query, this number in every sổ (one series)', (await ev(`pxkChecks`)) === 1 && JSON.stringify(await ev(`lastPxkOps`)) === '[["select","so_pxk,client_id,loai"],["in","so_pxk",["PXK-90"]]]', await ev(`lastPxkOps`));
ok('...No: nothing saved, the row and its values are kept', (await xkw()).length === 0 && (await nRows(P)) === 1 && (await val(P, 0, 'ma_stt')) === 'T0001' && (await val(P, 0, 'so_pxk')) === 'PXK-90', await xkw());
await ev(`cfg.yes=true;confirmCalls=0`); await key('Enter'); await idle();
ok('...Yes: saved with the typed number, exactly one confirm', (await confirms()) === 1 && (await xkw()).length === 1 && (await xkw())[0].payload[0].so_pxk === 'PXK-90', [await confirms(), await xkw()]);
ok('...the next row carries PXK-90, and a second line of that phiếu never asks again', (await val(P, 0, 'so_pxk')) === 'PXK-90', await val(P, 0, 'so_pxk'));
const k1 = await ev(`pxkChecks`);
await typeIn(P, 'ma_stt', 'T0002'); await key('Enter'); await idle();
ok('...second line: saved, no confirm, no new database check', (await xkw()).length === 2 && (await confirms()) === 1 && (await ev(`pxkChecks`)) === k1, [(await xkw()).length, await confirms(), await ev(`pxkChecks`) - k1]);
// a typed number that is new
await freshXk();
await typeIn(P, 'so_pxk', 'PXK-NEW'); await typeIn(P, 'ma_stt', 'T0001');
await ev(`confirmCalls=0;pxkChecks=0`); await key('Enter'); await idle();
ok('typed Số PXK with no lines yet: checked once, no confirm, saved', (await confirms()) === 0 && (await ev(`pxkChecks`)) === 1 && (await xkw()).length === 1, [await confirms(), await ev(`pxkChecks`)]);
// a lost answer on a typed number: the retry must not mistake its own stored line for "someone else's"
await freshXk();
await typeIn(P, 'so_pxk', 'PXK-88'); await typeIn(P, 'ma_stt', 'T0001');
await ev(`confirmCalls=0;cfg.lose=true`); await key('Enter'); await idle();
await key('Enter'); await idle();
ok('typed number, answer lost, retry: its own stored line does not trigger the confirm; one line stored', (await confirms()) === 0 && (await ev(`store.xuat_kho.length`)) === 1 && (await xkw()).length === 2, [await confirms(), await stored()]);

// 7a: the number exists in ANOTHER sổ -> still asks, naming it
await freshXk();
await ev(`store.xuat_kho=[{client_id:'dc1',loai:'DC',ma_stt:'T0001',so_pxk:'PXK-DC'}]`);
await typeIn(P, 'so_pxk', 'PXK-DC'); await typeIn(P, 'ma_stt', 'T0001');
await ev(`cfg.yes=false;confirmCalls=0;lastConfirm=null`); await key('Enter'); await idle();
ok('typed Số PXK that exists in another sổ: asked, the question names that sổ, No saves nothing', (await confirms()) === 1 &&
  (await ev(`lastConfirm`)) === 'Số PXK PXK-DC đã có 1 dòng trong sổ (Điều chuyển). Thêm các dòng này vào phiếu PXK-DC?' && (await xkw()).length === 0, await ev(`lastConfirm`));
// 7b: '#' is placeholder syntax
await ev(`cfg.yes=true`);
await typeIn(P, 'so_pxk', '#abc'); await key('Enter'); await idle();
ok('typed Số PXK starting with #: refused with a clear message, nothing sent', (await status()) === 'Số PXK không được bắt đầu bằng #.' && (await xkw()).length === 0 &&
  (await ev(`document.querySelector('${P} .addrow [name=so_pxk]').getAttribute('aria-invalid')`)) === 'true', await status());
await ev(`cancelAll('xk')`); await idle();
await click(P + ' [data-act=bulk]'); await idle();
await ev(`(f=>{f.elements.list.value='T0001';f.elements.so_pxk.value='#x';f.requestSubmit()})(document.querySelector('#dlg form'))`); await idle();
ok('bulk with # in Số PXK: refused in the dialog', (await ev(`document.querySelector('#dlg .error').textContent`)) === 'Số PXK không được bắt đầu bằng #.' && (await xkw()).length === 0 && await ev(`document.getElementById('dlg').open`));
await ev(`document.getElementById('dlg').close()`);
await ev(`state.lists.xk.rows=[{id:5,version:1,loai:'GCN',ma_stt:'T0001',so_pxk:'PXK-1'}];openForm('xk',state.lists.xk.rows[0])`); await idle();
await ev(`(f=>{f.elements.so_pxk.value='#zz';f.requestSubmit()})(document.querySelector('#dlg form'))`); await idle();
ok('Sửa with # in Số PXK: refused in the form, no write, button still usable', (await ev(`document.querySelector('#dlg .error').textContent`)) === 'Số PXK không được bắt đầu bằng #.' && (await xkw()).length === 0 && !(await ev(`document.querySelector('#dlg [type=submit]').disabled`)));
await ev(`document.getElementById('dlg').close()`);

// ===== 7. retry batch joins the stored phiếu; other open rows; read-back =====
await freshXk();
await ev(`paste('${P} tr.addrow [name=ma_stt]', 'T0001\\nT0002')`); await idle();
await ev(`cfg.lose=true`); await click(P + ' [data-act=saveall]'); await idle();
await setIn(P, 0, 'ghi_chu', 'sửa dòng đầu');
await click(P + ' [data-act=saveall]'); await idle();
ok('lost answer, the FIRST line edited, Lưu tất cả: the edited line joins the stored number (not 151); the other line is not stored twice',
  JSON.stringify(await stored()) === '["T0001/AH26/12-150","T0002/AH26/12-150","T0001/AH26/12-150"]' && (await ev(`cfg.pxk`)) === 151 && (await status()) === 'Đã lưu 2 dòng vào phiếu AH26/12-150', [await stored(), await status()]);
// other open rows get the real number
await freshXk();
await ev(`paste('${P} tr.addrow [name=ma_stt]', 'T0001\\nT0002\\nT0001')`); await idle();
await ev(`document.querySelector('${P} tr.addrow [name=ma_stt]').focus()`); await key('Enter'); await idle();
ok('Enter on row 1 of 3: the 2 rows still open get the real number in their empty Số PXK cell',
  (await nRows(P)) === 2 && (await val(P, 0, 'so_pxk')) === 'AH26/12-150' && (await val(P, 1, 'so_pxk')) === 'AH26/12-150', [await val(P, 0, 'so_pxk'), await val(P, 1, 'so_pxk')]);
await setIn(P, 1, 'so_pxk', '');
await click(P + ' [data-act=saveall]'); await idle();
xw = await xkw();
ok('...the first carries the number, the one whose cell was cleared starts another phiếu', xw[1].payload[0].so_pxk === 'AH26/12-150' && isPh(xw[1].payload[1].so_pxk) && JSON.stringify(await stored()) === '["T0001/AH26/12-150","T0002/AH26/12-150","T0001/AH26/12-151"]', await stored());
// a failing read-back is a visible warning, ids chunked by 100
await freshXk();
await typeIn(P, 'ma_stt', 'T0001');
await ev(`cfg.lose=true`); await key('Enter'); await idle();
await ev(`window.__h=window.handle;window.handle=q=>q.t==='xuat_kho'&&q.ops.some(o=>o[0]==='in'&&o[1]==='client_id')?{data:null,error:{message:'Failed to fetch'}}:__h(q)`);
await key('Enter'); await idle();
ok('retry where the read-back of the number fails: the retry itself is refused with the error, nothing new written', (await xkw()).length === 1 && /Không kết nối/.test(await status()), [await status(), (await xkw()).length]);
await ev(`window.handle=__h`);
// the answer lacks a placeholder line and the read-back fails: a warning, not a failed save
await ev(`window.__h=window.handle;window.handle=q=>q.t==='xuat_kho'&&q.ops.some(o=>o[0]==='in'&&o[1]==='client_id')?{data:null,error:{message:'Failed to fetch'}}:__h(q);(async()=>{const r=[{client_id:'z',loai:'GCN',so_pxk:'#q'}];window.__r2=await realPxk(r,[],r)})()`); await idle();
ok('number read-back fails after a good save: a warning that says the lines are saved, the number left empty', /^Cảnh báo: đã lưu, nhưng chưa đọc lại được số PXK/.test(await ev(`__r2.warn`)) && (await ev(`__r2.so`)) === '', await ev(`__r2`));
await ev(`window.handle=__h`);
await freshXk();
await setIn(P, 0, 'ma_stt', 'T0001');
await ev(`window.__w=window.onWrite;window.onWrite=q=>{if(q.ops.some(o=>o[0]==='upsert')){const r=__w(q);return{data:[],error:null}}return __w(q)};window.__h=window.handle;window.handle=q=>q.t==='xuat_kho'&&q.ops.some(o=>o[0]==='in'&&o[1]==='client_id')?{data:null,error:{message:'Failed to fetch'}}:__h(q)`);
await click(P + ' [data-act=saveall]'); await idle();
ok('save ok but its answer lacks the line and the read-back fails: status shows the warning (error colour), the row is saved once, not shown as failed', /^Cảnh báo: đã lưu/.test(await status()) && await ev(`document.querySelector('${P} .status').classList.contains('error')`) && (await ev(`store.xuat_kho.length`)) === 1 && (await nRows(P)) === 0, await status());
await ev(`window.handle=__h;window.onWrite=__w`);
// 150 lines retried: read-back in chunks of 100
await freshXk();
await ev(`window.cidQs=[];window.__h=window.handle;window.handle=q=>{const i=q.ops.find(o=>o[0]==='in'&&o[1]==='client_id');if(q.t==='xuat_kho'&&i)cidQs.push(i[2].length);return __h(q)}`);
await ev(`(async()=>{const rows=Array.from({length:150},(_,i)=>({client_id:'c'+i}));store.xuat_kho=rows.map(r=>({...r,so_pxk:'AH26/12-150'}));await realPxk(rows.map(r=>({...r,so_pxk:'#z',loai:'GCN'})),[],rows.map(r=>({...r,so_pxk:'#z',loai:'GCN'})))})()`);
ok('read-back of 150 client_ids: 2 queries (100 + 50)', JSON.stringify(await ev(`cidQs`)) === '[100,50]', await ev(`cidQs`));
await ev(`window.handle=__h`);
// differing numbers in one save: warned
await ev(`(async()=>{window.__r=await realPxk([{client_id:'a',loai:'GCN',so_pxk:'#q'},{client_id:'b',loai:'GCN',so_pxk:'#q'}],[{client_id:'a',so_pxk:'AH26/12-7'},{client_id:'b',so_pxk:'AH26/12-8'}],[{client_id:'a',loai:'GCN',so_pxk:'#q'},{client_id:'b',loai:'GCN',so_pxk:'#q'}])})()`);
ok('numbers that differ inside one save: "Cảnh báo: các dòng được cấp nhiều số PXK khác nhau: A, B"', (await ev(`__r.warn`)) === 'Cảnh báo: các dòng được cấp nhiều số PXK khác nhau: AH26/12-7, AH26/12-8', await ev(`__r`));

// ===== 5. Mã STT collision: only a seeded code is renumbered =====
await ev(`showTab('lsx');cancelAll('lsx');writes.length=0;mx=41;window.heldElsewhere=()=>new Set()`); await idle();
for (let i = 0; i < 2; i++) { await click(L + ' [data-act=add]'); await idle(); }
await waitFor(`[...document.querySelectorAll('${L} tr.addrow [name=ma_stt]')].every(i=>i.value)`);
for (let i = 0; i < 2; i++) await setIn(L, i, 'ten_mat_hang', 'Bản mã');
await setIn(L, 1, 'ma_stt', 'T0043'); // typed: the same text as the seeded one, but typed
ok('typing in Mã STT clears the "seeded" mark', await ev(`document.querySelectorAll('${L} tr.addrow')[1].dataset.seeded===undefined && document.querySelectorAll('${L} tr.addrow')[0].dataset.seeded==='T0042'`));
await ev(`mx=60;cfg.err={code:'23505',message:'duplicate key',details:'Key (loai, ma_stt)=(GCN, T0043) already exists.'}`);
await click(L + ' [data-act=saveall]'); await idle(); await idle();
ok('conflict on a code the user typed (named in the error detail): nothing renumbered, the plain duplicate message',
  JSON.stringify(await ev(`[...document.querySelectorAll('${L} tr.addrow [name=ma_stt]')].map(i=>i.value)`)) === '["T0042","T0043"]' && (await status(L)).startsWith('Mã STT này đã có trong sổ'), [await status(L)]);
await ev(`cfg.err={code:'23505',message:'duplicate key',details:'Key (loai, ma_stt)=(GCN, T0042) already exists.'}`);
await click(L + ' [data-act=saveall]'); await idle();
await waitFor(`document.querySelector('${L} tr.addrow [name=ma_stt]').value==='T0061'`);
ok('conflict on a seeded code (named in the detail): the seeded row is renumbered, the typed one kept, friendly message',
  JSON.stringify(await ev(`[...document.querySelectorAll('${L} tr.addrow [name=ma_stt]')].map(i=>i.value)`)) === '["T0061","T0043"]' && (await status(L)) === COLLIDE, [await status(L)]);
await ev(`cfg.err=null;cancelAll('lsx')`); await idle();

// ===== 8. heldElsewhere =====
ok('heldElsewhere is a stub returning an empty Set', await ev(`(()=>{const f=Function('return heldElsewhere')();return typeof f==='function'&&f('xk','so_pxk') instanceof Set&&f('xk','so_pxk').size===0&&f('lsx','ma_stt').size===0})()`));
await freshXk();
await ev(`window.heldElsewhere=(k,f)=>k==='xk'&&f==='so_pxk'?new Set(['PXK-5']):new Set()`);
await typeIn(P, 'so_pxk', 'PXK-5'); await typeIn(P, 'ma_stt', 'T0001');
await key('Enter'); await idle();
ok('a typed Số PXK held by someone else: "đang được người khác nhập", nothing saved, row kept, the cell marked',
  (await status()) === 'Số PXK PXK-5 đang được người khác nhập.' && (await xkw()).length === 0 && (await nRows(P)) === 1 &&
  (await ev(`document.querySelector('${P} .addrow [name=so_pxk]').getAttribute('aria-invalid')`)) === 'true', await status());
await ev(`window.heldElsewhere=()=>new Set()`); await key('Enter'); await idle();
ok('...free again: saved', (await xkw()).length === 1);
await ev(`showTab('lsx');cancelAll('lsx');window.mx=41;window.heldElsewhere=(k,f)=>k==='lsx'&&f==='ma_stt'?new Set(['T0042']):new Set()`); await idle();
await click(L + ' [data-act=add]'); await idle();
await waitFor(`document.querySelector('${L} tr.addrow [name=ma_stt]').value`);
ok('an automatic Mã STT skips numbers other people are typing now (T0042 held -> T0043)', (await val(L, 0, 'ma_stt')) === 'T0043', await val(L, 0, 'ma_stt'));
await ev(`window.heldElsewhere=()=>new Set();cancelAll('lsx')`); await idle();

// ===== 9. plain Lệnh SX / Bàn giao saves are unchanged =====
await ev(`showTab('lsx');cancelAll('lsx');writes.length=0;mx=41`); await idle();
await click(L + ' [data-act=add]'); await idle();
await waitFor(`document.querySelector('${L} tr.addrow [name=ma_stt]').value`);
await typeIn(L, 'ten_mat_hang', 'Bản mã'); await key('Enter'); await idle();
let lw = (await ev(`writes.filter(w=>w.t==='lenh_sx')`))[0];
ok('Lệnh SX Enter: a plain insert, no select, no client_id / so_pxk / version in the row', lw.op === 'insert' && !lw.ops.some(o => o[0] === 'select') && !('client_id' in lw.payload[0]) && !('so_pxk' in lw.payload[0]) && !('version' in lw.payload[0]), lw);
ok('Lệnh SX: no Số PXK placeholder text on its add row', await ev(`!document.querySelector('${L} tr.addrow [placeholder="Tự cấp khi lưu"]')`));
await ev(`cancelAll('lsx');showTab('bg');cancelAll('bg')`); await idle();
await click(B + ' [data-act=add]'); await idle();
await typeIn(B, 'ma_stt', 'T0001'); await key('Enter'); await idle();
const bw = (await ev(`writes.filter(w=>w.t==='ban_giao')`))[0];
ok('Bàn giao Enter: a plain insert, no select, no placeholder', bw && bw.op === 'insert' && !bw.ops.some(o => o[0] === 'select') && !JSON.stringify(bw.payload).includes('#'), bw);

ok('no console errors', app.errors().length === 0, app.logs);
await done();
