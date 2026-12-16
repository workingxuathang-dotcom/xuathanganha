'use strict';
// Kho TP-BTP, module Cấu kiện: config, helpers, error messages, dialogs, parsers, the cell block selection. Plain script (works from file://); needs config.js and supabase-js v2 UMD loaded first. Loaded first of the app files (see index.html).

const CFG = window.APP_CONFIG || {};
const PAGE = 50;
const SO = { XCT: 'Xuất công trình', DC: 'Điều chuyển', GCN: 'Gia công ngoài' };
const LHX = { XCT: 'Xuất công trình', DC: 'Xuất điều chuyển', GCN: 'Gia công ngoài' }; // default Loại hình xuất per sổ
const state = { loai: SO[localStorage.getItem('loai')] ? localStorage.getItem('loai') : 'XCT', tab: 'lsx', user: null, lists: {} };
let db = null;
// Extension points: other files register functions here at load time; app.js runs them. A hook may throw: it is logged, never breaks the app.
//   login(session)  a user signed in (not on a token refresh)    logout()  signed out    tab(tab)  a screen was shown    loai(loai)  the sổ changed
const HOOKS = { login: [], logout: [], tab: [], loai: [] };
const runHooks = (name, ...args) => HOOKS[name].forEach(f => { try { f(...args); } catch (e) { console.error('hook ' + name, e && e.name, e && e.message); } });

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
// A login name (no @) is stored in Supabase Auth as name@LOGIN_DOMAIN: Auth needs an e-mail-shaped id. The only place the suffix is written.
const LOGIN_DOMAIN = 'kho.local';
const loginEmail = v => { v = String(v || '').trim(); return v.includes('@') ? v : v.toLowerCase() + '@' + LOGIN_DOMAIN; };
// For DISPLAY only (never for stored values or comparisons): a login-name account shows just the name.
const shortId = e => String(e || '').toLowerCase().endsWith('@' + LOGIN_DOMAIN) ? e.slice(0, e.lastIndexOf('@')) : e;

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

// The rows of one sổ in `table` (columns `cols`) for these Mã STT, one query per 200 codes.
async function sttRows(table, cols, loai, list) {
  let out = [];
  for (let i = 0; i < list.length; i += 200) {
    const { data, error } = await db.from(table).select(cols).eq('loai', loai).in('ma_stt', list.slice(i, i + 200));
    if (error) throw error;
    out = out.concat(data);
  }
  return out;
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

function notice(title, html) {
  $('#notice-title').textContent = title;
  $('#notice-body').innerHTML = html; // static text from this file only
  $('#notice').hidden = false;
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
// Move the block with the keyboard, like Google Sheets: arrows, Tab / Shift+Tab, Enter / Shift+Enter, Home / End (+Ctrl: corners),
// PageUp / PageDown; with Shift (not Tab / Enter) the block grows from the anchor. Works when no input or button has the focus.
// Tab at the very first / last cell is left to the browser, so the keyboard can still leave the table.
function selKey(e) {
  const t = e.target, k = e.key;
  if (e.defaultPrevented || e.altKey || e.metaKey || (e.ctrlKey && k !== 'Home' && k !== 'End')) return;
  if (!t.closest || t.closest('input, textarea, select, button, a, dialog, [contenteditable]')) return;
  const key = state.tab, grid = gridOf(key), nr = grid.rows.length, nc = grid.cols.length;
  if (!$('#panel-' + key + ' tbody tr[data-r]') || !nr || !nc) return;
  let started = false;
  if (!cellSel.a || cellSel.key !== key) { // nothing selected yet: an arrow key on the focused table selects its first cell
    started = true;
    if (!(t.matches && t.matches('.table-wrap') && t.closest('#panel-' + key) && k.startsWith('Arrow'))) return;
    cellSel.a = cellSel.b = { r: 0, c: 0 };
    cellSel.key = key;
  }
  const at = e.shiftKey && k !== 'Tab' && k !== 'Enter' ? cellSel.b : cellSel.a; // the cell the move starts from
  const wrap = $('#panel-' + key + ' .table-wrap'), row1 = $('#panel-' + key + ' tbody tr[data-r]');
  const page = Math.max(1, Math.floor(wrap.clientHeight / (row1.offsetHeight || 30)) - 1);
  const lim = (v, n) => Math.max(0, Math.min(n - 1, v));
  let r = at.r, c = at.c;
  if (started) r = c = 0;
  else if (k === 'ArrowUp') r--; else if (k === 'ArrowDown') r++; else if (k === 'ArrowLeft') c--; else if (k === 'ArrowRight') c++;
  else if (k === 'Enter') r += e.shiftKey ? -1 : 1;
  else if (k === 'PageUp') r -= page; else if (k === 'PageDown') r += page;
  else if (k === 'Home') { c = 0; if (e.ctrlKey) r = 0; } else if (k === 'End') { c = nc - 1; if (e.ctrlKey) r = nr - 1; }
  else if (k === 'Tab') {
    const i = (e.shiftKey ? -1 : 1) + r * nc + c;
    if (i < 0 || i >= nr * nc) return; // past the first / last cell: let the browser move on
    r = Math.floor(i / nc); c = i % nc;
  } else return;
  r = lim(r, nr); c = lim(c, nc);
  cellSel.b = { r, c };
  if (!(e.shiftKey && k !== 'Tab' && k !== 'Enter')) cellSel.a = cellSel.b;
  e.preventDefault();
  paintSel();
  const tr = $('#panel-' + key + ' tbody tr[data-r="' + r + '"]');
  if (tr) tr.cells[c + actOff(tr)].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  cxSelSoon(); // tell the others (collab.js); the same message as a mouse selection
}
function setupCellSelect() {
  document.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    const td = !e.target.closest('button, input, a') && e.target.closest('[id^=panel-] tbody td'), h = cellAt(td);
    if (!h) { if (!e.target.matches('.table-wrap')) clearSel(); return; } // the wrap itself is only hit on its scrollbars: keep the block
    e.preventDefault(); // stop the browser's own selection, which runs across whole rows
    getSelection().removeAllRanges();
    if (document.activeElement && document.activeElement.matches('input, textarea, button, select, a')) document.activeElement.blur(); // so Ctrl+C and the arrow keys reach us (a focused button would also take Enter)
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
  document.addEventListener('keydown', selKey);
  // Focus going into an add row ends my block (the mouse already does this on mousedown): the others stop seeing it. Add rows have no row id to show.
  document.addEventListener('focusin', e => { if (cellSel.a && e.target.closest && e.target.closest('tr.addrow')) { clearSel(); cxSelSoon(); } });
  document.addEventListener('copy', e => {
    if (!cellSel.a || cellSel.key !== state.tab || e.target.closest('input, textarea') || !getSelection().isCollapsed) return;
    const { rows, cols } = gridOf(cellSel.key), { r1, r2, c1, c2 } = cellBox();
    const cell = v => v == null ? '' : String(v).replace(/\s*[\t\r\n]+\s*/g, ' ');
    e.clipboardData.setData('text/plain', rows.slice(r1, r2 + 1).map(r => cols.slice(c1, c2 + 1).map(x => cell(r[x.k])).join('\t')).join('\r\n'));
    e.preventDefault();
  });
}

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
