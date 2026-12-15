'use strict';
// Kho TP-BTP, module Cấu kiện: plain script (works from file://). Needs config.js and supabase-js v2 UMD loaded first.

const CFG = window.APP_CONFIG || {};
const PAGE = 50;
const SO = { XCT: 'Xuất công trình', DC: 'Điều chuyển', GCN: 'Gia công ngoài' };
const LHX = { XCT: 'Xuất công trình', DC: 'Xuất điều chuyển', GCN: 'Gia công ngoài' }; // default Loại hình xuất per sổ
const state = { loai: SO[localStorage.getItem('loai')] ? localStorage.getItem('loai') : 'XCT', tab: 'lsx', user: null, lists: {} };
let db = null;

// ---------- helpers ----------
const $ = (sel, el) => (el || document).querySelector(sel);
const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = v => v == null ? '' : String(v).replace(/[&<>"']/g, c => ESC[c]);
const NF = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
function num(v) { // tolerant of numeric strings from PostgREST
  if (v == null || v === '') return '';
  const n = Number(v);
  return Number.isFinite(n) ? NF.format(n) : String(v);
}
function vnDate(v) {
  if (!v) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m ? m[3] + '/' + m[2] + '/' + m[1] : String(v);
}
const pad2 = n => String(n).padStart(2, '0');
const isoToday = () => { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
const today = () => vnDate(isoToday());
const fmt = (v, t) => t === 'num' ? num(v) : t === 'date' ? vnDate(v) : (v == null ? '' : String(v));
// A number in an input box: "1130,4". No grouping: parseNum reads a lone "." as a decimal point ("1.130" = 1.13).
const NUMIN = new Intl.NumberFormat('vi-VN', { useGrouping: false, maximumFractionDigits: 6 });
const NUMTINY = new Intl.NumberFormat('vi-VN', { useGrouping: false, maximumSignificantDigits: 15 }); // below 5e-7, which 6 decimals show as "0"
const numText = n => n == null || n === '' ? '' : (Math.abs(n) < 5e-7 && Number(n) !== 0 ? NUMTINY : NUMIN).format(Number(n));
// crypto.randomUUID exists only in a secure context (https, file://), not on plain http to a LAN address.
const uuid = () => crypto.randomUUID ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
const sum = (rows, k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
const normStt = s => (s || '').trim().toUpperCase();

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.textContent = ''; }, 4000);
}

// Postgres / Supabase errors in plain Vietnamese.
function viErr(e) {
  if (e && e.vi) return e.message; // our own rule messages (saveRow)
  const m = (e && (e.message || e.error_description)) || String(e);
  const code = e && e.code;
  if (code === '23503') {
    if (/update or delete on table/.test(m)) {
      const where = /ban_giao/.test(m) ? 'Bàn giao' : /xuat_kho/.test(m) ? 'Xuất kho' : 'sổ khác';
      return 'Không xóa được: Mã STT này đã có dòng ở ' + where + '. Hãy xóa hoặc sửa các dòng đó trước.';
    }
    return 'Mã STT không có trong Lệnh SX của sổ này.';
  }
  if (code === '23505') return 'Mã STT này đã có trong sổ. Mỗi Mã STT chỉ dùng một lần.';
  if (code === '23502') return 'Thiếu dữ liệu bắt buộc (Mã STT).';
  if (code === '23514') return 'Giá trị không hợp lệ: số lượng, trọng lượng không được âm; Mã STT phải viết hoa, không có khoảng trắng.';
  if (/^22/.test(code || '')) return 'Có ô sai định dạng (số hoặc ngày). Kiểm tra lại rồi lưu.';
  if (code === '42501' || /row-level security|permission denied/i.test(m)) return 'Không có quyền thực hiện. Hãy đăng nhập lại.';
  if (/JWT|expired/i.test(m)) return 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.';
  if (/Invalid login credentials/i.test(m)) return 'Sai email hoặc mật khẩu.';
  if (/Email not confirmed/i.test(m)) return 'Email chưa được xác nhận.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.';
  return 'Lỗi máy chủ: ' + m;
}

// Fetch every row of a query, 1000 at a time (PostgREST caps one response at 1000 rows).
async function fetchAll(make) {
  let out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await make().range(from, from + 999);
    if (error) throw error;
    out = out.concat(data);
    if (data.length < 1000) return out;
  }
}

// "T0001, T0005\nT0100-T0150" -> unique list. A range needs the same prefix on both ends.
function parseStt(text) {
  const list = [], bad = [], seen = new Set();
  const add = m => { if (!seen.has(m)) { seen.add(m); list.push(m); } };
  for (const tok of String(text).toUpperCase().replace(/\s*-\s*/g, '-').split(/[\s,;]+/)) {
    if (!tok) continue;
    const r = /^([A-Z]*)(\d+)-([A-Z]*)(\d+)$/.exec(tok);
    if (r && r[1] === r[3]) {
      const a = +r[2], b = +r[4];
      if (b < a || b - a > 5000) { bad.push(tok); continue; }
      for (let i = a; i <= b; i++) add(r[1] + String(i).padStart(r[2].length, '0'));
    } else add(tok);
  }
  return { list, bad };
}

// ---------- column config for the 3 data tabs ----------
// e: editable input column; list:false = only in the form
const c = (k, l, t, e, list) => ({ k, l, t: t || 'text', e: !!e, list: list !== false });
const VIEWS = {
  lsx: {
    label: 'Lệnh SX', table: 'lenh_sx', view: 'lenh_sx',
    search: ['ma_stt', 'so_lenh_sx', 'ma_ct', 'ten_ct', 'ten_mat_hang'],
    cols: [
      c('so_lenh_sx', 'Số Lệnh SX', '', 1), c('ngay_ban_hanh', 'Ngày ban hành lệnh', 'date', 1),
      c('so_lan_ban_hanh', 'Số lần ban hành', '', 1), c('ma_ct', 'Mã CT', '', 1), c('ten_ct', 'Tên CT', '', 1),
      c('hang_muc', 'Hạng Mục', '', 1), c('don_vi_gia_cong', 'Đơn vị gia công', '', 1),
      c('loai_hinh_sx', 'Loại hình sản xuất', '', 1), c('ma_stt', 'Mã STT', '', 1), c('chung_loai', 'Chủng loại', '', 1),
      c('ten_mat_hang', 'Tên mặt hàng', '', 1), c('quy_cach', 'Quy cách', '', 1), c('chieu_dai', 'Chiều dài', '', 1),
      c('dvt', 'ĐVT', '', 1), c('so_luong', 'Số lượng', 'num', 1), c('trong_luong_rieng', 'Trọng lượng riêng', 'num', 1), // linked to Tổng KL, see syncWeight
      c('tong_khoi_luong', 'Tổng khối lượng', 'num', 1), c('ghi_chu', 'Ghi chú', '', 1)
    ],
    // Sheet column order (C..T) for pasting from Excel; null = a sheet column the app does not store.
    excel: ['so_lenh_sx', 'ngay_ban_hanh', 'so_lan_ban_hanh', 'ma_ct', 'ten_ct', 'hang_muc', 'don_vi_gia_cong', 'loai_hinh_sx',
      'ma_stt', 'chung_loai', 'ten_mat_hang', 'quy_cach', 'chieu_dai', 'dvt', 'so_luong', 'trong_luong_rieng', 'tong_khoi_luong', 'ghi_chu']
  },
  bg: {
    label: 'Bàn giao', table: 'ban_giao', view: 'v_ban_giao', lookup: true,
    search: ['ma_stt', 'so_phieu_bg', 'ma_ct', 'ten_mat_hang'],
    cols: [
      c('so_phieu_bg', 'Số phiếu bàn giao', '', 1), c('ma_stt', 'Mã STT', '', 1), c('ma_ct', 'Mã CT'), c('ten_ct', 'Tên CT'),
      c('hang_muc', 'Hạng Mục'), c('don_vi_gia_cong', 'Đơn vị gia công'), c('muc_dich_bg', 'Mục đích bàn giao', '', 1),
      c('ngay_bg', 'Ngày BG', 'date', 1), c('ten_mat_hang', 'Tên mặt hàng'), c('quy_cach', 'Quy cách'),
      c('chieu_dai', 'Chiều dài'), c('dvt', 'ĐVT'), c('so_luong', 'Số lượng', 'num'),
      c('trong_luong_rieng', 'Trọng lượng riêng', 'num'), c('tong_khoi_luong', 'Tổng khối lượng', 'num'),
      c('nguoi_giao', 'Người giao hàng', '', 1), c('nguoi_nhan', 'Người nhận hàng', '', 1),
      c('muc_dich', 'Mục đích (cột U)', '', 1)
    ],
    // B..W; looked-up columns have no input here, so pasted values there are skipped.
    excel: ['so_lenh_sx', 'ngay_ban_hanh', 'so_lan_ban_hanh', 'so_phieu_bg', 'ma_ct', 'ten_ct', 'hang_muc', 'don_vi_gia_cong',
      'muc_dich_bg', 'ngay_bg', 'ma_stt', 'chung_loai', 'ten_mat_hang', 'quy_cach', 'chieu_dai', 'dvt', 'so_luong',
      'trong_luong_rieng', 'tong_khoi_luong', 'muc_dich', 'nguoi_giao', 'nguoi_nhan']
  },
  xk: {
    label: 'Xuất kho', table: 'xuat_kho', view: 'v_xuat_kho', lookup: true, bulk: true,
    search: ['ma_stt', 'so_pxk', 'tham_chieu', 'ma_ct', 'ten_mat_hang'],
    cols: [
      c('tham_chieu', 'Tham chiếu', '', 1), c('ngay_xk', 'Ngày XK', 'date', 1), c('so_pxk', 'Số PXK', '', 1),
      c('loai_hinh_xuat', 'Loại hình xuất', '', 1), c('hinh_thuc_xuat', 'Hình thức xuất', '', 1),
      c('ma_ct', 'Mã CT'), c('ten_ct', 'Tên CT'), c('hang_muc', 'Hạng Mục'), c('ma_stt', 'Mã STT', '', 1),
      c('ten_mat_hang', 'Tên mặt hàng'), c('chieu_dai', 'Chiều dài'), c('quy_cach', 'Quy cách'), c('dvt', 'ĐVT'),
      c('so_luong', 'Số lượng', 'num'), c('trong_luong_rieng', 'Trọng lượng riêng', 'num'),
      c('tong_khoi_luong', 'Tổng khối lượng', 'num'), c('ghi_chu', 'Ghi chú', '', 1), c('so_lenh_xuat', 'Số lệnh xuất', '', 1),
      c('so_lenh_van_chuyen', 'Số lệnh vận chuyển', '', 1), c('bo_phan_nhan', 'Bộ phận/Đơn vị nhận', '', 1),
      c('so_xe', 'Số xe', '', 1), c('nguoi_lap_phieu', 'Người lập phiếu', '', 1), c('nguoi_van_chuyen', 'Người vận chuyển', '', 1),
      c('bao_ve', 'Bảo vệ', '', 1), c('thu_kho', 'Thủ kho', '', 1), c('ghi_chu_2', 'Ghi chú 2', '', 1)
    ],
    // C..AD
    excel: ['tham_chieu', 'ngay_xk', 'so_pxk', 'loai_hinh_xuat', 'hinh_thuc_xuat', 'ma_ct', 'ten_ct', 'hang_muc', 'ma_stt',
      'chung_loai', 'ten_mat_hang', 'chieu_dai', 'quy_cach', 'dvt', 'so_luong', 'trong_luong_rieng', 'tong_khoi_luong', 'ghi_chu',
      null, 'so_lenh_xuat', 'so_lenh_van_chuyen', 'bo_phan_nhan', 'so_xe', 'nguoi_lap_phieu', 'nguoi_van_chuyen', 'bao_ve',
      'thu_kho', 'ghi_chu_2']
  }
};
const XK_HEAD = ['tham_chieu', 'ngay_xk', 'so_pxk', 'loai_hinh_xuat', 'hinh_thuc_xuat', 'so_lenh_xuat', 'so_lenh_van_chuyen',
  'bo_phan_nhan', 'so_xe', 'nguoi_lap_phieu', 'nguoi_van_chuyen', 'bao_ve', 'thu_kho', 'ghi_chu'];

// ---------- boot / auth ----------
function notice(title, html) {
  $('#notice-title').textContent = title;
  $('#notice-body').innerHTML = html; // static text from this file only
  $('#notice').hidden = false;
}

function boot() {
  if (!CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY) {
    return notice('Chưa cấu hình kết nối',
      '<p>Ứng dụng chưa có khóa kết nối Supabase nên chưa thể mở.</p>' +
      '<p>Mở file <code>config.js</code> (cùng thư mục với trang này), dán khóa vào <code>SUPABASE_ANON_KEY</code>, lưu file rồi tải lại trang.</p>' +
      '<p class="muted">Khóa lấy ở Supabase: Project Settings &gt; API &gt; anon / publishable key.</p>');
  }
  if (!window.supabase || !window.supabase.createClient) {
    return notice('Không tải được thư viện Supabase', '<p>Kiểm tra kết nối Internet rồi tải lại trang.</p>');
  }
  db = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
  setupUi();
  // Defer: calling Supabase inside this callback can deadlock the auth lock.
  db.auth.onAuthStateChange((ev, session) => setTimeout(() => session ? showApp(session) : showLogin(), 0));
}

function showLogin() {
  state.user = null;
  $('#app').hidden = true;
  $('#login').hidden = false;
  $('#login-form [name=email]').focus();
}

function showApp(session) {
  $('#user-email').textContent = session.user.email || '';
  $('#login').hidden = true;
  if (state.user === session.user.id) return; // token refresh etc.
  const same = state.lastUser === session.user.id; // logged in again after the session expired: keep typed rows
  state.user = state.lastUser = session.user.id;
  $('#app').hidden = false;
  if (!same) bc.stale = true; // another user: don't show the previous user's report
  setLoai(state.loai, same);
}

// ---------- UI wiring ----------
function setupUi() {
  $('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, err = $('.error', f), btn = $('button', f);
    err.textContent = '';
    btn.disabled = true;
    const { error } = await db.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
    btn.disabled = false;
    if (error) err.textContent = viErr(error);
    else f.password.value = '';
  });
  $('#logout').addEventListener('click', async () => {
    const n = $$('tr.addrow').filter(t => t.dataset.dirty).length;
    if (n && !confirm('Còn ' + n + ' dòng đang nhập chưa lưu. Vẫn đăng xuất?')) return;
    const { error } = await db.auth.signOut({ scope: 'local' }); // the account is shared: log out this browser only
    if (error) alert(viErr(error));
  });

  $$('.so input').forEach(r => r.addEventListener('change', () => {
    const n = $$('tr.addrow').filter(t => t.dataset.dirty).length;
    if (n && !confirm('Đổi sổ sẽ bỏ ' + n + ' dòng đang nhập chưa lưu. Tiếp tục?')) return $$('.so input').forEach(x => { x.checked = x.value === state.loai; });
    setLoai(r.value);
  }));

  document.addEventListener('input', e => { if (e.target.dataset && e.target.dataset.bad != null) clearBad(e.target); });
  document.addEventListener('focusout', e => { if (e.target.matches && e.target.matches('input.num, input.date')) tidy(e.target); });

  setupNav();

  for (const key in VIEWS) buildList(key);
  buildBc();
  setupCellSelect();
  $$('form[data-print]').forEach(setupPrint);
}

// ---------- drag a block of cells, then Ctrl+C, like Excel ----------
// Copies the stored values (0.09, 2026-12-09), not the vi-VN display ("0,09", "09/12/2026"), which en-US Excel misreads.
// Works on any panel table whose data rows carry data-r (list rows, report rows); add rows, the empty row,
// tfoot and the button column (td.act) are never part of a block.
const cellSel = { key: null, a: null, b: null, drag: false }; // a = anchor cell, b = cell under the mouse: { r: data-r, c: data column }
const actOff = tr => tr.cells[0].classList.contains('act') ? 1 : 0; // leading button column, not a data column
function cellAt(td) {
  const tr = td && td.parentElement;
  return tr && tr.dataset.r != null && !td.classList.contains('act') ? { r: +tr.dataset.r, c: td.cellIndex - actOff(tr) } : null;
}
// The rows and data columns behind the tables of a panel, in the order shown.
const gridOf = key => VIEWS[key] ? { rows: state.lists[key].rows, cols: VIEWS[key].cols.filter(x => x.list) } : bc;
function cellBox() {
  const { a, b } = cellSel;
  return { r1: Math.min(a.r, b.r), r2: Math.max(a.r, b.r), c1: Math.min(a.c, b.c), c2: Math.max(a.c, b.c) };
}
function paintSel() {
  $$('td.sel').forEach(td => td.classList.remove('sel'));
  if (!cellSel.a) return;
  const { r1, r2, c1, c2 } = cellBox();
  $$('#panel-' + cellSel.key + ' tbody tr[data-r]').forEach(tr => {
    const r = +tr.dataset.r, off = actOff(tr);
    if (r >= r1 && r <= r2) for (let c = c1; c <= c2; c++) tr.cells[c + off].classList.add('sel');
  });
}
function clearSel() { if (cellSel.a) { cellSel.a = null; paintSel(); } }
// One drag frame: scroll when the mouse is near or past an edge of the data area, then extend the block
// to the cell under the mouse (clamped into the visible data area, so dragging outside still picks a cell).
function dragStep() {
  cellSel.raf = 0;
  if (!cellSel.drag || !cellSel.a) return;
  const wrap = cellSel.wrap, r = wrap.getBoundingClientRect(), [x, y] = cellSel.pt;
  // Data area = inside the scrollbars, below the sticky header, right of the sticky button column, above a sticky total row.
  const act = $('th.act', wrap), foot = $('tfoot td', wrap); // the th/td cells are sticky, the thead/tfoot are not
  const top = $('thead th', wrap).getBoundingClientRect().bottom, left = act ? act.getBoundingClientRect().right : r.left + wrap.clientLeft;
  const right = r.left + wrap.clientLeft + wrap.clientWidth;
  const bottom = Math.min(r.top + wrap.clientTop + wrap.clientHeight, foot ? foot.getBoundingClientRect().top : Infinity);
  const EDGE = 16, step = d => Math.min(40, Math.ceil((EDGE - d) / 3)); // d: distance in from the edge, negative outside: faster the further out
  const dx = x < left + EDGE ? -step(x - left) : x > right - EDGE ? step(right - x) : 0;
  const dy = y < top + EDGE ? -step(y - top) : y > bottom - EDGE ? step(bottom - y) : 0;
  const sx = wrap.scrollLeft, sy = wrap.scrollTop;
  if (dx || dy) wrap.scrollBy(dx, dy);
  const lim = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const el = document.elementFromPoint(lim(x, left + 2, right - 2), lim(y, top + 2, bottom - 2));
  const h = cellAt(el && el.closest('#panel-' + cellSel.key + ' tbody td'));
  if (h && (h.r !== cellSel.b.r || h.c !== cellSel.b.c)) { cellSel.b = h; paintSel(); }
  if (wrap.scrollLeft !== sx || wrap.scrollTop !== sy) cellSel.raf = requestAnimationFrame(dragStep); // keep going while the mouse rests at the edge
}
function setupCellSelect() {
  document.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    const td = !e.target.closest('button, input, a') && e.target.closest('[id^=panel-] tbody td'), h = cellAt(td);
    if (!h) { if (!e.target.matches('.table-wrap')) clearSel(); return; } // the wrap itself is only hit on its scrollbars: keep the block
    e.preventDefault(); // stop the browser's own selection, which runs across whole rows
    getSelection().removeAllRanges();
    if (document.activeElement && document.activeElement.matches('input, textarea')) document.activeElement.blur(); // so Ctrl+C reaches us
    const key = td.closest('[id^=panel-]').id.slice(6);
    if (!(e.shiftKey && cellSel.a && cellSel.key === key)) cellSel.a = h; // Shift+click extends the block
    Object.assign(cellSel, { key, b: h, drag: true, wrap: td.closest('.table-wrap') });
    paintSel();
  });
  document.addEventListener('mousemove', e => {
    if (!cellSel.drag) return;
    cellSel.pt = [e.clientX, e.clientY];
    if (!cellSel.raf) cellSel.raf = requestAnimationFrame(dragStep);
  });
  document.addEventListener('mouseup', () => { cellSel.drag = false; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.target.closest('input, textarea, dialog')) clearSel(); });
  document.addEventListener('copy', e => {
    if (!cellSel.a || cellSel.key !== state.tab || e.target.closest('input, textarea') || !getSelection().isCollapsed) return;
    const { rows, cols } = gridOf(cellSel.key), { r1, r2, c1, c2 } = cellBox();
    const cell = v => v == null ? '' : String(v).replace(/\s*[\t\r\n]+\s*/g, ' ');
    e.clipboardData.setData('text/plain', rows.slice(r1, r2 + 1).map(r => cols.slice(c1, c2 + 1).map(x => cell(r[x.k])).join('\t')).join('\r\n'));
    e.preventDefault();
  });
}

function setLoai(loai, keepRows) {
  state.loai = loai;
  localStorage.setItem('loai', loai);
  document.body.dataset.loai = loai;
  $$('.so input').forEach(r => { r.checked = r.value === loai; });
  if (!keepRows) $$('tr.addrow').forEach(dropRow); // their looked-up cells and Mã STT belong to the old sổ
  for (const k in state.lists) { Object.assign(state.lists[k], { page: 0, stale: true, nextNum: null, stop: true }); updateBar(k); } // stop: a save running now does not open a new row
  $$('.sheet').forEach(s => { s.innerHTML = ''; });
  $$('[data-act=print]').forEach(b => { b.disabled = true; });
  $$('form[data-print] + .status').forEach(s => { s.textContent = ''; });
  $$('form[data-print]').forEach(f => { delete f.dataset.loai; }); // a phiếu opened from Báo cáo for another sổ
  showTab(state.tab);
}

const PAGE_CSS = {
  phieu: '@page { size: A4 landscape; margin: 1.3cm 0.6cm 1cm; }',
  bangke: '@page { size: A4 portrait; margin: 1.3cm 0.8cm 1cm; }'
};
function showTab(tab) {
  state.tab = tab;
  $$('.nav-item').forEach(t => { if (t.dataset.tab === tab) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });
  $$('.panel').forEach(p => { p.hidden = p.id !== 'panel-' + tab; });
  $('#crumb').innerHTML = '<span class="m">' + NAV[tab].mod + '</span><span aria-hidden="true"> › </span><b>' + NAV[tab].label + '</b>';
  $('#page-style').textContent = PAGE_CSS[tab] || '';
  bcColour();
  if (VIEWS[tab] && state.lists[tab].stale) loadList(tab);
  if (tab === 'baocao' && bc.stale) loadBc();
  fitTable();
}

// The screen's scroll box (a list table, the dashboard, a print preview) is sized to the window, so the page itself never scrolls.
function fitTable() {
  const w = $$('.panel:not([hidden]) :is(.table-wrap:not(.dash .table-wrap), .dash, .sheet-wrap)').find(e => e.offsetParent);
  if (w) w.style.maxHeight = Math.max(0, innerHeight - w.getBoundingClientRect().top - 16) + 'px'; // CSS min-height is the floor
}
addEventListener('resize', fitTable);

// ---------- navigation: the left sidebar, built from MODULES ----------
// A nav of buttons, the current screen marked aria-current="page" (a sidebar with group headings and a disabled module
// is not a tab list). Thép cắt, when it comes, is one more entry with its own items; today it is only announced.
const ICON = { // 24 x 24 line icons in currentColor
  cauKien: '<path d="M5 5h14M5 19h14M12 5v14"/>', // an I-beam
  thepCat: '<circle cx="6" cy="7" r="2.5"/><circle cx="6" cy="17" r="2.5"/><path d="M8.2 8.4 20 17M8.2 15.6 20 7"/>', // scissors
  lsx: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3.5h6M9 10h6M9 14h6M9 18h3"/>',
  bg: '<path d="M4 9h14l-3.5-3.5M20 15H6l3.5 3.5"/>',
  xk: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>',
  phieu: '<path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2"/><path d="M7 14h10v6H7z"/>',
  bangke: '<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M4 9h16M4 14h16M10 9v11"/>',
  baocao: '<path d="M4 20h16M7 16v-5M12 16V6M17 16v-8"/>',
  mini: '<path d="M14 6l-6 6 6 6"/>'
};
const MODULES = [
  { id: 'cauKien', label: 'Cấu kiện', groups: [
    { label: 'Dữ liệu', items: [{ tab: 'lsx', label: 'Lệnh SX' }, { tab: 'bg', label: 'Bàn giao' }, { tab: 'xk', label: 'Xuất kho' }] },
    { label: 'In', items: [{ tab: 'phieu', label: 'In phiếu XK' }, { tab: 'bangke', label: 'In bảng kê' }] },
    { items: [{ tab: 'baocao', label: 'Báo cáo' }] }] }, // no heading: a separator (a "Báo cáo" heading over "Báo cáo" says nothing)
  { id: 'thepCat', label: 'Thép cắt', soon: true }
];
const svg = k => '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[k] + '</svg>';
const NAV = {}; // tab -> { mod, label }, for the breadcrumb

function setupNav() {
  const nav = $('.side-nav'), body = document.body, mini = $('#side-mini');
  nav.innerHTML = MODULES.map(m => m.soon
    ? '<div class="mod soon"><button class="mod-name" type="button" aria-disabled="true" title="Kho ' + m.label + ': sắp có, chưa dùng được">' + svg(m.id) +
      '<span class="lbl">' + m.label + '</span><span class="badge">Sắp có</span></button></div>'
    : '<div class="mod"><p class="mod-name" title="' + m.label + '">' + svg(m.id) + '<span class="lbl">' + m.label + '</span></p>' + m.groups.map(g =>
      (g.label ? '<p class="grp" id="grp-' + g.items[0].tab + '">' + g.label + '</p><ul aria-labelledby="grp-' + g.items[0].tab + '">' : '<hr class="sep"><ul>') +
      g.items.map(it => {
        NAV[it.tab] = { mod: m.label, label: it.label };
        return '<li><button class="nav-item" type="button" id="tab-' + it.tab + '" data-tab="' + it.tab + '" aria-controls="panel-' + it.tab + '" title="' + it.label + '">' +
          svg(it.tab) + '<span class="lbl">' + it.label + '</span></button></li>';
      }).join('') + '</ul>').join('') + '</div>').join('');
  nav.addEventListener('click', e => {
    const b = e.target.closest('.nav-item');
    if (b) { showTab(b.dataset.tab); drawer(false); }
  });
  nav.addEventListener('keydown', e => { // Up / Down / Home / End move between the entries; Tab works as usual, Enter / Space open
    const list = $$('.nav-item, .mod.soon .mod-name', nav), i = list.indexOf(document.activeElement);
    const j = i < 0 ? null : { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 }[e.key];
    if (j == null) return;
    e.preventDefault();
    list[(j + list.length) % list.length].focus();
  });
  // Collapse to icons (desktop), remembered
  const setMini = on => {
    body.classList.toggle('side-mini', on);
    localStorage.setItem('side', on ? 'mini' : '');
    mini.setAttribute('aria-expanded', !on);
    mini.title = mini.ariaLabel = on ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên';
    fitTable();
  };
  mini.innerHTML = svg('mini');
  setMini(localStorage.getItem('side') === 'mini');
  mini.addEventListener('click', () => setMini(!body.classList.contains('side-mini')));
  // The drawer (phone)
  $('#side-open').addEventListener('click', () => drawer(true));
  $('.side-backdrop').addEventListener('click', () => drawer(false));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && body.classList.contains('drawer-open')) drawer(false); });
  addEventListener('resize', () => { if (innerWidth >= 900) drawer(false); });
}

// Open / close the phone drawer. The rest of the page is inert meanwhile, so focus stays in the drawer;
// on close it goes back to the menu button.
function drawer(open) {
  const body = document.body, btn = $('#side-open');
  if (body.classList.contains('drawer-open') === open) return;
  body.classList.toggle('drawer-open', open);
  btn.setAttribute('aria-expanded', open);
  $('.side-backdrop').hidden = !open;
  $('.main').inert = open;
  if (open) ($('.nav-item[aria-current=page]') || $('.nav-item')).focus();
  else if (btn.offsetParent) btn.focus(); // ☰ is hidden once the window is wide again
}

// ---------- generic list ----------
function buildList(key) {
  const v = VIEWS[key];
  state.lists[key] = { page: 0, q: '', rows: [], count: 0, stale: true, req: 0 };
  const p = $('#panel-' + key);
  p.innerHTML =
    '<div class="toolbar">' +
      '<label class="f search"><span>Tìm</span><input type="search" autocomplete="off" placeholder="' +
        esc(v.search.map(k => v.cols.find(x => x.k === k).l).join(', ')) + '"></label>' +
      '<button class="btn primary" type="button" data-act="add">Thêm</button>' +
      '<button class="btn primary" type="button" data-act="saveall" hidden>Lưu tất cả</button>' +
      '<button class="btn" type="button" data-act="cancelall" hidden>Hủy tất cả</button>' +
      (v.bulk ? '<button class="btn" type="button" data-act="bulk">Thêm nhiều dòng</button>' : '') + PAGER +
    '</div>' +
    '<p class="status" role="status"></p>' +
    '<div class="table-wrap" tabindex="0" role="region" aria-label="Bảng ' + esc(v.label) + '"><table class="grid"><thead><tr>' +
      '<th class="act"><span class="sr-only">Thao tác</span></th>' +
      v.cols.filter(x => x.list).map(x => '<th' + (x.t === 'num' ? ' class="n"' : '') + '>' + esc(x.l) + '</th>').join('') +
    '</tr></thead><tbody></tbody></table></div>';

  const s = state.lists[key];
  let timer;
  $('input[type=search]', p).addEventListener('input', e => {
    clearTimeout(timer);
    timer = setTimeout(() => { s.q = e.target.value.trim(); s.page = 0; loadList(key); }, 350);
  });
  wirePager(p, s, () => loadList(key));
  p.addEventListener('click', e => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const act = b.dataset.act, row = s.rows[b.dataset.i];
    if (act === 'add') focusRow(key, addRow(key));
    else if (act === 'saveall') saveAll(key);
    else if (act === 'cancelall') cancelAll(key);
    else if (act === 'bulk') openBulk();
    else if (act === 'prev') { s.page--; loadList(key); }
    else if (act === 'next') { s.page++; loadList(key); }
    else if (act === 'edit') openForm(key, row);
    else if (act === 'del') delRow(key, row);
  });
  wireAddRows(key);
}

async function loadList(key) {
  const v = VIEWS[key], s = state.lists[key], p = $('#panel-' + key), st = $('.status', p);
  const req = ++s.req;
  s.stale = false;
  st.className = 'status';
  st.textContent = 'Đang tải…';
  let q = db.from(v.view).select('*', { count: 'exact' }).eq('loai', state.loai);
  if (s.q) {
    const pat = '"%' + s.q.replace(/["\\]/g, '') + '%"';
    q = q.or(v.search.map(k => k + '.ilike.' + pat).join(','));
  }
  const { data, error, count } = await q.order('id', { ascending: false }).range(s.page * PAGE, s.page * PAGE + PAGE - 1);
  if (req !== s.req) return; // a newer request is running
  // Page past the end (e.g. last row of the last page deleted): go back to the last valid page.
  if (s.page > 0 && (error ? error.code === 'PGRST103' : !data.length)) {
    s.page = count != null ? Math.max(0, Math.ceil(count / PAGE) - 1) : s.page - 1;
    return loadList(key);
  }
  if (error) {
    st.className = 'status error';
    st.textContent = viErr(error);
    return;
  }
  s.rows = data;
  s.count = count || 0;
  const cols = v.cols.filter(x => x.list), tb = $('tbody', p);
  const adds = $$('tr.addrow', tb), had = adds.some(r => r.contains(document.activeElement)) && document.activeElement;
  tb.innerHTML = data.length ? data.map((r, i) =>
    '<tr data-r="' + i + '"><td class="act"><button class="btn sm" type="button" data-act="edit" data-i="' + i + '" aria-label="Sửa ' + esc(r.ma_stt) + '">Sửa</button>' +
    '<button class="btn sm danger" type="button" data-act="del" data-i="' + i + '" aria-label="Xóa ' + esc(r.ma_stt) + '">Xóa</button></td>' +
    cols.map(x => {
      const t = fmt(r[x.k], x.t);
      return x.t === 'num' ? '<td class="n">' + esc(t) + '</td>' : '<td title="' + esc(t) + '">' + esc(t) + '</td>';
    }).join('') + '</tr>').join('')
    : '<tr><td class="empty" colspan="' + (cols.length + 1) + '">' +
      (s.q ? 'Không có dòng nào khớp "' + esc(s.q) + '".' : 'Sổ ' + esc(SO[state.loai]) + ' chưa có dòng nào. Bấm Thêm để nhập.') + '</td></tr>';
  if (cellSel.key === key) cellSel.a = null; // the rows under the block are gone
  if (adds.length) { // keep the rows being typed across reloads
    const empty = $('td.empty', tb);
    if (empty) tb.removeChild(empty.parentElement);
    tb.prepend(...adds);
    if (had) had.focus();
  }
  st.textContent = listStatus(key);
  showPager(p, s);
  fitTable();
}

// Pager shared by the list tabs and the paged reports. s: { page, count }.
const PAGER = '<div class="pager"><button class="btn" type="button" data-act="prev">Trang trước</button>' +
  '<label class="pageinfo">Trang <input class="pagego" type="number" min="1" value="1" aria-label="Đến trang"> / <span class="pages">1</span></label>' +
  '<button class="btn" type="button" data-act="next">Trang sau</button></div>';
// Go to page: Enter or leaving the box; out-of-range numbers are clamped.
function wirePager(el, s, load) {
  const go = $('.pagego', el);
  const goPage = () => {
    const pages = Math.max(1, Math.ceil(s.count / PAGE));
    const n = Math.min(pages, Math.max(1, Math.round(Number(go.value)) || 1)) - 1;
    if (n !== s.page) { s.page = n; load(); } else go.value = s.page + 1;
  };
  go.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); goPage(); } });
  go.addEventListener('change', goPage);
}
function showPager(el, s) {
  const pages = Math.max(1, Math.ceil(s.count / PAGE));
  $('.pagego', el).value = s.page + 1;
  $('.pagego', el).max = pages;
  $('.pages', el).textContent = pages;
  $('[data-act=prev]', el).disabled = s.page <= 0;
  $('[data-act=next]', el).disabled = s.page >= pages - 1;
}

const listStatus = key => { const s = state.lists[key]; return s.count.toLocaleString('vi-VN') + ' dòng' + (s.q ? ' khớp tìm kiếm' : '') + ', mới nhất ở trên.'; };

// After any write, every list may be out of date (views join lenh_sx).
function afterWrite(key) {
  for (const k in state.lists) state.lists[k].stale = true;
  bc.stale = true;
  return loadList(key);
}

async function delRow(key, row) {
  if (!row || !confirm('Xóa dòng Mã STT ' + row.ma_stt + ' khỏi ' + VIEWS[key].label + ' (sổ ' + SO[state.loai] + ')?\nKhông thể hoàn tác.')) return;
  const { data, error } = await db.from(VIEWS[key].table).delete().eq('id', row.id).select('id');
  if (error) return alert(viErr(error));
  if (!data.length) alert('Không xóa được dòng ' + row.ma_stt + ': dòng không còn hoặc không có quyền xóa. Danh sách sẽ được tải lại.');
  else toast('Đã xóa dòng ' + row.ma_stt + '.');
  afterWrite(key);
}

// ---------- forms ----------
// Number and date boxes are text boxes: an en-US Chrome reads "0,09" typed in <input type=number> as 9 and shows
// <input type=date> as mm/dd/yyyy. Here numbers show as "1130,4" and dates as dd/mm/yyyy (typed dates are day first).
const IN_ATTRS = { num: 'type="text" inputmode="decimal" class="num" autocomplete="off"',
  date: 'type="text" inputmode="text" placeholder="dd/mm/yyyy" class="date" autocomplete="off"' }; // iOS numeric pads have no "/"
// data-v keeps the exact number written into a box: what the box shows may round it (6 decimals).
const numAttr = v => v == null || v === '' ? '' : ' data-v="' + Number(v) + '"';
// Write a number into a box; a good value there also ends a "không đọc được" flag on it.
function putNum(i, v) { i.value = numText(v); if (v == null || v === '') delete i.dataset.v; else { i.dataset.v = Number(v); clearBad(i); } }
const finite = v => v == null || v === '' || Number.isFinite(Number(v)) ? v : null; // "1e400" is Infinity: unreadable
// '' = empty, null = unreadable, else a numeric string.
function readNum(i) { const raw = i.value.trim(); return raw === '' ? '' : finite(i.dataset.v != null && raw === numText(i.dataset.v) ? i.dataset.v : parseTyped(raw)); }
function markBad(i, raw) { i.dataset.bad = raw; i.setAttribute('aria-invalid', 'true'); i.title = 'Ô không đọc được: "' + raw + '"'; }
function clearBad(i) { delete i.dataset.bad; i.removeAttribute('aria-invalid'); i.title = ''; }
// Leaving a number / date box rewrites it as it will be saved ("1.130,4" -> "1130,4"), or flags it.
// An empty box is left alone: a pasted cell that could not be read is empty and must stay flagged until edited.
function tidy(i) {
  const raw = i.value.trim(), isNum = i.classList.contains('num');
  if (raw === '') return;
  const v = isNum ? readNum(i) : parseVnDate(raw);
  if (v == null) return markBad(i, raw);
  clearBad(i);
  if (isNum) putNum(i, v); else i.value = vnDate(v);
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const badMsg = (key, i) => 'ô không đọc được: ' + VIEWS[key].cols.find(x => x.k === i.name).l + ' "' + i.dataset.bad + '"';

function fieldHtml(x, val) {
  const key = x.k === 'ma_stt';
  const attrs = (IN_ATTRS[x.t] || 'type="text"') + (x.t === 'num' ? numAttr(val) : '');
  const shown = x.t === 'num' ? numText(val) : x.t === 'date' ? vnDate(val) : val;
  return '<label class="f' + (key ? ' key' : '') + '"><span>' + esc(x.l) + '</span><input name="' + x.k + '" ' + attrs +
    ' value="' + esc(shown) + '"' + (key ? ' required autocomplete="off"' : '') + '></label>';
}

// el: a <form> (modal) or the inline add <tr>. A number / date box that cannot be read gives null and is flagged data-bad.
function readForm(el, cols) {
  const o = {};
  for (const x of cols) {
    const i = $('[name="' + x.k + '"]', el), raw = i.value.trim();
    const v = raw === '' ? null : x.t === 'num' ? readNum(i) : x.t === 'date' ? parseVnDate(raw) : x.k === 'ma_stt' ? raw.toUpperCase() : raw;
    if (raw !== '' && v == null) markBad(i, raw);
    o[x.k] = x.t === 'num' && v != null ? Number(v) : v;
  }
  return o;
}

function openDialog(html) {
  const dlg = $('#dlg'), opener = document.activeElement;
  dlg.innerHTML = html;
  dlg.onclose = () => { if (opener && opener.focus) opener.focus(); };
  $('[data-close]', dlg).onclick = () => dlg.close();
  dlg.showModal();
  return $('form', dlg);
}

const soTag = () => '<small>sổ ' + esc(SO[state.loai]) + '</small>';
const dlgActions = save => '<p class="error" role="alert"></p><div class="actions">' +
  '<button class="btn" type="button" data-close>Hủy</button><button class="btn primary" type="submit">' + save + '</button></div>';

async function findStt(ma, loai = state.loai) {
  const { data, error } = await db.from('lenh_sx')
    .select('ma_stt,ma_ct,ten_ct,hang_muc,don_vi_gia_cong,ten_mat_hang,quy_cach,chieu_dai,dvt,so_luong,trong_luong_rieng')
    .eq('loai', loai).eq('ma_stt', ma).maybeSingle();
  if (error) throw error;
  return data;
}

// Next Mã STT = T + max number + 1 (checks 4-6 digit codes; text order alone would put T9999 after T10000).
async function nextStt() {
  const res = await Promise.all([4, 5, 6].map(n => db.from('lenh_sx').select('ma_stt').eq('loai', state.loai)
    .filter('ma_stt', 'match', '^T[0-9]{' + n + '}$').order('ma_stt', { ascending: false }).limit(1)));
  let max = 0;
  for (const { data, error } of res) {
    if (error) throw error;
    if (data[0]) max = Math.max(max, parseInt(data[0].ma_stt.slice(1), 10));
  }
  return 'T' + String(max + 1).padStart(4, '0');
}

// Lệnh SX: Trọng lượng riêng and Tổng KL are both typeable (Excel has R = S/Q on some rows, S = R*Q on others).
// Typing one fills the other from Số lượng; changing Số lượng recomputes from the one typed last.
function syncWeight(box, e) {
  const el = n => box.querySelector('[name=' + n + ']');
  const sl = el('so_luong'), r = el('trong_luong_rieng'), s = el('tong_khoi_luong');
  const name = e.target.name;
  if (name === 'trong_luong_rieng' || name === 'tong_khoi_luong') box.dataset.wsrc = name;
  else if (name !== 'so_luong') return;
  // Nothing typed yet (Sửa, a paste): keep Trọng lượng riêng, so a new Số lượng changes Tổng KL.
  const src = box.dataset.wsrc || (r.value !== '' ? 'trong_luong_rieng' : 'tong_khoi_luong');
  const q = readNum(sl), rv = readNum(r), sv = readNum(s), round = x => Math.round(x * 1e6) / 1e6;
  if (src === 'trong_luong_rieng') { if (rv && q) putNum(s, round(rv * q)); }
  else if (sv && Number(q)) putNum(r, round(sv / q));
}
const ruleErr = (msg, field) => Object.assign(new Error(msg), { vi: true, field });
// Which cell to point at for a save error.
const errField = e => e.field || (['23505', '23503', '23502'].includes(e.code) ? 'ma_stt' : null);

// Sửa: save one edited row (adding goes through saveRows). Caller runs afterWrite().
async function saveRow(key, data, row) {
  const v = VIEWS[key], loai = state.loai; // one sổ for the whole save
  if (!data.ma_stt) throw ruleErr('Chưa nhập Mã STT.', 'ma_stt');
  if (v.lookup && !(await findStt(data.ma_stt, loai))) throw ruleErr('Mã STT ' + data.ma_stt + ' không có trong Lệnh SX nên chưa lưu được.', 'ma_stt');
  // One BG row per Mã STT (as in Excel); a second one would double "SL đã BG".
  if (key === 'bg') {
    const dup = await db.from('ban_giao').select('id').eq('loai', loai).eq('ma_stt', data.ma_stt).neq('id', row.id).limit(1);
    if (dup.error) throw dup.error;
    if (dup.data.length) throw ruleErr('Mã STT ' + data.ma_stt + ' đã có dòng Bàn giao. Hãy tìm dòng đó và bấm Sửa thay vì thêm dòng mới.', 'ma_stt');
  }
  const { data: got, error } = await db.from(v.table).update(data).eq('id', row.id).select('id');
  if (error) throw error;
  if (!got.length) throw Object.assign(ruleErr('Dòng này không còn trong sổ (có thể vừa bị xóa). Danh sách sẽ được tải lại.'), { gone: true });
}

// Edit one row in a dialog (adding happens inline in the table, see addRow).
function openForm(key, row) {
  const v = VIEWS[key], edit = v.cols.filter(x => x.e);
  const form = openDialog(
    '<form class="dlg"><h2 id="dlg-title">Sửa dòng ' + esc(v.label) + ' ' + soTag() + '</h2>' +
    '<div class="fields">' + edit.map(x => fieldHtml(x, row[x.k])).join('') + '</div>' +
    (v.lookup ? '<div class="lookup" aria-live="polite"></div>' : '') +
    dlgActions('Lưu thay đổi') + '</form>');
  const err = $('.error', form), out = $('.lookup', form), stt = form.elements.ma_stt;
  if (key === 'lsx') form.addEventListener('input', e => syncWeight(form, e));

  async function lookup() {
    const ma = normStt(stt.value);
    if (!ma) { out.innerHTML = '<p class="muted">Nhập Mã STT để xem mặt hàng từ Lệnh SX.</p>'; return; }
    try {
      const r = await findStt(ma);
      if (normStt(stt.value) !== ma) return; // user kept typing
      out.innerHTML = r
        ? '<dl><div><dt>Tên mặt hàng</dt><dd>' + esc(r.ten_mat_hang) + '</dd></div><div><dt>Quy cách</dt><dd>' + esc(r.quy_cach) +
          '</dd></div><div><dt>Số lượng</dt><dd>' + esc(num(r.so_luong)) + '</dd></div><div><dt>Mã CT</dt><dd>' + esc(r.ma_ct) + '</dd></div></dl>'
        : '<p class="warn">Không có Mã STT ' + esc(ma) + ' trong Lệnh SX sổ ' + esc(SO[state.loai]) + '.</p>';
    } catch (e) {
      out.innerHTML = '<p class="warn">' + esc(viErr(e)) + '</p>';
    }
  }
  if (v.lookup) {
    let t;
    stt.addEventListener('input', () => { clearTimeout(t); t = setTimeout(lookup, 300); });
    lookup();
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    err.textContent = '';
    const data = readForm(form, edit), bad = $('[data-bad]', form);
    if (bad) { err.textContent = cap(badMsg(key, bad)) + '.'; return bad.focus(); }
    const btn = $('[type=submit]', form);
    btn.disabled = true;
    try {
      await saveRow(key, data, row);
      $('#dlg').close();
      toast('Đã lưu thay đổi.');
      afterWrite(key);
    } catch (ex) {
      err.textContent = viErr(ex);
      if (ex.gone) afterWrite(key);
      const f = errField(ex);
      if (f && form.elements[f]) form.elements[f].focus();
    } finally {
      btn.disabled = false;
    }
  });
}

// ---------- inline add rows (Excel-like: type across, paste blocks, Enter saves a row, "Lưu tất cả" saves all) ----------
const XK_COPY = XK_HEAD.filter(k => k !== 'ghi_chu'); // carried to the next XK line
const MAX_ADD = 500;
const addRows = key => $$('#panel-' + key + ' tbody tr.addrow');
const dropRow = tr => tr.parentNode && tr.parentNode.removeChild(tr);
const fmtT = n => 'T' + String(n).padStart(4, '0');

// Add one entry row below `after` (default: bottom of the add-row block), seeded from the row above.
function addRow(key, init, after) {
  const v = VIEWS[key], p = $('#panel-' + key), tb = $('tbody', p), st = $('.status', p), rows = addRows(key);
  if (rows.length >= MAX_ADD) { st.className = 'status error'; st.textContent = 'Tối đa ' + MAX_ADD + ' dòng nhập cùng lúc. Hãy lưu bớt rồi thêm tiếp.'; return null; }
  const above = after || rows[rows.length - 1];
  if (!init) {
    init = {};
    if (key === 'xk' && above) XK_COPY.forEach(k => { init[k] = $('[name=' + k + ']', above).value; });
  }
  const tr = document.createElement('tr');
  tr.className = 'addrow';
  if (key === 'xk' && Object.keys(init).length) tr.dataset.head = '1'; // header copied: typing starts at Mã STT
  init = { ...init }; // defaults: today in date boxes, Loại hình xuất by sổ
  v.cols.forEach(x => { if (x.t === 'date' && !init[x.k]) init[x.k] = isoToday(); });
  if (key === 'xk' && !init.loai_hinh_xuat) init.loai_hinh_xuat = LHX[state.loai];
  tr.innerHTML = '<td class="act"><button class="btn sm primary" type="button" data-row="save">Lưu</button>' +
    '<button class="btn sm" type="button" data-row="cancel">Hủy</button>' +
    '<button class="btn sm" type="button" data-row="plus" aria-label="Thêm dòng bên dưới" title="Thêm dòng bên dưới">+</button></td>' +
    v.cols.filter(x => x.list).map(x => {
      if (!x.e) return '<td class="ro' + (x.t === 'num' ? ' n' : '') + '" data-k="' + x.k + '"></td>';
      const attrs = IN_ATTRS[x.t] || 'type="text" autocomplete="off"';
      return '<td class="in"><input name="' + x.k + '" ' + attrs + ' value="' + esc(x.t === 'date' ? vnDate(init[x.k]) : init[x.k]) + '" aria-label="' + esc(x.l) + ' (dòng mới)"></td>';
    }).join('');
  const empty = $('td.empty', tb);
  if (empty) dropRow(empty.parentElement);
  if (above) above.after(tr); else tb.prepend(tr);
  if (key === 'lsx') seedStt(key, tr);
  if (!rows.length && !st.classList.contains('error')) {
    st.className = 'status';
    st.textContent = 'Dòng mới: Tab sang ô kế, Enter lưu dòng, Esc bỏ dòng. Dán từ Excel được nhiều dòng, nhiều cột.';
  }
  updateBar(key);
  return tr;
}

const focusRow = (key, tr) => tr && $(tr.dataset.head ? '[name=ma_stt]' : 'input', tr).focus();

// Lệnh SX: next Mã STT, computed once per batch, +1 per row, skipping numbers other open rows already use.
function seedStt(key, tr) {
  const s = state.lists[key];
  s.nextNum = s.nextNum || nextStt().then(t => parseInt(t.slice(1), 10), e => { s.nextNum = null; throw e; });
  s.nextNum.then(n => {
    const stt = $('[name=ma_stt]', tr);
    if (!tr.isConnected || stt.value) return;
    const used = new Set(addRows(key).map(r => normStt($('[name=ma_stt]', r).value)));
    while (used.has(fmtT(n))) n++;
    stt.value = fmtT(n);
  }).catch(() => {});
}

function updateBar(key) {
  const p = $('#panel-' + key), n = addRows(key).length;
  $('[data-act=saveall]', p).hidden = $('[data-act=cancelall]', p).hidden = !n;
  $('[data-act=saveall]', p).textContent = 'Lưu tất cả (' + n + ')';
}

// Lệnh SX rows for many Mã STT in one query per 200 codes -> { ma_stt: row }.
async function lookupMany(list, loai = state.loai) {
  const map = {};
  for (let i = 0; i < list.length; i += 200) {
    const { data, error } = await db.from('lenh_sx')
      .select('ma_stt,ma_ct,ten_ct,hang_muc,don_vi_gia_cong,ten_mat_hang,quy_cach,chieu_dai,dvt,so_luong,trong_luong_rieng')
      .eq('loai', loai).in('ma_stt', list.slice(i, i + 200));
    if (error) throw error;
    data.forEach(r => { map[r.ma_stt] = r; });
  }
  return map;
}

// BG/XK: fill the looked-up cells of these add rows from Lệnh SX (one batched query).
async function fillLookup(rows) {
  const want = rows.map(tr => normStt($('[name=ma_stt]', tr).value));
  const list = [...new Set(want.filter(Boolean))];
  let map = {}, err = '';
  if (list.length) try { map = await lookupMany(list); } catch (e) { err = viErr(e); }
  rows.forEach((tr, i) => {
    const stt = $('[name=ma_stt]', tr), ma = want[i], r = map[ma];
    if (!tr.isConnected || normStt(stt.value) !== ma) return; // user kept typing
    const msg = !ma ? '' : err || (r ? '' : 'Không có trong Lệnh SX');
    for (const td of $$('td.ro', tr)) {
      const k = td.dataset.k;
      const val = !r ? '' : k === 'tong_khoi_luong' ? (Number(r.so_luong) || 0) * (Number(r.trong_luong_rieng) || 0) : r[k];
      td.textContent = fmt(val, td.classList.contains('n') ? 'num' : 'text');
      td.classList.remove('warn');
    }
    if (msg) { const td = $('td[data-k=ten_mat_hang]', tr); td.textContent = msg; td.classList.add('warn'); }
    stt.setAttribute('aria-invalid', !!msg);
  });
}

// ---------- paste from Excel ----------
// The owner's Windows is en-US, so Excel copies "2,123.38", accounting cells as " 1.00 " and " - " (zero).
// Also accepts Vietnamese "1.130,4" / "0,09". With both marks the last one is decimal; a lone ',' is
// thousands only when exactly 3 digits follow ("1,130"), else decimal ("0,09"); a lone '.' is decimal.
function parseNum(s) {
  s = s.replace(/[\s _]/g, '');
  if (s === '-') return '0';
  const d = s.lastIndexOf('.'), c = s.lastIndexOf(',');
  if (d >= 0 && c >= 0) s = d > c ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  else if (c >= 0) s = s.indexOf(',') !== c || /^-?[1-9]\d{0,2},\d{3}$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  else if (d >= 0 && s.indexOf('.') !== d) s = s.replace(/\./g, '');
  s = s.replace(/^\+/, '').replace(/\.$/, '');
  return /^-?(\d+(\.\d+)?|\.\d+)(e[-+]?\d+)?$/i.test(s) ? s : null; // what <input type=number> accepts
}
const VN_MONTHS = { 'giêng': 1, 'chính': 1, 'một': 1, 'hai': 2, 'ba': 3, 'tư': 4, 'bốn': 4, 'năm': 5, 'sáu': 6, 'bảy': 7, 'tám': 8, 'chín': 9, 'mười': 10, 'mười một': 11, 'mười hai': 12, 'chạp': 12 };
// One cell -> [a, b, y] for "a/b/y" (order unknown yet) or {y, mo, d} when the order is fixed.
function dateParts(s) {
  s = s.trim().toLowerCase().normalize('NFC').replace(/\s+/g, ' ');
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return { y: +m[1], mo: +m[2], d: +m[3] };
  if ((m = /^(\d{1,2}) tháng (\d{1,2}|[^\d]+?),? (?:năm )?(\d{4})$/.exec(s))) // "2 Tháng Giêng 2026" (XK sheet format)
    return { y: +m[3], mo: /^\d+$/.test(m[2]) ? +m[2] : VN_MONTHS[m[2]], d: +m[1] };
  if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s))) return [+m[1], +m[2], m[3].length === 2 ? 2000 + +m[3] : +m[3]];
  return null;
}
function ymd({ y, mo, d }) {
  const t = new Date(Date.UTC(y, mo - 1, d));
  return mo && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? String(y).padStart(4, '0') + '-' + pad2(mo) + '-' + pad2(d) : null;
}
// "1/5/2026": month first (en-US, like Excel on the owner's machine) unless some cell in the same
// pasted column has a first part over 12, which shows the copy came from a day-first (vi-VN) machine.
function parseDates(cells) {
  const parts = cells.map(dateParts);
  const dayFirst = parts.some(p => Array.isArray(p) && p[0] > 12);
  return parts.map(p => !p ? null : ymd(Array.isArray(p) ? (dayFirst ? { d: p[0], mo: p[1], y: p[2] } : { mo: p[0], d: p[1], y: p[2] }) : p));
}
function parseDate(s) { return parseDates([s])[0]; }
// A number typed by a person (vi-VN): a lone "," or "." is the decimal mark ("1,234" = 1.234); with both, the last one is;
// one mark used several times is thousands, in groups of 3 only. Anything else (spaces, "1e3", "-") is unreadable.
// Pasted Excel cells keep parseNum, which knows en-US copies ("1,130" = 1130).
function parseTyped(s) {
  s = String(s).trim();
  if (!/^[-+]?[\d.,]+$/.test(s)) return null;
  const sign = s[0] === '-' ? '-' : '';
  s = s.replace(/^[-+]/, '');
  let dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : s.includes(',') ? ',' : null, th = dec === '.' ? ',' : '.';
  if (dec && s.indexOf(dec) !== s.lastIndexOf(dec)) { if (s.includes(th)) return null; th = dec; dec = null; } // "1.234.567"
  let int = dec ? s.slice(0, s.lastIndexOf(dec)) : s;
  const frac = dec ? s.slice(s.lastIndexOf(dec) + 1) : '';
  if (int.includes(th)) {
    const g = int.split(th);
    if (!/^\d{1,3}$/.test(g[0]) || g.slice(1).some(x => !/^\d{3}$/.test(x))) return null;
    int = g.join('');
  }
  return /^\d*$/.test(int) && /^\d*$/.test(frac) && (int || frac) ? sign + (int || '0') + (frac ? '.' + frac : '') : null;
}
// A date typed by a person: day first (d/m/yyyy, d-m-yy, d.m.yyyy, ddmmyyyy, ISO, "5 tháng 1 2026"), years 1990-2100.
function parseVnDate(s) {
  s = String(s).trim();
  const m = /^(\d{2})(\d{2})(\d{4})$/.exec(s), p = m ? [+m[1], +m[2], +m[3]] : dateParts(s);
  const iso = !p ? null : ymd(Array.isArray(p) ? { d: p[0], mo: p[1], y: p[2] } : p), y = iso && +iso.slice(0, 4);
  return y >= 1990 && y <= 2100 ? iso : null;
}

function parseTsv(t) {
  t = t.replace(/\r\n?/g, '\n');
  const rows = [], q = /"((?:[^"]|"")*)"(?=\t|\n|$)/y;
  let row = [], i = 0;
  for (;;) {
    let cell;
    q.lastIndex = i;
    const m = t[i] === '"' && q.exec(t);
    if (m) { cell = m[1].replace(/""/g, '"'); i = q.lastIndex; }
    else { let j = i; while (j < t.length && t[j] !== '\t' && t[j] !== '\n') j++; cell = t.slice(i, j); i = j; }
    row.push(cell);
    if (i >= t.length) { rows.push(row); break; }
    if (t[i++] === '\n') { rows.push(row); row = []; if (i >= t.length) break; }
  }
  while (rows.length && rows[rows.length - 1].join('') === '') rows.length--;
  return rows;
}

// Paste a TSV block at the focused cell: lines go to this and the following add rows, cells follow the Excel column order.
function pasteBlock(key, input, text) {
  const grid = parseTsv(text);
  const v = VIEWS[key], start = v.excel.indexOf(input.name), types = Object.fromEntries(v.cols.map(x => [x.k, x.t]));
  // One cell into a text box: normal paste. Number/date boxes still need "0,09" or "06/01/2026" converted.
  if (start < 0 || !grid.length || (grid.length < 2 && grid[0].length < 2 && types[input.name] === 'text')) return false;
  const touched = [], dates = {}; // date columns are read as a whole, so day/month order is decided per column
  grid[0].forEach((_, j) => { const k = v.excel[start + j]; if (types[k] === 'date') dates[j] = parseDates(grid.map(r => (r[j] || '').trim())); });
  let tr = input.closest('tr');
  for (let i = 0; i < grid.length; i++) {
    if (i) {
      const nx = tr.nextElementSibling;
      tr = nx && nx.classList.contains('addrow') ? nx : addRow(key, null, tr);
      if (!tr) break; // row cap reached, message already shown
    }
    const got = new Set(); // fields that received a value
    let sttHit = false;
    grid[i].forEach((raw, j) => {
      const k = v.excel[start + j], el = k && $('input[name="' + k + '"]', tr);
      if (!el) return; // sheet column the app has no input for (looked up or not stored)
      const txt = raw.replace(/\s*\n\s*/g, ' ').trim(), val = !txt ? (k === 'loai_hinh_xuat' ? LHX[state.loai] : '') : types[k] === 'num' ? finite(parseNum(txt)) : types[k] === 'date' ? (dates[j] ? dates[j][i] : parseDate(txt)) : txt;
      if (types[k] === 'num') putNum(el, val); else el.value = val == null ? '' : types[k] === 'date' ? vnDate(val) : val; // an empty date stays empty
      if (val == null) markBad(el, txt); else clearBad(el);
      if (val) got.add(k);
      if (k === 'ma_stt') sttHit = true;
    });
    tr.dataset.dirty = '1';
    if (key === 'lsx') { // same as typing: fill the weight that was not pasted
      const w = got.has('tong_khoi_luong') && !got.has('trong_luong_rieng') ? 'tong_khoi_luong'
        : got.has('trong_luong_rieng') && !got.has('tong_khoi_luong') ? 'trong_luong_rieng' : got.has('so_luong') && !got.has('tong_khoi_luong') ? 'so_luong' : null;
      if (w) syncWeight(tr, { target: $('[name=' + w + ']', tr) });
    }
    if (sttHit) touched.push(tr);
  }
  if (v.lookup && touched.length) fillLookup(touched);
  return true;
}

// ---------- keyboard / events for the add-row block (delegated on tbody, set up once per list) ----------
function wireAddRows(key) {
  const tb = $('#panel-' + key + ' tbody');
  tb.addEventListener('input', e => {
    const tr = e.target.closest('tr.addrow');
    if (!tr) return;
    tr.dataset.dirty = '1';
    if (key === 'lsx') syncWeight(tr, e);
    if (VIEWS[key].lookup && e.target.name === 'ma_stt') { clearTimeout(tr._t); tr._t = setTimeout(() => fillLookup([tr]), 300); }
  });
  tb.addEventListener('paste', e => {
    const tr = e.target.closest('tr.addrow');
    if (tr && e.target.readOnly) return e.preventDefault(); // row is being saved
    if (tr && e.target.tagName === 'INPUT' && pasteBlock(key, e.target, e.clipboardData.getData('text/plain'))) e.preventDefault();
  });
  tb.addEventListener('click', e => {
    const b = e.target.closest('tr.addrow button[data-row]');
    if (!b) return;
    const tr = b.closest('tr'), act = b.dataset.row;
    if (act === 'save') saveAddRow(key, tr);
    else if (act === 'cancel') cancelAddRow(key, tr);
    else focusRow(key, addRow(key, null, tr));
  });
  tb.addEventListener('keydown', e => {
    const el = e.target, tr = el.closest('tr.addrow');
    if (!tr) return;
    if (e.key === 'Enter' && el.tagName === 'INPUT') { e.preventDefault(); saveAddRow(key, tr); return; }
    if (e.key === 'Escape') { e.preventDefault(); cancelAddRow(key, tr); return; }
    if (el.tagName !== 'INPUT' || e.altKey || e.ctrlKey || e.metaKey) return;
    let to = null;
    if (e.key === 'Tab') { // one Tab = one cell, on to the next/previous add row (a date input would eat a Tab per part)
      const all = $$('input', tb).filter(i => i.closest('tr.addrow')), i = all.indexOf(el);
      to = all[(i + (e.shiftKey ? all.length - 1 : 1)) % all.length];
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { // same column, row above/below
      const sib = e.key === 'ArrowUp' ? tr.previousElementSibling : tr.nextElementSibling;
      to = sib && sib.classList.contains('addrow') ? $('[name="' + el.name + '"]', sib) : el;
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.shiftKey && el.selectionStart != null) {
      const left = e.key === 'ArrowLeft'; // move only when the caret is at the edge of the text
      if (el.selectionStart !== el.selectionEnd || (left ? el.selectionStart !== 0 : el.selectionEnd !== el.value.length)) return;
      const ins = $$('input', tr);
      to = ins[ins.indexOf(el) + (left ? -1 : 1)];
      if (!to) return;
    } else return;
    e.preventDefault();
    if (to) to.focus();
  });
}

function cancelAddRow(key, tr) {
  if (state.lists[key].saving) { state.lists[key].stop = true; return; } // the row is being sent: just don't go on afterwards
  if (tr.dataset.dirty && !confirm('Bỏ dòng đang nhập?')) return;
  const p = $('#panel-' + key), st = $('.status', p);
  const sib = [tr.nextElementSibling, tr.previousElementSibling].find(r => r && r.classList.contains('addrow'));
  dropRow(tr);
  closedRows(key);
  if (sib) focusRow(key, sib); else $('[data-act=add]', p).focus();
  if (!sib) { st.className = 'status'; st.textContent = listStatus(key); }
}

function cancelAll(key) {
  const rows = addRows(key);
  if (state.lists[key].saving) return;
  if (rows.some(r => r.dataset.dirty) && !confirm('Bỏ ' + rows.length + ' dòng đang nhập?')) return;
  rows.forEach(dropRow);
  closedRows(key);
  const p = $('#panel-' + key), st = $('.status', p);
  st.className = 'status';
  st.textContent = listStatus(key);
  $('[data-act=add]', p).focus();
}

// After rows close: refresh the toolbar; with none left, forget the Mã STT counter and bring back the empty-list message.
function closedRows(key) {
  updateBar(key);
  if (addRows(key).length) return;
  state.lists[key].nextNum = null;
  if (!$('#panel-' + key + ' tbody tr')) loadList(key);
}

// Enter / Lưu on one row: saveRows, then go on typing (the next open row, or a new one; XK keeps its header).
async function saveAddRow(key, tr) {
  const s = state.lists[key], p = $('#panel-' + key);
  if (s.saving) return;
  s.stop = false;
  const sib = [tr.nextElementSibling, tr.previousElementSibling].find(r => r && r.classList.contains('addrow'));
  const saved = await saveRows(key, [tr]);
  if (s.again) { s.again = false; return saveAll(key); } // Lưu tất cả was clicked meanwhile: save the rest now
  if (!saved) return;
  if (sib && sib.isConnected) return focusRow(key, sib); // other rows still open: go on with them
  if (s.stop) return $('[data-act=add]', p).focus(); // Esc or a sổ change during the save
  const next = {};
  if (key === 'xk') XK_COPY.forEach(k => { next[k] = saved[0][k]; });
  focusRow(key, addRow(key, next)); // single-row continuous entry
}

// "Lưu tất cả". Clicked while a row is being saved: it runs right after that save (see saveAddRow).
async function saveAll(key) {
  const s = state.lists[key];
  if (s.saving) { s.again = true; return; }
  const saved = await saveRows(key, addRows(key));
  s.again = false; // clicked again during this save: nothing was left to save
  if (saved) $('[data-act=add]', $('#panel-' + key)).focus();
}

const LOST = 'Mất kết nối khi lưu; có thể đã lưu. Bấm Lưu lại: không tạo dòng trùng.';
// xuat_kho.client_id for a row's content. memo: { sig, cid } (a row's dataset, or one entry of the bulk dialog).
// Sent again unchanged: same id, so a write that did commit is not added twice. Edited since: a new id, so the
// edited line is saved (a duplicate the user was warned about) instead of being dropped as "already there".
function clientId(memo, data) {
  const sig = JSON.stringify(data);
  if (memo.sig !== sig) { memo.sig = sig; memo.cid = uuid(); }
  return memo.cid;
}
// Insert rows. Xuất kho rows carry a client_id: sending them again after a lost answer adds nothing twice.
async function writeRows(table, rows) {
  const t = db.from(table);
  let res;
  try { res = await (table === 'xuat_kho' ? t.upsert(rows, { onConflict: 'client_id', ignoreDuplicates: true }) : t.insert(rows)); }
  catch (e) { res = { error: e }; }
  if (res.error) throw table === 'xuat_kho' && !res.error.code ? ruleErr(LOST) : res.error; // no code: the answer was lost, not refused
}

// The one save path for add rows (Enter, Lưu, Lưu tất cả): check every row first, then one all-or-nothing write.
// Returns the saved rows' data, or null after showing the errors.
async function saveRows(key, rows) {
  const v = VIEWS[key], s = state.lists[key], loai = state.loai, st = $('.status', $('#panel-' + key)), one = rows.length === 1;
  if (!rows.length || s.saving) return null;
  s.saving = true;
  rows.forEach(tr => { tr.classList.remove('bad'); tr.title = ''; $$('input', tr).forEach(i => { i.readOnly = true; if (i.dataset.bad == null) i.removeAttribute('aria-invalid'); }); });
  const cols = v.cols.filter(x => x.list && x.e), errs = new Map();
  let datas;
  const fail = (i, msg, field) => { if (!errs.has(i)) errs.set(i, { msg, field }); };
  st.className = 'status';
  st.textContent = one ? 'Đang lưu…' : 'Đang kiểm tra ' + rows.length + ' dòng…';
  try {
    datas = rows.map(tr => readForm(tr, cols)); // inside the try: an error here must not leave the tab "saving"
    datas.forEach((d, i) => {
      const bad = $('input[data-bad]', rows[i]);
      if (bad) fail(i, badMsg(key, bad), bad.name);
      if (!d.ma_stt) fail(i, 'chưa nhập Mã STT', 'ma_stt');
      else if (key === 'lsx' && cols.every(c => c.k === 'ma_stt' || c.t === 'date' || d[c.k] == null || d[c.k] === '')) fail(i, 'dòng trống, hãy nhập dữ liệu hoặc bấm Hủy dòng này', 'ma_stt');
    });
    const stts = datas.map(d => d.ma_stt), list = [...new Set(stts.filter(Boolean))];
    if (key === 'lsx' || key === 'bg') // one row per Mã STT inside the batch
      stts.forEach((m, i) => { if (m && stts.indexOf(m) !== i) fail(i, 'Mã STT ' + m + ' trùng với dòng khác đang nhập', 'ma_stt'); });
    if (list.length) { // one query: BG/XK need the Mã STT in Lệnh SX, a new Lệnh SX row must not be there yet
      const found = await lookupMany(list, loai);
      stts.forEach((m, i) => {
        if (m && v.lookup && !found[m]) fail(i, 'Mã STT ' + m + ' không có trong Lệnh SX nên chưa lưu được', 'ma_stt');
        if (m && !v.lookup && found[m]) fail(i, 'Mã STT ' + m + ' đã có trong Lệnh SX', 'ma_stt');
      });
    }
    if (key === 'bg' && list.length) { // and against the database: one BG row per Mã STT (a second one would double "SL đã BG")
      const have = new Set();
      for (let i = 0; i < list.length; i += 200) {
        const { data, error } = await db.from('ban_giao').select('ma_stt').eq('loai', loai).in('ma_stt', list.slice(i, i + 200));
        if (error) throw error;
        data.forEach(r => have.add(r.ma_stt));
      }
      stts.forEach((m, i) => { if (have.has(m)) fail(i, 'Mã STT ' + m + ' đã có dòng Bàn giao. Hãy tìm dòng đó và bấm Sửa thay vì thêm dòng mới', 'ma_stt'); });
    }
    if (errs.size) {
      errs.forEach(({ msg, field }, i) => {
        rows[i].classList.add('bad');
        rows[i].title = msg;
        if (field) $('[name="' + field + '"]', rows[i]).setAttribute('aria-invalid', 'true');
      });
      const [i0, e0] = errs.entries().next().value;
      st.className = 'status error';
      st.textContent = one ? cap(e0.msg) + '.' : errs.size + ' dòng lỗi, chưa lưu dòng nào. Dòng ' + (i0 + 1) + ': ' + e0.msg + '.';
      ($('[aria-invalid=true]', rows[i0]) || $('input', rows[i0])).focus();
      return null;
    }
    if (!one) st.textContent = 'Đang lưu ' + rows.length + ' dòng…';
    datas.forEach((d, i) => { d.loai = loai; if (key === 'xk') d.client_id = clientId(rows[i].dataset, d); });
    await writeRows(v.table, datas);
  } catch (ex) {
    st.className = 'status error';
    st.textContent = viErr(ex) + (one || ex.message === LOST ? '' : ' Chưa lưu dòng nào.');
    if (one) {
      const f = $('[name="' + (errField(ex) || '') + '"]', rows[0]) || $('input', rows[0]);
      if (errField(ex)) f.setAttribute('aria-invalid', 'true');
      f.focus();
    }
    return null;
  } finally {
    s.saving = false;
    rows.forEach(tr => $$('input', tr).forEach(i => { i.readOnly = false; }));
  }
  // Saved: take the rows out before reloading, so loadList never keeps them and they are never saved twice.
  rows.forEach(dropRow);
  s.nextNum = null; // the database changed
  s.page = 0; // newest first: the saved rows show right under the add rows
  updateBar(key);
  toast(one ? 'Đã thêm dòng ' + datas[0].ma_stt + '.' : 'Đã thêm ' + rows.length + ' dòng.');
  await afterWrite(key);
  return datas;
}

function openBulk() {
  const cols = XK_HEAD.map(k => VIEWS.xk.cols.find(x => x.k === k));
  const form = openDialog(
    '<form class="dlg"><h2 id="dlg-title">Thêm nhiều dòng Xuất kho ' + soTag() + '</h2>' +
    '<fieldset><legend>Thông tin chung, áp dụng cho mọi dòng</legend><div class="fields">' +
      cols.map(x => fieldHtml(x, x.k === 'ngay_xk' ? isoToday() : x.k === 'loai_hinh_xuat' ? LHX[state.loai] : '')).join('') + '</div></fieldset>' +
    '<label class="f"><span>Danh sách Mã STT</span><textarea name="list" rows="6" required aria-describedby="bulk-hint"></textarea></label>' +
    '<p id="bulk-hint" class="hint">Mỗi dòng một mã hoặc cách nhau bằng dấu phẩy. Nhập dải mã dạng T0100-T0150.</p>' +
    dlgActions('Thêm các dòng') + '</form>');
  const err = $('.error', form);
  const cids = new Map(); // Mã STT -> { sig, cid } for this dialog (see clientId): Thêm again after a lost answer adds no line twice

  // Defaults from the latest xuat_kho row of this sổ.
  db.from('xuat_kho').select('loai_hinh_xuat,hinh_thuc_xuat,thu_kho').eq('loai', state.loai)
    .order('id', { ascending: false }).limit(1).then(({ data }) => {
      const r = data && data[0];
      if (r) ['loai_hinh_xuat', 'hinh_thuc_xuat', 'thu_kho'].forEach(k => { if (!form.elements[k].value) form.elements[k].value = r[k] || ''; });
    });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    err.textContent = '';
    const { list, bad } = parseStt(form.elements.list.value);
    if (bad.length) { err.textContent = 'Dải mã không hợp lệ: ' + bad.join(', '); return; }
    if (!list.length) { err.textContent = 'Chưa nhập Mã STT nào.'; return; }
    const head = readForm(form, cols), badIn = $('[data-bad]', form);
    if (badIn) { err.textContent = cap(badMsg('xk', badIn)) + '.'; return badIn.focus(); }
    const btn = $('[type=submit]', form);
    btn.disabled = true;
    btn.textContent = 'Đang kiểm tra ' + list.length + ' mã…';
    try {
      const found = new Set();
      for (let i = 0; i < list.length; i += 200) {
        const { data, error } = await db.from('lenh_sx').select('ma_stt').eq('loai', state.loai).in('ma_stt', list.slice(i, i + 200));
        if (error) throw error;
        data.forEach(r => found.add(r.ma_stt));
      }
      const missing = list.filter(m => !found.has(m));
      if (missing.length) {
        err.textContent = missing.length + ' mã không có trong Lệnh SX sổ ' + SO[state.loai] + ', chưa thêm dòng nào: ' +
          missing.slice(0, 80).join(', ') + (missing.length > 80 ? ', …' : '');
        return;
      }
      const rows = list.map(ma => { const r = Object.assign({}, head, { loai: state.loai, ma_stt: ma });
        return Object.assign(r, { client_id: clientId(cids.get(ma) || cids.set(ma, {}).get(ma), r) }); });
      btn.textContent = 'Đang thêm…';
      await writeRows('xuat_kho', rows);
      $('#dlg').close();
      toast('Đã thêm ' + rows.length + ' dòng xuất kho.');
      afterWrite('xk');
    } catch (ex) {
      err.textContent = viErr(ex);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Thêm các dòng';
    }
  });
}

// ---------- print forms ----------
// Case-insensitive exact match via ilike: escape LIKE wildcards.
// shortcut: PostgREST also treats "*" as a wildcard in ilike, so a key containing "*" can match more; switch to an RPC if that ever happens.
const likeExact = s => s.replace(/[\\%_]/g, '\\$&');

const LOADERS = {
  // exact: the stored Số PXK as is (from Báo cáo); otherwise what was typed, matched case-insensitively.
  async phieu(key, exact, loai) {
    const q = db.from('v_xuat_kho').select('*').eq('loai', loai);
    const h = await (exact ? q.eq('so_pxk', key) : q.ilike('so_pxk', likeExact(key))).order('id').limit(1);
    if (h.error) throw h.error;
    if (!h.data[0]) return null;
    // The RPC matches exactly, so pass the stored spelling.
    const lines = await fetchAll(() => db.rpc('phieu_xuat_kho', { p_loai: loai, p_so_pxk: h.data[0].so_pxk }));
    return renderPhieu(h.data[0], lines, loai);
  },
  async bangke(key, exact, loai) {
    const rows = await fetchAll(() => db.from('v_xuat_kho').select('*').eq('loai', loai).ilike('tham_chieu', likeExact(key)).order('id'));
    return rows.length ? renderBangKe(rows) : null;
  }
};

const printLoad = {}; // kind -> (key, exact, loai) => load and show that sheet of that sổ
function setupPrint(form) {
  const kind = form.dataset.print, st = form.nextElementSibling, sheet = $('#sheet-' + kind), pb = $('[data-act=print]', form);
  let req = 0;
  printLoad[kind] = async (key, exact, loai = state.loai) => {
    const n = ++req;
    pb.disabled = true;
    sheet.innerHTML = '';
    st.className = 'status no-print';
    st.textContent = 'Đang tải…';
    try {
      const html = await LOADERS[kind](key, exact, loai);
      if (n !== req) return; // a newer load was started
      sheet.innerHTML = html || '';
      fitWidth(sheet);
      st.textContent = html ? 'Sổ ' + SO[loai] + '.' : 'Không tìm thấy ' + (kind === 'phieu' ? 'Số PXK' : 'Tham chiếu') + ' "' + key + '" trong sổ ' + SO[loai] + '.';
      pb.disabled = !html;
    } catch (ex) {
      if (n !== req) return;
      st.className = 'status no-print error';
      st.textContent = viErr(ex);
    }
  };
  // A phiếu opened from Báo cáo keeps its sổ until the key is edited; typed keys use the header sổ.
  form.elements.key.addEventListener('input', () => { delete form.dataset.loai; });
  form.addEventListener('submit', e => { e.preventDefault(); printLoad[kind](form.elements.key.value.trim(), false, form.dataset.loai || state.loai); });
  pb.addEventListener('click', () => window.print());
}

// Excel "fit to page width": shrink the sheet only when its table is wider than the paper.
function fitWidth(sheet) {
  const f = $('.fit', sheet);
  if (!f) return;
  f.style.zoom = '';
  const r = f.clientWidth / f.scrollWidth;
  if (r < 1) f.style.zoom = r;
}

const PHIEU_W = [12.3, 36.5, 35.8, 15.5, 20.2, 22.2, 15.3, 14.5, 12.3, 13, 19.5, 13.7, 13.8, 22.5];
const PHIEU_H = ['Mã BTP', 'Mặt hàng', 'Quy cách (Rộng * dày)', 'Chiều dài', 'ĐVT', 'Đơn trọng (kg/tấm)', 'SL PKL', 'SL đã BG',
  'SL đã xuất', 'Số lượng thực xuất (tấm)', 'SL quy đổi (kg)', 'SL còn lại theo PKL', 'Thực nhận', 'Ghi chú'];

function renderPhieu(h, lines, loai) {
  const total = PHIEU_W.reduce((a, b) => a + b, 0);
  // XCT/DC sheets blank Tên CT for "Xuất gia công ngoài"; the GCN sheet always prints it.
  const gcn = loai !== 'GCN' && (h.loai_hinh_xuat || '').normalize('NFC').trim().toLowerCase() === 'xuất gia công ngoài';
  const td = v => '<td>' + esc(v) + '</td>', tn = v => '<td class="n">' + esc(num(v)) + '</td>';
  const sig = a => '<tr>' + a.map(v => '<td>' + v + '</td>').join('') + '</tr>';
  const nk = vnDate(h.ngay_xk);
  return '<div class="fit"><div class="logo-band"></div>' +
    '<div class="p-meta"><span>Số Phiếu: ' + esc(h.so_pxk) + '</span><span>Số lệnh/ yêu cầu: ' + esc(h.so_lenh_xuat) +
      '</span><span>Số xe : ' + esc(h.so_xe) + '</span></div>' +
    '<h1 class="p-title">PHIẾU XUẤT KHO THÀNH PHẨM - BÁN THÀNH PHẨM</h1>' +
    '<div class="p-dept"><span>Bộ Phận:Kho DDC-An Hạ</span><span>' + today() + '</span></div>' +
    '<table class="p-info"><thead><tr><th>Mã CT</th><th>Tên công trình</th><th>Hạng mục</th><th>Hình thức xuất</th>' +
      '<th>Bên nhận/ Xưởng/ Đội</th><th>Loại hình xuất</th></tr></thead><tbody><tr>' +
      td(h.ma_ct) + td(gcn ? '' : h.ten_ct) + td(h.hang_muc) + td(h.hinh_thuc_xuat) + td(h.bo_phan_nhan) + td(h.loai_hinh_xuat) +
    '</tr></tbody></table>' +
    '<table class="p-lines"><colgroup>' + PHIEU_W.map(w => '<col style="width:' + (w / total * 100).toFixed(2) + '%">').join('') +
    '</colgroup><thead><tr>' + PHIEU_H.map(x => '<th>' + x + '</th>').join('') + '</tr></thead><tbody>' +
    lines.map(r => '<tr>' + td(r.ma_stt) + td(r.ten_mat_hang) + td(r.quy_cach) + td(r.chieu_dai) + td(r.dvt) + tn(r.trong_luong_rieng) +
      tn(r.sl_pkl) + tn(r.sl_da_bg) + tn(r.sl_da_xuat) + tn(r.sl_thuc_xuat) + tn(r.sl_quy_doi) + tn(r.sl_con_lai) + '<td></td>' +
      td(r.ghi_chu) + '</tr>').join('') +
    '<tr class="total"><td colspan="6">TỔNG CỘNG</td>' +
      ['sl_pkl', 'sl_da_bg', 'sl_da_xuat', 'sl_thuc_xuat', 'sl_quy_doi', 'sl_con_lai'].map(k => tn(sum(lines, k))).join('') +
    '<td></td><td></td></tr></tbody></table>' +
    '<div class="p-end"><p class="p-note">Ghi Chú:</p><table class="p-sign">' +
      sig(['Nhân viên xuất kho', 'Người vận chuyển', 'Kho kiểm tra', 'Bảo Vệ', 'Bên nhận/ Xưởng/ Đội'].map(x => '<b>' + x + '</b>')) +
      sig(Array(5).fill('<i>(Kí, họ tên)</i>')).replace('<tr>', '<tr class="sub">') +
      '<tr class="gap"><td colspan="5"></td></tr>' +
      sig([h.nguoi_lap_phieu, h.nguoi_van_chuyen, h.thu_kho, h.bao_ve, ''].map(esc)) +
      sig([nk, nk, nk, '', ''].map(esc)) +
    '</table></div></div>';
}

const BK_H = ['Stt', 'Ngày XK', 'Số PXK', 'Mã CT', 'Tên CT', 'Hạng Mục', 'Mặt hàng', 'Quy cách', 'Chiều dài', 'ĐVT', 'SL xuất',
  'Trọng lượng riêng', 'Tổng KL đã xuất đi', 'Số lệnh/ yêu cầu', 'Bộ phận/Đơn vị nhận', 'Ghi chú'];

// Minimum widths for the wrapping text columns, so they do not collapse to one word per line.
const BK_W = { 4: '2.2cm', 5: '1.5cm', 6: '2.2cm', 14: '1.8cm', 15: '1.4cm' };

function renderBangKe(rows) {
  const td = v => '<td>' + esc(v) + '</td>', tn = v => '<td class="n">' + esc(num(v)) + '</td>';
  const nw = v => '<td class="nw">' + esc(v) + '</td>';
  return '<div class="fit"><h1 class="bk-title">BẢNG KÊ XUẤT HÀNG THÀNH PHẨM - BÁN THÀNH PHẨM ( GCN )</h1>' +
    '<div class="bk-meta"><span>Bộ phận: Kho DDC - An Hạ</span><span>Ngày báo cáo: ' + today() + '</span></div>' +
    '<table class="bk"><thead><tr>' + BK_H.map((x, i) => '<th>' + (BK_W[i] ? '<div style="min-width:' + BK_W[i] + '">' + x + '</div>' : x) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map((r, i) => '<tr><td class="n">' + (i + 1) + '</td>' + nw(vnDate(r.ngay_xk)) + nw(r.so_pxk) + nw(r.ma_ct) + td(r.ten_ct) +
      td(r.hang_muc) + td(r.ten_mat_hang) + nw(r.quy_cach) + nw(r.chieu_dai) + td(r.dvt) + tn(r.so_luong) + tn(r.trong_luong_rieng) +
      tn(r.tong_khoi_luong) + td(r.so_lenh_xuat) + td(r.bo_phan_nhan) + td(r.ghi_chu) + '</tr>').join('') +
    '<tr class="total"><td colspan="10">TỔNG CỘNG</td>' + tn(sum(rows, 'so_luong')) + '<td></td>' + tn(sum(rows, 'tong_khoi_luong')) +
    '<td></td><td></td><td></td></tr></tbody></table></div>';
}

// ---------- Báo cáo: read-only reports from the bc_* RPC functions (supabase/004_bao_cao_tat_ca.sql) ----------
// All three sổ together (p_loai null) or one sổ, by the tab's own Sổ filter; the header sổ does not apply here.
// Column type 'so': the sổ code(s) as stored (XCT, "DC, GCN"; the block copy takes the code), full names in the tooltip;
// 'soten': one sổ by its full name (the "Gom theo Sổ" label).
const SOC = c('loai', 'Sổ', 'so');
const BC_REPS = { dash: 'Tổng quan', th: 'Tình hình theo công trình / Mã STT', xn: 'Xuất kho theo khoảng ngày', ph: 'Danh sách phiếu xuất kho', tm: 'Xuất kho theo tháng' };
const SLKL = [c('sl_lenh', 'SL lệnh', 'num'), c('sl_bg', 'SL đã BG', 'num'), c('sl_xuat', 'SL đã xuất', 'num'), c('sl_con', 'SL còn lại', 'num'),
  c('kl_lenh', 'KL lệnh', 'num'), c('kl_xuat', 'KL đã xuất', 'num'), c('kl_con', 'KL còn lại', 'num')];
const XUAT = [c('so_phieu', 'Số phiếu', 'num'), c('so_dong', 'Số dòng', 'num'), c('sl', 'Số lượng', 'num'), c('kl', 'Khối lượng', 'num')];
// One column set per view (a report, or a report + its "Gom theo").
const BC_COLS = {
  ct: [c('ma_ct', 'Mã CT'), c('ten_ct', 'Tên CT'), SOC, c('so_dong', 'Số mã STT', 'num'), ...SLKL],
  so: [c('loai', 'Sổ', 'soten'), c('so_dong', 'Số mã STT', 'num'), ...SLKL],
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
const BC_UNIT = { ct: 'công trình', so: 'sổ', stt: 'Mã STT', xn_ct: 'công trình', xn_lhx: 'loại hình xuất', xn_ngay: 'ngày', xn_so: 'sổ', ph: 'phiếu' };
const soNames = v => v == null ? '' : String(v).split(', ').map(k => SO[k] || k).join(', ');
const BC_ACT = { // the button column of a view
  ct: (r, i) => r.ma_ct == null ? '' : // a null Mã CT cannot be asked for exactly
    '<button class="btn sm" type="button" data-act="ct" data-i="' + i + '" aria-label="Xem chi tiết Mã STT của ' + esc(r.ma_ct) + '">Chi tiết</button>',
  ph: (r, i) => '<button class="btn sm" type="button" data-act="in" data-i="' + i + '" aria-label="In phiếu ' + esc(r.so_pxk) + ', sổ ' + esc(soNames(r.loai)) + '">In phiếu</button>'
};
// rep: report shown (kept for the browser session); rows/cols: what the table shows, read by the block copy; th/ph: paging;
// maCt: the công trình opened with "Chi tiết" (exact Mã CT, null = all).
const bc = { rep: BC_REPS[sessionStorage.getItem('bc')] ? sessionStorage.getItem('bc') : 'dash', req: 0, stale: true, rows: [], cols: [],
  th: { page: 0, count: 0 }, ph: { page: 0, count: 0 }, maCt: null };

function buildBc() {
  const p = $('#panel-baocao'), t = isoToday();
  const dates = (tu, den) => '<label class="f"><span>Từ ngày</span><input ' + IN_ATTRS.date + ' name="tu" value="' + vnDate(tu) + '"></label>' +
    '<label class="f"><span>Đến ngày</span><input ' + IN_ATTRS.date + ' name="den" value="' + vnDate(den) + '"></label>';
  const search = hint => '<label class="f search"><span>Tìm</span><input type="search" name="q" autocomplete="off" placeholder="' + hint + '"></label>';
  const gom = opts => '<label class="f"><span>Gom theo</span><select name="nhom">' +
    opts.map(([v, l]) => '<option value="' + v + '">' + l + '</option>').join('') + '</select></label>';
  p.innerHTML =
    '<label class="f bc-so"><span>Sổ</span><select name="loai" id="bc-loai"><option value="">Tất cả</option>' +
      Object.keys(SO).map(k => '<option value="' + k + '">' + SO[k] + ' (' + k + ')</option>').join('') + '</select></label>' +
    '<fieldset class="seg"><legend class="sr-only">Báo cáo</legend>' + Object.keys(BC_REPS).map(k => '<label><input type="radio" name="bc" value="' + k + '"' +
      (k === bc.rep ? ' checked' : '') + '><span>' + BC_REPS[k] + '</span></label>').join('') + '</fieldset>' +
    '<div class="toolbar" data-rep="th">' + gom([['ct', 'Công trình'], ['stt', 'Chi tiết Mã STT'], ['so', 'Sổ']]) +
      search('Mã CT, Tên CT, Hạng mục, Mã STT, Tên mặt hàng') + '<button class="btn chip" type="button" data-act="unct" title="Bỏ lọc công trình" hidden></button>' +
      '<label class="chk"><input type="checkbox" name="con">Chỉ dòng còn hàng chưa xuất</label>' + PAGER + '</div>' +
    '<div class="toolbar" data-rep="xn">' + dates(t.slice(0, 8) + '01', t) + gom([['ct', 'Công trình'], ['lhx', 'Loại hình xuất'], ['ngay', 'Ngày'], ['so', 'Sổ']]) + '</div>' +
    '<div class="toolbar" data-rep="ph">' + dates('', '') + search('Số PXK, Tham chiếu, Mã CT, Tên CT') + PAGER + '</div>' +
    '<div class="toolbar" data-rep="dash"><div class="f"><label for="bc-dnam">Năm</label><div class="step">' +
      '<button class="btn" type="button" data-act="yr" data-d="-1" aria-label="Năm trước" title="Năm trước">‹</button>' +
      '<input id="bc-dnam" name="nam" type="number" min="1901" max="2999" step="1" inputmode="numeric" value="' + t.slice(0, 4) + '">' +
      '<button class="btn" type="button" data-act="yr" data-d="1" aria-label="Năm sau" title="Năm sau">›</button></div></div></div>' +
    '<div class="toolbar" data-rep="tm"><div class="f"><label for="bc-nam">Năm</label><div class="step">' +
      '<button class="btn" type="button" data-act="yr" data-d="-1" aria-label="Năm trước" title="Năm trước">‹</button>' +
      '<input id="bc-nam" name="nam" type="number" min="1900" max="2999" step="1" inputmode="numeric" value="' + t.slice(0, 4) + '">' +
      '<button class="btn" type="button" data-act="yr" data-d="1" aria-label="Năm sau" title="Năm sau">›</button></div></div></div>' +
    '<p class="status" role="status"></p>' +
    '<div class="bc-body"><dl class="bc-kpi" hidden></dl><div class="bc-chart" aria-hidden="true" hidden></div>' +
      '<div class="table-wrap" tabindex="0" role="region"><table class="grid"><thead></thead><tbody></tbody><tfoot></tfoot></table></div></div>' +
    '<div class="dash" hidden></div>';

  const bar = rep => $('.toolbar[data-rep=' + rep + ']', p);
  wirePager(bar('th'), bc.th, loadBc);
  wirePager(bar('ph'), bc.ph, loadBc);
  let timer;
  p.addEventListener('input', e => {
    if (e.target.name !== 'q') return;
    const s = bc[bc.rep];
    clearTimeout(timer);
    timer = setTimeout(() => { s.page = 0; loadBc(); }, 350);
  });
  p.addEventListener('change', e => {
    const el = e.target;
    if (el.name === 'q' || el.classList.contains('pagego')) return; // handled on input / by wirePager
    if (el.name === 'bc') { bc.rep = el.value; sessionStorage.setItem('bc', el.value); showRep(); }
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
    if (act === 'prev') { s.page--; loadBc(); }
    else if (act === 'next') { s.page++; loadBc(); }
    else if (act === 'yr') { const y = $('[name=nam]', el); y.value = (Math.round(Number(y.value)) || new Date().getFullYear()) + Number(b.dataset.d); loadBc(); }
    else if (act === 'reload') loadBc();
    else if (act === 'ct') { // drill down to the Mã STT of exactly this Mã CT (Tìm is a substring search, so it is not used)
      if (bc.rep !== 'th') { // from Tổng quan: open Tình hình, same Sổ filter
        bc.rep = 'th'; sessionStorage.setItem('bc', 'th'); $('input[name=bc][value=th]', p).checked = true; showRep();
      }
      const el = bar('th');
      $('[name=nhom]', el).value = 'stt';
      bc.maCt = r.ma_ct;
      bc.th.page = 0;
      loadBc();
      $('.table-wrap', p).focus();
    } else if (act === 'unct') { bc.maCt = null; bc.th.page = 0; loadBc(); $('[name=q]', el).focus(); }
    else if (act === 'in') openPhieu(r.so_pxk, r.loai);
  });
  showRep();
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

// "In phiếu": open the In phiếu XK tab on exactly this stored Số PXK of exactly this sổ (no trim, no case-insensitive
// lookup). The header sổ is left alone, so add rows being typed stay.
function openPhieu(so, loai) {
  const f = $('form[data-print=phieu]');
  f.elements.key.value = so;
  f.dataset.loai = loai;
  showTab('phieu');
  ($('#tab-phieu').offsetParent ? $('#tab-phieu') : f.elements.key).focus(); // the nav is a closed drawer on a phone
  printLoad.phieu(so, true, loai);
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

async function loadBc() {
  const p = $('#panel-baocao'), st = $('.status', p), rep = bc.rep, el = $('.toolbar[data-rep=' + rep + ']', p);
  const val = n => $('[name=' + n + ']', el).value.trim(), loai = $('#bc-loai', p).value || null, req = ++bc.req; // null = all sổ
  bc.stale = false;
  const bad = msg => { st.className = 'status error'; st.textContent = msg; clearBc(el); };
  const all = (f, a) => fetchAll(() => db.rpc(f, a)).then(data => ({ data }));
  const page = (f, a, s) => db.rpc(f, a, { count: 'exact' }).range(s.page * PAGE, s.page * PAGE + PAGE - 1);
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
    view = val('nhom');
    if (view !== 'stt') bc.maCt = null; // back to Công trình / Sổ: the drill-down filter ends
    const a = { p_loai: loai, p_nhom: view, p_q: q, p_chi_con: $('[name=con]', el).checked, p_ma_ct: bc.maCt };
    const chip = $('[data-act=unct]', el);
    chip.hidden = bc.maCt == null;
    if (bc.maCt != null) {
      chip.innerHTML = 'Công trình: <b>' + esc(bc.maCt) + '</b> <span aria-hidden="true">×</span>';
      chip.setAttribute('aria-label', 'Bỏ lọc Công trình: ' + bc.maCt);
    }
    $('.pager', el).hidden = view !== 'stt';
    if (view !== 'stt') call = all('bc_tinh_hinh', a);
    else { pg = bc.th; call = page('bc_tinh_hinh', a, pg); tong = db.rpc('bc_tinh_hinh', { ...a, p_nhom: 'tong' }); }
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
  if (pg) { pg.count = r.count || 0; showPager(el, pg); }
  st.textContent = !rows.length ? 'Không có dữ liệu.'
    : rep === 'tm' ? 'Năm ' + nam + (tot.so_dong ? '.' : ': chưa có dòng xuất kho nào.')
    : (pg ? pg.count : rows.length).toLocaleString('vi-VN') + ' ' + BC_UNIT[view] + (view === 'stt' && bc.maCt != null ? ' của công trình ' + bc.maCt : '') +
      (q ? ' khớp tìm kiếm' : '') + (rep === 'ph' ? ', mới nhất ở trên.' : '.');
  renderBc(view, rows, tot, { nam, tu, den });
}

function bcTd(v, x) {
  if (x.t === 'pct') return '<td class="n">' + (v == null ? '—' : esc(PCT.format(v))) + '</td>';
  if (x.t !== 'num') {
    const s = x.t === 'thang' ? 'Tháng ' + v : x.t === 'soten' ? soNames(v) : fmt(v, x.t);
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
  kpi.hidden = !['ct', 'stt', 'so'].includes(view);
  kpi.innerHTML = kpi.hidden ? '' : bcKpi(tot || {});
  $('.bc-body', p).dataset.view = view;
  $('.bc-body', p).classList.toggle('bc-band', view === 'ct' || view === 'so'); // KPI + chart above a wide table
  ch.hidden = !draw;
  ch.innerHTML = !draw ? '' : rows.length ? draw(view, rows, o) : '<p class="none">Không có dữ liệu để vẽ biểu đồ.</p>';
  fitTable();
}

const NFC = new Intl.NumberFormat('vi-VN', { notation: 'compact', maximumFractionDigits: 1 }); // short chart labels: "46,3 N", "1,2 Tr"
const PCT = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1 });
const n6 = v => Math.round((Number(v) || 0) * 1e6) / 1e6; // a float sum: -1e-13 is zero, not "vượt"
// Nothing ordered: no percentage. 99,96% is not shown as 100% while something is left, nor 100,04% once past the order.
const pctDone = (l, x, con) => l > 0 ? PCT.format(con > 0 ? Math.min(x / l, .999) : con < 0 ? Math.max(x / l, 1.001) : 1) : '—';
const BC_CHART = { ct: bcHbars, so: bcHbars, xn_ct: bcHbars, xn_lhx: bcHbars, xn_so: bcHbars, xn_ngay: bcDays, tm: bcMonths };

// Tình hình KPI strip, from the totals row, so it follows Tìm, "Chỉ dòng còn hàng" and the công trình filter.
// Each amount twice, exact and short (CSS shows the short one on a phone). Next to the chart, the swatches are its legend.
function bcKpi(t) {
  const l = n6(t.kl_lenh), x = n6(t.kl_xuat), con = n6(t.kl_con), over = con < 0;
  const amt = v => '<span class="full">' + esc(num(v)) + '</span><span class="short">' + esc(NFC.format(v)) + '</span>';
  const pct = esc(pctDone(l, x, con));
  const tile = (label, v, neg) => '<div' + (neg ? ' class="neg"' : '') + '><dt>' + label + '</dt><dd>' + (neg ? '<span class="flag">vượt</span>' : '') + v + '</dd></div>';
  return tile('Tổng KL lệnh', amt(l)) + tile('<i class="done"></i>KL đã xuất', amt(x)) + tile('<i class="left"></i>KL còn lại', amt(con), over) + tile('% đã xuất', pct, over);
}

// Horizontal bars, largest first: the top 10 (5 on a phone, by CSS) and how many more are not drawn.
// Tình hình: the KL lệnh bar is split into đã xuất and còn lại (legend: the KPI swatches); past the order
// (KL còn lại < 0, "vượt" in the table) the extra goes on as a hatched piece flagged "vượt", never as a negative segment.
function bcHbars(view, rows) {
  const th = view === 'ct' || view === 'so', bySo = view === 'so' || view === 'xn_so', kv = th ? 'kl_lenh' : 'kl';
  const kn = view === 'ct' ? 'ma_ct' : view === 'so' ? 'loai' : 'nhom', kt = view === 'ct' ? 'ten_ct' : 'ten';
  const pos = v => Math.max(0, n6(v));
  const top = rows.map((r, i) => ({ r, i })).sort((a, b) => pos(b.r[kv]) - pos(a.r[kv])).slice(0, 10);
  top.forEach(b => {
    const con = n6(b.r.kl_con);
    b.seg = th ? [['done', Math.max(0, pos(b.r.kl_lenh) - Math.max(0, con))], ['left', Math.max(0, con)], ['over', Math.max(0, -con)]] : [['done', pos(b.r.kl)]];
    b.over = th && con < 0;
  });
  const max = Math.max(0, ...top.map(b => b.seg.reduce((s, x) => s + x[1], 0)));
  const more = n => rows.length > n ? 'và ' + (rows.length - n).toLocaleString('vi-VN') + ' ' + BC_UNIT[view] + ' khác' : '';
  return '<p class="cap"><span>' + (th ? 'KL lệnh theo ' : 'Khối lượng xuất theo ') + (bySo ? 'sổ' : view === 'xn_lhx' ? 'loại hình xuất' : 'công trình') + '</span>' +
    (more(5) ? '<span class="more"><span class="m10">' + more(10) + '</span><span class="m5">' + more(5) + '</span></span>' : '') + '</p>' +
    '<div class="hb">' + top.map(({ r, i, seg, over }) => {
      const name = r[kn] == null ? (view === 'xn_lhx' || bySo ? '(trống)' : '(không có Mã CT)') : bySo ? soNames(r[kn]) : String(r[kn]), ten = r[kt];
      const tip = [name + (ten ? ' ' + ten : '')].concat(th ? ['KL lệnh: ' + num(r.kl_lenh), 'KL đã xuất: ' + num(r.kl_xuat),
        over ? 'Xuất vượt lệnh: ' + num(-r.kl_con) : 'KL còn lại: ' + num(r.kl_con)] : ['Khối lượng: ' + num(r.kl)]).join('\n');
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
  return '<p class="cap">Khối lượng xuất theo ngày, ' + vnDate(iso(a)) + ' – ' + vnDate(iso(b)) + '</p><div class="days" style="--n:' + n + '"><div class="plot">' +
    rows.map((r, i) => '<i' + at(ds[i], h(r.kl)) + ' title="' + esc(vnDate(r.nhom) + ': ' + num(r.kl)) + '"></i>').join('') +
    (max > 0 ? '<b' + at(day(peak.nhom), 100) + '>' + esc(NFC.format(max)) + '</b>' : '') + '</div><div class="ticks">' + ticks + '</div></div>';
}

// Month chart: Khối lượng bars scaled to the year's largest month.
function bcMonths(view, rows, o) {
  const max = Math.max(0, ...rows.map(r => r.kl));
  return '<p class="cap">Khối lượng xuất theo tháng, năm ' + esc(o.nam) + '</p><div class="bars">' + rows.map(r =>
    '<div class="bar" style="--h:' + (max > 0 ? Math.max(0, r.kl) / max * 100 : 0).toFixed(2) + '%" title="Tháng ' + esc(r.thang) + ': ' + esc(num(r.kl)) + '">' +
    '<span class="track"><span class="fill"></span>' + (r.kl ? '<span class="v">' + esc(num(Math.round(r.kl))) + '</span>' : '') + '</span>' +
    '<span class="m">T' + esc(r.thang) + '</span></div>').join('') + '</div>';
}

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
  const x0 = { mon: d.months, tot, prev: d.prev, prevTot, ctTop, lhxTop, soVals, one, klN, noMa, share };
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

boot();
