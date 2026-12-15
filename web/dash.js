'use strict';
// Kho TP-BTP: Báo cáo > Tổng quan. Needs core.js and baocao.js.

// ---------- Báo cáo > Tổng quan: a dashboard over the same bc_* RPCs; charts by Chart.js, which is optional ----------
// Chart marks use the sổ hues lifted a step: as a set, the band colours fail the colour checks (XCT and GCN too close,
// too dark); these pass (dataviz palette validator, all pairs). Bands and buttons keep the band colours.
const SO_HUE = { XCT: '#2f6db0', DC: '#b8620f', GCN: '#1a8a6e' };
const SLATE = '#3d4b59', OTHER = '#9aa5b0'; // one series over all sổ; the "Khác" bar
const CHG = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const DASH_COLS = [SOC, c('ma_ct', 'Mã CT'), c('ten_ct', 'Tên CT'), c('so_dong', 'Số mã STT', 'num'), c('kl_lenh', 'KL lệnh', 'num'),
  c('kl_xuat', 'KL đã xuất', 'num'), c('kl_con', 'KL còn lại', 'num'), c('pct', '% đã xuất', 'pct')];
const dash = { charts: [], rows: [], sort: { k: 'kl_lenh', dir: -1 } };

// Every call at once. Tất cả: the months per sổ (their sum is the total), for the stacked chart.
// Số phiếu per year from the 'so' grouping: a phiếu counts once per (sổ, Số PXK), so the sổ rows add up.
async function dashLoad(loai, nam) {
  const rpc = (f, a) => fetchAll(() => db.rpc(f, a));
  const th = n => rpc('bc_tinh_hinh', { p_loai: loai, p_nhom: n, p_q: '', p_chi_con: false, p_ma_ct: null });
  const xn = (y, n, den = '-12-31') => rpc('bc_xuat_theo_ngay', { p_loai: loai, p_tu: y + '-01-01', p_den: y + den, p_nhom: n });
  const ytd = nam === new Date().getFullYear() ? isoToday().slice(4) : '-12-31'; // this year: compare with the same period last year
  const sos = loai ? [loai] : Object.keys(SO);
  const [tong, ct, months, prev, soN, soP, ctN, lhxN] = await Promise.all([th('tong'), th('ct'),
    Promise.all(sos.map(s => rpc('bc_theo_thang', { p_loai: s, p_nam: nam }))), rpc('bc_theo_thang', { p_loai: loai, p_nam: nam - 1 }),
    xn(nam, 'so'), xn(nam - 1, 'so', ytd), xn(nam, 'ct'), xn(nam, 'lhx')]);
  const nums = rs => rs.map(r => { for (const k in r) if (/^(kl|sl|so_)/.test(k) && r[k] != null) r[k] = Number(r[k]); return r; });
  const byMonth = rs => Array.from({ length: 12 }, (_, i) => (nums(rs).find(r => +r.thang === i + 1) || {}).kl || 0);
  return { loai, nam, sos, ytd: ytd !== '-12-31', tong: nums(tong)[0] || {}, ct: nums(ct), months: months.map(byMonth), prev: byMonth(prev),
    soN: nums(soN), soP: nums(soP), ctN: nums(ctN), lhxN: nums(lhxN) };
}

function dashClear() {
  dash.charts.splice(0).forEach(ch => ch.destroy());
  const d = $('#panel-baocao .dash');
  if (d) d.innerHTML = '';
}

function renderDash(d) {
  const p = $('#panel-baocao'), box = $('.dash', p), { loai, nam, sos } = d, prevY = nam - 1;
  dashClear();
  $$('.bc-body thead, .bc-body tbody, .bc-body tfoot', p).forEach(t => { t.innerHTML = ''; }); // one table behind the block copy
  const t = d.tong, l = n6(t.kl_lenh), x = n6(t.kl_xuat), con = n6(t.kl_con);
  const klN = sum(d.soN, 'kl'), klP = sum(d.soP, 'kl'), phN = sum(d.soN, 'so_phieu'), phP = sum(d.soP, 'so_phieu');
  // Change against the year before; with nothing that year there is no ratio to show.
  const chg = (a, b) => {
    if (!(b > 0)) return '<dd class="chg">— (' + (d.ytd ? 'cùng kỳ ' : 'năm ') + prevY + ': 0)</dd>';
    const r = a / b - 1, k = r > 0 ? ' up' : r < 0 ? ' down' : '';
    return '<dd class="chg' + k + '"><span aria-hidden="true">' + (r > 0 ? '▲ ' : r < 0 ? '▼ ' : '') + '</span>' + esc(CHG.format(r)) + (d.ytd ? ' so với cùng kỳ ' : ' so với ') + prevY + '</dd>';
  };
  const card = (label, v, sub) => '<div class="kcard"><dt>' + label + '</dt><dd class="kv">' + esc(num(v)) + '</dd>' + sub + '</div>';
  const kpis = card('Tổng KL lệnh', l, '<dd class="sub">Mọi năm</dd>') + card('KL đã xuất', x, '<dd class="sub">' + esc(pctDone(l, x, con)) + ' đã xuất</dd>') +
    card('KL xuất năm ' + nam, klN, chg(klN, klP)) + card('Số phiếu xuất năm ' + nam, phN, chg(phN, phP));

  const tot = d.months[0].map((_, i) => d.months.reduce((s, m) => s + m[i], 0)), prevTot = d.prev.reduce((a, b) => a + b, 0);
  const peak = tot.indexOf(Math.max(...tot)), one = loai ? SO_HUE[loai] : SLATE, noMa = r => r.nhom == null ? '(không có Mã CT)' : r.nhom;
  const byKl = rs => rs.slice().sort((a, b) => (b.kl || 0) - (a.kl || 0));
  const ctTop = byKl(d.ctN).slice(0, 10), lhx = byKl(d.lhxN);
  const lhxTop = lhx.length > 9 ? lhx.slice(0, 8).concat({ nhom: 'Khác', kl: sum(lhx.slice(8), 'kl'), khac: lhx.length - 8 }) : lhx;
  const soVals = d.sos.map(s => (d.soN.find(r => r.nhom === s) || {}).kl || 0);
  const share = v => PCT.format(klN ? v / klN : 0);
  const list = (rs, name) => rs.slice(0, 5).map(r => name(r) + ' ' + num(r.kl)).join('; ');
  const fig = (id, cap, note, cls, aria) => '<figure class="dcard' + cls + '"><figcaption><span>' + cap + '</span>' + (note ? '<span class="note">' + note + '</span>' : '') +
    '</figcaption><div class="cv"><canvas id="' + id + '" role="img" aria-label="' + esc(aria) + '"></canvas></div></figure>';
  const x0 = { mon: d.months, tot, prev: d.prev, prevTot, ctTop, lhxTop, soVals, one, noMa, share };
  const charts = !window.Chart
    ? '<p class="dash-msg" role="note">Không tải được thư viện vẽ biểu đồ (Chart.js) nên chưa có biểu đồ. Kiểm tra kết nối Internet rồi tải lại trang. Các chỉ số và bảng vẫn đúng.</p>'
    : !klN ? '<p class="dash-msg">Năm ' + nam + ' chưa có dòng xuất kho nào' + (loai ? ' trong sổ ' + SO[loai] : '') + '.</p>'
    : '<div class="dash-row r1">' +
        fig('dc-thang', 'Khối lượng xuất theo tháng, năm ' + nam, prevTot > 0 ? 'Đường gạch: cả năm ' + prevY : '', ' wide',
          'Khối lượng xuất theo tháng năm ' + nam + (loai ? ', sổ ' + SO[loai] : ', chia theo sổ') + '. Tổng ' + num(klN) + '. Cao nhất tháng ' + (peak + 1) + ': ' + num(tot[peak]) +
          (prevTot > 0 ? '. Năm ' + prevY + ': ' + num(prevTot) : '') + '.') +
        (loai ? '' : fig('dc-so', 'Khối lượng xuất năm ' + nam + ' theo sổ', '', '',
          'Khối lượng xuất năm ' + nam + ' theo sổ: ' + d.sos.map((s, i) => SO[s] + ' ' + share(soVals[i])).join(', ') + '.')) +
      '</div><div class="dash-row r2">' +
        fig('dc-ct', 'Công trình xuất nhiều nhất, năm ' + nam, d.ctN.length > 10 ? 'và ' + (d.ctN.length - 10).toLocaleString('vi-VN') + ' công trình khác' : '', ' tall',
          'Công trình xuất nhiều nhất năm ' + nam + ': ' + list(ctTop, noMa) + '.') +
        fig('dc-lhx', 'Khối lượng xuất năm ' + nam + ' theo loại hình xuất', '', ' tall',
          'Khối lượng xuất năm ' + nam + ' theo loại hình xuất: ' + list(lhxTop, r => r.nhom == null ? '(trống)' : r.nhom) + '.') +
      '</div>';
  const now = new Date();
  box.innerHTML = '<dl class="dash-kpis">' + kpis + '</dl>' + charts +
    '<section class="dcard dtable" aria-labelledby="dt-cap"><div class="dhead"><span id="dt-cap">Công trình</span><span class="note">' + d.ct.length.toLocaleString('vi-VN') +
      ' công trình, số liệu mọi năm. Bấm tên cột để sắp xếp.</span></div>' +
      '<div class="table-wrap" tabindex="0" role="region" aria-labelledby="dt-cap"><table class="grid"></table></div></section>' +
    '<p class="dash-foot"><span>Số liệu lúc ' + pad2(now.getHours()) + ':' + pad2(now.getMinutes()) + ' ' + today() +
      '. Khối lượng theo năm không gồm các dòng xuất kho chưa có Ngày XK.</span><button class="btn sm" type="button" data-act="reload">Tải lại</button></p>';
  dash.rows = d.ct.map(r => {
    const rl = n6(r.kl_lenh), rx = n6(r.kl_xuat), rc = n6(r.kl_con);
    return { ...r, pct: rl > 0 ? (rc > 0 ? Math.min(rx / rl, .999) : rc < 0 ? Math.max(rx / rl, 1.001) : 1) : null };
  });
  dashTable();
  if (window.Chart && klN) dashCharts(d, x0);
  fitTable();
}

function dashCharts(d, o) {
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.color = '#4f5b67';
  const grid = { color: '#e6eaee' }, compact = { callback: v => NFC.format(v), maxTicksLimit: 5 };
  const opt = x => Object.assign({ responsive: true, maintainAspectRatio: false, animation: false }, x);
  const make = (id, cfg) => dash.charts.push(new Chart($('#' + id), cfg));
  const legend = { position: 'top', align: 'end', labels: { boxWidth: 12, boxHeight: 12 } };
  const single = d.sos.length === 1;
  // Months: one stacked bar per month, a 2px white gap between sổ; last year's total as a dashed line, when there is one.
  const ds = d.sos.map((s, i) => ({ label: SO[s], data: o.mon[i], backgroundColor: SO_HUE[s], borderColor: '#fff', borderWidth: single ? 0 : { top: 2 },
    borderSkipped: 'bottom', maxBarThickness: 28, stack: 'n' }));
  if (o.prevTot > 0) ds.push({ type: 'line', label: 'Cả năm ' + (d.nam - 1), data: o.prev, borderColor: SLATE, backgroundColor: SLATE, borderDash: [6, 4], borderWidth: 1.5, pointRadius: 3, order: -1 });
  make('dc-thang', { type: 'bar', data: { labels: Array.from({ length: 12 }, (_, i) => 'T' + (i + 1)), datasets: ds }, options: opt({
    interaction: { mode: 'index', intersect: false },
    plugins: { legend: { ...legend, display: ds.length > 1 }, tooltip: { callbacks: { title: it => 'Tháng ' + (it[0].dataIndex + 1),
      label: c => ' ' + c.dataset.label + ': ' + num(c.parsed.y), footer: it => single ? '' : 'Cộng năm ' + d.nam + ': ' + num(o.tot[it[0].dataIndex]) } } },
    scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, grid, border: { display: false }, ticks: compact } } }) });
  if (!single) make('dc-so', { type: 'doughnut', data: { labels: d.sos.map((s, i) => SO[s] + ' ' + o.share(o.soVals[i])),
    datasets: [{ data: o.soVals, backgroundColor: d.sos.map(s => SO_HUE[s]), borderColor: '#fff', borderWidth: 2 }] },
    options: opt({ cutout: '62%', plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, boxHeight: 12 } },
      tooltip: { callbacks: { label: c => ' ' + num(c.parsed) } } } }) });
  const hbar = (id, rows, name, tip, colour) => make(id, { type: 'bar', data: { labels: rows.map(name),
    datasets: [{ label: 'Khối lượng ' + d.nam, data: rows.map(r => r.kl), backgroundColor: rows.map(colour), borderRadius: 3, borderSkipped: 'start', maxBarThickness: 18 }] },
    options: opt({ indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { callbacks: { title: it => tip(rows[it[0].dataIndex]), label: c => ' ' + num(c.parsed.x) } } },
      scales: { x: { beginAtZero: true, grid, border: { display: false }, ticks: compact }, y: { grid: { display: false } } } }) });
  hbar('dc-ct', o.ctTop, o.noMa, r => o.noMa(r) + (r.ten ? ' ' + r.ten : ''), () => o.one);
  const lname = r => r.nhom == null ? '(trống)' : r.nhom;
  hbar('dc-lhx', o.lhxTop, lname, r => r.khac ? 'Khác (' + r.khac + ' loại hình)' : lname(r), r => r.khac ? OTHER : o.one);
}

// The công trình table: sorted on the client; the rows in the order shown are what the block copy reads.
function dashTable() {
  const { k, dir } = dash.sort, col = DASH_COLS.find(x => x.k === k), isNum = col.t === 'num' || col.t === 'pct';
  const rows = dash.rows.slice().sort((a, b) => {
    const u = a[k], v = b[k];
    if (u == null || u === '') return v == null || v === '' ? 0 : 1; // empty last, either way
    if (v == null || v === '') return -1;
    return (isNum ? u - v : String(u).localeCompare(String(v), 'vi')) * dir;
  });
  Object.assign(bc, { rows, cols: DASH_COLS });
  if (cellSel.key === 'baocao') cellSel.a = null;
  const th = x => {
    const on = x.k === k;
    return '<th' + (x.t === 'num' || x.t === 'pct' ? ' class="n"' : '') + (on ? ' aria-sort="' + (dir > 0 ? 'ascending' : 'descending') + '"' : '') +
      '><button type="button" class="sort" data-sort="' + x.k + '">' + esc(x.l) + '<span aria-hidden="true">' + (on ? (dir > 0 ? ' ▲' : ' ▼') : '') + '</span></button></th>';
  };
  $('#panel-baocao .dash table').innerHTML = '<thead><tr><th class="act"><span class="sr-only">Thao tác</span></th>' + DASH_COLS.map(th).join('') + '</tr></thead><tbody>' +
    (rows.length ? rows.map((r, i) => '<tr data-r="' + i + '"><td class="act">' + BC_ACT.ct(r, i) + '</td>' + DASH_COLS.map(x => bcTd(r[x.k], x)).join('') + '</tr>').join('')
      : '<tr><td class="empty" colspan="' + (DASH_COLS.length + 1) + '">Không có công trình nào.</td></tr>') + '</tbody>';
}

function dashSort(k) {
  const s = dash.sort, t = DASH_COLS.find(x => x.k === k).t;
  dash.sort = s.k === k ? { k, dir: -s.dir } : { k, dir: t === 'num' || t === 'pct' ? -1 : 1 }; // numbers: largest first
  dashTable();
  $('#panel-baocao .dash [data-sort=' + k + ']').focus();
}
