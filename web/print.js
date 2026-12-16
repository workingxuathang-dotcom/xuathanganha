'use strict';
// Kho TP-BTP: In phiếu XK and In bảng kê. Needs core.js and lists.js.

// ---------- print forms ----------
// Case-insensitive exact match via ilike: escape LIKE wildcards.
// shortcut: PostgREST also treats "*" as a wildcard in ilike, so a key containing "*" can match more; switch to an RPC if that ever happens.
const likeExact = s => s.replace(/[\\%_]/g, '\\$&');

const LOADERS = {
  // exact: the stored Số PXK as is (from Báo cáo); otherwise what was typed, matched case-insensitively.
  async phieu(key, loai, exact) {
    const q = db.from('v_xuat_kho').select('*').eq('loai', loai);
    const h = await (exact ? q.eq('so_pxk', key) : q.ilike('so_pxk', likeExact(key))).order('id').limit(1);
    if (h.error) throw h.error;
    if (!h.data[0]) return null;
    // The RPC matches exactly, so pass the stored spelling.
    const lines = await fetchAll(() => db.rpc('phieu_xuat_kho', { p_loai: loai, p_so_pxk: h.data[0].so_pxk }));
    return renderPhieu(h.data[0], lines, loai);
  },
  async bangke(key, loai) {
    const rows = await fetchAll(() => db.from('v_xuat_kho').select('*').eq('loai', loai).ilike('tham_chieu', likeExact(key)).order('id'));
    return rows.length ? renderBangKe(rows, loai) : null;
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
      const html = await LOADERS[kind](key, loai, exact);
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
  form.insertAdjacentHTML('afterbegin', '<button class="btn" type="button" data-act="back" hidden>Quay lại Xuất kho</button>'); // in the no-print toolbar: never on paper
  $('[data-act=back]', form).addEventListener('click', printBack);
}

// Excel "fit to page width": shrink the sheet only when its table is wider than the paper.
function fitWidth(sheet) {
  const f = $('.fit', sheet);
  if (!f) return;
  f.style.zoom = '';
  const r = f.clientWidth / f.scrollWidth;
  if (r < 1) f.style.zoom = r;
}

// The company header (logo, name, addresses) at the top of both printed sheets. Same folder as index.html, so it works from file://.
const LETTERHEAD = '<img class="letterhead" src="tieu-de.jpg" alt="Công ty Cổ phần Cơ khí Xây dựng Thương mại Đại Dũng">';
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
  return '<div class="fit">' + LETTERHEAD +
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

const BK_H = ['Stt', 'Ngày XK', 'Số PXK', 'Mã CT', 'Tên CT', 'Hạng mục', 'Mặt hàng', 'Quy cách', 'Chiều dài', 'ĐVT', 'SL xuất',
  'Trọng lượng riêng (kg/ĐVT)', 'Tổng KL đã xuất đi (kg)', 'Số lệnh/ yêu cầu', 'Bộ phận/Đơn vị nhận', 'Ghi chú'];

// Minimum widths for the wrapping text columns, so they do not collapse to one word per line.
const BK_W = { 4: '2.2cm', 5: '1.5cm', 6: '2.2cm', 14: '1.8cm', 15: '1.4cm' };

function renderBangKe(rows, loai) {
  const td = v => '<td>' + esc(v) + '</td>', tn = v => '<td class="n">' + esc(num(v)) + '</td>';
  const nw = v => '<td class="nw">' + esc(v) + '</td>';
  return '<div class="fit">' + LETTERHEAD + '<h1 class="bk-title">BẢNG KÊ XUẤT HÀNG THÀNH PHẨM - BÁN THÀNH PHẨM ( ' + esc((SO[loai] || loai).toLocaleUpperCase('vi')) + ' )</h1>' +
    '<div class="bk-meta"><span>Bộ phận: Kho DDC - An Hạ</span><span>Ngày báo cáo: ' + today() + '</span></div>' +
    '<table class="bk"><thead><tr>' + BK_H.map((x, i) => '<th>' + (BK_W[i] ? '<div style="min-width:' + BK_W[i] + '">' + x + '</div>' : x) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map((r, i) => '<tr><td class="n">' + (i + 1) + '</td>' + nw(vnDate(r.ngay_xk)) + nw(r.so_pxk) + nw(r.ma_ct) + td(r.ten_ct) +
      td(r.hang_muc) + td(r.ten_mat_hang) + nw(r.quy_cach) + nw(r.chieu_dai) + td(r.dvt) + tn(r.so_luong) + tn(r.trong_luong_rieng) +
      tn(r.tong_khoi_luong) + td(r.so_lenh_xuat) + td(r.bo_phan_nhan) + td(r.ghi_chu) + '</tr>').join('') +
    '<tr class="total"><td colspan="10">TỔNG CỘNG</td>' + tn(sum(rows, 'so_luong')) + '<td></td>' + tn(sum(rows, 'tong_khoi_luong')) +
    '<td></td><td></td><td></td></tr></tbody></table></div>';
}

// "In phiếu": open the In phiếu XK tab on exactly this stored Số PXK of exactly this sổ (no trim, no case-insensitive
// lookup). The header sổ is left alone, so add rows being typed stay. from: the list icon it was opened with, if any.
function openPhieu(so, loai, from) {
  const f = $('form[data-print=phieu]');
  f.elements.key.value = so;
  f.dataset.loai = loai;
  openPrintTab('phieu', from);
  printLoad.phieu(so, true, loai);
}
// "In bảng kê" for one Tham chiếu of that sổ (matched like a typed key).
function openBangKe(tc, loai, from) {
  const f = $('form[data-print=bangke]');
  f.elements.key.value = tc;
  f.dataset.loai = loai;
  openPrintTab('bangke', from);
  printLoad.bangke(tc, false, loai);
}
// Opened from an icon in the Xuất kho list: remember the row and the scroll, so "Quay lại Xuất kho" lands on the same page.
let printFrom = null;
function openPrintTab(kind, from) {
  const wrap = from && $('.table-wrap', from.closest('.panel'));
  printFrom = from ? { id: from.closest('tr').dataset.id, act: from.dataset.act, top: wrap.scrollTop, left: wrap.scrollLeft } : null;
  $$('form[data-print] [data-act=back]').forEach(b => { b.hidden = !printFrom; });
  showTab(kind);
  ($('#tab-' + kind).offsetParent ? $('#tab-' + kind) : $('form[data-print=' + kind + ']').elements.key).focus(); // the nav is a closed drawer on a phone
}
function printBack() {
  const f = printFrom;
  if (!f) return;
  showTab('xk'); // not reloaded unless stale: the page, rows and search are kept
  const wrap = $('#panel-xk .table-wrap'), b = $('#panel-xk tr[data-id="' + CSS.escape(f.id) + '"] [data-act=' + f.act + ']');
  wrap.scrollTop = f.top;
  wrap.scrollLeft = f.left;
  if (b) b.focus({ preventScroll: true });
}
