// Inline add rows: many rows, Excel paste, Lưu tất cả, keyboard, Esc, Hủy tất cả, sổ change, 500 cap. (was harness7)
import { openApp, ok, done } from './cdp.mjs';

const FAKE = `window.cfg.bgHave=[];window.mx=41;
const LSX={};for(let i=1;i<=9;i++){const m='T000'+i;LSX[m]={ma_stt:m,ma_ct:'CT-0'+i,ten_ct:'Nhà xưởng '+i,hang_muc:'Kèo',don_vi_gia_cong:'Xưởng 1',ten_mat_hang:'Bản mã '+i,quy_cach:'200*10',chieu_dai:'PL10*320',dvt:'Tấm',so_luong:12,trong_luong_rieng:'94.2'};}
const rowsFor=t=>Array.from({length:8},(_,i)=>({id:100-i,loai:'GCN',ma_stt:'T00'+(40-i),so_lenh_sx:'LSX-01',ten_ct:'Nhà xưởng',ma_ct:'CT-AH01',ten_mat_hang:'Bản mã',so_luong:12,trong_luong_rieng:94.2,tong_khoi_luong:1130.4,tham_chieu:'BK-12',so_pxk:'PXK-01',ngay_xk:'2026-12-01'}));
window.handle=function(q){const has=(op)=>q.ops.find(o=>o[0]===op);
  if(q.t==='rpc:ds_trang')return{data:null,error:{code:'PGRST202'}}; // database without 021d: the plain query runs (search.test.mjs covers ds_trang)
  if(q.t==='lenh_sx'&&has('filter')){const n=+has('filter')[3].match(/\\{(\\d)\\}/)[1];return{data:n===4?[{ma_stt:'T'+String(mx).padStart(4,'0')}]:[],error:null};}
  if(q.t==='lenh_sx'&&has('in')){return{data:has('in')[2].filter(m=>LSX[m]).map(m=>LSX[m]),error:null};}
  if(q.t==='lenh_sx'&&has('maybeSingle')){const e=q.ops.filter(o=>o[0]==='eq').find(o=>o[1]==='ma_stt');return{data:LSX[e[2]]||null,error:null};}
  if(q.t==='ban_giao'&&has('in'))return{data:has('in')[2].filter(m=>cfg.bgHave.includes(m)).map(m=>({ma_stt:m})),error:null};
  if(q.t==='ban_giao')return{data:[],error:null};
  return{data:rowsFor(q.t),error:null,count:8};};`;

const app = await openApp({ fake: FAKE });
const { ev, key, type, click, idle, waitFor, shot } = app;
const n = p => ev(`document.querySelectorAll('${p} tr.addrow').length`);
const status = p => ev(`document.querySelector('${p} .status').textContent`);
const focused = () => ev(`document.activeElement.name || document.activeElement.textContent`);
const setIn = (p, row, name, v) => ev(`(()=>{const i=document.querySelectorAll('${p} tr.addrow')[${row}].querySelector('[name=${name}]');i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
const fits = () => ev(`document.documentElement.scrollHeight<=innerHeight && document.documentElement.scrollWidth<=innerWidth`);

// ===== A. Lệnh SX: paste 3x18 from Excel =====
const L = '#panel-lsx';
await click(L + ' [data-act=add]'); await idle();
ok('lsx: one row, seeded STT T0042', (await n(L)) === 1 && (await ev(`document.querySelector('${L} tr.addrow [name=ma_stt]').value`)) === 'T0042');
ok('lsx: bar shows Lưu tất cả (1)', await ev(`!document.querySelector('${L} [data-act=saveall]').hidden && document.querySelector('${L} [data-act=saveall]').textContent==='Lưu tất cả (1)'`));
const tsv = [
  ['LSX-01', '1/6/2026', '1', 'CT-01', 'Nhà xưởng A', 'Kèo', 'Xưởng 1', 'Gia công', 'T0051', 'Thép tấm', 'Bản mã', '200*10', 'PL10*320', 'Tấm', '12', '0,09', '1,08', 'ghi chú 1'],
  ['LSX-01', '01-06-26', '1', 'CT-01', 'Nhà xưởng A', 'Kèo', 'Xưởng 1', 'Gia công', 'T0052', 'Thép tấm', 'Bản mã', '200*10', '6000', 'Tấm', '1.000', '94,2', '', ''],
  ['LSX-02', '2026-01-07', '2', 'CT-02', 'Nhà <b>B</b>', 'Cột', 'Xưởng 2', 'Gia công', 'T0053', 'Thép hình', 'Dầm', 'H200', '12000', 'Cây', 'abc', '1.130,4', '1.130,4', 'x'],
].map(r => r.join('\t')).join('\r\n') + '\r\n';
ok('lsx: paste handled (default prevented)', await ev(`paste('${L} tr.addrow [name=so_lenh_sx]', ${JSON.stringify(tsv)})`));
await idle();
ok('lsx: 3 rows after paste', (await n(L)) === 3, await n(L));
const lv = await ev(`rowVals('${L}',['so_lenh_sx','ngay_ban_hanh','ma_stt','ten_ct','chieu_dai','so_luong','trong_luong_rieng','tong_khoi_luong','ghi_chu'])`);
ok('lsx row1: date 06/01/2026, 0,09 / 1,08 shown vi-VN, STT T0051', JSON.stringify(lv[0]) === JSON.stringify(['LSX-01', '06/01/2026', 'T0051', 'Nhà xưởng A', 'PL10*320', '12', '0,09', '1,08', 'ghi chú 1']), lv[0]);
ok('lsx row2: mm-dd-yy (en-US Excel), "1.000" read as 1 (single dot = decimal), Tổng KL from TLR x SL', lv[1][1] === '06/01/2026' && lv[1][2] === 'T0052' && lv[1][5] === '1' && lv[1][6] === '94,2' && lv[1][7] === '94,2', lv[1]);
ok('lsx row3: ISO date, 1.130,4 -> 1130.4, HTML kept as text', lv[2][1] === '07/01/2026' && lv[2][3] === 'Nhà <b>B</b>' && lv[2][6] === '1130,4', lv[2]);
const bad = await ev(`(()=>{const i=document.querySelectorAll('${L} tr.addrow')[2].querySelector('[name=so_luong]');return [i.value,i.getAttribute('aria-invalid'),i.title]})()`);
ok('lsx row3: "abc" in Số lượng -> empty, red, title shows pasted text', bad[0] === '' && bad[1] === 'true' && bad[2].includes('"abc"'), bad);
ok('lsx: no HTML injected', await ev(`!document.querySelector('${L} tbody b')`));
await idle();
ok('lsx: pasted STT kept after seeding settles', JSON.stringify((await ev(`rowVals('${L}',['ma_stt'])`)).flat()) === '["T0051","T0052","T0053"]');
await shot('11-lsx-paste.png');

// Lưu tất cả with the bad cell: nothing saved
await click(L + ' [data-act=saveall]'); await idle();
ok('lsx saveall blocked by bad pasted cell', (await ev(`inserts.length`)) === 0 && (await status(L)).startsWith('1 dòng lỗi, chưa lưu dòng nào'), await status(L));
ok('lsx: bad row marked', await ev(`document.querySelectorAll('${L} tr.addrow')[2].classList.contains('bad')`));
// duplicate STT within the batch
await ev(`document.querySelectorAll('${L} tr.addrow')[2].querySelector('[name=so_luong]').focus()`);
await type('5');
await setIn(L, 1, 'ma_stt', 'T0051');
await click(L + ' [data-act=saveall]'); await idle();
ok('lsx: duplicate STT in batch blocked', (await ev(`inserts.length`)) === 0 && (await status(L)).includes('trùng'), await status(L));
await setIn(L, 1, 'ma_stt', 'T0052');
// existing STT in DB blocked
await setIn(L, 2, 'ma_stt', 'T0001');
await click(L + ' [data-act=saveall]'); await idle();
ok('lsx: STT already in Lệnh SX blocked', (await ev(`inserts.length`)) === 0 && (await status(L)).includes('đã có trong Lệnh SX'), await status(L));
await setIn(L, 2, 'ma_stt', 'T0053');
await click(L + ' [data-act=saveall]'); await idle();
let ins = await ev(`inserts`);
ok('lsx saveall: ONE insert with 3 rows, loai GCN, numbers', ins.length === 1 && ins[0].t === 'lenh_sx' && ins[0].payload.length === 3 && ins[0].payload.every(r => r.loai === 'GCN') && ins[0].payload[0].trong_luong_rieng === 0.09 && ins[0].payload[2].so_luong === 5, ins[0] && ins[0].payload.map(r => [r.ma_stt, r.so_luong, r.trong_luong_rieng]));
ok('lsx after saveall: rows gone, bar hidden, no auto row', (await n(L)) === 0 && await ev(`document.querySelector('${L} [data-act=saveall]').hidden`));
ok('lsx toast', (await ev(`document.getElementById('toast').textContent`)).includes('Đã thêm 3 dòng'));

// ===== Keyboard + "+" + Thêm adds at bottom (lsx) =====
await click(L + ' [data-act=add]'); await idle();
await click(L + ' [data-act=add]'); await idle();
ok('Thêm twice -> 2 rows, STTs increment', JSON.stringify((await ev(`rowVals('${L}',['ma_stt'])`)).flat()) === '["T0042","T0043"]', (await ev(`rowVals('${L}',['ma_stt'])`)).flat());
ok('Thêm focuses the new bottom row', await ev(`document.activeElement.closest('tr')===document.querySelectorAll('${L} tr.addrow')[1]`));
await click(L + ' tr.addrow [data-row=plus]'); await idle();
ok('"+" on row1 inserts below it with next free STT', JSON.stringify((await ev(`rowVals('${L}',['ma_stt'])`)).flat()) === '["T0042","T0044","T0043"]', (await ev(`rowVals('${L}',['ma_stt'])`)).flat());
await ev(`document.querySelector('${L} tr.addrow [name=ghi_chu]').focus()`);
await key('Tab'); ok('Tab from last cell of row1 -> first cell of row2', await ev(`document.activeElement.name==='so_lenh_sx' && document.activeElement.closest('tr')===document.querySelectorAll('${L} tr.addrow')[1]`));
await key('Tab', 8); ok('Shift+Tab back to row1 last cell', await ev(`document.activeElement.name==='ghi_chu' && document.activeElement.closest('tr')===document.querySelectorAll('${L} tr.addrow')[0]`));
await ev(`document.querySelector('${L} tr.addrow [name=so_luong]').focus()`);
await key('ArrowDown'); ok('ArrowDown -> same column next row', await ev(`document.activeElement.name==='so_luong' && document.activeElement.closest('tr')===document.querySelectorAll('${L} tr.addrow')[1]`));
await key('ArrowUp'); ok('ArrowUp -> back', await ev(`document.activeElement.closest('tr')===document.querySelectorAll('${L} tr.addrow')[0]`));
await ev(`document.querySelector('${L} tr.addrow [name=ma_ct]').focus()`); await type('AB');
await key('ArrowRight'); ok('ArrowRight at end of text -> next cell', (await focused()) === 'ten_ct');
await key('ArrowLeft'); ok('ArrowLeft at caret 0 -> previous cell', (await focused()) === 'ma_ct');
await key('ArrowLeft'); ok('ArrowLeft inside text stays (caret moves)', (await focused()) === 'ma_ct');
// Esc closes only that row (dirty -> confirm)
await ev(`confirmCalls=0`); await key('Escape');
ok('Esc on typed row: confirm once, only that row closes', (await ev(`confirmCalls`)) === 1 && (await n(L)) === 2);
// Enter on one of many saves only that row, no new row
await setIn(L, 0, 'ten_mat_hang', 'Bản mã'); // an untouched Lệnh SX row is "dòng trống" and is not saved
await ev(`inserts.length=0;document.querySelector('${L} tr.addrow [name=ma_stt]').focus()`); await key('Enter'); await idle();
ins = await ev(`inserts`);
ok('Enter saves just that row; other row stays; no auto row', ins.length === 1 && ins[0].payload.length === 1 && (await n(L)) === 1, [ins.length, await n(L)]);
ok('focus moved to the remaining row', await ev(`!!document.activeElement.closest('${L} tr.addrow')`));
// Hủy tất cả
await ev(`confirmCalls=0;document.querySelector('${L} tr.addrow [name=ghi_chu]').focus()`); await type('x');
await click(L + ' [data-act=add]'); await idle();
await click(L + ' [data-act=cancelall]'); await idle();
ok('Hủy tất cả: one confirm, all rows gone', (await ev(`confirmCalls`)) === 1 && (await n(L)) === 0);
await click(L + ' [data-act=add]'); await idle();
await ev(`confirmCalls=0`); await click(L + ' [data-act=cancelall]'); await idle();
ok('Hủy tất cả on clean rows: no confirm', (await ev(`confirmCalls`)) === 0 && (await n(L)) === 0);

// ===== C. XK: header typed, paste a column of 5 Mã STT =====
const X = '#panel-xk';
await ev(`showTab('xk')`); await idle();
await click(X + ' [data-act=add]'); await idle();
await type('BK-99');
await ev(`(()=>{const r=document.querySelector('${X} tr.addrow');for(const [k,v] of [['ngay_xk','2026-01-06'],['so_pxk','PXK-9']]){const i=r.querySelector('[name='+k+']');i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}))}})()`);
await ev(`qlog.length=0`);
ok('xk: column paste handled', await ev(`paste('${X} tr.addrow [name=ma_stt]', 'T0001\\nT0002\\nT0003\\nT0004\\nT0005\\n')`));
await idle();
ok('xk: 5 rows', (await n(X)) === 5, await n(X));
const xv = await ev(`rowVals('${X}',['tham_chieu','so_pxk','ma_stt','ten_mat_hang','tong_khoi_luong'])`);
ok('xk: header copied to new rows, lookup filled', xv.every((r, i) => r[0] === 'BK-99' && r[1] === 'PXK-9' && r[2] === 'T000' + (i + 1) && r[3] === 'Bản mã ' + (i + 1) && r[4] === '1.130,4'), xv);
const lk = await ev(`qlog.filter(s=>s.startsWith('lenh_sx'))`);
ok('xk: ONE batched lenh_sx lookup (in)', lk.length === 1 && lk[0].includes('in'), lk);
// D. block from a middle column (ghi_chu .. so_lenh_van_chuyen, with the unused column U)
ok('xk: middle-column block handled', await ev(`paste('${X} tr.addrow [name=ghi_chu]', 'note A\\tU-ignored\\tSLX-1\\tSVC-1\\nnote B\\t\\tSLX-2\\tSVC-2')`));
await idle();
const mv = await ev(`rowVals('${X}',['ghi_chu','so_lenh_xuat','so_lenh_van_chuyen','bo_phan_nhan'])`);
ok('xk: middle block mapped (U skipped), rows 1-2 only', JSON.stringify(mv.slice(0, 3)) === JSON.stringify([['note A', 'SLX-1', 'SVC-1', ''], ['note B', 'SLX-2', 'SVC-2', ''], ['', '', '', '']]), mv.slice(0, 3));
// block from Tham chiếu with read-only lookup columns in it
await ev(`paste('${X} tr.addrow:nth-child(3) [name=tham_chieu]', 'BK-7\\t2 Tháng Giêng 2026\\tPXK-7\\tLH\\tHT\\tCT-IGN\\tTên IGN\\tHM IGN\\tT0006')`); await idle();
const tv = (await ev(`rowVals('${X}',['tham_chieu','ngay_xk','loai_hinh_xuat','ma_stt','ma_ct'])`))[2];
ok('xk: lookup columns in paste ignored, STT + lookup applied', JSON.stringify(tv) === JSON.stringify(['BK-7', '02/01/2026', 'LH', 'T0006', 'CT-06']), tv);
// E. one bad STT
await setIn(X, 4, 'ma_stt', 'T9999');
ok('xk: typed unknown STT flagged live', await waitFor(`document.querySelectorAll('${X} tr.addrow')[4].querySelector('td[data-k=ten_mat_hang]').textContent==='Không có trong Lệnh SX'`));
await ev(`inserts.length=0;qlog.length=0`);
await click(X + ' [data-act=saveall]'); await idle();
ok('xk saveall with bad STT: nothing inserted, row 5 marked, summary', (await ev(`inserts.length`)) === 0 && await ev(`document.querySelectorAll('${X} tr.addrow')[4].classList.contains('bad')`) && (await status(X)).startsWith('1 dòng lỗi, chưa lưu dòng nào'), await status(X));
ok('xk validation used one lenh_sx query', (await ev(`qlog.filter(s=>s.startsWith('lenh_sx')).length`)) === 1);
await shot('12-xk-bad-row.png');
await setIn(X, 4, 'ma_stt', 'T0005');
await waitFor(`document.querySelectorAll('${X} tr.addrow')[4].querySelector('td[data-k=ten_mat_hang]').textContent==='Bản mã 5'`);
// rows survive a search reload
await ev(`qlog.length=0;(()=>{const s=document.querySelector('${X} input[type=search]');s.value='BK';s.dispatchEvent(new Event('input',{bubbles:true}))})()`);
await waitFor(`qlog.some(s=>s.includes('range'))`); await idle();
ok('xk: 5 add rows survive search reload, at the top, values kept', (await n(X)) === 5 && await ev(`document.querySelector('${X} tbody tr').classList.contains('addrow')`) && (await ev(`rowVals('${X}',['ma_stt'])`))[2][0] === 'T0006');
await click(X + ' [data-act=saveall]'); await idle();
ins = await ev(`inserts`);
ok('xk saveall: ONE insert of 5 rows, loai GCN, header kept', ins.length === 1 && ins[0].t === 'xuat_kho' && ins[0].payload.length === 5 && ins[0].payload.every(r => r.loai === 'GCN' && r.so_pxk) && ins[0].payload[0].ngay_xk === '2026-01-06', ins[0] && ins[0].payload.map(r => [r.ma_stt, r.tham_chieu, r.ngay_xk]));
ok('xk: no lookup-only fields in payload', ins[0] && !('ma_ct' in ins[0].payload[0]) && !('ten_mat_hang' in ins[0].payload[0]));
// "+" in XK copies header from that row
await click(X + ' [data-act=add]'); await idle();
await type('BK-1'); await click(X + ' tr.addrow [data-row=plus]'); await idle();
ok('xk "+": new row copies header, focus on Mã STT', (await ev(`rowVals('${X}',['tham_chieu'])`))[1][0] === 'BK-1' && (await focused()) === 'ma_stt');
await click(X + ' [data-act=cancelall]'); await idle();

// ===== F. BG: duplicate within the batch, and against the DB =====
const B = '#panel-bg';
await ev(`showTab('bg')`); await idle();
await click(B + ' [data-act=add]'); await idle();
await ev(`paste('${B} tr.addrow [name=ma_stt]', 'T0001\\nT0001\\nT0002')`); await idle();
await ev(`inserts.length=0;cfg.bgHave=['T0002']`);
await click(B + ' [data-act=saveall]'); await idle();
const bst = await status(B);
ok('bg: dup in batch + dup in DB blocked, nothing inserted', (await ev(`inserts.length`)) === 0 && bst.startsWith('2 dòng lỗi') && await ev(`[...document.querySelectorAll('${B} tr.addrow')].map(t=>t.classList.contains('bad')).join()`) === 'false,true,true', bst);
await ev(`cfg.bgHave=[]`);
await setIn(B, 1, 'ma_stt', 'T0003');
await click(B + ' [data-act=saveall]'); await idle();
ins = await ev(`inserts`);
ok('bg: then ONE insert of 3', ins.length === 1 && ins[0].t === 'ban_giao' && ins[0].payload.length === 3, ins);

// ===== Single-cell paste into number/date converts; into text stays native =====
await ev(`showTab('lsx')`); await idle();
await click(L + ' [data-act=add]'); await idle();
ok('single cell into text: native paste (not handled)', !(await ev(`paste('${L} tr.addrow [name=ten_ct]', 'abc')`)));
await ev(`paste('${L} tr.addrow [name=trong_luong_rieng]', '0,09')`);
ok('single cell "0,09" into number -> 0,09', (await ev(`document.querySelector('${L} tr.addrow [name=trong_luong_rieng]').value`)) === '0,09');
await ev(`paste('${L} tr.addrow [name=ngay_ban_hanh]', '31/02/2026')`);
ok('impossible date 31/02 -> invalid', await ev(`document.querySelector('${L} tr.addrow [name=ngay_ban_hanh]').getAttribute('aria-invalid')==='true'`));

// ===== layout with many rows; sổ change drops rows =====
for (let i = 0; i < 9; i++) await click(L + ' [data-act=add]');
await idle();
ok('10 rows open: no outer scrollbar at 1366x768', await fits());
await shot('13-lsx-many-rows.png');
await app.vp(390, 780, true); await ev(`fitTable()`); await idle();
ok('phone 390: no outer scrollbar', await fits(), await ev(`[document.documentElement.scrollWidth,document.documentElement.scrollHeight]`));
await shot('14-phone-many-rows.png');
await app.vp(1366, 768); await idle();
await ev(`setLoai('XCT')`); await idle();
ok('sổ change drops all add rows, bar hidden', (await ev(`document.querySelectorAll('tr.addrow').length`)) === 0 && await ev(`[...document.querySelectorAll('[data-act=saveall]')].every(b=>b.hidden)`));
// cap 500
await ev(`for(let i=0;i<505;i++)addRow('lsx')`); await idle();
ok('cap: 500 rows max with a message', (await n(L)) === 500 && (await status(L)).includes('Tối đa 500'), await n(L));
await click(L + ' [data-act=cancelall]'); await idle();

// the fake db itself: upsert ignores rows whose conflict column is already stored, and records every write
const up = await ev(`(async()=>{const n=writes.length,o={onConflict:'client_id',ignoreDuplicates:true};
  const a=await db.from('t_up').upsert([{client_id:'a',v:1},{client_id:'b',v:2}],o).select();
  const b=await db.from('t_up').upsert([{client_id:'a',v:9},{client_id:'c',v:3}],o).select();
  return {a:a.data.map(x=>x.client_id),b:b.data.map(x=>x.client_id),w:writes.length-n,stored:store.t_up.map(x=>x.client_id+x.v)}})()`);
ok('fake db: upsert ignoreDuplicates by onConflict column', JSON.stringify(up) === '{"a":["a","b"],"b":["c"],"w":2,"stored":["a1","b2","c3"]}', up);
ok('no console errors', app.errors().length === 0, app.logs);
await done();
