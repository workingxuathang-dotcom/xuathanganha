'use strict';
// Kho TP-BTP: Báo cáo > Tổng quan, the dark glass dashboard (design/tongquan-dark.html for the information design, a frosted-glass health-ring dashboard for the look). Needs core.js, print.js (openPhieu) and baocao.js
// (bc, loadBc, showRep, pctDone, n6). Charts are plain SVG / CSS, no library. Everything lives in one function: the only globals
// are the three entry points baocao.js calls. KL arrives in kg and is shown in tấn everywhere.
(() => {
const SOK = Object.keys(SO);
const COL = { XCT: '#5b8cff', DC: '#e76624', GCN: '#00a888', OTHER: '#c4c8cf' }; // validated as a set on the dark card (dataviz validator)
const THU = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'];
const INT = new Intl.NumberFormat('vi-VN');
const PC = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1 });
const tn = fmtTan; // the shared tấn formatter (baocao.js)
const AX = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }); // axis labels: 50, 0,5
const T = kg => tn(kg) + ' tấn';
const addD = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dow = s => (new Date(s + 'T00:00:00Z').getUTCDay() + 6) % 7; // Thứ Hai = 0
const dm = s => s.slice(8, 10) + '/' + s.slice(5, 7), dmy = s => dm(s) + '/' + s.slice(0, 4);
const sentence = s => { s = s.toLocaleLowerCase('vi'); return s[0].toLocaleUpperCase('vi') + s.slice(1); };
// Change against a base; with nothing to compare (base 0 or missing) there is no ratio: null, never NaN / Infinity.
const dlt = (a, b) => b > 0 && Number.isFinite(a) ? a / b - 1 : null;
// ▲ / ▼ with the words for a screen reader, never colour alone.
const pill = r => r == null ? '<span class="dk-pill none">—<span class="sr-only"> chưa có số liệu để so sánh</span></span>'
  : Math.abs(r) < 5e-4 ? '<span class="dk-pill none">0%<span class="sr-only"> không đổi</span></span>'
  : '<span class="dk-pill ' + (r > 0 ? 'up' : 'down') + '"><span aria-hidden="true">' + (r > 0 ? '▲' : '▼') + '</span><span class="sr-only">' + (r > 0 ? 'tăng ' : 'giảm ') + '</span>' + PC.format(Math.abs(r)) + '</span>';
const chip = r => r == null ? '<span class="dk-chip flat">Chưa có</span>' : r >= .05 ? '<span class="dk-chip up"><span aria-hidden="true">▲</span> Tăng</span>'
  : r <= -.05 ? '<span class="dk-chip down"><span aria-hidden="true">▼</span> Giảm</span>' : '<span class="dk-chip flat"><span aria-hidden="true">●</span> Ổn định</span>';
const nice = v => { const e = 10 ** Math.floor(Math.log10(v || 1)), f = v / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e; };

// Thin sparklines, plain SVG, decorative (the numbers beside them say the same): bars (the selected one white) or a line.
const sparkBars = (vals, on) => { const mx = Math.max(0, ...vals) || 1, w = 120 / vals.length;
  return '<svg class="dk-spark" viewBox="0 0 120 40" preserveAspectRatio="none" aria-hidden="true">' + vals.map((v, i) => { const h = Math.max(2, v / mx * 36);
    return '<rect style="--i:' + i + '" x="' + (i * w + w * .2).toFixed(1) + '" y="' + (40 - h).toFixed(1) + '" width="' + (w * .6).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1.5"' + (i === on ? ' class="on"' : '') + '/>'; }).join('') + '</svg>'; };
const sparkLine = vals => { const mx = Math.max(0, ...vals) || 1;
  return '<svg class="dk-spark ln" viewBox="0 0 120 40" preserveAspectRatio="none" aria-hidden="true"><polyline vector-effect="non-scaling-stroke" points="' +
    vals.map((v, i) => (i / (vals.length - 1) * 120).toFixed(1) + ',' + (37 - v / mx * 33).toFixed(1)).join(' ') + '"/></svg>'; };

// ---------- data ----------
// The whole screen is ONE call, bc_tong_quan (supabase/018_bc_tong_quan.sql): one pass over the data, the same rows as the old calls.
// days: every dated day ever; weeks, months, years, the calendar and every change line are sums of it.
// The rows without Ngày XK come back as one row with nhom null: counted in the footnote, in no chart.
// Tất cả: p_loai null for the days, Mã CT and the sổ donut; Loại hình xuất per sổ, so each loại hình can take the colour of its sổ.
let oneCall = true; // false once the server says it has no bc_tong_quan (018 not run yet): not asked again until the page is reloaded
const noFunction = e => e.code === 'PGRST202' || /could not find the function/i.test(e.message || '');
async function dashLoad(loai, nam) {
  const tod = isoToday(), sos = loai ? [loai] : SOK;
  if (oneCall) {
    const a = { p_loai: loai, p_nam: nam, p_hom_nay: tod };
    const p = bcMemo('bc_tong_quan' + JSON.stringify(a), () => Promise.resolve(db.rpc('bc_tong_quan', a)).then(r => { if (r.error) throw r.error; return r.data; }));
    try { return dashData(loai, nam, tod, sos, p.at, await p); }
    catch (e) { if (!noFunction(e)) throw e; oneCall = false; }
  }
  return dashLoadOld(loai, nam, tod, sos);
}

// The 8 to 10 calls bc_tong_quan replaces, for a server that does not have it yet.
async function dashLoadOld(loai, nam, tod, sos) {
  const used = []; // the calls this screen is made of (bcMemo: kept in memory, shared while in flight); the oldest one dates the numbers
  const rpc = (f, a) => { const p = bcMemo(f + JSON.stringify(a), () => fetchAll(() => db.rpc(f, a))); used.push(p); return p; };
  const year = { p_tu: nam + '-01-01', p_den: nam + '-12-31' };
  const xn = (l, nhom, r = year) => rpc('bc_xuat_theo_ngay', { p_loai: l, p_tu: r.p_tu, p_den: r.p_den, p_nhom: nhom });
  const [days, soY, ctY, lhx, ct30, ct30p, tong, phieu] = await Promise.all([
    xn(loai, 'ngay', { p_tu: null, p_den: null }), xn(null, 'so'), xn(loai, 'ct'), Promise.all(sos.map(s => xn(s, 'lhx'))),
    xn(loai, 'ct', { p_tu: addD(tod, -29), p_den: tod }), xn(loai, 'ct', { p_tu: addD(tod, -59), p_den: addD(tod, -30) }),
    rpc('bc_tinh_hinh', { p_loai: loai, p_nhom: 'tong', p_q: '', p_chi_con: false, p_ma_ct: null }),
    (() => { const a = { p_loai: loai, p_tu: null, p_den: null, p_q: '' }, p = bcMemo('bc_phieu8' + JSON.stringify(a), () => Promise.resolve(db.rpc('bc_phieu', a).range(0, 7)).then(r => { if (r.error) throw r.error; return r.data; })); used.push(p); return p; })()]);
  return dashData(loai, nam, tod, sos, Math.min(...used.map(p => p.at)), { days, soY, ctY, lhx: Object.fromEntries(sos.map((s, i) => [s, lhx[i]])), ct30, ct30p, tong, phieu });
}

// The rows, from either way of asking, to what renderDash draws. at: when the (oldest) numbers were fetched.
function dashData(loai, nam, tod, sos, at, raw) {
  const nums = rs => rs.map(r => { for (const k in r) if (/^(kl|sl|so_dong|so_phieu|(kl|sl)_\w+)$/.test(k) && r[k] != null) r[k] = Number(r[k]); return r; });
  const dd = nums(raw.days), cnt = rs => new Set(nums(rs).filter(r => r.nhom).map(r => r.nhom)).size;
  const und = dd.find(r => !r.nhom);
  return { loai, nam, tod, sos, at, days: dd.filter(r => r.nhom).map(r => ({ d: r.nhom.slice(0, 10), k: r.kl, p: r.so_phieu })).sort((a, b) => a.d < b.d ? -1 : 1),
    und: { n: und ? und.so_dong : 0, k: und ? und.kl : 0 }, soY: nums(raw.soY), ctY: nums(raw.ctY), lhx: Object.fromEntries(sos.map(s => [s, nums(raw.lhx[s])])),
    c30: cnt(raw.ct30), c30p: cnt(raw.ct30p), tong: nums(raw.tong)[0] || {}, phieu: nums(raw.phieu) };
}

function dashClear() {
  st.d = null;
  const box = $('#panel-baocao .dash');
  if (box) box.innerHTML = '';
}

// ---------- state ----------
// mode: bars by Tuần / Tháng / Năm; by: the donut by sổ / loại hình xuất; sel: the selected bar; calM, calD: the calendar month and day.
const st = { d: null, mode: 'm', by: 'so', more: false, sel: null, calM: null, calD: null, S: [], nam: null };
let DAYS = [], M = new Map();
const box = () => $('#panel-baocao .dash'), q = s => $(s, box());
const curY = () => +st.d.tod.slice(0, 4);
const yEnd = y => y === curY() ? st.d.tod : y + '-12-31'; // the last day with data for that year
const sumOf = (a, b, k) => DAYS.reduce((t, d) => d >= a && d <= b ? t + M.get(d)[k] : t, 0);
const sumK = (a, b) => sumOf(a, b, 'k'), sumP = (a, b) => sumOf(a, b, 'p');
const inYear = y => DAYS.filter(d => d.startsWith(y + '-'));

// ---------- tooltip (absolute inside the box: a fixed one would be clipped by its overflow) ----------
function showTip(el, html, x, y) {
  const tip = q('.dk-tip'), wrap = q('.dk'), w = wrap.getBoundingClientRect();
  tip.innerHTML = html; tip.hidden = false;
  if (x == null) { const r = el.getBoundingClientRect(); x = r.left + r.width / 2; y = r.top; }
  const tw = tip.offsetWidth, left = Math.max(tw / 2 + 4, Math.min(w.width - tw / 2 - 4, x - w.left));
  tip.style.left = left + 'px'; tip.style.top = Math.max(tip.offsetHeight + 8, y - w.top) + 'px';
}
const hideTip = () => { const t = box() && q('.dk-tip'); if (t) t.hidden = true; };

// ---------- the segmented controls ----------
const seg = (el, items, cur) => { el.innerHTML = items.map(([v, l]) => '<button type="button" role="radio" aria-checked="' + (v === cur) + '" tabindex="' + (v === cur ? 0 : -1) + '" data-v="' + v + '">' + l + '</button>').join(''); };
function segs() {
  seg(q('[data-seg=mode]'), [['w', 'Tuần'], ['m', 'Tháng'], ['y', 'Năm']], st.mode);
  seg(q('[data-seg=by]'), [['so', 'Theo sổ'], ['lhx', 'Loại hình xuất']], st.by);
}
// Arrow keys move along a group; the group is one Tab stop.
function roving(e, el, sel, pick, step = { ArrowLeft: -1, ArrowRight: 1 }) {
  const d = step[e.key]; if (!d) return;
  const all = $$(sel, el), i = all.indexOf(document.activeElement), j = i + d;
  if (i < 0 || j < 0 || j >= all.length) return;
  e.preventDefault(); pick(all[j]);
}

// ---------- Khối lượng xuất ----------
function series() {
  const n = st.nam, end = yEnd(n), tod = st.d.tod;
  if (st.mode === 'm') return Array.from({ length: 12 }, (_, i) => {
    const ym = n + '-' + pad2(i + 1), a = ym + '-01', b = new Date(Date.UTC(n, i + 1, 0)).toISOString().slice(0, 10);
    return { lab: 'T' + (i + 1), name: 'Tháng ' + (i + 1) + '/' + n, short: 'tháng trước', a, b, k: sumK(a, b), p: sumP(a, b), fut: a > tod,
      part: b > tod && a <= tod ? 'tính đến ' + dm(tod) : '', e: tod };
  });
  if (st.mode === 'y') {
    const ys = DAYS.map(d => +d.slice(0, 4)), y0 = Math.min(curY(), ...ys), y1 = Math.max(curY(), ...ys);
    return Array.from({ length: y1 - y0 + 1 }, (_, i) => { const y = y0 + i, a = y + '-01-01', b = y + '-12-31';
      return { lab: String(y), name: 'Năm ' + y, short: 'năm trước', a, b, k: sumK(a, b), p: sumP(a, b), fut: false, part: y === curY() ? 'tính đến ' + dm(tod) : '', e: tod }; });
  }
  const mon = addD(end, -dow(end)); // 12 weeks, the last one holds `end`
  return Array.from({ length: 12 }, (_, i) => {
    const a = addD(mon, (i - 11) * 7), b = addD(a, 6), b2 = b > end ? end : b;
    return { lab: dm(a), name: 'Tuần ' + dm(a) + '–' + dm(b), short: 'tuần trước', a, b, k: sumK(a, b2), p: sumP(a, b2), fut: false, part: b > end ? 'tính đến ' + dm(end) : '', e: end };
  });
}
function heroNums() {
  const n = st.nam, end = yEnd(n);
  if (st.mode === 'w') {
    const a = addD(addD(end, -dow(end)), -77), pa = addD(a, -84);
    return { cap: '12 tuần, ' + dmy(a) + ' – ' + dmy(end), now: sumK(a, end), prev: sumK(pa, addD(a, -1)), vs: 'so với 12 tuần trước đó' };
  }
  const prevEnd = (n - 1) + end.slice(4);
  return { cap: n === curY() ? 'Từ đầu năm ' + n + ' đến ' + dmy(end) : 'Cả năm ' + n, now: sumK(n + '-01-01', end), prev: sumK((n - 1) + '-01-01', prevEnd),
    vs: (n === curY() ? 'so với cùng kỳ ' : 'so với năm ') + (n - 1) };
}
function renderKL() {
  const h = heroNums(), r = dlt(h.now, h.prev);
  q('.dk-cap').textContent = h.cap;
  q('.dk-big').innerHTML = esc(tn(h.now)) + '<small>tấn</small>';
  q('.dk-pillbox').innerHTML = pill(r);
  q('.dk-vs').textContent = r == null ? h.vs + ': chưa có số liệu' : h.vs + ' (' + T(h.prev) + ')';
  const S = st.S = series(), max = Math.max(0, ...S.map(x => x.k)), step = max > 0 ? nice(max / 3) : 0, top = max > 0 ? Math.ceil(max / step) * step : 1;
  // Change against the bar before; a period still running is compared with the same number of days of the one before.
  S.forEach((x, i) => { const p = S[i - 1]; if (!p) return;
    if (x.part) { const days = Math.round((Date.parse(x.e < x.b ? x.e : x.b) - Date.parse(x.a)) / 864e5), pb = addD(p.a, days);
      const pe = pb < p.b ? pb : p.b; x.r = dlt(x.k, sumK(p.a, pe)); x.rp = dlt(x.p, sumP(p.a, pe)); x.vs = 'so với cùng kỳ ' + p.short; }
    else { x.r = dlt(x.k, p.k); x.rp = dlt(x.p, p.p); x.vs = 'so với ' + p.short; } });
  if (st.sel == null || st.sel >= S.length || S[st.sel].fut) { // the current period, else the last one with exports
    const i = S.findLastIndex(x => !x.fut), j = S.findLastIndex(x => !x.fut && x.k > 0);
    st.sel = S[i].k > 0 || j < 0 ? i : j;
  }
  q('.dk-yaxis').innerHTML = step ? [0, 1, 2, 3].map(i => i * step <= top ? '<div style="bottom:' + (i * step / top * 100) + '%"><span>' + (i ? esc(AX.format(i * step / 1000)) : '0') + '</span></div>' : '').join('') : '';
  const cols = q('.dk-cols');
  cols.dataset.mode = st.mode;
  cols.setAttribute('aria-label', 'Khối lượng xuất theo ' + { m: 'tháng', w: 'tuần', y: 'năm' }[st.mode] + ', đơn vị tấn. Mũi tên trái phải để chọn cột.');
  cols.innerHTML = S.map((x, i) => {
    const on = i === st.sel, f = x.k / top, big = f >= .16;
    const lbl = x.name + (x.part ? ' (' + x.part + ')' : '') + ': ' + T(x.k) + ', ' + INT.format(x.p) + ' phiếu' +
      (x.fut ? ', chưa đến' : x.r == null ? '' : ', ' + (x.r > 0 ? 'tăng ' : x.r < 0 ? 'giảm ' : 'không đổi ') + (x.r ? PC.format(Math.abs(x.r)) + ' ' : '') + x.vs);
    return '<div class="dk-col" style="--i:' + i + '"><div class="dk-slot" style="--f:' + f.toFixed(4) + '">' +
      (on && !x.fut ? '<span class="dk-over" aria-hidden="true">' + pill(x.r) + '</span>' + (x.k && !big ? '<span class="dk-val">' + esc(tn(x.k)) + '</span>' : '') : '') +
      '<button type="button" role="radio" class="dk-hit' + (x.fut ? ' future' : '') + '" aria-checked="' + on + '" tabindex="' + (on ? 0 : -1) + '"' + (x.fut ? ' aria-disabled="true"' : '') +
      ' data-i="' + i + '" aria-label="' + esc(lbl) + '"><span class="dk-bar' + (x.k ? '' : ' zero') + '">' + (on && x.k && big ? '<span class="dk-inval">' + esc(tn(x.k)) + '</span>' : '') + '</span></button></div>' +
      '<span class="dk-lab' + (on ? ' on' : '') + '" aria-hidden="true">' + esc(x.lab) + '</span></div>';
  }).join('');
  renderKpi12();
}
function renderKpi12() {
  const S = st.S, x = S[st.sel], nm = x.name.charAt(0).toLowerCase() + x.name.slice(1);
  q('.dk-k1l').textContent = 'KL xuất, ' + nm;
  q('.dk-k1n').innerHTML = esc(tn(x.k)) + '<small>tấn</small>';
  q('.dk-k1c').innerHTML = x.fut ? '' : pill(x.r) + (x.vs ? '<span class="dk-sm">' + esc(x.vs) + '</span>' : '');
  q('.dk-k1s').innerHTML = sparkBars(S.map(v => v.k), st.sel);
  q('.dk-k2l').textContent = 'Số phiếu, ' + nm;
  q('.dk-k2n').textContent = INT.format(x.p);
  q('.dk-k2c').innerHTML = x.fut ? '' : pill(x.rp) + (x.vs ? '<span class="dk-sm">' + esc(x.vs) + '</span>' : '');
  q('.dk-k2s').innerHTML = sparkBars(S.map(v => v.p), st.sel);
}
const barTip = b => { const x = st.S[b.dataset.i];
  showTip(b, esc(x.name) + (x.part ? ' <span>' + esc(x.part) + '</span>' : '') + '<span>' + (x.fut ? 'Chưa đến' : esc(T(x.k)) + ', ' + INT.format(x.p) + ' phiếu') + '</span>' +
    (x.r != null && !x.fut && x.r ? '<span>' + (x.r > 0 ? '▲ ' : '▼ ') + PC.format(Math.abs(x.r)) + ' ' + esc(x.vs) + '</span>' : '')); };

// ---------- Lịch xuất kho ----------
function renderCal() {
  const n = st.nam, tod = st.d.tod;
  if (!st.calM || +st.calM.slice(0, 4) !== n) st.calM = n === curY() ? tod.slice(0, 7) : n + '-12';
  const ym = st.calM, [y, m] = ym.split('-').map(Number), first = ym + '-01', start = addD(first, -dow(first));
  q('.dk-calm').textContent = 'Tháng ' + m + ', ' + y;
  q('.dk-cprev').disabled = m === 1; q('.dk-cnext').disabled = m === 12 || ym >= tod.slice(0, 7);
  // KL steps: quartiles of the year's export days
  const ks = inYear(n).map(d => M.get(d).k).filter(k => k > 0).sort((a, b) => a - b);
  const qs = [.25, .5, .75].map(p => ks[Math.floor(p * (ks.length - 1))] ?? 0);
  const lvl = k => !k ? 0 : k <= qs[0] ? 1 : k <= qs[1] ? 2 : k <= qs[2] ? 3 : 4;
  if (!st.calD || !st.calD.startsWith(ym)) { // the latest export day of the month, else its first day
    const ds = DAYS.filter(d => d.startsWith(ym) && d <= tod && M.get(d).k > 0); st.calD = ds.at(-1) || (first <= tod ? first : null);
  }
  q('.dk-cal').innerHTML = Array.from({ length: 42 }, (_, i) => {
    const d = addD(start, i);
    if (!d.startsWith(ym)) return '<span class="dk-day hatch" aria-hidden="true"></span>';
    const dd = +d.slice(8), x = M.get(d);
    if (d > tod) return '<span class="dk-day hatch fut" aria-hidden="true">' + dd + '</span>';
    const on = d === st.calD, lb = dd + ' tháng ' + m + (d === tod ? ', hôm nay' : '') + ': ' + (x && x.k ? T(x.k) + ', ' + INT.format(x.p) + ' phiếu' : 'không xuất kho');
    return '<button type="button" class="dk-day s' + lvl(x && x.k) + (d === tod ? ' today' : '') + '" data-d="' + d + '" aria-pressed="' + on + '" tabindex="' + (on ? 0 : -1) + '" aria-label="' + esc(lb) + '">' + dd + '</button>';
  }).join('');
  // The stat box: the picked day against the average export day of the year
  const d = st.calD, x = d && M.get(d), avg = ks.length ? ks.reduce((a, b) => a + b, 0) / ks.length : 0;
  q('.dk-stat').innerHTML = !d ? '<span class="dk-l">Tháng này chưa đến.</span>' :
    '<div><div class="dk-l">' + THU[dow(d)] + ', ' + dmy(d) + '</div><div class="dk-k">' + (x && x.k ? esc(tn(x.k)) + '<small>tấn</small>' : 'Không xuất') + '</div></div>' +
    '<div class="dk-r">' + (x && x.k ? pill(dlt(x.k, avg)) : '') + '<div class="dk-l">' + INT.format(x ? x.p : 0) + ' phiếu' + (x && x.k ? ', ngày TB ' + esc(T(avg)) : '') + '</div></div>';
}
function calStep(n) { const [y, m] = st.calM.split('-').map(Number), m2 = m + n; if (m2 < 1 || m2 > 12) return; st.calM = y + '-' + pad2(m2); st.calD = null; renderCal(); }

// ---------- Tóm tắt: plain rules over the numbers, no AI ----------
function renderSum() {
  const d = st.d, n = st.nam, tod = d.tod, kY = sumK(n + '-01-01', yEnd(n)), out = [];
  const sos = d.soY.filter(r => SOK.includes(r.nhom)), phY = sum(sos.filter(r => !d.loai || r.nhom === d.loai), 'so_phieu'), all = sum(sos, 'kl');
  if (!d.loai) {
    const top = sos.slice().sort((a, b) => b.kl - a.kl)[0];
    out.push('Năm ' + n + ' đã xuất <b>' + T(kY) + '</b> qua ' + INT.format(phY) + ' phiếu.' + (top && top.kl ? ' Sổ ' + SO[top.nhom] + ' xuất nhiều nhất, chiếm ' + PC.format(kY ? top.kl / kY : 0) + ' khối lượng.' : ''));
  } else out.push('Sổ ' + SO[d.loai] + ' năm ' + n + ' đã xuất <b>' + T(kY) + '</b> qua ' + INT.format(phY) + ' phiếu, bằng ' + PC.format(all ? kY / all : 0) + ' khối lượng của cả ba sổ.');
  const ms = Array.from({ length: 12 }, (_, i) => sumK(n + '-' + pad2(i + 1) + '-01', n + '-' + pad2(i + 1) + '-31')), best = ms.indexOf(Math.max(...ms));
  if (ms[best] > 0) out.push('Tháng xuất nhiều nhất là tháng ' + (best + 1) + ' với <b>' + T(ms[best]) + '</b>.');
  if (n === curY()) { // this month so far against the same days of last month
    const [y, m] = tod.split('-').map(Number), a = tod.slice(0, 8) + '01', pm = m === 1 ? (y - 1) + '-12' : y + '-' + pad2(m - 1);
    const pEnd = pm + '-' + pad2(Math.min(+tod.slice(8), new Date(Date.UTC(+pm.slice(0, 4), +pm.slice(5), 0)).getUTCDate())), now = sumK(a, tod), prev = sumK(pm + '-01', pEnd), r = dlt(now, prev);
    out.push('Từ 1 đến ' + dm(tod) + ' xuất ' + T(now) + (r == null ? '; cùng kỳ tháng trước không xuất.' : r ? ', ' + (r > 0 ? 'tăng ' : 'giảm ') + PC.format(Math.abs(r)) + ' so với cùng kỳ tháng ' + +pm.slice(5) + ' (' + T(prev) + ').' : ', bằng cùng kỳ tháng ' + +pm.slice(5) + '.'));
  }
  const top = d.ctY.slice().sort((a, b) => b.kl - a.kl)[0];
  if (top && top.kl > 0) out.push('Công trình nhận nhiều nhất: ' + (top.nhom ? esc(top.ten || '') + ' (' + esc(top.nhom) + ')' : 'các dòng chưa có Mã CT') + ', <b>' + T(top.kl) + '</b>, chiếm ' + PC.format(kY ? top.kl / kY : 0) + '.');
  q('.dk-key').innerHTML = out[0]; // the one key sentence, large; the others beside it
  const rest = out.slice(1), ps = q('.dk-prose');
  ps.innerHTML = rest.map((s, i) => '<p' + (i > 1 && !st.more ? ' hidden' : '') + '>' + s + '</p>').join('');
  const mb = q('.dk-more');
  mb.hidden = rest.length <= 2; mb.setAttribute('aria-expanded', st.more); mb.textContent = st.more ? 'Thu gọn' : 'Xem thêm';
  // Công trình đang xuất: the last 30 days against the 30 before, whatever year is picked; the line is the KL of each of the 30 days
  q('.dk-k3n').textContent = INT.format(d.c30);
  q('.dk-k3c').innerHTML = chip(dlt(d.c30, d.c30p)) + '<span class="dk-sm">30 ngày qua; trước đó ' + INT.format(d.c30p) + '</span>';
  q('.dk-k3s').innerHTML = sparkLine(Array.from({ length: 30 }, (_, i) => (M.get(addD(tod, i - 29)) || { k: 0 }).k));
}

// ---------- Tỷ trọng khối lượng (of the picked year) ----------
function slices() {
  const d = st.d;
  if (st.by === 'so') return SOK.map(s => ({ key: s, name: SO[s], k: (d.soY.find(r => r.nhom === s) || {}).kl || 0, col: COL[s], dim: !!d.loai && d.loai !== s }));
  // Loại hình: the main loại hình of each sổ keeps its sổ colour, the rest fold into Khác
  const kl = {}, home = {};
  for (const s of d.sos) {
    const rs = d.lhx[s].filter(r => r.kl > 0).sort((a, b) => b.kl - a.kl);
    rs.forEach(r => { const k = r.nhom == null ? '' : r.nhom; kl[k] = (kl[k] || 0) + r.kl; });
    if (rs[0]) home[rs[0].nhom == null ? '' : rs[0].nhom] = s;
  }
  const main = [], rest = [], nm = k => k === '' ? '(trống)' : sentence(k);
  Object.entries(kl).sort((a, b) => b[1] - a[1]).forEach(([k, v], i) => (home[k] != null ? main : rest).push({ key: 'l' + i, name: nm(k), k: v, col: COL[home[k]] }));
  if (rest.length) main.push({ key: 'other', name: 'Khác (' + rest.length + ' loại hình)', k: rest.reduce((t, r) => t + r.k, 0), col: COL.OTHER, note: rest.map(r => r.name + ' ' + T(r.k)).join('; ') });
  return main;
}
// ---------- the ring: % đã xuất inside, the shares of the year (sổ / loại hình) as arcs around it ----------
const pt = (r, t) => (200 + r * Math.sin(t)).toFixed(2) + ' ' + (200 - r * Math.cos(t)).toFixed(2);
const arc = (r, a, b) => b - a >= 2 * Math.PI - 1e-3 ? 'M' + pt(r, 0) + 'A' + r + ' ' + r + ' 0 0 1 ' + pt(r, Math.PI) + 'A' + r + ' ' + r + ' 0 0 1 ' + pt(r, 2 * Math.PI - .001)
  : 'M' + pt(r, a) + 'A' + r + ' ' + r + ' 0 ' + (b - a > Math.PI ? 1 : 0) + ' 1 ' + pt(r, b);
let SL = [], ALL = 0;
const share = x => ALL ? x.k / ALL : 0;
function renderRing() {
  const S = SL = slices().filter(x => x.k > 0 || st.by === 'so'), live = S.filter(x => x.k > 0), d = st.d, RS = 160, RP = 128;
  ALL = S.reduce((t, x) => t + x.k, 0);
  const t = d.tong, l = n6(t.kl_lenh), x = n6(t.kl_xuat), con = n6(t.kl_con), pct = pctDone(l, x, con); // the ONE place the % đã xuất is worked out
  let ang = 0;
  const cap = .044 + .014, arcs = S.map(v => { // round caps add their own length: shrink each arc by it, a sliver stays visible
    const span = ALL ? v.k / ALL * 2 * Math.PI : 0, a0 = ang; ang += span;
    if (!span) return '';
    let a = a0 + cap, b = a0 + span - cap;
    if (live.length === 1) { a = 0; b = 2 * Math.PI; } else if (b - a < .012) { const m = a0 + span / 2; a = m - .006; b = m + .006; }
    return '<path class="dk-slice" pathLength="1" data-k="' + v.key + '" d="' + arc(RS, a, b) + '" stroke="' + v.col + '"' + (v.dim ? ' opacity=".3"' : '') + '/>';
  }).join('');
  const gap = [[.45, Math.PI / 2 - .3], [Math.PI / 2 + .3, Math.PI - .3], [Math.PI + .3, 2 * Math.PI - .45]];
  const f = l > 0 ? Math.min(1, x / l) : 0, byName = st.by === 'so' ? 'THEO SỔ' : 'THEO LOẠI HÌNH';
  q('.dk-ring svg').innerHTML = gap.map(([a, b]) => '<path class="dk-outer" d="' + arc(190, a, b) + '"/>').join('') +
    '<text x="200" y="15" text-anchor="middle">' + byName + '</text><text x="200" y="396" text-anchor="middle">' + (con < 0 ? 'XUẤT VƯỢT' : 'CÒN LẠI') + '</text>' +
    '<text transform="translate(394 200) rotate(90)" text-anchor="middle">ĐÃ XUẤT</text>' +
    '<circle class="dk-track" cx="200" cy="200" r="' + RS + '" stroke-width="14"/>' + arcs +
    '<circle class="dk-track" cx="200" cy="200" r="' + RP + '" stroke-width="6"/>' + (f > 0 ? '<path class="dk-prog" pathLength="1" d="' + arc(RP, 0, f * 2 * Math.PI) + '"/>' : '');
  q('.dk-ring svg').setAttribute('aria-label', (l > 0 ? 'Đã xuất ' + pct + ' khối lượng lệnh: ' + T(x) + ' trên ' + T(l) + '. ' : 'Chưa có khối lượng lệnh. ') + 'Tỷ trọng khối lượng xuất năm ' + st.nam + (st.by === 'so' ? ' theo sổ' : ' theo loại hình xuất') + ': ' + (ALL ? S.map(v => v.name + ' ' + PC.format(share(v))).join(', ') : 'chưa có số liệu') + '.');
  q('.dk-mv').textContent = pct;
  q('.dk-ml').textContent = l > 0 ? 'đã xuất / KL lệnh' : 'chưa có khối lượng lệnh';
  q('.dk-ms').textContent = l > 0 ? T(x) + ' / ' + T(l) + (con < 0 ? ', vượt ' + T(-con) : ', còn lại ' + T(con)) : '';
  q('.dk-legend').innerHTML = S.map(v => '<button type="button" data-k="' + v.key + '"><i style="background:' + v.col + '"></i><span class="nm">' + esc(v.name) + '</span><span class="pc">' + PC.format(share(v)) + '</span></button>').join('');
  // Tỷ trọng theo sổ (small card): always by sổ; the filtered sổ alone when one is picked. Told in words and order, not colour alone.
  const sos = SOK.map(k => ({ k, v: (d.soY.find(r => r.nhom === k) || {}).kl || 0 })), tot = sum(sos, 'v'), top = d.loai ? sos.find(o => o.k === d.loai) : sos.slice().sort((a, b) => b.v - a.v)[0];
  q('.dk-k4l').textContent = 'Tỷ trọng theo sổ, năm ' + st.nam;
  q('.dk-k4n').textContent = tot ? PC.format(top.v / tot) : '—';
  q('.dk-k4c').innerHTML = '<span class="dk-sm">' + (tot ? 'Sổ ' + esc(SO[top.k]) + (d.loai ? ', trong cả ba sổ' : ', nhiều nhất') : 'Chưa có số liệu') + '</span>';
  q('.dk-k4s').innerHTML = '<div class="dk-stack" role="img" aria-label="' + esc(sos.map(o => SO[o.k] + ' ' + PC.format(tot ? o.v / tot : 0)).join(', ')) + '">' +
    sos.map(o => '<i style="flex:' + (tot ? o.v : 1) + ';background:' + COL[o.k] + '"></i>').join('') + '</div><div class="dk-stl" aria-hidden="true">' + sos.map(o => '<span>' + o.k + ' ' + PC.format(tot ? o.v / tot : 0) + '</span>').join('') + '</div>';
}
function sliceHl(k, el, ev) {
  const ring = q('.dk-ring');
  ring.classList.toggle('hl', !!k);
  $$('.dk-slice', ring).forEach(c => c.classList.toggle('on', c.dataset.k === k));
  $$('.dk-legend button', box()).forEach(b => b.classList.toggle('on', b.dataset.k === k));
  const x = k && SL.find(s => s.key === k);
  if (!x) return hideTip();
  const html = esc(x.name) + '<span>' + esc(T(x.k)) + ' (' + PC.format(share(x)) + ')</span>' + (x.note ? '<span>' + esc(x.note) + '</span>' : '');
  if (ev) showTip(el, html, ev.clientX, ev.clientY - 6); else showTip(el, html);
}

// ---------- Phiếu xuất gần đây ----------
function renderPh() {
  const d = st.d;
  const ago = s => { if (!s) return 'chưa có ngày'; const n = Math.round((Date.parse(d.tod) - Date.parse(s)) / 864e5); return n <= 0 ? 'hôm nay' : n === 1 ? 'hôm qua' : n + ' ngày trước'; };
  q('.dk-plist').innerHTML = d.phieu.length ? d.phieu.map((p, i) => {
    const ten = p.ten_ct || '(không có tên CT)', day = p.ngay_xk ? p.ngay_xk.slice(0, 10) : '';
    return '<li><div class="dk-pm"><span class="dk-px">' + esc(p.so_pxk) + '</span><span class="dk-sochip ' + esc(p.loai) + '" title="' + esc(SO[p.loai] || p.loai) + '">' + esc(p.loai) + '</span></div>' +
      '<div class="dk-pr"><span class="dk-pkl">' + esc(T(p.kl)) + '</span></div>' +
      '<div class="dk-dt">' + (day ? dmy(day) + ', ' : '') + ago(day) + ', ' + INT.format(p.so_dong) + ' dòng<span class="dk-ct" title="' + esc(ten) + '"> · ' + esc(ten) + '</span></div>' +
      '<button type="button" class="dk-btn dk-print" data-i="' + i + '" aria-label="In phiếu ' + esc(p.so_pxk) + ', sổ ' + esc(SO[p.loai] || p.loai) + '">In phiếu</button></li>';
  }).join('') : '<li class="dk-none">Chưa có phiếu nào.</li>';
}

// ---------- the page ----------
const SKEL = () => '<div class="dk">' +
  '<header class="dk-top"><p class="dk-hi">' + (($('#user-email') || {}).textContent ? 'Xin chào, ' + esc($('#user-email').textContent) : 'Xin chào') + '</p>' +
    '<nav class="dk-nav" aria-label="Đến phần"><button type="button" data-go=".dk-hero" aria-current="true">Tổng quan</button><button type="button" data-go=".dk-c-kl">Theo tháng</button>' +
    '<button type="button" data-go=".dk-c-cal">Lịch</button><button type="button" data-go=".dk-c-ph">Phiếu</button></nav>' +
    '<button class="dk-round" type="button" data-act="reload" aria-label="Tải lại số liệu" title="Tải lại"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v4h-4"/></svg></button></header>' +
  '<section class="dk-hero" aria-labelledby="dk-h-ring"><h2 id="dk-h-ring" class="sr-only">Đã xuất so với lệnh và tỷ trọng khối lượng</h2>' +
    '<div class="dk-ring"><svg viewBox="0 0 400 400" role="img"></svg><div class="dk-mid" aria-hidden="true"><b class="dk-mv"></b><span class="dk-ml"></span><span class="dk-ms"></span></div></div>' +
    '<div class="dk-rctl"><div class="dk-seg" role="radiogroup" aria-label="Chia theo" data-seg="by"></div><div class="dk-legend" role="group" aria-label="Chú giải"></div></div></section>' +
  '<div class="dk-kpis">' +
    '<div class="dk-kpi"><div class="dk-kl dk-k1l"></div><div class="dk-num dk-k1n"></div><div class="dk-ex dk-k1c"></div><div class="dk-k1s"></div></div>' +
    '<div class="dk-kpi"><div class="dk-kl dk-k2l"></div><div class="dk-num dk-k2n"></div><div class="dk-ex dk-k2c"></div><div class="dk-k2s"></div></div>' +
    '<div class="dk-kpi"><div class="dk-kl">Công trình đang xuất</div><div class="dk-num dk-k3n"></div><div class="dk-ex dk-k3c"></div><div class="dk-k3s"></div></div>' +
    '<div class="dk-kpi"><div class="dk-kl dk-k4l"></div><div class="dk-num dk-k4n"></div><div class="dk-ex dk-k4c"></div><div class="dk-k4s"></div></div></div>' +
  '<section class="dk-band" aria-labelledby="dk-h-sum"><div class="dk-keybox"><h2 id="dk-h-sum" class="dk-eyebrow">Tóm tắt <span>(tính tự động từ số liệu)</span></h2><p class="dk-key"></p></div>' +
    '<div class="dk-side"><div class="dk-prose" id="dk-prose"></div><button class="dk-more" type="button" aria-expanded="false" aria-controls="dk-prose">Xem thêm</button></div>' +
    '<button class="dk-all" type="button">Xem tất cả phiếu</button></section>' +
  '<section class="dk-card dk-c-kl" aria-labelledby="dk-h-kl"><div class="dk-head"><h2 id="dk-h-kl">Khối lượng xuất</h2><div class="dk-seg" role="radiogroup" aria-label="Chia theo" data-seg="mode"></div></div>' +
    '<p class="dk-sub dk-cap"></p><div class="dk-hero2"><span class="dk-big"></span><span class="dk-pillbox"></span><span class="dk-vs"></span></div>' +
    '<div class="dk-plot"><div class="dk-yaxis" aria-hidden="true"></div><div class="dk-cols" role="radiogroup"></div></div></section>' +
  '<section class="dk-card dk-c-cal" aria-labelledby="dk-h-cal"><div class="dk-head"><h2 id="dk-h-cal">Lịch xuất kho</h2><div class="dk-mnav">' +
    '<button class="dk-icon dk-cprev" type="button" aria-label="Tháng trước">‹</button><b class="dk-calm" id="dk-cm" aria-live="polite"></b><button class="dk-icon dk-cnext" type="button" aria-label="Tháng sau">›</button></div></div>' +
    '<div class="dk-calwrap"><div class="dk-dow" aria-hidden="true"><span>T2</span><span>T3</span><span>T4</span><span>T5</span><span>T6</span><span>T7</span><span>CN</span></div>' +
    '<div class="dk-cal" role="group" aria-labelledby="dk-h-cal dk-cm"></div>' +
    '<div class="dk-calkey" aria-hidden="true">Ít <i style="background:#4b74e2"></i><i style="background:#6e93f2"></i><i style="background:#94b2fb"></i><i style="background:#c9d9ff"></i> Nhiều <span class="dk-keyh"></span> Chưa đến</div></div>' +
    '<div class="dk-stat" aria-live="polite"></div></section>' +
  '<section class="dk-card dk-c-ph" aria-labelledby="dk-h-ph"><div class="dk-head"><h2 id="dk-h-ph">Phiếu xuất gần đây</h2></div>' +
    '<ul class="dk-plist" aria-labelledby="dk-h-ph"></ul></section>' +
  '</div><div class="dk-tip" aria-hidden="true" hidden></div>';
const msg = (d, nam) => '<p class="dk-msg" role="note">' + (d.days.length || !d.und.n ? 'Chưa có dữ liệu xuất kho' + (d.days.length ? ' năm ' + nam : '') + (d.loai ? ' trong sổ ' + esc(SO[d.loai]) : '') + '.'
  : 'Chưa có dòng xuất kho nào có Ngày XK' + (d.loai ? ' trong sổ ' + esc(SO[d.loai]) : '') + ', nên chưa vẽ được biểu đồ.') + '</p>';

let introT; // the charts draw themselves for about 5 s each time the Báo cáo tab is opened (and on the first draw)
let introAt = 0;
function introOn() { const b = box(); if (!b) return; introAt = Date.now(); b.style.setProperty('--el', '0s'); b.classList.add('dk-intro'); clearTimeout(introT); introT = setTimeout(() => b.classList.remove('dk-intro'), 5600); }
HOOKS.tab.push(tab => { if (tab === 'baocao') { introOn(); const b = box(); if (b) countUp(b); } }); // the numbers count up on every visit, not only after a data load
// Odometer: the big numbers count up from 0 to their value while the intro runs (Vietnamese format kept: 14.564, 35,5%, 427).
function countUp(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const DUR = 2300; // time is read from introAt, so a redraw in the middle of the intro continues the count instead of restarting it
  $$('.dk-mv, .dk-num, .dk-big, .dk-k4n', root).forEach(el => {
    const n = el.firstChild; if (!n || n.nodeType !== 3) return;
    const txt = n.nodeValue, m = txt.match(/^(\D*)(\d[\d.]*(?:,\d+)?)(.*)$/); if (!m) return;
    const to = parseFloat(m[2].replace(/\./g, '').replace(',', '.')), dec = (m[2].split(',')[1] || '').length;
    if (!isFinite(to) || to === 0) return;
    const fmt = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    const step = () => {
      if (!n.isConnected) return;
      const p = Math.min(1, (Date.now() - introAt) / DUR), e = 1 - (1 - p) ** 3;
      n.nodeValue = p >= 1 ? txt : m[1] + fmt.format(to * e) + m[3];
      if (p < 1) requestAnimationFrame(step);
    };
    step();
  });
}
function renderDash(d) {
  const b = box(), now = new Date(d.at); // when the numbers were fetched
  // the same Sổ and year are already on screen (a reload of stale numbers, "Tải lại"): swapped in place, not drawn in from 0 again
  const same = st.d && st.d.loai === d.loai && st.d.nam === d.nam && b.querySelector('.dk-ring');
  dashClear();
  Object.assign(bc, { rows: [], cols: [] }); // the block copy has no table behind it here
  if (cellSel.key === 'baocao') cellSel.a = null;
  $$('#panel-baocao .bc-body thead, #panel-baocao .bc-body tbody, #panel-baocao .bc-body tfoot').forEach(t => { t.innerHTML = ''; });
  DAYS = d.days.map(x => x.d); M = new Map(d.days.map(x => [x.d, x]));
  if (st.nam !== d.nam) st.calM = null;
  Object.assign(st, { d, nam: d.nam, sel: null, calD: null });
  const yearHas = inYear(d.nam).length > 0;
  const foot = '<p class="dk-foot"><span>Số liệu lúc ' + hhmm(d.at) + ' ' + vnDate(now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate())) + '.' +
    (d.und.n ? ' Khối lượng theo thời gian không gồm ' + INT.format(d.und.n) + ' dòng xuất kho chưa có Ngày XK (' + T(d.und.k) + ').' : '') + '</span>' +
    '<button class="dk-btn" type="button" data-act="reload">Tải lại</button></p>';
  b.innerHTML = yearHas ? SKEL() + foot : msg(d, d.nam) + foot;
  wire(b);
  if (yearHas && !same) introOn(); // a new picture: the intro starts from 0 now, not from the moment the tab was clicked
  else if (b.classList.contains('dk-intro')) b.style.setProperty('--el', (Date.now() - introAt) / 1000 + 's'); // a redraw mid-intro continues the same timeline instead of restarting it
  if (!yearHas) return fitTable();
  segs(); renderKL(); renderCal(); renderSum(); renderRing(); renderPh();
  if (b.classList.contains('dk-intro')) countUp(b);
  fitTable();
}

function openAll() { // the "Danh sách phiếu xuất kho" report, same Sổ filter
  const p = $('#panel-baocao');
  bc.rep = 'ph'; sessionStorage.setItem('bc', 'ph'); $('input[name=bc][value=ph]', p).checked = true; bc.ph.page = 0;
  showRep(); loadBc();
  $('.table-wrap', p).focus();
}

// One set of listeners on the box for good: every part below is drawn again with innerHTML.
function wire(b) {
  if (b.dk) return;
  b.dk = true;
  b.addEventListener('click', e => {
    const t = e.target, g = t.closest('[data-seg] button');
    if (g) { const k = g.parentElement.dataset.seg; st[k] = g.dataset.v; if (k === 'mode') st.sel = null; segs(); k === 'mode' ? renderKL() : renderRing(); return q('[data-seg=' + k + '] [data-v="' + g.dataset.v + '"]').focus(); }
    const go = t.closest('[data-go]');
    if (go) { // the pill navigation: scroll the box to that part
      $$('[data-go]', b).forEach(n => n.toggleAttribute('aria-current', n === go)); if (go.hasAttribute('aria-current')) go.setAttribute('aria-current', 'true');
      const el = q(go.dataset.go);
      return b.scrollTo({ top: el.getBoundingClientRect().top - b.getBoundingClientRect().top + b.scrollTop - 12, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
    const c = t.closest('.dk-hit');
    if (c) { if (st.S[c.dataset.i].fut) return; st.sel = +c.dataset.i; renderKL(); return q('.dk-hit[data-i="' + c.dataset.i + '"]').focus(); }
    const dy = t.closest('.dk-day[data-d]');
    if (dy) { st.calD = dy.dataset.d; renderCal(); return q('.dk-day[data-d="' + dy.dataset.d + '"]').focus(); }
    if (t.closest('.dk-cprev')) return calStep(-1);
    if (t.closest('.dk-cnext')) return calStep(1);
    if (t.closest('.dk-more')) { st.more = !st.more; return renderSum(); }
    const pr = t.closest('.dk-print');
    if (pr) { const p = st.d.phieu[pr.dataset.i]; return openPhieu(p.so_pxk, p.loai); }
    if (t.closest('.dk-all')) openAll();
  });
  b.addEventListener('keydown', e => {
    if (e.key === 'Escape') return hideTip();
    const g = e.target.closest('[data-seg]'), c = e.target.closest('.dk-cols'), cal = e.target.closest('.dk-cal');
    if (g) roving(e, g, 'button', x => x.click());
    else if (c) roving(e, c, '.dk-hit:not(.future)', x => x.click());
    else if (cal) roving(e, cal, 'button', x => x.click(), { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 });
  });
  const over = e => {
    const h = e.target.closest('.dk-hit'), lg = e.target.closest('.dk-legend button'), sl = e.target.closest('.dk-slice');
    if (h) barTip(h); else if (lg) sliceHl(lg.dataset.k, lg); else if (sl) sliceHl(sl.dataset.k, sl, e);
  };
  b.addEventListener('mouseover', over); b.addEventListener('focusin', over);
  b.addEventListener('mousemove', e => { const sl = e.target.closest('.dk-slice'); if (sl) sliceHl(sl.dataset.k, sl, e); });
  const out = e => { if (e.target.closest('.dk-hit, .dk-slice, .dk-legend button')) { sliceHl(null); hideTip(); } };
  b.addEventListener('mouseout', out); b.addEventListener('focusout', out);
  b.addEventListener('scroll', () => { // a keyboard-focused bar or legend entry scrolled into view keeps its tooltip, in its new place
    const a = document.activeElement;
    if (a && a.matches('.dk-hit, .dk-legend button') && b.contains(a)) over({ target: a }); else hideTip();
  });
}

Object.assign(window, { dashLoad, renderDash, dashClear });
})();
