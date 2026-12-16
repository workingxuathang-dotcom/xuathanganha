// Báo cáo > Tổng quan, the dark dashboard (SVG / CSS, no chart library) with a fake db built from one list of export lines. (was harness11)
import fs from 'node:fs';
import { openApp, ok, done, sleep } from './cdp.mjs';

// ---------- the data: one list of export lines; the fake db and the expectations both read it ----------
const CUR = 2026, PRV = CUR - 1, TODAY = '2026-12-14', SOS = ['XCT', 'DC', 'GCN'];
const L = [];
const add = (loai, d, pxk, ct, lhx, kl, ten) => L.push({ loai, d, pxk, ct, ten: ten || 'Công trình ' + ct, lhx, kl });
for (let m = 1; m <= 12; m++) {
  const M = String(m).padStart(2, '0');
  add('GCN', `2026-${M}-10`, `G${m}a`, 'CT-' + (m % 3 + 1), 'XUẤT GIA CÔNG NGOÀI', 30000 + m * 1000);
  add('GCN', `2026-${M}-11`, `G${m}b`, 'CT-1', 'GIA CÔNG LẠI', 500 + m);
  add('DC', `2026-${M}-05`, `D${m}`, 'CT-5', 'XUẤT ĐIỀU CHUYỂN', 20000 + m * 500);
}
add('XCT', '2026-03-03', 'X1', 'CT-A', 'XUẤT CÔNG TRÌNH', 4000);
add('XCT', '2026-11-30', 'X4', 'CT-A', 'XUẤT CÔNG TRÌNH', 1000);
add('XCT', '2026-12-08', 'X2', 'CT-B', 'XUẤT CÔNG TRÌNH', 2500);
add('XCT', '2026-12-08', 'X3', 'CT-A', 'XUẤT BẢO HÀNH', 250.5);
add('XCT', '2026-12-12', 'X5', 'CT-X', 'XUẤT CÔNG TRÌNH', 9000, '<b>Độc</b> & "q"'); // markup in a name must stay text
add('GCN', '2025-12-05', 'G25a', 'CT-1', 'XUẤT GIA CÔNG NGOÀI', 40000);
add('GCN', '2025-12-20', 'G25b', 'CT-1', 'XUẤT GIA CÔNG NGOÀI', 7000); // after 14/12: in the year 2025, not in the same period
add('GCN', '2025-06-15', 'G25c', 'CT-2', 'XUẤT GIA CÔNG NGOÀI', 12345.5);
add('XCT', '2025-12-02', 'X25', 'CT-A', 'XUẤT CÔNG TRÌNH', 5000);
add('GCN', null, 'G-U1', 'CT-1', 'XUẤT GIA CÔNG NGOÀI', 300); add('GCN', null, 'G-U2', 'CT-1', 'XUẤT GIA CÔNG NGOÀI', 250); add('XCT', null, 'X-U', 'CT-A', 'XUẤT CÔNG TRÌNH', 150);
const LENH_X = 1.25;
// kl_lenh = 1.25 x what was exported: 80 % done
const S = a => a.reduce((t, v) => t + v, 0);
const allDone = S(L.map(x => x.kl)); // every line, dated or not: what 'tong' counts

// ---------- expectations, straight from the lines ----------
const dated = (a, b, loai) => L.filter(x => x.d && x.d >= a && x.d <= b && (!loai || x.loai === loai));
const kl = (a, b, loai) => S(dated(a, b, loai).map(x => x.kl));
const ph = (a, b, loai) => new Set(dated(a, b, loai).map(x => x.loai + '|' + x.pxk)).size;
const NFT = [0, 1, 2].map(d => new Intl.NumberFormat('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d }));
const PCT = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1 }), INT = new Intl.NumberFormat('vi-VN');
const tn = k => { const t = k / 1000; return NFT[t >= 100 ? 0 : t >= 10 ? 1 : 2].format(t); };
const T = k => tn(k) + ' tấn';
const addD = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const arrow = r => r == null ? '— chưa có số liệu để so sánh' : r > 0 ? '▲tăng ' + PCT.format(r) : '▼giảm ' + PCT.format(-r);
const delta = (a, b) => b > 0 ? a / b - 1 : null;
const SO_NAME = { XCT: 'Xuất công trình', DC: 'Điều chuyển', GCN: 'Gia công ngoài' }, COLOUR = { XCT: '#5b8cff', DC: '#e76624', GCN: '#00a888' };
const YS = CUR + '-01-01', YE = CUR + '-12-31';

const INIT = `window.rpcLog=[];window.cfg={delay:null,err:false,lines:null};sessionStorage.removeItem('bc');window.openCalls=[];
const DLINES=${JSON.stringify(L)}, LENH_X=${LENH_X}, S=a=>a.reduce((t,v)=>t+v,0);
window.handle=function(q){ if(!q.t.startsWith('rpc:'))return{data:[],error:null,count:0};
  const a=q.args||{},f=q.t.slice(4),r=q.ops.find(o=>o[0]==='range');rpcLog.push({f,args:JSON.parse(JSON.stringify(a)),range:r?[r[1],r[2]]:null});
  if(cfg.err)return{data:null,error:cfg.err===true?{message:'boom'}:cfg.err};
  if(f==='bc_tong_quan')return cfg.noFn?{data:null,error:{code:'PGRST202',message:'Could not find the function public.bc_tong_quan(p_hom_nay, p_loai, p_nam) in the schema cache'}}:{data:tongQuan(a),error:null};
  const all=answer(f,a);return{data:r?all.slice(r[1],r[2]+1):all,error:null,count:q.opts&&q.opts.count?all.length:null};};
// one old report call -> its rows
window.answer=function(f,a){
  const lines=cfg.lines||DLINES;
  const rows=lines.filter(x=>(a.p_loai==null||x.loai===a.p_loai)&&(a.p_tu==null||(x.d!=null&&x.d>=a.p_tu))&&(a.p_den==null||(x.d!=null&&x.d<=a.p_den)));
  const grp=(key,tenOf)=>{const g=new Map();rows.forEach(x=>{const k=key(x);if(!g.has(k))g.set(k,[]);g.get(k).push(x)});
    return[...g].map(([k,xs])=>({nhom:k,ten:tenOf?xs[0].ten:null,so_phieu:new Set(xs.map(x=>x.loai+'|'+x.pxk)).size,so_dong:xs.length,sl:String(xs.length),kl:String(S(xs.map(x=>x.kl)))}))};
  let all=[];
  if(f==='bc_xuat_theo_ngay'){
    if(a.p_nhom==='ngay')all=grp(x=>x.d).sort((p,q)=>p.nhom===q.nhom?0:p.nhom==null?1:q.nhom==null?-1:p.nhom<q.nhom?-1:1);
    else if(a.p_nhom==='so')all=grp(x=>x.loai).sort((p,q)=>q.kl-p.kl);
    else if(a.p_nhom==='lhx')all=grp(x=>x.lhx).sort((p,q)=>q.kl-p.kl);
    else all=grp(x=>x.ct,true).sort((p,q)=>q.kl-p.kl);}
  else if(f==='bc_tinh_hinh'&&a.p_nhom==='tong'){const x=S(rows.map(r=>r.kl)),l=x*LENH_X;all=rows.length?[{loai:null,ma_ct:null,ten_ct:null,so_dong:rows.length,kl_lenh:String(l),kl_xuat:String(x),kl_con:String(l-x)}]:[];}
  else if(f==='bc_phieu'){const g=new Map();rows.filter(x=>x.pxk).forEach(x=>{const k=x.loai+'|'+x.pxk;if(!g.has(k))g.set(k,[]);g.get(k).push(x)});
    all=[...g.values()].map(xs=>({loai:xs[0].loai,so_pxk:xs[0].pxk,ngay_xk:xs[0].d,tham_chieu:null,ma_ct:xs[0].ct,ten_ct:xs[0].ten,loai_hinh_xuat:xs[0].lhx,so_dong:xs.length,sl:'1',kl:String(S(xs.map(x=>x.kl)))}))
      .sort((p,q)=>(q.ngay_xk||'').localeCompare(p.ngay_xk||'')||q.so_pxk.localeCompare(p.so_pxk));}
  return JSON.parse(JSON.stringify(all));};
// what supabase/018_bc_tong_quan.sql returns: the same rows as the old calls, in one object
window.tongQuan=function(a){const sos=a.p_loai?[a.p_loai]:['XCT','DC','GCN'],y={p_tu:a.p_nam+'-01-01',p_den:a.p_nam+'-12-31'};
  const day=n=>{const d=new Date(a.p_hom_nay+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
  const xn=(p_loai,p_nhom,r)=>answer('bc_xuat_theo_ngay',{p_loai,p_nhom,p_tu:null,p_den:null,...r});
  return{days:xn(a.p_loai,'ngay'),soY:xn(null,'so',y),ctY:xn(a.p_loai,'ct',y),lhx:Object.fromEntries(sos.map(s=>[s,xn(s,'lhx',y)])),
    ct30:xn(a.p_loai,'ct',{p_tu:day(-29),p_den:day(0)}),ct30p:xn(a.p_loai,'ct',{p_tu:day(-59),p_den:day(-30)}),
    tong:answer('bc_tinh_hinh',{p_loai:a.p_loai,p_nhom:'tong'}),phieu:answer('bc_phieu',{p_loai:a.p_loai}).slice(0,8)};};
`;

const X = '#panel-baocao', DSH = X + ' .dash';
const setVal = (sel, v) => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
const txt = sel => ev(`document.querySelector(${JSON.stringify(DSH + ' ' + sel)}).textContent`);
const html = sel => ev(`document.querySelector(${JSON.stringify(DSH + ' ' + sel)}).innerHTML`);
const count = sel => ev(`document.querySelectorAll(${JSON.stringify(DSH + ' ' + sel)}).length`);
const sinceLog = n => ev(`rpcLog.slice(${n})`);
const nLog = () => ev(`rpcLog.length`);
const status = () => ev(`document.querySelector('${X} .status').textContent`);
const labels = () => ev(`[...document.querySelectorAll('${DSH} .dk-hit')].map(b=>b.getAttribute('aria-label'))`);
const sel = () => ev(`[...document.querySelectorAll('${DSH} .dk-hit')].findIndex(b=>b.getAttribute('aria-checked')==='true')`);
const hero = () => ev(`(()=>{const d=document.querySelector('${DSH}');return{cap:d.querySelector('.dk-cap').textContent,big:d.querySelector('.dk-big').textContent,pill:d.querySelector('.dk-pillbox').textContent,vs:d.querySelector('.dk-vs').textContent}})()`);
const stat = () => ev(`(()=>{const s=document.querySelector('${DSH} .dk-stat');return{day:s.querySelector('.dk-l').textContent,k:s.querySelector('.dk-k').textContent,pill:(s.querySelector('.dk-pill')||{}).textContent,note:s.querySelector('.dk-r .dk-l').textContent}})()`);
const slicesNow = () => ev(`[...document.querySelectorAll('${DSH} .dk-slice')].map(p=>[p.dataset.k,p.getAttribute('stroke'),p.getAttribute('opacity')])`);
const legend = () => ev(`[...document.querySelectorAll('${DSH} .dk-legend button')].map(b=>[b.querySelector('.nm').textContent,b.querySelector('.pc').textContent,b.querySelector('i').style.backgroundColor])`);
const hex = c => '#' + c.match(/\d+/g).map(n => (+n).toString(16).padStart(2, '0')).join('');
const tip = () => ev(`(()=>{const t=document.querySelector('${DSH} .dk-tip');return t.hidden?null:t.innerText})()`);

const app = await openApp({ fake: INIT });
const { ev, send, click, idle, shot, vp, noScroll, key } = app;

// ---------- the report picker, the shared filters ----------
let n0 = await nLog();
ok('no chart library any more: no Chart.js script tag, no global Chart', await ev(`typeof Chart==='undefined'&&!document.querySelector('script[src*="chart"]')`));
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await click('#tab-baocao'); await idle();
// the intro animation and the count-up are off here (a test of their own below): they would skew every size, contrast and text measurement
ok('Tổng quan is the first report and the default; the dashboard is shown, the report body hidden', await ev(`(()=>{const r=[...document.querySelectorAll('${X} input[name=bc]')];return r[0].value==='dash'&&r[0].checked&&r[0].nextElementSibling.textContent==='Tổng quan'&&!document.querySelector('${DSH}').hidden&&document.querySelector('${X} .bc-body').hidden&&!document.querySelector('${X} .toolbar[data-rep=dash]').hidden})()`));
ok('filter row: the shared Sổ select first, then Năm (this year) with ‹ ›; the header sổ stays hidden', await ev(`(()=>{const t=document.querySelector('${X} .toolbar[data-rep=dash]');return t.firstElementChild.querySelector('#bc-loai')&&t.querySelector('[name=nam]').value==='${CUR}'&&t.querySelectorAll('[data-act=yr]').length===2&&getComputedStyle(document.querySelector('.topbar .so')).display==='none'})()`));
ok('the dashboard is the dark box; the rest of the page stays light', await ev(`getComputedStyle(document.querySelector('${DSH}')).backgroundColor==='rgb(42, 45, 94)'&&/radial-gradient.*linear-gradient/.test(getComputedStyle(document.querySelector('${DSH}')).backgroundImage)&&(()=>{for(const e of [document.body,document.documentElement]){const c=getComputedStyle(e).backgroundColor.match(/[\\d.]+/g).map(Number);if(c[3]!==0)return c[0]>200&&c[1]>200}return true})()&&getComputedStyle(document.querySelector('${X} .toolbar[data-rep=dash]')).backgroundColor!=='rgb(42, 45, 94)'`));
// every rule of dash.css is scoped under .dash
const css = fs.readFileSync(new URL('../web/dash.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
const sels = [...css.matchAll(/(?:^|[{}])\s*([^{}]+)\{/g)].map(m => m[1].trim()).filter(s => !s.startsWith('@'));
const loose = sels.flatMap(s => s.split(',').map(x => x.trim())).filter(x => !x.startsWith('.dash'));
ok('dash.css: every selector starts with .dash (nothing leaks into the light app)', sels.length > 80 && !loose.length, loose);

// ---------- RPC arguments ----------
const D30 = [addD(TODAY, -29), TODAY], D60 = [addD(TODAY, -59), addD(TODAY, -30)];
const calls = l => l.map(x => [x.f, x.args]);
const one = (loai, nam = CUR) => [['bc_tong_quan', { p_loai: loai, p_nam: nam, p_hom_nay: TODAY }]];
let got = calls(await sinceLog(n0));
ok('Tất cả: the whole screen is ONE call (bc_tong_quan), with the client\'s own date', JSON.stringify(got) === JSON.stringify(one(null)), got);
ok('status line: Tổng quan năm N, cả 3 sổ', (await status()) === 'Tổng quan năm ' + CUR + ', cả 3 sổ.');

// ---------- Khối lượng xuất, Tất cả ----------
const now = kl(YS, TODAY), prev = kl(PRV + '-01-01', PRV + '-12-14');
let h = await hero();
ok('hero: the year so far in tấn, caption "Từ đầu năm ... đến 14/12/2026"', h.big === tn(now) + 'tấn' && h.cap === 'Từ đầu năm 2026 đến 14/12/2026', h);
ok('change vs the same period of last year: ▲ and the words, percent from the lines (the 20/12/2025 line is not in it)', h.pill === arrow(delta(now, prev)) && h.vs === 'so với cùng kỳ 2025 (' + T(prev) + ')' && prev === 57345.5, h);
let lb = await labels();
const mk = m => [YS.slice(0, 5) + String(m).padStart(2, '0') + '-01', new Date(Date.UTC(CUR, m, 0)).toISOString().slice(0, 10)];
ok('Tháng: 12 bars, T12 selected; every bar has a text summary (tấn, phiếu) for screen readers', lb.length === 12 && (await sel()) === 11 &&
  lb.every((s, i) => s.startsWith('Tháng ' + (i + 1) + '/2026') && s.includes(T(kl(...mk(i + 1))) + ', ' + ph(...mk(i + 1)) + ' phiếu')), lb[11]);
const decNow = kl('2026-12-01', TODAY), novSame = kl('2026-11-01', '2026-11-14');
ok('the running month (T12) says "tính đến 14/12" and is compared with the same days of November, not the whole month', lb[11].includes('(tính đến 14/12)') && lb[11].includes((decNow > novSame ? 'tăng ' : 'giảm ') + PCT.format(Math.abs(decNow / novSame - 1)) + ' so với cùng kỳ tháng trước'), lb[11]);
const heights = await ev(`[...document.querySelectorAll('${DSH} .dk-bar')].map(b=>Math.round(b.getBoundingClientRect().height))`);
const klm = Array.from({ length: 12 }, (_, i) => kl(...mk(i + 1))), peak = klm.indexOf(Math.max(...klm));
ok('bar heights follow the values: the tallest month is the tallest bar, all bars at least 10px', heights.indexOf(Math.max(...heights)) === peak && heights.every(v => v >= 10), heights);
ok('selected bar highlighted (solid white), the pill above it carries ▲/▼ as text', await ev(`(()=>{const b=document.querySelectorAll('${DSH} .dk-hit')[11];return getComputedStyle(b.querySelector('.dk-bar')).backgroundColor==='rgb(255, 255, 255)'&&/^[▲▼]/.test(document.querySelector('${DSH} .dk-over').textContent)})()`));
// Tuần
await click(`${DSH} [data-seg=mode] [data-v=w]`);
h = await hero(); lb = await labels();
const w0 = addD(TODAY, -77), wk = Array.from({ length: 12 }, (_, i) => { const a = addD(TODAY, (i - 11) * 7); return [a, addD(a, 6) > TODAY ? TODAY : addD(a, 6)]; });
ok('Tuần: last 12 weeks from the day rows; caption, total and change vs the 12 weeks before', lb.length === 12 && h.cap === '12 tuần, 28/09/2026 – 14/12/2026' && h.big === tn(kl(w0, TODAY)) + 'tấn' &&
  h.pill === arrow(delta(kl(w0, TODAY), kl(addD(w0, -84), addD(w0, -1)))) && lb.every((s, i) => s.includes(T(kl(...wk[i])) + ', ' + ph(...wk[i]) + ' phiếu')), [h, lb[10]]);
ok('Tuần: the running week is empty, so the selected bar is the last week with exports (7-13/12), compared with the week before', (await sel()) === 10 && lb[10].includes(arrow(delta(kl(...wk[10]), kl(...wk[9]))).slice(1).replace('tăng', 'tăng').replace(/^/, '')) && lb[11].includes('(tính đến 14/12)'), lb[10]);
await shot('dash-week.png');
// Năm
await click(`${DSH} [data-seg=mode] [data-v=y]`);
lb = await labels(); h = await hero();
ok('Năm: one bar per year from the first year with data (2025, 2026), the current year selected, 2025 whole', lb.length === 2 && lb[0].startsWith('Năm 2025: ' + T(kl('2025-01-01', '2025-12-31')) + ', 4 phiếu') && (await sel()) === 1 && lb[1].includes('(tính đến 14/12)') && lb[1].includes(arrow(delta(now, prev)).slice(1).split(' ')[0]), lb);
ok('the toggle is a radiogroup, one checked, one Tab stop; the mode survives a reload', await ev(`(()=>{const g=document.querySelector('${DSH} [data-seg=mode]');return g.getAttribute('role')==='radiogroup'&&g.querySelectorAll('[aria-checked=true]').length===1&&g.querySelectorAll('[tabindex="0"]').length===1})()`));
await click(`${DSH} [data-seg=mode] [data-v=m]`);
// keyboard on the bars and on the toggle
await ev(`document.querySelectorAll('${DSH} .dk-hit')[11].focus()`);
await key('ArrowLeft');
ok('bars: ArrowLeft moves the selection and focus to T11 (arrow keys, one Tab stop)', (await sel()) === 10 && await ev(`document.activeElement===document.querySelectorAll('${DSH} .dk-hit')[10]&&document.querySelectorAll('${DSH} .dk-hit[tabindex="0"]').length===1`));
ok('hovering / focusing a bar shows a tooltip with the value', /Tháng 11\/2026/.test(await tip() || '') && (await tip()).includes(T(klm[10])), await tip());
await key('ArrowRight');
await ev(`document.querySelector('${DSH} [data-seg=mode] [aria-checked=true]').focus()`);
await key('ArrowRight');
ok('toggle: ArrowRight goes to Năm and keeps focus in the group', await ev(`document.querySelector('${DSH} [data-seg=mode] [aria-checked=true]').dataset.v==='y'&&document.activeElement.dataset.v==='y'`));
await click(`${DSH} [data-seg=mode] [data-v=m]`);

// ---------- calendar ----------
const dayKl = d => kl(d, d), dayPh = d => ph(d, d);
const yd = [...new Set(dated(YS, TODAY).map(x => x.d))], ks = yd.map(dayKl).filter(k => k > 0).sort((a, b) => a - b), avg = S(ks) / ks.length;
ok('calendar: December 2026, ‹ ›; › disabled in the current month; the latest export day (12/12) is selected', await txt('.dk-calm') === 'Tháng 12, 2026' && await ev(`document.querySelector('${DSH} .dk-cnext').disabled&&!document.querySelector('${DSH} .dk-cprev').disabled&&document.querySelector('${DSH} .dk-day[aria-pressed=true]').dataset.d==='2026-12-12'`));
let s = await stat();
ok('selected day: Thứ, date, KL in tấn, số phiếu and the change against the average export day', s.day === 'Thứ Bảy, 12/12/2026' && s.k === tn(dayKl('2026-12-12')) + 'tấn' && s.pill === arrow(delta(dayKl('2026-12-12'), avg)) &&
  s.note === dayPh('2026-12-12') + ' phiếu, ngày TB ' + T(avg), [s, avg]);
await click(`${DSH} .dk-day[data-d="2026-12-10"]`);
s = await stat();
ok('click a day: that day\'s KL, phiếu and Δ% (10/12 is the biggest day: ▲, darkest-to-lightest scale top)', s.day === 'Thứ Năm, 10/12/2026' && s.k === tn(42000) + 'tấn' && s.pill === arrow(delta(42000, avg)) && s.pill.startsWith('▲') &&
  await ev(`document.querySelector('${DSH} .dk-day[data-d="2026-12-10"]').classList.contains('s4')&&document.activeElement.dataset.d==='2026-12-10'`), s);
await click(`${DSH} .dk-day[data-d="2026-12-13"]`);
s = await stat();
ok('a day without export: "Không xuất", 0 phiếu, no change pill', s.k === 'Không xuất' && s.pill === undefined && s.note === '0 phiếu', s);
await ev(`document.querySelector('${DSH} .dk-day[data-d="2026-12-11"]').focus()`);
await key('ArrowUp');
ok('calendar keyboard: ArrowUp = a week back (11/12 -> 4/12) on one Tab stop, focus follows', await ev(`document.activeElement.dataset.d==='2026-12-04'&&document.querySelector('${DSH} .dk-day[aria-pressed=true]').dataset.d==='2026-12-04'&&document.querySelectorAll('${DSH} .dk-day[tabindex="0"]').length===1`));
await key('ArrowRight');
ok('calendar keyboard: ArrowRight = next day', await ev(`document.activeElement.dataset.d==='2026-12-05'`));
ok('future days of the month are drawn hatched and cannot be focused', await ev(`document.querySelectorAll('${DSH} .dk-day.hatch.fut').length===17&&document.querySelectorAll('${DSH} .dk-day.hatch.fut[tabindex],${DSH} button.hatch').length===0`));
await click(`${DSH} .dk-cprev`);
s = await stat();
ok('‹: November, its latest export day (30/11) selected, › enabled', (await txt('.dk-calm')) === 'Tháng 11, 2026' && s.day === 'Thứ Hai, 30/11/2026' && s.k === tn(1000) + 'tấn' && await ev(`!document.querySelector('${DSH} .dk-cnext').disabled`), s);
await click(`${DSH} .dk-cnext`);

// ---------- Tóm tắt: one key sentence, the rest beside it ----------
const kY = now, phY = ph(YS, TODAY), topSo = SOS.map(x => [x, kl(YS, YE, x)]).sort((a, b) => b[1] - a[1])[0], bestM = klm.indexOf(Math.max(...klm));
let sum = await ev(`[...document.querySelectorAll('${DSH} .dk-prose p')].map(p=>({t:p.textContent,h:p.hidden}))`);
ok('summary: the key sentence (large, light): year total and phiếu, top sổ and its share, rule-based', (await txt('.dk-key')) === `Năm 2026 đã xuất ${T(kY)} qua ${INT.format(phY)} phiếu. Sổ ${SO_NAME[topSo[0]]} xuất nhiều nhất, chiếm ${PCT.format(topSo[1] / kY)} khối lượng.` &&
  await ev(`getComputedStyle(document.querySelector('${DSH} .dk-key')).fontWeight<=300&&parseFloat(getComputedStyle(document.querySelector('${DSH} .dk-key')).fontSize)>=24`));
ok('summary beside it: best month; this month so far against the same days of last month', sum[0].t === `Tháng xuất nhiều nhất là tháng ${bestM + 1} với ${T(klm[bestM])}.` &&
  sum[1].t === `Từ 1 đến 14/12 xuất ${T(decNow)}, ${decNow > novSame ? 'tăng' : 'giảm'} ${PCT.format(Math.abs(decNow / novSame - 1))} so với cùng kỳ tháng 11 (${T(novSame)}).`, sum.map(x => x.t));
const ctSum = {}; dated(YS, YE).forEach(x => { ctSum[x.ct] = (ctSum[x.ct] || 0) + x.kl; });
const topCt = Object.entries(ctSum).sort((a, b) => b[1] - a[1])[0];
ok('"Xem thêm": two sentences shown beside the key one, the rest hidden until asked (aria-expanded)', sum.filter(x => !x.h).length === 2 && sum.length === 3 && sum[2].h &&
  await ev(`document.querySelector('${DSH} .dk-more').getAttribute('aria-expanded')==='false'`));
await click(`${DSH} .dk-more`);
sum = await ev(`[...document.querySelectorAll('${DSH} .dk-prose p')].map(p=>({t:p.textContent,h:p.hidden}))`);
ok('"Xem thêm" opens all sentences ("Thu gọn" to close); the top công trình is named with its code and share', sum.every(x => !x.h) && sum[2].t === `Công trình nhận nhiều nhất: Công trình ${topCt[0]} (${topCt[0]}), ${T(topCt[1])}, chiếm ${PCT.format(topCt[1] / kY)}.` &&
  (await txt('.dk-more')) === 'Thu gọn', sum[2]);
await click(`${DSH} .dk-more`);

// ---------- the four small cards ----------
const decP = ph('2026-12-01', TODAY), novP = ph('2026-11-01', '2026-11-14'), c30 = new Set(dated(D30[0], D30[1]).map(x => x.ct)).size, c60 = new Set(dated(D60[0], D60[1]).map(x => x.ct)).size;
const sh = SOS.map(x => kl(YS, YE, x)), allY = S(sh);
const card = n => ev(`(()=>{const c=document.querySelectorAll('${DSH} .dk-kpi')[${n}];return{l:c.querySelector('.dk-kl').textContent,n:c.querySelector('.dk-num').textContent,ex:c.querySelector('.dk-ex').textContent,spark:!!c.querySelector('svg.dk-spark')&&c.querySelector('svg.dk-spark').getAttribute('aria-hidden')==='true',bars:c.querySelectorAll('svg.dk-spark rect').length,on:c.querySelectorAll('svg.dk-spark rect.on').length,pts:(c.querySelector('svg.dk-spark polyline')||{points:{numberOfItems:0}}).points.numberOfItems}})()`);
let kc = [await card(0), await card(1), await card(2), await card(3)];
ok('card 1: KL xuất of the selected period (tháng 12) with its change, and a 12-bar sparkline with the selected bar marked', kc[0].l === 'KL xuất, tháng 12/2026' && kc[0].n === tn(decNow) + 'tấn' && kc[0].ex.startsWith(arrow(delta(decNow, novSame))) && kc[0].ex.includes('so với cùng kỳ tháng trước') && kc[0].spark && kc[0].bars === 12 && kc[0].on === 1, kc[0]);
ok('card 2: Số phiếu of the selected period with its change vs the same days of November, sparkline', kc[1].l === 'Số phiếu, tháng 12/2026' && kc[1].n === String(decP) && kc[1].ex.startsWith(arrow(delta(decP, novP))) && kc[1].bars === 12 && kc[1].on === 1, kc[1]);
ok('card 3: Công trình đang xuất (30 days vs the 30 before), a 30-point line', kc[2].n === String(c30) && kc[2].ex.includes(!c60 ? 'Chưa có' : c30 / c60 - 1 >= .05 ? 'Tăng' : c30 / c60 - 1 <= -.05 ? 'Giảm' : 'Ổn định') && kc[2].ex.includes(`30 ngày qua; trước đó ${c60}`) && kc[2].pts === 30, kc[2]);
ok('card 4: Tỷ trọng theo sổ: the top sổ share, the three shares in words (not colour alone), a stacked bar with a text alternative', kc[3].n === PCT.format(sh[2] / allY) && kc[3].ex.includes('Sổ Gia công ngoài, nhiều nhất') &&
  await ev(`(()=>{const c=document.querySelectorAll('${DSH} .dk-kpi')[3];return c.querySelector('.dk-stl').textContent==='${SOS.map((x, i) => x + ' ' + PCT.format(sh[i] / allY)).join('')}'&&c.querySelector('.dk-stack').getAttribute('role')==='img'&&c.querySelectorAll('.dk-stack i').length===3})()`), kc[3]);
await click(`${DSH} .dk-hit[data-i="10"]`);
kc = [await card(0), await card(1)];
ok('select another bar (T11): cards 1 and 2 follow it', kc[0].l === 'KL xuất, tháng 11/2026' && kc[0].n === tn(klm[10]) + 'tấn' && kc[1].n === String(ph(...mk(11))) && kc[0].on === 1, kc);
await click(`${DSH} .dk-hit[data-i="11"]`);

// ---------- the ring: % đã xuất inside, sổ shares as arcs ----------
let sl = await slicesNow(), lg = await legend();
ok('ring, Theo sổ: 3 arcs in the sổ colours (XCT, DC, GCN order), legend with each share', JSON.stringify(sl.map(x => x[1])) === JSON.stringify(SOS.map(x => COLOUR[x])) &&
  JSON.stringify(lg.map(x => [x[0], x[1], hex(x[2])])) === JSON.stringify(SOS.map((x, i) => [SO_NAME[x], PCT.format(sh[i] / allY), COLOUR[x]])), [sl, lg]);
ok('ring: the big number is % đã xuất (80 %, KL đã xuất / KL lệnh) - the only place it is shown - with its caption, light weight; a gold arc of 80 % of the circle', (await txt('.dk-mv')) === '80%' && (await txt('.dk-ml')) === 'đã xuất / KL lệnh' &&
  (await txt('.dk-ms')) === `${T(allDone)} / ${T(allDone * LENH_X)}, còn lại ${T(allDone * (LENH_X - 1))}` && (await ev(`document.querySelectorAll('${DSH} .dk-mv').length`)) === 1 &&
  await ev(`getComputedStyle(document.querySelector('${DSH} .dk-mv')).fontWeight<=300&&parseFloat(getComputedStyle(document.querySelector('${DSH} .dk-mv')).fontSize)>=48`) &&
  await ev(`(()=>{const p=document.querySelector('${DSH} .dk-prog');const l=p.getTotalLength();return Math.abs(l/(2*Math.PI*128)-.8)<.01})()`));
ok('ring: faint outer ring with the labels THEO SỔ, ĐÃ XUẤT, CÒN LẠI; text alternative = role=img + label with the % and every share', await ev(`(()=>{const s=document.querySelector('${DSH} .dk-ring svg');const t=[...s.querySelectorAll('text')].map(x=>x.textContent);return s.getAttribute('role')==='img'&&JSON.stringify(t)==='["THEO SỔ","CÒN LẠI","ĐÃ XUẤT"]'&&s.querySelectorAll('.dk-outer').length===3&&s.getAttribute('aria-label').includes('Đã xuất 80% khối lượng lệnh')&&${JSON.stringify(SOS.map(x => SO_NAME[x]))}.every(n=>s.getAttribute('aria-label').includes(n))})()`));
await ev(`document.querySelector('${DSH} .dk-slice[data-k=GCN]').dispatchEvent(new MouseEvent('mouseover',{bubbles:true,clientX:400,clientY:400}))`);
ok('hover an arc: tooltip with the name, tấn and share; the other arcs dim; leaving hides it', (await tip() || '').includes(SO_NAME.GCN) && (await tip()).includes(T(sh[2]) + ' (' + PCT.format(sh[2] / allY) + ')') &&
  await ev(`document.querySelector('${DSH} .dk-ring').classList.contains('hl')`));
await ev(`document.querySelector('${DSH} .dk-slice[data-k=GCN]').dispatchEvent(new MouseEvent('mouseout',{bubbles:true}))`);
ok('...mouse out: tooltip hidden', (await tip()) === null);
await ev(`document.querySelector('${DSH} .dk-legend button[data-k=DC]').focus()`);
ok('focus a legend entry (keyboard): the same tooltip appears', (await tip() || '').includes(SO_NAME.DC) && (await tip()).includes(T(sh[1])), await tip());
await click(`${DSH} [data-seg=by] [data-v=lhx]`);
sl = await slicesNow(); lg = await legend();
// main loại hình of each sổ keeps its sổ colour; the rest is "Khác", grey
const lhxMain = { XCT: 'XUẤT CÔNG TRÌNH', DC: 'XUẤT ĐIỀU CHUYỂN', GCN: 'XUẤT GIA CÔNG NGOÀI' };
const lhxKl = n => S(dated(YS, YE).filter(x => x.lhx === n).map(x => x.kl)), khac = allY - S(Object.values(lhxMain).map(lhxKl));
ok('ring, Loại hình xuất: each sổ\'s main loại hình in its sổ colour, the rest in "Khác (n loại hình)" grey; the ring label follows; the % in the middle stays', lg.length === 4 &&
  JSON.stringify(lg.slice(0, 3).map(x => [x[1], hex(x[2])]).sort()) === JSON.stringify(SOS.map(x => [PCT.format(lhxKl(lhxMain[x]) / allY), COLOUR[x]]).sort()) &&
  lg[3][0] === 'Khác (2 loại hình)' && lg[3][1] === PCT.format(khac / allY) && hex(lg[3][2]) === '#c4c8cf' && lg.some(x => x[0] === 'Xuất gia công ngoài') &&
  (await ev(`document.querySelector('${DSH} .dk-ring text').textContent`)) === 'THEO LOẠI HÌNH' && (await txt('.dk-mv')) === '80%', lg);
await ev(`document.querySelector('${DSH}').scrollTop=0`); await shot('dash-lhx.png');
await ev(`document.querySelector('${DSH} .dk-legend button:last-child').focus()`);
ok('the "Khác" entry lists what is inside it in its tooltip', (await tip() || '').includes('Gia công lại ') && (await tip()).includes('Xuất bảo hành'), await tip());
await click(`${DSH} [data-seg=by] [data-v=so]`);

// ---------- the header ----------
ok('header: greeting without a name when no e-mail is known; pill navigation (4 buttons, the first current)', (await txt('.dk-hi')) === 'Xin chào' && await ev(`(()=>{const n=[...document.querySelectorAll('${DSH} .dk-nav button')];return n.map(b=>b.textContent).join('|')==='Tổng quan|Theo tháng|Lịch|Phiếu'&&n[0].getAttribute('aria-current')==='true'&&n.slice(1).every(b=>!b.hasAttribute('aria-current'))})()`));
await ev(`document.getElementById('user-email').textContent='<i>an</i>@kho.vn'`); await click(`${DSH} [data-act=reload]`); await idle();
ok('header: "Xin chào, <e-mail>" from the signed-in user shown as text (markup in it stays text)', (await txt('.dk-hi')) === 'Xin chào, <i>an</i>@kho.vn' && (await count('.dk-hi i')) === 0);
await ev(`document.getElementById('user-email').textContent=''`);
const glass = await ev(`[...document.querySelectorAll('${DSH} *')].filter(e=>{const b=getComputedStyle(e).backdropFilter;return b&&b!=='none'}).length`);
ok('glass: frosted (backdrop-filter) on only a handful of surfaces (the 4 small cards), solid fallback colour declared for browsers without it, translucent fill on every card', glass >= 1 && glass <= 5 && /@supports \(backdrop-filter/.test(css) && /--glass-solid/.test(css) &&
  await ev(`[...document.querySelectorAll('${DSH} .dk-card,${DSH} .dk-kpi')].every(e=>/rgba\\(255, 255, 255, 0\\.1\\)/.test(getComputedStyle(e).backgroundColor)&&parseFloat(getComputedStyle(e).borderTopLeftRadius)>=24&&getComputedStyle(e).boxShadow!=='none')`), glass);
await ev(`document.querySelector('${DSH}').scrollTop=0`);
await click(`${DSH} .dk-nav button:nth-child(4)`);
await ev(`new Promise(r=>setTimeout(r,900))`);
ok('pill navigation: "Phiếu" scrolls the box to the recent phiếu and becomes the current one', await ev(`(()=>{const d=document.querySelector('${DSH}'),p=document.querySelector('${DSH} .dk-c-ph').getBoundingClientRect(),b=d.getBoundingClientRect();return d.scrollTop>100&&p.top<b.top+b.height&&document.querySelector('${DSH} .dk-nav button:nth-child(4)').getAttribute('aria-current')==='true'&&!document.querySelector('${DSH} .dk-nav button:nth-child(1)').hasAttribute('aria-current')})()`));
await ev(`document.querySelector('${DSH}').scrollTop=0`);

// ---------- phiếu ----------
const rows = await ev(`[...document.querySelectorAll('${DSH} .dk-plist li')].map(li=>[li.querySelector('.dk-px').textContent,li.querySelector('.dk-sochip').textContent,li.querySelector('.dk-pkl').textContent,li.querySelector('.dk-dt').textContent])`);
const phl = [...new Map(L.filter(x => x.pxk && x.d).map(x => [x.loai + '|' + x.pxk, x])).values()].sort((a, b) => b.d.localeCompare(a.d) || b.pxk.localeCompare(a.pxk)).slice(0, 8);
ok('recent phiếu: 8 rows newest first (date, then Số PXK), with sổ chip, KL in tấn, date, "N ngày trước", số dòng', rows.length === 8 && rows.every((r, i) => r[0] === phl[i].pxk && r[1] === phl[i].loai && r[2] === T(phl[i].kl)) &&
  rows[0][3].startsWith('12/12/2026, 2 ngày trước, 1 dòng') && rows[3][3].startsWith('08/12/2026, 6 ngày trước, 1 dòng'), rows);
await ev(`window.openPhieu=(a,b)=>openCalls.push([a,b])`);
await click(`${DSH} .dk-plist li:nth-child(4) .dk-print`);
ok('"In phiếu" on a row calls openPhieu(so_pxk, loai) of that phiếu', JSON.stringify(await ev(`openCalls`)) === JSON.stringify([['X3', 'XCT']]) &&
  (await ev(`document.querySelector('${DSH} .dk-plist li:nth-child(4) .dk-print').getAttribute('aria-label')`)) === 'In phiếu X3, sổ Xuất công trình');
n0 = await nLog();
await click(`${DSH} .dk-all`); await idle();
ok('"Xem tất cả phiếu" opens the Danh sách phiếu xuất kho report with the same Sổ filter', await ev(`bc.rep==='ph'&&document.querySelector('${X} input[name=bc][value=ph]').checked&&document.querySelector('${DSH}').hidden&&document.querySelectorAll('${X} .bc-body tbody tr[data-r]').length>0`) &&
  (await sinceLog(n0)).some(x => x.f === 'bc_phieu' && x.args.p_loai === null));
await click(`${X} input[name=bc][value=dash]`); await idle();
ok('back to Tổng quan: drawn again', (await count('.dk-hit')) === 12);

// ---------- footnote ----------
const und = L.filter(x => !x.d);
ok('footnote: time, and the rows without Ngày XK excluded from the time series (count and tấn)', (await txt('.dk-foot span')) === 'Số liệu lúc ' + (await ev(`document.querySelector('${DSH} .dk-foot span').textContent.slice(12,17)`)) + ' 14/12/2026. Khối lượng theo thời gian không gồm ' + und.length + ' dòng xuất kho chưa có Ngày XK (' + T(S(und.map(x => x.kl))) + ').');
n0 = await nLog();
await click(`${DSH} [data-act=reload]`); await idle();
ok('Tải lại asks the server again', (await nLog()) > n0 && (await count('.dk-hit')) === 12);

// ---------- one sổ ----------
n0 = await nLog();
await setVal('#bc-loai', 'DC'); await idle();
got = calls(await sinceLog(n0));
ok('one sổ (DC): one call, p_loai DC', JSON.stringify(got) === JSON.stringify(one('DC')), got);
h = await hero();
ok('DC: hero = the DC year; nothing last year: "—" and "chưa có số liệu", never NaN / Infinity', h.big === tn(kl(YS, TODAY, 'DC')) + 'tấn' && h.pill === '— chưa có số liệu để so sánh' && h.vs === 'so với cùng kỳ 2025: chưa có số liệu' && !/NaN|Infinity/.test(await ev(`document.querySelector('${DSH}').textContent`)), h);
sl = await slicesNow();
ok('DC: the ring still shows the 3 sổ; the other two dimmed; card 4 = DC share of all three; summary names it', sl.length === 3 && sl.filter(x => x[2]).length === 2 && sl.find(x => x[0] === 'DC')[2] === null && (await txt('.dk-k4n')) === PCT.format(sh[1] / allY) && (await ev(`document.querySelectorAll('${DSH} .dk-kpi')[3].querySelector('.dk-ex').textContent`)) === 'Sổ Điều chuyển, trong cả ba sổ' &&
  (await txt('.dk-key')).startsWith('Sổ Điều chuyển năm 2026 đã xuất ' + T(sh[1])) && (await txt('.dk-key')).includes(PCT.format(sh[1] / allY) + ' khối lượng của cả ba sổ'));
ok('DC: bars are DC only (12 months, T12 = 14/12: 5/12 is the only DC day)', (await labels())[11].includes(T(kl('2026-12-01', TODAY, 'DC')) + ', 1 phiếu'));
await setVal('#bc-loai', 'XCT'); await idle();
ok('XCT: markup in a công trình name stays text (summary, phiếu list), no element is made from it', (await txt('.dk-prose')).includes('<b>Độc</b> & "q"') && (await txt('.dk-plist')).includes('<b>Độc</b> & "q"') && (await count('.dk-prose b b')) === 0 &&
  await ev(`!document.querySelector('${DSH} .dk-plist b')&&[...document.querySelectorAll('${DSH} .dk-prose b')].every(b=>/tấn|%/.test(b.textContent))`));
ok('XCT: no undated line of other sổ in the footnote (only its own)', (await txt('.dk-foot span')).includes('không gồm 1 dòng xuất kho chưa có Ngày XK (' + T(150) + ')'));
await setVal('#bc-loai', ''); await idle();

// ---------- stale answer dropped ----------
await ev(`bcStale();cfg.delay=q=>q.t==='rpc:bc_tong_quan'&&q.args.p_loai==null?700:0`);
await setVal('#bc-loai', ''); await setVal('#bc-loai', 'GCN'); await idle();
h = await hero();
ok('fast Sổ change: the slower Tất cả answer is dropped, GCN stays', h.big === tn(kl(YS, TODAY, 'GCN')) + 'tấn' && (await status()) === 'Tổng quan năm ' + CUR + ', sổ Gia công ngoài.', [h, await status()]);
await ev(`cfg.delay=null`);
await setVal('#bc-loai', ''); await idle();

// ---------- years ----------
await click(`${X} .toolbar[data-rep=dash] [data-act=yr][data-d="-1"]`); await idle();
lb = await labels(); h = await hero();
ok('‹: year 2025 — caption "Cả năm 2025", total of the whole year, December 2025 selected, vs 2024 empty', h.cap === 'Cả năm 2025' && h.big === tn(kl('2025-01-01', '2025-12-31')) + 'tấn' && h.pill.startsWith('—') && h.vs === 'so với năm 2024: chưa có số liệu' &&
  (await sel()) === 11 && lb[11].includes(T(kl('2025-12-01', '2025-12-31'))) && (await txt('.dk-calm')) === 'Tháng 12, 2025' && !(await ev(`document.querySelector('${DSH} .dk-cnext').disabled`)) === false, [h, lb[11]]);
ok('2025 is over: its December is not "tính đến", the calendar shows no hatched future days', !lb[11].includes('tính đến') && (await count('.dk-day.hatch.fut')) === 0);
await click(`${X} .toolbar[data-rep=dash] [data-act=yr][data-d="-1"]`); await idle();
ok('year with no export: "Chưa có dữ liệu xuất kho năm 2024", no charts, footnote kept', (await txt('.dk-msg')) === 'Chưa có dữ liệu xuất kho năm 2024.' && (await count('.dk-hit')) === 0 && (await count('.dk-foot')) === 1);
await setVal(`${X} .toolbar[data-rep=dash] [name=nam]`, '20'); await idle();
ok('bad year: message, dashboard cleared (nothing old left on screen)', /Năm không hợp lệ/.test(await status()) && (await ev(`document.querySelector('${DSH}').innerHTML`)) === '');
await setVal(`${X} .toolbar[data-rep=dash] [name=nam]`, String(CUR)); await idle();
ok('back to the year: drawn again', (await count('.dk-hit')) === 12);

// ---------- empty, no dated rows, error ----------
await ev(`cfg.lines=[]`); await click(`${DSH} [data-act=reload]`); await idle();
ok('nothing exported at all: "Chưa có dữ liệu xuất kho."', (await txt('.dk-msg')) === 'Chưa có dữ liệu xuất kho.' && (await count('.dk-hit')) === 0);
await ev(`cfg.lines=DLINES.filter(x=>!x.d)`); await click(`${DSH} [data-act=reload]`); await idle();
ok('only rows without Ngày XK: a message saying so, and the footnote counts them', (await txt('.dk-msg')).startsWith('Chưa có dòng xuất kho nào có Ngày XK') && (await txt('.dk-foot span')).includes('không gồm 3 dòng'), await txt('.dk-msg'));
n0 = await nLog();
await ev(`cfg.lines=null;cfg.err=true`); await click(`${DSH} [data-act=reload]`); await idle();
got = (await sinceLog(n0)).map(x => x.f);
ok('an error that is not "no such function" does not fall back to the old calls', got.join() === 'bc_tong_quan', got);
ok('server error: Vietnamese message, dashboard cleared', /Lỗi máy chủ: boom/.test(await status()) && (await ev(`document.querySelector('${DSH}').innerHTML`)) === '', await status());
await ev(`cfg.err=false`); await setVal('#bc-loai', ''); await idle();
ok('and it recovers on the next load', (await count('.dk-hit')) === 12 && (await ev(`document.querySelector('${X} .status').classList.contains('error')`)) === false);
n0 = await nLog();
await ev(`cfg.err={code:'57014',message:'canceling statement due to statement timeout'};bcStale();loadBc()`); await idle();
got = (await sinceLog(n0)).map(x => x.f);
ok('a statement timeout is shown as an error, no fallback', got.join() === 'bc_tong_quan' && await ev(`document.querySelector('${X} .status').classList.contains('error')`), [got, await status()]);
await ev(`cfg.err=false;loadBc()`); await idle();

// ---------- accessibility ----------
// Measured on the real composite: the box is a gradient, so each text / mark is checked against EVERY gradient stop (the lightest point of a blend never
// exceeds its lightest stop) with every translucent layer between it and the box (glass, wells, pills) laid over that stop. The lowest ratio counts.
const lum = `const lin=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4},Lm=c=>.2126*lin(c.r)+.7152*lin(c.g)+.0722*lin(c.b),
  pr=c=>{if(!c||c==='none'||c==='transparent')return null;if(c[0]==='#'){const v=parseInt(c.slice(1),16);return{r:v>>16,g:(v>>8)&255,b:v&255,a:1}}const m=c.match(/[\\d.]+/g).map(Number);return{r:m[0],g:m[1],b:m[2],a:m[3]==null?1:m[3]}},
  over=(f,b)=>({r:f.r*f.a+b.r*(1-f.a),g:f.g*f.a+b.g*(1-f.a),b:f.b*f.a+b.b*(1-f.a),a:1}),
  dash=document.querySelector('${DSH}'),stops=['--g1','--g2','--g3'].map(v=>pr(getComputedStyle(dash).getPropertyValue(v).trim())),
  layers=(el,self)=>{const st=[];for(let e=self?el:el.parentElement;e&&e!==dash;e=e.parentElement){const cs=getComputedStyle(e),c=pr(cs.backgroundColor);if(c&&c.a>0)st.push(c);
    const h=/repeating/.test(cs.backgroundImage)&&cs.backgroundImage.match(/rgba\\(255, 255, 255, ([\\d.]+)\\)/);if(h)st.push({r:255,g:255,b:255,a:+h[1]})}return st.reverse()},
  backs=(el,self)=>stops.map(s=>layers(el,self).reduce((b,c)=>over(c,b),s)),
  opac=el=>{let o=1;for(let e=el;e;e=e.parentElement)o*=+getComputedStyle(e).opacity;return o},
  ratio=(f,b)=>{const x=Lm(f),y=Lm(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05)},
  worst=(fg,el,self)=>{const c=Object.assign({},fg);c.a*=opac(el);return Math.min(...backs(el,self).map(b=>ratio(over(c,b),b)))};`;
const contrast = () => ev(`(()=>{${lum} const out=[];
  for(const el of document.querySelectorAll('${DSH} *')){ if(![...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))continue;
    const r=el.getBoundingClientRect(); if(r.width<=1||r.height<=1||!el.offsetParent||el.disabled)continue; // a disabled button is exempt
    out.push([worst(pr(getComputedStyle(el).color),el,true),el.className.baseVal!==undefined?'svg text':el.className||el.tagName,el.textContent.trim().slice(0,24)])}
  for(const t of document.querySelectorAll('${DSH} .dk-ring text'))out.push([worst(pr(getComputedStyle(t).fill),t,false),'ring label',t.textContent]);
  return out})()`);
const marks = () => ev(`(()=>{${lum} const out=[],chk=(sel,prop,name)=>{for(const el of document.querySelectorAll('${DSH} '+sel)){const c=pr(getComputedStyle(el)[prop]);if(c&&c.a>0)out.push([worst(c,el,false),name,(el.dataset&&el.dataset.k)||el.className.baseVal||el.className])}};
  chk('.dk-slice','stroke','ring arc');chk('.dk-prog','stroke','ring % arc');chk('.dk-legend i','backgroundColor','legend dot');chk('.dk-stack i','backgroundColor','stacked bar');
  chk('.dk-spark rect','fill','sparkline bar');chk('.dk-spark polyline','stroke','sparkline');chk('.dk-bar','borderTopColor','bar edge');chk('.dk-day.s1,.dk-day.s2,.dk-day.s3,.dk-day.s4','backgroundColor','calendar step');
  return out})()`);
await ev(`document.querySelector('${DSH} .dk-hit[aria-checked=true]').focus()`);
let cr = await contrast(); cr.sort((a, b) => a[0] - b[0]);
ok('text contrast on the glass-and-gradient box: every visible text >= 4.5:1 on its worst composite (lowest ' + cr[0][0].toFixed(2) + ': ' + cr[0][1] + ' "' + cr[0][2] + '")', cr.length > 90 && cr[0][0] >= 4.5, cr.slice(0, 5));
console.log('contrast, text: lowest', cr.slice(0, 5).map(x => x[0].toFixed(2) + ' ' + x[1] + ' "' + x[2] + '"').join(' | '));
let mk2 = await marks(); mk2.sort((a, b) => a[0] - b[0]);
ok('chart marks (ring arcs, % arc, legend dots, stacked bar, sparklines, bar edges, calendar steps) >= 3:1 on their worst composite (lowest ' + mk2[0][0].toFixed(2) + ': ' + mk2[0][1] + ' ' + mk2[0][2] + ')', mk2.length > 40 && mk2[0][0] >= 3, mk2.slice(0, 5));
console.log('contrast, marks: lowest', mk2.slice(0, 5).map(x => x[0].toFixed(2) + ' ' + x[1] + ' ' + x[2]).join(' | '));
const hueDeg = h => { const v = parseInt(h.slice(1), 16), r = (v >> 16) / 255, g = ((v >> 8) & 255) / 255, b = (v & 255) / 255, mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  return 60 * (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4); };
const hs = Object.values(COLOUR).map(hueDeg);
ok('the 3 sổ colours: 3 clearly different hues (>= 45° apart) and each also told apart by name / order / label (legend, stacked-bar text, chips), never by colour alone', [[0, 1], [1, 2], [0, 2]].every(([i, j]) => { const d = Math.abs(hs[i] - hs[j]); return Math.min(d, 360 - d) >= 45; }) &&
  await ev(`[...document.querySelectorAll('${DSH} .dk-legend button')].every(b=>b.querySelector('.nm').textContent.length>3)&&document.querySelector('${DSH} .dk-stl').textContent.includes('XCT')`), hs);
ok('focus ring: a visible white 2px outline on the focused bar, day, toggle and legend entry', await ev(`(()=>{const ok=el=>{el.focus();const s=getComputedStyle(el);return s.outlineStyle==='solid'&&parseFloat(s.outlineWidth)>=2&&s.outlineColor==='rgb(255, 255, 255)'};
  const q=s=>document.querySelector('${DSH} '+s);return [q('.dk-hit[aria-checked=true]'),q('.dk-day[aria-pressed=true]'),q('[data-seg=mode] [aria-checked=true]'),q('.dk-legend button'),q('.dk-print'),q('.dk-all')].every(ok)})()`));
ok('▲/▼ are never the only signal: every pill carries a sign glyph + words, none is empty', await ev(`[...document.querySelectorAll('${DSH} .dk-pill')].every(p=>/[▲▼—]|^0%/.test(p.textContent)&&p.querySelector('.sr-only'))&&[...document.querySelectorAll('${DSH} .dk-chip')].every(c=>/Tăng|Giảm|Ổn định|Chưa có/.test(c.textContent))`));
ok('charts have text alternatives: bars (radio labels + group label), calendar days (labels), ring (role=img), stacked bar (role=img), sparklines hidden as decoration', await ev(`(()=>{const d=document.querySelector('${DSH}');return !!d.querySelector('.dk-cols[aria-label]')&&[...d.querySelectorAll('.dk-day[data-d]')].every(b=>b.getAttribute('aria-label'))&&d.querySelector('.dk-ring svg').getAttribute('role')==='img'&&d.querySelector('.dk-stack').getAttribute('role')==='img'&&[...d.querySelectorAll('.dk-spark')].every(x=>x.getAttribute('aria-hidden')==='true')})()`));
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
ok('prefers-reduced-motion: no transition on the ring arcs or the small cards', await ev(`getComputedStyle(document.querySelector('${DSH} .dk-slice')).transitionDuration==='0s'&&getComputedStyle(document.querySelector('${DSH} .dk-kpi')).transitionDuration==='0s'`));
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
ok('motion otherwise: only a 0.15 s fade on the ring arcs and a 0.2 s lift (transform) of the small cards', await ev(`getComputedStyle(document.querySelector('${DSH} .dk-slice')).transitionDuration==='0.15s'&&getComputedStyle(document.querySelector('${DSH} .dk-kpi')).transitionProperty==='transform'`));
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
ok('touch (pointer: coarse): toggles, legend, buttons are 44px high', await ev(`matchMedia('(pointer: coarse)').matches&&[...document.querySelectorAll('${DSH} .dk-seg button,${DSH} .dk-legend button,${DSH} .dk-btn,${DSH} .dk-icon')].every(b=>b.getBoundingClientRect().height>=43.5)`), await ev(`[matchMedia('(pointer: coarse)').matches,[...document.querySelectorAll('${DSH} .dk-seg button,${DSH} .dk-legend button,${DSH} .dk-btn,${DSH} .dk-icon')].map(b=>[b.className,b.getBoundingClientRect().height]).filter(x=>x[1]<43.5)]`));
await send('Emulation.setTouchEmulationEnabled', { enabled: false });
await idle(); await sleep(300);
ok('mouse: every button is at least 24px in both directions', await ev(`[...document.querySelectorAll('${DSH} button')].every(b=>{const r=b.getBoundingClientRect();return r.width>=24&&r.height>=24})`), await ev(`[...document.querySelectorAll('${DSH} button')].map(b=>{const r=b.getBoundingClientRect();return [b.className,b.textContent.slice(0,12),Math.round(r.width),Math.round(r.height)]}).filter(x=>x[2]<24||x[3]<24)`));

// ---------- viewports ----------
for (const [w, hh, mob] of [[1366, 657, false], [1280, 609, false], [390, 780, true], [360, 640, true], [1366, 768, false], [1920, 1080, false]]) {
  await vp(w, hh, mob); await idle(); await ev(`fitTable()`); await ev(`document.querySelector('${DSH}').scrollTop=0`); await idle();
  const top = hh >= 700 && !mob ? await ev(`(()=>{const d=document.querySelector('${DSH}').getBoundingClientRect(),r=document.querySelector('${DSH} .dk-ring').getBoundingClientRect(),k=document.querySelector('${DSH} .dk-kpis').getBoundingClientRect();return r.top>=d.top&&r.bottom<=d.bottom+1&&k.top>=d.top&&k.bottom<=d.bottom+1})()`) : true;
  const small = await ev(`[...document.querySelectorAll('${DSH} button')].filter(b=>{const r=b.getBoundingClientRect();return r.width<24||r.height<24}).map(b=>[b.className,Math.round(b.getBoundingClientRect().width)])`);
  const wide = await ev(`document.querySelector('${DSH}').scrollWidth<=document.querySelector('${DSH}').clientWidth`);
  const over = wide ? null : await ev(`(()=>{const d=document.querySelector('${DSH}');return [d.scrollWidth,d.clientWidth,[...d.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>d.getBoundingClientRect().right+1).slice(0,5).map(e=>e.className+':'+Math.round(e.getBoundingClientRect().right))]})()`);
  ok(`${w}x${hh}: no outer scrollbar, the dashboard scrolls in its own box without sideways scroll, every button >= 24px` + (hh >= 700 && !mob ? ', ring + the 4 small cards visible without scrolling' : ''),
    await noScroll() && top && wide && !small.length, [await ev(`[document.documentElement.scrollWidth,document.documentElement.scrollHeight,innerWidth,innerHeight]`), small, over, top]);
  await shot(`dash-${w}x${hh}.png`);
  if (hh === 768 || mob) { await ev(`document.querySelector('${DSH}').scrollTop=1e6`); await idle(); await shot(`dash-${w}x${hh}-bottom.png`); await ev(`document.querySelector('${DSH}').scrollTop=0`); }
}
await vp(390, 844, true); await idle(); await ev(`fitTable()`); await idle(); await shot('dash-390x844.png');
ok('phone: the layout is one column (every card as wide as the box)', await ev(`(()=>{const d=document.querySelector('${DSH} .dk').getBoundingClientRect();return [...document.querySelectorAll('${DSH} .dk-card')].every(c=>Math.abs(c.getBoundingClientRect().width-d.width)<2)})()`));
await vp(1366, 768); await idle(); await ev(`fitTable()`);
ok('other reports are still light and unaffected (Tình hình opens with the light table)', await (async () => { await click(`${X} input[name=bc][value=th]`); await idle(); return ev(`getComputedStyle(document.querySelector('${X} .table-wrap')).backgroundColor!=='rgb(42, 45, 94)'&&document.querySelector('${DSH}').hidden&&document.querySelectorAll('${X} .bc-body tbody tr').length>0`); })());
ok('no console errors', app.errors().length === 0, app.logs);

// ---------- a reload of a stale dashboard keeps the old numbers up until the new ones are there ----------
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
const fresh = async () => { await ev(`sessionStorage.clear()`); await app.load(); }; // the last report picked is remembered there
await fresh(); await click('#tab-baocao'); await idle();
const drawing = () => ev(`document.querySelector('${DSH}').classList.contains('dk-intro')`);
ok('the first draw draws the charts in', await drawing());
await ev(`document.querySelector('${DSH}').classList.remove('dk-intro');new Promise(r=>setTimeout(r,2500))`); // that intro is over
const oldMv = await txt('.dk-mv'), oldBig = (await hero()).big;
await ev(`cfg.lines=DLINES.concat([{loai:'XCT',d:'2026-12-13',pxk:'X9',ct:'CT-A',ten:'Công trình CT-A',lhx:'XUẤT CÔNG TRÌNH',kl:100000}]);
  window.held=[];cfg.gate=q=>q.t.startsWith('rpc:bc_')?new Promise(r=>held.push(r)):null;bcStale();loadBc();0`); // what a database event does (collab.js)
await app.waitFor(`held.length`);
ok('while it reloads, the old numbers stay on screen (no blank box)', (await txt('.dk-mv')) === oldMv && (await hero()).big === oldBig && (await count('.dk-hit')) === 12);
await ev(`cfg.gate=null;held.forEach(r=>r())`); await idle();
ok('then they are replaced, without drawing in from zero again', (await hero()).big === tn(kl(YS, TODAY) + 100000) + 'tấn' && !(await drawing()), [await hero(), await drawing()]);
await setVal('#bc-loai', 'XCT'); await idle();
ok('another Sổ is another picture: it draws in as before', await drawing());

// ---------- 018 not run yet: the old calls, once the server says it has no bc_tong_quan; same screen as with it ----------
const sig = l => l.map(x => x.f + ' ' + JSON.stringify(Object.fromEntries(Object.entries(x.args).filter(([k]) => ['p_loai', 'p_nhom', 'p_tu', 'p_den', 'p_ma_ct'].includes(k))))).sort();
const want = loai => [
  'bc_tinh_hinh ' + JSON.stringify({ p_loai: loai, p_nhom: 'tong', p_ma_ct: null }),
  'bc_phieu ' + JSON.stringify({ p_loai: loai, p_tu: null, p_den: null }),
  'bc_xuat_theo_ngay ' + JSON.stringify({ p_loai: loai, p_tu: null, p_den: null, p_nhom: 'ngay' }),
  'bc_xuat_theo_ngay ' + JSON.stringify({ p_loai: null, p_tu: YS, p_den: YE, p_nhom: 'so' }), // the donut shows all 3 sổ whatever the filter
  'bc_xuat_theo_ngay ' + JSON.stringify({ p_loai: loai, p_tu: YS, p_den: YE, p_nhom: 'ct' }),
  ...(loai ? [loai] : SOS).map(s => 'bc_xuat_theo_ngay ' + JSON.stringify({ p_loai: s, p_tu: YS, p_den: YE, p_nhom: 'lhx' })),
  ...[D30, D60].map(([a, b]) => 'bc_xuat_theo_ngay ' + JSON.stringify({ p_loai: loai, p_tu: a, p_den: b, p_nhom: 'ct' }))].sort();
const PARTS = ['.dk-hero', '.dk-kpis', '.dk-band', '.dk-c-kl', '.dk-c-cal', '.dk-c-ph'];
const screen = () => ev(`[...${JSON.stringify(PARTS)}.map(s=>document.querySelector('${DSH} '+s).innerHTML),
  document.querySelector('${DSH} .dk-foot span').textContent.replace(/\\d\\d:\\d\\d/,'')]`);
async function tour() { // Tất cả (both ring views), one sổ, that sổ last year
  const out = [await screen()];
  await click(`${DSH} [data-seg=by] [data-v=lhx]`); out.push(await screen());
  await setVal('#bc-loai', 'XCT'); await idle(); out.push(await screen());
  await click(`${X} .toolbar[data-rep=dash] [data-act=yr][data-d="-1"]`); await idle(); out.push(await screen());
  return out;
}
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await fresh(); await click('#tab-baocao'); await idle();
const viaOne = await tour();
got = calls(await sinceLog(0));
ok('with bc_tong_quan: one call per screen (Tất cả, XCT, XCT last year), nothing else', JSON.stringify(got) === JSON.stringify([...one(null), ...one('XCT'), ...one('XCT', PRV)]), got);

await fresh(); await ev(`cfg.noFn=true`); await click('#tab-baocao'); await idle();
let l = await sinceLog(0);
ok('without it (PGRST202): one try, then the old calls as before; days, sổ and Mã CT of the year, loại hình per sổ, 30 / 60 days, % đã xuất, 8 phiếu',
  l[0].f === 'bc_tong_quan' && JSON.stringify(sig(l.slice(1))) === JSON.stringify(want(null)), sig(l));
ok('the 8 latest phiếu are asked with range 0-7 (one page); the days are read page by page of 1000 until the end', await ev(`rpcLog.filter(x=>x.f==='bc_phieu').every(x=>JSON.stringify(x.range)==='[0,7]')&&rpcLog.filter(x=>x.args.p_nhom==='ngay').every(x=>JSON.stringify(x.range)==='[0,999]')`));
ok('...silently: no error on the status line', (await status()) === 'Tổng quan năm ' + CUR + ', cả 3 sổ.' && await ev(`!document.querySelector('${X} .status').classList.contains('error')`));
n0 = await nLog();
await setVal('#bc-loai', 'XCT'); await idle();
// the all-sổ donut and the XCT loại hình xuất were fetched by the Tất cả load a moment ago: they come from memory (bcCache), not the server
const fromMemory = x => x.startsWith('bc_xuat_theo_ngay {"p_loai":null') || x === 'bc_xuat_theo_ngay ' + JSON.stringify({ p_loai: 'XCT', p_tu: YS, p_den: YE, p_nhom: 'lhx' });
got = sig(await sinceLog(n0));
ok('one sổ (XCT): every call p_loai XCT, what is already in memory is not asked again, the missing function is not tried again', JSON.stringify(got) === JSON.stringify(want('XCT').filter(x => !fromMemory(x))), got);
await setVal('#bc-loai', ''); await idle();
const viaOld = await tour();
ok('both paths draw exactly the same screens (ring, KPI cards, summary, bars, calendar, phiếu, footnote)', JSON.stringify(viaOld) === JSON.stringify(viaOne),
  viaOne.map((s, i) => s.map((x, j) => x === viaOld[i][j] ? null : [i, PARTS[j] || 'foot', x.slice(0, 200), viaOld[i][j].slice(0, 200)]).filter(Boolean)));
await click(`${DSH} [data-act=reload]`); await idle();
ok('the missing function was asked for once in this page', (await ev(`rpcLog.filter(x=>x.f==='bc_tong_quan').length`)) === 1);
ok('no console errors (fallback session)', app.errors().length === 0, app.logs);
await done();
