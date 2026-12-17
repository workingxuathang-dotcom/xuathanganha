'use strict';
// Kho TP-BTP: the VIEWS config, the generic list (search, pager, Sửa / Xóa) and the Sửa form. Needs core.js.

const VIEWS = {
  lsx: {
    label: 'Lệnh SX', table: 'lenh_sx', view: 'lenh_sx',
    search: ['ma_stt', 'so_lenh_sx', 'ma_ct', 'ten_ct', 'ten_mat_hang'],
    cols: [
      c('so_lenh_sx', 'Số Lệnh SX', '', 1), c('ngay_ban_hanh', 'Ngày ban hành lệnh', 'date', 1),
      c('so_lan_ban_hanh', 'Số lần ban hành', '', 1), c('ma_ct', 'Mã CT', '', 1), c('ten_ct', 'Tên CT', '', 1),
      c('hang_muc', 'Hạng mục', '', 1), c('don_vi_gia_cong', 'Đơn vị gia công', '', 1),
      c('loai_hinh_sx', 'Loại hình sản xuất', '', 1), c('ma_stt', 'Mã STT', '', 1), c('chung_loai', 'Chủng loại', '', 1),
      c('ten_mat_hang', 'Tên mặt hàng', '', 1), c('quy_cach', 'Quy cách', '', 1), c('chieu_dai', 'Chiều dài', '', 1),
      c('dvt', 'ĐVT', '', 1), c('so_luong', 'Số lượng', 'num', 1), c('trong_luong_rieng', 'Trọng lượng riêng (kg/ĐVT)', 'num', 1), // linked to Tổng KL, see syncWeight
      c('tong_khoi_luong', 'Tổng KL (kg)', 'num', 1), c('ghi_chu', 'Ghi chú', '', 1)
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
      c('hang_muc', 'Hạng mục'), c('don_vi_gia_cong', 'Đơn vị gia công'), c('muc_dich_bg', 'Mục đích bàn giao', '', 1),
      c('ngay_bg', 'Ngày BG', 'date', 1), c('ten_mat_hang', 'Tên mặt hàng'), c('quy_cach', 'Quy cách'),
      c('chieu_dai', 'Chiều dài'), c('dvt', 'ĐVT'), c('so_luong', 'Số lượng', 'num'),
      c('trong_luong_rieng', 'Trọng lượng riêng (kg/ĐVT)', 'num'), c('tong_khoi_luong', 'Tổng KL (kg)', 'num'),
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
      c('ma_ct', 'Mã CT'), c('ten_ct', 'Tên CT'), c('hang_muc', 'Hạng mục'), c('ma_stt', 'Mã STT', '', 1),
      c('ten_mat_hang', 'Tên mặt hàng'), c('chieu_dai', 'Chiều dài'), c('quy_cach', 'Quy cách'), c('dvt', 'ĐVT'),
      c('so_luong', 'Số lượng', 'num'), c('trong_luong_rieng', 'Trọng lượng riêng (kg/ĐVT)', 'num'),
      c('tong_khoi_luong', 'Tổng KL (kg)', 'num'), c('ghi_chu', 'Ghi chú', '', 1), c('so_lenh_xuat', 'Số lệnh xuất', '', 1),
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

// Xuất kho: a print icon after the Tham chiếu (In bảng kê) and Số PXK (In phiếu xuất) text; none when the cell is empty. The text stays a plain text node.
const PRINT_BTN = { tham_chieu: ['pbk', 'bangke', 'In bảng kê tham chiếu '], so_pxk: ['ppx', 'phieu', 'In phiếu xuất '] };
function printBtn(k, t, i) {
  const p = PRINT_BTN[k];
  return p && t ? '<button class="pbtn" type="button" data-act="' + p[0] + '" data-i="' + i + '" aria-label="' + esc(p[2] + t) + '" title="' + esc(p[2] + t) + '">' + svg(p[1]) + '</button>' : '';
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
    timer = setTimeout(() => { const v = e.target.value.trim(); if (v === s.q) return; s.q = v; s.page = 0; loadList(key); }, 350); // the same text: nothing to ask
  });
  wirePager(p, s, () => loadList(key, true));
  p.addEventListener('click', e => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const act = b.dataset.act, row = s.rows[b.dataset.i];
    if (act === 'add') focusRow(key, addRow(key));
    else if (act === 'saveall') saveAll(key);
    else if (act === 'cancelall') cancelAll(key);
    else if (act === 'bulk') openBulk();
    else if (act === 'prev') { s.page--; loadList(key, true); }
    else if (act === 'next') { s.page++; loadList(key, true); }
    else if (act === 'edit') openForm(key, row);
    else if (act === 'del') delRow(key, row);
    else if (act === 'pbk') openBangKe(row.tham_chieu, row.loai || state.loai, b);
    else if (act === 'ppx') openPhieu(row.so_pxk, row.loai || state.loai, b);
  });
  wireAddRows(key);
}

async function loadList(key, keep) { // keep: a pager step, so the row count of the same list is still right
  const v = VIEWS[key], s = state.lists[key], p = $('#panel-' + key), st = $('.status', p);
  const req = ++s.req;
  s.stale = false;
  st.className = 'status';
  st.textContent = 'Đang tải…';
  // The exact count is asked on page 1, when the sổ or search changed, after any save or live refresh, and on the last page.
  const ck = state.loai + '|' + s.q, exact = !(keep && s.page > 0 && s.page < Math.ceil(s.count / PAGE) - 1 && s.ck === ck);
  const { data, error, count, more } = (await rpcList(key, s, exact)) || await queryList(v, s, exact);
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
  if (exact || count != null) { s.count = count || 0; s.ck = ck; s.more = !!more; }
  const cols = v.cols.filter(x => x.list), tb = $('tbody', p);
  const adds = $$('tr.addrow', tb), had = adds.some(r => r.contains(document.activeElement)) && document.activeElement;
  tb.innerHTML = data.length ? data.map((r, i) =>
    '<tr data-r="' + i + '" data-id="' + esc(r.id) + '" data-ver="' + esc(r.version) + '"><td class="act"><button class="btn sm" type="button" data-act="edit" data-i="' + i + '" aria-label="Sửa ' + esc(r.ma_stt) + '">Sửa</button>' +
    '<button class="btn sm danger" type="button" data-act="del" data-i="' + i + '" aria-label="Xóa ' + esc(r.ma_stt) + '">Xóa</button></td>' +
    cols.map(x => {
      const t = fmt(r[x.k], x.t);
      return x.t === 'num' ? '<td class="n">' + esc(t) + '</td>' : '<td title="' + esc(t) + '">' + esc(t) + (key === 'xk' ? printBtn(x.k, t, i) : '') + '</td>';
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

// A search, or a page past DEEP_PAGE, is picked by the ds_trang RPC (021d): it uses the search indexes and joins only the
// 50 rows shown. null = not needed, or the database has no such function: the plain query below runs.
const DEEP_PAGE = 200;
async function rpcList(key, s, exact) {
  if (!s.q && s.page < DEEP_PAGE) return null;
  const { data, error } = await db.rpc('ds_trang', { p_bang: key, p_loai: state.loai, p_q: s.q, p_from: s.page * PAGE, p_limit: PAGE, p_dem: exact });
  if (error) return error.code === 'PGRST202' ? null : { data: null, error, count: null };
  return { data: data.rows, error: null, count: data.count, more: data.tran }; // tran: over 10,000 matches, count is the cap
}
function queryList(v, s, exact) {
  let q = db.from(v.view).select('*', exact ? { count: 'exact' } : undefined).eq('loai', state.loai);
  if (s.q) {
    const pat = '"%' + s.q.replace(/["\\]/g, '') + '%"';
    q = q.or(v.search.map(k => k + '.ilike.' + pat).join(','));
  }
  return q.order('id', { ascending: false }).range(s.page * PAGE, s.page * PAGE + PAGE - 1);
}

// Pager shared by the list tabs and the paged reports. s: { page, count }.
const PAGER = '<div class="pager"><button class="btn" type="button" data-act="prev">Trang trước</button>' +
  '<label class="pageinfo">Trang <input class="pagego" type="number" min="1" value="1" aria-label="Đến trang"> / <span class="pages">1</span></label>' +
  '<button class="btn" type="button" data-act="next">Trang sau</button></div>';
// Go to page: Enter or leaving the box; out-of-range numbers are clamped.
function wirePager(el, s, load) {
  const go = $('.pagego', el);
  const goPage = () => {
    const pages = s.more ? Infinity : Math.max(1, Math.ceil(s.count / PAGE));
    const n = Math.min(pages, Math.max(1, Math.round(Number(go.value)) || 1)) - 1;
    if (n !== s.page) { s.page = n; load(); } else go.value = s.page + 1;
  };
  go.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); goPage(); } });
  go.addEventListener('change', goPage);
}
function showPager(el, s) {
  const pages = Math.max(1, Math.ceil(s.count / PAGE));
  $('.pagego', el).value = s.page + 1;
  if (s.more) $('.pagego', el).removeAttribute('max'); else $('.pagego', el).max = pages;
  $('.pages', el).textContent = pages + (s.more ? '+' : '');
  $('[data-act=prev]', el).disabled = s.page <= 0;
  $('[data-act=next]', el).disabled = s.more ? s.rows.length < PAGE : s.page >= pages - 1; // capped: a full page may have a next one
}

const listStatus = key => { const s = state.lists[key]; return (s.more ? 'Hơn ' : '') + s.count.toLocaleString('vi-VN') + ' dòng' + (s.q ? ' khớp tìm kiếm' : '') + ', mới nhất ở trên.'; };

// After any write, every list may be out of date (views join lenh_sx).
function afterWrite(key) {
  for (const k in state.lists) state.lists[k].stale = true;
  bcStale();
  return loadList(key);
}

// Xóa: a dialog that says exactly what goes (sổ, screen, Mã STT, Số PXK and how many lines the phiếu has). Focus starts on Hủy; Esc cancels.
// Only root / admin (the database says the same: policy "kho delete"; the button is also hidden for a user).
async function delRow(key, row) {
  if (!row || collabBlocked(key, row)) return;
  if (state.role && state.role !== 'root' && state.role !== 'admin') return toast('Chỉ quản trị viên được xóa dòng.');
  let n = null; // lines of the phiếu, all sổ (one Số PXK series); only information, so a failure just leaves it out
  if (key === 'xk' && row.so_pxk) try { const r = await db.from('xuat_kho').select('id', { count: 'exact', head: true }).eq('so_pxk', row.so_pxk); if (!r.error && r.count != null) n = r.count; } catch (e) { /* ignore */ }
  if (collabBlocked(key, row)) return; // locked while the count was read
  const item = (t, v) => '<div><dt>' + t + '</dt><dd>' + esc(v) + '</dd></div>';
  const form = openDialog('<form class="dlg"><h2 id="dlg-title">Xóa dòng ' + esc(VIEWS[key].label) + '?</h2><div class="lookup"><dl>' +
    item('Sổ', SO[state.loai]) + item('Mã STT', row.ma_stt) + (key === 'xk' ? item('Số PXK', row.so_pxk || '(trống)') : '') +
    (n != null ? item('Số dòng của phiếu', n) : '') + '</dl></div>' +
    '<p>Chỉ xóa đúng dòng này' + (n > 1 ? '; ' + (n - 1) + ' dòng còn lại của phiếu ' + esc(row.so_pxk) + ' được giữ' : '') + '. Không thể hoàn tác.</p>' +
    '<p class="error" role="alert"></p><div class="actions"><button class="btn" type="button" data-close autofocus>Hủy</button>' +
    '<button class="btn danger" type="submit">Xóa dòng</button></div></form>');
  $('[data-close]', form).focus();
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (collabBlocked(key, row)) return $('#dlg').close();
    const btn = $('[type=submit]', form);
    btn.disabled = true;
    try {
      const { data, error } = await db.from(VIEWS[key].table).delete().eq('id', row.id).eq('version', row.version).select('id');
      $('#dlg').close();
      if (error) return alert(viErr(error));
      if (!data.length) alert('Không xóa được dòng ' + row.ma_stt + ': dòng không còn, vừa bị sửa hoặc không có quyền xóa. Danh sách sẽ được tải lại.');
      else toast('Đã xóa dòng ' + row.ma_stt + '.');
      afterWrite(key);
    } catch (ex) {
      $('.error', form).textContent = viErr(ex);
      btn.disabled = false;
    }
  });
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

async function findStt(ma, loai = state.loai) {
  return (await lookupMany([ma], loai))[ma] || null;
}

// Values of `field` ("ma_stt", "so_pxk") in sổ-tab `key` that other users are typing right now. Only Xuất kho Số PXK is known
// (collab.js: a phiếu another user types into or has open in Sửa); anything else is an empty Set.
function heldElsewhere(key, field) { return key === 'xk' && field === 'so_pxk' ? collabHeldPxk() : new Set(); }
// Why a typed Số PXK is refused: who holds it when collab.js knows.
function pxkHeldMsg(so) {
  const who = collabHolder(so);
  return who ? 'Phiếu ' + so + ' đang được ' + cxName(who) + ' nhập, chưa thể thêm dòng vào phiếu này' : 'Số PXK ' + so + ' đang được người khác nhập';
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
  const { data: got, error } = await db.from(v.table).update(data).eq('id', row.id).eq('version', row.version).select('id,version');
  if (error) throw error;
  if (!got.length) throw Object.assign(ruleErr('Dòng này vừa được người khác sửa hoặc xóa. Danh sách đã tải lại, hãy mở Sửa lại.'), { gone: true });
}

// Edit one row in a dialog (adding happens inline in the table, see addRow).
function openForm(key, row) {
  if (collabBlocked(key, row)) return; // another user has this row open in Sửa
  collabHold(key, row);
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
    if (key === 'xk' && isPh(data.so_pxk)) { err.textContent = 'Số PXK không được bắt đầu bằng #.'; return form.elements.so_pxk.focus(); }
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
