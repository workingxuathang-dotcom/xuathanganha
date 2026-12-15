// Cell block select + copy in a list table (was harness8), and drag auto-scroll (was harness9).
import { openApp, ok, done } from './cdp.mjs';

const FAKE = `window.mx=41;
const rowsFor=t=>Array.from({length:8},(_,i)=>({id:100-i,loai:'GCN',ma_stt:'T00'+(40-i),so_lenh_sx:'LSX-01',ten_ct:'Nhà xưởng',ma_ct:'CT-AH01',ten_mat_hang:'Bản mã',so_luong:12,trong_luong_rieng:94.2,tong_khoi_luong:1130.4,tham_chieu:'BK-12',so_pxk:'PXK-01',ngay_xk:'2026-12-01'}));
window.handle=function(q){const has=(op)=>q.ops.find(o=>o[0]===op);
  if(q.t==='lenh_sx'&&has('filter')){const n=+has('filter')[3].match(/\\{(\\d)\\}/)[1];return{data:n===4?[{ma_stt:'T'+String(mx).padStart(4,'0')}]:[],error:null};}
  if(q.t==='lenh_sx')return{data:[],error:null};
  if(q.t==='ban_giao')return{data:[],error:null};
  const r={data:rowsFor(q.t),error:null,count:8};
  if(cfg.rows50){r.data=Array.from({length:50},(_,i)=>({...r.data[0],id:300-i,ma_stt:'T'+String(100-i).padStart(4,'0')}));r.count=50;}
  return r;};`;
const X = '#panel-xk';
const DRAG = `(w=>w.scrollTop+','+w.scrollLeft)(document.querySelector('${X} .table-wrap'))+JSON.stringify(cellSel.b)`; // drag auto-scroll moves per animation frame: wait while it still moves

// ===== cell block select + copy =====
{
  const app = await openApp({ fake: FAKE });
  const { ev, key, click, idle, mouse, copy, shot } = app;
  await ev(`showTab('xk')`); await idle();
  const colIdx = label => ev(`[...document.querySelectorAll('${X} thead th')].findIndex(th=>th.textContent===${JSON.stringify(label)})`);
  const cellXY = async (r, label) => { const c = await colIdx(label); return ev(`(()=>{const td=document.querySelectorAll('${X} tbody tr')[${r}].cells[${c}];td.scrollIntoView({block:'nearest',inline:'nearest'});const b=td.getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()`); };
  const nsel = () => ev(`document.querySelectorAll('${X} td.sel').length`);

  const p1 = await cellXY(0, 'Tham chiếu'), p3 = await cellXY(2, 'Số PXK');
  await mouse('mousePressed', p1); await mouse('mouseMoved', await cellXY(1, 'Ngày XK')); await mouse('mouseMoved', p3); await mouse('mouseReleased', p3);
  ok('drag paints a 3x3 block only', (await nsel()) === 9, await nsel());
  ok('no native text selection across rows', (await ev(`getSelection().toString()`)) === '');
  let cp = await copy();
  ok('Ctrl+C copies the block as TSV, date as ISO', cp === Array(3).fill('BK-12\t2026-12-01\tPXK-01').join('\r\n'), cp);

  // numbers: displayed vi-VN, copied raw
  const pn = await cellXY(3, 'Tổng khối lượng');
  const shown = await ev(`document.querySelectorAll('${X} tbody tr')[3].cells[${await colIdx('Tổng khối lượng')}].textContent`);
  await mouse('mousePressed', pn); await mouse('mouseReleased', pn);
  cp = await copy();
  ok('single cell: shown ' + shown + ', copied raw 1130.4', (await nsel()) === 1 && cp === '1130.4', cp);

  // Shift+click extends from the anchor
  const pe = await cellXY(5, 'Số lượng');
  await mouse('mousePressed', pe, 8); await mouse('mouseReleased', pe, 8);
  ok('Shift+click extends block (3 rows x 3 cols)', (await nsel()) === 9, await nsel());
  cp = await copy();
  ok('extended copy: 3 lines x 3 cells', cp.split('\r\n').map(l => l.split('\t').length).join() === '3,3,3', cp);

  // Esc clears, click outside clears
  await key('Escape'); ok('Esc clears', (await nsel()) === 0);
  await mouse('mousePressed', p1); await mouse('mouseReleased', p1);
  const out = await ev(`(()=>{const b=document.querySelector('${X} .status').getBoundingClientRect();return [b.x+5,b.y+5]})()`);
  await mouse('mousePressed', out); await mouse('mouseReleased', out);
  ok('click outside the table clears', (await nsel()) === 0);

  // typed text in an add row: native copy untouched
  await click(X + ' [data-act=add]'); await idle();
  await mouse('mousePressed', p1); await mouse('mouseReleased', p1); // block exists
  await ev(`(()=>{const i=document.querySelector('${X} tr.addrow [name=tham_chieu]');i.focus();i.value='ABC';i.select()})()`);
  cp = await copy();
  ok('copy inside an input is not replaced by the block', cp !== 'BK-12', cp);
  const pc = await cellXY(1, 'Tham chiếu'); await mouse('mousePressed', pc); await mouse('mouseReleased', pc);
  ok('mousedown on a cell moves focus out of the input', await ev(`document.activeElement.tagName!=='INPUT'`));
  const xy = await ev(`(()=>{const b=document.querySelector('${X} tr.addrow td.ro').getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()`);
  await mouse('mousePressed', xy); await mouse('mouseReleased', xy);
  ok('add-row cells are not selectable', (await nsel()) === 0);
  await ev(`cancelAll('xk')`); await idle();

  // buttons still work, reload clears
  await mouse('mousePressed', p1); await mouse('mouseReleased', p1);
  await click(X + ' tbody [data-act=edit]'); await idle();
  ok('Sửa still opens the form', await ev(`!!document.querySelector('dialog[open]')`));
  await ev(`document.querySelector('dialog[open]').close()`);
  await ev(`loadList('xk')`); await idle();
  ok('reload clears the block', (await nsel()) === 0 && (await ev(`cellSel.a`)) === null);
  await shot('cellsel.png');
  ok('no console errors (block select)', app.errors().length === 0, app.logs);
  await app.close();
}

// ===== drag auto-scroll (50 rows) =====
{
  const app = await openApp({ fake: FAKE + `cfg.rows50=true;` });
  const { ev, idle, mouse, copy, waitProgress } = app;
  const still = () => ev(`__progress(()=>false,()=>(${DRAG}),10)`); // returns once scroll and block stayed the same for 10 frames
  await ev(`showTab('xk')`); await idle();
  const W = () => ev(`(()=>{const w=document.querySelector('${X} .table-wrap'),r=w.getBoundingClientRect();return {top:r.top,bottom:r.top+w.clientHeight,left:r.left,right:r.left+w.clientWidth,st:w.scrollTop,sl:w.scrollLeft,sh:w.scrollHeight,ch:w.clientHeight}})()`);
  const xy = (r, c) => ev(`(()=>{const b=document.querySelectorAll('${X} tbody tr')[${r}].cells[${c}].getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()`);
  const B = () => ev(`cellSel.b`);
  const w = await W();
  ok('table scrolls (50 rows taller than the box)', w.sh > w.ch, w);
  const start = await xy(0, 1);
  await mouse('mousePressed', start);
  await mouse('mouseMoved', [start[0] + 5, start[1] + 10]); await still();
  ok('small move inside: no scroll', (await W()).st === 0);
  await mouse('mouseMoved', [start[0], w.bottom + 40]);
  await waitProgress(`document.querySelector('${X} .table-wrap').scrollTop>200`, DRAG);
  const w2 = await W(), b2 = await B();
  ok('mouse below the box: table scrolls down', w2.st > 200, w2.st);
  ok('block grows down with the scroll', b2.r > 8 && b2.c === 0, b2);
  await waitProgress(`(w=>w.scrollTop+w.clientHeight>=w.scrollHeight-2)(document.querySelector('${X} .table-wrap'))&&cellSel.b.r===49`, DRAG);
  const w3 = await W(), b3 = await B();
  ok('resting below keeps scrolling to the end, block reaches last row', w3.st + w3.ch >= w3.sh - 2 && b3.r === 49, { st: w3.st, r: b3.r });
  await mouse('mouseMoved', [w.right + 60, w.bottom - 30]);
  await waitProgress(`document.querySelector('${X} .table-wrap').scrollLeft>100&&cellSel.b.c>5`, DRAG);
  const w4 = await W(), b4 = await B();
  ok('mouse right of the box: scrolls right, block widens', w4.sl > 100 && b4.c > 5, { sl: w4.sl, c: b4.c });
  const end = [w.right - 80, w.bottom - 30];
  await mouse('mouseMoved', end); await still();
  const w5 = await W(); await still();
  ok('back inside: scrolling stops', (await W()).sl === w5.sl && (await W()).st === w5.st);
  await mouse('mouseReleased', end);
  const b5 = await B(), nsel = await ev(`document.querySelectorAll('${X} td.sel').length`);
  ok('block painted = rows x cols', nsel === (b5.r + 1) * (b5.c + 1), { nsel, b5 });
  const lines = (await copy()).split('\r\n');
  ok('copy has every row of the block', lines.length === b5.r + 1 && lines.every(l => l.split('\t').length === b5.c + 1), lines.length);
  const w6 = await W();
  await mouse('mouseMoved', [w.left + 200, w.top + 5]); await still();
  ok('after release, moving to the edge does nothing', (await W()).st === w6.st);
  // drag up: from bottom back to top
  await ev(`document.querySelector('${X} .table-wrap').scrollLeft=0`);
  const s2 = await xy(49, 2); await mouse('mousePressed', s2);
  await mouse('mouseMoved', [s2[0], w.top - 40]);
  await waitProgress(`document.querySelector('${X} .table-wrap').scrollTop===0&&cellSel.b.r===0`, DRAG);
  const w7 = await W(), b7 = await B();
  await mouse('mouseReleased', [s2[0], w.top - 40]);
  ok('drag above the box: scrolls up to the top, block reaches row 0', w7.st === 0 && b7.r === 0, { st: w7.st, b7 });
  ok('no console errors (auto-scroll)', app.errors().length === 0, app.logs);
}
await done();
