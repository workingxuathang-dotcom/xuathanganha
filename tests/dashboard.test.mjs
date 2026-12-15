// Báo cáo > Tổng quan (dashboard) with a fake db and the REAL Chart.js 4.5.1 from the CDN (SRI checked by the browser),
// then the same with Chart.js blocked. Chart checks read the live Chart.instances (configs, datasets, colours). (was harness11)
import { openApp, ok, done } from './cdp.mjs';

// ---------- the data (also the expectations) ----------
const CUR = 2026, PRV = CUR - 1, PRV_DEN = '2025-12-14', VS = ' so với cùng kỳ ' + PRV, // N is this year: compared with the same period of N-1
  SOS = ['XCT', 'DC', 'GCN'];
const K = a => a.map(v => v * 1000 + (v ? 0.25 : 0));
const MON = { XCT: K([0, 0, 120, 340, 260, 410, 380, 520, 610, 700, 880, 950]), DC: K([50, 60, 0, 80, 90, 40, 30, 20, 60, 70, 80, 90]), GCN: K([300, 280, 260, 310, 400, 420, 380, 360, 390, 410, 450, 500]) };
const MONP = { XCT: K([100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100]), DC: K([90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90]), GCN: K([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) };
const PHN = { XCT: 812, DC: 301, GCN: 1025 }, PHP = { XCT: 700, DC: 350, GCN: 0 };
const TH = Array.from({ length: 18 }, (_, i) => { const l = 100000 * (18 - i) + 0.5, x = i % 4 ? Math.round(l * 0.8 * 100) / 100 : l;
  return { loai: SOS[i % 3], ma_ct: 'CT-' + String(i + 1).padStart(3, '0'), ten_ct: 'Công trình ' + (i + 1), so_dong: 10 + i, kl_lenh: l, kl_xuat: x }; });
TH.push({ loai: 'XCT', ma_ct: 'CT-003', ten_ct: 'Công trình 3', so_dong: 2, kl_lenh: 5000, kl_xuat: 5000 }); // CT-003 in GCN and XCT
TH.push({ loai: 'DC', ma_ct: 'CT-099', ten_ct: 'Chưa có lệnh', so_dong: 1, kl_lenh: 0, kl_xuat: 0 }); // no order: % —
const CTN = Array.from({ length: 16 }, (_, i) => ({ loai: SOS[i % 3], nhom: 'CT-' + String(i + 1).padStart(3, '0'), ten: 'Công trình ' + (i + 1), kl: 40000 * (17 - i) + 0.5 }));
const LHX = [['XCT', 'XUẤT CÔNG TRÌNH', 900000], ['XCT', 'XUẤT BẢO HÀNH', 120000], ['XCT', 'XUẤT MẪU', 80000], ['XCT', 'XUẤT SỬA CHỮA', 60000], ['XCT', 'XUẤT KHÁC 1', 40000],
  ['DC', 'XUẤT ĐIỀU CHUYỂN', 500000], ['DC', 'ĐIỀU CHUYỂN NỘI BỘ', 70000], ['DC', 'TRẢ KHO', 30000],
  ['GCN', 'XUẤT GIA CÔNG NGOÀI', 700000], ['GCN', 'GIA CÔNG LẠI', 50000], ['GCN', 'XUẤT HỦY', 20000], ['GCN', 'XUẤT KHÁC 2', 10000]];
const S = a => a.reduce((t, v) => t + v, 0);
const NF = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }), PCT = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1 });
const CHG = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const NAME = { XCT: 'Xuất công trình', DC: 'Điều chuyển', GCN: 'Gia công ngoài' }, HUE = { XCT: '#2f6db0', DC: '#b8620f', GCN: '#1a8a6e' };
const DATA = { SOS, CUR, MON, MONP, PHN, PHP, TH, CTN, LHX };

const INIT = `window.rpcLog=[];window.cfg={delay:null,prev:false,err:false};sessionStorage.removeItem('bc');
const D=${JSON.stringify(DATA)}, S=a=>a.reduce((t,v)=>t+v,0);
window.handle=function(q){ if(!q.t.startsWith('rpc:'))return{data:[],error:null,count:0};
  const a=q.args||{},f=q.t.slice(4),r=q.ops.find(o=>o[0]==='range');rpcLog.push({f,args:JSON.parse(JSON.stringify(a))});
  if(cfg.err)return{data:null,error:{message:'boom'}};
  const sos=a.p_loai==null?D.SOS:[a.p_loai];let all=[];
  if(f==='bc_tinh_hinh'){const s=D.TH.filter(x=>sos.includes(x.loai)&&(a.p_ma_ct==null||x.ma_ct===a.p_ma_ct));
    const agg=rs=>({so_dong:S(rs.map(x=>x.so_dong)),kl_lenh:String(S(rs.map(x=>x.kl_lenh))),kl_xuat:String(S(rs.map(x=>x.kl_xuat))),kl_con:String(S(rs.map(x=>x.kl_lenh-x.kl_xuat)))});
    if(a.p_nhom==='tong')all=[{loai:null,ma_ct:null,ten_ct:null,...agg(s)}];
    else if(a.p_nhom==='ct'){const g={};s.forEach(x=>(g[x.ma_ct]=g[x.ma_ct]||[]).push(x));all=Object.keys(g).sort().map(k=>({loai:[...new Set(g[k].map(x=>x.loai))].sort().join(', '),ma_ct:k,ten_ct:g[k][0].ten_ct,hang_muc:null,ma_stt:null,...agg(g[k])}));}
    else all=s.map(x=>({loai:x.loai,ma_ct:x.ma_ct,ten_ct:x.ten_ct,hang_muc:'H',ma_stt:'T-'+x.ma_ct,ten_mat_hang:'M',quy_cach:'Q',dvt:'Tấm',sl_lenh:'1',sl_bg:'1',sl_xuat:'1',sl_con:'0',...agg([x]),so_dong:1}));}
  else if(f==='bc_theo_thang'){const M=a.p_nam===D.CUR?D.MON:a.p_nam===D.CUR-1&&cfg.prev?D.MONP:null;
    all=Array.from({length:12},(_,i)=>{const kl=M?S(sos.map(s=>M[s][i])):0;return{thang:i+1,so_phieu:kl?3:0,so_dong:kl?9:0,sl:String(kl/100),kl:String(kl)}});}
  else if(f==='bc_xuat_theo_ngay'){const y=+String(a.p_tu).slice(0,4),M=y===D.CUR?D.MON:y===D.CUR-1&&cfg.prev?D.MONP:null,P=y===D.CUR?D.PHN:y===D.CUR-1&&cfg.prev?D.PHP:null;
    if(a.p_nhom==='so')all=M?sos.map(s=>({nhom:s,ten:null,so_phieu:P[s],so_dong:5,sl:'10',kl:String(S(M[s]))})).filter(x=>+x.kl>0||x.so_phieu>0):[];
    else if(a.p_nhom==='ct')all=y===D.CUR?D.CTN.filter(x=>sos.includes(x.loai)).map(x=>({nhom:x.nhom,ten:x.ten,so_phieu:2,so_dong:4,sl:'8',kl:String(x.kl)})).sort((p,q)=>q.kl-p.kl):[];
    else if(a.p_nhom==='lhx'){const g={};if(y===D.CUR)D.LHX.filter(x=>sos.includes(x[0])).forEach(([s,n,k])=>{g[n]=(g[n]||0)+k});all=Object.keys(g).map(n=>({nhom:n,ten:null,so_phieu:1,so_dong:1,sl:'1',kl:String(g[n])})).sort((p,q)=>q.kl-p.kl);}
    else all=[];}
  else if(f==='bc_phieu')all=[];
  all=JSON.parse(JSON.stringify(all));return{data:r?all.slice(r[1],r[2]+1):all,error:null,count:q.opts&&q.opts.count?all.length:null};};
`;

const X = '#panel-baocao', DSH = X + ' .dash';
const setVal = (sel, v) => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
const kpis = () => ev(`[...document.querySelectorAll('${DSH} .kcard')].map(c=>({dt:c.querySelector('dt').textContent,kv:c.querySelector('.kv').textContent,sub:c.querySelector('.sub,.chg').textContent,cls:c.querySelector('.sub,.chg').className}))`);
const charts = () => ev(`typeof Chart==='undefined'?null:Object.values(Chart.instances).map(c=>({id:c.canvas.id,type:c.config.type,labels:c.data.labels,
  ds:c.data.datasets.map(d=>({label:d.label,type:d.type||null,data:d.data,bg:d.backgroundColor})),stacked:!!c.options.scales?.y?.stacked,legend:c.options.plugins?.legend?.display!==false,
  role:c.canvas.getAttribute('role'),aria:c.canvas.getAttribute('aria-label'),h:Math.round(c.canvas.parentElement.getBoundingClientRect().height)}))`);
const byId = (cs, i) => cs && cs.find(c => c.id === i);
const sinceLog = n => ev(`rpcLog.slice(${n})`);
const nLog = () => ev(`rpcLog.length`);
const status = () => ev(`document.querySelector('${X} .status').textContent`);
const near = (a, b) => Math.abs(a - b) < 0.01;

const app = await openApp({ fake: INIT });
const { ev, send, click, mouse, copy, idle, shot, vp, noScroll } = app;

ok('Chart.js 4.5.1 loaded (the vendored copy, served for the CDN URL) with its SRI hash', await ev(`typeof Chart==='function'&&Chart.version==='4.5.1'&&document.querySelector('script[src*="chart.umd"]').integrity==='sha384-jb8JQMbMoBUzgWatfe6COACi2ljcDdZQ2OxczGA3bGNeWe+6DChMTBJemed7ZnvJ'`));
let n0 = await nLog();
await click('#tab-baocao'); await idle();
ok('Tổng quan is the first report and the default; the dashboard is shown, the report body hidden', await ev(`(()=>{const r=[...document.querySelectorAll('${X} input[name=bc]')];return r[0].value==='dash'&&r[0].checked&&r[0].nextElementSibling.textContent==='Tổng quan'&&!document.querySelector('${DSH}').hidden&&document.querySelector('${X} .bc-body').hidden&&!document.querySelector('${X} .toolbar[data-rep=dash]').hidden})()`));
ok('filter row: the shared Sổ select first, then Năm (this year) with ‹ ›', await ev(`(()=>{const t=document.querySelector('${X} .toolbar[data-rep=dash]');return t.firstElementChild.querySelector('#bc-loai')&&t.querySelector('[name=nam]').value==='${CUR}'&&t.querySelectorAll('[data-act=yr]').length===2&&getComputedStyle(document.querySelector('.topbar .so')).display==='none'})()`));
// ----- RPC args, Tất cả -----
const sig = l => l.map(x => x.f + ' ' + JSON.stringify(Object.fromEntries(Object.entries(x.args).filter(([k]) => ['p_loai', 'p_nhom', 'p_nam', 'p_tu', 'p_den', 'p_ma_ct'].includes(k)))))
  .sort();
const want = (loai, months) => [
  ...['tong', 'ct'].map(n => 'bc_tinh_hinh ' + JSON.stringify({ p_loai: loai, p_nhom: n, p_ma_ct: null })),
  ...months.map(s => 'bc_theo_thang ' + JSON.stringify({ p_loai: s, p_nam: CUR })), 'bc_theo_thang ' + JSON.stringify({ p_loai: loai, p_nam: PRV }),
  ...[[CUR, 'so'], [PRV, 'so'], [CUR, 'ct'], [CUR, 'lhx']].map(([y, n]) => 'bc_xuat_theo_ngay ' + JSON.stringify({ p_loai: loai, p_tu: y + '-01-01', p_den: y === PRV ? PRV_DEN : y + '-12-31', p_nhom: n }))].sort();
let got = sig(await sinceLog(n0));
ok('Tất cả: one parallel set of calls, p_loai null; months per sổ (XCT, DC, GCN) for year N, the total for N-1', JSON.stringify(got) === JSON.stringify(want(null, SOS)), got);
// ----- KPIs, Tất cả, last year empty -----
const L = S(TH.map(x => x.kl_lenh)), Xu = S(TH.map(x => x.kl_xuat)), klN = S(SOS.map(s => S(MON[s]))), phN = S(SOS.map(s => PHN[s]));
let k = await kpis();
ok('KPI cards: Tổng KL lệnh, KL đã xuất + % đã xuất, KL xuất năm N, Số phiếu năm N (real text)', JSON.stringify(k.map(x => [x.dt, x.kv])) === JSON.stringify([['Tổng KL lệnh', NF.format(L)], ['KL đã xuất', NF.format(Xu)], ['KL xuất năm ' + CUR, NF.format(klN)], ['Số phiếu xuất năm ' + CUR, NF.format(phN)]]) &&
  k[1].sub === PCT.format(Math.min(Xu / L, .999)) + ' đã xuất' && await ev(`document.querySelector('${DSH} .dash-kpis').tagName==='DL'&&!document.querySelector('${DSH}').closest('[aria-hidden]')`), k);
ok('last year empty: change lines say "— (năm N-1: 0)", no Infinity / NaN, no colour', k[2].sub === '— (cùng kỳ ' + PRV + ': 0)' && k[3].sub === '— (cùng kỳ ' + PRV + ': 0)' && k[2].cls === 'chg' && !/Infinity|NaN/.test(JSON.stringify(k)), [k[2], k[3]]);
// ----- charts, Tất cả -----
let cs = await charts();
const thang = byId(cs, 'dc-thang'), so = byId(cs, 'dc-so'), ctc = byId(cs, 'dc-ct'), lh = byId(cs, 'dc-lhx');
ok('4 charts, each canvas role=img with a summary', cs.length === 4 && cs.every(c => c.role === 'img' && c.aria.length > 30), cs.map(c => [c.id, c.aria]));
ok('months: stacked bars, 3 series = the 3 sổ in their colours, legend on, no last-year line (it is empty)', thang.type === 'bar' && thang.stacked && thang.ds.length === 3 && thang.legend &&
  JSON.stringify(thang.ds.map(d => [d.label, d.bg])) === JSON.stringify(SOS.map(s => [NAME[s], HUE[s]])) && SOS.every((s, i) => JSON.stringify(thang.ds[i].data) === JSON.stringify(MON[s])) &&
  JSON.stringify(thang.labels) === JSON.stringify(Array.from({ length: 12 }, (_, i) => 'T' + (i + 1))), thang.ds.map(d => d.label));
ok('months summary names the peak month (T12)', /Cao nhất tháng 12: /.test(thang.aria) && thang.aria.includes(NF.format(klN)), thang.aria);
const soKl = SOS.map(s => S(MON[s]));
ok('doughnut: KL năm N by sổ, slices = the 3 sổ with their share, sổ colours', so.type === 'doughnut' && JSON.stringify(so.ds[0].data) === JSON.stringify(soKl) && JSON.stringify(so.ds[0].bg) === JSON.stringify(SOS.map(s => HUE[s])) &&
  JSON.stringify(so.labels) === JSON.stringify(SOS.map((s, i) => NAME[s] + ' ' + PCT.format(soKl[i] / klN))), so.labels);
const ctSorted = CTN.slice().sort((a, b) => b.kl - a.kl);
ok('top 10 công trình by KL năm N (horizontal), "và 6 công trình khác" noted', ctc.type === 'bar' && JSON.stringify(ctc.labels) === JSON.stringify(ctSorted.slice(0, 10).map(x => x.nhom)) &&
  JSON.stringify(ctc.ds[0].data) === JSON.stringify(ctSorted.slice(0, 10).map(x => x.kl)) && ctc.ds[0].bg.every(c => c === '#3d4b59') &&
  (await ev(`document.getElementById('dc-ct').closest('figure').querySelector('.note').textContent`)) === 'và 6 công trình khác', ctc.labels);
const lx = LHX.slice().sort((a, b) => b[2] - a[2]);
ok('loại hình xuất: top 8 + "Khác" (sum of the other 4, grey)', JSON.stringify(lh.labels) === JSON.stringify([...lx.slice(0, 8).map(x => x[1]), 'Khác']) && near(lh.ds[0].data[8], S(lx.slice(8).map(x => x[2]))) &&
  lh.ds[0].bg[8] === '#9aa5b0' && lh.ds[0].bg[0] === '#3d4b59', lh.labels);
ok('chart heights: fixed containers (220px, 270px)', thang.h === 220 && so.h === 220 && ctc.h === 270 && lh.h === 270, cs.map(c => c.h));
ok('1366x768: KPI row + the primary chart visible without scrolling; no outer scrollbar', await ev(`(()=>{const d=document.querySelector('${DSH}').getBoundingClientRect(),f=document.getElementById('dc-thang').closest('figure').getBoundingClientRect();return f.bottom<=d.bottom&&f.top>=d.top})()`) && await noScroll());
await shot('70-dash-1366x768.png');
// ----- table -----
const tbl = () => ev(`(()=>{const t=document.querySelector('${DSH} table');return {head:[...t.querySelectorAll('thead th')].map(h=>[h.textContent,h.getAttribute('aria-sort')]),
  rows:[...t.querySelectorAll('tbody tr')].map(tr=>[...tr.cells].slice(1).map(td=>td.textContent))}})()`);
let T = await tbl();
const cts = [...new Set(TH.map(x => x.ma_ct))];
ok('table: Sổ, Mã CT, Tên CT, Số mã STT, KL lệnh, KL đã xuất, KL còn lại, % đã xuất; one row per công trình; KL lệnh ▼ by default', JSON.stringify(T.head.map(h => h[0])) === JSON.stringify(['Thao tác', 'Sổ', 'Mã CT', 'Tên CT', 'Số mã STT', 'KL lệnh ▼', 'KL đã xuất', 'KL còn lại', '% đã xuất']) &&
  T.rows.length === cts.length && T.head[5][1] === 'descending' && T.head.filter(h => h[1]).length === 1 && T.rows[0][1] === 'CT-001', T.head);
ok('CT-003 in two sổ: "GCN, XCT"; no order: % "—"', T.rows.find(r => r[1] === 'CT-003')[0] === 'GCN, XCT' && T.rows.find(r => r[1] === 'CT-099')[7] === '—');
await click(`${DSH} [data-sort=ma_ct]`); await idle();
T = await tbl();
ok('click Mã CT: ascending ▲, aria-sort ascending, focus stays on the header button', T.head[2][0] === 'Mã CT ▲' && T.head[2][1] === 'ascending' && T.head[5][1] === null && JSON.stringify(T.rows.map(r => r[1])) === JSON.stringify(cts.slice().sort()) &&
  await ev(`document.activeElement.dataset.sort==='ma_ct'`), T.head);
await click(`${DSH} [data-sort=ma_ct]`); await idle();
T = await tbl();
ok('click again: descending ▼', T.head[2][1] === 'descending' && T.rows[0][1] === cts.slice().sort().pop());
await click(`${DSH} [data-sort=pct]`); await idle();
T = await tbl();
const pcts = await ev(`bc.rows.map(r=>r.pct)`);
ok('click % đã xuất: largest first, empty last', T.head[8][1] === 'descending' && pcts.slice(0, -1).every((v, i) => v >= pcts[i + 1] || pcts[i + 1] == null) && pcts[pcts.length - 1] === null, pcts);
// block copy: raw values in the order shown
await click(`${DSH} [data-sort=kl_lenh]`); await idle();
const cell = (r, c) => ev(`(()=>{const td=document.querySelectorAll('${DSH} tbody tr')[${r}].cells[${c}];td.scrollIntoView({block:'nearest'});const b=td.getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()`);
let p1 = await cell(0, 1), p2 = await cell(1, 5);
await mouse('mousePressed', p1); await mouse('mouseMoved', p2); await mouse('mouseReleased', p2);
const cp = await copy();
const r0 = TH[0], r1 = TH[1];
ok('block copy in the dashboard table: raw values (sổ code, numbers unformatted)', cp === `${r0.loai}\t${r0.ma_ct}\t${r0.ten_ct}\t${r0.so_dong}\t${r0.kl_lenh}\r\n${r1.loai}\t${r1.ma_ct}\t${r1.ten_ct}\t${r1.so_dong}\t${r1.kl_lenh}`, cp);
ok('footer: "Số liệu lúc HH:MM dd/mm/yyyy" and Tải lại', /^Số liệu lúc \d\d:\d\d 14\/12\/2026\./.test(await ev(`document.querySelector('${DSH} .dash-foot span').textContent`)) && await ev(`!!document.querySelector('${DSH} .dash-foot [data-act=reload]')`));
await ev(`document.querySelector('${DSH}').scrollTop=1e6`); await idle();
await shot('71-dash-1366x768-bottom.png');
await ev(`document.querySelector('${DSH}').scrollTop=0`);
// ----- no leaked charts after 5 reloads -----
for (let i = 0; i < 5; i++) { await click(`${DSH} [data-act=reload]`); await idle(); }
ok('5 x Tải lại: still exactly 4 Chart instances', (await ev(`Object.keys(Chart.instances).length`)) === 4 && (await ev(`dash.charts.length`)) === 4, await ev(`Object.keys(Chart.instances).length`));
// ----- last year with data: change lines and the dashed line -----
await ev(`cfg.prev=true`); await click(`${DSH} [data-act=reload]`); await idle();
k = await kpis(); cs = await charts();
const klP = S(SOS.map(s => S(MONP[s]))), phP = S(SOS.map(s => PHP[s]));
ok('change vs N-1: ▲ and sign, green class (KL and Số phiếu up)', k[2].sub === '▲ ' + CHG.format(klN / klP - 1) + VS && k[2].cls === 'chg up' && k[3].sub === '▲ ' + CHG.format(phN / phP - 1) + VS &&
  await ev(`document.querySelector('${DSH} .kcard:nth-child(3) .chg span').getAttribute('aria-hidden')==='true'`), [k[2], k[3]]);
const line = byId(cs, 'dc-thang').ds.find(d => d.type === 'line');
ok('months: dashed slate line for the whole of N-1 when it has data', line && line.label === 'Cả năm ' + PRV && JSON.stringify(line.data) === JSON.stringify(MONP.XCT.map((v, i) => v + MONP.DC[i] + MONP.GCN[i])) && line.bg === '#3d4b59', line && line.label);
// ----- one sổ -----
n0 = await nLog();
await setVal('#bc-loai', 'DC'); await idle();
got = sig(await sinceLog(n0));
ok('one sổ (DC): every call p_loai DC, months for N and N-1 only', JSON.stringify(got) === JSON.stringify(want('DC', ['DC'])), got);
k = await kpis(); cs = await charts();
ok('DC: Số phiếu down: ▼ and "-" sign, red class', k[3].sub === '▼ ' + CHG.format(PHN.DC / PHP.DC - 1) + VS && k[3].cls === 'chg down' && k[2].kv === NF.format(S(MON.DC)), k);
const th1 = byId(cs, 'dc-thang');
ok('DC: months = 1 series in the DC colour, no legend; no doughnut (3 charts)', cs.length === 3 && th1.ds.filter(d => d.type !== 'line').length === 1 && th1.ds[0].label === 'Điều chuyển' && th1.ds[0].bg === HUE.DC && !byId(cs, 'dc-so') &&
  byId(cs, 'dc-ct').ds[0].bg.every(c => c === HUE.DC), cs.map(c => c.id));
ok('DC: page colour is the DC sổ colour', (await ev(`getComputedStyle(document.body).getPropertyValue('--so').trim()`)) === '#8a4a06');
await shot('72-dash-dc.png');
// ----- stale answer dropped: Tất cả (slow) then GCN (fast) -----
await ev(`cfg.prev=false;cfg.delay=q=>q.t==='rpc:bc_theo_thang'&&q.args.p_loai==='XCT'?700:0`);
await setVal('#bc-loai', ''); await setVal('#bc-loai', 'GCN'); await idle();
k = await kpis(); cs = await charts();
ok('fast Sổ change: the slower Tất cả answer is dropped, GCN stays', k[2].kv === NF.format(S(MON.GCN)) && byId(cs, 'dc-thang').ds.length === 1 && byId(cs, 'dc-thang').ds[0].label === 'Gia công ngoài' &&
  (await status()) === 'Tổng quan năm ' + CUR + ', sổ Gia công ngoài.' && (await ev(`Object.keys(Chart.instances).length`)) === 3, [k[2].kv, await status()]);
await ev(`cfg.delay=null`);
// ----- year stepper -----
n0 = await nLog();
await click(`${X} .toolbar[data-rep=dash] [data-act=yr][data-d="-1"]`); await idle();
got = await sinceLog(n0);
ok('‹: year N-1 asked, its N-1 too; empty year -> message, no charts', got.some(x => x.f === 'bc_theo_thang' && x.args.p_nam === PRV) && got.some(x => x.f === 'bc_theo_thang' && x.args.p_nam === PRV - 1) &&
  /chưa có dòng xuất kho nào/.test(await ev(`document.querySelector('${DSH} .dash-msg').textContent`)) && (await ev(`Object.keys(Chart.instances).length`)) === 0 && (await kpis()).length === 4);
await click(`${X} .toolbar[data-rep=dash] [data-act=yr][data-d="1"]`); await idle();
await setVal(`${X} .toolbar[data-rep=dash] [name=nam]`, '20'); await idle();
ok('bad year: message, dashboard cleared, no charts left', /Năm không hợp lệ/.test(await status()) && (await ev(`document.querySelector('${DSH}').innerHTML`)) === '' && (await ev(`Object.keys(Chart.instances).length`)) === 0);
await setVal(`${X} .toolbar[data-rep=dash] [name=nam]`, String(CUR)); await idle();
// ----- error -----
await ev(`cfg.err=true`); await click(`${DSH} [data-act=reload]`); await idle();
ok('server error: Vietnamese message, dashboard cleared', /Lỗi máy chủ: boom/.test(await status()) && (await ev(`document.querySelector('${DSH}').innerHTML`)) === '' && (await ev(`Object.keys(Chart.instances).length`)) === 0, await status());
await ev(`cfg.err=false`); await setVal('#bc-loai', ''); await idle();
// ----- Chi tiết: Tình hình drilled to that Mã CT, same Sổ filter -----
await setVal('#bc-loai', 'GCN'); await idle();
const first = await ev(`bc.rows[0].ma_ct`);
n0 = await nLog();
await click(`${DSH} tbody tr:nth-child(1) [data-act=ct]`); await idle();
const th = (await sinceLog(n0)).filter(x => x.f === 'bc_tinh_hinh' && x.args.p_nhom === 'stt').pop();
ok('Chi tiết: Tình hình opens, Chi tiết Mã STT of exactly that Mã CT, Sổ filter kept; dashboard charts gone', th && th.args.p_ma_ct === first && th.args.p_loai === 'GCN' &&
  await ev(`bc.rep==='th'&&document.querySelector('${X} input[name=bc][value=th]').checked&&document.querySelector('${X} [data-rep=th] [name=nhom]').value==='stt'&&document.querySelector('${DSH}').hidden&&!document.querySelector('${X} .bc-body').hidden&&Object.keys(Chart.instances).length===0`) &&
  (await ev(`document.querySelector('${X} [data-act=unct]').textContent`)) === 'Công trình: ' + first + ' ×', th && th.args);
await click(`${X} input[name=bc][value=dash]`); await idle();
ok('back to Tổng quan: drawn again (3 charts for GCN)', (await ev(`Object.keys(Chart.instances).length`)) === 3);
await setVal('#bc-loai', ''); await idle();
// ----- viewports -----
for (const [w, h, mob] of [[1366, 657, false], [1280, 609, false], [390, 780, true], [360, 640, true], [1366, 768, false]]) {
  await vp(w, h, mob); await idle(); await ev(`fitTable()`); await idle();
  const top = h >= 650 && !mob ? await ev(`(()=>{const d=document.querySelector('${DSH}').getBoundingClientRect(),f=document.getElementById('dc-thang').closest('figure').getBoundingClientRect(),k=document.querySelector('${DSH} .dash-kpis').getBoundingClientRect();return f.bottom<=d.bottom&&k.top>=d.top})()`) : true;
  const two = mob ? await ev(`(()=>{const t=[...document.querySelectorAll('${DSH} .kcard')].map(c=>Math.round(c.getBoundingClientRect().top));return t[0]===t[1]&&t[2]===t[3]&&t[2]>t[0]})()`) : true;
  const ch = mob ? (await charts()).every(c => c.h === 220) : true;
  ok(`${w}x${h}: no outer scrollbar` + (h >= 650 && !mob ? '; KPI row + primary chart visible without scrolling' : '') + (mob ? '; KPIs 2x2, charts 220px' : ''), await noScroll() && top && two && ch,
    await ev(`[document.documentElement.scrollWidth,document.documentElement.scrollHeight,innerWidth,innerHeight]`));
  await shot(`73-dash-${w}x${h}.png`);
  if (mob) { await ev(`document.querySelector('${DSH}').scrollTop=520`); await idle(); await shot(`73-dash-${w}x${h}-scrolled.png`); await ev(`document.querySelector('${DSH}').scrollTop=0`); }
}
ok('no console errors (CDN online)', app.errors().length === 0, app.logs);

// ----- Chart.js missing (CDN blocked): message; KPIs, table and the other reports still work -----
await app.block(['*chart.umd*']); // the request for chart.umd fails
await app.load();
await click('#tab-baocao'); await idle();
ok('CDN blocked: Chart undefined, Vietnamese message instead of charts', (await ev(`typeof Chart`)) === 'undefined' &&
  /Không tải được thư viện vẽ biểu đồ \(Chart\.js\)/.test(await ev(`document.querySelector('${DSH} .dash-msg').textContent`)) && (await ev(`document.querySelectorAll('${DSH} canvas').length`)) === 0);
ok('...KPIs and the table still there', (await kpis()).length === 4 && (await kpis())[0].kv === NF.format(L) && (await ev(`document.querySelectorAll('${DSH} tbody tr[data-r]').length`)) === cts.length);
await shot('74-dash-no-chartjs.png');
await click(`${X} input[name=bc][value=th]`); await idle();
ok('...and the other reports do not need Chart.js', (await ev(`document.querySelectorAll('${X} .bc-body tbody tr[data-r]').length`)) > 0 && !(await ev(`document.querySelector('${X} .status').classList.contains('error')`)));
ok('no console errors (apart from the blocked chart.umd file itself)', app.errors(/favicon|chart\.umd/).length === 0, app.logs);
ok('...the chart.umd request was failed, not served', app.netFails.some(f => /chart\.umd/.test(f)) && !app.served.at(-1).startsWith('chart'), [app.netFails, app.served]);

// ----- the SRI check really runs on the served files: a changed Chart.js body is refused -----
await app.block(); app.tamper = 'chart.umd.min.js';
await app.load();
ok('tampered chart.umd.min.js: served, refused by the browser (integrity), Chart undefined', app.served.includes('chart.umd.min.js (tampered)') && (await ev(`typeof Chart`)) === 'undefined' &&
  app.bootLogs.some(l => /integrity/i.test(l) && /chart\.umd/.test(l)), [app.served, app.bootLogs]);
app.tamper = null; await app.load();
ok('...the untouched copy loads again (Chart 4.5.1)', (await ev(`typeof Chart==='function'&&Chart.version`)) === '4.5.1');

// ----- a boot failure says what went wrong (supabase-js missing -> the app's notice, the failed request) -----
await app.block(['*supabase.js*']);
const bootErr = await app.load().then(() => null, e => e.message);
ok('boot failure: clear error naming the notice and the failed supabase.js request, tried twice', !!bootErr && /did not boot/.test(bootErr) && /attempt 2/.test(bootErr) &&
  /Không tải được thư viện Supabase/.test(bootErr) && /supabase\.js/.test(bootErr), bootErr);
await app.block(); await app.load();
ok('...and it boots again once the file is served', await ev(`!document.getElementById('login').hidden||!document.getElementById('app').hidden`));
await done();
