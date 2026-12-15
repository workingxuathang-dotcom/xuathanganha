// Left sidebar: structure from MODULES, switching, contrast, keyboard, collapse (remembered), drawer on a phone,
// no outer scrollbar on any screen at 5 sizes, print media. (was harness12)
import { openApp, ok, done, sleep } from './cdp.mjs';


// fake db: 50 list rows a page (500 in all), a long phiếu, small report answers
const INIT = `window.rpcLog=[];sessionStorage.removeItem('bc');
const row=i=>({id:1000-i,loai:'GCN',ma_stt:'T'+String(500-i).padStart(4,'0'),so_lenh_sx:'LSX-'+i,ngay_ban_hanh:'2026-12-01',so_lan_ban_hanh:'1',ma_ct:'CT-'+(i%7),ten_ct:'Nhà xưởng '+(i%7),hang_muc:'Kèo',don_vi_gia_cong:'Xưởng',loai_hinh_sx:'SX',chung_loai:'Thép',ten_mat_hang:'Bản mã',quy_cach:'200*10',chieu_dai:'PL10',dvt:'Tấm',so_luong:12,trong_luong_rieng:94.2,tong_khoi_luong:1130.4,tham_chieu:'BK-1',so_pxk:'PXK-'+i,ngay_xk:'2026-12-09',ngay_bg:'2026-12-08',loai_hinh_xuat:'Gia công ngoài',hinh_thuc_xuat:'Xe',bo_phan_nhan:'Đội 1',so_lenh_xuat:'LX',ghi_chu:''});
const n=k=>Array.from({length:k},(_,i)=>i);
window.handle=function(q){const r=q.ops.find(o=>o[0]==='range'),a=q.args||{};let all;
  if(q.t.startsWith('rpc:')){const f=q.t.slice(4);rpcLog.push(f);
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
ok('sidebar from MODULES: Cấu kiện (Dữ liệu: Lệnh SX, Bàn giao, Xuất kho; In: In phiếu XK, In bảng kê; --- Báo cáo), then Quản trị (Người dùng, Nhật ký hoạt động; hidden until a role is known), then Thép cắt "Sắp có"', JSON.stringify(await nav()) === JSON.stringify(['mod-name:Cấu kiện', 'grp:Dữ liệu', 'nav-item:Lệnh SX', 'nav-item:Bàn giao', 'nav-item:Xuất kho', 'grp:In', 'nav-item:In phiếu XK', 'nav-item:In bảng kê', '---', 'nav-item:Báo cáo', 'mod-name:Quản trị', '---', 'nav-item:Người dùng', 'nav-item:Nhật ký hoạt động', 'mod-name:Thép cắtSắp có']) &&
  await ev(`Array.isArray(MODULES)&&MODULES.length===3&&MODULES[2].soon===true&&MODULES[1].roles.join()==='root,admin'&&document.querySelectorAll('.nav-item').length===MODULES[0].groups.reduce((s,g)=>s+g.items.length,0)+MODULES[1].groups.reduce((s,g)=>s+g.items.length,0)&&[...document.querySelectorAll('[data-roles]')].every(e=>e.hidden)`), await nav());
ok('brand "Kho TP-BTP" in the sidebar and the page title; old tab bar gone', (await ev(`document.title`)) === 'Kho TP-BTP' && (await ev(`document.querySelector('.side .brand').textContent`)) === 'Kho TP-BTP' && (await ev(`!document.querySelector('.tabs,[role=tab],[role=tablist]')`)));
ok('a nav landmark (aria-label) of buttons; lists labelled by their group heading; every item has an icon and a tooltip', await ev(`(()=>{const n=document.querySelector('.side-nav');return n.tagName==='NAV'&&n.getAttribute('aria-label')==='Chức năng'&&[...n.querySelectorAll('.nav-item')].every(b=>b.tagName==='BUTTON'&&b.querySelector('svg[aria-hidden=true]')&&b.title===b.textContent)&&
  document.getElementById(n.querySelector('ul').getAttribute('aria-labelledby')).textContent==='Dữ liệu'})()`));
// ----- switching -----
for (const [t, label] of [['bg', 'Bàn giao'], ['xk', 'Xuất kho'], ['phieu', 'In phiếu XK'], ['bangke', 'In bảng kê'], ['baocao', 'Báo cáo'], ['lsx', 'Lệnh SX']]) {
  await click('#tab-' + t); await idle();
  ok(`click "${label}": its panel only, aria-current=page on it only, breadcrumb "Cấu kiện › ${label}"`, await ev(`state.tab==='${t}'&&[...document.querySelectorAll('.panel')].every(p=>p.hidden===(p.id!=='panel-${t}'))&&
    [...document.querySelectorAll('.nav-item')].every(b=>(b.getAttribute('aria-current')==='page')===(b.id==='tab-${t}'))&&document.getElementById('panel-${t}').getAttribute('aria-labelledby')==='tab-${t}'`) &&
    (await ev(`document.getElementById('crumb').textContent`)) === 'Cấu kiện › ' + label);
}
await sleep(400); // the item's colour and bar transitions (.15s, .2s) have finished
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
// ----- Thép cắt: announced, disabled -----
ok('Thép cắt: aria-disabled, "Sắp có" badge, a tooltip that says so', await ev(`(()=>{const b=document.querySelector('.mod.soon .mod-name');return b.getAttribute('aria-disabled')==='true'&&b.querySelector('.badge').textContent==='Sắp có'&&/sắp có/i.test(b.title)})()`));
await click('.mod.soon .mod-name'); await idle();
ok('...clicking it does nothing', (await ev(`state.tab`)) === 'lsx' && !(await ev(`document.getElementById('panel-lsx').hidden`)));
// ----- keyboard -----
await ev(`document.getElementById('tab-lsx').focus()`);
await key('ArrowDown');
ok('ArrowDown moves focus to the next item (no switch yet)', (await active()) === 'tab-bg' && (await ev(`state.tab`)) === 'lsx');
await key('Enter'); await idle();
ok('Enter opens it', (await ev(`state.tab`)) === 'bg');
await key('End');
ok('End: last entry (Thép cắt, focusable so its "Sắp có" can be read)', (await active()) === 'mod-name');
await key('ArrowDown');
ok('ArrowDown wraps to the first item', (await active()) === 'tab-lsx');
await key('ArrowUp'); await key('Home');
ok('ArrowUp wraps back, Home goes to the first', (await active()) === 'tab-lsx');
await key(' '); await idle();
ok('Space opens it too', (await ev(`state.tab`)) === 'lsx');
await shot('81-sidebar-expanded-1366.png');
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
const TABS = ['lsx', 'bg', 'xk', 'phieu', 'bangke', 'baocao'];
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
await done();
