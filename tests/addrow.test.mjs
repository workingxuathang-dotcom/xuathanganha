// Inline add row: layout, keyboard, defaults, lookup, save, errors, edit modal (was harness3b, print-only);
// Esc / continuous XK / Esc during save (was harness4); rapid Enter, rows surviving reloads, failed reload after
// insert (was hrev); saves racing with Enter / paste, paste edge cases (was probe). All four only printed before.
import { openApp, ok, done, sleep } from './cdp.mjs';

const FAKE = `window.mx=41;Object.assign(cfg,{dupBG:false,insertErr:null,listErr:false,listDelay:0,insDelay:0,allDelay:0,emptyLists:false});
const LSX={T0001:{ma_stt:'T0001',ma_ct:'CT-AH01',ten_ct:'Nhà xưởng An Hạ',hang_muc:'Kèo thép',don_vi_gia_cong:'Xưởng 1',ten_mat_hang:'Bản mã',quy_cach:'200*10',chieu_dai:'PL10*320',dvt:'Tấm',so_luong:12,trong_luong_rieng:'94.2'},
  T0002:{ma_stt:'T0002',ten_mat_hang:'B2',so_luong:1,trong_luong_rieng:'1'}};
const rowsFor=t=>Array.from({length:8},(_,i)=>({id:100-i,loai:'GCN',ma_stt:'T00'+(40-i),so_lenh_sx:'LSX-01',ten_ct:'Nhà xưởng An Hạ',ma_ct:'CT-AH01',ten_mat_hang:'Bản mã',so_luong:12,trong_luong_rieng:94.2,tong_khoi_luong:1130.4,tham_chieu:'BK-12',so_pxk:'PXK-01',ngay_xk:'2026-12-01'}));
const ADD=o=>o[0]==='insert'||o[0]==='upsert';
cfg.delay=q=>cfg.allDelay+(q.ops.some(o=>o[0]==='range')?cfg.listDelay:q.ops.some(ADD)?cfg.insDelay:0);
window.onWrite=q=>{if(!q.ops.some(ADD))return;if(cfg.insertErr)return{data:null,error:cfg.insertErr};if(q.t==='lenh_sx')mx++;};
window.handle=function(q){const has=(op)=>q.ops.find(o=>o[0]===op);
  if(q.t==='rpc:ds_trang')return{data:null,error:{code:'PGRST202'}}; // database without 021d: the plain query runs (search.test.mjs covers ds_trang)
  if(q.t==='lenh_sx'&&has('filter')){const n=+has('filter')[3].match(/\\{(\\d)\\}/)[1];return{data:n===4?[{ma_stt:'T'+String(mx).padStart(4,'0')}]:[],error:null};}
  if(q.t==='lenh_sx'&&has('in'))return{data:has('in')[2].filter(m=>LSX[m]).map(m=>LSX[m]),error:null};
  if(q.t==='lenh_sx'&&has('maybeSingle')){const e=q.ops.filter(o=>o[0]==='eq').find(o=>o[1]==='ma_stt');return{data:LSX[e[2]]||null,error:null};}
  if(cfg.listErr&&has('range'))return{data:null,error:{message:'Failed to fetch'},count:null};
  if(q.t==='ban_giao')return{data:cfg.dupBG?[{id:5,ma_stt:'T0001'}]:[],error:null};
  return{data:cfg.emptyLists?[]:rowsFor(q.t),error:null,count:cfg.emptyLists?0:8};};`;
const P = '#panel-xk', L = '#panel-lsx', B = '#panel-bg';
// `${HOLD}<predicate>`: queries matching it wait until the page calls release(), so 'while in flight' races are certain
const HOLD = 'window.__hold=new Promise(r=>{window.release=r});cfg.gate=q=>';
const helpers = app => ({
  focused: () => app.ev(`document.activeElement.name || document.activeElement.textContent`),
  addOpen: (p = P) => app.ev(`!!document.querySelector('${p} tr.addrow')`),
  nIns: () => app.ev(`inserts.length`),
  status: (p = P) => app.ev(`document.querySelector('${p} .status').textContent`),
  val: (p, name) => app.ev(`document.querySelector('${p} .addrow [name=${name}]')?.value`),
  typeIn: async (p, name, t) => { await app.ev(`document.querySelector('${p} .addrow [name=${name}]').focus()`); await app.type(t); },
  looked: (p, text) => app.waitFor(`document.querySelector('${p} .addrow td[data-k=ten_mat_hang]')?.textContent===${JSON.stringify(text)}`),
  search: async (p, v) => { await app.ev(`qlog.length=0;(i=>{i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('input'))})(document.querySelector('${p} input[type=search]'))`);
    await app.waitFor(`qlog.some(s=>s.includes('range'))`); await app.idle(); },
});

// ===================== inline add row (harness3b) =====================
{
  const app = await openApp({ fake: FAKE });
  const { ev, key, type, click, idle, waitFor, shot } = app;
  const { focused, status, val, typeIn, looked } = helpers(app);
  await click(L + ' [data-act=add]'); await idle();
  const cells = await ev(`(()=>{const tr=document.querySelector('${L} tbody tr');const ths=[...document.querySelectorAll('${L} thead th')].map(t=>t.textContent);
    return [tr.classList.contains('addrow'),[...tr.children].map((td,i)=>ths[i]+(td.querySelector('input')?'=['+td.querySelector('input').name+':'+td.querySelector('input').type+']':td.classList.contains('act')?'=(Lưu/Hủy)':'=(read-only)')).join(' | ')]})()`);
  ok('lsx: the add row is the first tbody row, one typed input per column, Lưu/Hủy first', cells[0] && cells[1] === 'Thao tác=(Lưu/Hủy) | Số Lệnh SX=[so_lenh_sx:text] | Ngày ban hành lệnh=[ngay_ban_hanh:text] | Số lần ban hành=[so_lan_ban_hanh:text] | Mã CT=[ma_ct:text] | Tên CT=[ten_ct:text] | Hạng mục=[hang_muc:text] | Đơn vị gia công=[don_vi_gia_cong:text] | Loại hình sản xuất=[loai_hinh_sx:text] | Mã STT=[ma_stt:text] | Chủng loại=[chung_loai:text] | Tên mặt hàng=[ten_mat_hang:text] | Quy cách=[quy_cach:text] | Chiều dài=[chieu_dai:text] | ĐVT=[dvt:text] | Số lượng=[so_luong:text] | Trọng lượng riêng (kg/ĐVT)=[trong_luong_rieng:text] | Tổng KL (kg)=[tong_khoi_luong:text] | Ghi chú=[ghi_chu:text]', cells);
  ok('lsx: focus on Số Lệnh SX, Mã STT prefilled T0042', (await focused()) === 'so_lenh_sx' && (await val(L, 'ma_stt')) === 'T0042');
  const order = [await focused()];
  for (let i = 0; i < 8; i++) { await key('Tab'); order.push(await focused() + ':' + await ev(`document.activeElement.type`)); }
  await key('Tab', 8); order.push('(shift)' + await focused());
  ok('lsx: Tab order follows the columns, Shift+Tab goes back', order.join(' > ') === 'so_lenh_sx > ngay_ban_hanh:text > so_lan_ban_hanh:text > ma_ct:text > ten_ct:text > hang_muc:text > don_vi_gia_cong:text > loai_hinh_sx:text > ma_stt:text > (shift)loai_hinh_sx', order);
  await typeIn(L, 'so_lenh_sx', 'LSX-<b>9');
  await typeIn(L, 'ten_mat_hang', 'Bản mã');
  await typeIn(L, 'so_luong', '4');
  await key('Tab'); await type('10');
  ok('lsx: Tab from Số lượng goes to Trọng lượng riêng (typed 10)', (await focused()) === 'trong_luong_rieng' && (await val(L, 'trong_luong_rieng')) === '10');
  await ev(`document.querySelector('${L} .addrow [name=ghi_chu]').focus()`); await key('Tab');
  ok('lsx: Tab from the last cell of the last row adds a new row and focuses its first cell (no wrap, no leaving the grid)', (await focused()) === 'so_lenh_sx' && (await ev(`document.querySelectorAll('${L} tr.addrow').length`)) === 2 && await ev(`document.activeElement.closest('tr')===document.querySelectorAll('${L} tr.addrow')[1]`));
  await ev(`document.querySelector('${L} tr.addrow [name=so_lenh_sx]').focus()`); await key('Tab', 8);
  ok('lsx: Shift+Tab on the very first cell stays there', (await focused()) === 'so_lenh_sx' && await ev(`document.activeElement.closest('tr')===document.querySelector('${L} tr.addrow')`));
  await ev(`document.querySelectorAll('${L} tr.addrow')[1].querySelector('input').focus()`); await key('Escape'); await idle(); // the clean second row goes, no confirm
  await shot('07-inline-lsx.png');
  await key('Enter'); await idle();
  ok('lsx Enter: insert payload (date = today, Tổng KL = SL x TLR, empty -> null, loai GCN)', JSON.stringify(await ev(`inserts.at(-1)`)) === JSON.stringify({ t: 'lenh_sx', payload: [{ so_lenh_sx: 'LSX-<b>9', ngay_ban_hanh: '2026-12-14', so_lan_ban_hanh: null, ma_ct: null, ten_ct: null, hang_muc: null, don_vi_gia_cong: null, loai_hinh_sx: null, ma_stt: 'T0042', chung_loai: null, ten_mat_hang: 'Bản mã', quy_cach: null, chieu_dai: null, dvt: null, so_luong: 4, trong_luong_rieng: 10, tong_khoi_luong: 40, ghi_chu: null, loai: 'GCN' }] }), await ev(`inserts.at(-1)`));
  ok('lsx after save: a new add row with the next Mã STT T0043, focus on Số Lệnh SX, toast', (await app.ev(`!!document.querySelector('${L} tbody tr.addrow')`)) && (await val(L, 'ma_stt')) === 'T0043' && (await focused()) === 'so_lenh_sx' && (await ev(`document.getElementById('toast').textContent`)) === 'Đã thêm dòng T0042.');
  ok('lsx after save: the other lists are marked stale', JSON.stringify(await ev(`Object.fromEntries(Object.entries(state.lists).map(([k,v])=>[k,v.stale]))`)) === '{"lsx":false,"bg":true,"xk":true}');
  await key('Escape'); await idle();
  ok('lsx Esc: add row gone, focus on Thêm, status back to the list', (await ev(`!document.querySelector('${L} tr.addrow')`)) && (await focused()) === 'Thêm' && (await status(L)) === '8 dòng, mới nhất ở trên.', await status(L));

  // ----- Xuất kho -----
  await ev(`showTab('xk')`); await idle();
  await click(P + ' [data-act=add]'); await idle();
  ok('xk: focus on Tham chiếu first', (await focused()) === 'tham_chieu');
  const dates = [];
  for (const [t, f] of [['lsx', 'ngay_ban_hanh'], ['bg', 'ngay_bg'], ['xk', 'ngay_xk']]) {
    await ev(`showTab('${t}')`); await idle();
    if (t !== 'xk') { await click(`#panel-${t} [data-act=add]`); await idle(); }
    dates.push(await val('#panel-' + t, f));
    if (t !== 'xk') await ev(`cancelAll('${t}')`);
  }
  ok('default date = today (frozen 2026-12-14) in Lệnh SX, Bàn giao, Xuất kho', dates.join() === '14/12/2026,14/12/2026,14/12/2026' && (await ev(`isoToday()`)) === '2026-12-14', dates);
  await ev(`showTab('xk')`); await idle();
  const lhx = [await val(P, 'loai_hinh_xuat')];
  for (const so of ['XCT', 'DC']) { await ev(`setLoai('${so}')`); await idle(); await click(P + ' [data-act=add]'); await idle(); lhx.push(await val(P, 'loai_hinh_xuat')); }
  ok('default Loại hình xuất per sổ (GCN, XCT, DC)', lhx.join('|') === 'Gia công ngoài|Xuất công trình|Xuất điều chuyển', lhx);
  await ev(`setLoai('GCN')`); await idle(); await click(P + ' [data-act=add]'); await idle();
  await type('BK-12/26'); await key('Tab');
  await ev(`document.querySelector('${P} .addrow [name=ngay_xk]').value='2026-12-12'`);
  await typeIn(P, 'so_pxk', 'PXK-0458');
  await typeIn(P, 'ma_stt', 't9999');
  await looked(P, 'Không có trong Lệnh SX');
  ok('xk: unknown Mã STT flagged in the row', (await ev(`document.querySelector('${P} .addrow [name=ma_stt]').getAttribute('aria-invalid')`)) === 'true');
  await ev(`document.querySelector('${P} .addrow [name=ma_stt]').select()`); await type('t0001');
  await looked(P, 'Bản mã');
  const lk = await ev(`[...document.querySelectorAll('${P} .addrow td.ro')].map(td=>td.dataset.k+'='+td.textContent).join(', ')`);
  ok('xk: lower-case t0001 looked up, read-only columns filled (vi-VN numbers)', lk === 'ma_ct=CT-AH01, ten_ct=Nhà xưởng An Hạ, hang_muc=Kèo thép, ten_mat_hang=Bản mã, chieu_dai=PL10*320, quy_cach=200*10, dvt=Tấm, so_luong=12, trong_luong_rieng=94,2, tong_khoi_luong=1.130,4', lk);
  for (const [k, v] of [['loai_hinh_xuat', 'Xuất gia công ngoài'], ['hinh_thuc_xuat', 'Xe công ty'], ['ghi_chu', 'dòng 1'], ['so_lenh_xuat', 'LX-88'], ['bo_phan_nhan', 'Xưởng MP'], ['thu_kho', 'Lê Thị Cúc']]) {
    await ev(`document.querySelector('${P} .addrow [name=${k}]').select()`); await type(v);
  }
  await shot('08-inline-xk.png');
  await key('Enter'); await idle();
  const xkIns = await ev(`inserts.at(-1)`), xkCid = xkIns.payload[0].client_id;
  delete xkIns.payload[0].client_id;
  ok('xk Enter: insert payload (Mã STT upper-cased, lookup columns not sent, a client_id)', /^[0-9a-f-]{36}$/.test(xkCid) && JSON.stringify(xkIns) === JSON.stringify({ t: 'xuat_kho', payload: [{ tham_chieu: 'BK-12/26', ngay_xk: '2026-12-12', so_pxk: 'PXK-0458', loai_hinh_xuat: 'Xuất gia công ngoài', hinh_thuc_xuat: 'Xe công ty', ma_stt: 'T0001', ghi_chu: 'dòng 1', so_lenh_xuat: 'LX-88', so_lenh_van_chuyen: null, bo_phan_nhan: 'Xưởng MP', so_xe: null, nguoi_lap_phieu: null, nguoi_van_chuyen: null, bao_ve: null, thu_kho: 'Lê Thị Cúc', ghi_chu_2: null, loai: 'GCN' }] }), xkIns);
  const hdr = await ev(`[...document.querySelectorAll('${P} .addrow input')].filter(i=>i.value).map(i=>i.name+'='+i.value).join(', ')`);
  ok('xk: the next row copies the header values', hdr === 'tham_chieu=BK-12/26, ngay_xk=12/12/2026, so_pxk=PXK-0458, loai_hinh_xuat=Xuất gia công ngoài, hinh_thuc_xuat=Xe công ty, so_lenh_xuat=LX-88, bo_phan_nhan=Xưởng MP, thu_kho=Lê Thị Cúc', hdr);
  ok('xk: ...but not Mã STT and Ghi chú', (await val(P, 'ma_stt')) === '' && (await val(P, 'ghi_chu')) === '');
  // error keeps the row
  await ev(`cfg.insertErr={code:'22007',message:'invalid input syntax for type date'}`);
  await typeIn(P, 'ma_stt', 'T0001'); await looked(P, 'Bản mã');
  await key('Enter'); await idle();
  ok('xk DB error 22007: Vietnamese message, row and Mã STT kept, focus back to the row', (await status()) === 'Có ô sai định dạng (số hoặc ngày). Kiểm tra lại rồi lưu.' && (await val(P, 'ma_stt')) === 'T0001' && (await focused()) === 'tham_chieu', await status());
  await ev(`cfg.insertErr=null`); await key('Escape'); await idle();

  // ----- Bàn giao -----
  await ev(`showTab('bg');cfg.dupBG=true`); await idle();
  await click(B + ' [data-act=add]'); await idle();
  const before = await ev(`inserts.length`);
  await typeIn(B, 'ma_stt', 'T0001'); await looked(B, 'Bản mã');
  const blk = await ev(`[...document.querySelectorAll('${B} .addrow td.ro')].map(td=>td.dataset.k+'='+td.textContent).join(', ')`);
  ok('bg: lookup filled', blk === 'ma_ct=CT-AH01, ten_ct=Nhà xưởng An Hạ, hang_muc=Kèo thép, don_vi_gia_cong=Xưởng 1, ten_mat_hang=Bản mã, quy_cach=200*10, chieu_dai=PL10*320, dvt=Tấm, so_luong=12, trong_luong_rieng=94,2, tong_khoi_luong=1.130,4', blk);
  await ev(`document.querySelector('${B} .addrow [name=so_phieu_bg]').focus()`); await key('Enter'); await idle();
  ok('bg duplicate Mã STT blocked: message, no insert, row kept, focus + red on Mã STT', (await status(B)) === 'Mã STT T0001 đã có dòng Bàn giao. Hãy tìm dòng đó và bấm Sửa thay vì thêm dòng mới.' &&
    (await ev(`inserts.length`)) === before && (await ev(`!!document.querySelector('${B} tr.addrow')`)) && (await focused()) === 'ma_stt' && (await ev(`document.querySelector('${B} .addrow [name=ma_stt]').getAttribute('aria-invalid')`)) === 'true', await status(B));
  await ev(`cfg.dupBG=false`); await click(B + ' .addrow [data-row=save]'); await idle();
  ok('bg: no duplicate, Lưu button inserts', JSON.stringify(await ev(`inserts.at(-1)`)) === JSON.stringify({ t: 'ban_giao', payload: [{ so_phieu_bg: null, ma_stt: 'T0001', muc_dich_bg: null, ngay_bg: '2026-12-14', nguoi_giao: null, nguoi_nhan: null, muc_dich: null, loai: 'GCN' }] }), await ev(`inserts.at(-1)`));
  await shot('09-inline-bg.png');

  // ----- layout -----
  ok('bg layout: no outer vertical scroll, table scrolls sideways, action column sticky', await ev(`document.documentElement.scrollHeight<=innerHeight && (w=>w.scrollWidth>w.clientWidth)(document.querySelector('${B} .table-wrap')) && getComputedStyle(document.querySelector('${B} .addrow td.act')).position==='sticky'`));
  await app.vp(390, 780, true); await ev(`fitTable()`); await idle();
  ok('bg layout phone 390x780: no outer vertical scroll', await ev(`document.documentElement.scrollHeight<=innerHeight`), await ev(`[document.documentElement.scrollHeight,innerHeight]`));
  await shot('10-inline-bg-phone.png');
  await app.vp(1366, 768);

  // ----- edit modal still uses the shared rules -----
  await ev(`showTab('lsx')`); await idle();
  await ev(`openForm('lsx',state.lists.lsx.rows[0])`); await idle();
  await ev(`(()=>{const f=document.querySelector('#dlg form');f.elements.so_luong.value='5';f.elements.tong_khoi_luong.value='20';f.requestSubmit();})()`); await idle();
  const up = await ev(`writes.at(-1)`);
  ok('edit modal: update (not insert) of lenh_sx, TLR kept 94.2, no loai sent, dialog closed', up.t === 'lenh_sx' && up.op === 'update' && up.payload.trong_luong_rieng === 94.2 && !('loai' in up.payload) && (await ev(`!document.getElementById('dlg').open`)), up);
  ok('no console errors (inline add row)', app.errors().length === 0, app.logs);
  await app.close();
}

// ===================== Esc, continuous XK, Esc during save (harness4) =====================
{
  const app = await openApp({ fake: FAKE });
  const { ev, key, type, click, idle, waitFor } = app;
  const { focused, addOpen, nIns, status, val, typeIn, looked, search } = helpers(app);
  await ev(`showTab('xk')`); await idle();
  await click(P + ' [data-act=add]'); await idle();
  let c0 = await ev(`confirmCalls`); await key('Escape'); await idle();
  ok('Esc on a clean row: no confirm, row gone', (await ev(`confirmCalls`)) === c0 && !(await addOpen()));
  await click(P + ' [data-act=add]'); await idle(); await type('abc');
  await ev(`window.confirm=m=>{confirmCalls++;window.lastConfirm=m;return false}`); await key('Escape'); await idle();
  ok('Esc on a typed row, answer No: asks "Bỏ dòng đang nhập?", row and value kept', (await ev(`lastConfirm`)) === 'Bỏ dòng đang nhập?' && (await addOpen()) && (await ev(`document.querySelector('${P} .addrow input').value`)) === 'abc');
  await ev(`window.confirm=m=>{confirmCalls++;return true}`); await key('Escape'); await idle();
  ok('Esc on a typed row, answer Yes: row gone', !(await addOpen()));
  // continuous XK: after a save, focus on Mã STT of the next row, header kept
  await click(P + ' [data-act=add]'); await idle(); await type('BK-1');
  await typeIn(P, 'ma_stt', 'T0001'); await looked(P, 'Bản mã');
  await key('Enter'); await idle();
  ok('xk after save: focus on Mã STT, Tham chiếu copied', (await focused()) === 'ma_stt' && (await val(P, 'tham_chieu')) === 'BK-1');
  // inputs read-only during save; Esc during save -> no new row afterwards
  await type('T0001'); await looked(P, 'Bản mã');
  const n0 = await nIns();
  // hold the write until the checks below are done (no timing window)
  await ev(`window.release=null;cfg.gate=q=>q.ops.some(ADD)?new Promise(r=>{window.release=r}):null`);
  await key('Enter');
  await waitFor(`!!window.release`); // the save reached its write and is held there
  ok('during save: the row inputs are read-only', await ev(`[...document.querySelectorAll('${P} .addrow input')].every(i=>i.readOnly)`));
  await key('Escape');
  await ev(`cfg.gate=null;release()`); await idle();
  ok('Esc during save: the save completes once, no add row reopened afterwards', !(await addOpen()) && (await nIns()) - n0 === 1, [await addOpen(), (await nIns()) - n0]);
  // cancel keeps the search status
  await search(P, 'BK');
  await click(P + ' [data-act=add]'); await idle(); await key('Escape'); await idle();
  ok('cancel during a search: status still says it is a search result', (await status()) === '8 dòng khớp tìm kiếm, mới nhất ở trên.', await status());
  await click(P + ' [data-act=add]'); await idle();
  ok('xk inline row has the Ghi chú 2 input (last column)', (await ev(`!!document.querySelector('${P} .addrow [name=ghi_chu_2]')`)) && (await ev(`[...document.querySelectorAll('${P} thead th')].at(-1).textContent`)) === 'Ghi chú 2');
  await ev(`showTab('bg')`); await idle(); await click(B + ' [data-act=add]'); await idle();
  ok('bg inline row has the Mục đích (cột U) input', await ev(`!!document.querySelector('${B} .addrow [name=muc_dich]')`));
  await type('x'); await ev(`setLoai('DC')`); await idle();
  ok('sổ change drops the add rows (typed ones too)', (await ev(`document.querySelectorAll('tr.addrow').length`)) === 0);
  ok('no console errors (Esc / continuous)', app.errors().length === 0, app.logs);
  await app.close();
}

// ===================== rapid Enter, rows surviving reloads, failed reload (hrev) =====================
{
  const app = await openApp({ fake: FAKE });
  const { ev, key, type, click, idle } = app;
  const { addOpen, nIns, status, val, typeIn, looked, search } = helpers(app);
  await ev(`showTab('xk')`); await idle();
  // rapid Enter x3 -> exactly one insert
  await click(P + ' [data-act=add]'); await idle();
  await typeIn(P, 'ma_stt', 'T0001'); await looked(P, 'Bản mã');
  let n0 = await nIns(); await key('Enter'); await key('Enter'); await key('Enter'); await idle();
  ok('rapid Enter x3 -> exactly 1 insert', (await nIns()) - n0 === 1, (await nIns()) - n0);
  // a typed add row survives a save from the edit modal
  await typeIn(P, 'ghi_chu', 'typed-A');
  await click(P + ' [data-act=edit]'); await idle();
  await ev(`(f=>{f.elements.ma_stt.value='T0001';f.requestSubmit()})(document.querySelector('#dlg form'))`); await idle();
  ok('edit-modal save: dialog closed without error', !(await ev(`document.getElementById('dlg').open`)) && !(await ev(`document.querySelector('#dlg .error')?.textContent`)));
  ok('edit-modal save: the typed add row is still there, text kept', (await addOpen()) && (await val(P, 'ghi_chu')) === 'typed-A');
  // ...and a search reload
  await typeIn(P, 'ghi_chu', 'typed-B');
  await search(P, 'x');
  ok('search reload: the typed add row is still there, text kept', (await addOpen()) && (await val(P, 'ghi_chu')).endsWith('typed-B'), await val(P, 'ghi_chu'));
  await search(P, '');
  // Thêm while a list load is in flight
  await ev(`${HOLD}q.ops.some(o=>o[0]==='range')?__hold:null; loadList('xk'); 0`); // held until release()
  await app.waitFor(`__inflight>0`);
  await click(P + ' [data-act=add]'); await type('typed-C'); await ev(`cfg.gate=null;release()`); await idle();
  ok('Thêm during an in-flight list load: the new row is still there after the load', (await addOpen()) && (await ev(`[...document.querySelectorAll('${P} .addrow input')].some(i=>i.value==='typed-C')`)));
  await ev(`cancelAll('xk')`); await idle();
  // insert ok, then the list reload fails
  await click(P + ' [data-act=add]'); await idle();
  await typeIn(P, 'ma_stt', 'T0001'); await looked(P, 'Bản mã');
  await ev(`cfg.listErr=true`); n0 = await nIns();
  await key('Enter'); await idle();
  ok('insert ok but reload fails: connection message, the saved row is not left to be saved again', (await status()) === 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.' && (await val(P, 'ma_stt')) === '', [await status(), await val(P, 'ma_stt')]);
  await key('Enter'); await idle();
  ok('...a second Enter does not insert it twice', (await nIns()) - n0 === 1, (await nIns()) - n0);
  await ev(`cfg.listErr=false`);
  ok('no console errors (save / reload)', app.errors().length === 0, app.logs);
  await app.close();
}

// ===================== races with saves, paste edge cases (probe) =====================
{
  const app = await openApp({ fake: FAKE + `cfg.emptyLists=true;` });
  const { ev, key, click, idle, waitFor } = app;
  const { status } = helpers(app);
  const rowsOf = p => ev(`[...document.querySelectorAll('${p} tr.addrow')].map(r=>Object.fromEntries([...r.querySelectorAll('input')].filter(i=>i.value).map(i=>[i.name,i.value])))`);
  // 1. Enter on row 1 (slow db), then Lưu tất cả while that save is in flight
  await ev(`showTab('xk')`); await idle();
  await click(P + ' [data-act=add]'); await idle();
  await ev(`paste('${P} tr.addrow [name=ma_stt]', 'T0001\\nT0002')`); await idle();
  await ev(`${HOLD}q.ops.some(ADD)?__hold:null`); // the row write waits until release()
  await ev(`document.querySelector('${P} tr.addrow [name=ma_stt]').focus()`); await key('Enter');
  await waitFor(`__inflight>0`);
  await click(P + ' [data-act=saveall]'); await ev(`cfg.gate=null;release()`); await idle();
  const sent = (await ev(`inserts.flatMap(i=>[].concat(i.payload).map(p=>p.ma_stt))`));
  ok('Enter then Lưu tất cả during that save: no Mã STT inserted twice', sent.filter(m => m === 'T0001').length === 1 && new Set(sent).size === sent.length, sent);
  await ev(`inserts.length=0;cancelAll('xk')`); await idle();
  // 2. LSX: an Excel cell with a line break (quoted) stays one row
  await ev(`showTab('lsx')`); await idle();
  await click(L + ' [data-act=add]'); await idle();
  const row = (a, note) => ['LSX-1', '1/5/2026', '1', 'CT', 'TenCT', 'HM', 'DV', 'LH', a, 'CL', 'Ban ma', 'QC', 'CD', 'Tam', '2', '3', '6', note].join('\t');
  await ev(`paste('${L} tr.addrow [name=so_lenh_sx]', ${JSON.stringify(row('T0500', '"dong 1\ndong 2"') + '\n' + row('T0501', 'x') + '\n')})`); await idle();
  let rs = await rowsOf(L);
  ok('quoted multi-line Excel cell: 2 rows, the line break kept inside Ghi chú as a space', rs.length === 2 && rs[0].ma_stt === 'T0500' && rs[0].ghi_chu === 'dong 1 dong 2' && rs[0].ngay_ban_hanh === '05/01/2026' && rs[1].ma_stt === 'T0501' && rs[1].ghi_chu === 'x', rs);
  await ev(`cancelAll('lsx')`); await idle();
  // 3. number edge strings pasted into Số lượng
  await click(L + ' [data-act=add]'); await idle();
  const got = [];
  for (const s of ['+5', '1.', '0x1A', '-0,125', '1,130', '1.130', '12,50']) {
    await ev(`paste('${L} tr.addrow [name=so_luong]', ${JSON.stringify(s + '\t')})`);
    got.push(await ev(`(i=>i.value+(i.dataset.bad!=null?' (flagged)':''))(document.querySelector('${L} tr.addrow [name=so_luong]'))`));
  }
  ok('pasted numbers (shown vi-VN, no grouping): +5, 1., 0x1A (flagged), -0,125, 1,130, 1.130, 12,50', JSON.stringify(got) === JSON.stringify(['5', '1', ' (flagged)', '-0,125', '1130', '1,13', '12,5']), got);
  await ev(`cancelAll('lsx')`); await idle();
  // 4. a blank line inside the paste: a blank row that blocks Lưu tất cả
  await click(L + ' [data-act=add]'); await idle();
  await ev(`paste('${L} tr.addrow [name=ten_mat_hang]', 'A\\tQ\\n\\t\\nB\\tQ')`); await idle();
  rs = await rowsOf(L);
  ok('blank line in a paste -> 3 rows, the middle one empty apart from its defaults', rs.length === 3 && rs[0].ten_mat_hang === 'A' && !rs[1].ten_mat_hang && rs[2].ten_mat_hang === 'B', rs);
  await click(L + ' [data-act=saveall]'); await idle();
  ok('...Lưu tất cả saves nothing and names the empty row', (await ev(`inserts.length`)) === 0 && (await status(L)) === '1 dòng lỗi, chưa lưu dòng nào. Dòng 2: dòng trống, hãy nhập dữ liệu hoặc bấm Hủy dòng này.', await status(L));
  await ev(`cancelAll('lsx');inserts.length=0`); await idle();
  // 5. paste into the rows while Lưu tất cả is in flight
  await ev(`showTab('xk')`); await idle();
  await click(P + ' [data-act=add]'); await idle();
  await ev(`paste('${P} tr.addrow [name=ma_stt]', 'T0001\\tCL\\tTM\\tCD\\tQC\\tDVT\\t1\\t1\\t1\\tnote-old')`); await idle();
  await ev(`${HOLD}q.ops.some(ADD)?__hold:null`); await click(P + ' [data-act=saveall]');
  await waitFor(`__inflight>0`);
  ok('paste during Lưu tất cả is swallowed (handled)', await ev(`paste('${P} tr.addrow [name=ghi_chu]', 'note-new\\tSLX')`));
  await ev(`cfg.gate=null;release()`); await idle();
  const saved = await ev(`inserts.flatMap(i=>[].concat(i.payload).map(p=>p.ghi_chu+'/'+p.so_lenh_xuat))`);
  ok('...the save sends what was there at the click, rows closed afterwards', JSON.stringify(saved) === '["note-old/null"]' && (await ev(`document.querySelectorAll('${P} tr.addrow').length`)) === 0, saved);
  ok('no console errors (races / paste)', app.errors().length === 0, app.logs);
}
await done();
