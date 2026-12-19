'use strict';
// Kho TP-BTP: the Báo cáo tab, without the Tổng quan dashboard (dash.js). Needs core.js and lists.js.

// ---------- Báo cáo: read-only reports from the bc_* RPC functions (supabase/004_bao_cao_tat_ca.sql) ----------
// All three sổ together (p_loai null) or one sổ, by the tab's own Sổ filter; the header sổ does not apply here.
// Column type 'so': the sổ code(s) as stored (XCT, "DC, GCN"; the block copy takes the code), full names in the tooltip;
// 'soten': one sổ by its full name (the "Gom theo Sổ" label).
const SOC = c('loai', 'Sổ', 'so');
const BC_REPS = { dash: 'Tổng quan', th: 'Tình hình theo công trình / Mã STT', xn: 'Xuất kho theo khoảng ngày', ph: 'Danh sách phiếu xuất kho', tm: 'Xuất kho theo tháng' };
const SLKL = [c('sl_lenh', 'SL lệnh', 'num'), c('sl_bg', 'SL đã BG', 'num'), c('sl_xuat', 'SL đã xuất', 'num'), c('sl_con', 'SL còn lại', 'num'),
  c('kl_lenh', 'KL lệnh (kg)', 'num'), c('kl_xuat', 'KL đã xuất (kg)', 'num'), c('kl_con', 'KL còn lại (kg)', 'num')];
const XUAT = [c('so_phieu', 'Số phiếu', 'num'), c('so_dong', 'Số dòng', 'num'), c('sl', 'Số lượng', 'num'), c('kl', 'KL (kg)', 'num')];
// One column set per view (a report, or a report + its "Gom theo").
const BC_COLS = {
  ct: [c('ma_ct', 'Mã CT'), c('ten_ct', 'Tên CT'), SOC, ...SLKL],
  hm: [SOC, c('ma_ct', 'Mã CT'), c('ten_ct', 'Tên CT'), c('hang_muc', 'Hạng mục', 'hm0'), ...SLKL],
  stt: [SOC, c('ma_ct', 'Mã CT'), c('ten_ct', 'Tên CT'), c('hang_muc', 'Hạng mục'), c('ma_stt', 'Mã STT'), c('ten_mat_hang', 'Tên mặt hàng'),
    c('quy_cach', 'Quy cách'), c('dvt', 'ĐVT'), ...SLKL],
  xn_ct: [c('nhom', 'Mã CT'), c('ten', 'Tên CT'), ...XUAT],
  xn_lhx: [c('nhom', 'Loại hình xuất'), ...XUAT],
  xn_ngay: [c('nhom', 'Ngày', 'date'), ...XUAT],
  xn_so: [c('nhom', 'Sổ', 'soten'), ...XUAT],
  ph: [SOC, c('so_pxk', 'Số PXK'), c('ngay_xk', 'Ngày XK', 'date'), c('tham_chieu', 'Tham chiếu'), c('ma_ct', 'Mã CT'), c('ten_ct', 'Tên CT'),
    c('loai_hinh_xuat', 'Loại hình xuất'), ...XUAT.slice(1)],
  tm: [c('thang', 'Tháng', 'thang'), ...XUAT]
};
const BC_UNIT = { ct: 'công trình', hm: 'hạng mục', stt: 'Mã STT', xn_ct: 'công trình', xn_lhx: 'loại hình xuất', xn_ngay: 'ngày', xn_so: 'sổ', ph: 'phiếu' };
const soNames = v => v == null ? '' : String(v).split(', ').map(k => SO[k] || k).join(', ');
const BC_ACT = { // the button column of a view
  ct: (r, i) => r.ma_ct == null ? '' : // a null Mã CT cannot be asked for exactly
    '<button class="btn sm" type="button" data-act="ct" data-i="' + i + '" aria-label="Xem chi tiết Mã STT của ' + esc(r.ma_ct) + '">Chi tiết</button>',
  hm: (r, i) => r.hang_muc == null ? '' : // a blank hạng mục cannot be asked for exactly
    '<button class="btn sm" type="button" data-act="hm" data-i="' + i + '" aria-label="Xem chi tiết Mã STT của hạng mục ' + esc(r.hang_muc) + '">Chi tiết</button>',
  ph: (r, i) => '<button class="btn sm" type="button" data-act="in" data-i="' + i + '" aria-label="In phiếu ' + esc(r.so_pxk) + ', sổ ' + esc(soNames(r.loai)) + '">In phiếu</button>'
};
// rep: report shown (kept for the browser session); rows/cols: what the table shows, read by the block copy; th/ph: paging;
// maCt: the công trình opened with "Chi tiết" or picked in the Công trình box (exact Mã CT, null = all); hangMuc: one of its hạng mục (null = all);
// opt: which filter the Công trình list (ct) and the Hạng mục list (hm) of the Tình hình toolbar were loaded for (null = load again).
const bc = { rep: BC_REPS[sessionStorage.getItem('bc')] ? sessionStorage.getItem('bc') : 'dash', req: 0, stale: true, rows: [], cols: [],
  th: { page: 0, count: 0 }, ph: { page: 0, count: 0 }, maCt: null, hangMuc: null, opt: { ct: null, hm: null } };

// ---------- result cache ----------
// Every report call (one RPC with its arguments) is kept in memory for ttl ms and shared while it is still in flight, so going back to a
// report, a Sổ switch or a year step asks the server only for what it has not got. Any database event, a save, "Tải lại" and a login
// change call bcStale(): everything is dropped. p.at (ms) is when the data was fetched; a failed call is never kept.
const bcCache = { m: new Map(), ttl: 300000 };
function bcStale() { bc.stale = true; bcCache.m.clear(); bc.th.ck = bc.ph.ck = null; bc.opt.ct = bc.opt.hm = null; }
function bcMemo(key, make) {
  const e = bcCache.m.get(key);
  if (e && Date.now() - e.at < bcCache.ttl) return e;
  const p = make(), drop = () => { if (bcCache.m.get(key) === p) bcCache.m.delete(key); };
  p.at = Date.now();
  if (bcCache.m.size >= 40) bcCache.m.delete(bcCache.m.keys().next().value);
  bcCache.m.set(key, p);
  p.then(r => { if (r && r.error) drop(); }, drop);
  return p;
}
const bcAll = (f, a) => bcMemo(f + JSON.stringify(a), () => fetchAll(() => db.rpc(f, a)).then(data => ({ data }))); // a whole list, kept like the reports
HOOKS.logout.push(bcStale);
const hhmm = ms => { const d = new Date(ms); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };

function buildBc() {
  const p = $('#panel-baocao'), t = isoToday();
  const dates = (tu, den) => '<label class="f"><span>Từ ngày</span><input ' + IN_ATTRS.date + ' name="tu" value="' + vnDate(tu) + '"></label>' +
    '<label class="f"><span>Đến ngày</span><input ' + IN_ATTRS.date + ' name="den" value="' + vnDate(den) + '"></label>';
  const reload = '<button class="btn" type="button" data-act="reload" title="Lấy lại số liệu mới nhất từ máy chủ">Tải lại</button>';
  const search = hint => '<label class="f search"><span>Tìm</span><input type="search" name="q" autocomplete="off" placeholder="' + hint + '"></label>';
  const gom = opts => '<label class="f"><span>Gom theo</span><select name="nhom">' +
    opts.map(([v, l]) => '<option value="' + v + '">' + l + '</option>').join('') + '</select></label>';
  p.innerHTML =
    '<label class="f bc-so"><span>Sổ</span><select name="loai" id="bc-loai"><option value="">Tất cả</option>' +
      Object.keys(SO).map(k => '<option value="' + k + '">' + SO[k] + ' (' + k + ')</option>').join('') + '</select></label>' +
    '<fieldset class="seg"><legend class="sr-only">Báo cáo</legend>' + Object.keys(BC_REPS).map(k => '<label><input type="radio" name="bc" value="' + k + '"' +
      (k === bc.rep ? ' checked' : '') + '><span>' + BC_REPS[k] + '</span></label>').join('') + '</fieldset>' +
    '<div class="toolbar" data-rep="th">' + 
      '<label class="f"><span>Công trình</span><input type="text" name="ct" list="bc-ct-list" autocomplete="off" placeholder="Công trình: gõ để tìm"></label><datalist id="bc-ct-list"></datalist>' +
      '<label class="f"><span>Hạng mục</span><select name="hm" disabled><option value="">Tất cả hạng mục</option></select></label>' +
      search('Mã CT, Tên CT, Hạng mục, Mã STT, Tên mặt hàng') + '<button class="btn chip" type="button" data-act="unct" title="Bỏ lọc công trình" hidden></button>' +
      '<label class="chk"><input type="checkbox" name="con">Chỉ dòng còn hàng chưa xuất</label>' + reload + PAGER + '</div>' +
    '<div class="toolbar" data-rep="xn">' + dates(t.slice(0, 8) + '01', t) + gom([['ct', 'Công trình'], ['lhx', 'Loại hình xuất'], ['ngay', 'Ngày'], ['so', 'Sổ']]) + reload + '</div>' +
    '<div class="toolbar" data-rep="ph">' + dates('', '') + search('Số PXK, Tham chiếu, Mã CT, Tên CT') + reload + PAGER + '</div>' +
    '<div class="toolbar" data-rep="dash"><div class="f"><label for="bc-dnam">Năm</label><div class="step">' +
      '<button class="btn" type="button" data-act="yr" data-d="-1" aria-label="Năm trước" title="Năm trước">‹</button>' +
      '<input id="bc-dnam" name="nam" type="number" min="1901" max="2999" step="1" inputmode="numeric" value="' + t.slice(0, 4) + '">' +
      '<button class="btn" type="button" data-act="yr" data-d="1" aria-label="Năm sau" title="Năm sau">›</button></div></div></div>' +
    '<div class="toolbar" data-rep="tm"><div class="f"><label for="bc-nam">Năm</label><div class="step">' +
      '<button class="btn" type="button" data-act="yr" data-d="-1" aria-label="Năm trước" title="Năm trước">‹</button>' +
      '<input id="bc-nam" name="nam" type="number" min="1900" max="2999" step="1" inputmode="numeric" value="' + t.slice(0, 4) + '">' +
      '<button class="btn" type="button" data-act="yr" data-d="1" aria-label="Năm sau" title="Năm sau">›</button></div></div>' + reload + '</div>' +
    '<p class="status" role="status"></p>' +
    '<div class="bc-body"><dl class="bc-kpi" hidden></dl><div class="bc-chart" aria-hidden="true" hidden></div>' +
      '<div class="table-wrap" tabindex="0" role="region"><table class="grid"><thead></thead><tbody></tbody><tfoot></tfoot></table></div></div>' +
    '<div class="dash" hidden></div>';

  const bar = rep => $('.toolbar[data-rep=' + rep + ']', p);
  wirePager(bar('th'), bc.th, () => loadBc(true));
  wirePager(bar('ph'), bc.ph, () => loadBc(true));
  let timer;
  p.addEventListener('input', e => {
    if (e.target.name !== 'q') return;
    const s = bc[bc.rep];
    clearTimeout(timer);
    timer = setTimeout(() => { const v = e.target.value.trim(); if (v === (s.q || '')) return; s.q = v; s.page = 0; loadBc(); }, 350); // the same text: nothing to ask
  });
  p.addEventListener('change', e => {
    const el = e.target;
    if (el.name === 'q' || el.classList.contains('pagego')) return; // handled on input / by wirePager
    if (el.name === 'bc') { bc.rep = el.value; sessionStorage.setItem('bc', el.value); showRep(); }
    else if (el.name === 'ct') return thPick(el.value);
    else if (el.name === 'hm') { bc.hangMuc = el.value || null; bc.th.page = 0; } // a hạng mục = its Mã STT lines, none = the hạng mục sums
    else if (el.name === 'loai') { bc.th.page = bc.ph.page = 0; bcColour(); } // both paged reports now show another set
    else if (bc[bc.rep]) bc[bc.rep].page = 0;
    loadBc();
  });
  p.addEventListener('click', e => {
    const so = e.target.closest('button[data-sort]');
    if (so) return dashSort(so.dataset.sort);
    const b = e.target.closest('button[data-act], .hb [data-act]'); // a bar of the Tình hình chart = its "Chi tiết" (mouse only; the table has the buttons)
    if (!b) return;
    const act = b.dataset.act, s = bc[bc.rep], r = bc.rows[b.dataset.i], el = bar(bc.rep);
    if (act === 'prev') { s.page--; loadBc(true); }
    else if (act === 'next') { s.page++; loadBc(true); }
    else if (act === 'yr') { const y = $('[name=nam]', el); y.value = (Math.round(Number(y.value)) || new Date().getFullYear()) + Number(b.dataset.d); loadBc(); }
    else if (act === 'reload') { bcStale(); loadBc(); }
    else if (act === 'ct') { // drill down to the hạng mục of exactly this Mã CT (Tìm is a substring search, so it is not used)
      if (bc.rep !== 'th') { // from Tổng quan: open Tình hình, same Sổ filter
        bc.rep = 'th'; sessionStorage.setItem('bc', 'th'); $('input[name=bc][value=th]', p).checked = true; showRep();
      }
      bc.maCt = r.ma_ct;
      bc.hangMuc = null;
      bc.th.page = 0;
      loadBc();
      $('.table-wrap', p).focus();
    } else if (act === 'hm') { // the Mã STT lines of this hạng mục (the Hạng mục box follows)
      bc.hangMuc = r.hang_muc;
      bc.th.page = 0;
      loadBc();
      $('.table-wrap', p).focus();
    } else if (act === 'unct') { bc.maCt = null; bc.hangMuc = null; bc.th.page = 0; loadBc(); $('[name=q]', el).focus(); }
    else if (act === 'in') openPhieu(r.so_pxk, r.loai);
  });
  showRep();
}

// The Công trình box: a listed Mã CT = its hạng mục summed; empty = the chip "×"; any other text goes back to what is shown.
function thPick(text) {
  const el = $('.toolbar[data-rep=th]', $('#panel-baocao')), ci = $('[name=ct]', el), v = text.trim();
  const o = v && [...$$('#bc-ct-list option')].find(x => x.value === v || x.label === v);
  ci.value = o ? o.value : v ? bc.maCt ?? '' : '';
  if (v && !o || (o ? o.value : null) === bc.maCt) return; // not a công trình of this Sổ, or the one already shown: nothing to ask
  bc.maCt = o ? o.value : null;
  bc.hangMuc = null;
  bc.th.page = 0;
  loadBc();
}

// Tình hình: the Công trình list (the Sổ filter only) and the Hạng mục list (of the picked công trình in that Sổ). Each is asked once per
// filter (bc.opt says which; bcMemo keeps the answers). A failed call leaves the list as it was and is tried again at the next load.
// Returns when both are ready (only needed to check a picked hạng mục before the report asks for it).
function thLists(el, loai) {
  const o = bc.opt, ck = String(loai), hk = bc.maCt == null ? '' : ck + '|' + bc.maCt, wait = [], hs = $('[name=hm]', el), none = '<option value="">Tất cả hạng mục</option>';
  if (o.ct !== ck) {
    o.ct = ck;
    wait.push(bcAll('bc_tinh_hinh', { p_loai: loai, p_nhom: 'ct', p_q: '', p_chi_con: false, p_ma_ct: null }).then(r => {
      if (o.ct !== ck) return;
      if (r.error) return void (o.ct = null);
      $('#bc-ct-list').innerHTML = r.data.filter(x => x.ma_ct != null).map(x => '<option value="' + esc(x.ma_ct) + '" label="' + esc(x.ma_ct + (x.ten_ct ? ' — ' + x.ten_ct : '')) + '"></option>').join('');
    }, () => { if (o.ct === ck) o.ct = null; }));
  }
  if (!hk) { o.hm = ''; bc.hangMuc = null; hs.innerHTML = none; }
  else if (o.hm !== hk) {
    o.hm = hk;
    hs.innerHTML = none;
    wait.push(bcAll('bc_hang_muc', { p_loai: loai, p_ma_ct: bc.maCt }).then(r => {
      if (o.hm !== hk) return;
      if (r.error) return void (o.hm = null);
      if (bc.hangMuc != null && !r.data.some(x => x.hang_muc === bc.hangMuc)) bc.hangMuc = null; // gone in this Sổ
      hs.innerHTML = none + r.data.map(x => '<option value="' + esc(x.hang_muc) + '">' + esc(x.hang_muc) + '</option>').join('');
      hs.value = bc.hangMuc ?? '';
    }, () => { if (o.hm === hk) o.hm = null; }));
  }
  hs.disabled = !hk;
  return Promise.all(wait);
}

function showRep() {
  const p = $('#panel-baocao'), d = bc.rep === 'dash';
  $$('.toolbar[data-rep]', p).forEach(t => { t.hidden = t.dataset.rep !== bc.rep; });
  $('.bc-body', p).hidden = d;
  $('.dash', p).hidden = !d;
  if (!d) dashClear(); // no chart left running behind a report
  const seg = $('.seg', p), on = $('input[name=bc]:checked', p).parentElement; // a short phone scrolls the report list sideways
  seg.scrollLeft = Math.max(0, on.offsetLeft - seg.offsetLeft - 8);
  $('#panel-baocao .toolbar[data-rep=' + bc.rep + ']').prepend($('#panel-baocao .bc-so')); // the shared Sổ filter leads the filters shown
  fitTable();
}

// The page colour: the header sổ, except on Báo cáo, which takes its own Sổ filter (neutral for Tất cả) and hides the header sổ.
function bcColour() {
  const b = document.body;
  if (state.tab === 'baocao') b.dataset.bc = $('#bc-loai').value || 'ALL';
  else delete b.dataset.bc;
}

// Nothing valid to show (bad filter or failed call): leave no old rows on screen or for the block copy.
function clearBc(el) {
  const p = $('#panel-baocao'), ch = $('.bc-chart', p), s = bc[bc.rep];
  bc.req++; // a response still on its way is dropped
  Object.assign(bc, { rows: [], cols: [] });
  if (cellSel.key === 'baocao') cellSel.a = null;
  $$('thead, tbody, tfoot', p).forEach(t => { t.innerHTML = ''; });
  [ch, $('.bc-kpi', p)].forEach(x => { x.hidden = true; x.innerHTML = ''; });
  dashClear();
  if (s) { s.page = 0; s.count = 0; showPager(el, s); }
}

async function loadBc(keep) { // keep: a pager step, the row count of the same list is still right
  const p = $('#panel-baocao'), st = $('.status', p), rep = bc.rep, el = $('.toolbar[data-rep=' + rep + ']', p);
  const val = n => $('[name=' + n + ']', el).value.trim(), loai = $('#bc-loai', p).value || null, req = ++bc.req; // null = all sổ
  bc.stale = false;
  const bad = msg => { st.className = 'status error'; st.textContent = msg; clearBc(el); };
  const all = bcAll;
  // The exact count is asked on page 1, when the list changed and on the last page; a pager step reuses the last one (s.ck says which list it is for).
  const page = (f, a, s) => {
    const k = f + JSON.stringify(a), pages = Math.ceil(s.count / PAGE), exact = !(keep && s.page > 0 && s.page < pages - 1 && s.ck === k);
    s.next = exact ? k : null; // becomes s.ck when this call gives a count
    return bcMemo(k + '#' + s.page + exact, () => Promise.resolve(db.rpc(f, a, exact ? { count: 'exact' } : undefined).range(s.page * PAGE, s.page * PAGE + PAGE - 1)));
  };
  const q = rep === 'th' || rep === 'ph' ? val('q') : '';
  const dated = rep === 'xn' || rep === 'ph';
  const day = n => { const s = dated ? val(n) : ''; return s ? parseVnDate(s) || undefined : null; }; // empty = no limit, undefined = unreadable
  const tu = day('tu'), den = day('den');
  if (tu === undefined || den === undefined) return bad((tu === undefined ? 'Từ ngày' : 'Đến ngày') + ' không đọc được: "' + val(tu === undefined ? 'tu' : 'den') + '". Nhập ngày dạng dd/mm/yyyy.');
  if (tu && den && tu > den) return bad('Từ ngày phải trước hoặc bằng Đến ngày.');
  const srvErr = e => e.code === 'PGRST202' ? 'Máy chủ chưa có hàm báo cáo. Cần chạy file supabase/004_bao_cao_tat_ca.sql trên Supabase.' : viErr(e);
  let view = rep, call, tong, pg = null, nam;
  if (rep === 'dash') {
    nam = Number(val('nam'));
    if (!Number.isInteger(nam) || nam < 1901 || nam > 2999) return bad('Năm không hợp lệ. Nhập năm 4 chữ số, ví dụ ' + isoToday().slice(0, 4) + '.');
    st.className = 'status';
    st.textContent = 'Đang tải…';
    let d;
    try { d = await dashLoad(loai, nam); } catch (e) { if (req === bc.req) bad(srvErr(e)); return; }
    if (req !== bc.req) return; // a newer request is running (another Sổ, year or report)
    st.textContent = 'Tổng quan năm ' + nam + ', ' + (loai ? 'sổ ' + SO[loai] : 'cả 3 sổ') + '.';
    return renderDash(d);
  }
  if (rep === 'th') {
    if (bc.maCt == null) bc.hangMuc = null;
    const lists = thLists(el, loai);
    if (bc.hangMuc != null) { await lists; if (req !== bc.req) return; } // a Sổ change: is the hạng mục still there?
    view = bc.maCt == null ? 'ct' : bc.hangMuc == null ? 'hm' : 'stt'; // the flow: all công trình, a công trình's hạng mục, one hạng mục's Mã STT
    const ci = $('[name=ct]', el);
    if (document.activeElement !== ci) ci.value = bc.maCt ?? ''; // Chi tiết, a chart bar and the chip keep the box in step
    $('[name=hm]', el).value = bc.hangMuc ?? '';
    const a = { p_loai: loai, p_nhom: view, p_q: q, p_chi_con: $('[name=con]', el).checked, p_ma_ct: bc.maCt };
    if (bc.hangMuc != null) a.p_hang_muc = bc.hangMuc; // only when picked: an older database has no such argument
    const chip = $('[data-act=unct]', el);
    chip.hidden = bc.maCt == null;
    if (bc.maCt != null) {
      chip.innerHTML = 'Công trình: <b>' + esc(bc.maCt) + '</b> <span aria-hidden="true">×</span>';
      chip.setAttribute('aria-label', 'Bỏ lọc Công trình: ' + bc.maCt);
    }
    $('.pager', el).hidden = view !== 'stt';
    if (view !== 'stt') call = all('bc_tinh_hinh', a);
    else { pg = bc.th; call = page('bc_tinh_hinh', a, pg); tong = bcMemo('tong' + JSON.stringify(a), () => Promise.resolve(db.rpc('bc_tinh_hinh', { ...a, p_nhom: 'tong' }))); }
  } else if (rep === 'xn') {
    view = 'xn_' + val('nhom');
    call = all('bc_xuat_theo_ngay', { p_loai: loai, p_tu: tu, p_den: den, p_nhom: val('nhom') });
  } else if (rep === 'ph') {
    pg = bc.ph;
    call = page('bc_phieu', { p_loai: loai, p_tu: tu, p_den: den, p_q: q }, pg);
  } else {
    nam = Number(val('nam'));
    if (!Number.isInteger(nam) || nam < 1900 || nam > 2999) return bad('Năm không hợp lệ. Nhập năm 4 chữ số, ví dụ ' + isoToday().slice(0, 4) + '.');
    call = all('bc_theo_thang', { p_loai: loai, p_nam: nam });
  }
  st.className = 'status';
  st.textContent = 'Đang tải…';
  let r, t;
  try { [r, t] = await Promise.all([call, tong]); } catch (e) { r = { error: e }; }
  if (req !== bc.req) return; // a newer request is running
  // Page past the end (the data shrank since the pager was drawn): go back to the last valid page.
  if (pg && pg.page > 0 && (r.error ? r.error.code === 'PGRST103' : !r.data.length)) {
    pg.page = r.count != null ? Math.max(0, Math.ceil(r.count / PAGE) - 1) : pg.page - 1;
    return loadBc();
  }
  const err = r.error || (t && t.error);
  // PGRST202: the function (or this argument list) is not on the server yet.
  if (err) return bad(srvErr(err));
  const cols = BC_COLS[view], rows = r.data, tot = view === 'stt' ? t.data[0] || null : pg ? null : {};
  // Numbers may arrive as strings: make them numbers once, for the totals, the chart and a raw copy ("1130.4").
  [...rows, tot || {}].forEach(o => cols.forEach(x => { if (x.t === 'num' && o[x.k] != null) o[x.k] = Number(o[x.k]); }));
  if (tot && view !== 'stt') cols.forEach(x => { if (x.t === 'num' && x.k !== 'so_phieu') tot[x.k] = sum(rows, x.k); }); // one phiếu can span groups: no Số phiếu total
  if (pg) { if (r.count != null || pg.page === 0) { pg.count = r.count || 0; pg.ck = pg.next; } showPager(el, pg); }
  st.textContent = !rows.length ? 'Không có dữ liệu.'
    : rep === 'tm' ? 'Năm ' + nam + (tot.so_dong ? '.' : ': chưa có dòng xuất kho nào.')
    : (pg ? pg.count : rows.length).toLocaleString('vi-VN') + ' ' + BC_UNIT[view] + ((view === 'stt' || view === 'hm') && bc.maCt != null ? ' của công trình ' + bc.maCt + (view === 'stt' && bc.hangMuc != null ? ', hạng mục ' + bc.hangMuc : '') : '') +
      (q ? ' khớp tìm kiếm' : '') + (rep === 'ph' ? ', mới nhất ở trên.' : '.');
  const at = Math.min(call.at, tong ? tong.at : Infinity);
  if (Date.now() - at > 60000) st.textContent += ' Số liệu lúc ' + hhmm(at) + '.'; // from memory: say how old
  renderBc(view, rows, tot, { nam, tu, den });
}

function bcTd(v, x) {
  if (x.t === 'pct') return '<td class="n">' + (v == null ? '—' : esc(PCT.format(v))) + '</td>';
  if (x.t !== 'num') {
    const s = x.t === 'thang' ? 'Tháng ' + v : x.t === 'soten' ? soNames(v) : x.t === 'hm0' ? v ?? '(không ghi hạng mục)' : fmt(v, x.t);
    return '<td title="' + esc(x.t === 'so' ? soNames(v) : s) + '">' + esc(s) + '</td>';
  }
  return x.k.endsWith('_con') && v < 0 // exported more than ordered: marked with a word, not only the colour
    ? '<td class="n neg" title="Xuất vượt lệnh"><span class="flag">vượt</span>' + esc(num(v)) + '</td>'
    : '<td class="n">' + esc(num(v)) + '</td>';
}

function renderBc(view, rows, tot, o) {
  const p = $('#panel-baocao'), cols = BC_COLS[view], act = BC_ACT[view], ch = $('.bc-chart', p), kpi = $('.bc-kpi', p), draw = BC_CHART[view];
  Object.assign(bc, { rows, cols });
  if (cellSel.key === 'baocao') cellSel.a = null; // the rows under the block are gone
  $('thead', p).innerHTML = '<tr>' + (act ? '<th class="act"><span class="sr-only">Thao tác</span></th>' : '') +
    cols.map(x => '<th' + (x.t === 'num' ? ' class="n"' : '') + '>' + esc(x.l) + '</th>').join('') + '</tr>';
  $('tbody', p).innerHTML = rows.length ? rows.map((r, i) => '<tr data-r="' + i + '">' + (act ? '<td class="act">' + act(r, i) + '</td>' : '') +
    cols.map(x => bcTd(r[x.k], x)).join('') + '</tr>').join('')
    : '<tr><td class="empty" colspan="' + (cols.length + (act ? 1 : 0)) + '">Không có dữ liệu.</td></tr>';
  $('tfoot', p).innerHTML = tot && rows.length ? '<tr>' + (act ? '<td class="act">Tổng cộng</td>' : '') +
    cols.map((x, j) => !j && !act ? '<td>Tổng cộng</td>' : x.t === 'num' && tot[x.k] != null ? bcTd(tot[x.k], x) : '<td></td>').join('') + '</tr>' : '';
  $('.table-wrap', p).setAttribute('aria-label', 'Bảng ' + BC_REPS[bc.rep]);
  // KPI strip and chart, drawn again from these rows on every load. The chart is aria-hidden: the table is the accessible version.
  kpi.hidden = !['ct', 'hm', 'stt'].includes(view);
  kpi.innerHTML = kpi.hidden ? '' : bcKpi(tot || {});
  $('.bc-body', p).dataset.view = view;
  $('.bc-body', p).classList.toggle('bc-band', view === 'ct'); // KPI + chart above a wide table
  ch.hidden = !draw;
  ch.innerHTML = !draw ? '' : rows.length ? draw(view, rows, o) : '<p class="none">Không có dữ liệu để vẽ biểu đồ.</p>';
  fitTable();
}

const NFC = new Intl.NumberFormat('vi-VN', { notation: 'compact', maximumFractionDigits: 1 }); // short chart labels: "46,3 N", "1,2 Tr"
const PCT = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1 });
// Weight in tấn (kg / 1000), fewer decimals as it grows: "427", "42,7", "4,27". The one formatter of the dashboard (dash.js) and the KPI tiles.
const TANF = [0, 1, 2].map(d => new Intl.NumberFormat('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d }));
const fmtTan = kg => { const t = kg / 1000, a = Math.abs(t); return TANF[a >= 100 ? 0 : a >= 10 ? 1 : 2].format(t); };
const n6 = v => Math.round((Number(v) || 0) * 1e6) / 1e6; // a float sum: -1e-13 is zero, not "vượt"
// Nothing ordered: no percentage. 99,96% is not shown as 100% while something is left, nor 100,04% once past the order.
const pctDone = (l, x, con) => l > 0 ? PCT.format(con > 0 ? Math.min(x / l, .999) : con < 0 ? Math.max(x / l, 1.001) : 1) : '—';
const BC_CHART = { ct: bcHbars, xn_ct: bcHbars, xn_lhx: bcHbars, xn_so: bcHbars, xn_ngay: bcDays, tm: bcMonths };

// Tình hình KPI strip, from the totals row, so it follows Tìm, "Chỉ dòng còn hàng" and the công trình filter.
// Each amount twice, exact and short (CSS shows the short one on a phone). Next to the chart, the swatches are its legend.
function bcKpi(t) {
  const l = n6(t.kl_lenh), x = n6(t.kl_xuat), con = n6(t.kl_con), over = con < 0;
  const amt = v => '<span class="full">' + esc(num(v)) + '</span><span class="short">' + esc(NFC.format(v)) + '</span>';
  const tan = v => '<small class="sub">≈ ' + esc(fmtTan(v)) + ' tấn</small>'; // beside the exact kg: the same figure the dashboard shows
  const pct = esc(pctDone(l, x, con)), p = l > 0 ? Math.max(0, Math.min(100, x / l * 100)).toFixed(1) : 0;
  const tile = (label, v, neg, sub) => '<div' + (neg ? ' class="neg"' : '') + '><dt>' + label + '</dt><dd>' + (neg ? '<span class="flag">vượt</span>' : '') + v + '</dd>' + (sub || '') + '</div>';
  return tile('KL lệnh (kg)', amt(l), 0, tan(l)) + tile('<i class="done"></i>KL đã xuất (kg)', amt(x), 0, tan(x)) + tile('<i class="left"></i>KL còn lại (kg)', amt(con), over, tan(con)) +
    tile('% đã xuất', pct, over, '<span class="sub meter" aria-hidden="true" style="--p:' + p + '%"></span>');
}

// Horizontal bars, largest first: the top 10 (5 on a phone, by CSS) and how many more are not drawn.
// Tình hình: the KL lệnh bar is split into đã xuất and còn lại (legend: the KPI swatches); past the order
// (KL còn lại < 0, "vượt" in the table) the extra goes on as a hatched piece flagged "vượt", never as a negative segment.
function bcHbars(view, rows) {
  const th = view === 'ct', bySo = view === 'xn_so', kv = th ? 'kl_lenh' : 'kl';
  const kn = view === 'ct' ? 'ma_ct' : 'nhom', kt = view === 'ct' ? 'ten_ct' : 'ten';
  const pos = v => Math.max(0, n6(v));
  const top = rows.map((r, i) => ({ r, i })).sort((a, b) => pos(b.r[kv]) - pos(a.r[kv])).slice(0, 10);
  top.forEach(b => {
    const con = n6(b.r.kl_con);
    b.seg = th ? [['done', Math.max(0, pos(b.r.kl_lenh) - Math.max(0, con))], ['left', Math.max(0, con)], ['over', Math.max(0, -con)]] : [['done', pos(b.r.kl)]];
    b.over = th && con < 0;
  });
  const max = Math.max(0, ...top.map(b => b.seg.reduce((s, x) => s + x[1], 0)));
  const more = n => rows.length > n ? 'và ' + (rows.length - n).toLocaleString('vi-VN') + ' ' + BC_UNIT[view] + ' khác' : '';
  return '<p class="cap"><span>' + (th ? 'KL lệnh (kg) theo ' : 'KL xuất (kg) theo ') + (bySo ? 'sổ' : view === 'xn_lhx' ? 'loại hình xuất' : 'công trình') + '</span>' +
    (more(5) ? '<span class="more"><span class="m10">' + more(10) + '</span><span class="m5">' + more(5) + '</span></span>' : '') + '</p>' +
    '<div class="hb">' + top.map(({ r, i, seg, over }) => {
      const name = r[kn] == null ? (view === 'xn_lhx' || bySo ? '(trống)' : '(không có Mã CT)') : bySo ? soNames(r[kn]) : String(r[kn]), ten = r[kt];
      const tip = [name + (ten ? ' ' + ten : '')].concat(th ? ['KL lệnh: ' + num(r.kl_lenh), 'KL đã xuất: ' + num(r.kl_xuat),
        over ? 'Xuất vượt lệnh: ' + num(-r.kl_con) : 'KL còn lại: ' + num(r.kl_con)] : ['KL (kg): ' + num(r.kl)]).join('\n');
      return '<div class="row"' + (view === 'ct' && r.ma_ct != null ? ' data-act="ct" data-i="' + i + '"' : '') + ' title="' + esc(tip) + '">' +
        '<span class="lab"><b>' + esc(name) + '</b>' + (ten ? ' <span class="ten">' + esc(ten) + '</span>' : '') + '</span>' +
        '<span class="val">' + (over ? '<span class="flag">vượt</span>' : '') + esc(NFC.format(pos(r[kv]))) + '</span><span class="track">' +
        seg.filter(s => s[1] > 0).map(([k, v]) => '<i class="' + k + '" style="width:' + (v / max * 100).toFixed(3) + '%"></i>').join('') + '</span></div>';
    }).join('') + '</div>';
}

// Khối lượng per day across the whole range, in date order (a day without export stays empty), at most 6 date labels.
function bcDays(view, rows, o) {
  // An ISO date alone parses as UTC midnight; Date.UTC would read the year 26 as 1926.
  const day = s => Date.parse(s.slice(0, 10)) / 864e5, iso = d => new Date(d * 864e5).toISOString().slice(0, 10);
  rows = rows.filter(r => r.nhom);
  if (!rows.length) return '<p class="none">Không có dữ liệu để vẽ biểu đồ.</p>';
  const ds = rows.map(r => day(r.nhom)), a = Math.min(o.tu ? day(o.tu) : Infinity, ...ds), b = Math.max(o.den ? day(o.den) : -Infinity, ...ds), n = b - a + 1;
  const max = Math.max(0, ...rows.map(r => r.kl)), yr = iso(a).slice(0, 4) !== iso(b).slice(0, 4);
  const step = [1, 2, 5, 7, 14, 30, 61, 91, 182, 365].find(s => n / s <= 6) || Math.ceil(n / 6);
  const at = (d, h) => ' style="--x:' + (d - a) + ';--h:' + h + '%;--t:' + ((d - a + .5) / n < .1 ? '0' : (d - a + .5) / n > .9 ? '-100%' : '-50%') + '"';
  const h = v => (max > 0 ? Math.max(0, v) / max * 100 : 0).toFixed(2);
  let ticks = '';
  for (let d = a; d <= b; d += step) ticks += '<span' + at(d, 0) + '>' + iso(d).slice(8, 10) + '/' + iso(d).slice(5, 7) + (yr ? '/' + iso(d).slice(2, 4) : '') + '</span>';
  const peak = rows.find(r => r.kl === max);
  return '<p class="cap">KL xuất (kg) theo ngày, ' + vnDate(iso(a)) + ' – ' + vnDate(iso(b)) + '</p><div class="days" style="--n:' + n + '"><div class="plot">' +
    rows.map((r, i) => '<i' + at(ds[i], h(r.kl)) + ' title="' + esc(vnDate(r.nhom) + ': ' + num(r.kl)) + '"></i>').join('') +
    (max > 0 ? '<b' + at(day(peak.nhom), 100) + '>' + esc(NFC.format(max)) + '</b>' : '') + '</div><div class="ticks">' + ticks + '</div></div>';
}

// Month chart: Khối lượng bars scaled to the year's largest month.
function bcMonths(view, rows, o) {
  const max = Math.max(0, ...rows.map(r => r.kl));
  return '<p class="cap">KL xuất (kg) theo tháng, năm ' + esc(o.nam) + '</p><div class="bars">' + rows.map((r, k) =>
    '<div class="bar" style="--k:' + k + ';--h:' + (max > 0 ? Math.max(0, r.kl) / max * 100 : 0).toFixed(2) + '%" title="Tháng ' + esc(r.thang) + ': ' + esc(num(r.kl)) + '">' +
    '<span class="track"><span class="fill"></span>' + (r.kl ? '<span class="v">' + esc(num(Math.round(r.kl))) + '</span>' : '') + '</span>' +
    '<span class="m">T' + esc(r.thang) + '</span></div>').join('') + '</div>';
}
