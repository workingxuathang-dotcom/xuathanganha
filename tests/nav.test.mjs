// Left sidebar: structure from LINES / MODULES, the product-line switcher (Cấu kiện | Thép cắt: placeholder, remembered, hook), the hidden print
// entries, the collapsible Quản trị card, switching, contrast, keyboard, collapse (remembered), drawer on a phone,
// no outer scrollbar on any screen at 5 sizes, print media. (was harness12)
import { openApp, ok, done, sleep } from './cdp.mjs';


// fake db: 50 list rows a page (500 in all), a long phiếu, small report answers
const INIT = `window.rpcLog=[];sessionStorage.removeItem('bc');
const row=i=>({id:1000-i,loai:'GCN',ma_stt:'T'+String(500-i).padStart(4,'0'),so_lenh_sx:'LSX-'+i,ngay_ban_hanh:'2026-12-01',so_lan_ban_hanh:'1',ma_ct:'CT-'+(i%7),ten_ct:'Nhà xưởng '+(i%7),hang_muc:'Kèo',don_vi_gia_cong:'Xưởng',loai_hinh_sx:'SX',chung_loai:'Thép',ten_mat_hang:'Bản mã',quy_cach:'200*10',chieu_dai:'PL10',dvt:'Tấm',so_luong:12,trong_luong_rieng:94.2,tong_khoi_luong:1130.4,tham_chieu:'BK-1',so_pxk:'PXK-'+i,ngay_xk:'2026-12-09',ngay_bg:'2026-12-08',loai_hinh_xuat:'Gia công ngoài',hinh_thuc_xuat:'Xe',bo_phan_nhan:'Đội 1',so_lenh_xuat:'LX',ghi_chu:''});
const n=k=>Array.from({length:k},(_,i)=>i);
window.handle=function(q){const r=q.ops.find(o=>o[0]==='range'),a=q.args||{};let all;
  if(q.t.startsWith('rpc:')){const f=q.t.slice(4);rpcLog.push(f);if(f==='bc_tong_quan')return{data:null,error:{code:'PGRST202'}};
    if(f==='bc_tinh_hinh')all=a.p_nhom==='tong'?[{loai:null,so_dong:30,kl_lenh:'300000',kl_xuat:'250000',kl_con:'50000'}]:n(30).map(i=>({loai:'GCN',ma_ct:'CT-'+i,ten_ct:'Công trình '+i,hang_muc:'H',ma_stt:'T'+i,ten_mat_hang:'M',quy_cach:'Q',dvt:'Tấm',so_dong:1,sl_lenh:'1',sl_bg:'1',sl_xuat:'1',sl_con:'0',kl_lenh:String(10000+i),kl_xuat:'9000',kl_con:String(1000+i)}));
    else if(f==='bc_theo_thang')all=n(12).map(i=>({thang:i+1,so_phieu:2,so_dong:5,sl:'10',kl:String(a.p_nam===new Date().getFullYear()?(i+1)*1000:0)}));
    else if(f==='bc_xuat_theo_ngay')all=a.p_nhom==='so'?(+String(a.p_tu).slice(0,4)===new Date().getFullYear()?['XCT','DC','GCN'].filter(s=>!a.p_loai||s===a.p_loai).map((s,i)=>({nhom:s,ten:null,so_phieu:10+i,so_dong:20,sl:'40',kl:String(26000*(i+1))})):[]):n(12).map(i=>({nhom:a.p_nhom==='ngay'?'2026-12-'+String(i+1).padStart(2,'0'):'CT-'+i,ten:'T '+i,so_phieu:2,so_dong:4,sl:'8',kl:String(5000-i*100)}));
    else if(f==='bc_phieu')all=n(60).map(i=>({loai:'GCN',so_pxk:'PXK-'+i,ngay_xk:'2026-12-09',tham_chieu:'BK',ma_ct:'CT-1',ten_ct:'A',loai_hinh_xuat:'X',so_dong:'1',sl:'2',kl:'3'}));
    else if(f==='phieu_xuat_kho')all=n(30).map(i=>({ma_stt:'T'+i,ten_mat_hang:'Bản mã',quy_cach:'200*10',dvt:'Tấm',trong_luong_rieng:94.2,sl_pkl:12,sl_da_bg:12,sl_da_xuat:12,sl_thuc_xuat:12,sl_quy_doi:1130.4,sl_con_lai:0}));
    else all=[];
    return{data:r?all.slice(r[1],r[2]+1):all,error:null,count:q.opts&&q.opts.count?all.length:null};}
  if(q.t==='v_xuat_kho'&&q.ops.some(o=>o[1]==='so_pxk'||o[1]==='tham_chieu'))return{data:n(q.ops.some(o=>o[1]==='tham_chieu')?40:1).map(row),error:null};
  return{data:n(50).map(row),error:null,count:500};};
`;
const rowsShown = () => ev(`(()=>{const w=document.querySelector('.panel:not([hidden]) .table-wrap'),h=w.querySelector('thead').getBoundingClientRect().height,r=w.querySelector('tbody tr[data-r]').getBoundingClientRect().height;return Math.floor((w.clientHeight-h)/r)})()`);
const LISTS = ['lsx', 'bg', 'xk'];

const app = await openApp({ fake: INIT });
const { ev, send, key, click, idle, shot, vp, noScroll } = app;
const active = () => ev(`document.activeElement&&(document.activeElement.id||document.activeElement.className)`);
// rows the same tables showed at 1366x768 before the sidebar (measured on the pre-sidebar copy, same fake data)
const before = { lsx: 10, bg: 11, xk: 10 };
const after = {};
for (const t of LISTS) { await ev(`showTab('${t}')`); await idle(); after[t] = await rowsShown(); }
ok('1366x768: list tables show at least as many rows as before the sidebar (the tab bar is gone)', LISTS.every(t => after[t] >= before[t]), { before, after });
await ev(`showTab('lsx')`); await idle();

// ----- structure, from MODULES -----
const nav = () => ev(`[...document.querySelectorAll('.side-nav :is(.mod-name,.grp,.sep,.nav-item)')].map(e=>e.classList.contains('sep')?'---':e.className.split(' ')[0]+':'+e.textContent)`);
ok('sidebar from MODULES: the menu (Lệnh SX, Bàn giao, Xuất kho, Báo cáo, Luồng công việc, Hướng dẫn sử dụng last; no group headings, no separator) with the print entries (In phiếu XK, In bảng kê) registered between Xuất kho and Báo cáo but hidden, Quản trị (Người dùng, Nhật ký hoạt động; hidden until a role is known); no "Sắp có" item', JSON.stringify(await nav()) === JSON.stringify(['nav-item:Lệnh SX', 'nav-item:Bàn giao', 'nav-item:Xuất kho', 'nav-item:In phiếu XK', 'nav-item:In bảng kê', 'nav-item:Báo cáo', 'nav-item:Luồng công việc', 'nav-item:Hướng dẫn sử dụng', 'mod-name:Quản trị', 'nav-item:Người dùng', 'nav-item:Nhật ký hoạt động']) &&
  await ev(`Array.isArray(MODULES)&&MODULES.length===2&&MODULES[0].groups[0].items.filter(i=>i.hidden).map(i=>i.tab).join()==='phieu,bangke'&&MODULES[1].roles.join()==='root,admin'&&Array.isArray(LINES)&&LINES.map(l=>l.id).join()==='ck,tc'&&LINES.every(l=>l.label&&l.icon&&Array.isArray(l.loai))&&LINES[0].ready===true&&LINES[1].ready===false&&document.querySelectorAll('.nav-item').length===MODULES.reduce((s,m)=>s+m.groups.reduce((s,g)=>s+g.items.length,0),0)&&[...document.querySelectorAll('[data-roles]')].every(e=>e.hidden)&&!document.querySelector('.grp,.sep,.soon,.badge')`), await nav());
ok('the print entries are hidden from the menu (not displayed, not focusable) but stay registered: #tab-phieu / #tab-bangke exist with their panels', await ev(`['phieu','bangke'].every(t=>{const b=document.getElementById('tab-'+t);return b&&!b.offsetParent&&b.closest('li[hidden]')&&document.getElementById('panel-'+t)&&b.getAttribute('aria-controls')==='panel-'+t})&&NAV.phieu.mod==='Cấu kiện'`));
ok('brand "Kho TP-BTP" in the sidebar and the page title; old tab bar gone', (await ev(`document.title`)) === 'Kho TP-BTP' && (await ev(`document.querySelector('.side .brand').textContent`)) === 'Kho TP-BTP' && (await ev(`!document.querySelector('.tabs,[role=tab],[role=tablist]')`)));
ok('a nav landmark (aria-label) of buttons in plain lists (no group headings any more); every item has an icon and a tooltip', await ev(`(()=>{const n=document.querySelector('.side-nav');return n.tagName==='NAV'&&n.getAttribute('aria-label')==='Chức năng'&&[...n.querySelectorAll('.nav-item')].every(b=>b.tagName==='BUTTON'&&b.querySelector('svg[aria-hidden=true]')&&b.title===b.textContent&&b.closest('ul'))})()`));
// ----- the product-line switcher -----
const sw = () => ev(`[...document.querySelectorAll('#linesw .line-opt')].map(b=>b.dataset.line+':'+b.getAttribute('aria-checked')+':'+b.tabIndex)`);
ok('switcher: a labelled radio group, first in the sidebar nav area, "Cấu kiện" chosen by default (state.line, body[data-line], sessionStorage), roving tabindex', await ev(`(()=>{const g=document.getElementById('linesw'),r=[...g.querySelectorAll('[role=radio]')];return g.getAttribute('role')==='radiogroup'&&g.getAttribute('aria-label')==='Dòng sản phẩm'&&r.map(b=>b.textContent).join()==='Cấu kiện,Thép cắt'&&r.every(b=>b.tagName==='BUTTON'&&b.getAttribute('aria-label')===b.textContent&&b.title===b.textContent)&&state.line==='ck'&&document.body.dataset.line==='ck'&&sessionStorage.getItem('line')==='ck'&&localStorage.getItem('line')===null&&g.nextElementSibling.matches('.side-nav')&&g.previousElementSibling.matches('.side-head')})()`) && JSON.stringify(await sw()) === JSON.stringify(['ck:true:0', 'tc:false:-1']), await sw());
ok('switcher: the Cấu kiện screens show (no placeholder), the placeholder panel exists and is hidden', await ev(`document.getElementById('panel-tc').hidden&&!document.getElementById('panel-lsx').hidden&&!document.body.classList.contains('line-ph')`));
// ----- switching -----
for (const [t, label] of [['bg', 'Bàn giao'], ['xk', 'Xuất kho'], ['phieu', 'In phiếu XK'], ['bangke', 'In bảng kê'], ['baocao', 'Báo cáo'], ['luongcv', 'Luồng công việc'], ['huongdan', 'Hướng dẫn sử dụng'], ['lsx', 'Lệnh SX']]) {
  await click('#tab-' + t); await idle();
  ok(`click "${label}": its panel only, aria-current=page on it only, breadcrumb "Cấu kiện › ${label}"`, await ev(`state.tab==='${t}'&&[...document.querySelectorAll('.panel')].every(p=>p.hidden===(p.id!=='panel-${t}'))&&
    [...document.querySelectorAll('.nav-item')].every(b=>(b.getAttribute('aria-current')==='page')===(b.id==='tab-${t}'))&&document.getElementById('panel-${t}').getAttribute('aria-labelledby')==='tab-${t}'`) &&
    (await ev(`document.getElementById('crumb').textContent`)) === 'Cấu kiện › ' + label);
}
await sleep(3300); // (the dashboard intro, 3 s, may still be running) the item's colour and bar transitions (.15s, .2s) have finished
ok('the current item is marked by more than colour: bold, white block, a 4px bar (::before) that the other items do not show', await ev(`(()=>{const c=getComputedStyle(document.querySelector('.nav-item[aria-current=page]')),o=getComputedStyle(document.getElementById('tab-bg')),cb=getComputedStyle(document.querySelector('.nav-item[aria-current=page]'),'::before'),ob=getComputedStyle(document.getElementById('tab-bg'),'::before');return c.fontWeight==='700'&&o.fontWeight!=='700'&&c.backgroundColor==='rgb(255, 255, 255)'&&o.backgroundColor!=='rgb(255, 255, 255)'&&parseFloat(cb.width)===4&&cb.opacity==='1'&&ob.opacity==='0'&&cb.backgroundColor!=='rgba(0, 0, 0, 0)'})()`));
// contrast of the white text on the sidebar, for each sổ and for Báo cáo (slate)
const lum = c => { const f = /^color\(srgb/.test(c), [r, g, b] = c.replace(/^color\(srgb/, '').match(/\d*\.?\d+/g).slice(0, 3).map(v => { v = f ? +v : v / 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
const sideBg = () => ev(`getComputedStyle(document.querySelector('.side')).backgroundColor`);
const bgs = {};
for (const so of ['XCT', 'DC', 'GCN']) { await click(`.so input[value=${so}]`); await idle(); bgs[so] = await sideBg(); }
await click('#tab-baocao'); await idle(); bgs.baocao = await sideBg();
const ratios = Object.fromEntries(Object.entries(bgs).map(([k, v]) => [k, +(1.05 / (lum(v) + .05)).toFixed(1)]));
ok('sidebar colour follows the sổ (slate on Báo cáo); white text >= 7:1 on all four', new Set(Object.values(bgs)).size === 4 && Object.values(ratios).every(r => r >= 7), { bgs, ratios });
ok('header sổ still hidden on Báo cáo, shown elsewhere', (await ev(`getComputedStyle(document.querySelector('.topbar .so')).display`)) === 'none');
await shot('80-sidebar-baocao.png');
await click('#tab-lsx'); await idle();
ok('...and shown on Lệnh SX', (await ev(`getComputedStyle(document.querySelector('.topbar .so')).display`)) !== 'none');
// ----- Luồng công việc: a static page in an iframe, no data access, on both lines -----
await click('#tab-baocao'); await idle();
const q1 = await ev(`qlog.length+'|'+rpcLog.length`);
await click('#tab-luongcv'); await idle();
ok('Luồng công việc: after Báo cáo, then Hướng dẫn sử dụng, then Quản trị; a normal visible item for every role (no data-roles)', await ev(`(()=>{const t=[...document.querySelectorAll('.side-nav .nav-item')],i=t.findIndex(x=>x.id==='tab-luongcv'),b=t[i];return i>0&&t[i-1].id==='tab-baocao'&&t[i+1].id==='tab-huongdan'&&t[i+2].id==='tab-nguoidung'&&b.textContent==='Luồng công việc'&&b.title==='Luồng công việc'&&b.getAttribute('aria-controls')==='panel-luongcv'&&!!b.querySelector('svg[aria-hidden=true]')&&!!b.offsetParent&&!b.closest('[data-roles],[hidden]')&&!NAV.luongcv.roles})()`));
ok('Luồng công việc: only its panel shows, aria-current on its item only, breadcrumb "Cấu kiện › Luồng công việc"', await ev(`state.tab==='luongcv'&&[...document.querySelectorAll('.panel')].every(p=>p.hidden===(p.id!=='panel-luongcv'))&&[...document.querySelectorAll('.nav-item')].every(b=>(b.getAttribute('aria-current')==='page')===(b.id==='tab-luongcv'))&&document.getElementById('panel-luongcv').getAttribute('aria-labelledby')==='tab-luongcv'`) && (await ev(`document.getElementById('crumb').textContent`)) === 'Cấu kiện › Luồng công việc');
ok('Luồng công việc: the panel holds one iframe, titled, lazy, relative src ending luong-cong-viec.html (no domain), filling the panel height without a page scrollbar', await ev(`(()=>{const f=document.querySelectorAll('#panel-luongcv iframe');if(f.length!==1)return false;const e=f[0],r=e.getBoundingClientRect(),p=document.getElementById('panel-luongcv').getBoundingClientRect();return e.title==='Luồng công việc'&&e.getAttribute('loading')==='lazy'&&e.getAttribute('src')==='luong-cong-viec.html'&&r.height>300&&r.bottom<=innerHeight&&p.bottom<=innerHeight+1&&r.width>=p.width-40})()`) && await noScroll(), await ev(`(()=>{const e=document.querySelector('#panel-luongcv iframe');return e&&e.getBoundingClientRect().toJSON()})()`));
ok('Luồng công việc: opening it makes no database call (no query, no rpc)', (await ev(`qlog.length+'|'+rpcLog.length`)) === q1, [q1, await ev(`qlog.slice(-3)`)]);

// ----- Hướng dẫn sử dụng: the user guide, a static page in an iframe right after Luồng công việc; no data access, on both lines -----
await click('#tab-baocao'); await idle();
const q3 = await ev(`qlog.length+'|'+rpcLog.length`);
await click('#tab-huongdan'); await idle();
ok('Hướng dẫn sử dụng: the item after Luồng công việc and before Quản trị, a normal visible item for every role (no data-roles), icon, tooltip, controls its panel', await ev(`(()=>{const t=[...document.querySelectorAll('.side-nav .nav-item')],i=t.findIndex(x=>x.id==='tab-huongdan'),b=t[i];return i>0&&t[i-1].id==='tab-luongcv'&&t[i+1].id==='tab-nguoidung'&&b.textContent==='Hướng dẫn sử dụng'&&b.title==='Hướng dẫn sử dụng'&&b.getAttribute('aria-controls')==='panel-huongdan'&&!!b.querySelector('svg[aria-hidden=true]')&&!!b.offsetParent&&!b.closest('[data-roles],[hidden]')&&!NAV.huongdan.roles&&NAV.huongdan.line===false})()`));
ok('Hướng dẫn sử dụng: only its panel shows, aria-current on its item only, breadcrumb "Cấu kiện › Hướng dẫn sử dụng"', await ev(`state.tab==='huongdan'&&[...document.querySelectorAll('.panel')].every(p=>p.hidden===(p.id!=='panel-huongdan'))&&[...document.querySelectorAll('.nav-item')].every(b=>(b.getAttribute('aria-current')==='page')===(b.id==='tab-huongdan'))&&document.getElementById('panel-huongdan').getAttribute('aria-labelledby')==='tab-huongdan'`) && (await ev(`document.getElementById('crumb').textContent`)) === 'Cấu kiện › Hướng dẫn sử dụng');
ok('Hướng dẫn sử dụng: the panel holds one iframe, titled, lazy, relative src huong-dan.html (no domain), filling the panel height without a page scrollbar', await ev(`(()=>{const f=document.querySelectorAll('#panel-huongdan iframe');if(f.length!==1)return false;const e=f[0],r=e.getBoundingClientRect(),p=document.getElementById('panel-huongdan').getBoundingClientRect();return e.title==='Hướng dẫn sử dụng'&&e.getAttribute('loading')==='lazy'&&e.getAttribute('src').startsWith('huong-dan.html')&&!e.getAttribute('src').includes('//')&&r.height>300&&r.bottom<=innerHeight&&p.bottom<=innerHeight+1&&r.width>=p.width-40})()`) && await noScroll(), await ev(`(()=>{const e=document.querySelector('#panel-huongdan iframe');return e&&e.getBoundingClientRect().toJSON()})()`));
ok('Hướng dẫn sử dụng: opening it makes no database call (no query, no rpc)', (await ev(`qlog.length+'|'+rpcLog.length`)) === q3, [q3, await ev(`qlog.slice(-3)`)]);
await click('#tab-lsx'); await idle();

// ----- Thép cắt: the same menu on a placeholder, no data access -----
await ev(`window.lineSeen=[];HOOKS.line.push(l=>lineSeen.push(l))`);
const q0 = await ev(`qlog.length+'|'+rpcLog.length`);
await click('#linesw [data-line=tc]'); await idle();
ok('Thép cắt: chosen (aria-checked, state.line, body[data-line], sessionStorage, --line-name), hook runHooks(\'line\') ran once with "tc"', JSON.stringify(await sw()) === JSON.stringify(['ck:false:-1', 'tc:true:0']) && await ev(`state.line==='tc'&&document.body.dataset.line==='tc'&&sessionStorage.getItem('line')==='tc'&&getComputedStyle(document.body).getPropertyValue('--line-name').trim()==='"Thép cắt"'&&lineSeen.join()==='tc'`), await sw());
ok('Thép cắt: only the shared placeholder panel shows, headed "Thép cắt: chưa có dữ liệu", with a note naming the screen; no table, no fake data', await ev(`[...document.querySelectorAll('.panel')].every(p=>p.hidden===(p.id!=='panel-tc'))&&document.getElementById('tc-title').textContent==='Thép cắt: chưa có dữ liệu'&&/Lệnh SX/.test(document.getElementById('tc-note').textContent)&&/chưa được tạo/.test(document.getElementById('tc-note').textContent)&&!document.querySelector('#panel-tc table')&&document.getElementById('panel-tc').getAttribute('aria-labelledby')==='tc-title'`));
ok('Thép cắt: the same menu items, Lệnh SX still current, breadcrumb "Thép cắt › Lệnh SX", the sổ selector hidden', JSON.stringify(await nav()) === JSON.stringify(['nav-item:Lệnh SX', 'nav-item:Bàn giao', 'nav-item:Xuất kho', 'nav-item:In phiếu XK', 'nav-item:In bảng kê', 'nav-item:Báo cáo', 'nav-item:Luồng công việc', 'nav-item:Hướng dẫn sử dụng', 'mod-name:Quản trị', 'nav-item:Người dùng', 'nav-item:Nhật ký hoạt động']) && (await ev(`document.getElementById('tab-lsx').getAttribute('aria-current')`)) === 'page' && (await ev(`document.getElementById('crumb').textContent`)) === 'Thép cắt › Lệnh SX' && (await ev(`getComputedStyle(document.querySelector('.topbar .so')).display`)) === 'none');
for (const [t, label] of [['bg', 'Bàn giao'], ['xk', 'Xuất kho'], ['baocao', 'Báo cáo']]) {
  await click('#tab-' + t); await idle();
  ok(`Thép cắt › ${label}: the placeholder again, with this screen's name`, await ev(`!document.getElementById('panel-tc').hidden&&['lsx','bg','xk','baocao'].every(x=>document.getElementById('panel-'+x).hidden)&&document.getElementById('tc-note').textContent.includes('"${label}"')&&document.getElementById('crumb').textContent==='Thép cắt › ${label}'`));
}
for (const [t, label] of [['luongcv', 'Luồng công việc'], ['huongdan', 'Hướng dẫn sử dụng']]) {
  await click('#tab-' + t); await idle();
  ok(`Thép cắt › ${label}: a static page, not the placeholder; the breadcrumb names the line`, await ev(`document.getElementById('panel-tc').hidden&&!document.getElementById('panel-${t}').hidden&&document.getElementById('crumb').textContent==='Thép cắt › ${label}'`));
}
ok('Thép cắt: no database call at all (no query, no rpc) for the switch or the placeholder screens', (await ev(`qlog.length+'|'+rpcLog.length`)) === q0, [q0, await ev(`qlog.slice(-5)`)]);
await ev(`showTab('phieu')`); await idle();
ok('a print screen opened by code while on Thép cắt is still the real print panel (hidden entry, working panel)', await ev(`!document.getElementById('panel-phieu').hidden&&document.getElementById('panel-tc').hidden&&document.getElementById('crumb').textContent==='Cấu kiện › In phiếu XK'`));
await ev(`showTab('lsx')`); await idle();
await app.load(); await idle();
ok('Thép cắt is remembered over a reload within the session (sessionStorage): switcher and placeholder', await ev(`state.line==='tc'&&document.querySelector('#linesw [data-line=tc]').getAttribute('aria-checked')==='true'&&!document.getElementById('panel-tc').hidden`));
await ev(`sessionStorage.setItem('line','nonsense')`); await app.load(); await idle();
ok('an unknown stored value falls back to Cấu kiện', await ev(`state.line==='ck'&&!document.getElementById('panel-lsx').hidden&&document.getElementById('panel-tc').hidden`));
// switcher keyboard: a radio group
await ev(`window.lineSeen=[];HOOKS.line.push(l=>lineSeen.push(l))`);
await ev(`document.querySelector('#linesw [data-line=ck]').focus()`);
await key('ArrowRight'); await idle();
ok('switcher: ArrowRight moves focus to Thép cắt and chooses it', (await active()) === 'line-opt' && await ev(`state.line==='tc'&&document.activeElement.dataset.line==='tc'&&document.activeElement.tabIndex===0`));
await key('ArrowRight'); await idle();
ok('switcher: ArrowRight wraps to Cấu kiện', await ev(`state.line==='ck'&&document.activeElement.dataset.line==='ck'`));
await key('End'); await key('Home'); await idle();
ok('switcher: End then Home choose the last, then the first', await ev(`state.line==='ck'&&document.activeElement.dataset.line==='ck'&&sessionStorage.getItem('line')==='ck'`));
await key('ArrowLeft'); await idle();
ok('switcher: ArrowLeft wraps back to Thép cắt; Tab leaves the group to the first menu item', await ev(`state.line==='tc'`));
await key('Tab'); await idle();
await click('#tc-back'); await idle();
ok('"Về Cấu kiện" on the placeholder returns to Cấu kiện, focus on the chosen switcher option', await ev(`state.line==='ck'&&!document.getElementById('panel-lsx').hidden&&document.activeElement.dataset.line==='ck'&&lineSeen.slice(-1)[0]==='ck'`));
// ----- keyboard -----
await ev(`document.getElementById('tab-lsx').focus()`);
await key('ArrowDown');
ok('ArrowDown moves focus to the next item (no switch yet)', (await active()) === 'tab-bg' && (await ev(`state.tab`)) === 'lsx');
await key('Enter'); await idle();
ok('Enter opens it', (await ev(`state.tab`)) === 'bg');
await key('End');
ok('End: the last visible entry (Hướng dẫn sử dụng: the hidden print entries and the hidden Quản trị are skipped)', (await active()) === 'tab-huongdan');
await key('ArrowDown');
ok('ArrowDown wraps to the first item', (await active()) === 'tab-lsx');
await key('ArrowUp'); await key('Home');
ok('ArrowUp wraps back, Home goes to the first', (await active()) === 'tab-lsx');
await key(' '); await idle();
ok('Space opens it too', (await ev(`state.tab`)) === 'lsx');
await shot('81-sidebar-expanded-1366.png');
// ----- line identity: its own colour over the whole shell, a solid label pill -----
const look = () => ev(`(()=>{const c=getComputedStyle(document.querySelector('.crumb')),sd=getComputedStyle(document.querySelector('.side')),th=getComputedStyle(document.querySelector('.btn.primary')||document.body);return JSON.stringify({pill:c.backgroundColor,pillText:c.color,side:sd.backgroundColor,so:getComputedStyle(document.body).getPropertyValue('--so').trim(),sub:getComputedStyle(document.body).getPropertyValue('--sub').trim(),up:getComputedStyle(document.querySelector('.crumb .m')).textTransform,crumb:document.getElementById('crumb').textContent,h:Math.round(document.querySelector('.crumb').getBoundingClientRect().height)})})()`).then(JSON.parse);
const ckLook = await look();
await ev(`setLine('tc')`); await idle();
const tcLook = await look();
ok('line colour: Cấu kiện keeps the sổ colour for the shell, Thép cắt is violet (#4b3aa0) on the sidebar, the label pill and --so; the sổ colour stays as --sub', ckLook.so !== '#4b3aa0' && tcLook.so === '#4b3aa0' && ckLook.side !== tcLook.side && ckLook.pill !== tcLook.pill && tcLook.pill === tcLook.side && ckLook.pill === ckLook.side && tcLook.sub === ckLook.sub, [ckLook, tcLook]);
ok('label pill: a solid pill, upper-case line name (CSS only, the text stays "Thép cắt › Lệnh SX"), white text, the same height for both lines', tcLook.up === 'uppercase' && ckLook.up === 'uppercase' && tcLook.pillText === 'rgb(255, 255, 255)' && ckLook.pillText === 'rgb(255, 255, 255)' && tcLook.h === ckLook.h && tcLook.crumb === 'Thép cắt › Lệnh SX' && ckLook.crumb === 'Cấu kiện › Lệnh SX', [ckLook, tcLook]);
await shot('88-line-tc-1366.png');
await ev(`setLine('ck')`); await idle();
// ----- unsaved work: asked before leaving the line, default "Ở lại" -----
await ev(`showTab('lsx')`); await idle();
await click('#linesw [data-line=tc]'); await idle();
ok('no unsaved work: the switch is immediate, no question', await ev(`state.line==='tc'&&!document.getElementById('line-dlg').open`));
await click('#linesw [data-line=ck]'); await idle();
await click('#panel-lsx [data-act=add]'); await idle();
await ev(`document.querySelector('#panel-lsx .addrow [name=ghi_chu]').dispatchEvent(new Event('input',{bubbles:true}))`);
await click('#linesw [data-line=tc]'); await idle();
ok('an add row with typed data: switching asks "Còn 1 dòng chưa lưu ở Cấu kiện. Chuyển sang Thép cắt?", the line has not changed yet, default focus is "Ở lại"', await ev(`(()=>{const d=document.getElementById('line-dlg');return d.open&&d.querySelector('p').textContent==='Còn 1 dòng chưa lưu ở Cấu kiện. Chuyển sang Thép cắt?'&&state.line==='ck'&&document.activeElement.textContent==='Ở lại'&&d.getAttribute('aria-labelledby')==='line-dlg-t'&&d.getAttribute('aria-describedby')==='line-dlg-m'})()`));
await shot('89-line-confirm-1366.png');
await key('Escape'); await idle();
ok('Esc = stay: still Cấu kiện, the row is untouched, focus back on the chosen switcher option, no hook ran', await ev(`state.line==='ck'&&!document.getElementById('line-dlg').open&&document.querySelectorAll('#panel-lsx tr.addrow').length===1&&document.activeElement.dataset.line==='ck'&&lineSeen.slice(-1)[0]!=='tc'`));
await ev(`document.querySelector('#linesw [data-line=ck]').focus()`); await key('ArrowRight'); await idle();
ok('the arrow key asks too (and does not switch yet); "Ở lại" (Enter) keeps Cấu kiện', await ev(`document.getElementById('line-dlg').open&&state.line==='ck'`));
await key('Enter'); await idle();
ok('"Ở lại" by Enter: closed, still Cấu kiện', await ev(`!document.getElementById('line-dlg').open&&state.line==='ck'&&document.activeElement.dataset.line==='ck'`));
await click('#linesw [data-line=tc]'); await idle();
await ev(`document.querySelector('#line-dlg [value=go]').click()`); await idle();
ok('"Vẫn chuyển": switches to Thép cắt, the typed row is kept (hidden) for when you come back', await ev(`state.line==='tc'&&!document.getElementById('panel-tc').hidden&&document.querySelectorAll('#panel-lsx tr.addrow').length===1`));
await click('#linesw [data-line=ck]'); await idle();
ok('leaving Thép cắt (no data, nothing of its own to lose) asks nothing even though a Cấu kiện row is waiting', await ev(`state.line==='ck'&&!document.getElementById('line-dlg').open`));
await ev(`document.querySelectorAll('#panel-lsx tr.addrow').forEach(dropRow)`);
await ev(`document.getElementById('dlg').innerHTML='<form><button data-close>x</button></form>';document.getElementById('dlg').showModal()`);
await ev(`requestLine('tc')`); await idle();
ok('an open Sửa dialog counts too: "Đang mở hộp Sửa chưa lưu ở Cấu kiện. Chuyển sang Thép cắt?"', await ev(`document.getElementById('line-dlg').querySelector('p').textContent==='Đang mở hộp Sửa chưa lưu ở Cấu kiện. Chuyển sang Thép cắt?'&&state.line==='ck'`));
await ev(`document.getElementById('line-dlg').close();document.getElementById('dlg').close()`); await idle();
// ----- the line is not kept across logins -----
await click('#linesw [data-line=tc]'); await idle();
await app.load(); await idle();
ok('a reload in the same session keeps Thép cắt', await ev(`state.line==='tc'&&sessionStorage.getItem('line')==='tc'`));
await ev(`showLogin()`); await idle();
ok('logout / session end: the stored line is reset to Cấu kiện (so the next login starts there)', await ev(`state.line==='ck'&&sessionStorage.getItem('line')==='ck'&&document.body.dataset.line==='ck'`));
await app.load(); await idle();
ok('a login after that starts on Cấu kiện: Lệnh SX, no placeholder', await ev(`state.line==='ck'&&!document.getElementById('panel-lsx').hidden&&document.getElementById('panel-tc').hidden`));
await ev(`setLine('tc')`);
await ev(`sessionStorage.clear()`); await app.load(); await idle();
ok('a new browser session (empty sessionStorage) starts on Cấu kiện', await ev(`state.line==='ck'`));
// ----- Quản trị: a collapsible card (only for root / admin; here un-hidden by hand) -----
await ev(`localStorage.removeItem('adm')`); await app.load(); await ev(`showTab('lsx')`); await idle();
await ev(`document.querySelectorAll('[data-roles]').forEach(e=>e.hidden=false)`);
const adm = () => ev(`(()=>{const t=document.querySelector('.mod-toggle'),b=document.getElementById('adm-body');return t.getAttribute('aria-expanded')+'|'+b.inert+'|'+getComputedStyle(b).visibility+'|'+Math.round(b.getBoundingClientRect().height)})()`);
ok('Quản trị: collapsed by default (toggle button aria-expanded=false, controls #adm-body, list inert and not visible, no height)', await ev(`(()=>{const t=document.querySelector('.mod-toggle');return t.tagName==='BUTTON'&&t.getAttribute('aria-controls')==='adm-body'&&t.textContent==='Quản trị'})()`) && (await adm()) === 'false|true|hidden|0', await adm());
ok('1366x768, root, Quản trị collapsed: the whole menu shows without an inner scrollbar in the sidebar', await ev(`(()=>{const s=document.querySelector('.side');return s.scrollHeight<=s.clientHeight&&[...s.querySelectorAll('.nav-item,.mod-toggle,.line-opt')].filter(e=>e.offsetParent&&!e.closest('[inert]')).every(e=>e.getBoundingClientRect().bottom<=s.getBoundingClientRect().bottom)})()`));
ok('the nav items are 40px+ tall (44px on touch) and the switcher 34px+ with a mouse', await ev(`[...document.querySelectorAll('.nav-item')].filter(e=>e.offsetParent).every(e=>e.getBoundingClientRect().height>=40)&&[...document.querySelectorAll('.line-opt')].every(e=>e.getBoundingClientRect().height>=34)`));
await ev(`document.getElementById('tab-lsx').focus()`); await key('End');
ok('keyboard: with Quản trị collapsed, End reaches its toggle (the items inside are skipped)', await ev(`document.activeElement.classList.contains('mod-toggle')`));
await key('Enter'); await idle();
ok('Enter opens Quản trị: aria-expanded=true, its two items visible and keyboard reachable, remembered (localStorage adm)', (await adm()).startsWith('true|false|visible|') && await ev(`localStorage.getItem('adm')==='1'`) && (await key('ArrowDown'), await active()) === 'tab-nguoidung', await adm());
await sleep(300); await shot('88-sidebar-admin-open-1366.png');
ok('Quản trị open at 1366x768: still no inner scrollbar', await ev(`(()=>{const s=document.querySelector('.side');return s.scrollHeight<=s.clientHeight})()`));
await app.load(); await ev(`document.querySelectorAll('[data-roles]').forEach(e=>e.hidden=false)`);
ok('open state survives a reload', (await adm()).startsWith('true|false|visible|'), await adm());
await click('.mod-toggle'); await idle(); await sleep(300); // the collapse transition
ok('click closes it again; remembered as closed', (await adm()) === 'false|true|hidden|0' && (await ev(`localStorage.getItem('adm')`)) === '');
await ev(`showTab('nhatky')`); await idle();
ok('opening an admin screen from elsewhere (code, a link) opens the card, without changing the remembered choice', (await adm()).startsWith('true|false|visible|') && (await ev(`localStorage.getItem('adm')`)) === '');
await ev(`document.querySelectorAll('[data-roles]').forEach(e=>e.hidden=true);showTab('lsx')`); await idle();
// ----- collapse, remembered -----
const sideW = () => ev(`Math.round(document.querySelector('.side').getBoundingClientRect().width)`);
const wrapW = () => ev(`document.querySelector('#panel-lsx .table-wrap').clientWidth`);
const w0 = await wrapW();
ok('expanded: about 216px wide, collapse button says "Thu gọn thanh bên"', (await sideW()) === 216 && (await ev(`document.getElementById('side-mini').getAttribute('aria-expanded')`)) === 'true' && (await ev(`document.getElementById('side-mini').getAttribute('aria-label')`)) === 'Thu gọn thanh bên');
await click('#side-mini'); await idle();
ok('collapse: icons only (60px), names hidden, tooltips on the icons, the table gets the room', (await sideW()) === 60 && (await ev(`[...document.querySelectorAll('.side .lbl')].every(l=>getComputedStyle(l).display==='none')&&document.getElementById('side-mini').getAttribute('aria-expanded')==='false'&&localStorage.getItem('side')==='mini'`)) && (await wrapW()) >= w0 + 150, [await sideW(), w0, await wrapW()]);
ok('collapsed: no outer scrollbar', await noScroll());
await shot('82-sidebar-collapsed-1366.png');
await app.load(); await ev(`showTab('xk')`); await idle();
ok('collapsed state survives a reload (localStorage)', (await sideW()) === 60 && (await ev(`document.body.classList.contains('side-mini')`)));
await shot('83-sidebar-collapsed-xk.png');
await click('#side-mini'); await idle();
ok('expand again: 216px, remembered as expanded', (await sideW()) === 216 && (await ev(`localStorage.getItem('side')`)) === '');
// ----- every tab, 5 sizes: no outer scrollbar; the print previews scroll inside -----
await ev(`document.querySelector('form[data-print=phieu] [name=key]').value='PXK-1'`); await ev(`showTab('phieu')`); await click('form[data-print=phieu] [type=submit]'); await idle();
await ev(`document.querySelector('form[data-print=bangke] [name=key]').value='BK-1'`); await ev(`showTab('bangke')`); await click('form[data-print=bangke] [type=submit]'); await idle();
ok('phiếu and bảng kê loaded for the layout checks', await ev(`!!document.querySelector('#sheet-phieu .p-lines')&&!!document.querySelector('#sheet-bangke .bk')`));
const TABS = ['lsx', 'bg', 'xk', 'phieu', 'bangke', 'baocao', 'luongcv', 'huongdan'];
for (const [w, h, mob] of [[1366, 768], [1366, 657], [1280, 609], [390, 780, true], [360, 640, true]]) {
  await vp(w, h, !!mob); await idle();
  const bad = [];
  for (const t of TABS) {
    await ev(`showTab('${t}')`); await idle(); await ev(`fitTable()`); await idle();
    if (!(await noScroll())) bad.push(t + ' ' + JSON.stringify(await ev(`[document.documentElement.scrollWidth,document.documentElement.scrollHeight,innerWidth,innerHeight]`)));
  }
  ok(`${w}x${h}: no outer scrollbar on any screen (Tổng quan dashboard included, phiếu and bảng kê loaded)`, !bad.length, bad);
  if (w === 1366 && h === 768) { await ev(`showTab('phieu')`); await idle(); ok('loaded phiếu: the preview scrolls inside its own box', await ev(`(()=>{const s=document.querySelector('#panel-phieu .sheet-wrap');return s.scrollHeight>s.clientHeight&&getComputedStyle(s).overflowY==='auto'})()`)); }
  if (w === 1366 && h === 768) { await ev(`showTab('baocao')`); await idle(); await shot('84-sidebar-dashboard-1366.png'); }
}
// ----- phone drawer (390x780) -----
await vp(390, 780, true); await idle(); await ev(`showTab('lsx')`); await idle();
const drawerOpen = () => ev(`document.body.classList.contains('drawer-open')`);
ok('phone: menu button shown, sidebar off-screen and not focusable, no collapse button', await ev(`(()=>{const s=getComputedStyle(document.querySelector('.side'));return getComputedStyle(document.getElementById('side-open')).display!=='none'&&s.visibility==='hidden'&&document.querySelector('.side').getBoundingClientRect().right<=0&&getComputedStyle(document.getElementById('side-mini')).display==='none'})()`) &&
  (await ev(`document.getElementById('side-open').getAttribute('aria-expanded')`)) === 'false');
await shot('85-phone-drawer-closed.png');
await click('#side-open'); await app.waitFor(`document.querySelector('.side').getBoundingClientRect().left===0`); // slide-in transition
ok('☰ opens the drawer: focus on the current item, the page behind inert, backdrop shown, aria-expanded', await drawerOpen() && (await active()) === 'tab-lsx' && await ev(`document.querySelector('.main').inert&&!document.querySelector('.side-backdrop').hidden&&document.getElementById('side-open').getAttribute('aria-expanded')==='true'&&document.querySelector('.side').getBoundingClientRect().left===0`));
await shot('86-phone-drawer-open.png');
await key('Escape'); await idle();
ok('Esc closes it, focus back on ☰', !(await drawerOpen()) && (await active()) === 'side-open' && !(await ev(`document.querySelector('.main').inert`)));
await click('#side-open'); await idle();
await ev(`document.querySelector('.side-backdrop').click()`); await idle();
ok('a backdrop click closes it, focus back on ☰', !(await drawerOpen()) && (await active()) === 'side-open');
await click('#side-open'); await idle();
await click('#tab-xk'); await idle();
ok('an item click opens the screen and closes the drawer, focus back on ☰', !(await drawerOpen()) && (await ev(`state.tab`)) === 'xk' && (await active()) === 'side-open' && (await ev(`document.getElementById('crumb').textContent`)) === 'Cấu kiện › Xuất kho');
ok('phone: no outer scrollbar with the drawer closed', await noScroll());
await vp(1366, 768); await idle();
// ----- print: no sidebar, no top bar, the whole phiếu -----
await ev(`showTab('phieu')`); await idle();
await send('Emulation.setEmulatedMedia', { media: 'print' }); await idle();
ok('print media: sidebar, backdrop and top bar not shown; the preview is not cut to a scroll box', await ev(`['.side','.side-backdrop','.topbar','#side-open'].every(s=>getComputedStyle(document.querySelector(s)).display==='none')&&getComputedStyle(document.querySelector('#panel-phieu .sheet-wrap')).maxHeight==='none'&&getComputedStyle(document.querySelector('#panel-phieu .sheet-wrap')).overflow==='visible'`));
await shot('87-print-phieu.png');
await send('Emulation.setEmulatedMedia', { media: '' }); await idle();
ok('no console errors', app.errors().length === 0, app.logs);
// ---------- every screen has its own address ----------
await ev(`showTab('lsx')`); await ev(`showTab('baocao')`);
ok('the address names the screen', (await ev(`location.hash`)) === '#/bao-cao', await ev(`location.hash`));
await ev(`history.back()`); await new Promise(r => setTimeout(r, 300));
ok('Back returns to the previous screen', (await ev(`state.tab+' '+location.hash`)) === 'lsx #/lenh-sx', await ev(`state.tab+' '+location.hash`));
await ev(`location.hash='#/xuat-kho'`); await new Promise(r => setTimeout(r, 300));
ok('typing an address opens that screen', (await ev(`state.tab`)) === 'xk' && await ev(`!document.getElementById('panel-xk').hidden`));
await ev(`location.hash='#/khong-co'`); await new Promise(r => setTimeout(r, 300));
ok('an unknown address changes nothing', (await ev(`state.tab`)) === 'xk');
await done();
