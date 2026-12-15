'use strict';
// Kho TP-BTP: the inline add rows of the list tabs: typing, paste from Excel, saving, lookups, the bulk dialog. Needs core.js and lists.js.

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
      const hint = key === 'xk' && x.k === 'so_pxk' ? ' placeholder="Tự cấp khi lưu"' : ''; // empty = a new phiếu, numbered by the database
      return '<td class="in"><input name="' + x.k + '" ' + attrs + hint + ' value="' + esc(x.t === 'date' ? vnDate(init[x.k]) : init[x.k]) + '" aria-label="' + esc(x.l) + ' (dòng mới)"></td>';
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
  collabTouch(); // the add-row area is open: the others see it now
  return tr;
}

const focusRow = (key, tr) => tr && $(tr.dataset.head ? '[name=ma_stt]' : 'input', tr).focus();

// Lệnh SX: next Mã STT, computed once per batch, +1 per row, skipping numbers other open rows already use.
function seedStt(key, tr, renumbered) {
  const s = state.lists[key];
  s.nextNum = s.nextNum || nextStt().then(t => parseInt(t.slice(1), 10), e => { s.nextNum = null; throw e; });
  s.nextNum.then(n => {
    const stt = $('[name=ma_stt]', tr);
    if (!tr.isConnected || stt.value) return;
    // taken: typed in my other rows, reserved by other users (collab.js: their seeded codes), already in the list on screen
    const used = new Set(addRows(key).map(r => normStt($('[name=ma_stt]', r).value))), held = heldElsewhere(key, 'ma_stt');
    const reserved = collabReserved(state.loai), listed = new Set(s.rows.map(r => normStt(r.ma_stt)));
    while (used.has(fmtT(n)) || held.has(fmtT(n)) || reserved.has(fmtT(n)) || listed.has(fmtT(n))) n++;
    stt.value = tr.dataset.seeded = fmtT(n); // seeded: still this value = never typed over, so a collision may renumber it
    if (renumbered) toast('Mã STT đã đổi sang ' + stt.value + ' vì người khác đang dùng');
    collabReserve(); // tell the others which code this row holds
  }).catch(() => {});
}

// Two users were given the same automatic code (collab.js decides who gives way): this row takes the next free one.
function reseedRow(tr) { $('[name=ma_stt]', tr).value = ''; seedStt('lsx', tr, true); }

// A Lệnh SX save hit a duplicate Mã STT (someone else saved first): forget the counter and give the automatic codes new
// numbers. A typed or pasted code is never changed. Returns whether any row was renumbered.
// The error detail "Key (loai, ma_stt)=(GCN, T0042) already exists." names the code: when it is not one of ours, change nothing.
function reseedStt(key, ex) {
  state.lists[key].nextNum = null;
  const auto = addRows(key).filter(tr => tr.dataset.seeded && normStt($('[name=ma_stt]', tr).value) === tr.dataset.seeded);
  const m = /\(loai, ma_stt\)=\([^,]*, (.*?)\)/.exec((ex && ex.details) || ''), code = m && normStt(m[1]);
  if (code && !auto.some(tr => normStt($('[name=ma_stt]', tr).value) === code)) return false;
  auto.forEach(tr => { $('[name=ma_stt]', tr).value = ''; seedStt(key, tr); });
  return auto.length > 0;
}

function updateBar(key) {
  const p = $('#panel-' + key), n = addRows(key).length;
  $('[data-act=saveall]', p).hidden = $('[data-act=cancelall]', p).hidden = !n;
  $('[data-act=saveall]', p).textContent = 'Lưu tất cả (' + n + ')';
}

// Lệnh SX rows for many Mã STT in one query per 200 codes -> { ma_stt: row }.
async function lookupMany(list, loai = state.loai) {
  const map = {};
  (await sttRows('lenh_sx', 'ma_stt,ma_ct,ten_ct,hang_muc,don_vi_gia_cong,ten_mat_hang,quy_cach,chieu_dai,dvt,so_luong,trong_luong_rieng', loai, list))
    .forEach(r => { map[r.ma_stt] = r; });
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
// Paste a TSV block at the focused cell: lines go to this and the following add rows, cells follow the Excel column order.
function pasteBlock(key, input, text) {
  const grid = parseTsv(text);
  const v = VIEWS[key], start = v.excel.indexOf(input.name), types = Object.fromEntries(v.cols.map(x => [x.k, x.t]));
  // One cell into a text box: normal paste. Number/date boxes still need "0,09" or "06/01/2026" converted.
  if (start < 0 || !grid.length || (grid.length < 2 && grid[0].length < 2 && types[input.name] === 'text')) return false;
  const touched = [], dates = {}; // date columns are read as a whole, so day/month order is decided per column
  grid[0].forEach((_, j) => { const k = v.excel[start + j]; if (types[k] === 'date') dates[j] = parseDates(grid.map(r => (r[j] || '').trim())); });
  let tr = input.closest('tr'), done = 0, fixed = 0, bad = 0, skipped = 0, capped = false;
  const cols = new Set(); // columns that landed in a box
  for (let i = 0; i < grid.length; i++) {
    if (i) {
      const nx = tr.nextElementSibling;
      tr = nx && nx.classList.contains('addrow') ? nx : addRow(key, null, tr);
      if (!tr) { capped = true; break; } // row cap reached, message already shown
    }
    done++;
    const got = new Set(); // fields that received a value
    let sttHit = false;
    grid[i].forEach((raw, j) => {
      const k = v.excel[start + j], el = k && $('input[name="' + k + '"]', tr);
      if (!el) { if (raw.trim()) skipped++; return; } // sheet column the app has no input for (looked up or not stored)
      cols.add(k);
      const txt = raw.replace(/\s*\n\s*/g, ' ').trim(), val = !txt ? (k === 'loai_hinh_xuat' ? LHX[state.loai] : '') : types[k] === 'num' ? finite(parseNum(txt)) : types[k] === 'date' ? (dates[j] ? dates[j][i] : parseDate(txt)) : txt;
      if (types[k] === 'num') putNum(el, val); else el.value = val == null ? '' : types[k] === 'date' ? vnDate(val) : val; // an empty date stays empty
      if (val == null) markBad(el, txt); else clearBad(el);
      if (val == null && txt) bad++; else if (txt && types[k] !== 'text' && el.value !== txt) fixed++; // a date / number written in another form
      if (val) got.add(k);
      if (k === 'ma_stt') { sttHit = true; delete tr.dataset.seeded; }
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
  const notes = [fixed && fixed + ' ô được chuyển đổi (ngày, số)', bad && bad + ' ô không đọc được (để trống, ô báo lỗi)', skipped && skipped + ' ô bỏ qua (cột không có ô nhập ở đây)'].filter(Boolean);
  const st = $('.status', $('#panel-' + key));
  st.className = 'status' + (capped || bad ? ' error' : '');
  st.textContent = 'Đã dán ' + done + ' dòng, ' + cols.size + ' cột' + (notes.length ? '; ' + notes.join(', ') : '') + (capped ? '. Dừng vì tối đa ' + MAX_ADD + ' dòng nhập cùng lúc' : '') + '.';
  if (key === 'xk') addRows(key).forEach(flagHeld); // a held Số PXK is the more urgent message: it replaces the summary
  fitTable(); // an error box is taller than a plain status line
  return true;
}

// ---------- row errors: the reason is written next to the row, not only in a tooltip ----------
function rowErr(tr, msg, field) {
  tr.classList.add('bad');
  tr.title = msg;
  let s = $('.rowerr', tr);
  if (!s) { s = document.createElement('span'); s.className = 'rowerr'; $('td.act', tr).append(s); }
  s.textContent = cap(msg);
  const f = field && $('[name="' + field + '"]', tr);
  if (f) f.setAttribute('aria-invalid', 'true');
}
function clearRowErr(tr) { tr.classList.remove('bad'); tr.title = ''; const s = $('.rowerr', tr); if (s) s.remove(); }
// Xuất kho: the Số PXK typed or pasted into this row is being entered by someone else right now (collab.js): say so at once.
// saveRows asks again right before it writes.
function flagHeld(tr) {
  const i = $('[name=so_pxk]', tr), so = i ? i.value.trim() : '';
  if (so && heldElsewhere('xk', 'so_pxk').has(so)) {
    const st = $('.status', $('#panel-xk')), msg = pxkHeldMsg(so);
    tr.dataset.held = '1';
    rowErr(tr, msg, 'so_pxk');
    st.className = 'status error'; st.textContent = cap(msg) + '.';
  } else if (tr.dataset.held) { delete tr.dataset.held; clearRowErr(tr); i.removeAttribute('aria-invalid'); }
}

// ---------- keyboard / events for the add-row block (delegated on tbody, set up once per list) ----------
function wireAddRows(key) {
  const tb = $('#panel-' + key + ' tbody');
  tb.addEventListener('input', e => {
    const tr = e.target.closest('tr.addrow');
    if (!tr) return;
    tr.dataset.dirty = '1';
    if (e.target.name === 'ma_stt') delete tr.dataset.seeded; // typed over: no longer ours to renumber
    if (key === 'lsx') syncWeight(tr, e);
    if (VIEWS[key].lookup && e.target.name === 'ma_stt') { clearTimeout(tr._t); tr._t = setTimeout(() => fillLookup([tr]), 300); }
    if (key === 'xk' && e.target.name === 'so_pxk') flagHeld(tr);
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
      const all = $$('input', tb).filter(i => i.closest('tr.addrow')), j = all.indexOf(el) + (e.shiftKey ? -1 : 1);
      if (j < 0) to = el; // Shift+Tab on the very first cell: stay, never out of the grid
      else if (j < all.length) to = all[j];
      else { // Tab on the last cell of the last row: a new row, first cell (at the row cap the message shows and focus stays)
        const nr = addRow(key);
        to = nr ? $(nr.dataset.head ? '[name=ma_stt]' : 'input', nr) : el;
      }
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
  collabReserve();
  collabTouch(false);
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
  if (s.issued) showPxk($('.status', p), s.issued); // addRow's typing hint must not hide the phiếu number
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
// A placeholder Số PXK ('#uuid', new on every request) is a constant here: otherwise every retry would look edited.
function clientId(memo, data) {
  const sig = JSON.stringify(isPh(data.so_pxk) ? { ...data, so_pxk: '#' } : data);
  if (memo.sig !== sig) { memo.sig = sig; memo.cid = uuid(); }
  return memo.cid;
}

// ---------- Số PXK issued by the database ----------
// An empty Số PXK = a new phiếu: every empty line of ONE save sends the same '#uuid' and the database swaps it for AH26/12-150.
// A placeholder is valid in that one request only; later lines of the phiếu must carry the real number.
const isPh = s => typeof s === 'string' && s[0] === '#';
const myPxk = new Set(); // loai|Số PXK this tab already saved: more lines of that phiếu never ask again
const pxkMsg = ({ so, n, warn }) => warn || 'Đã lưu ' + n + ' dòng vào phiếu ' + so;
const showPxk = (st, issued) => { st.textContent = pxkMsg(issued); if (issued.warn) st.className = 'status error'; };
function newPhieu(rows) { const ph = '#' + uuid(), mine = rows.filter(r => !r.so_pxk); mine.forEach(r => { r.so_pxk = ph; }); return mine; }

// client_id -> stored Số PXK, 100 ids per query. Throws when the database cannot be read.
async function readBack(ids) {
  const num = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from('xuat_kho').select('client_id,so_pxk').in('client_id', ids.slice(i, i + 100));
    if (error) throw error;
    (data || []).forEach(r => num.set(r.client_id, r.so_pxk));
  }
  return num;
}
// A retry (`prior`: the client_ids of the first attempt): if those lines were stored, the whole batch joins THEIR number, the
// edited line too (it has a new client_id, so the database would issue it a second number).
async function reuseStored(ph, prior) {
  const ids = prior.filter(Boolean);
  if (!ids.length || !ph.length) return;
  const so = [...(await readBack(ids)).values()].find(n => n && !isPh(n));
  if (so) ph.forEach(r => { r.so_pxk = so; });
}

// Typed Số PXK (not issued, not saved by this tab) that already has lines in ANY sổ (one number series for all three): ask once
// per number. Lines of this very save (a retry after a lost answer) do not count. false = the user said No.
async function pxkJoinOk(loai, rows) {
  const mine = new Set(rows.map(r => r.client_id));
  const want = [...new Set(rows.map(r => r.so_pxk).filter(s => s && !isPh(s) && !myPxk.has(loai + '|' + s)))], have = [];
  for (let i = 0; i < want.length; i += 100) {
    const { data, error } = await db.from('xuat_kho').select('so_pxk,client_id,loai').in('so_pxk', want.slice(i, i + 100));
    if (error) throw error;
    have.push(...data);
  }
  return want.every(so => {
    const hit = have.filter(r => r.so_pxk === so && !mine.has(r.client_id)), n = hit.length;
    const other = [...new Set(hit.filter(r => r.loai !== loai).map(r => SO[r.loai] || r.loai))]; // found in another sổ: name it
    return !n || confirm('Số PXK ' + so + ' đã có ' + n + ' dòng trong sổ' + (other.length ? ' (' + other.join(', ') + ')' : '') + '. Thêm các dòng này vào phiếu ' + so + '?');
  });
}

// After a save: put the REAL number into the rows that carried a placeholder, remember every number saved. -> { so, n } of the
// issued phiếu, or null. A retried line is skipped by the upsert and so missing from the answer: read its number back.
async function realPxk(rows, got, ph) {
  const num = new Map((got || []).map(r => [r.client_id, r.so_pxk])), sos = new Set();
  let warn = '';
  const lost = ph.filter(r => isPh(r.so_pxk) && !num.has(r.client_id)).map(r => r.client_id);
  if (lost.length) try { (await readBack(lost)).forEach((v, k) => num.set(k, v)); } // the lines ARE saved: a failed read-back is a warning, not a failed save
  catch (e) { warn = 'Cảnh báo: đã lưu, nhưng chưa đọc lại được số PXK (' + viErr(e) + '). Hãy tìm dòng vừa lưu để xem số.'; }
  ph.forEach(r => { const n = isPh(r.so_pxk) ? num.get(r.client_id) : r.so_pxk; r.so_pxk = n && !isPh(n) ? n : ''; if (r.so_pxk) sos.add(r.so_pxk); }); // unknown: the next row starts empty
  if (sos.size > 1) warn = 'Cảnh báo: các dòng được cấp nhiều số PXK khác nhau: ' + [...sos].join(', ');
  rows.forEach(r => { if (r.so_pxk) myPxk.add(r.loai + '|' + r.so_pxk); });
  return sos.size || warn ? { so: [...sos][0] || '', n: ph.length, warn } : null;
}

// Insert rows. Xuất kho rows carry a client_id: sending them again after a lost answer adds nothing twice.
// Xuất kho: returns the issued phiếu ({ so, n } or null), the rows now hold the real number.
async function writeRows(table, rows, ph = []) {
  const t = db.from(table), xk = table === 'xuat_kho';
  let res;
  try { res = await (xk ? t.upsert(rows, { onConflict: 'client_id', ignoreDuplicates: true }).select('client_id,so_pxk') : t.insert(rows)); }
  catch (e) { res = { error: e }; }
  if (res.error) throw xk && !res.error.code ? ruleErr(LOST) : res.error; // no code: the answer was lost, not refused
  const out = xk ? await realPxk(rows, res.data, ph) : null;
  if (out && out.so) collabIssued(out.so); // the number is mine until I am done with the phiếu (collab.js)
  return out;
}

// The one save path for add rows (Enter, Lưu, Lưu tất cả): check every row first, then one all-or-nothing write.
// Returns the saved rows' data, or null after showing the errors.
async function saveRows(key, rows) {
  const v = VIEWS[key], s = state.lists[key], loai = state.loai, st = $('.status', $('#panel-' + key)), one = rows.length === 1;
  if (!rows.length || s.saving) return null;
  s.saving = true;
  s.issued = null;
  rows.forEach(tr => { clearRowErr(tr); delete tr.dataset.held; $$('input', tr).forEach(i => { i.readOnly = true; if (i.dataset.bad == null) i.removeAttribute('aria-invalid'); }); });
  const cols = v.cols.filter(x => x.list && x.e), errs = new Map();
  let datas, issued, ph = [];
  const fail = (i, msg, field, short) => { if (!errs.has(i)) errs.set(i, { msg, field, short }); };
  st.className = 'status';
  st.textContent = one ? 'Đang lưu…' : 'Đang kiểm tra ' + rows.length + ' dòng…';
  try {
    datas = rows.map(tr => readForm(tr, cols)); // inside the try: an error here must not leave the tab "saving"
    const held = key === 'xk' ? heldElsewhere('xk', 'so_pxk') : null;
    datas.forEach((d, i) => {
      const bad = $('input[data-bad]', rows[i]);
      if (bad) { const col = v.cols.find(x => x.k === bad.name); fail(i, badMsg(key, bad), bad.name, (col.t === 'date' ? 'ngày' : 'số') + ' không hợp lệ: ' + col.l + ' "' + bad.dataset.bad + '"'); }
      if (isPh(d.so_pxk)) fail(i, 'Số PXK không được bắt đầu bằng #', 'so_pxk');
      else if (held && d.so_pxk && held.has(d.so_pxk)) { fail(i, pxkHeldMsg(d.so_pxk), 'so_pxk'); rows[i].dataset.held = '1'; } // 'held': typing another number clears the message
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
      const have = new Set((await sttRows('ban_giao', 'ma_stt', loai, list)).map(r => r.ma_stt));
      stts.forEach((m, i) => { if (have.has(m)) fail(i, 'Mã STT ' + m + ' đã có dòng Bàn giao. Hãy tìm dòng đó và bấm Sửa thay vì thêm dòng mới', 'ma_stt'); });
    }
    if (errs.size) {
      errs.forEach(({ msg, field, short }, i) => rowErr(rows[i], short || msg, field));
      const [i0, e0] = errs.entries().next().value;
      st.className = 'status error'; // a live region: the first reason is read out
      st.textContent = one ? cap(e0.msg) + '.' : errs.size + ' dòng lỗi, chưa lưu dòng nào. Dòng ' + (i0 + 1) + ': ' + e0.msg + '.';
      rows[i0].scrollIntoView({ block: 'nearest' });
      ($('[aria-invalid=true]', rows[i0]) || $('input', rows[i0])).focus();
      return null;
    }
    if (!one) st.textContent = 'Đang lưu ' + rows.length + ' dòng…';
    // client_ids of the rows WITHOUT a Số PXK that were already sent once (a retry): only they may join their stored phiếu, never a typed one
    const prior = rows.map((tr, i) => datas[i].so_pxk ? null : tr.dataset.cid);
    if (key === 'xk') ph = newPhieu(datas);
    datas.forEach((d, i) => { d.loai = loai; if (key === 'xk') d.client_id = clientId(rows[i].dataset, d); });
    if (key === 'xk' && !(await pxkJoinOk(loai, datas))) { st.textContent = 'Chưa lưu dòng nào.'; return null; }
    if (key === 'xk') await reuseStored(ph, prior);
    if (key === 'xk') { // the answers above took time: a phiếu locked by someone else meanwhile still blocks, right before the write
      const late = heldElsewhere('xk', 'so_pxk'), at = datas.findIndex(d => d.so_pxk && late.has(d.so_pxk));
      if (at >= 0) throw Object.assign(ruleErr(pxkHeldMsg(datas[at].so_pxk), 'so_pxk'), { row: at });
    }
    issued = await writeRows(v.table, datas, ph);
  } catch (ex) {
    const reseeded = key === 'lsx' && ex.code === '23505' && reseedStt(key, ex);
    st.className = 'status error';
    st.textContent = reseeded ? 'Mã STT tự động đã có người khác dùng; đã đổi số mới, hãy bấm Lưu lại.'
      : viErr(ex) + (one || ex.message === LOST || ex.row != null ? '' : ' Chưa lưu dòng nào.');
    // Which row(s) the server or a late check refused: the reason goes next to them.
    const m = /\(loai, ma_stt\)=\([^,]*, (.*?)\)/.exec(ex.details || ''), code = m && normStt(m[1]);
    const hit = ex.row != null ? [rows[ex.row]] : ex.code === '23505' && code ? rows.filter(tr => normStt($('[name=ma_stt]', tr).value) === code) : one ? [rows[0]] : [];
    if (ex.row != null) rows[ex.row].dataset.held = '1';
    if (!reseeded) hit.forEach(tr => rowErr(tr, ex.code === '23505' ? 'Mã STT trùng, đã có trong sổ' : viErr(ex), errField(ex)));
    if (one || hit.length) {
      const tr = hit[0] || rows[0], f = $('[name="' + (errField(ex) || '') + '"]', tr) || $('input', tr);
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
  collabReserve();
  collabTouch(); // my add rows are gone: let go of their Số PXK now, not at the next keystroke
  s.nextNum = null; // the database changed
  s.page = 0; // newest first: the saved rows show right under the add rows
  updateBar(key);
  toast(one ? 'Đã thêm dòng ' + datas[0].ma_stt + '.' : 'Đã thêm ' + rows.length + ' dòng.');
  await afterWrite(key);
  if (issued) { // the list reload wrote its own status
    s.issued = issued;
    showPxk(st, issued);
    if (issued.so) addRows(key).forEach(tr => { const i = $('[name=so_pxk]', tr); if (i && !i.value) i.value = issued.so; }); // rows still open join this phiếu (clear the cell for another)
  }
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
      const found = new Set((await sttRows('lenh_sx', 'ma_stt', state.loai, list)).map(r => r.ma_stt));
      const missing = list.filter(m => !found.has(m));
      if (missing.length) {
        err.textContent = missing.length + ' mã không có trong Lệnh SX sổ ' + SO[state.loai] + ', chưa thêm dòng nào: ' +
          missing.slice(0, 80).join(', ') + (missing.length > 80 ? ', …' : '');
        return;
      }
      if (isPh(head.so_pxk)) { err.textContent = 'Số PXK không được bắt đầu bằng #.'; return; }
      if (head.so_pxk && heldElsewhere('xk', 'so_pxk').has(head.so_pxk)) { err.textContent = cap(pxkHeldMsg(head.so_pxk)) + '.'; return; }
      const rows = list.map(ma => Object.assign({}, head, { loai: state.loai, ma_stt: ma }));
      const prior = rows.map(r => r.so_pxk ? null : (cids.get(r.ma_stt) || {}).cid); // placeholder lines only (see saveRows)
      const ph = newPhieu(rows); // empty Số PXK: one new phiếu for all the lines
      rows.forEach(r => { r.client_id = clientId(cids.get(r.ma_stt) || cids.set(r.ma_stt, {}).get(r.ma_stt), r); });
      if (!(await pxkJoinOk(state.loai, rows))) { err.textContent = 'Chưa thêm dòng nào.'; return; }
      btn.textContent = 'Đang thêm…';
      await reuseStored(ph, prior);
      if (head.so_pxk && heldElsewhere('xk', 'so_pxk').has(head.so_pxk)) { err.textContent = cap(pxkHeldMsg(head.so_pxk)) + '.'; return; } // locked meanwhile
      const issued = await writeRows('xuat_kho', rows, ph);
      $('#dlg').close();
      toast('Đã thêm ' + rows.length + ' dòng xuất kho' + (issued && issued.so ? ' vào phiếu ' + issued.so : '') + '.' + (issued && issued.warn ? ' ' + issued.warn : ''));
      afterWrite('xk');
    } catch (ex) {
      err.textContent = viErr(ex);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Thêm các dòng';
    }
  });
}
