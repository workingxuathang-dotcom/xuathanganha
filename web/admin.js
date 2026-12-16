'use strict';
// admin.js: user management and activity log screens. Registers hooks (see HOOKS in core.js). Loaded before app.js.
// Role gating, activity reporting, "Người dùng" and "Nhật ký hoạt động". Everything lives in one function: no globals but state.role and ADM_ROLES.
// Root is the only one who may open the log, and admin never gets a root row (SCREEN_ROLES, listFor).
// Text that comes from the log or the user list is untrusted: it only ever goes in through textContent (the h() helper).
(() => {
const RANK = { root: 0, admin: 1, user: 2 };
const ROLE_NAME = { root: 'Root', admin: 'Admin', user: 'Người dùng' };
const SRC_NAME = { app: 'App', import: 'Import', sql: 'SQL', khoi_phuc: 'Khôi phục' };
const BANG = { lenh_sx: 'Lệnh SX', ban_giao: 'Bàn giao', xuat_kho: 'Xuất kho' }; // the tables an undo (Khôi phục) can touch
const KP_OPS = ['INSERT', 'UPDATE', 'DELETE'];
const MIN_PW = 6; // keep in step with checkPassword in supabase/functions/admin-users/index.ts and the Auth project setting 'Minimum password length'
const adm = { role: null, email: '', gen: 0, busy: false, users: [], reqU: 0, lg: { built: false, page: 0, count: 0, req: 0, rows: [], done: new Set(), moi: new Map() }, usersBuilt: false };
// Who may open each admin screen: the ONE place. The sidebar (MODULES in app.js) can read it as ADM_ROLES.nhatky etc.; the server still has the
// last word (RLS: the log is readable by root only, and root rows are never sent to an admin, see 013_root_an.sql).
const SCREEN_ROLES = window.ADM_ROLES = { nguoidung: ['root', 'admin'], nhatky: ['root'] };
const can = tab => !!adm.role && (SCREEN_ROLES[tab] || []).includes(adm.role);
// Admin never gets a root row (the server already leaves it out; this is the second lock), nor a creator that is a root.
function listFor(list) {
  list = list || [];
  if (adm.role === 'root') return list;
  const roots = new Set(list.filter(u => u.role === 'root').map(u => u.email));
  return list.filter(u => u.role !== 'root').map(u => roots.has(u.created_by) ? { ...u, created_by: null } : u);
}

// ---------- helpers ----------
// h('td', { class: 'x', title: t }, 'text', childNode): attributes by setAttribute, strings as text nodes (never HTML).
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const k in attrs || {}) { const v = attrs[k]; if (v != null && v !== false) e.setAttribute(k, v === true ? '' : v); }
  e.append(...kids.flat().filter(x => x != null && x !== false));
  return e;
}
const focusEl = el => { if (el && el.focus) el.focus(); };
const refit = () => { if (typeof fitTable === 'function') fitTable(); };
const bad = msg => Object.assign(new Error(msg), { vi: true });
const CODE_MSG = { ND001: 'Không thể tự đổi vai trò hoặc khóa chính mình.', ND002: 'Không thể hạ quyền hoặc khóa tài khoản này.', 54000: 'Quá nhiều thao tác, thử lại sau 1 phút.',
  KP001: 'Dữ liệu vừa thay đổi, có xung đột mới. Hủy rồi mở lại để xem.', KP002: 'Thao tác này đã được khôi phục rồi.', KP003: 'Không khôi phục được vì dữ liệu hiện tại không cho phép.' };
// The server's own rule messages are Vietnamese: show them whole. Anything else goes through viErr.
const admErr = e => e && e.message && (e.vi || /[^\x00-\x7F]/.test(e.message)) ? e.message : e && CODE_MSG[e.code] || viErr(e);
async function rpc(f, args) { const { data, error } = await db.rpc(f, args); if (error) throw error; return data; }
// Like rpc, but a hung request must not lock the buttons (same limit as callFn). `late` = what to tell when nothing came back.
async function rpcT(f, args, late) {
  let timer;
  const wait = new Promise(r => { timer = setTimeout(() => r('timeout'), window.ADM_FN_TIMEOUT || 30000); });
  const call = Promise.resolve(db.rpc(f, args));
  call.catch(() => {}); // a late failure after the timeout must not be unhandled
  const res = await Promise.race([call, wait]);
  clearTimeout(timer);
  if (res === 'timeout') throw bad(late);
  if (res.error) throw res.error;
  return res.data;
}
// KP001 (the data changed while the dialog was open): list the new conflicts, which the server sends as JSON in details.
function kpErr(e) {
  if (e && e.code === 'KP001') {
    try { const l = JSON.parse(e.details).map(x => x && x.mo_ta).filter(Boolean); if (l.length) return 'Có xung đột mới, chưa khôi phục gì: ' + l.join(' '); } catch { /* not JSON: the generic text */ }
  }
  return admErr(e);
}
// The Edge Function: a non-2xx answer is a FunctionsHttpError whose context is the Response, with { error: 'Vietnamese text' }.
async function callFn(body) {
  let timer;
  const wait = new Promise(r => { timer = setTimeout(() => r('timeout'), window.ADM_FN_TIMEOUT || 30000); }); // a hung request must not lock the buttons
  const call = db.functions.invoke('admin-users', { body });
  call.catch(() => {}); // a late failure after the timeout must not be unhandled
  const res = await Promise.race([call, wait]);
  clearTimeout(timer);
  if (res === 'timeout') throw bad('Máy chủ không trả lời sau 30 giây. Kiểm tra mạng, xem danh sách rồi thử lại.');
  const { data, error } = res;
  if (error) {
    let msg = null;
    try { const b = await error.context.json(); if (b && b.error) msg = String(b.error); } catch { /* not JSON */ }
    throw bad(msg || (error.name === 'FunctionsFetchError' ? 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.' : 'Không thực hiện được. Thử lại sau.'));
  }
  if (data && data.error) throw bad(String(data.error));
}
const VN = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function vnTime(v) { // dd/mm/yyyy HH:mm, Vietnam time whatever the browser's zone
  const d = new Date(v);
  if (!v || isNaN(d)) return v == null ? '' : String(v);
  const p = Object.fromEntries(VN.formatToParts(d).map(x => [x.type, x.value]));
  return p.day + '/' + p.month + '/' + p.year + ' ' + p.hour + ':' + p.minute;
}
const vnDay = v => vnTime(v).slice(0, 10);

// ---------- role gating ----------
function setRole(role) {
  adm.role = state.role = role;
  document.body.dataset.role = role || 'none';
  $$('[data-roles]').forEach(e => { e.hidden = !(role && e.dataset.roles.split(',').includes(role)); });
  for (const t in SCREEN_ROLES) { const b = $('#tab-' + t); if (b && b.parentElement) b.parentElement.hidden = !can(t); } // a screen the role may not open is not even in the menu
  runHooks('role', role); // collab.js: who we are decides what it may announce
}
function closeDialog() { // #dlg is outside #app: a dialog (with a typed password) must not outlive the session or sit over the gate
  const d = $('#dlg');
  if (adm.busy) setBusy(false);
  if (d.open) d.close();
  d.replaceChildren();
}
function gate(title, lines, buttons) { // a full-window notice over the app, which is inert meanwhile
  closeDialog();
  let g = $('#adm-gate');
  if (!g) { g = h('div', { id: 'adm-gate', class: 'adm-gate', tabindex: '-1' }); document.body.append(g); }
  g.replaceChildren(h('section', { class: 'card', 'aria-labelledby': 'adm-gate-t' }, h('h1', { id: 'adm-gate-t' }, title),
    h('div', { role: 'status' }, lines.map(t => h('p', null, t))), h('div', { class: 'adm-gate-btns' }, buttons)));
  g.hidden = false;
  $('#app').inert = true;
  focusEl($('button', g) || g);
}
function ungate() {
  const g = $('#adm-gate');
  if (g) g.hidden = true;
  $('#app').inert = false;
}
const gateBtns = retry => [
  retry && h('button', { class: 'btn primary', type: 'button', 'data-act': 'retry' }, 'Thử lại'),
  h('button', { class: 'btn' + (retry ? '' : ' primary'), type: 'button', 'data-act': 'signout' }, 'Đăng xuất')];
async function signOut(btn) {
  btn.disabled = true;
  const { error } = await db.auth.signOut({ scope: 'local' }); // the account is shared: this browser only
  if (error) { btn.disabled = false; gateErr(viErr(error)); }
}
const gateErr = msg => { const g = $('#adm-gate .adm-gate-err') || $('#adm-gate [role=status]').appendChild(h('p', { class: 'error adm-gate-err', role: 'alert' })); g.textContent = msg; };

async function loadRole(session) {
  const g = ++adm.gen;
  adm.email = String(session.user.email || '').toLowerCase();
  gate('Đang kiểm tra quyền…', ['Vui lòng đợi.'], []);
  let role, err;
  try { const r = await rpc('vai_tro_cua_toi'); role = RANK[r] != null ? r : null; } catch (e) { err = e; }
  if (g !== adm.gen) return; // signed out, or in again, meanwhile
  if (err) { setRole(null); return gate('Không kiểm tra được quyền', [viErr(err), 'Bấm Thử lại, hoặc đăng xuất.'], gateBtns(true)); }
  setRole(role);
  if (!role) { runHooks('role', 'none'); return gate('Tài khoản chưa được cấp quyền', ['Tài khoản ' + shortId(adm.email) + ' chưa được cấp quyền dùng ứng dụng.', 'Liên hệ quản trị viên.'], gateBtns(false)); } // answered, and not root: collab may announce it
  ungate();
  report('dang_nhap');
  if (can(state.tab)) onTab(state.tab); else if (SCREEN_ROLES[state.tab]) showTab('lsx'); // a screen this role may not open: back to Lệnh SX
}
document.addEventListener('click', e => {
  const b = e.target.closest('#adm-gate [data-act]');
  if (!b) return;
  if (b.dataset.act === 'retry') loadRole({ user: { email: adm.email } });
  else signOut(b);
});
HOOKS.role = HOOKS.role || []; // runHooks('role', role) from setRole; collab.js listens
HOOKS.login.push(loadRole);
HOOKS.logout.push(() => {
  adm.gen++;
  closeDialog();
  setRole(null);
  ungate();
  adm.email = ''; adm.done = '';
  adm.users = []; adm.usersBuilt = false; adm.reqU++;
  Object.assign(adm.lg, { built: false, rows: [], page: 0, count: 0, req: adm.lg.req + 1, done: new Set(), moi: new Map() });
  $('#panel-nguoidung').replaceChildren(); $('#panel-nhatky').replaceChildren(); // the next person must not see them
});

// ---------- reporting (best effort: never blocks, errors ignored) ----------
function report(action, obj = null, detail = null) {
  try { db.rpc('ghi_nhat_ky', { p_hanh_dong: action, p_doi_tuong: obj, p_chi_tiet: detail }).then(() => { }, () => { }); } catch { /* ignore */ }
}
$('#logout').addEventListener('click', () => {
  if (!adm.role) return;
  if (!$$('tr.addrow').some(t => t.dataset.dirty)) return report('dang_xuat');
  const c = window.confirm; // the app asks first when rows are unsaved: only an "yes" is a log-out
  window.confirm = m => { window.confirm = c; const r = c.call(window, m); if (r) report('dang_xuat'); return r; };
  setTimeout(() => { if (window.confirm !== c) window.confirm = c; });
}, true);
addEventListener('beforeprint', () => {
  const k = state.tab, action = { phieu: 'in_phieu', bangke: 'in_bang_ke' }[k];
  if (!adm.role || !action || !$('#sheet-' + k).childElementCount) return; // nothing loaded, nothing printed
  const f = $('form[data-print=' + k + ']');
  report(action, f.elements.key.value.trim(), { loai: f.dataset.loai || state.loai });
});

// ---------- dialogs and busy state ----------
function setBusy(on) { // every button of the admin screens and of the open dialog; those disabled before stay so
  adm.busy = on;
  $$('#panel-nguoidung button, #panel-nhatky button, #dlg button').forEach(b => {
    if (on) { b.dataset.was = b.disabled ? '1' : '0'; b.disabled = true; }
    else if (b.dataset.was != null) { b.disabled = b.dataset.was === '1'; delete b.dataset.was; }
  });
}
$('#dlg').addEventListener('cancel', e => { if (adm.busy) e.preventDefault(); }); // Esc while a call runs
const field = (label, input) => h('label', { class: 'f' }, h('span', null, label), input);
// Opens a form dialog; onSubmit() runs once at a time. A thrown error is shown in the dialog (the server's own words), the dialog stays.
function dialog(title, who, fields, save, onSubmit, after) {
  const form = openDialog('<form class="dlg adm-dlg" novalidate><h2 id="dlg-title"></h2><p class="adm-who muted"></p><div class="adm-fields"></div>' + dlgActions(save) + '</form>');
  $('#dlg-title').textContent = title;
  $('.adm-who', form).textContent = who || '';
  if (!who) $('.adm-who', form).hidden = true;
  $('.adm-fields', form).append(...fields);
  const dlg = $('#dlg'), prev = dlg.onclose;
  dlg.onclose = () => { // nothing typed (a password) stays in the page
    if (dlg.open) return; // a queued close event of an earlier dialog, after this one opened
    if (adm.busy) return dlg.showModal(); // Esc cannot always be cancelled (see below); the call is still running, keep the dialog
    dlg.replaceChildren(); prev && prev();
  };
  const err = $('.error', form), gen = adm.gen;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (adm.busy) return;
    err.textContent = '';
    const was = document.activeElement;
    setBusy(true);
    try { await onSubmit(form); form.reset(); dlg.close(); } catch (x) { err.textContent = admErr(x); }
    if (gen !== adm.gen) return; // signed out meanwhile: logout already closed and cleared everything
    setBusy(false);
    if (dlg.open) focusEl(was);
    else if (after) await after();
  });
  focusEl($('input:not([disabled]), select:not([disabled])', form));
  return form;
}
function pwFields(label) { // password box(es) with one show toggle
  const mk = (name, lab) => field(lab, h('input', { name, type: 'password', autocomplete: 'new-password', 'data-pw': true }));
  const boxes = label.map(([n, l]) => mk(n, l));
  const show = h('label', { class: 'chk' }, h('input', { type: 'checkbox', name: 'show' }), 'Hiện mật khẩu');
  show.firstChild.addEventListener('change', e => $$('[data-pw]', e.target.form).forEach(i => { i.type = e.target.checked ? 'text' : 'password'; }));
  return [...boxes, show];
}
const checkPw = (a, b) => {
  if ([...a].length < MIN_PW) throw bad('Mật khẩu phải có ít nhất ' + MIN_PW + ' ký tự.');
  if (b != null && a !== b) throw bad('Hai mật khẩu không khớp.');
};

// ---------- Người dùng ----------
const U = '#panel-nguoidung';
function buildUsers() {
  const p = $(U);
  p.replaceChildren(
    h('div', { class: 'toolbar adm-bar' }, h('button', { class: 'btn primary', type: 'button', 'data-act': 'add' }, 'Thêm người dùng'),
      h('button', { class: 'btn', type: 'button', 'data-act': 'reload' }, 'Tải lại')),
    h('p', { class: 'status', role: 'status' }), h('p', { class: 'adm-ok' }), h('p', { class: 'error adm-err', role: 'alert' }),
    h('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Bảng người dùng' },
      h('table', { class: 'grid' }, h('thead', null, h('tr', null, h('th', { class: 'act' }, h('span', { class: 'sr-only' }, 'Thao tác')),
        ['E-mail', 'Tên', 'Vai trò', 'Trạng thái', 'Người tạo', 'Ngày tạo'].map(t => h('th', null, t)))), h('tbody'))));
  p.onclick = e => {
    const b = e.target.closest('button[data-act]');
    if (!b || adm.busy) return;
    const u = adm.users.find(x => x.email === b.dataset.email);
    if (!u && b.dataset.email) return; // the list changed under the click
    ({ add: addUser, reload: loadUsers, edit: () => editUser(u), lock: () => lockUser(u, b), pw: () => resetPw(u) })[b.dataset.act]();
  };
  adm.usersBuilt = true;
}
async function openUsers() {
  if (!adm.usersBuilt) buildUsers();
  await loadUsers();
}
async function loadUsers() {
  const n = ++adm.reqU, g = adm.gen, st = $(U + ' .status');
  st.className = 'status';
  st.textContent = 'Đang tải…';
  let data, error;
  try { data = await rpc('nguoi_dung_ds'); } catch (e) { error = e; }
  if (n !== adm.reqU || g !== adm.gen) return; // a newer load, or another person, meanwhile
  if (error) { st.className = 'status error'; st.textContent = admErr(error); return; }
  adm.users = listFor(data);
  renderUsers();
  st.textContent = adm.users.length + ' người dùng.';
  refit();
}
// What the SQL allows, mirrored so nobody is offered what will be refused (the server still has the last word).
function rights(u) {
  const self = u.email === adm.email, roots = adm.users.filter(x => x.role === 'root' && x.active).length;
  const manage = adm.role === 'root' || (adm.role === 'admin' && u.role === 'user');
  const lastRoot = u.role === 'root' && u.active && roots <= 1;
  return { self, manage, lastRoot, edit: manage, lock: manage && !self && !(lastRoot), pw: manage && !self };
}
function renderUsers() {
  const rows = adm.users.slice().sort((a, b) => RANK[a.role] - RANK[b.role] || (a.email < b.email ? -1 : a.email > b.email ? 1 : 0));
  $(U + ' tbody').replaceChildren(...rows.map(u => {
    const r = rights(u), btn = (act, label) => h('button', { class: 'btn sm', type: 'button', 'data-act': act, 'data-email': u.email, 'aria-label': label + ' ' + shortId(u.email) }, label);
    const acts = r.manage ? h('div', { class: 'adm-acts' }, r.edit && btn('edit', 'Sửa'), r.lock && btn('lock', u.active ? 'Khóa' : 'Mở khóa'), r.pw && btn('pw', 'Đặt lại mật khẩu'))
      : h('span', { class: 'adm-why muted' }, r.self ? 'Tài khoản của bạn' : 'Bạn không có quyền quản lý tài khoản này');
    return h('tr', { 'data-email': u.email, class: u.active ? null : 'adm-locked' },
      h('td', { class: 'act' }, acts),
      h('td', null, shortId(u.email), r.self && h('span', { class: 'adm-self' }, ' (bạn)')),
      h('td', null, u.ten || ''),
      h('td', null, h('span', { class: 'adm-tag adm-role adm-role-' + u.role }, ROLE_NAME[u.role] || u.role)),
      h('td', null, h('span', { class: 'adm-st ' + (u.active ? 'adm-on' : 'adm-off') }, u.active ? 'Hoạt động' : 'Đã khóa')),
      h('td', null, shortId(u.created_by) || ''),
      h('td', null, vnDay(u.created_at)));
  }));
}
const say = (p, msg) => { $('.adm-ok', p).textContent = msg; if (msg) toast(msg); }; // the toast is the one live announcement; .adm-ok is the persistent copy
const focusRow = (email, act) => focusEl($(U + ' tr[data-email="' + CSS.escape(email) + '"] [data-act=' + act + ']') || $(U + ' [data-act=add]'));

function roleSelect(u) { // [select, note]: what this person may set on that row
  const sel = h('select', { name: 'role' });
  const self = u && u.email === adm.email, last = u && rights(u).lastRoot;
  const options = adm.role === 'root' ? ['root', 'admin', 'user'] : ['user'];
  const locked = adm.role !== 'root' || self || last;
  const cur = u ? u.role : 'user';
  for (const r of locked && !options.includes(cur) ? [cur] : options) sel.append(h('option', { value: r }, ROLE_NAME[r]));
  sel.value = cur;
  sel.disabled = locked;
  const why = !locked ? '' : !u ? 'Admin chỉ thêm được người dùng thường.' : self ? 'Không thể tự đổi vai trò của chính mình.' : last ? 'Đây là root cuối cùng đang hoạt động, không hạ quyền được.' : 'Admin chỉ giữ vai trò Người dùng cho tài khoản này.';
  return [field('Vai trò', sel), why && h('p', { class: 'hint adm-hint' }, why)];
}

function addUser() {
  const [roleF, note] = roleSelect(null);
  dialog('Thêm người dùng', 'Tài khoản mới đăng nhập bằng tên đăng nhập (hoặc e-mail) và mật khẩu tạm này.', [
    field('Tên đăng nhập hoặc e-mail', h('input', { name: 'email', type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', required: true })),
    field('Tên', h('input', { name: 'ten', maxlength: '100', autocomplete: 'off' })), roleF, note,
    ...pwFields([['password', 'Mật khẩu tạm (ít nhất ' + MIN_PW + ' ký tự)']])], 'Thêm',
  async form => {
    const typed = shortId(form.elements.email.value.trim().toLowerCase()), ten = form.elements.ten.value.trim(), role = adm.role === 'root' ? form.elements.role.value : 'user';
    const password = form.elements.password.value;
    // no @ = a login name (stored as name@kho.local); with @ = a real e-mail
    if (typed.includes('@') ? !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(typed) : !/^[a-z0-9][a-z0-9._-]{2,29}$/.test(typed))
      throw bad(typed.includes('@') ? 'E-mail không hợp lệ.' : 'Tên đăng nhập gồm 3-30 ký tự: chữ a-z không dấu, số, dấu chấm, gạch dưới, gạch ngang; bắt đầu bằng chữ hoặc số.');
    const email = loginEmail(typed);
    checkPw(password);
    await callFn({ action: 'tao', email, ...(ten ? { ten } : {}), role, password });
    adm.done = 'Đã thêm ' + shortId(email) + '; gửi cho họ ' + (typed.includes('@') ? 'e-mail' : 'tên đăng nhập') + ' và mật khẩu tạm để đăng nhập.';
  }, async () => { await loadUsers(); say($(U), adm.done); focusRow('', 'add'); });
}

function editUser(u) {
  const [roleF, note] = roleSelect(u);
  dialog('Sửa người dùng', shortId(u.email), [field('Tên', h('input', { name: 'ten', maxlength: '100', autocomplete: 'off', value: u.ten || '' })),
    h('p', { class: 'hint adm-hint' }, 'Để trống thì giữ tên cũ.'), roleF, note], 'Lưu',
  async form => {
    const ten = form.elements.ten.value.trim(), role = form.elements.role.disabled ? null : form.elements.role.value;
    const patch = { ten: ten && ten !== (u.ten || '') ? ten : null, role: role && role !== u.role ? role : null };
    if (patch.ten == null && patch.role == null) throw bad('Chưa thay đổi gì.');
    await rpc('nguoi_dung_doi', { p_email: u.email, p_ten: patch.ten, p_role: patch.role, p_active: null });
    adm.done = 'Đã cập nhật ' + shortId(u.email) + '.';
  }, async () => { await loadUsers(); say($(U), adm.done); focusRow(u.email, 'edit'); });
}

async function lockUser(u, btn) {
  const lock = u.active;
  if (!confirm((lock ? 'Khóa ' : 'Mở khóa ') + shortId(u.email) + '?' + (lock ? '\nHọ sẽ không dùng được ứng dụng cho đến khi được mở khóa.' : ''))) return;
  const err = $(U + ' .adm-err');
  err.textContent = '';
  setBusy(true);
  let msg = '';
  try { await rpc('nguoi_dung_doi', { p_email: u.email, p_ten: null, p_role: null, p_active: !lock }); msg = (lock ? 'Đã khóa ' : 'Đã mở khóa ') + shortId(u.email) + '.'; } catch (e) { err.textContent = admErr(e); }
  setBusy(false);
  await loadUsers();
  say($(U), msg);
  focusRow(u.email, 'lock');
}

function resetPw(u) {
  dialog('Đặt lại mật khẩu', shortId(u.email), pwFields([['password', 'Mật khẩu mới (ít nhất ' + MIN_PW + ' ký tự)'], ['password2', 'Nhập lại mật khẩu mới']]), 'Đặt lại',
  async form => {
    checkPw(form.elements.password.value, form.elements.password2.value);
    await callFn({ action: 'dat_lai_mat_khau', email: u.email, password: form.elements.password.value });
    adm.done = 'Đã đặt lại mật khẩu cho ' + shortId(u.email) + '; gửi mật khẩu mới cho họ.';
  }, async () => { say($(U), adm.done); focusRow(u.email, 'pw'); });
}

// ---------- Nhật ký hoạt động ----------
const L = '#panel-nhatky';
const nextDay = iso => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const likeEsc = s => s.replace(/[\\%_]/g, '\\$&');
function buildLog() {
  const p = $(L), sel = (name, label, opts) => field(label, h('select', { name }, opts.map(([v, t]) => h('option', { value: v }, t))));
  const date = (name, label) => h('div', { class: 'adm-date' }, field(label, h('input', { name, type: 'text', inputmode: 'text', placeholder: 'dd/mm/yyyy', autocomplete: 'off', 'aria-describedby': 'adm-fe-' + name })),
    h('p', { class: 'adm-fe error', id: 'adm-fe-' + name }));
  p.replaceChildren(
    adm.role === 'root' && h('p', { class: 'muted adm-help' }, 'Chỉ root thấy và dùng được. Khôi phục từng thao tác; dữ liệu của người khác đang mở sẽ tự cập nhật.'),
    h('form', { class: 'toolbar adm-filters', novalidate: true },
      h('div', { class: 'adm-fbody', id: 'adm-fbody' }, // always shown on a wide window; on a phone a panel opened by "Bộ lọc"
        sel('email', 'Người thực hiện', [['', 'Tất cả']]),
        sel('loai', 'Loại', [['', 'Tất cả'], ['du_lieu', 'Dữ liệu'], ['thao_tac', 'Thao tác']]),
        sel('bang', 'Bảng', [['', 'Tất cả'], ['lenh_sx', 'Lệnh SX'], ['ban_giao', 'Bàn giao'], ['xuat_kho', 'Xuất kho']]),
        date('tu', 'Từ ngày'), date('den', 'Đến ngày'),
        field('Tìm trong mô tả', h('input', { name: 'q', type: 'search', autocomplete: 'off' })),
        h('button', { class: 'btn primary', type: 'submit' }, 'Lọc'),
        h('button', { class: 'btn', type: 'button', 'data-act': 'clear' }, 'Xóa bộ lọc')),
      h('button', { class: 'btn adm-ftoggle', type: 'button', 'data-act': 'ftoggle', 'aria-expanded': 'false', 'aria-controls': 'adm-fbody' }, 'Bộ lọc'),
      h('button', { class: 'btn', type: 'button', 'data-act': 'reload' }, 'Tải lại'),
      h('button', { class: 'btn', type: 'button', 'data-act': 'prune', hidden: true }, 'Dọn nhật ký cũ…'),
      h('div', { class: 'pager' }, h('button', { class: 'btn', type: 'button', 'data-act': 'prev' }, 'Trang trước'),
        h('label', { class: 'pageinfo' }, 'Trang ', h('input', { class: 'pagego', type: 'number', min: '1', value: '1', 'aria-label': 'Đến trang' }), ' / ', h('span', { class: 'pages' }, '1')),
        h('button', { class: 'btn', type: 'button', 'data-act': 'next' }, 'Trang sau'))),
    h('p', { class: 'status', role: 'status' }), h('p', { class: 'adm-ok' }), h('p', { class: 'error adm-err', role: 'alert' }),
    h('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Bảng nhật ký hoạt động' },
      h('table', { class: 'grid adm-log' }, h('thead', null, h('tr', null, ['Thời gian', 'Người', 'Thao tác', 'Nguồn'].map(t => h('th', null, t)), h('th', null, h('span', { class: 'sr-only' }, 'Khôi phục')))), h('tbody'))));
  const f = $('form', p), apply = () => { adm.lg.page = 0; loadLog(); };
  let t;
  f.addEventListener('submit', e => { e.preventDefault(); toggleFilters(false); apply(); });
  f.addEventListener('change', e => {
    if (e.target.classList.contains('pagego')) return; // the pager is in the toolbar, not a filter
    if (e.target.name === 'loai') { const b = f.elements.bang; b.disabled = e.target.value === 'thao_tac'; if (b.disabled) b.value = ''; } // a thao tác has no bảng
    apply();
  });
  f.elements.q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(apply, 350); });
  p.onclick = e => { // assigned, not added: the panel outlives a rebuild
    const b = e.target.closest('button[data-act]'), tr = e.target.closest('tr.adm-row');
    if (b && !adm.busy) {
      const act = b.dataset.act;
      if (act === 'clear') { f.reset(); f.elements.bang.disabled = false; apply(); }
      else if (act === 'ftoggle') toggleFilters();
      else if (act === 'reload') loadLog();
      else if (act === 'prev') { adm.lg.page--; loadLog(); }
      else if (act === 'next') { adm.lg.page++; loadLog(); }
      else if (act === 'prune') prune();
      else if (act === 'restore') restore(Number(b.dataset.aid), b);
    } else if (tr && !b && !(getSelection().toString())) toggleRow(tr);
  };
  const go = $('.pagego', p), goPage = () => {
    const pages = Math.max(1, Math.ceil(adm.lg.count / PAGE)), n = Math.min(pages, Math.max(1, Math.round(Number(go.value)) || 1)) - 1;
    if (n !== adm.lg.page) { adm.lg.page = n; loadLog(); } else go.value = adm.lg.page + 1;
  };
  go.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); goPage(); } });
  go.addEventListener('change', goPage);
  adm.lg.built = true;
}
async function openLog() {
  if (!adm.lg.built) buildLog();
  $('[data-act=prune]', $(L)).hidden = adm.role !== 'root';
  fillPeople();
  await loadLog();
}
async function fillPeople() { // the people in the user list, for the Người thực hiện box
  const g = adm.gen, sel = $(L + ' [name=email]');
  let list;
  try { list = await rpc('nguoi_dung_ds'); } catch { return; } // the log works without the box
  if (g !== adm.gen || !adm.lg.built) return;
  const keep = sel.value;
  sel.replaceChildren(h('option', { value: '' }, 'Tất cả'), ...list.slice().sort((a, b) => a.email < b.email ? -1 : 1).map(u => h('option', { value: u.email }, (u.ten ? u.ten + ' - ' : '') + shortId(u.email))));
  sel.value = keep;
}
// The filter boxes -> { f } or null (a date that cannot be read is flagged at its box).
function toggleFilters(on) { // the phone's filter panel
  const f = $(L + ' form'), b = $('.adm-ftoggle', f);
  on = on == null ? !f.classList.contains('open') : on;
  f.classList.toggle('open', on);
  b.setAttribute('aria-expanded', on);
}
function readFilters() {
  const form = $(L + ' form'), v = n => form.elements[n].value.trim(), f = { email: v('email'), loai: v('loai'), bang: v('bang'), q: v('q') };
  let okAll = true;
  for (const n of ['tu', 'den']) {
    const box = form.elements[n], err = $('#adm-fe-' + n), raw = v(n);
    f[n] = raw ? parseVnDate(raw) : '';
    const wrong = raw && !f[n];
    if (wrong) box.setAttribute('aria-invalid', 'true'); else box.removeAttribute('aria-invalid');
    err.textContent = wrong ? 'Không đọc được ngày. Nhập dd/mm/yyyy.' : '';
    if (wrong) okAll = false;
  }
  if (okAll && f.tu && f.den && f.tu > f.den) { $('#adm-fe-den').textContent = 'Đến ngày phải sau hoặc bằng Từ ngày.'; $(L + ' [name=den]').setAttribute('aria-invalid', 'true'); okAll = false; }
  return okAll ? f : null;
}
async function loadLog() {
  const lg = adm.lg, n = ++lg.req, g = adm.gen, p = $(L), st = $('.status', p), f = readFilters();
  if (!f) { toggleFilters(true); st.className = 'status error'; st.textContent = 'Sửa các ô ngày chưa đọc được rồi bấm Lọc.'; refit(); return; }
  const used = ['email', 'loai', 'bang', 'tu', 'den', 'q'].filter(k => f[k]).length;
  $('.adm-ftoggle', p).textContent = used ? 'Bộ lọc (' + used + ')' : 'Bộ lọc';
  st.className = 'status';
  st.textContent = 'Đang tải…';
  let q = db.from('v_nhat_ky').select('*', { count: 'exact' });
  if (f.email) q = q.eq('email', f.email);
  if (f.loai) q = q.eq('loai_nguon', f.loai);
  if (f.bang) q = q.eq('bang', f.bang);
  if (f.tu) q = q.gte('at', f.tu + 'T00:00:00+07:00'); // days are Vietnam days
  if (f.den) q = q.lt('at', nextDay(f.den) + 'T00:00:00+07:00');
  if (f.q) q = q.ilike('mo_ta', '%' + likeEsc(f.q) + '%');
  let res;
  try { res = await q.order('at', { ascending: false }).order('id', { ascending: false }).range(lg.page * PAGE, lg.page * PAGE + PAGE - 1); } catch (e) { res = { error: e }; }
  if (n !== lg.req || g !== adm.gen) return;
  const { data, error, count } = res;
  if (!error && lg.page > 0 && !data.length) { lg.page = Math.max(0, Math.ceil((count || 0) / PAGE) - 1); return loadLog(); } // past the end (after a clean-up)
  if (error) {
    st.className = 'status error'; st.textContent = admErr(error);
    if (!$('tbody tr', p)) $('tbody', p).replaceChildren(h('tr', null, h('td', { class: 'empty', colspan: '5' }, 'Không tải được nhật ký.')));
    return;
  }
  lg.rows = data; lg.count = count || 0;
  const filtered = f.email || f.loai || f.bang || f.tu || f.den || f.q, undone = undoneFn(data);
  $('tbody', p).replaceChildren(...(data.length ? data.map((r, i) => h('tr', { class: 'adm-row', 'data-i': i },
    h('td', null, h('button', { class: 'adm-exp', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'adm-d-' + i }, vnTime(r.at))),
    h('td', { title: shortId(r.email) || '' }, r.ten || shortId(r.email) || ''),
    h('td', { class: 'adm-mota' }, r.mo_ta || ''),
    h('td', null, h('span', { class: 'adm-tag adm-src adm-src-' + r.nguon }, SRC_NAME[r.nguon] || r.nguon || '')),
    h('td', { class: 'adm-kp' }, kpCell(r, undone)))) :
    [h('tr', null, h('td', { class: 'empty', colspan: '5' }, filtered ? 'Không có dòng nào khớp bộ lọc.' : 'Chưa có hoạt động nào.'))]));
  st.textContent = lg.count.toLocaleString('vi-VN') + ' dòng, mới nhất ở trên.';
  const pages = Math.max(1, Math.ceil(lg.count / PAGE));
  $('.pagego', p).value = lg.page + 1; $('.pagego', p).max = pages; $('.pages', p).textContent = pages;
  $('[data-act=prev]', p).disabled = lg.page <= 0; $('[data-act=next]', p).disabled = lg.page >= pages - 1;
  refit();
}
// ---------- Khôi phục: undo ONE logged data operation (root only; the database checks the role again) ----------
// Audit numbers that are undone, from the "khôi phục" entries on the loaded page (newest first: the first entry of a number is its latest)
// plus what this session undid. An entry X is undone when its undo Y (chi_tiet.audit_moi) is not itself undone: the chain length is odd.
// Limit: an undo entry that sits on another page is not seen here; the server still refuses (KP002) and the dialog says so.
function undoneFn(rows) {
  const k = new Map();
  for (const r of rows) {
    const c = r.loai_nguon === 'thao_tac' && r.hanh_dong === 'khoi_phuc' && r.chi_tiet, a = c && Number(c.audit_id);
    if (a && !k.has(a)) k.set(a, Number(c.audit_moi) || 0);
  }
  return id => { let cur = id, n = 0; while (k.has(cur) && n < 50) { cur = k.get(cur); n++; } return n % 2 === 1 || adm.lg.done.has(id); };
}
function kpCell(r, undone) { // the button, the "Đã khôi phục" badge, or nothing
  const m = /^d(\d+)$/.exec(r.id || '');
  if (adm.role !== 'root' || !m || r.loai_nguon !== 'du_lieu' || !BANG[r.bang] || !KP_OPS.includes(r.hanh_dong)) return null;
  const n = Number(m[1]);
  if (undone(n)) return h('span', { class: 'adm-tag adm-undone', 'data-aid-badge': n }, 'Đã khôi phục');
  const pxk = r.chi_tiet && typeof r.chi_tiet.so_pxk === 'string' ? ', Số PXK ' + r.chi_tiet.so_pxk : '';
  return h('button', { class: 'btn sm', type: 'button', 'data-act': 'restore', 'data-aid': n, 'aria-label': 'Khôi phục: ' + (r.mo_ta || '') + pxk }, 'Khôi phục');
}
async function restore(id, btn) {
  if (adm.role !== 'root' || !(id > 0) || adm.busy) return;
  const err = $(L + ' .adm-err'), g = adm.gen;
  err.textContent = '';
  setBusy(true);
  let d, x;
  try { d = await rpcT('khoi_phuc_xem', { p_audit_id: id }, 'Máy chủ không trả lời sau 30 giây. Kiểm tra mạng rồi thử lại.'); } catch (e) { x = e; }
  if (g !== adm.gen) return; // signed out meanwhile: logout already reset everything
  setBusy(false);
  if (x) { err.textContent = admErr(x); focusEl(btn); return; }
  restoreDialog(id, d || {});
}
const KP_INTRO = { sua: 'Các giá trị dưới đây sẽ được sửa lại như trước khi bị sửa.', xoa: 'Dòng này đã bị xóa. Khôi phục sẽ thêm lại đúng dòng này, với mã cũ của nó.', them: 'Dòng này đã được thêm vào. Khôi phục sẽ xóa dòng này.' };
function restoreDialog(id, d) {
  const xd = Array.isArray(d.xung_dot) ? d.xung_dot : [], hard = xd.some(x => x && x.cung), soft = xd.length > 0 && !hard;
  const val = v => v == null ? '∅' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  const cols = Array.isArray(d.khac) ? d.khac : [];
  const dl = f => h('dl', null, cols.map(k => h('div', null, h('dt', null, k), h('dd', null, f(k)))));
  const row = d.hanh_dong === 'xoa' ? d.sau : d.truoc; // the row that will be added back / removed
  const list = d.hanh_dong === 'sua'
    ? h('div', { class: 'adm-kp-chg' }, h('p', { class: 'muted' }, 'Cột: hiện tại → sau khi khôi phục'), dl(k => val(d.truoc && d.truoc[k]) + ' → ' + val(d.sau && d.sau[k])))
    : h('div', { class: 'adm-kp-chg' }, h('p', { class: 'muted' }, d.hanh_dong === 'xoa' ? 'Dòng sẽ được thêm lại:' : 'Dòng sẽ bị xóa (như hiện tại):'), dl(k => val(row && row[k])));
  const who = ['Sổ ' + (SO[d.loai] || d.loai || '?'), BANG[d.bang] || d.bang, d.ma_stt && 'Mã STT ' + d.ma_stt, d.so_pxk && 'Số PXK ' + d.so_pxk].filter(Boolean).join(' · ');
  const box = h('div', { class: 'adm-kp-xd', role: 'alert' }, h('p', null, hard ? 'Không khôi phục được:' : 'Điều cần biết trước khi khôi phục:'), h('ul', null, xd.map(x => h('li', null, (x && x.mo_ta) || ''))));
  const form = dialog('Khôi phục thao tác', who, [h('p', null, KP_INTRO[d.hanh_dong] || ''), list, xd.length ? box : null,
    soft && h('label', { class: 'chk' }, h('input', { type: 'checkbox', name: 'ep' }), 'Ghi đè dù dữ liệu đã bị sửa sau đó')].filter(Boolean), 'Khôi phục',
  async f => {
    const ep = !!(f.elements.ep && f.elements.ep.checked);
    if (hard) throw bad('Không khôi phục được vì có xung đột không thể ghi đè.');
    if (soft && !ep) throw bad('Dữ liệu đã bị sửa sau đó. Chọn ô "Ghi đè" nếu vẫn muốn khôi phục.');
    let r;
    try { r = await rpcT('khoi_phuc_thao_tac', { p_audit_id: id, p_ep: ep }, 'Máy chủ không trả lời sau 30 giây. Có thể thao tác đã được thực hiện: xem nhật ký trước khi thử lại.'); } catch (e) { throw bad(kpErr(e)); }
    const lg = adm.lg; // for the badge: this session's undos (the undo of an undo frees the first entry again)
    lg.done.add(id);
    if (lg.moi.has(id)) lg.done.delete(lg.moi.get(id));
    if (r && r.audit_moi) lg.moi.set(Number(r.audit_moi), id);
    adm.done = 'Đã khôi phục';
  }, async () => { adm.lg.page = 0; await loadLog(); say($(L), adm.done); focusEl($(L + ' .adm-exp')); });
  const sub = $('[type=submit]', form);
  sub.disabled = hard || soft; // nothing to confirm yet: a conflict that cannot be overridden, or an override not asked for
  if (soft) $('[name=ep]', form).addEventListener('change', e => { sub.disabled = !e.target.checked; });
  focusEl($('[data-close]', form)); // the safe button first
}

// chi_tiet -> [key, text] pairs. {tu, den} (an update) reads "tu → den"; nested objects get dotted keys; arrays are JSON.
function flat(v, pre, out, depth = 0) {
  const txt = x => x == null ? '∅' : typeof x === 'object' ? JSON.stringify(x) : String(x);
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const ks = Object.keys(v);
    if (pre && ks.length && ks.every(k => k === 'tu' || k === 'den') && 'den' in v) out.push([pre, txt(v.tu) + ' → ' + txt(v.den)]);
    else if (depth > 4) out.push([pre, JSON.stringify(v)]);
    else for (const k of ks) flat(v[k], pre ? pre + '.' + k : k, out, depth + 1);
  } else out.push([pre, txt(v)]);
  return out;
}
function toggleRow(tr) {
  const b = $('.adm-exp', tr), open = b.getAttribute('aria-expanded') === 'true', next = tr.nextElementSibling;
  if (open) { if (next && next.classList.contains('adm-detail')) next.remove(); b.setAttribute('aria-expanded', 'false'); return; }
  const r = adm.lg.rows[tr.dataset.i], pairs = r.chi_tiet == null ? [] : flat(r.chi_tiet, '', []);
  tr.after(h('tr', { class: 'adm-detail', id: 'adm-d-' + tr.dataset.i }, h('td', { colspan: '5' },
    h('p', { class: 'muted adm-meta' }, [shortId(r.email), r.hanh_dong, r.bang].filter(Boolean).join(' · ')),
    pairs.length ? h('dl', null, pairs.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v)))) : h('p', { class: 'muted' }, 'Không có chi tiết thêm.'))));
  b.setAttribute('aria-expanded', 'true');
  refit();
}
function prune() {
  dialog('Dọn nhật ký cũ', 'Xóa các dòng nhật ký (cả thao tác và dữ liệu) cũ hơn số tháng giữ lại. Giữ ít nhất 3 tháng.', [
    field('Giữ lại bao nhiêu tháng gần nhất', h('input', { name: 'months', type: 'text', inputmode: 'numeric', value: '12', autocomplete: 'off' }))], 'Dọn nhật ký',
  async form => {
    const raw = form.elements.months.value.trim(), months = /^\d+$/.test(raw) ? Number(raw) : NaN;
    if (!(months >= 3)) throw bad(Number.isNaN(months) ? 'Nhập số tháng (một số nguyên).' : 'Phải giữ nhật ký ít nhất 3 tháng.');
    if (!confirm('Xóa vĩnh viễn nhật ký cũ hơn ' + months + ' tháng?\nKhông thể hoàn tác.')) throw bad('Chưa xóa gì.');
    const r = (await rpc('nhat_ky_don', { p_giu_thang: months })) || {};
    adm.done = 'Đã xóa ' + (r.nhat_ky || 0) + ' dòng thao tác và ' + (r.audit_log || 0) + ' dòng dữ liệu cũ hơn ' + vnDate(r.cutoff) + '.';
  }, async () => { adm.lg.page = 0; await loadLog(); say($(L), adm.done); focusEl($(L + ' [data-act=prune]')); });
}

// ---------- screens ----------
function onTab(tab) {
  if (!SCREEN_ROLES[tab]) return;
  if (!can(tab)) { if (adm.role) $('#panel-' + tab).replaceChildren(h('p', { class: 'error' }, 'Không đủ quyền.')); return; } // role not known yet: loadRole opens it
  (tab === 'nguoidung' ? openUsers : openLog)();
}
HOOKS.tab.push(onTab);
})();
