// Xuất kho list: a print icon in the Tham chiếu cell (In bảng kê) and in the Số PXK cell (In phiếu xuất).
import { openApp, ok, done } from './cdp.mjs';

const FAKE = `cfg.count=120;
const R=(id,tc,so)=>({id,version:1,loai:'GCN',ma_stt:'T00'+id,tham_chieu:tc,so_pxk:so,ngay_xk:'2026-12-01',ten_ct:'Nhà xưởng',hang_muc:'Kèo',ten_mat_hang:'Bản mã',so_luong:2,trong_luong_rieng:3,tong_khoi_luong:6,loai_hinh_xuat:'Xuất công trình',hinh_thuc_xuat:'Xe',bo_phan_nhan:'Đội 1'});
const ROWS=[R(4,'L2T1','AH26/12-123'),R(3,'','AH26/12-124'),R(2,'L2T2',''),R(1,'','')].concat(Array.from({length:46},(_,i)=>R(100+i,'F'+i,'PX'+i)));
window.rpcs=[];window.vlog=[];
window.handle=function(q){const has=op=>q.ops.find(o=>o[0]===op);
  if(q.t==='rpc:phieu_xuat_kho'){rpcs.push(q.args);return{data:[{ma_stt:'T0004',ten_mat_hang:'Bản mã',quy_cach:'200*10',dvt:'Tấm',trong_luong_rieng:3,sl_pkl:2,sl_da_bg:2,sl_da_xuat:2,sl_thuc_xuat:2,sl_quy_doi:6,sl_con_lai:0}],error:null};}
  if(q.t==='v_xuat_kho'&&(has('ilike')||q.ops.some(o=>o[0]==='eq'&&o[1]==='so_pxk'))){vlog.push(JSON.parse(JSON.stringify(q.ops)));const e=q.ops.find(o=>o[0]==='eq'&&o[1]==='so_pxk'),i=has('ilike');return{data:[{...ROWS[0],so_pxk:e?e[2]:ROWS[0].so_pxk,tham_chieu:i&&i[1]==='tham_chieu'?i[2]:ROWS[0].tham_chieu}],error:null};}
  if(q.t==='v_xuat_kho')return{data:ROWS,error:null,count:cfg.count};
  return{data:[],error:null,count:0};};`;
const X = '#panel-xk';
const app = await openApp({ fake: FAKE });
const { ev, idle, key, click, copy } = app;
const j = JSON.stringify;
const q = (r, sel) => `document.querySelector('${X} tbody tr[data-r="${r}"] ${sel}')`;
const cellOf = (r, col) => `${q(r, '')}.cells[${col}]`; // 0 = the Sửa / Xóa column; Tham chiếu 1, Số PXK 3
const txt = (r, col) => ev(`${cellOf(r, col)}.textContent`);
const has = (r, col, a) => ev(`!!${cellOf(r, col)}.querySelector('button[data-act=${a}]')`);

await ev(`showTab('xk')`); await idle();

// ===== icons only for non-empty cells, only in Xuất kho =====
ok('row 0: bảng kê icon in the Tham chiếu cell, phiếu icon in the Số PXK cell', (await has(0, 1, 'pbk')) && (await has(0, 3, 'ppx')));
ok('row 1 (no Tham chiếu): no bảng kê icon, phiếu icon stays', !(await has(1, 1, 'pbk')) && (await has(1, 3, 'ppx')));
ok('row 2 (no Số PXK): no phiếu icon, bảng kê icon stays', (await has(2, 1, 'pbk')) && !(await has(2, 3, 'ppx')));
ok('row 3 (both empty): no icons at all', await ev(`!${q(3, '')}.querySelector('.pbtn')`));
ok('the icons are not in the other columns', await ev(`[...document.querySelectorAll('${X} tbody tr[data-r="0"] td')].filter(td=>td.querySelector('.pbtn')).length===2`));
await ev(`showTab('lsx')`); await idle(); await ev(`showTab('bg')`); await idle();
ok('Lệnh SX and Bàn giao lists have none', await ev(`!document.querySelector('#panel-lsx .pbtn, #panel-bg .pbtn')`));
await ev(`showTab('xk')`); await idle();

// ===== what the icons are =====
const b0 = `${q(0, 'button[data-act=pbk]')}`, p0 = `${q(0, 'button[data-act=ppx]')}`;
ok('bảng kê icon: real button, type=button, Vietnamese aria-label and title', await ev(`(b=>b.tagName==='BUTTON'&&b.type==='button'&&b.getAttribute('aria-label')==='In bảng kê tham chiếu L2T1'&&b.title==='In bảng kê tham chiếu L2T1')(${b0})`));
ok('phiếu icon: real button, type=button, Vietnamese aria-label and title', await ev(`(b=>b.tagName==='BUTTON'&&b.type==='button'&&b.getAttribute('aria-label')==='In phiếu xuất AH26/12-123'&&b.title==='In phiếu xuất AH26/12-123')(${p0})`));
ok('16px stroke svg, aria-hidden, no text inside the button', await ev(`[${b0},${p0}].every(b=>{const s=b.querySelector('svg'),c=getComputedStyle(s);return s.getAttribute('aria-hidden')==='true'&&b.textContent.trim()===''&&c.width==='16px'&&c.height==='16px'&&c.fill==='none'&&c.stroke!=='none'})`));
ok('the icon sits right of the text', await ev(`(td=>{const t=document.createRange();t.selectNodeContents(td.firstChild);return td.querySelector('.pbtn').getBoundingClientRect().left>=t.getBoundingClientRect().right-0.5})(${cellOf(0, 1)})`));

// ===== the cell text is untouched =====
ok('cell text (textContent) is exactly the value', (await txt(0, 1)) === 'L2T1' && (await txt(0, 3)) === 'AH26/12-123');
ok('the cell tooltip is still the value; the icon has no data-r / does not start a cell block', await ev(`${cellOf(0, 1)}.title==='L2T1'&&${cellOf(0, 3)}.title==='AH26/12-123'`));
ok('icons are not selectable text (user-select none)', await ev(`getComputedStyle(${b0}).userSelect==='none'`));
await ev(`cellSel.key='xk';cellSel.a={r:0,c:0};cellSel.b={r:1,c:2};paintSel()`);
ok('Ctrl+C of a block copies the plain values, no icon text', (await copy()) === 'L2T1\t2026-12-01\tAH26/12-123\r\n\t2026-12-01\tAH26/12-124');
await ev(`clearSel()`);
ok('rows with and without icons have the same height', await ev(`${q(0, '')}.offsetHeight===${q(3, '')}.offsetHeight`));

// ===== keyboard =====
await ev(`${q(0, '[data-act=del]')}.focus()`);
await key('Tab');
ok('Tab reaches the bảng kê icon with a visible focus ring', await ev(`(a=>a.dataset.act==='pbk'&&a.matches(':focus-visible')&&getComputedStyle(a).outlineStyle!=='none'&&parseFloat(getComputedStyle(a).outlineWidth)>=2)(document.activeElement)`), await ev(`document.activeElement.outerHTML.slice(0,120)`));
await key('Tab');
ok('...then the phiếu icon', await ev(`document.activeElement.dataset.act==='ppx'`));

// ===== click: In bảng kê =====
await ev(`document.querySelector('${X} [data-act=next]').click()`); await idle();
await ev(`document.querySelector('${X} .table-wrap').scrollTop=150`);
const scroll0 = await ev(`document.querySelector('${X} .table-wrap').scrollTop`);
ok('(setup) on page 2, table scrolled', (await ev(`state.lists.xk.page`)) === 1 && scroll0 > 0, scroll0);
await ev(`window.vq=[];document.querySelector('${X} tbody tr[data-r="0"] button[data-act=pbk]').focus({preventScroll:true});document.querySelector('${X} tbody tr[data-r="0"] button[data-act=pbk]').click()`); await idle();
ok('opens the bảng kê screen with the Tham chiếu filled', (await ev(`state.tab`)) === 'bangke' && !(await ev(`document.getElementById('panel-bangke').hidden`)) && (await ev(`document.querySelector('form[data-print=bangke] [name=key]').value`)) === 'L2T1');
const bq = await ev(`JSON.stringify(vlog.at(-1))`);
ok('...bảng kê query: Tham chiếu L2T1 of sổ GCN', bq.includes('["ilike","tham_chieu","L2T1"]') && bq.includes('["eq","loai","GCN"]'), bq);
ok('...the sheet is loaded and ready to print (In enabled), for the same sổ', await ev(`!!document.querySelector('#sheet-bangke .bk-title')&&document.querySelector('#sheet-bangke .bk-title').textContent.includes('GIA CÔNG NGOÀI')&&!document.querySelector('#panel-bangke [data-act=print]').disabled&&document.querySelector('#panel-bangke .status').textContent==='Sổ Gia công ngoài.'`), bq);
const back = `document.querySelector('#panel-bangke [data-act=back]')`;
ok('a "Quay lại Xuất kho" button is at the top of the panel, inside the no-print toolbar', await ev(`(b=>!!b&&!b.hidden&&b.type==='button'&&b.textContent.trim()==='Quay lại Xuất kho'&&b.closest('form.no-print')!==null)(${back})`));
const before = await ev(`document.getElementById('sheet-bangke').innerHTML`);
await app.send('Emulation.setEmulatedMedia', { media: 'print' });
ok('print media: the back button and toolbar are gone, the sheet is exactly what it was', await ev(`${back}.getClientRects().length===0&&getComputedStyle(${back}.closest('form')).display==='none'&&document.getElementById('sheet-bangke').innerHTML===${j(before)}&&!document.getElementById('sheet-bangke').innerHTML.includes('Quay lại')&&!document.getElementById('sheet-bangke').innerHTML.includes('pbtn')`));
await app.send('Emulation.setEmulatedMedia', { media: '' });
const nList = await ev(`qlog.filter(x=>x.startsWith('v_xuat_kho:')&&!x.includes('ilike')).length`);
await ev(`${back}.click()`); await idle();
ok('back returns to the Xuất kho list on the same page, same scroll, without reloading', (await ev(`state.tab`)) === 'xk' && (await ev(`state.lists.xk.page`)) === 1 && (await ev(`document.querySelector('${X} .pagego').value`)) === '2' &&
  (await ev(`document.querySelector('${X} .table-wrap').scrollTop`)) === scroll0 && (await ev(`qlog.filter(x=>x.startsWith('v_xuat_kho:')&&!x.includes('ilike')).length`)) === nList);
ok('...and focus is back on the icon that was used', await ev(`document.activeElement.dataset.act==='pbk'&&document.activeElement.closest('tr').dataset.r==='0'`), await ev(`document.activeElement.outerHTML.slice(0,100)`));

// ===== click: In phiếu xuất =====
await ev(`document.querySelector('${X} tbody tr[data-r="0"] button[data-act=ppx]').click()`); await idle();
ok('opens the In phiếu XK screen with that Số PXK filled and the phiếu loaded', (await ev(`state.tab`)) === 'phieu' && (await ev(`document.querySelector('form[data-print=phieu] [name=key]').value`)) === 'AH26/12-123' &&
  (await ev(`document.getElementById('sheet-phieu').innerHTML.includes('AH26/12-123')&&!document.querySelector('#panel-phieu [data-act=print]').disabled`)));
const vl = await ev(`JSON.stringify(vlog.at(-1))`);
ok('...the phiếu was fetched for exactly that stored Số PXK of the list sổ (eq, no ilike), rpc with GCN', (await ev(`JSON.stringify(rpcs.at(-1))`)) === '{"p_loai":"GCN","p_so_pxk":"AH26/12-123"}' && vl.includes('["eq","so_pxk","AH26/12-123"]') && !vl.includes('ilike'), vl);
ok('phiếu panel has its own back button', await ev(`(b=>!!b&&!b.hidden)(document.querySelector('#panel-phieu [data-act=back]'))`));
await ev(`document.querySelector('#panel-phieu [data-act=back]').click()`); await idle();
ok('back from the phiếu: Xuất kho, same page', (await ev(`state.tab`)) === 'xk' && (await ev(`state.lists.xk.page`)) === 1);

// ===== opened from elsewhere: no back button =====
await ev(`openPhieu('AH26/12-124','GCN')`); await idle();
ok('a phiếu opened from Báo cáo (openPhieu) shows no "Quay lại Xuất kho"', await ev(`document.querySelector('#panel-phieu [data-act=back]').hidden`));
await ev(`showTab('xk')`); await idle();
// ===== both printed sheets: A4 landscape with the company header image on top =====
ok('PAGE_CSS: phiếu and bảng kê are both A4 landscape', await ev(`/A4 landscape/.test(PAGE_CSS.phieu)&&/A4 landscape/.test(PAGE_CSS.bangke)&&!/portrait/.test(PAGE_CSS.bangke)`));
ok('both sheets are the landscape sheet (29.7 cm) on screen', await ev(`['sheet-phieu','sheet-bangke'].every(i=>document.getElementById(i).classList.contains('landscape')&&!document.getElementById(i).classList.contains('portrait'))`));
await ev(`document.getElementById('sheet-phieu').innerHTML=renderPhieu({so_pxk:'AH26/12-1',ngay_xk:'2026-12-14'},[],'GCN');document.getElementById('sheet-bangke').innerHTML=renderBangKe([],'GCN')`);
await ev(`showTab('phieu')`); await idle();
await ev(`new Promise(r=>{const i=document.querySelector('#sheet-phieu img.letterhead');i.complete?r():i.onload=r})`);
ok('phiếu: header image tieu-de.jpg first in the sheet, loaded, full width', await ev(`(i=>i&&i.getAttribute('src')==='tieu-de.jpg'&&i.naturalWidth===1174&&i===document.querySelector('#sheet-phieu .fit').firstElementChild&&Math.abs(i.getBoundingClientRect().width-i.parentElement.getBoundingClientRect().width)<2)(document.querySelector('#sheet-phieu img.letterhead'))`));
await ev(`showTab('bangke')`); await idle();
await ev(`new Promise(r=>{const i=document.querySelector('#sheet-bangke img.letterhead');i.complete?r():i.onload=r})`);
ok('bảng kê: header image first in the sheet, then the title', await ev(`(f=>f.firstElementChild.matches('img.letterhead[src="tieu-de.jpg"]')&&f.children[1].matches('h1.bk-title')&&f.firstElementChild.naturalWidth===1174)(document.querySelector('#sheet-bangke .fit'))`));
ok('no script errors', app.errors().length === 0, app.errors());
await done();
