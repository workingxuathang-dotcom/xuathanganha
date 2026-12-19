// Báo cáo reports: Tình hình, Xuất kho theo ngày, Danh sách phiếu, Theo tháng, KPI + charts, layouts (was harness10).
import { openApp, ok, done, sleep } from './cdp.mjs';

const FAKE = `window.rpcLog=[];window.cfg={sttAll:false,delay:null,rpcErr:false,big:false,xnRev:false,xnEmpty:false};sessionStorage.removeItem('bc');bcCache.ttl=0; // this file checks what each load asks and draws: no memory (speed.test.mjs covers the cache)
const rowsFor=t=>Array.from({length:8},(_,i)=>({id:100-i,loai:'GCN',ma_stt:'T00'+(40-i),so_lenh_sx:'LSX-01',ten_ct:'Nhà xưởng',ma_ct:'CT-AH01',ten_mat_hang:'Bản mã',so_luong:12,trong_luong_rieng:94.2,tong_khoi_luong:1130.4,tham_chieu:'BK-12',so_pxk:'PXK-01',ngay_xk:'2026-12-01'}));
// Mã STT rows; 'ct' and 'tong' are computed from them like 003_bao_cao.sql (filters per Mã STT first, then group by Mã CT).
const STT=[...Array.from({length:123},(_,i)=>({ma_ct:'CT-0'+(1+i%3),ten_ct:'Nhà xưởng '+(1+i%3),hang_muc:'Kèo',ma_stt:'T'+String(i+1).padStart(4,'0'),ten_mat_hang:'Bản mã '+(i+1),quy_cach:'200*10',dvt:'Tấm',
  sl_lenh:'12',sl_bg:'12',sl_xuat:i?'10':'15',sl_con:i?'2':'-3',kl_lenh:'1130.40',kl_xuat:i?'942':'1413',kl_con:i?'188.40':'-282.6'})),
  ...[124,125,126].map(n=>({ma_ct:'CT-010',ten_ct:'Kho 10',hang_muc:'Cột',ma_stt:'T0'+n,ten_mat_hang:'Tấm đế',quy_cach:'300*20',dvt:'Tấm',sl_lenh:'12',sl_bg:'12',sl_xuat:'36',sl_con:'-24',kl_lenh:'1130.4',kl_xuat:'3391.2',kl_con:'-2260.8'})),
  ...[127,128].map(n=>({ma_ct:null,ten_ct:null,hang_muc:null,ma_stt:'T0'+n,ten_mat_hang:'Bulông',quy_cach:'M20',dvt:'Bộ',sl_lenh:'12',sl_bg:'12',sl_xuat:'10',sl_con:'2',kl_lenh:'1130.4',kl_xuat:'942',kl_con:'188.4'}))]
  .map(x=>({loai:'GCN',...x,so_dong:1}));
// other sổ (only with Tất cả / their own filter): CT-01 also in XCT (same Mã STT codes as GCN), CT-X9 only XCT, CT-D1 only DC
STT.push(...[['XCT','CT-01','Nhà xưởng 1','T0001'],['XCT','CT-01','Nhà xưởng 1','T0002'],['XCT','CT-X9','Cầu X9','T0001X'],['DC','CT-D1','Kho DC','D0001'],['DC','CT-D1','Kho DC','D0002']]
  .map(([loai,ma_ct,ten_ct,ma_stt])=>({loai,ma_ct,ten_ct,hang_muc:'Dầm',ma_stt,ten_mat_hang:'Thép I',quy_cach:'I200',dvt:'Cây',sl_lenh:'5',sl_bg:'5',sl_xuat:'2',sl_con:'3',kl_lenh:'500',kl_xuat:'200',kl_con:'300',so_dong:1})));
const NUMS=['sl_lenh','sl_bg','sl_xuat','sl_con','kl_lenh','kl_xuat','kl_con'], NOTXT={ma_ct:null,ten_ct:null,hang_muc:null,ma_stt:null,ten_mat_hang:null,quy_cach:null,dvt:null};
const agg=rs=>{const o={so_dong:rs.length};NUMS.forEach(k=>{o[k]=String(rs.reduce((t,x)=>t+ +x[k],0))});return o};
const thRows=(a,qq)=>{if(cfg.sttAll&&(a.p_nhom==='stt'||a.p_nhom==='tong'))a={...a,p_ma_ct:null,p_hang_muc:null};const s=STT.filter(x=>(a.p_loai==null||x.loai===a.p_loai)&&(a.p_ma_ct==null||x.ma_ct===a.p_ma_ct)&&(a.p_hang_muc==null||x.hang_muc===a.p_hang_muc)&&qq([x.ma_ct,x.ten_ct,x.hang_muc,x.ma_stt,x.ten_mat_hang].filter(v=>v!=null).join(' '))&&(!a.p_chi_con||+x.sl_con>0));
  if(a.p_nhom==='stt')return s;
  if(a.p_nhom==='hm'){if(a.p_ma_ct==null&&a.p_hang_muc==null)return[];const g=new Map();s.forEach(x=>{const k=x.ma_ct+'|'+(x.hang_muc==null||!String(x.hang_muc).trim()?'':x.hang_muc);if(!g.has(k))g.set(k,[]);g.get(k).push(x)});
    return[...g.values()].map(v=>({loai:[...new Set(v.map(x=>x.loai))].sort().join(', '),...NOTXT,ma_ct:v[0].ma_ct,ten_ct:v[0].ten_ct,hang_muc:v[0].hang_muc==null||!String(v[0].hang_muc).trim()?null:v[0].hang_muc,...agg(v)})).sort((x,y)=>x.ma_ct<y.ma_ct?-1:x.ma_ct>y.ma_ct?1:x.hang_muc==null?1:y.hang_muc==null?-1:x.hang_muc<y.hang_muc?-1:1);}
  if(a.p_nhom==='tong')return[{loai:null,...NOTXT,...agg(s)}];
  if(a.p_nhom==='so')return[...new Set(s.map(x=>x.loai))].sort().map(l=>({...NOTXT,loai:l,...agg(s.filter(x=>x.loai===l))}));
  const g=new Map();s.forEach(x=>{if(!g.has(x.ma_ct))g.set(x.ma_ct,[]);g.get(x.ma_ct).push(x)});
  return[...g.keys()].sort((x,y)=>x==null?1:y==null?-1:x<y?-1:x>y?1:0).map(k=>({loai:[...new Set(g.get(k).map(x=>x.loai))].sort().join(', '),...NOTXT,ma_ct:k,ten_ct:g.get(k).map(x=>x.ten_ct).filter(Boolean).sort().pop()||null,...agg(g.get(k))}));};
const BIG=Array.from({length:51},(_,i)=>{const l=i===50?2:Math.round(1.2e6*Math.pow(.885,i)*100)/100;return{n:i,ma_ct:'1062'+(4+i%3)+'-'+String(i+1).padStart(3,'0'),ten_ct:'DGRP CÔNG TRÌNH SỐ '+(i+1)+' NHÀ MÁY KẾT CẤU THÉP',sl_lenh:10,sl_bg:10,sl_xuat:10,sl_con:0,kl_lenh:l,kl_xuat:l,kl_con:0}}).sort((x,y)=>x.ma_ct<y.ma_ct?-1:1);
const mix=x=>x.n===4?{...x,sl_xuat:12,sl_con:-2,kl_xuat:x.kl_lenh*1.25,kl_con:-x.kl_lenh*.25}:x.n%3===1?{...x,sl_xuat:6,sl_con:4,kl_xuat:x.kl_lenh*.6,kl_con:x.kl_lenh*.4}:x;
const bigTh=(a,qq)=>{const s=BIG.map(x=>cfg.big==='mixed'?mix(x):x).filter(x=>(a.p_loai==null||a.p_loai==='GCN')&&qq(x.ma_ct+' '+x.ten_ct)&&(!a.p_chi_con||x.sl_con>0));
  if(a.p_nhom==='tong')return[{loai:null,...NOTXT,...agg(s)}];if(a.p_nhom==='stt')return[];if(a.p_nhom==='so')return s.length?[{...NOTXT,loai:'GCN',...agg(s)}]:[];return s.map(({n,...x})=>({loai:'GCN',...NOTXT,...x,so_dong:1}))};
const BIGXN=BIG.map(x=>({nhom:x.ma_ct,ten:x.ten_ct,so_phieu:2,so_dong:5,sl:10,kl:String(x.kl_lenh)}));
const XN={ct:[{nhom:'CT-01',ten:'Nhà xưởng A',so_phieu:'3',so_dong:'25',sl:'300',kl:'28260'},{nhom:'CT-02',ten:'Kho B',so_phieu:'2',so_dong:'10',sl:'120',kl:'1130.4'}],
  lhx:[{nhom:'XUẤT CÔNG TRÌNH',ten:null,so_phieu:4,so_dong:30,sl:360,kl:27000},{nhom:'XUẤT GIA CÔNG NGOÀI',ten:null,so_phieu:1,so_dong:5,sl:60,kl:'2390.4'}],
  ngay:[{nhom:'2026-12-01',ten:null,so_phieu:2,so_dong:12,sl:144,kl:'13564.8'},{nhom:'2026-12-09',ten:null,so_phieu:3,so_dong:23,sl:276,kl:'15825.6'}]};
const PH=Array.from({length:137},(_,i)=>({so_pxk:'PXK-'+String(137-i).padStart(4,'0'),ngay_xk:'2026-12-09',tham_chieu:'BK-'+(i%7),ma_ct:'CT-01',ten_ct:'Nhà xưởng A',
  loai_hinh_xuat:i===1?'Xuất công trình, Xuất điều chuyển':'Xuất công trình',so_dong:String(1+i%5),sl:'12',kl:'1130.40'}));
PH[2].so_pxk='pxk_0135 '; // lower case, LIKE wildcard, trailing space: "In phiếu" must load exactly this
PH.forEach(x=>{x.loai='GCN'});
PH.splice(1,0,{loai:'XCT',so_pxk:'PXK-0137',ngay_xk:'2026-12-09',tham_chieu:'BK-X',ma_ct:'CT-X9',ten_ct:'Cầu X9',loai_hinh_xuat:'Xuất công trình',so_dong:'2',sl:'4',kl:'400'}); // same Số PXK, other sổ
PH.push({loai:'DC',so_pxk:'DC-0001',ngay_xk:'2026-11-02',tham_chieu:'BK-D',ma_ct:'CT-D1',ten_ct:'Kho DC',loai_hinh_xuat:'Xuất điều chuyển',so_dong:'1',sl:'2',kl:'200'});
const XNSO=[{nhom:'GCN',ten:null,so_phieu:5,so_dong:35,sl:420,kl:'29390.4'},{nhom:'XCT',ten:null,so_phieu:1,so_dong:2,sl:4,kl:'400'},{nhom:'DC',ten:null,so_phieu:1,so_dong:1,sl:2,kl:'200'}];
window.vlog=[];
const KL={2026:[1000,0,2500,500,0,0,0,0,0,0,4000,5000],2025:[0,0,0,0,0,300,0,0,0,0,0,0]};
const TM=y=>(KL[y]||Array(12).fill(0)).map((k,i)=>({thang:i+1,so_phieu:k?2:0,so_dong:k?10:0,sl:String(k/100),kl:String(k)}));
window.handle=function(q){const has=(op)=>q.ops.find(o=>o[0]===op);
  if(q.t.startsWith('rpc:')){const a=q.args||{},r=has('range');
    rpcLog.push({f:q.t.slice(4),args:JSON.parse(JSON.stringify(a)),count:(q.opts&&q.opts.count)||null,range:r?[r[1],r[2]]:null});
  if(q.t==='rpc:bc_tong_quan')return{data:null,error:{code:'PGRST202'},count:null};
    if(cfg.rpcErr&&q.t.startsWith('rpc:bc_'))return{data:null,error:cfg.rpcErr,count:null};
    const qq=s=>!a.p_q||s.toLowerCase().includes(a.p_q.toLowerCase());
    let all=[];
    if(q.t==='rpc:bc_tinh_hinh')all=cfg.big?bigTh(a,qq):thRows(a,qq);
    else if(q.t==='rpc:bc_hang_muc')all=[...new Set(STT.filter(x=>x.ma_ct===a.p_ma_ct&&(a.p_loai==null||x.loai===a.p_loai)&&x.hang_muc).map(x=>x.hang_muc))].sort().map(h=>({hang_muc:h,so_dong:STT.filter(x=>x.ma_ct===a.p_ma_ct&&x.hang_muc===h&&(a.p_loai==null||x.loai===a.p_loai)).length}));
    else if(q.t==='rpc:bc_xuat_theo_ngay')all=cfg.xnEmpty?[]:a.p_nhom==='so'?XNSO.filter(x=>a.p_loai==null||x.nhom===a.p_loai):cfg.big&&a.p_nhom==='ct'?BIGXN:cfg.xnRev&&a.p_nhom==='ngay'?XN.ngay.slice().reverse():XN[a.p_nhom];
    else if(q.t==='rpc:bc_phieu')all=PH.filter(x=>(a.p_loai==null||x.loai===a.p_loai)&&qq(x.so_pxk+' '+x.tham_chieu)&&(!a.p_tu||x.ngay_xk>=a.p_tu)&&(!a.p_den||x.ngay_xk<=a.p_den)); // whole phiếu
    else if(q.t==='rpc:bc_theo_thang')all=TM(a.p_nam);
    else if(q.t==='rpc:phieu_xuat_kho')all=[{ma_stt:'T0001',ten_mat_hang:'Bản mã',quy_cach:'200*10',dvt:'Tấm',trong_luong_rieng:94.2,sl_pkl:12,sl_da_bg:12,sl_da_xuat:12,sl_thuc_xuat:12,sl_quy_doi:1130.4,sl_con_lai:0}];
    all=JSON.parse(JSON.stringify(all));
    return{data:r?all.slice(r[1],r[2]+1):all,error:null,count:q.opts&&q.opts.count?all.length:null};}
  const eqP=q.ops.find(o=>o[0]==='eq'&&o[1]==='so_pxk');
  if(q.t==='v_xuat_kho'&&(has('ilike')||eqP)){vlog.push(JSON.parse(JSON.stringify(q.ops)));return{data:[{...rowsFor()[0],so_pxk:eqP?eqP[2]:has('ilike')[2],hinh_thuc_xuat:'Xe',bo_phan_nhan:'Đội 1',loai_hinh_xuat:'Xuất công trình'}],error:null};}
  return{data:rowsFor(q.t),error:null,count:8};};`;

const app = await openApp({ fake: FAKE });
const { ev, key, type, click, mouse, copy, idle, waitFor, waitProgress, shot, noScroll } = app;
await app.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); // the chart draw-in animation would skew every bar measurement
// debounced search boxes (350 ms): wait until the report asked the server again
const qInput = async (rep, v) => { const n = await ev(`rpcLog.length`), same = await ev(`(bc['${rep}'].q||'')===${JSON.stringify(v)}`); // the same text again asks nothing (checked in speed.test.mjs)
  await ev(`(()=>{const i=document.querySelector('#panel-baocao [data-rep=${rep}] [name=q]');i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  if (same) await new Promise(r => setTimeout(r, 450)); else await waitFor(`rpcLog.length>${n}`); await idle(); };
const typedQ = async t => { const n = await ev(`rpcLog.length`); await type(t); await waitFor(`rpcLog.length>${n}`); await idle(); };
const X = '#panel-baocao';
const DRAG = `(w=>w.scrollTop+','+w.scrollLeft)(document.querySelector('${X} .table-wrap'))+JSON.stringify(cellSel.b)`; // drag auto-scroll moves per animation frame: wait while it still moves
const last = f => ev(`JSON.stringify(rpcLog.filter(x=>x.f==='${f}'&&x.args.p_nhom!=='tong').slice(-1)[0]||null)`).then(JSON.parse); // the tong call is checked on its own
const nrpc = () => ev(`rpcLog.length`);
const heads = () => ev(`[...document.querySelectorAll('${X} thead th')].map(th=>th.textContent)`);
const foot = () => ev(`[...document.querySelectorAll('${X} tfoot td')].map(td=>td.textContent)`);
const nrows = () => ev(`document.querySelectorAll('${X} tbody tr[data-r]').length`);
const cellText = (r, label) => ev(`(()=>{const c=[...document.querySelectorAll('${X} thead th')].findIndex(th=>th.textContent===${JSON.stringify(label)});const tr=document.querySelectorAll('${X} tbody tr')[${r}];return tr&&tr.cells[c]?tr.cells[c].textContent:null})()`);
const status = () => ev(`document.querySelector('${X} .status').textContent`);
const vp = m => app.vp(m.width, m.height, m.mobile); // noScroll also fails when a phone zooms out (innerWidth grows)
const setVal = (sel, v) => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
// Tình hình has no Gom theo: the view follows the công trình and hạng mục (nothing = Công trình, a công trình = its Hạng mục sums, both = its Mã STT).
// thGo puts the report straight into one of them (the clicks of the flow itself are tested in 1c); all = the fake ignores the filters of the Mã STT call (pager tests).
const thGo = async (ct, hm, all) => { await ev(`cfg.sttAll=${!!all};bc.maCt=${JSON.stringify(ct ?? null)};bc.hangMuc=${JSON.stringify(hm ?? null)};bc.th.page=0;loadBc()`); await idle(); };
const pick = rep => click(`${X} input[name=bc][value=${rep}]`).then(idle);
const today = '2026-12-14', y0 = 2026; // the frozen clock

// ===== tab =====
ok('nav item "Báo cáo" sits after "In bảng kê" (Luồng công việc and Hướng dẫn sử dụng, then the admin items follow it)', await ev(`(()=>{const t=[...document.querySelectorAll('.side-nav .nav-item')];const i=t.findIndex(x=>x.id==='tab-baocao');return t[i+1].id==='tab-luongcv'&&t[i+2].id==='tab-huongdan'&&t[i+3].id==='tab-nguoidung'&&t[i-1].id==='tab-bangke'&&t[i].textContent==='Báo cáo'&&t[i].getAttribute('aria-controls')==='panel-baocao'})()`));
ok('panel is labelled by its nav item', await ev(`(()=>{const p=document.getElementById('panel-baocao');return p.getAttribute('aria-labelledby')==='tab-baocao'&&p.hidden})()`));
ok('no report call before the tab is opened', (await nrpc()) === 0);
await click('#tab-baocao'); await idle();
ok('nav item shows the panel, marked aria-current=page', await ev(`!document.getElementById('panel-baocao').hidden && document.getElementById('tab-baocao').getAttribute('aria-current')==='page'`));
ok('segmented control: 5 reports, Tổng quan first and checked (the dashboard, tested in dashboard.test.mjs)', await ev(`(()=>{const r=[...document.querySelectorAll('${X} input[name=bc]')];return r.length===5&&r[0].checked&&r.map(x=>x.nextElementSibling.textContent).join('|')==='Tổng quan|Tình hình theo công trình / Mã STT|Xuất kho theo khoảng ngày|Danh sách phiếu xuất kho|Xuất kho theo tháng'})()`));
await click(`${X} input[name=bc][value=th]`); await idle(); // the 4 reports below

// ===== 0. Sổ filter of Báo cáo: Tất cả by default, the header sổ hidden here =====
const sel = (s, v) => setVal(s, v).then(idle);
const hdrSo = () => ev(`getComputedStyle(document.querySelector('.topbar .so')).display`);
const soVar = () => ev(`getComputedStyle(document.body).getPropertyValue('--so').trim()`);
let a = await last('bc_tinh_hinh');
ok('Sổ filter: Tất cả by default -> p_loai null', a && a.args.p_loai === null && (await ev(`document.getElementById('bc-loai').value`)) === '' &&
  (await ev(`[...document.getElementById('bc-loai').options].map(o=>o.text).join('|')`)) === 'Tất cả|Xuất công trình (XCT)|Điều chuyển (DC)|Gia công ngoài (GCN)', a);
ok('Sổ filter is labelled and leads the filters of the report shown', await ev(`(()=>{const s=document.getElementById('bc-loai');return s.labels[0].querySelector('span').textContent==='Sổ'&&document.querySelector('${X} .toolbar[data-rep=th]').firstElementChild===s.labels[0]})()`));
ok('header sổ selector hidden on Báo cáo; neutral colour for Tất cả', (await hdrSo()) === 'none' && (await ev(`document.body.dataset.bc`)) === 'ALL' && (await soVar()) === '#3d4b59', [await hdrSo(), await soVar()]);
ok('Tất cả th/ct: Sổ column lists every sổ of the Mã CT (code, names in the tooltip)', (await cellText(0, 'Mã CT')) === 'CT-01' && (await cellText(0, 'Sổ')) === 'GCN, XCT' &&
  await ev(`(()=>{const c=[...document.querySelectorAll('${X} thead th')].findIndex(th=>th.textContent==='Sổ');return document.querySelector('${X} tbody tr').cells[c].title==='Gia công ngoài, Xuất công trình'})()`) &&
  (await nrows()) === 7 && (await cellText(4, 'Mã CT')) === 'CT-D1' && (await cellText(4, 'Sổ')) === 'DC', [await cellText(0, 'Sổ'), await nrows()]);
ok('Tất cả KPI sums all sổ (GCN 144.691,2 + 5 x 500)', JSON.stringify((await ev(`[...document.querySelectorAll('${X} .bc-kpi dd')].map(d=>d.innerText.replace(/\s+/g,''))`)).slice(0, 2)) === '["147.191,2","129.394,6"]');
await thGo('CT-02', 'Kèo', true);
await qInput('th', 'T0001');
ok('Tất cả th/stt: Sổ column first, Mã STT repeats across sổ', (await heads())[0] === 'Sổ' && (await ev(`[...document.querySelectorAll('${X} tbody tr')].filter(t=>t.cells[4].textContent==='T0001').map(t=>t.cells[0].textContent).join()`)) === 'GCN,XCT');
await qInput('th', '');
await thGo();
// block copy of the Sổ column: the stored code
{ const cx = async (r, label) => { const c = await ev(`[...document.querySelectorAll('${X} thead th')].findIndex(th=>th.textContent===${JSON.stringify(label)})`); return ev(`(()=>{const td=document.querySelectorAll('${X} tbody tr')[${r}].cells[${c}];td.scrollIntoView({block:'nearest',inline:'nearest'});const b=td.getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()`); };
  const q1 = await cx(0, 'Tên CT'), q2 = await cx(1, 'Sổ'); await mouse('mousePressed', q1); await mouse('mouseMoved', q2); await mouse('mouseReleased', q2); await idle();
  const cp = await copy();
  ok('block copy of the Sổ column copies the stored code(s)', cp === 'Nhà xưởng 1\tGCN, XCT\r\nKho 10\tGCN', cp);
  await key('Escape'); }
await sel('#bc-loai', 'DC');
a = await last('bc_tinh_hinh');
ok('Sổ filter DC -> p_loai DC, only DC rows, page colour of DC', a.args.p_loai === 'DC' && (await nrows()) === 1 && (await cellText(0, 'Mã CT')) === 'CT-D1' && (await ev(`document.body.dataset.bc`)) === 'DC' && (await soVar()) === '#8a4a06', a.args);
await sel('#bc-loai', 'GCN');
// the rest of this file: Sổ = Gia công ngoài, as before the Tất cả change

// ===== 1. Tình hình, Công trình =====
a = await last('bc_tinh_hinh');
ok('th/ct args: p_loai = the Sổ filter (GCN), p_nhom ct, p_q empty, p_chi_con false, no paging', a && a.args.p_loai === 'GCN' && a.args.p_nhom === 'ct' && a.args.p_q === '' && a.args.p_chi_con === false && a.args.p_ma_ct === null && !a.count, a);
ok('th/ct columns', JSON.stringify(await heads()) === JSON.stringify(['Thao tác', 'Mã CT', 'Tên CT', 'Sổ', 'SL lệnh', 'SL đã BG', 'SL đã xuất', 'SL còn lại', 'KL lệnh (kg)', 'KL đã xuất (kg)', 'KL còn lại (kg)']), await heads());
ok('th/ct: 5 rows (grouped by Mã CT, null last), pager hidden', (await nrows()) === 5 && await ev(`document.querySelector('${X} [data-rep=th] .pager').hidden`));
ok('th/ct totals in tfoot (summed client-side)', JSON.stringify(await foot()) === JSON.stringify(['Tổng cộng', '', '', '', '1.536', '1.536', '1.363', '173', '144.691,2', '128.394,6', '16.296,6']), await foot());
ok('th/ct numbers vi-VN, right aligned', (await cellText(0, 'KL lệnh (kg)')) === '46.346,4' && await ev(`document.querySelector('${X} tbody tr').cells[8].classList.contains('n')`));
ok('negative còn lại flagged with a word + class', await ev(`(()=>{const td=document.querySelectorAll('${X} tbody tr')[1].cells[7];return td.classList.contains('neg')&&td.querySelector('.flag').textContent==='vượt'&&td.textContent==='vượt-72'})()`), await cellText(1, 'SL còn lại'));
ok('positive còn lại not flagged', await ev(`!document.querySelectorAll('${X} tbody tr')[0].cells[8].classList.contains('neg')`));
ok('null Mã CT row: no Chi tiết button (others have one)', await ev(`(()=>{const tr=document.querySelectorAll('${X} tbody tr');return tr[4].cells[1].textContent===''&&!tr[4].querySelector('[data-act=ct]')&&[0,1,2,3].every(i=>tr[i].querySelector('[data-act=ct]'))})()`));
ok('status counts công trình', (await status()) === '5 công trình.', await status());
await click(`${X} [name=con]`); await idle();
a = await last('bc_tinh_hinh');
ok('checkbox -> p_chi_con true (Mã STT with còn lại <= 0 dropped before grouping: CT-010 gone)', a.args.p_chi_con === true && (await nrows()) === 4 && (await cellText(1, 'Mã CT')) === 'CT-02', a.args);
await click(`${X} [name=con]`); await idle();
// stale response: slow request first, fast one second -> the slow one is ignored
await ev(`cfg.delay=q=>q.args&&q.args.p_chi_con===true?400:0`);
await click(`${X} [name=con]`); await click(`${X} [name=con]`); await idle(); // both answers in; the older (slower) one must be ignored
ok('stale (slower, older) response ignored', (await nrows()) === 5 && !(await ev(`document.querySelector('${X} [name=con]').checked`)), await nrows());
await ev(`cfg.delay=null`);
// search
await ev(`document.querySelector('${X} [data-rep=th] [name=q]').focus()`); await typedQ('zzz');
a = await last('bc_tinh_hinh');
ok('search debounced -> p_q', a.args.p_q === 'zzz', a.args);
ok('empty state in status + table', (await status()) === 'Không có dữ liệu.' && await ev(`document.querySelector('${X} td.empty').textContent==='Không có dữ liệu.'`) && (await foot()).length === 0, await status());
await qInput('th', '');
// error
await ev(`cfg.rpcErr={message:'boom'}`); await thGo();
ok('error via viErr in status', (await status()) === 'Lỗi máy chủ: boom' && await ev(`document.querySelector('${X} .status').classList.contains('error')`), await status());
const cleared = () => ev(`document.querySelectorAll('${X} tbody tr, ${X} tfoot tr, ${X} thead tr').length===0 && bc.rows.length===0 && document.querySelector('${X} .bc-chart').hidden && !document.querySelector('${X} .bc-chart').innerHTML && document.querySelector('${X} .bc-kpi').hidden && !document.querySelector('${X} .bc-kpi').innerHTML`);
ok('failed call clears the old table (nothing left to copy)', await cleared());
await ev(`cfg.rpcErr={code:'PGRST202',message:'Could not find the function public.bc_tinh_hinh(p_chi_con, p_loai, p_ma_ct, p_nhom, p_q) in the schema cache'}`);
await thGo();
ok('PGRST202 (function not on server) -> Vietnamese instruction', (await status()) === 'Máy chủ chưa có hàm báo cáo. Cần chạy file supabase/004_bao_cao_tat_ca.sql trên Supabase.' && await cleared(), await status());
await ev(`cfg.rpcErr=false`);

// ===== 1b. Chi tiết Mã STT, paging =====
await thGo('CT-02', 'Kèo', true);
a = await last('bc_tinh_hinh');
const tong = await ev(`JSON.stringify(rpcLog.filter(x=>x.f==='bc_tinh_hinh'&&x.args.p_nhom==='tong').slice(-1)[0])`).then(JSON.parse);
ok('th/stt: count exact + range 0-49, p_ma_ct and p_hang_muc sent', a.args.p_nhom === 'stt' && a.args.p_ma_ct === 'CT-02' && a.args.p_hang_muc === 'Kèo' && a.count === 'exact' && JSON.stringify(a.range) === '[0,49]', a);
ok('th/stt: second call p_nhom tong with same filters', tong && tong.args.p_q === '' && tong.args.p_chi_con === false && tong.args.p_loai === 'GCN' && tong.args.p_ma_ct === 'CT-02' && tong.args.p_hang_muc === 'Kèo', tong);
ok('th/stt columns', JSON.stringify(await heads()) === JSON.stringify(['Sổ', 'Mã CT', 'Tên CT', 'Hạng mục', 'Mã STT', 'Tên mặt hàng', 'Quy cách', 'ĐVT', 'SL lệnh', 'SL đã BG', 'SL đã xuất', 'SL còn lại', 'KL lệnh (kg)', 'KL đã xuất (kg)', 'KL còn lại (kg)']), await heads());
ok('th/stt: 50 rows, tfoot = tong row', (await nrows()) === 50 && JSON.stringify(await foot()) === JSON.stringify(['Tổng cộng', '', '', '', '', '', '', '', '1.536', '1.536', '1.363', '173', '144.691,2', '128.394,6', '16.296,6']), await foot());
ok('th/stt pager 1 / 3, prev disabled', await ev(`(()=>{const b=document.querySelector('${X} [data-rep=th]');return !b.querySelector('.pager').hidden&&b.querySelector('.pagego').value==='1'&&b.querySelector('.pages').textContent==='3'&&b.querySelector('[data-act=prev]').disabled&&!b.querySelector('[data-act=next]').disabled})()`));
ok('th/stt negative flagged on T0001 (KL còn lại)', (await cellText(0, 'KL còn lại (kg)')) === 'vượt-282,6', await cellText(0, 'KL còn lại (kg)'));
ok('status counts Mã STT from server count', (await status()) === '128 Mã STT của công trình CT-02, hạng mục Kèo.', await status());
await click(`${X} [data-rep=th] [data-act=next]`); await idle();
a = await last('bc_tinh_hinh');
ok('next page -> range 50-99', JSON.stringify(a.range) === '[50,99]' && (await cellText(0, 'Mã STT')) === 'T0051', a.range);
await ev(`document.querySelector('${X} [data-rep=th] .pagego').focus();document.querySelector('${X} [data-rep=th] .pagego').select()`); await type('3'); await key('Enter'); await idle();
a = await last('bc_tinh_hinh');
ok('go-to-page 3 -> range 100-149, 28 rows, next disabled', JSON.stringify(a.range) === '[100,149]' && (await nrows()) === 28 && await ev(`document.querySelector('${X} [data-rep=th] [data-act=next]').disabled`), a.range);
let before = await nrpc();
await ev(`document.querySelector('${X} [data-rep=th] .pagego').select()`); await type('99'); await key('Enter'); await idle();
ok('go-to-page 99 clamps to the last page (already there: no call)', (await nrpc()) === before && (await ev(`document.querySelector('${X} [data-rep=th] .pagego').value`)) === '3');

// ===== cell block select + copy in a report table (raw values) =====
await setVal(`${X} [data-rep=th] .pagego`, '1'); await idle();
const colIdx = label => ev(`[...document.querySelectorAll('${X} thead th')].findIndex(th=>th.textContent===${JSON.stringify(label)})`);
const cellXY = async (r, label) => { const c = await colIdx(label); return ev(`(()=>{const td=document.querySelectorAll('${X} tbody tr')[${r}].cells[${c}];td.scrollIntoView({block:'nearest',inline:'nearest'});const b=td.getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()`); };
const nsel = () => ev(`document.querySelectorAll('${X} td.sel').length`);
let p1 = await cellXY(0, 'ĐVT'), p2 = await cellXY(1, 'KL lệnh (kg)');
await mouse('mousePressed', p1); await mouse('mouseMoved', p2); await mouse('mouseReleased', p2); await idle();
ok('report drag paints 2 rows x 6 cols', (await nsel()) === 12, await nsel());
let cp = await copy();
ok('report copy: raw numbers ("1130.4", "-3"), not vi-VN', cp === 'Tấm\t12\t12\t15\t-3\t1130.4\r\nTấm\t12\t12\t10\t2\t1130.4', cp);
const pe = await cellXY(3, 'Mã STT');
await mouse('mousePressed', pe, 8); await mouse('mouseReleased', pe, 8); await idle();
ok('Shift+click extends (4 rows x 4 cols)', (await nsel()) === 16, await nsel());
cp = await copy();
ok('extended copy starts at Mã STT', cp.split('\r\n')[0] === 'T0001\tBản mã 1\t200*10\tTấm', cp.split('\r\n')[0]);
const pf = await ev(`(()=>{const b=document.querySelector('${X} tfoot td:nth-child(9)').getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()`);
await mouse('mousePressed', pf); await mouse('mouseReleased', pf); await idle();
ok('tfoot cells are not selectable (click there clears)', (await nsel()) === 0);
await key('Escape');
// auto-scroll while dragging below the box
const W = () => ev(`(()=>{const w=document.querySelector('${X} .table-wrap'),r=w.getBoundingClientRect();return {top:r.top,bottom:r.top+w.clientHeight,st:w.scrollTop,sh:w.scrollHeight,ch:w.clientHeight}})()`);
await ev(`document.querySelector('${X} .table-wrap').scrollTop=0`);
let w = await W(); const s0 = await cellXY(0, 'Mã CT');
await mouse('mousePressed', s0); await mouse('mouseMoved', [s0[0], w.bottom + 40]);
await waitProgress(`(w=>w.scrollTop+w.clientHeight>=w.scrollHeight-2)(document.querySelector('${X} .table-wrap'))&&cellSel.b.r===49`, DRAG);
const w2 = await W(), b2 = await ev(`JSON.stringify(cellSel.b)`).then(JSON.parse);
await mouse('mouseReleased', [s0[0], w.bottom + 40]); await idle();
ok('drag below the box auto-scrolls to the end, block reaches row 49 (above the sticky total)', w.sh > w.ch && w2.st + w2.ch >= w2.sh - 2 && b2.r === 49 && b2.c === 1, { st: w2.st, b2 });
cp = await copy();
ok('long drag copies 50 lines', cp.split('\r\n').length === 50, cp.split('\r\n').length);
await key('Escape');

// ===== drill down from Công trình =====
await thGo();
ok('back to ct: pager hidden again', await ev(`document.querySelector('${X} [data-rep=th] .pager').hidden`));
// copy in a table with a button column: date-less, but negative and null cells
p1 = await cellXY(2, 'Mã CT'); p2 = await cellXY(4, 'Sổ');
await mouse('mousePressed', p1); await mouse('mouseMoved', p2); await mouse('mouseReleased', p2); await idle();
cp = await copy();
ok('copy beside a button column: raw values, null -> empty', cp === 'CT-02\tNhà xưởng 2\tGCN\r\nCT-03\tNhà xưởng 3\tGCN\r\n\t\tGCN', cp);
const pb = await ev(`(()=>{const b=document.querySelector('${X} tbody td.act').getBoundingClientRect();return [b.x+3,b.y+3]})()`);
await mouse('mousePressed', pb); await mouse('mouseReleased', pb); await idle();
ok('button column cells are not selectable', (await nsel()) === 0);
await click(`${X} tbody tr:nth-child(3) [data-act=ct]`); await idle();
a = await last('bc_tinh_hinh');
const chip = () => ev(`(()=>{const c=document.querySelector('${X} [data-rep=th] [data-act=unct]');return c.hidden?null:c.textContent})()`);
ok('"Chi tiết" of a công trình -> its hạng mục sums with exact p_ma_ct, Tìm untouched', a.args.p_nhom === 'hm' && a.args.p_ma_ct === 'CT-02' && a.args.p_q === '' && JSON.stringify(a.range) === '[0,999]' && (await status()) === '1 hạng mục của công trình CT-02.' &&
  (await ev(`document.querySelector('${X} [data-rep=th] [name=q]').value`)) === '', a);
await click(`${X} tbody tr:nth-child(1) [data-act=hm]`); await idle();
a = await last('bc_tinh_hinh');
let tg = await ev(`JSON.stringify(rpcLog.filter(x=>x.f==='bc_tinh_hinh'&&x.args.p_nhom==='tong').slice(-1)[0])`).then(JSON.parse);
ok('"Chi tiết" of a hạng mục -> its Mã STT, exact p_ma_ct and p_hang_muc', a.args.p_nhom === 'stt' && a.args.p_ma_ct === 'CT-02' && a.args.p_hang_muc === 'Kèo' && JSON.stringify(a.range) === '[0,49]', a);
ok('tong call carries p_ma_ct too', tg.args.p_ma_ct === 'CT-02' && tg.args.p_hang_muc === 'Kèo', tg.args);
ok('visible removable label "Công trình: CT-02 ×"', (await chip()) === 'Công trình: CT-02 ×' && (await ev(`document.querySelector('${X} [data-act=unct]').getAttribute('aria-label')`)) === 'Bỏ lọc Công trình: CT-02', await chip());
ok('drill result: 41 rows of CT-02, status names the công trình', (await nrows()) === 41 && (await cellText(0, 'Mã CT')) === 'CT-02' && (await status()) === '41 Mã STT của công trình CT-02, hạng mục Kèo.', await status());
ok('focus moved to the result table', await ev(`document.activeElement===document.querySelector('${X} .table-wrap')`));
await ev(`window.scrollTo(0,0)`);
ok('th/stt: no outer scrollbar at 1366x768', await noScroll());
await shot('20-bc-tinhhinh-stt.png');
await ev(`document.querySelector('${X} [data-rep=th] [name=q]').focus()`); await typedQ('T001');
a = await last('bc_tinh_hinh');
ok('Tìm works on top of the công trình filter', a.args.p_q === 'T001' && a.args.p_ma_ct === 'CT-02' && (await nrows()) === 3 && (await chip()) !== null, a.args);
await click(`${X} [data-act=unct]`); await idle();
a = await last('bc_tinh_hinh');
tg = await ev(`JSON.stringify(rpcLog.filter(x=>x.f==='bc_tinh_hinh'&&x.args.p_nhom==='tong').slice(-1)[0])`).then(JSON.parse);
ok('removing the label goes back to the Công trình view (no p_ma_ct, no stt call), keeps Tìm, focus to Tìm', a.args.p_ma_ct === null && a.args.p_nhom === 'ct' && !('p_hang_muc' in a.args) && a.args.p_q === 'T001' && (await nrows()) === 3 && (await chip()) === null &&
  await ev(`document.activeElement===document.querySelector('${X} [data-rep=th] [name=q]')`), a.args);
await qInput('th', '');
await click(`${X} tbody tr:nth-child(1) [data-act=ct]`); await idle();
await click(`${X} tbody tr:nth-child(1) [data-act=hm]`); await idle();
ok('exact: Chi tiết CT-01 gives its 41 Mã STT, not CT-010', (await last('bc_tinh_hinh')).args.p_ma_ct === 'CT-01' && (await nrows()) === 41 &&
  await ev(`[...document.querySelectorAll('${X} tbody tr')].every(tr=>tr.cells[1].textContent==='CT-01')`));
await click(`${X} [data-act=unct]`); await idle();
ok('the label × clears p_ma_ct and the label: Công trình view', (await last('bc_tinh_hinh')).args.p_ma_ct === null && (await chip()) === null && (await nrows()) === 5);
await qInput('th', '');
ok('th/ct: no outer scrollbar at 1366x768', await noScroll());
await shot('21-bc-tinhhinh-ct.png');

// ===== 1c. Công trình (search drop-down) and Hạng mục (its list) =====
{
  const T = `${X} [data-rep=th]`, ctIn = `${T} [name=ct]`, hmSel = `${T} [name=hm]`;
  const opts = () => ev(`[...document.querySelectorAll('#bc-ct-list option')].map(o=>o.value+'|'+o.label)`);
  const hmOpts = () => ev(`[...document.querySelector('${hmSel}').options].map(o=>o.value+'|'+o.text)`);
  const hmOff = () => ev(`document.querySelector('${hmSel}').disabled`);
  const toCt = () => thGo();
  const val = s => ev(`document.querySelector(${JSON.stringify(s)}).value`);
  const calls = f => ev(`JSON.stringify(rpcLog.filter(x=>x.f==='${f}'))`).then(JSON.parse);
  const tongOf = () => ev(`JSON.stringify(rpcLog.filter(x=>x.f==='bc_tinh_hinh'&&x.args.p_nhom==='tong').slice(-1)[0])`).then(JSON.parse);
  ok('Công trình / Hạng mục: labelled, before Tìm, no Gom theo any more; the input is bound to a datalist', await ev(`(()=>{const t=document.querySelector('${T}'),c=t.querySelector('[name=ct]'),h=t.querySelector('[name=hm]'),n=c,q=t.querySelector('[name=q]');
    return c.labels[0].querySelector('span').textContent==='Công trình'&&h.labels[0].querySelector('span').textContent==='Hạng mục'&&c.getAttribute('list')==='bc-ct-list'&&!!document.getElementById('bc-ct-list')&&c.labels[0].classList.contains('f')&&h.labels[0].classList.contains('f')&&
      !t.querySelector('[name=nhom]')&&!!(c.labels[0].compareDocumentPosition(h.labels[0])&4)&&!!(h.labels[0].compareDocumentPosition(q)&4)})()`));
  ok('datalist filled from the Công trình call with the Sổ filter (GCN): "Mã CT — Tên CT", no null Mã CT', JSON.stringify(await opts()) === JSON.stringify(['CT-01|CT-01 — Nhà xưởng 1', 'CT-010|CT-010 — Kho 10', 'CT-02|CT-02 — Nhà xưởng 2', 'CT-03|CT-03 — Nhà xưởng 3']), await opts());
  ok('empty input, Hạng mục disabled with only "Tất cả hạng mục" until a công trình is picked', (await val(ctIn)) === '' && await hmOff() && JSON.stringify(await hmOpts()) === '["|Tất cả hạng mục"]', await hmOpts());
  let n0 = (await calls('bc_hang_muc')).length;
  await sel('#bc-loai', '');
  const ctc = (await calls('bc_tinh_hinh')).filter(x => x.args.p_nhom === 'ct' && x.args.p_loai === null && x.args.p_q === '' && x.args.p_chi_con === false && x.args.p_ma_ct === null);
  ok('a Sổ change loads the list again (p_loai null, Tất cả): 6 công trình', ctc.length > 0 && (await opts()).length === 6 && (await opts()).includes('CT-D1|CT-D1 — Kho DC'), await opts());
  n0 = (await calls('bc_hang_muc')).length;
  await setVal(ctIn, 'CT-01'); await idle();
  a = await last('bc_tinh_hinh');
  ok('picking a công trình: p_ma_ct exact, the Hạng mục sums, chip, input keeps the Mã CT', a.args.p_nhom === 'hm' && a.args.p_ma_ct === 'CT-01' && a.args.p_loai === null && !('p_hang_muc' in a.args) &&
    (await chip()) === 'Công trình: CT-01 ×' && (await val(ctIn)) === 'CT-01' && (await nrows()) === 2, [a.args, await chip(), await nrows()]);
  ok('hm view: one row per hạng mục (Dầm first), no Số mã STT column, no pager, no chart', JSON.stringify(await heads()) === JSON.stringify(['Thao tác', 'Sổ', 'Mã CT', 'Tên CT', 'Hạng mục', 'SL lệnh', 'SL đã BG', 'SL đã xuất', 'SL còn lại', 'KL lệnh (kg)', 'KL đã xuất (kg)', 'KL còn lại (kg)']) &&
    (await cellText(0, 'Hạng mục')) === 'Dầm' && (await cellText(0, 'Sổ')) === 'XCT' && (await cellText(1, 'Hạng mục')) === 'Kèo' && (await cellText(1, 'Sổ')) === 'GCN' && (await cellText(0, 'KL lệnh (kg)')) === '1.000' &&
    (await cellText(1, 'KL lệnh (kg)')) === '46.346,4' && await ev(`document.querySelector('${T} .pager').hidden&&document.querySelector('${X} .bc-chart').hidden`), await heads());
  ok('hm view: status "N hạng mục của công trình X.", totals row = sum of the rows, KPI follows', (await status()) === '2 hạng mục của công trình CT-01.' && (await foot()).includes('47.346,4') &&
    !(await ev(`document.querySelector('${X} .bc-kpi').hidden`)) && (await ev(`document.querySelector('${X} .bc-kpi dd').innerText.replace(/\\s+/g,'')`)).startsWith('47.346,4'), [await status(), await foot()]);
  const hc = await calls('bc_hang_muc');
  ok('Hạng mục list asked for exactly that công trình and Sổ; enabled, sorted, first "Tất cả hạng mục"', hc.length === n0 + 1 && JSON.stringify(hc.at(-1).args) === '{"p_loai":null,"p_ma_ct":"CT-01"}' && !(await hmOff()) &&
    JSON.stringify(await hmOpts()) === '["|Tất cả hạng mục","Dầm|Dầm","Kèo|Kèo"]', [hc.at(-1), await hmOpts()]);
  await click(`${X} tbody tr:nth-child(1) [data-act=hm]`); await idle();
  a = await last('bc_tinh_hinh');
  ok('Chi tiết of a hạng mục row: Chi tiết Mã STT of it, the Hạng mục box follows, p_hang_muc sent', a.args.p_nhom === 'stt' && a.args.p_hang_muc === 'Dầm' && a.args.p_ma_ct === 'CT-01' && (await val(hmSel)) === 'Dầm' &&
    (await nrows()) === 2, [a.args, await val(hmSel)]);
  await setVal(hmSel, ''); await idle();
  a = await last('bc_tinh_hinh');
  ok('"Tất cả hạng mục" goes back to the Hạng mục sums: all hạng mục again (no p_hang_muc, the box reset), the công trình stays', a.args.p_nhom === 'hm' && !('p_hang_muc' in a.args) && a.args.p_ma_ct === 'CT-01' && (await val(hmSel)) === '' && (await nrows()) === 2);
  await ev(`STT.push({loai:'GCN',ma_ct:'CT-01',ten_ct:'Nhà xưởng 1',hang_muc:null,ma_stt:'T9999',ten_mat_hang:'Lẻ',quy_cach:'',dvt:'Tấm',sl_lenh:'1',sl_bg:'1',sl_xuat:'0',sl_con:'1',kl_lenh:'10',kl_xuat:'0',kl_con:'10',so_dong:1})`);
  await thGo('CT-01');
  ok('a blank hạng mục is one row "(không ghi hạng mục)" last, without a Chi tiết button (the others have one)', (await nrows()) === 3 && (await cellText(2, 'Hạng mục')) === '(không ghi hạng mục)' &&
    await ev(`(()=>{const tr=document.querySelectorAll('${X} tbody tr');return !tr[2].querySelector('[data-act]')&&tr[0].querySelector('[data-act=hm]')&&tr[1].querySelector('[data-act=hm]')})()`), [await nrows(), await cellText(2, 'Hạng mục')]);
  await ev(`STT.pop()`);
  await thGo();
  await setVal(ctIn, 'CT-01'); await idle();
  ok('picking a công trình again fills it', (await nrows()) === 2 && (await last('bc_tinh_hinh')).args.p_nhom === 'hm');
  await setVal(hmSel, 'Dầm'); await idle();
  a = await last('bc_tinh_hinh'); let tg2 = await tongOf();
  ok('picking a hạng mục sends p_hang_muc to the Mã STT call and the totals call; rows, status and KPI follow', a.args.p_hang_muc === 'Dầm' && a.args.p_ma_ct === 'CT-01' && tg2.args.p_hang_muc === 'Dầm' && (await nrows()) === 2 &&
    (await ev(`[...document.querySelectorAll('${X} tbody tr')].every(tr=>tr.cells[3].textContent==='Dầm')`)) && (await status()) === '2 Mã STT của công trình CT-01, hạng mục Dầm.' &&
    JSON.stringify(await foot()).includes('"1.000"') && (await ev(`document.querySelector('${X} .bc-kpi dd').innerText.replace(/\\s+/g,'')`)).startsWith('1.000'), [a.args, await status(), await foot()]);
  await setVal(hmSel, ''); await idle();
  a = await last('bc_tinh_hinh');
  ok('"Tất cả hạng mục" goes back to the hạng mục sums, no p_hang_muc', !('p_hang_muc' in a.args) && a.args.p_nhom === 'hm' && (await nrows()) >= 1, [a.args, await nrows()]);
  await setVal(hmSel, 'Dầm'); await idle();
  await setVal(ctIn, 'CT-02'); await idle();
  a = await last('bc_tinh_hinh'); tg2 = await tongOf();
  ok('another công trình resets the hạng mục (the list is the new one)', a.args.p_nhom === 'hm' && a.args.p_ma_ct === 'CT-02' && !('p_hang_muc' in a.args) && (await val(hmSel)) === '' && JSON.stringify(await hmOpts()) === '["|Tất cả hạng mục","Kèo|Kèo"]', [a.args, await hmOpts()]);
  await setVal(ctIn, 'CT-01'); await idle(); await setVal(hmSel, 'Dầm'); await idle();
  await sel('#bc-loai', 'GCN');
  a = await last('bc_tinh_hinh');
  ok('a Sổ change reloads both lists and drops a hạng mục that no longer exists (Dầm is XCT only)', a.args.p_loai === 'GCN' && a.args.p_ma_ct === 'CT-01' && !('p_hang_muc' in a.args) && (await val(hmSel)) === '' && a.args.p_nhom === 'hm' &&
    JSON.stringify(await hmOpts()) === '["|Tất cả hạng mục","Kèo|Kèo"]' && (await opts()).length === 4, [a.args, await hmOpts(), await nrows()]);
  await setVal(hmSel, 'Kèo'); await idle();
  ok('a hạng mục that still exists after a Sổ change is kept', (await last('bc_tinh_hinh')).args.p_hang_muc === 'Kèo' && (await val(hmSel)) === 'Kèo');
  await sel('#bc-loai', 'XCT');
  a = await last('bc_tinh_hinh');
  ok('...and one that is gone in the new Sổ is not sent (Kèo is GCN only)', a.args.p_loai === 'XCT' && a.args.p_ma_ct === 'CT-01' && !('p_hang_muc' in a.args) && (await val(hmSel)) === '' && a.args.p_nhom === 'hm' && (await nrows()) >= 1, a.args);
  await sel('#bc-loai', 'GCN');
  await setVal(ctIn, 'zz-không-có'); await idle();
  ok('text that is no công trình of this Sổ: nothing is asked, the input goes back to the shown Mã CT', (await val(ctIn)) === 'CT-01' && (await last('bc_tinh_hinh')).args.p_ma_ct === 'CT-01' && (await chip()) === 'Công trình: CT-01 ×');
  const nb = await nrpc();
  await setVal(ctIn, 'CT-01'); await idle();
  ok('the same công trình again asks nothing', (await nrpc()) === nb);
  await setVal(hmSel, 'Kèo'); await idle();
  await setVal(ctIn, ''); await idle();
  a = await last('bc_tinh_hinh'); tg2 = await tongOf();
  ok('clearing the input = the chip ×: back to the Công trình view (no p_ma_ct, no hạng mục), Hạng mục disabled', a.args.p_ma_ct === null && a.args.p_nhom === 'ct' && !('p_hang_muc' in a.args) && (await chip()) === null &&
    await hmOff() && JSON.stringify(await hmOpts()) === '["|Tất cả hạng mục"]' && (await nrows()) === 5, [a.args, await chip()]);
  // Chi tiết, a bar and the chip keep the input in sync
  await toCt();
  ok('Công trình view: input empty, Hạng mục disabled', (await val(ctIn)) === '' && await hmOff());
  await click(`${X} tbody tr:nth-child(3) [data-act=ct]`); await idle();
  ok('Chi tiết fills the input with the Mã CT and the Hạng mục list', (await val(ctIn)) === 'CT-02' && !(await hmOff()) && JSON.stringify(await hmOpts()) === '["|Tất cả hạng mục","Kèo|Kèo"]', await val(ctIn));
  await setVal(hmSel, 'Kèo'); await idle();
  await click(`${X} [data-act=unct]`); await idle();
  ok('the chip × empties the input and resets Hạng mục', (await val(ctIn)) === '' && await hmOff() && !('p_hang_muc' in (await last('bc_tinh_hinh')).args));
  await toCt();
  await ev(`document.querySelectorAll('${X} .hb .row')[1].click()`); await idle();
  ok('a chart bar (Chi tiết) fills the input too', (await val(ctIn)) === 'CT-02' && (await chip()) === 'Công trình: CT-02 ×');
  await setVal(hmSel, 'Kèo'); await idle();
  await toCt();
}

// ===== 2. Xuất kho theo khoảng ngày =====
await pick('xn');
a = await last('bc_xuat_theo_ngay');
ok('xn default dates: 1st of month .. today, p_nhom ct', a && a.args.p_tu === today.slice(0, 8) + '01' && a.args.p_den === today && a.args.p_nhom === 'ct' && a.args.p_loai === 'GCN', a);
ok('only the xn toolbar shows', await ev(`[...document.querySelectorAll('${X} .toolbar[data-rep]')].filter(t=>!t.hidden).map(t=>t.dataset.rep).join()==='xn'`));
ok('xn/ct columns', JSON.stringify(await heads()) === JSON.stringify(['Mã CT', 'Tên CT', 'Số phiếu', 'Số dòng', 'Số lượng', 'KL (kg)']), await heads());
ok('xn totals: Số phiếu blank, dòng/SL/KL summed', JSON.stringify(await foot()) === JSON.stringify(['Tổng cộng', '', '', '35', '420', '29.390,4']), await foot());
await setVal(`${X} [data-rep=xn] [name=nhom]`, 'lhx'); await idle();
a = await last('bc_xuat_theo_ngay');
ok('xn/lhx: p_nhom lhx, one label column', a.args.p_nhom === 'lhx' && JSON.stringify(await heads()) === JSON.stringify(['Loại hình xuất', 'Số phiếu', 'Số dòng', 'Số lượng', 'KL (kg)']) && (await cellText(0, 'Loại hình xuất')) === 'XUẤT CÔNG TRÌNH', await heads());
await setVal(`${X} [data-rep=xn] [name=nhom]`, 'ngay'); await idle();
ok('xn/ngay: Ngày shown with vnDate', JSON.stringify((await heads()).slice(0, 2)) === '["Ngày","Số phiếu"]' && (await cellText(1, 'Ngày')) === '09/12/2026', await cellText(1, 'Ngày'));
p1 = await cellXY(0, 'Ngày'); p2 = await cellXY(1, 'KL (kg)');
await mouse('mousePressed', p1); await mouse('mouseMoved', p2); await mouse('mouseReleased', p2); await idle();
cp = await copy();
ok('copy dates ISO + raw numbers', cp === '2026-12-01\t2\t12\t144\t13564.8\r\n2026-12-09\t3\t23\t276\t15825.6', cp);
await key('Escape');
await setVal(`${X} [data-rep=xn] [name=tu]`, ''); await idle();
a = await last('bc_xuat_theo_ngay');
ok('cleared Từ ngày -> p_tu null', a.args.p_tu === null && a.args.p_den === today, a.args);
before = await nrpc();
await setVal(`${X} [data-rep=xn] [name=tu]`, '2026-12-31'); await setVal(`${X} [data-rep=xn] [name=den]`, '2026-12-01'); await idle();
ok('Từ ngày after Đến ngày: error, no call', (await nrpc()) === before && /Từ ngày phải trước/.test(await status()), await status());
ok('invalid filter clears the old result (tbody, tfoot, bc.rows)', await cleared());
await click('.so input[value=XCT]'); await idle();
ok('a header sổ change does not reload or redraw Báo cáo', await cleared() && (await nrpc()) === before && /Từ ngày phải trước/.test(await status()) && (await ev(`document.body.dataset.bc`)) === 'GCN');
await click('.so input[value=GCN]'); await idle();
await setVal(`${X} [data-rep=xn] [name=tu]`, '2026-11-01'); await idle();
a = await last('bc_xuat_theo_ngay');
ok('dates sent as typed', a.args.p_tu === '2026-11-01' && a.args.p_den === '2026-12-01', a.args);
await setVal(`${X} [data-rep=xn] [name=nhom]`, 'ct'); await idle();
ok('xn: no outer scrollbar at 1366x768', await noScroll());
await shot('22-bc-xuat-theo-ngay.png');

// ===== 3. Danh sách phiếu =====
await pick('ph');
a = await last('bc_phieu');
ok('ph args: dates empty -> null, p_q empty, paged with count', a && a.args.p_tu === null && a.args.p_den === null && a.args.p_q === '' && a.args.p_loai === 'GCN' && a.count === 'exact' && JSON.stringify(a.range) === '[0,49]', a);
ok('ph columns (+ button column)', JSON.stringify(await heads()) === JSON.stringify(['Thao tác', 'Sổ', 'Số PXK', 'Ngày XK', 'Tham chiếu', 'Mã CT', 'Tên CT', 'Loại hình xuất', 'Số dòng', 'Số lượng', 'KL (kg)']), await heads());
ok('ph: 50 rows, newest first, "In phiếu" buttons, no tfoot', (await nrows()) === 50 && (await cellText(0, 'Số PXK')) === 'PXK-0137' && (await cellText(0, 'Ngày XK')) === '09/12/2026' && await ev(`document.querySelectorAll('${X} tbody [data-act=in]').length===50 && document.querySelector('${X} tbody [data-act=in]').textContent==='In phiếu'`) && (await foot()).length === 0);
ok('ph status + pager 1 / 3', (await status()) === '137 phiếu, mới nhất ở trên.' && (await ev(`document.querySelector('${X} [data-rep=ph] .pages').textContent`)) === '3', await status());
await click(`${X} [data-rep=ph] [data-act=next]`); await idle();
a = await last('bc_phieu');
ok('ph next page -> range 50-99', JSON.stringify(a.range) === '[50,99]' && (await cellText(0, 'Số PXK')) === 'PXK-0087', a.range);
await ev(`document.querySelector('${X} [data-rep=ph] .pagego').focus();document.querySelector('${X} [data-rep=ph] .pagego').select()`); await type('3'); await key('Enter'); await idle();
ok('ph go-to-page 3 -> 37 rows', JSON.stringify((await last('bc_phieu')).range) === '[100,149]' && (await nrows()) === 37);
p1 = await cellXY(0, 'Số PXK'); p2 = await cellXY(0, 'KL (kg)');
await mouse('mousePressed', p1); await mouse('mouseMoved', p2); await mouse('mouseReleased', p2); await idle();
cp = await copy();
ok('ph copy: ISO date, raw kl', cp === 'PXK-0037\t2026-12-09\tBK-2\tCT-01\tNhà xưởng A\tXuất công trình\t1\t12\t1130.4', cp);
await key('Escape');
await ev(`document.querySelector('${X} [data-rep=ph] [name=q]').focus()`); await typedQ('PXK-01');
a = await last('bc_phieu');
ok('ph search -> p_q, page back to 1', a.args.p_q === 'PXK-01' && JSON.stringify(a.range) === '[0,49]', a);
await setVal(`${X} [data-rep=ph] [name=tu]`, '2026-12-01'); await idle();
ok('ph Từ ngày -> p_tu', (await last('bc_phieu')).args.p_tu === '2026-12-01');
await setVal(`${X} [data-rep=ph] [name=den]`, '2026-11-30'); await idle();
ok('ph invalid dates: rows cleared, pager reset to 1 / 1 with both buttons off', await cleared() && await ev(`(()=>{const b=document.querySelector('${X} [data-rep=ph]');return b.querySelector('.pagego').value==='1'&&b.querySelector('.pages').textContent==='1'&&b.querySelector('[data-act=prev]').disabled&&b.querySelector('[data-act=next]').disabled})()`));
await setVal(`${X} [data-rep=ph] [name=den]`, '');
await setVal(`${X} [data-rep=ph] [name=tu]`, ''); await qInput('ph', '');
ok('ph: no outer scrollbar at 1366x768', await noScroll());
await shot('23-bc-phieu.png');
const so = await cellText(2, 'Số PXK');
await click(`${X} tbody tr:nth-child(3) [data-act=in]`); await idle();
a = await last('phieu_xuat_kho');
ok('"In phiếu" -> In phiếu XK tab, Số PXK filled, phieu_xuat_kho called with it', (await ev(`state.tab`)) === 'phieu' && (await ev(`document.querySelector('form[data-print=phieu] [name=key]').value`)) === so && a && a.args.p_so_pxk === so && a.args.p_loai === 'GCN', { so, a });
ok('phiếu rendered, In enabled, tab selected, key field focused', await ev(`document.getElementById('sheet-phieu').innerHTML.includes(${JSON.stringify(so)}) && !document.querySelector('#panel-phieu [data-act=print]').disabled && document.getElementById('tab-phieu').getAttribute('aria-current')==='page' && document.activeElement===document.querySelector('form[data-print=phieu] [name=key]')`)); // the print tab is hidden from the nav now: focus goes to the key field
const vq = await ev(`JSON.stringify(vlog.slice(-1)[0])`).then(JSON.parse);
ok('hand-off looks up the stored Số PXK exactly (eq, untrimmed, no ilike)', JSON.stringify(vq.find(o => o[0] === 'eq' && o[1] === 'so_pxk')) === JSON.stringify(['eq', 'so_pxk', so]) && !vq.some(o => o[0] === 'ilike'), vq);
await shot('24-bc-in-phieu.png');
await ev(`document.querySelector('form[data-print=phieu] [name=key]').value='  pxk-0001 '`); await click('form[data-print=phieu] [type=submit]'); await idle();
const vq2 = await ev(`JSON.stringify(vlog.slice(-1)[0])`).then(JSON.parse);
ok('typing on the print tab still trims and matches case-insensitively', JSON.stringify(vq2.find(o => o[0] === 'ilike')) === JSON.stringify(['ilike', 'so_pxk', 'pxk-0001']), vq2);
await ev(`cfg.delay=q=>q.t==='rpc:phieu_xuat_kho'&&q.args.p_so_pxk==='PXK-0137'?600:0`);
await click('#tab-baocao'); await idle();
await click(`${X} tbody tr:nth-child(1) [data-act=in]`); await sleep(50);
await click('#tab-baocao'); await sleep(100);
await click(`${X} tbody tr:nth-child(4) [data-act=in]`); await idle();
ok('slower earlier phiếu (A) does not overwrite the later one (B)', await ev(`(()=>{const h=document.getElementById('sheet-phieu').innerHTML;return h.includes('PXK-0134')&&!h.includes('PXK-0137')&&document.querySelector('form[data-print=phieu] [name=key]').value==='PXK-0134'&&!document.querySelector('#panel-phieu [data-act=print]').disabled})()`));
await ev(`cfg.delay=null`);

// ===== remember report, no reload without change =====
before = await nrpc();
await click('#tab-baocao'); await idle();
ok('back on Báo cáo: same report, no reload', (await nrpc()) === before && await ev(`document.querySelector('${X} input[value=ph]').checked && !document.querySelector('${X} [data-rep=ph]').hidden`) && (await ev(`sessionStorage.getItem('bc')`)) === 'ph');

// ===== 4. Theo tháng =====
await pick('tm');
a = await last('bc_theo_thang');
ok('tm: p_nam = current year', a && a.args.p_nam === y0 && a.args.p_loai === 'GCN', a);
ok('tm columns', JSON.stringify(await heads()) === JSON.stringify(['Tháng', 'Số phiếu', 'Số dòng', 'Số lượng', 'KL (kg)']), await heads());
ok('tm rows "Tháng 1".."Tháng 12"', (await nrows()) === 12 && (await cellText(0, 'Tháng')) === 'Tháng 1' && (await cellText(11, 'Tháng')) === 'Tháng 12');
ok('tm tfoot: Số phiếu blank, rest summed', JSON.stringify(await foot()) === JSON.stringify(['Tổng cộng', '', '50', '130', '13.000']), await foot());
const bars = () => ev(`[...document.querySelectorAll('${X} .bc-chart .bar')].map(b=>({h:b.querySelector('.fill').getBoundingClientRect().height,t:b.querySelector('.track').getBoundingClientRect().height,m:b.querySelector('.m').textContent,title:b.title,v:(b.querySelector('.v')||{}).textContent||'',gap:b.querySelector('.v')?b.querySelector('.fill').getBoundingClientRect().top-b.querySelector('.v').getBoundingClientRect().bottom:null}))`);
let bs = await bars();
const kl26 = [1000, 0, 2500, 500, 0, 0, 0, 0, 0, 0, 4000, 5000];
ok('chart: 12 bars, labelled T1..T12, aria-hidden', bs.length === 12 && bs.map(b => b.m).join() === 'T1,T2,T3,T4,T5,T6,T7,T8,T9,T10,T11,T12' && await ev(`document.querySelector('${X} .bc-chart').getAttribute('aria-hidden')==='true'`));
ok('chart: heights proportional to KL (max = full track)', bs.every((b, i) => Math.abs(b.h - b.t * kl26[i] / 5000) <= 1.01) && bs[11].h > 50, bs.map(b => Math.round(b.h)));
ok('chart: zero months show an empty bar (track, no fill)', bs[1].h === 0 && bs[1].t > 50);
ok('chart: every track has the same height (bars comparable)', new Set(bs.map(b => Math.round(b.t))).size === 1, bs.map(b => b.t));
ok('chart: each value sits just above its own bar', bs.filter(b => b.v).every(b => b.gap >= 0 && b.gap <= 4), bs.map(b => b.gap));
ok('chart: value visible + hover title', bs[2].v === '2.500' && bs[2].title === 'Tháng 3: 2.500', bs[2]);
ok('chart beside the table at 1366', await ev(`(()=>{const c=document.querySelector('${X} .bc-chart').getBoundingClientRect(),t=document.querySelector('${X} .table-wrap').getBoundingClientRect();return c.right<=t.left&&Math.abs(c.top-t.top)<2})()`));
ok('tm: no outer scrollbar at 1366x768', await noScroll());
await shot('25-bc-theo-thang.png');
await click(`${X} [data-act=yr][data-d="-1"]`); await idle();
a = await last('bc_theo_thang');
bs = await bars();
ok('‹ -> previous year, chart rescaled to that year', a.args.p_nam === y0 - 1 && (await ev(`document.getElementById('bc-nam').value`)) === String(y0 - 1) && Math.abs(bs[5].h - bs[5].t) <= 1 && bs[0].h === 0, a.args);
await click(`${X} [data-act=yr][data-d="1"]`); await idle();
ok('› -> back to current year', (await last('bc_theo_thang')).args.p_nam === y0);
before = await nrpc();
await setVal(`${X} [data-rep=tm] [name=nam]`, '20'); await idle();
ok('bad year: error, no call', (await nrpc()) === before && /Năm không hợp lệ/.test(await status()), await status());
ok('bad year clears table and chart', await cleared());
await pick('xn'); await pick('tm');
ok('switch report and back with the bad year: still cleared', await cleared() && /Năm không hợp lệ/.test(await status()));
await setVal(`${X} [data-rep=tm] [name=nam]`, String(y0)); await idle();
ok('typed year -> p_nam', (await last('bc_theo_thang')).args.p_nam === y0);

// ===== header sổ vs Báo cáo =====
before = await nrpc();
await click('#tab-lsx'); await idle();
ok('other tabs: header sổ shown again, page colour = header sổ', (await hdrSo()) !== 'none' && (await ev(`document.body.dataset.bc`)) === undefined && (await soVar()) === '#0e5c55');
await click('.so input[value=DC]'); await idle();
await click('#tab-baocao'); await idle();
ok('header sổ change on another tab: Báo cáo not reloaded, its Sổ filter and colour unchanged', (await nrpc()) === before && (await ev(`document.getElementById('bc-loai').value`)) === 'GCN' && (await soVar()) === '#0e5c55' && (await last('bc_theo_thang')).args.p_loai === 'GCN');
await pick('th');
ok('other report: still the Sổ filter', (await last('bc_tinh_hinh')).args.p_loai === 'GCN');

// ===== phone 390x780 =====
await vp({ width: 390, height: 780, deviceScaleFactor: 1, mobile: true }); await idle();
for (const [rep, n] of [['th', 'phone-tinhhinh'], ['xn', 'phone-xuat-theo-ngay'], ['ph', 'phone-phieu'], ['tm', 'phone-theo-thang']]) {
  await pick(rep); await idle(); await ev(`fitTable()`);
  ok('phone 390: no outer scrollbar (' + rep + ')', await noScroll(), await ev(`[document.documentElement.scrollWidth,document.documentElement.scrollHeight,innerHeight]`));
  await shot('26-' + n + '.png');
}
await thGo('CT-02', 'Kèo', true); await pick('th'); await idle(); await ev(`fitTable()`);
ok('phone 390: no outer scrollbar (th/stt with pager)', await noScroll(), await ev(`[document.documentElement.scrollWidth,document.documentElement.scrollHeight]`));
await shot('27-phone-tinhhinh-stt.png');
await pick('tm'); await idle();
ok('phone: chart above the table', await ev(`(()=>{const c=document.querySelector('${X} .bc-chart').getBoundingClientRect(),t=document.querySelector('${X} .table-wrap').getBoundingClientRect();return c.bottom<=t.top})()`));
await vp({ width: 1366, height: 768, deviceScaleFactor: 1, mobile: false }); await idle();

// ===== list tables untouched by the generalization =====
await click('#tab-xk'); await idle();
const L = '#panel-xk';
const lxy = await ev(`(()=>{const td=document.querySelectorAll('${L} tbody tr')[0].cells[1];const b=td.getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()`);
const lxy2 = await ev(`(()=>{const td=document.querySelectorAll('${L} tbody tr')[1].cells[3];const b=td.getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()`);
await mouse('mousePressed', lxy); await mouse('mouseMoved', lxy2); await mouse('mouseReleased', lxy2); await idle();
cp = await copy();
ok('list table copy unchanged (Tham chiếu..Số PXK, ISO date)', cp === 'BK-12\t2026-12-01\tPXK-01\r\nBK-12\t2026-12-01\tPXK-01' && JSON.stringify(await ev(`cellSel.b`)) === '{"r":1,"c":2}', cp);
// ===== charts + KPI strip =====
const kpi = () => ev(`(()=>{const k=document.querySelector('${X} .bc-kpi');return k.hidden?null:[...k.querySelectorAll('div')].map(d=>[d.querySelector('dt').textContent,d.querySelector('dd').innerText.replace(/\\s+/g,''),d.classList.contains('neg')])})()`);
const hb = () => ev(`[...document.querySelectorAll('${X} .bc-chart .hb .row')].filter(r=>getComputedStyle(r).display!=='none').map(r=>{const t=r.querySelector('.track').getBoundingClientRect();
  return {lab:r.querySelector('.lab b').textContent,ten:r.querySelector('.ten')&&getComputedStyle(r.querySelector('.ten')).display!=='none'?r.querySelector('.ten').textContent:'',val:r.querySelector('.val').textContent,act:r.dataset.act||null,i:r.dataset.i,title:r.title,
    tw:t.width,tx:t.left,segs:[...r.querySelectorAll('.track i')].map(i=>({k:i.className,w:i.getBoundingClientRect().width,x:i.getBoundingClientRect().left}))}})`);
const more = () => ev(`(()=>{const m=document.querySelector('${X} .bc-chart .more');return m?m.innerText.trim():null})()`);
const keys = () => ev(`[...document.querySelectorAll('${X} .bc-kpi dt i')].filter(i=>getComputedStyle(i).display!=='none').map(i=>i.className+':'+getComputedStyle(i).backgroundColor+':'+i.parentElement.textContent)`); // KPI swatches = chart legend
const chartText = () => ev(`(()=>{const c=document.querySelector('${X} .bc-chart');return c.hidden?null:c.innerText.replace(/\\s+/g,' ').trim()})()`);
const near = (a, b, tol = 1.5) => Math.abs(a - b) <= tol;
const sumW = r => r.segs.reduce((s, x) => s + x.w, 0);
const kpiFoot = async () => { const h = await heads(), f = await foot(), k = await kpi(); // KPI amounts = the table's total row
  return k && ['KL lệnh (kg)', 'KL đã xuất (kg)', 'KL còn lại (kg)'].every((l, j) => f[h.indexOf(l)] === k[j][1]); };
const tableRowsShown = () => ev(`(()=>{const w=document.querySelector('${X} .table-wrap'),h=w.querySelector('thead').getBoundingClientRect().height,f=w.querySelector('tfoot').getBoundingClientRect().height,r=w.querySelector('tbody tr').getBoundingClientRect().height;return (w.clientHeight-h-f)/r})()`);
const chartFits = () => ev(`(()=>{const c=document.querySelector('${X} .bc-chart');if(c.hidden)return true;const b=c.getBoundingClientRect();return [...c.querySelectorAll('*')].filter(e=>!e.parentElement.closest('.lab')).every(e=>{const r=e.getBoundingClientRect();return !r.width||(r.left>=b.left-1&&r.right<=b.right+1&&r.top>=b.top-1&&r.bottom<=b.bottom+1)})})()`);
const ctLoad = () => thGo();
const setQ = v => qInput('th', v);

await click('#tab-baocao'); await idle();
await click('.so input[value=GCN]'); await idle();
await pick('th'); await ctLoad();
let k = await kpi();
ok('KPI strip in ct mode: Tổng KL lệnh, KL đã xuất, KL còn lại, % đã xuất (88,7%)', JSON.stringify(k) === JSON.stringify([['KL lệnh (kg)', '144.691,2', false], ['KL đã xuất (kg)', '128.394,6', false], ['KL còn lại (kg)', '16.296,6', false], ['% đã xuất', '88,7%', false]]), k);
ok('KPI amounts = the table total row', await kpiFoot());
ok('KPI is real text (a dl, not aria-hidden), chart is aria-hidden', await ev(`(()=>{const k=document.querySelector('${X} .bc-kpi');return k.tagName==='DL'&&!k.closest('[aria-hidden]')&&document.querySelector('${X} .bc-chart').getAttribute('aria-hidden')==='true'})()`));
let rs = await hb();
ok('ct chart: bars largest KL lệnh first (ties keep table order), null Mã CT named', JSON.stringify(rs.map(r => r.lab)) === JSON.stringify(['CT-01', 'CT-02', 'CT-03', 'CT-010', '(không có Mã CT)']), rs.map(r => r.lab));
ok('ct chart: 5 công trình -> no "khác" line', (await more()) === null);
ok('all bars share one baseline and one track width', rs.every(r => near(r.tx, rs[0].tx, .5) && near(r.tw, rs[0].tw, .5)) && rs[0].tw > 150, rs.map(r => [r.tx, r.tw]));
const c01 = rs[0], c010 = rs[3], tw = c01.tw, M = 46346.4;
ok('CT-01: đã xuất / còn lại pieces proportional (39.093 + 7.253,4 of 46.346,4)', JSON.stringify(c01.segs.map(s => s.k)) === '["done","left"]' && near(c01.segs[0].w, 39093 / M * tw) && near(c01.segs[1].w, 7253.4 / M * tw) && near(sumW(c01), tw), c01.segs);
ok('bar lengths proportional to KL lệnh (null group 2.260,8)', near(sumW(rs[4]), 2260.8 / M * tw) && near(sumW(rs[1]), tw), [sumW(rs[4]), 2260.8 / M * tw]);
ok('over-exported CT-010: đã xuất to the order, then a "over" piece, no còn lại / no negative piece', JSON.stringify(c010.segs.map(s => s.k)) === '["done","over"]' && near(c010.segs[0].w, 3391.2 / M * tw) && near(c010.segs[1].w, 6782.4 / M * tw) && c010.segs.every(s => s.w >= 0) && c010.segs[1].x >= c010.segs[0].x + c010.segs[0].w - .5, c010.segs);
const sw = await keys(), soRGB = await ev(`getComputedStyle(document.querySelector('${X} .hb .done')).backgroundColor`);
ok('legend: KPI swatches đã xuất (sổ colour) / còn lại (lighter step) match the bar pieces', sw.length === 2 && sw[0] === 'done:' + soRGB + ':KL đã xuất (kg)' && sw[1].startsWith('left:') && sw[1].endsWith(':KL còn lại (kg)') &&
  sw[1].split(':')[1] === await ev(`getComputedStyle(document.querySelector('${X} .hb .left')).backgroundColor`) && sw[1].split(':')[1] !== soRGB, sw);
ok('over-exported marked by the word "vượt" (not colour alone) and a hatched piece', /^vượt/.test(c010.val) && !/vượt/.test(c01.val) &&
  await ev(`/repeating-linear-gradient/.test(getComputedStyle(document.querySelectorAll('${X} .hb .row')[3].querySelector('.over')).backgroundImage)`), c010.val);
ok('tooltip has exact values; value label is short (46,3 N)', c01.val.replace(/\u00a0/g, ' ') === '46,3 N' && c01.title === 'CT-01 Nhà xưởng 1\nKL lệnh: 46.346,4\nKL đã xuất: 39.093\nKL còn lại: 7.253,4' && /Xuất vượt lệnh: 6\.782,4/.test(c010.title), [c01.val, c01.title, c010.title]);
ok('Tên CT shown beside Mã CT at 1366 (fits)', c01.ten === 'Nhà xưởng 1');
ok('2px surface gap between pieces is inside the bar length', await ev(`getComputedStyle(document.querySelector('${X} .hb .track i + i')).borderLeftWidth==='2px'`));
ok('null Mã CT bar is not clickable, others are', rs[4].act === null && rs.slice(0, 4).every(r => r.act === 'ct'));
ok('ct at 1366: KPI (2 x 2) beside the chart, both above a full-width table', await ev(`(()=>{const c=document.querySelector('${X} .bc-chart').getBoundingClientRect(),t=document.querySelector('${X} .table-wrap').getBoundingClientRect(),k=document.querySelector('${X} .bc-kpi').getBoundingClientRect(),d=[...document.querySelectorAll('${X} .bc-kpi div')].map(x=>x.getBoundingClientRect());
  return c.left>=k.right&&Math.abs(c.top-k.top)<1&&c.bottom<=t.top&&k.bottom<=t.top&&Math.abs(t.left-k.left)<1&&Math.abs(t.right-c.right)<1&&Math.abs(d[0].top-d[1].top)<1&&d[2].top>=d[0].bottom-1})()`));
ok('ct: chart content inside its box', await chartFits());
// click a bar = Chi tiết
await ev(`document.querySelectorAll('${X} .hb .row')[1].click()`); await idle();
a = await last('bc_tinh_hinh');
k = await kpi();
ok('click on the CT-02 bar = Chi tiết (exact p_ma_ct, the Hạng mục sums)', a.args.p_nhom === 'hm' && a.args.p_ma_ct === 'CT-02' && (await chip()) === 'Công trình: CT-02 ×', a.args);
ok('hm: chart hidden, KPI = the sums of its hạng mục (83,3%)', await ev(`document.querySelector('${X} .bc-chart').hidden`) && JSON.stringify(k) === JSON.stringify([['KL lệnh (kg)', '46.346,4', false], ['KL đã xuất (kg)', '38.622', false], ['KL còn lại (kg)', '7.724,4', false], ['% đã xuất', '83,3%', false]]) && await kpiFoot(), k);
await click(`${X} [data-act=unct]`); await idle();
ok('without the công trình filter: KPI = all', (await kpi())[0][1] === '144.691,2' && await kpiFoot(), await kpi());
await thGo('CT-02', 'Kèo', true);
ok('stt (KPI + pager): no outer scrollbar at 1366x768', await noScroll());
await shot('30-th-stt-kpi.png');
await ctLoad();
await click(`${X} [name=con]`); await idle();
ok('KPI follows "Chỉ dòng còn hàng" (= table total row)', (await kpi())[0][1] !== '144.691,2' && await kpiFoot(), await kpi());
await click(`${X} [name=con]`); await idle();
await setQ('Kho 10');
k = await kpi();
ok('KPI over-exported: còn lại "vượt-6.782,4", % 300% flagged', JSON.stringify(k) === JSON.stringify([['KL lệnh (kg)', '3.391,2', false], ['KL đã xuất (kg)', '10.173,6', false], ['KL còn lại (kg)', 'vượt-6.782,4', true], ['% đã xuất', 'vượt300%', true]]), k);
await shot('31-th-ct-over.png');
await setQ('zzz');
k = await kpi();
ok('KPI with no rows: zeros, % "—" (no KL lệnh), chart empty state', JSON.stringify(k.map(x => x[1])) === '["0","0","0","—"]' && (await chartText()) === 'Không có dữ liệu để vẽ biểu đồ.', [k, await chartText()]);
ok('% helper: 0 lệnh -> —, 99,96% -> 99,9%, 100,04% -> 100,1%, equal -> 100%', await ev(`[bcKpi({kl_lenh:0,kl_xuat:5,kl_con:-5}),bcKpi({kl_lenh:10000,kl_xuat:9996,kl_con:4}),bcKpi({kl_lenh:10000,kl_xuat:10004,kl_con:-4}),bcKpi({kl_lenh:'7',kl_xuat:'7',kl_con:'0'}),bcKpi({kl_lenh:3,kl_xuat:3,kl_con:-1e-13})].map(h=>{const d=document.createElement('dl');d.innerHTML=h;return d.querySelectorAll('dd')[3].textContent}).join('|')==='vượt—|99,9%|vượt100,1%|100%|100%'`));
await setQ('');
await ev(`cfg.rpcErr={message:'boom'}`); await ctLoad();
ok('failed call clears KPI and chart', await cleared());
await ev(`cfg.rpcErr=false`);

// 51 công trình, all exported (today's real data)
await ev(`cfg.big=true`); await ctLoad();
rs = await hb();
const bigTop = await ev(`(()=>{const h=[...document.querySelectorAll('${X} tbody tr')].map(tr=>[tr.cells[1].textContent,+bc.rows[tr.dataset.r].kl_lenh]);return h.sort((x,y)=>y[1]-x[1]).slice(0,10).map(x=>x[0])})()`);
ok('51 công trình: the 10 with the largest KL lệnh, in order', rs.length === 10 && JSON.stringify(rs.map(r => r.lab)) === JSON.stringify(bigTop), [rs.map(r => r.lab), bigTop]);
ok('"và 41 công trình khác"', (await more()) === 'và 41 công trình khác', await more());
ok('all exported: only đã xuất pieces, KPI còn lại 0 and 100%', rs.every(r => r.segs.length === 1 && r.segs[0].k === 'done') && JSON.stringify((await kpi()).map(x => x[1]).slice(2)) === '["0","100%"]', await kpi());
const bk = await ev(`bc.rows.map(r=>r.kl_lenh).sort((a,b)=>b-a).slice(0,10)`);
ok('big: bar lengths proportional to KL lệnh, all tracks equally long (two columns of 5 at 1366)', rs.every((r, i) => near(sumW(r), bk[i] / bk[0] * rs[0].tw) && near(r.tw, rs[0].tw, .5)) && new Set(rs.map(r => Math.round(r.tx))).size === 2 &&
  rs.slice(0, 5).every(r => near(r.tx, rs[0].tx, .5)) && rs.slice(5).every(r => near(r.tx, rs[5].tx, .5)), rs.map((r, i) => [Math.round(sumW(r)), Math.round(bk[i] / bk[0] * r.tw), Math.round(r.tx)]));
ok('big: long Tên CT cut with an ellipsis inside the chart, full name in the tooltip', await chartFits() && /DGRP CÔNG TRÌNH SỐ 1 NHÀ MÁY KẾT CẤU THÉP/.test(rs[0].title));
let tr = await tableRowsShown();
ok('1366x768 ct: at least 6 table rows visible', tr >= 6, tr);
ok('big ct: no outer scrollbar at 1366x768', await noScroll());
await shot('32-th-ct-51.png');
await ev(`cfg.big='mixed'`); await ctLoad();
rs = await hb();
ok('mixed: còn lại pieces appear, the over-exported one is hatched and flagged', rs.some(r => r.segs.some(s => s.k === 'left')) && rs.filter(r => /^vượt/.test(r.val)).length === 1 && rs.filter(r => r.segs.some(s => s.k === 'over')).length === 1, rs.map(r => r.val));
ok('mixed: KPI % below 100', /%$/.test((await kpi())[3][1]) && parseFloat((await kpi())[3][1].replace(',', '.')) < 100, await kpi());
await shot('33-th-ct-mixed.png');

// ===== xn charts =====
await ev(`cfg.big=false`);
await pick('xn');
await setVal(`${X} [data-rep=xn] [name=tu]`, '2026-12-01'); await setVal(`${X} [data-rep=xn] [name=den]`, '2026-12-13'); await setVal(`${X} [data-rep=xn] [name=nhom]`, 'ct'); await idle();
rs = await hb();
ok('xn/ct: horizontal bars of Khối lượng, largest first, proportional, one series (no legend), not clickable', JSON.stringify(rs.map(r => r.lab)) === '["CT-01","CT-02"]' && near(sumW(rs[0]), rs[0].tw) && near(sumW(rs[1]), 1130.4 / 28260 * rs[1].tw) && (await keys()).length === 0 && rs.every(r => !r.act) && rs[0].title === 'CT-01 Nhà xưởng A\nKL (kg): 28.260', rs.map(r => [r.lab, sumW(r), r.tw, r.title]));
ok('xn: no KPI strip', (await kpi()) === null);
await ev(`cfg.big=true`); await setVal(`${X} [data-rep=xn] [name=nhom]`, 'ct'); await idle();
rs = await hb();
ok('xn/ct 51: top 10 + "và 41 công trình khác"', rs.length === 10 && (await more()) === 'và 41 công trình khác' && rs[0].lab === bigTop[0], await more());
ok('xn/ct 51 at 1366: the table beside the chart is not cut (no sideways scroll)', await ev(`(()=>{const w=document.querySelector('${X} .table-wrap');return w.scrollWidth<=w.clientWidth})()`), await ev(`(()=>{const w=document.querySelector('${X} .table-wrap');return [w.scrollWidth,w.clientWidth]})()`));
ok('xn/ct: chart beside the table, inside its box, no outer scrollbar', await ev(`(()=>{const c=document.querySelector('${X} .bc-chart').getBoundingClientRect(),t=document.querySelector('${X} .table-wrap').getBoundingClientRect();return c.right<=t.left})()`) && await chartFits() && await noScroll());
await shot('34-xn-ct-51.png');
await ev(`cfg.big=false`);
await setVal(`${X} [data-rep=xn] [name=nhom]`, 'lhx'); await idle();
rs = await hb();
ok('xn/lhx: bars per loại hình xuất, proportional', JSON.stringify(rs.map(r => r.lab)) === '["XUẤT CÔNG TRÌNH","XUẤT GIA CÔNG NGOÀI"]' && near(sumW(rs[1]), 2390.4 / 27000 * rs[1].tw) && await noScroll(), rs.map(r => r.lab));
await shot('35-xn-lhx.png');
await ev(`cfg.xnRev=true`); await setVal(`${X} [data-rep=xn] [name=nhom]`, 'ngay'); await idle();
const days = () => ev(`(()=>{const c=document.querySelector('${X} .bc-chart');return {n:+getComputedStyle(c.querySelector('.days')).getPropertyValue('--n'),cols:[...c.querySelectorAll('.days i')].map(i=>{const r=i.getBoundingClientRect(),f=getComputedStyle(i,'::before');return {x:r.left,w:r.width,h:parseFloat(f.height),t:i.title}}),plot:c.querySelector('.plot').clientHeight,
  ticks:[...c.querySelectorAll('.ticks span')].map(s=>{const r=s.getBoundingClientRect();return {t:s.textContent,l:r.left,r:r.right}}),peak:(c.querySelector('.days b')||{}).textContent,cap:c.querySelector('.cap').textContent}})()`);
let d = await days();
const byX = d.cols.slice().sort((p, q) => p.x - q.x);
ok('xn/ngay: one column slot per day of the range (13), in date order even if rows come unordered', d.n === 13 && d.cols.length === 2 && byX[0].t === '01/12/2026: 13.564,8' && byX[1].t === '09/12/2026: 15.825,6' && near(byX[1].x - byX[0].x, 8 * byX[0].w), d);
ok('xn/ngay: heights proportional, tallest labelled (15,8 N), caption names the range', near(byX[1].h, d.plot) && near(byX[0].h, 13564.8 / 15825.6 * d.plot) && d.peak.replace(/\u00a0/g, ' ') === '15,8 N' && d.cap === 'KL xuất (kg) theo ngày, 01/12/2026 – 13/12/2026', d);
ok('xn/ngay: date labels left to right, not overlapping, at most 6', d.ticks.length <= 6 && d.ticks.length >= 2 && d.ticks.every((t, i) => !i || t.l >= d.ticks[i - 1].r + 2) && d.ticks[0].t === '01/12', d.ticks);
ok('xn/ngay: no outer scrollbar, chart inside its box', await noScroll() && await chartFits());
await shot('36-xn-ngay.png');
await setVal(`${X} [data-rep=xn] [name=tu]`, '2026-01-01'); await idle();
d = await days();
ok('xn/ngay long range (347 days): labels thinned to <= 6, in order, not overlapping', d.n === 347 && d.ticks.length <= 6 && d.ticks.every((t, i) => !i || t.l >= d.ticks[i - 1].r + 2), d.ticks);
await setVal(`${X} [data-rep=xn] [name=tu]`, '2025-06-01'); await idle();
d = await days();
ok('xn/ngay over two years: labels carry the year', /^\d\d\/\d\d\/\d\d$/.test(d.ticks[0].t) && d.ticks.every((t, i) => !i || t.l >= d.ticks[i - 1].r + 2), d.ticks);
await setVal(`${X} [data-rep=xn] [name=tu]`, '2026-12-01'); await idle();
await ev(`cfg.xnRev=false;cfg.xnEmpty=true`); await setVal(`${X} [data-rep=xn] [name=nhom]`, 'ngay'); await idle();
ok('xn: empty state in the chart when there are no rows', (await chartText()) === 'Không có dữ liệu để vẽ biểu đồ.' && (await status()) === 'Không có dữ liệu.', await chartText());
await setVal(`${X} [data-rep=xn] [name=nhom]`, 'ct'); await idle();
ok('xn/ct empty state too', (await chartText()) === 'Không có dữ liệu để vẽ biểu đồ.' && await noScroll());
await shot('37-xn-empty.png');
await ev(`cfg.xnEmpty=false`); await setVal(`${X} [data-rep=xn] [name=nhom]`, 'ct'); await idle();
// cleared on a bad filter and on a sổ change (before the new sổ answers)
await setVal(`${X} [data-rep=xn] [name=den]`, '2026-11-01'); await idle();
ok('bad filter (Từ ngày > Đến ngày) clears the chart', await cleared());
await setVal(`${X} [data-rep=xn] [name=den]`, '2026-12-13'); await idle();
ok('valid again: chart back', !(await ev(`document.querySelector('${X} .bc-chart').hidden`)));
// stale answers are dropped: Sổ filter changed while the Tất cả answer is still on its way
await setVal(`${X} [data-rep=xn] [name=nhom]`, 'so'); await idle();
ok('Gom theo Sổ (xn): p_nhom so, sổ names, bars', (await last('bc_xuat_theo_ngay')).args.p_nhom === 'so' && JSON.stringify(await heads()) === '["Sổ","Số phiếu","Số dòng","Số lượng","KL (kg)"]' && (await cellText(0, 'Sổ')) === 'Gia công ngoài' && (await hb()).length === 1);
await ev(`cfg.delay=q=>q.t.startsWith('rpc:bc_')&&q.args.p_loai==null?500:0`);
await setVal('#bc-loai', ''); await setVal('#bc-loai', 'GCN'); await idle();
ok('Sổ filter changed during a slow load: the older (Tất cả) answer is dropped', (await nrows()) === 1 && (await cellText(0, 'Sổ')) === 'Gia công ngoài' && (await hb()).length === 1, await nrows());
await setVal('#bc-loai', ''); await setVal(`${X} [data-rep=xn] [name=den]`, '2026-11-01'); await idle();
ok('a bad filter during a slow load: the late answer does not come back', await cleared() && /Từ ngày phải trước/.test(await status()));
await ev(`cfg.delay=null`);
await setVal(`${X} [data-rep=xn] [name=den]`, '2026-12-13'); await idle();
ok('Tất cả xn/so: 3 sổ', (await nrows()) === 3 && JSON.stringify((await hb()).map(r => r.lab)) === '["Gia công ngoài","Xuất công trình","Điều chuyển"]');
await shot('51-xn-so-tatca.png');
// 'ngay': a two-digit year typed is year 26, not 1926
await setVal(`${X} [data-rep=xn] [name=nhom]`, 'ngay'); await setVal(`${X} [data-rep=xn] [name=tu]`, '0026-12-01'); await idle();
ok('ngay: year 0026 typed -> unreadable (years 1990-2100), not read as 1926', /Từ ngày không đọc được/.test(await status()) && await noScroll(), await status());
await setVal(`${X} [data-rep=xn] [name=tu]`, '2026-12-01'); await setVal(`${X} [data-rep=xn] [name=nhom]`, 'ct'); await idle();
// In phiếu of a row of another sổ (Tất cả list), with an add row being typed on Xuất kho
await click('#tab-xk'); await idle(); await click('#panel-xk [data-act=add]'); await idle();
await click('#tab-baocao'); await idle();
await pick('ph');
ok('Tất cả ph: Sổ column, the same Số PXK in two sổ', (await cellText(0, 'Số PXK')) === 'PXK-0137' && (await cellText(1, 'Số PXK')) === 'PXK-0137' && (await cellText(0, 'Sổ')) === 'GCN' && (await cellText(1, 'Sổ')) === 'XCT', [await cellText(1, 'Sổ')]);
await shot('52-ph-tatca.png');
const sổBefore = await ev(`state.loai`);
await click(`${X} tbody tr:nth-child(2) [data-act=in]`); await idle();
a = await last('phieu_xuat_kho');
const vq3 = await ev(`JSON.stringify(vlog.slice(-1)[0])`).then(JSON.parse);
ok('In phiếu prints THAT row\'s sổ (XCT) without changing the header sổ', a.args.p_loai === 'XCT' && a.args.p_so_pxk === 'PXK-0137' && JSON.stringify(vq3.find(o => o[0] === 'eq' && o[1] === 'loai')) === '["eq","loai","XCT"]' &&
  (await ev(`state.loai`)) === sổBefore && sổBefore !== 'XCT' && (await ev(`document.querySelector('.so input:checked').value`)) === sổBefore, { a: a.args, vq3, sổBefore });
await shot('53-in-phieu-xct.png');
ok('print tab says which sổ the phiếu is from', (await ev(`document.querySelector('#panel-phieu .status').textContent`)) === 'Sổ Xuất công trình.', await ev(`document.querySelector('#panel-phieu .status').textContent`));
ok('Xem phiếu again keeps that sổ; editing the key goes back to the header sổ', await (async () => {
  await click('form[data-print=phieu] [type=submit]'); await idle(); const s1 = (await last('phieu_xuat_kho')).args.p_loai;
  await ev(`(()=>{const i=document.querySelector('form[data-print=phieu] [name=key]');i.value='PXK-0137';i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await click('form[data-print=phieu] [type=submit]'); await idle();
  return s1 === 'XCT' && (await last('phieu_xuat_kho')).args.p_loai === sổBefore; })());
await click('#tab-xk'); await idle();
ok('...and the add row being typed on Xuất kho is still there', await ev(`document.querySelectorAll('#panel-xk tr.addrow').length`) === 1);
await ev(`document.querySelector('#panel-xk [data-act=cancelall]').click()`); await idle();
await click('#tab-baocao'); await idle();
// Chi tiết keeps the Sổ filter (Tất cả): CT-01 in GCN and XCT
await pick('th'); await ctLoad();
await ev(`document.querySelector('${X} tbody tr:nth-child(1) [data-act=ct]').click()`); await idle();
a = await last('bc_tinh_hinh');
await ev(`document.querySelector('${X} tbody tr:nth-child(1) [data-act=hm]').click()`); await idle();
a = await last('bc_tinh_hinh');
ok('Chi tiết keeps p_ma_ct and the Sổ filter (Tất cả sổ, one hạng mục of CT-01)', a.args.p_nhom === 'stt' && a.args.p_ma_ct === 'CT-01' && a.args.p_loai === null && !!a.args.p_hang_muc, a.args);
await sel('#bc-loai', 'XCT');
a = await last('bc_tinh_hinh');
ok('...and a Sổ change keeps the công trình', a.args.p_ma_ct === 'CT-01' && a.args.p_loai === 'XCT' && (await nrows()) === 2 && (await chip()) === 'Công trình: CT-01 ×', a.args);
await click(`${X} [data-act=unct]`); await idle();
await sel('#bc-loai', 'GCN'); await ctLoad();

// ===== phone 390x780 =====
await vp({ width: 390, height: 780, deviceScaleFactor: 1, mobile: true }); await idle();
await ev(`cfg.big=true`); await ctLoad(); await ev(`fitTable()`);
rs = await hb();
k = await kpi();
ok('phone 390x780 th/ct: no chart (the table keeps the room), KPI shown', await ev(`getComputedStyle(document.querySelector('${X} .bc-chart')).display==='none'`) && k !== null);
ok('phone: KPI strip fits its box', await ev(`(()=>{const k=document.querySelector('${X} .bc-kpi'),b=k.getBoundingClientRect();return k.scrollWidth<=k.clientWidth&&b.right<=innerWidth-8})()`), await ev(`(()=>{const k=document.querySelector('${X} .bc-kpi');return [k.scrollWidth,k.clientWidth,k.getBoundingClientRect().right]})()`));
ok('phone: KPI short amounts on one row', JSON.stringify(k.map(x => x[1])) === '["10,4Tr","10,4Tr","0","100%"]' && await ev(`(()=>{const d=[...document.querySelectorAll('${X} .bc-kpi div')].map(x=>x.getBoundingClientRect().top);return d.every(t=>Math.abs(t-d[0])<1)})()`), k);
tr = await tableRowsShown();
ok('phone 390x780 th/ct: at least 4 table rows', tr >= 4, tr);
ok('phone 390 th/ct: no outer scrollbar', await noScroll(), await ev(`[document.documentElement.scrollHeight,innerHeight]`));
await shot('40-phone-th-ct.png');
await vp({ width: 390, height: 900, deviceScaleFactor: 1, mobile: true }); await idle(); await ev(`fitTable()`);
rs = await hb();
ok('tall phone 390x900 th/ct: chart above the table, top 5, "và 46 công trình khác", no outer scroll', rs.length === 5 && (await more()) === 'và 46 công trình khác' && rs[0].lab === bigTop[0] &&
  await ev(`(()=>{const c=document.querySelector('${X} .bc-chart').getBoundingClientRect(),t=document.querySelector('${X} .table-wrap').getBoundingClientRect();return c.bottom<=t.top})()`) && await chartFits() && await noScroll(), [rs.length, await more()]);
await shot('40b-phone-tall-th-ct.png');
await vp({ width: 390, height: 780, deviceScaleFactor: 1, mobile: true }); await idle(); await ev(`fitTable()`);
await ev(`cfg.big='mixed'`); await ctLoad(); await ev(`fitTable()`);
ok('phone th/ct mixed: no outer scrollbar', await noScroll() && await chartFits());
await shot('41-phone-th-ct-mixed.png');
await thGo('CT-02', 'Kèo', true); await ev(`fitTable()`);
ok('phone th/stt (KPI + pager): no outer scrollbar', await noScroll(), await ev(`[document.documentElement.scrollHeight,innerHeight]`));
await shot('42-phone-th-stt.png');
await ev(`cfg.big=false`); await ctLoad();
await pick('xn');
for (const [g, big, n] of [['ct', true, '43-phone-xn-ct.png'], ['lhx', false, '44-phone-xn-lhx.png'], ['ngay', false, '45-phone-xn-ngay.png']]) {
  await ev(`cfg.big=${big}`); await setVal(`${X} [data-rep=xn] [name=nhom]`, g); await idle(); await ev(`fitTable()`);
  ok('phone 390 xn/' + g + ': no outer scrollbar, chart inside its box', await noScroll() && await chartFits(), await ev(`[document.documentElement.scrollHeight,innerHeight]`));
  if (big) ok('phone xn/ct 51: top 5 + "và 46 công trình khác"', (await hb()).length === 5 && (await more()) === 'và 46 công trình khác', await more());
  await shot(n);
}
await ev(`cfg.big=false`);
await pick('tm'); await idle(); await ev(`fitTable()`);
ok('phone tm: unchanged, no outer scrollbar', await noScroll());
await vp({ width: 1366, height: 768, deviceScaleFactor: 1, mobile: false }); await idle();
await pick('tm'); await idle();
ok('1366 tm: no outer scrollbar', await noScroll());
// ===== viewports: every report, no outer scrollbar; Tình hình keeps enough table rows =====
await click('#tab-baocao'); await idle();
const views = [['th', 'nhom', 'ct'], ['th', 'nhom', 'hm'], ['th', 'nhom', 'stt'], ['xn', 'nhom', 'ct'], ['xn', 'nhom', 'lhx'], ['xn', 'nhom', 'ngay'], ['xn', 'nhom', 'so'], ['ph'], ['tm']];
for (const [w, h, mobile, minCt] of [[1366, 768, false, 6], [1366, 657, false, 5], [1280, 609, false, 4.9], [390, 780, true, 4], [360, 640, true, 2.3]]) {
  await vp({ width: w, height: h, deviceScaleFactor: 1, mobile }); await idle();
  await ev(`cfg.big=true`);
  const bad = [];
  for (const [rep, f, v] of views) {
    await pick(rep); if (rep === 'th') await (v === 'stt' ? thGo('CT-02', 'Kèo', true) : v === 'hm' ? thGo('CT-02') : thGo()); else if (f) { await setVal(`${X} [data-rep=${rep}] [name=${f}]`, v); } await idle(); await ev(`fitTable()`);
    if (!(await noScroll())) bad.push(rep + '/' + (v || '') + ' ' + JSON.stringify(await ev(`[document.documentElement.scrollWidth,document.documentElement.scrollHeight]`)));
    if (!(await chartFits())) bad.push(rep + '/' + (v || '') + ' chart content outside its box');
    if (rep === 'th' && v === 'ct') {
      const n = await tableRowsShown();
      if (n < minCt) bad.push(`th/ct only ${n.toFixed(1)} rows (want ${minCt})`);
      await shot(`60-${w}x${h}-th-ct.png`);
    }
    if (rep === 'xn' && v === 'ct' && h < 700) await shot(`61-${w}x${h}-xn-ct.png`);
  }
  ok(`${w}x${h}: no outer scrollbar in any report view, Tình hình/Công trình rows >= ${minCt}`, !bad.length, bad);
  await ev(`cfg.big=false`); await pick('th'); await thGo();
  await setQ('Kho 10');
  ok(`${w}x${h}: KPI with "vượt" fits its box`, await ev(`(()=>{const k=document.querySelector('${X} .bc-kpi'),b=k.getBoundingClientRect();return k.scrollWidth<=k.clientWidth+1&&b.right<=innerWidth})()`) && await noScroll(),
    await ev(`(()=>{const k=document.querySelector('${X} .bc-kpi');return [k.scrollWidth,k.clientWidth,k.getBoundingClientRect().right,innerWidth]})()`));
  if (w === 360) await shot('62-360x640-kpi-vuot.png');
  await setQ('');
}
await vp({ width: 1366, height: 768, deviceScaleFactor: 1, mobile: false }); await idle();
ok('no console errors', app.errors().length === 0, app.logs);
await done();
