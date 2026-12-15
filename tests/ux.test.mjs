// Phase 2 UX: per-row error text, paste summary, the Xóa dialog, the sổ name in the bảng kê title, one set of labels (kg).
// (Tab in add rows is in addrow.test.mjs / entry.test.mjs, keyboard selection and held phiếu in collab.test.mjs / pxkheld.test.mjs.)
import { openApp, ok, done } from './cdp.mjs';

const FAKE = `window.alert=m=>{window.lastAlert=m};cfg.err=null;cfg.count=3;
const LSX={T0001:{ma_stt:'T0001',ten_mat_hang:'Bản mã',so_luong:12,trong_luong_rieng:'94.2'}};
const ROWS=[{id:100,version:3,loai:'GCN',ma_stt:'T0040',so_pxk:'PXK-1',tham_chieu:'BK-1',ngay_xk:'2026-12-01',ten_ct:'Nhà xưởng',hang_muc:'Kèo',ten_mat_hang:'Bản mã',so_luong:12,trong_luong_rieng:94.2,tong_khoi_luong:1130.4},
  {id:99,version:0,loai:'GCN',ma_stt:'T0039',so_pxk:'PXK-1',tham_chieu:'BK-1',ngay_xk:'2026-12-01',ten_mat_hang:'B2',so_luong:3}];
window.onWrite=q=>{const w=q.ops.find(o=>['insert','upsert','update','delete'].includes(o[0]));if(cfg.err&&w[0]==='insert')return{data:null,error:cfg.err};};
window.handle=function(q){const has=op=>q.ops.find(o=>o[0]===op);
  if(q.t.startsWith('rpc:'))return{data:[],error:null,count:0};
  if(q.t==='lenh_sx'&&has('filter'))return{data:[],error:null};
  if(q.t==='lenh_sx'&&has('in'))return{data:has('in')[2].filter(m=>LSX[m]).map(m=>LSX[m]),error:null};
  if(q.t==='xuat_kho')return{data:[],error:null,count:cfg.count};
  if(q.t==='ban_giao')return{data:[],error:null};
  return{data:ROWS,error:null,count:ROWS.length};};`;
const L = '#panel-lsx', P = '#panel-xk';
const app = await openApp({ fake: FAKE });
const { ev, idle, waitFor, key, click } = app;
const status = (p = L) => ev(`document.querySelector('${p} .status').textContent`);
const setIn = (p, i, name, v) => ev(`(e=>{e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}))})(document.querySelectorAll('${p} tr.addrow')[${i}].querySelector('[name=${name}]'))`);
const errText = (p, i) => ev(`document.querySelectorAll('${p} tr.addrow')[${i}].querySelector('.rowerr')?.textContent||''`);
const nRows = p => ev(`document.querySelectorAll('${p} tr.addrow').length`);
const reset = async p => { await ev(`cancelAll('${p.slice(7)}')`); await idle(); };

// ===== (2) the reason is written next to the row, the first bad row is shown and focused =====
await ev(`showTab('lsx')`); await idle();
for (let i = 0; i < 12; i++) await click(L + ' [data-act=add]');
await idle();
await waitFor(`[...document.querySelectorAll('${L} tr.addrow [name=ma_stt]')].every(i=>i.value)`);
for (let i = 0; i < 12; i++) { await setIn(L, i, 'ma_stt', 'T9' + String(i).padStart(3, '0')); await setIn(L, i, 'ten_mat_hang', 'Bản mã'); }
await setIn(L, 11, 'ma_stt', 'T0001'); // already in Lệnh SX
await setIn(L, 5, 'ma_stt', ''); // missing
const vis = i => ev(`(r=>{const w=document.querySelector('${L} .table-wrap').getBoundingClientRect(),b=document.querySelectorAll('${L} tr.addrow')[${i}].getBoundingClientRect();return b.top>=w.top&&b.bottom<=w.bottom+1})()`);
await ev(`(w=>{w.style.minHeight='0';w.style.maxHeight='260px';w.scrollTop=0})(document.querySelector('${L} .table-wrap'))`);
ok('(setup) the 12th row is below the visible part of the table', !(await vis(11)));
await click(L + ' [data-act=saveall]'); await idle();
ok('rows 6 and 12 show their reason as text next to the row (not only a tooltip)', (await errText(L, 5)) === 'Chưa nhập Mã STT' && (await errText(L, 11)) === 'Mã STT T0001 đã có trong Lệnh SX', [await errText(L, 5), await errText(L, 11)]);
ok('...the text is visible inside the row (in the sticky button column)', await ev(`(s=>s.offsetParent!==null&&s.closest('td').classList.contains('act')&&s.getBoundingClientRect().height>0)(document.querySelectorAll('${L} tr.addrow')[5].querySelector('.rowerr'))`));
ok('good rows carry no error text', (await errText(L, 0)) === '' && (await errText(L, 3)) === '');
ok('the status line (role=status, the existing live region) names the count and the first bad row', (await ev(`document.querySelector('${L} .status').getAttribute('role')`)) === 'status' && (await status()).startsWith('2 dòng lỗi, chưa lưu dòng nào. Dòng 6: chưa nhập Mã STT'), await status());
ok('focus is on the first bad row (its Mã STT), which was scrolled into view', await ev(`document.activeElement.name==='ma_stt'&&document.activeElement.closest('tr')===document.querySelectorAll('${L} tr.addrow')[5]`) && await vis(5), await ev(`document.activeElement.outerHTML.slice(0,80)`));
await setIn(L, 5, 'ma_stt', 'T9500'); await setIn(L, 11, 'ma_stt', 'T9501');
await click(L + ' [data-act=saveall]'); await idle();
ok('fixed and saved: the rows (and their error text) are gone', (await nRows(L)) === 0 && (await ev(`document.querySelectorAll('${L} .rowerr').length`)) === 0);

// a date / number nobody can read: says which kind
await click(P + ' [data-act=add]'); await idle();
await ev(`showTab('xk')`); await idle();
await setIn(P, 0, 'ma_stt', 'T0001'); await setIn(P, 0, 'ngay_xk', '31/02/2026');
await ev(`document.querySelector('${P} tr.addrow [name=ngay_xk]').dispatchEvent(new FocusEvent('focusout',{bubbles:true}))`);
await click(P + ' tr.addrow [data-row=save]'); await idle();
ok('unreadable date: "Ngày không hợp lệ: Ngày XK ..." next to the row', (await errText(P, 0)) === 'Ngày không hợp lệ: Ngày XK "31/02/2026"', await errText(P, 0));
await reset(P);
await setIn(L, 0, 'x', '').catch(() => { });

// the server refuses ONE of the rows (duplicate Mã STT, with the code in the details): only that row is marked
await ev(`showTab('lsx')`); await idle();
for (let i = 0; i < 2; i++) await click(L + ' [data-act=add]');
await waitFor(`[...document.querySelectorAll('${L} tr.addrow [name=ma_stt]')].every(i=>i.value)`);
await setIn(L, 0, 'ma_stt', 'T0077'); await setIn(L, 1, 'ma_stt', 'T0078');
await setIn(L, 0, 'ten_mat_hang', 'a'); await setIn(L, 1, 'ten_mat_hang', 'b');
await ev(`cfg.err={code:'23505',message:'duplicate key',details:'Key (loai, ma_stt)=(GCN, T0077) already exists.'}`);
await click(L + ' [data-act=saveall]'); await idle();
ok('server 23505 naming T0077: that row says "Mã STT trùng", the other row is left alone', (await errText(L, 0)).startsWith('Mã STT trùng') && (await errText(L, 1)) === '', [await errText(L, 0), await errText(L, 1)]);
await ev(`cfg.err=null`); await reset(L);

// ===== (3) paste summary =====
await click(L + ' [data-act=add]'); await idle();
await ev(`paste('${L} tr.addrow [name=so_luong]', '2,123.38\\t0,09')`);
ok('paste "2,123.38 / 0,09" at Số lượng: "Đã dán 1 dòng, 2 cột; 1 ô được chuyển đổi (ngày, số)."', (await status()) === 'Đã dán 1 dòng, 2 cột; 1 ô được chuyển đổi (ngày, số).', await status());
await ev(`paste('${L} tr.addrow [name=ngay_ban_hanh]', '6/1/2026\\nabc')`);
ok('dates: one converted, one unreadable (left empty, flagged)', (await status()) === 'Đã dán 2 dòng, 1 cột; 1 ô được chuyển đổi (ngày, số), 1 ô không đọc được (để trống, ô báo lỗi).' && (await ev(`document.querySelectorAll('${L} tr.addrow')[1].querySelector('[name=ngay_ban_hanh]').getAttribute('aria-invalid')`)) === 'true', await status());
ok('...in the status line, a live region', (await ev(`document.querySelector('${L} .status').getAttribute('role')`)) === 'status' && (await ev(`document.querySelector('${L} .status').className`)).includes('error'));
await reset(L);
await ev(`showTab('xk')`); await idle(); await click(P + ' [data-act=add]'); await idle();
await ev(`paste('${P} tr.addrow [name=ma_stt]', 'T0001\\tChủng loại\\tBản mã')`);
ok('xk: the two sheet columns with no input here are counted as skipped', (await status(P)) === 'Đã dán 1 dòng, 1 cột; 2 ô bỏ qua (cột không có ô nhập ở đây).', await status(P));
await reset(P);

// ===== (4) the Xóa dialog =====
await ev(`showTab('xk')`); await idle();
await ev(`confirmCalls=0;document.querySelector('${P} [data-act=del]').focus();document.querySelector('${P} [data-act=del]').click()`); await idle();
const dlg = () => ev(`document.getElementById('dlg').open?document.getElementById('dlg').innerText:null`);
let d = await dlg();
ok('Xóa opens a dialog (no native confirm) that names the sổ, Mã STT, Số PXK and the lines of the phiếu', d && /Gia công ngoài/.test(d) && /T0040/.test(d) && /PXK-1/.test(d) && /Số dòng của phiếu\s*3/.test(d) && /2 dòng còn lại của phiếu PXK-1/.test(d) && (await ev(`confirmCalls`)) === 0, d);
ok('default focus is on Hủy', (await ev(`document.activeElement.textContent`)) === 'Hủy');
await key('Enter'); await idle();
ok('Enter on the default button cancels: closed, nothing deleted', !(await dlg()) && (await ev(`writes.filter(w=>w.op==='delete').length`)) === 0);
await ev(`document.querySelector('${P} [data-act=del]').focus();document.querySelector('${P} [data-act=del]').click()`); await idle();
await key('Escape'); await idle();
ok('Esc cancels: closed, nothing deleted, focus back on the Xóa button', !(await dlg()) && (await ev(`writes.filter(w=>w.op==='delete').length`)) === 0 && (await ev(`document.activeElement.dataset.act`)) === 'del');
await ev(`state.role='user';document.querySelector('${P} [data-act=del]').click()`); await idle();
ok('role user: no dialog, no delete (the button is hidden for them anyway; the database says the same)', !(await dlg()) && (await ev(`writes.filter(w=>w.op==='delete').length`)) === 0);
for (const r of ['admin', 'root']) {
  await ev(`state.role='${r}';document.querySelector('${P} [data-act=del]').click()`); await idle();
  ok(`role ${r}: the dialog opens`, !!(await dlg())); await key('Escape'); await idle();
}
await ev(`document.querySelector('${P} [data-act=del]').click()`); await idle();
await ev(`document.querySelector('#dlg [type=submit]').click()`); await idle();
const dw = await ev(`writes.filter(w=>w.op==='delete').at(-1)`);
ok('"Xóa dòng" deletes exactly that row (id and version) and says so', dw && JSON.stringify(dw.ops.filter(o => o[0] === 'eq')) === '[["eq","id",100],["eq","version",3]]' && (await ev(`document.getElementById('toast').textContent`)) === 'Đã xóa dòng T0040.' && !(await dlg()), dw);
await ev(`state.role=null;cfg.count=null`);
await ev(`document.querySelector('${P} [data-act=del]').click()`); await idle();
ok('when the phiếu count cannot be read the dialog still opens, without that line', (d = await dlg()) && !/Số dòng của phiếu/.test(d), d);
await key('Escape'); await idle();

// ===== (5) bảng kê title carries the sổ name =====
for (const [loai, name] of [['XCT', 'XUẤT CÔNG TRÌNH'], ['DC', 'ĐIỀU CHUYỂN'], ['GCN', 'GIA CÔNG NGOÀI']]) {
  await ev(`printLoad.bangke('BK-1', false, '${loai}')`); await idle();
  await waitFor(`!!document.querySelector('#sheet-bangke .bk-title')`);
  const t = await ev(`document.querySelector('#sheet-bangke .bk-title').textContent`);
  ok(`bảng kê of sổ ${loai}: title ends with "( ${name} )"`, t === 'BẢNG KÊ XUẤT HÀNG THÀNH PHẨM - BÁN THÀNH PHẨM ( ' + name + ' )', t);
}
ok('...and nothing else of the sheet changed (16 columns, TỔNG CỘNG row)', await ev(`document.querySelectorAll('#sheet-bangke thead th').length===16&&!!document.querySelector('#sheet-bangke tr.total')`));

// ===== (6) labels: kg in the headers, the same words on every screen =====
const heads = async p => ev(`[...document.querySelectorAll('${p} thead th')].map(t=>t.textContent)`);
await ev(`showTab('lsx')`); await idle();
const hl = await heads(L);
ok('Lệnh SX headers: Trọng lượng riêng (kg/ĐVT), Tổng KL (kg), Hạng mục (no capital M)', hl.includes('Trọng lượng riêng (kg/ĐVT)') && hl.includes('Tổng KL (kg)') && hl.includes('Hạng mục') && !hl.includes('Hạng Mục'), hl);
await ev(`showTab('xk')`); await idle();
const hx = await heads(P);
ok('Xuất kho headers: Số PXK, Mã STT, Tổng KL (kg), Trọng lượng riêng (kg/ĐVT)', ['Số PXK', 'Mã STT', 'Tổng KL (kg)', 'Trọng lượng riêng (kg/ĐVT)', 'Hạng mục'].every(h => hx.includes(h)), hx);
ok('the Bàn giao list uses the same weight labels', await ev(`(showTab('bg'),[...document.querySelectorAll('#panel-bg thead th')].map(t=>t.textContent))`).then(h => h.includes('Tổng KL (kg)') && h.includes('Trọng lượng riêng (kg/ĐVT)')));
ok('Báo cáo labels (KL lệnh / KL đã xuất / KL còn lại, "(kg)") are in reports.test.mjs; Số PXK is the same word on In phiếu XK', await ev(`document.querySelector('form[data-print=phieu] label span').textContent==='Số PXK'`));

await done();
