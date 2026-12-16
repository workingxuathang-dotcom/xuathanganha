// Typed numbers and dates (vi-VN text boxes in an en-US Chrome), one save path for Enter and Lưu tất cả,
// Xuất kho retries that never double a line, Sửa of a row that is gone, logout.
import { openApp, ok, done } from './cdp.mjs';

const FAKE = `window.mx=41;Object.assign(cfg,{lose:false,upd:null,allDelay:0});window.rpcs=[];
const LSX={T0001:{ma_stt:'T0001',ten_mat_hang:'Bản mã',so_luong:12,trong_luong_rieng:'94.2'},T0002:{ma_stt:'T0002',ten_mat_hang:'B2',so_luong:1,trong_luong_rieng:'1'}};
const ROWS=[{id:100,loai:'GCN',ma_stt:'T0040',so_lenh_sx:'LSX-01',ten_mat_hang:'Bản mã',so_luong:12,trong_luong_rieng:94.2,tong_khoi_luong:1130.4},
  {id:99,loai:'GCN',ma_stt:'T0039',so_lenh_sx:'LSX-01',ten_mat_hang:'Bản mã',so_luong:3,trong_luong_rieng:0.09,tong_khoi_luong:0.27},
  {id:98,loai:'GCN',ma_stt:'T0038',so_lenh_sx:'LSX-01',ten_mat_hang:'Bản mã',so_luong:1,trong_luong_rieng:1.234,tong_khoi_luong:1.234},
  {id:97,loai:'GCN',ma_stt:'T0037',so_lenh_sx:'LSX-01',ten_mat_hang:'Bản mã',so_luong:1,trong_luong_rieng:1e-7,tong_khoi_luong:1e-7}];
cfg.delay=()=>cfg.allDelay;
// lose: the write reaches the database, then the answer is lost (as a dropped connection looks to supabase-js)
window.onWrite=q=>{const w=q.ops.find(o=>['insert','upsert','update'].includes(o[0]));if(!w)return;
  if(cfg.lose&&w[0]!=='update'){cfg.lose=false;fakeWrite(q,w);throw new TypeError('Failed to fetch');}
  if(cfg.upd&&w[0]==='update')return cfg.upd;};
window.handle=function(q){const has=op=>q.ops.find(o=>o[0]===op);
  if(q.t.startsWith('rpc:')){rpcs.push({f:q.t.slice(4),args:q.args});return{data:[],error:null,count:0};}
  if(q.t==='lenh_sx'&&has('filter')){const n=+has('filter')[3].match(/\\{(\\d)\\}/)[1];return{data:n===4?[{ma_stt:'T'+String(mx).padStart(4,'0')}]:[],error:null};}
  if(q.t==='lenh_sx'&&has('in'))return{data:has('in')[2].filter(m=>LSX[m]).map(m=>LSX[m]),error:null};
  if(q.t==='lenh_sx'&&has('maybeSingle')){const e=q.ops.filter(o=>o[0]==='eq').find(o=>o[1]==='ma_stt');return{data:LSX[e[2]]||null,error:null};}
  if(q.t==='ban_giao'||q.t==='xuat_kho')return{data:[],error:null};
  return{data:ROWS,error:null,count:ROWS.length};};`;
const L = '#panel-lsx', P = '#panel-xk', X = '#panel-baocao';
const LOST = 'Mất kết nối khi lưu; có thể đã lưu. Bấm Lưu lại: không tạo dòng trùng.';

const app = await openApp({ fake: FAKE });
const { ev, key, type, click, idle, waitFor } = app;
const status = (p = L) => ev(`document.querySelector('${p} .status').textContent`);
const val = (p, name) => ev(`document.querySelector('${p} .addrow [name=${name}]').value`);
const typeIn = async (p, name, t) => { await ev(`(i=>{i.focus();i.select()})(document.querySelector('${p} .addrow [name=${name}]'))`); await type(t); };
const nWrites = () => ev(`writes.length`);
const lastPayload = () => ev(`[].concat(writes.at(-1).payload)[0]`);
// A fresh Lệnh SX add row (Mã STT seeded), Tên mặt hàng filled.
async function freshLsx() {
  await ev(`showTab('lsx');cancelAll('lsx')`); await idle();
  await click(L + ' [data-act=add]'); await idle();
  await waitFor(`document.querySelector('${L} .addrow [name=ma_stt]').value`);
  await typeIn(L, 'ten_mat_hang', 'Bản mã');
}
// Type into Trọng lượng riêng of a fresh row, Enter: { n: writes sent, p: the row sent }
async function enterTlr(t) {
  await freshLsx();
  await typeIn(L, 'trong_luong_rieng', t);
  const n0 = await nWrites();
  await key('Enter'); await idle();
  const n = (await nWrites()) - n0;
  return { n, p: n ? await lastPayload() : null };
}

// ===== typed numbers =====
for (const [t, want] of [['0,09', 0.09], ['1,5', 1.5], ['1.130,4', 1130.4], ['1130.4', 1130.4], ['1,234', 1.234], ['1.234', 1.234], ['1,130.4', 1130.4], ['1.234.567', 1234567], ['-0,125', -0.125]]) {
  const r = await enterTlr(t);
  ok(`typed "${t}" in Trọng lượng riêng -> saved ${want}`, r.n === 1 && r.p.trong_luong_rieng === want, r);
}
// typed boxes are strict: what a person would not mean as a number is flagged, never guessed
for (const t of ['-', '1 2', '1e3', '1.23.4', '1,2,3', '9'.repeat(400)]) {
  const r = await enterTlr(t);
  ok(`typed ${JSON.stringify(t.length > 20 ? t.slice(0, 5) + '… (400 digits)' : t)} in Trọng lượng riêng: flagged, no write`, r.n === 0 && (await status()).includes('không đọc được'), [r, await status()]);
}
let r = await enterTlr('abc');
ok('typed "abc" in Trọng lượng riêng: no write, row error names the cell', r.n === 0 && (await status()).includes('không đọc được') && (await status()).includes('Trọng lượng riêng') &&
  await ev(`document.querySelector('${L} .addrow').classList.contains('bad')`), [r, await status()]);
await freshLsx();
await typeIn(L, 'trong_luong_rieng', '1,130');
await ev(`document.querySelector('${L} .addrow [name=ghi_chu]').focus()`);
ok('typed "1,130" then leaving the cell shows 1,13 (a typed lone comma is decimal)', (await val(L, 'trong_luong_rieng')) === '1,13', await val(L, 'trong_luong_rieng'));
await typeIn(L, 'so_luong', '2');
ok('Số lượng 2 x 1,13 -> Tổng KL shows 2,26', (await val(L, 'tong_khoi_luong')) === '2,26', await val(L, 'tong_khoi_luong'));
ok('number boxes are text boxes with a decimal keypad', await ev(`(i=>i.type==='text'&&i.inputMode==='decimal')(document.querySelector('${L} .addrow [name=so_luong]'))`));

// ===== dates =====
await freshLsx();
ok('a new row shows today as 14/12/2026 (dd/mm/yyyy text box)', (await val(L, 'ngay_ban_hanh')) === '14/12/2026' &&
  await ev(`(i=>i.type==='text'&&i.placeholder==='dd/mm/yyyy')(document.querySelector('${L} .addrow [name=ngay_ban_hanh]'))`), await val(L, 'ngay_ban_hanh'));
await typeIn(L, 'ngay_ban_hanh', '05/01/2026');
let n0 = await nWrites();
await key('Enter'); await idle();
ok('typed 05/01/2026 -> 2026-01-05 (day first)', (await nWrites()) - n0 === 1 && (await lastPayload()).ngay_ban_hanh === '2026-01-05', await lastPayload());
await freshLsx();
await typeIn(L, 'ngay_ban_hanh', '5-1-26');
await ev(`document.querySelector('${L} .addrow [name=ghi_chu]').focus()`);
ok('typed 5-1-26 then leaving the cell shows 05/01/2026', (await val(L, 'ngay_ban_hanh')) === '05/01/2026', await val(L, 'ngay_ban_hanh'));
await typeIn(L, 'ngay_ban_hanh', '31/02/2026');
n0 = await nWrites();
await key('Enter'); await idle();
ok('typed 31/02/2026: no write, error', (await nWrites()) === n0 && (await status()).includes('không đọc được'), await status());
await freshLsx();
await ev(`paste('${L} tr.addrow [name=ngay_ban_hanh]', '1/5/2026')`);
ok('single-cell paste 1/5/2026 (en-US Excel) shows 05/01/2026', (await val(L, 'ngay_ban_hanh')) === '05/01/2026', await val(L, 'ngay_ban_hanh'));
await freshLsx();
await ev(`paste('${L} tr.addrow [name=so_lenh_sx]', 'LSX-P\\t\\t1')`);
ok('a pasted empty date stays empty', (await val(L, 'ngay_ban_hanh')) === '', await val(L, 'ngay_ban_hanh'));
n0 = await nWrites();
await ev(`document.querySelector('${L} .addrow [name=so_lenh_sx]').focus()`); await key('Enter'); await idle();
ok('...and is saved as null', (await nWrites()) - n0 === 1 && (await lastPayload()).ngay_ban_hanh === null, await lastPayload());

// ===== a flagged cell stays flagged until it is edited =====
for (const [name, junk] of [['so_luong', 'abc'], ['ngay_ban_hanh', 'xx']]) {
  await freshLsx();
  await ev(`paste('${L} tr.addrow [name=${name}]', '${junk}')`);
  await ev(`document.querySelector('${L} .addrow [name=${name}]').focus()`);
  await ev(`document.querySelector('${L} .addrow [name=ghi_chu]').focus()`);
  n0 = await nWrites();
  await key('Enter'); await idle();
  ok(`pasted "${junk}" into ${name}, cell entered and left: still no write, error shown`, (await nWrites()) === n0 && (await status()).includes('không đọc được'), await status());
}
await freshLsx();
await ev(`paste('${L} tr.addrow [name=trong_luong_rieng]', '1e400')`);
n0 = await nWrites();
await key('Enter'); await idle();
ok('pasted 1e400 (Infinity): flagged, no write', (await nWrites()) === n0 && (await status()).includes('không đọc được'), await status());
// syncWeight writing a good value into a flagged cell clears the flag
await freshLsx();
await ev(`paste('${L} tr.addrow [name=tong_khoi_luong]', 'abc')`);
await typeIn(L, 'trong_luong_rieng', '2');
await typeIn(L, 'so_luong', '3');
n0 = await nWrites();
await key('Enter'); await idle();
ok('Tổng KL flagged, then filled by SL x TLR (6): flag gone, saved', (await nWrites()) - n0 === 1 && (await lastPayload()).tong_khoi_luong === 6, [await status(), await nWrites() - n0]);
// dates: text keyboard, ddmmyyyy, years 1990-2100
await freshLsx();
ok('date boxes use the text keyboard (iOS numeric pads have no "/")', await ev(`document.querySelector('${L} .addrow [name=ngay_ban_hanh]').inputMode==='text'`));
await typeIn(L, 'ngay_ban_hanh', '05012026');
n0 = await nWrites();
await key('Enter'); await idle();
ok('typed 05012026 -> 2026-01-05', (await nWrites()) - n0 === 1 && (await lastPayload()).ngay_ban_hanh === '2026-01-05', await lastPayload());
await freshLsx();
await typeIn(L, 'ngay_ban_hanh', '05/01/0202');
n0 = await nWrites();
await key('Enter'); await idle();
ok('typed 05/01/0202 (year out of 1990-2100): flagged, no write', (await nWrites()) === n0 && (await status()).includes('không đọc được'), await status());
// a failure while reading the row never leaves the tab stuck in "saving"
await freshLsx();
await ev(`document.querySelector('${L} .addrow [name=ghi_chu]').remove()`);
await key('Enter'); await idle();
ok('an error while reading the row: error shown, the tab is not stuck saving, inputs editable', !(await ev(`state.lists.lsx.saving`)) &&
  (await ev(`document.querySelector('${L} .status').classList.contains('error')`)) && !(await ev(`document.querySelector('${L} .addrow input').readOnly`)));
await ev(`cancelAll('lsx')`); await idle();

// ===== Enter on an untouched Lệnh SX row =====
await ev(`showTab('lsx');cancelAll('lsx')`); await idle();
await click(L + ' [data-act=add]'); await idle();
await waitFor(`document.querySelector('${L} .addrow [name=ma_stt]').value`);
n0 = await nWrites();
await key('Enter'); await idle();
ok('Enter on an untouched Lệnh SX row (auto Mã STT + today): no write, "dòng trống"', (await nWrites()) === n0 && /dòng trống/i.test(await status()), await status());
await ev(`cancelAll('lsx')`); await idle();

// ===== Sửa =====
const dlgVal = name => ev(`document.querySelector('#dlg form').elements.${name}.value`);
await ev(`openForm('lsx',state.lists.lsx.rows[0])`); await idle();
ok('Sửa shows 94.2 as 94,2 and 1130.4 as 1130,4', (await dlgVal('trong_luong_rieng')) === '94,2' && (await dlgVal('tong_khoi_luong')) === '1130,4', [await dlgVal('trong_luong_rieng'), await dlgVal('tong_khoi_luong')]);
await ev(`(i=>{i.focus();i.select()})(document.querySelector('#dlg form').elements.so_luong)`); await type('10');
ok('Sửa: Số lượng 12 -> 10 recomputes Tổng KL (942), not Trọng lượng riêng', (await dlgVal('tong_khoi_luong')) === '942' && (await dlgVal('trong_luong_rieng')) === '94,2', [await dlgVal('tong_khoi_luong'), await dlgVal('trong_luong_rieng')]);
n0 = await nWrites();
await ev(`document.querySelector('#dlg form').requestSubmit()`); await idle();
let up = await ev(`writes.at(-1)`);
ok('Sửa payload: SL 10, TLR 94.2, TKL 942, update by id with select', (await nWrites()) - n0 === 1 && up.op === 'update' && up.payload.so_luong === 10 && up.payload.trong_luong_rieng === 94.2 && up.payload.tong_khoi_luong === 942 &&
  up.ops.some(o => o[0] === 'select') && (await ev(`document.getElementById('toast').textContent`)) === 'Đã lưu thay đổi.', up);
await ev(`openForm('lsx',state.lists.lsx.rows[1])`); await idle();
ok('Sửa shows 0.09 as 0,09', (await dlgVal('trong_luong_rieng')) === '0,09', await dlgVal('trong_luong_rieng'));
await ev(`document.getElementById('dlg').close()`);
await ev(`openForm('lsx',state.lists.lsx.rows[2])`); await idle();
n0 = await nWrites();
await ev(`document.querySelector('#dlg form').requestSubmit()`); await idle();
ok('Sửa of 1.234 shown as "1,234" saves 1.234 back, not 1234', (await ev(`writes.at(-1).payload.trong_luong_rieng`)) === 1.234, await ev(`writes.at(-1).payload`));
await ev(`openForm('lsx',state.lists.lsx.rows[3])`); await idle();
ok('Sửa shows 1e-7 as 0,0000001, not 0', (await dlgVal('trong_luong_rieng')) === '0,0000001', await dlgVal('trong_luong_rieng'));
await ev(`document.querySelector('#dlg form').requestSubmit()`); await idle();
ok('...and saves 1e-7 back', (await ev(`writes.at(-1).payload.trong_luong_rieng`)) === 1e-7, await ev(`writes.at(-1).payload`));
await ev(`openForm('lsx',state.lists.lsx.rows[0])`); await idle();
await ev(`(i=>{i.focus();i.select()})(document.querySelector('#dlg form').elements.so_luong)`); await type('abc');
n0 = await nWrites();
await ev(`document.querySelector('#dlg form').requestSubmit()`); await idle();
ok('Sửa with "abc" in Số lượng: no write, error, focus on it, dialog open', (await nWrites()) === n0 && (await ev(`document.querySelector('#dlg .error').textContent`)).includes('không đọc được') &&
  (await ev(`document.activeElement.name`)) === 'so_luong' && await ev(`document.getElementById('dlg').open`), await ev(`document.querySelector('#dlg .error').textContent`));
await ev(`document.getElementById('dlg').close()`);
await ev(`toast('');cfg.upd={data:[],error:null};openForm('lsx',state.lists.lsx.rows[0])`); await idle();
n0 = await ev(`qlog.filter(s=>s.includes('range')).length`);
await ev(`document.querySelector('#dlg form').requestSubmit()`); await idle();
ok('Sửa when the update changes no row: error, no "Đã lưu thay đổi", list reloaded', (await ev(`document.querySelector('#dlg .error').textContent`)) === 'Dòng này vừa được người khác sửa hoặc xóa. Danh sách đã tải lại, hãy mở Sửa lại.' &&
  (await ev(`document.getElementById('toast').textContent`)) === '' && (await ev(`qlog.filter(s=>s.includes('range')).length`)) > n0, await ev(`document.querySelector('#dlg .error').textContent`));
await ev(`cfg.upd=null;document.getElementById('dlg').close()`);

// ===== Báo cáo date filters =====
await ev(`bcCache.ttl=0;bc.rep='xn';document.querySelector('${X} input[name=bc][value=xn]').checked=true;showRep();showTab('baocao')`); await idle(); // ttl 0: this part checks what each filter sends, not the memory (speed.test.mjs)
const setBc = (n, v) => ev(`(e=>{e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('change',{bubbles:true}))})(document.querySelector('${X} [data-rep=xn] [name=${n}]'))`);
ok('Báo cáo date filters are dd/mm/yyyy text boxes', await ev(`(i=>i.type==='text'&&i.value==='01/12/2026')(document.querySelector('${X} [data-rep=xn] [name=tu]'))`));
await setBc('tu', '01/11/2026'); await idle();
await setBc('tu', '01/12/2026'); await idle();
ok('Báo cáo Từ ngày 01/12/2026 sends p_tu 2026-12-01', (await ev(`rpcs.at(-1).args.p_tu`)) === '2026-12-01' && (await ev(`rpcs.at(-1).args.p_den`)) === '2026-12-14', await ev(`rpcs.at(-1)`));
n0 = await ev(`rpcs.length`);
await setBc('tu', '32/12/2026'); await idle();
ok('Báo cáo unreadable Từ ngày: no call, error', (await ev(`rpcs.length`)) === n0 && (await status(X)).includes('không đọc được'), await status(X));
await setBc('tu', '01/12/2026'); await idle();

// ===== Xuất kho: a lost answer, then Lưu again, stores each line once =====
await ev(`showTab('xk');store.xuat_kho=[]`); await idle();
await click(P + ' [data-act=add]'); await idle();
await typeIn(P, 'ma_stt', 'T0001');
await waitFor(`document.querySelector('${P} .addrow td[data-k=ten_mat_hang]').textContent==='Bản mã'`);
await ev(`cfg.lose=true`); await key('Enter'); await idle();
ok('xk Enter, answer lost: "Mất kết nối…" and the row stays', (await status(P)) === LOST && (await val(P, 'ma_stt')) === 'T0001', await status(P));
await key('Enter'); await idle();
let xw = await ev(`writes.filter(w=>w.t==='xuat_kho')`);
ok('xk Enter retry: upsert on client_id, ignoreDuplicates, same client_id both times', xw.length === 2 && xw.every(w => w.op === 'upsert' && w.opts.onConflict === 'client_id' && w.opts.ignoreDuplicates === true) &&
  /^[0-9a-f-]{36}$/.test(xw[0].payload[0].client_id) && xw[0].payload[0].client_id === xw[1].payload[0].client_id, xw);
ok('xk Enter retry: exactly 1 stored row', (await ev(`store.xuat_kho.length`)) === 1, await ev(`store.xuat_kho`));
await ev(`cancelAll('xk');store.xuat_kho=[]`); await idle();
await click(P + ' [data-act=add]'); await idle();
await ev(`paste('${P} tr.addrow [name=ma_stt]', 'T0001\\nT0002')`); await idle();
await ev(`cfg.lose=true`); await click(P + ' [data-act=saveall]'); await idle();
ok('xk Lưu tất cả, answer lost: the lost-connection message (not "Chưa lưu dòng nào")', (await status(P)) === LOST, await status(P));
await click(P + ' [data-act=saveall]'); await idle();
ok('xk Lưu tất cả retry: exactly 1 stored row per line', JSON.stringify(await ev(`store.xuat_kho.map(r=>r.ma_stt)`)) === '["T0001","T0002"]' &&
  (await ev(`new Set(store.xuat_kho.map(r=>r.client_id)).size`)) === 2 && (await ev(`document.querySelectorAll('${P} tr.addrow').length`)) === 0, await ev(`store.xuat_kho`));
await ev(`store.xuat_kho=[]`);
await click(P + ' [data-act=bulk]'); await idle();
await ev(`(f=>{f.elements.list.value='T0001, T0002';f.elements.so_pxk.value='PXK-B'})(document.querySelector('#dlg form'))`);
await ev(`cfg.lose=true;document.querySelector('#dlg form').requestSubmit()`); await idle();
ok('bulk, answer lost: message in the dialog, dialog open', (await ev(`document.querySelector('#dlg .error').textContent`)) === LOST && await ev(`document.getElementById('dlg').open`), await ev(`document.querySelector('#dlg .error').textContent`));
await ev(`document.querySelector('#dlg form').requestSubmit()`); await idle();
xw = await ev(`writes.filter(w=>w.t==='xuat_kho').slice(-2)`);
ok('bulk retry: exactly 1 stored row per line, same client_id per Mã STT, upsert', JSON.stringify(await ev(`store.xuat_kho.map(r=>r.ma_stt)`)) === '["T0001","T0002"]' && !(await ev(`document.getElementById('dlg').open`)) &&
  xw.every(w => w.op === 'upsert' && w.opts.onConflict === 'client_id') && JSON.stringify(xw[0].payload.map(p => p.client_id)) === JSON.stringify(xw[1].payload.map(p => p.client_id)), xw);
ok('bulk: the date default is dd/mm/yyyy, saved ISO', (await ev(`store.xuat_kho[0].ngay_xk`)) === '2026-12-14');
// a line edited after a lost answer is a new line: saved (a visible duplicate), not dropped as "already there"
await ev(`store.xuat_kho=[]`);
await click(P + ' [data-act=add]'); await idle();
await typeIn(P, 'so_pxk', 'PXK-OLD'); await typeIn(P, 'ma_stt', 'T0001');
await waitFor(`document.querySelector('${P} .addrow td[data-k=ten_mat_hang]').textContent==='Bản mã'`);
await ev(`cfg.lose=true`); await key('Enter'); await idle();
await typeIn(P, 'so_pxk', 'PXK-NEW'); await key('Enter'); await idle();
ok('xk: lost answer, Số PXK edited, Lưu again: the edited line is stored', JSON.stringify(await ev(`store.xuat_kho.map(r=>r.so_pxk)`)) === '["PXK-OLD","PXK-NEW"]', await ev(`store.xuat_kho.map(r=>r.so_pxk)`));
await ev(`cancelAll('xk');store.xuat_kho=[]`); await idle();
await click(P + ' [data-act=bulk]'); await idle();
await ev(`(f=>{f.elements.list.value='T0001, T0002';f.elements.so_pxk.value='PXK-B1'})(document.querySelector('#dlg form'))`);
await ev(`cfg.lose=true;document.querySelector('#dlg form').requestSubmit()`); await idle();
await ev(`(f=>{f.elements.so_pxk.value='PXK-B2';f.requestSubmit()})(document.querySelector('#dlg form'))`); await idle();
ok('bulk: lost answer, Số PXK edited, Thêm again: the edited lines are stored', JSON.stringify(await ev(`store.xuat_kho.map(r=>r.ma_stt+r.so_pxk)`)) === '["T0001PXK-B1","T0002PXK-B1","T0001PXK-B2","T0002PXK-B2"]', await ev(`store.xuat_kho.map(r=>r.ma_stt+r.so_pxk)`));
// no crypto.randomUUID (plain http on the LAN is not a secure context): client_id still made
await ev(`store.xuat_kho=[];window.__ru=Crypto.prototype.randomUUID;Object.defineProperty(Crypto.prototype,'randomUUID',{value:undefined,configurable:true,writable:true});0`);
await click(P + ' [data-act=add]'); await idle();
await typeIn(P, 'ma_stt', 'T0002');
await waitFor(`document.querySelector('${P} .addrow td[data-k=ten_mat_hang]').textContent==='B2'`);
await key('Enter'); await idle();
await click(P + ' [data-act=bulk]'); await idle();
await ev(`(f=>{f.elements.list.value='T0001';f.requestSubmit()})(document.querySelector('#dlg form'))`); await idle();
ok('without crypto.randomUUID: add row and bulk still save, with v4 client_ids', JSON.stringify(await ev(`store.xuat_kho.map(r=>r.ma_stt)`)) === '["T0002","T0001"]' &&
  await ev(`store.xuat_kho.every(r=>/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(r.client_id))`), await ev(`store.xuat_kho`));
await ev(`Object.defineProperty(Crypto.prototype,'randomUUID',{value:__ru,configurable:true,writable:true});cancelAll('xk')`); await idle();

// ===== Lưu tất cả clicked while Enter is saving a row: it runs once that save ends =====
await ev(`store.xuat_kho=[]`);
await click(P + ' [data-act=add]'); await idle();
await ev(`paste('${P} tr.addrow [name=ma_stt]', 'T0001\\nT0002')`); await idle();
// the Enter save's write is held until release(), so Lưu tất cả is certainly clicked while it is in flight
await ev(`window.__hold=new Promise(r=>{window.release=r});cfg.gate=q=>q.ops.some(o=>o[0]==='insert'||o[0]==='upsert')?__hold:null`);
await ev(`document.querySelector('${P} tr.addrow [name=ma_stt]').focus()`); await key('Enter');
await waitFor(`__inflight>0`);
await click(P + ' [data-act=saveall]'); await ev(`cfg.gate=null;release()`);
await waitFor(`store.xuat_kho.length===2 && !document.querySelector('${P} tr.addrow') && !__inflight`, 8000); await idle();
ok('Lưu tất cả during an Enter save: the rest is saved after it, each line once', JSON.stringify(await ev(`store.xuat_kho.map(r=>r.ma_stt)`)) === '["T0001","T0002"]' &&
  !(await ev(`document.querySelector('${P} .status').classList.contains('error')`)), await ev(`store.xuat_kho`));

// ===== logout =====
await ev(`window.so=[];db.auth.signOut=o=>{so.push(o);return Promise.resolve({error:null})}`);
await ev(`showTab('xk')`); await click(P + ' [data-act=add]'); await idle(); await type('x');
await ev(`confirmCalls=0;window.confirm=m=>{confirmCalls++;window.lastConfirm=m;return false}`);
await click('#logout'); await idle();
ok('logout with a typed row: asks first, answer No -> stays logged in', (await ev(`confirmCalls`)) === 1 && (await ev(`so.length`)) === 0);
await ev(`window.confirm=m=>{confirmCalls++;return true}`);
await click('#logout'); await idle();
ok('logout: signOut({scope:"local"}), not every device of the shared account', JSON.stringify(await ev(`so`)) === '[{"scope":"local"}]', await ev(`so`));
await ev(`cancelAll('xk');db.auth.signOut=()=>Promise.resolve({error:{message:'Failed to fetch'}});window.alert=m=>{window.lastAlert=m}`);
await click('#logout'); await idle();
ok('logout error is shown', (await ev(`window.lastAlert`)) === 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.', await ev(`window.lastAlert`));

ok('no console errors', app.errors().length === 0, app.logs);
await done();
