'use strict';
// Kho TP-BTP: start-up, login, the page wiring and the sidebar. Loaded last: boot() runs when this file ends (see index.html).

// ---------- boot / auth ----------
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
  const was = state.user;
  state.user = null;
  if (was) runHooks('logout');
  $('#app').hidden = true;
  $('#login').hidden = false;
  window.LoginFx && LoginFx.start();
  $('#login-form [name=email]').focus();
}

function showApp(session) {
  $('#user-email').textContent = shortId(session.user.email || '');
  $('#login').hidden = true;
  window.LoginFx && LoginFx.onSuccess();
  if (state.user === session.user.id) return; // token refresh etc.
  const same = state.lastUser === session.user.id; // logged in again after the session expired: keep typed rows
  state.user = state.lastUser = session.user.id;
  $('#app').hidden = false;
  if (!same) bcStale(); // another user: don't show the previous user's report
  setLoai(state.loai, same);
  runHooks('login', session);
}

// ---------- UI wiring ----------
function setupUi() {
  $('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, err = $('.error', f), btn = $('button', f);
    err.textContent = '';
    btn.disabled = true;
    window.LoginFx && LoginFx.onSubmit();
    const { error } = await db.auth.signInWithPassword({ email: loginEmail(f.email.value), password: f.password.value });
    btn.disabled = false;
    if (error) { err.textContent = viErr(error); window.LoginFx && LoginFx.onError(); }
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
  runHooks('loai', loai);
}

const PAGE_CSS = {
  phieu: '@page { size: A4 landscape; margin: 1.3cm 0.6cm 1cm; }',
  bangke: '@page { size: A4 landscape; margin: 1.3cm 0.6cm 1cm; }'
};
// Each screen has its own address (#/bao-cao): F5 keeps the screen, Back works, the link can be saved. A hash, so file:// works too.
const SLUG = { lsx: 'lenh-sx', bg: 'ban-giao', xk: 'xuat-kho', phieu: 'in-phieu', bangke: 'in-bang-ke', baocao: 'bao-cao',
  luongcv: 'luong-cong-viec', huongdan: 'huong-dan', nguoidung: 'nguoi-dung', nhatky: 'nhat-ky' };
const tabFromHash = () => Object.keys(SLUG).find(t => location.hash === '#/' + SLUG[t]);
addEventListener('hashchange', () => { const t = tabFromHash(); if (t && state.user && t !== state.tab) showTab(t); });
function showTab(tab) {
  state.tab = tab;
  if (state.user && location.hash !== '#/' + SLUG[tab]) history[tabFromHash() ? 'pushState' : 'replaceState'](null, '', '#/' + SLUG[tab]);
  const ln = LINES.find(l => l.id === state.line), ph = !!NAV[tab].line && !ln.ready; // a line without data yet: the shared placeholder instead of the screen
  $$('.nav-item').forEach(t => { if (t.dataset.tab === tab) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });
  $$('.panel').forEach(p => { p.hidden = p.id !== 'panel-' + (ph ? 'tc' : tab); });
  document.body.classList.toggle('line-ph', ph);
  $('#crumb').innerHTML = '<span class="m">' + (NAV[tab].mod || ln.label) + '</span><span aria-hidden="true"> › </span><b>' + NAV[tab].label + '</b>';
  if (ph) $('#tc-note').textContent = 'Màn hình "' + NAV[tab].label + '" của ' + ln.label + ' sẽ có các cột và thao tác giống Cấu kiện. Dữ liệu chưa được tạo nên chưa xem hay nhập được. Để làm việc, chọn Cấu kiện.';
  $('#page-style').textContent = PAGE_CSS[tab] || '';
  if (NAV[tab].roles) setAdm(true); // an admin screen opened from elsewhere: its card opens (not remembered)
  bcColour();
  if (!ph && VIEWS[tab] && state.lists[tab].stale) loadList(tab);
  if (!ph && tab === 'baocao' && bc.stale) loadBc();
  fitTable();
  runHooks('tab', tab);
}

// The screen's scroll box (a list table, the dashboard, a print preview) is sized to the window, so the page itself never scrolls.
function fitTable() {
  const w = $$('.panel:not([hidden]) :is(.table-wrap:not(.dash .table-wrap), .dash, .sheet-wrap, .flow-wrap)').find(e => e.offsetParent);
  if (w) w.style.maxHeight = Math.max(0, innerHeight - w.getBoundingClientRect().top - 16) + 'px'; // CSS min-height is the floor
}
addEventListener('resize', fitTable);

// ---------- navigation: the left sidebar, built from LINES and MODULES ----------
// A nav of buttons, the current screen marked aria-current="page". A product line (Cấu kiện, Thép cắt) is one row of data in
// LINES; the switcher at the top of the sidebar sets state.line and the same menu (the first MODULES entry) serves every line.
// Today only 'ck' has data: a line with ready:false shows the shared placeholder panel (#panel-tc). When Thép cắt's tables exist,
// set ready:true and let lists.js / entry.js read state.line (runHooks('line', id) tells them when it changes).
HOOKS.line = HOOKS.line || [];
const ICON = { // 24 x 24 line icons in currentColor
  cauKien: '<path d="M5 5h14M5 19h14M12 5v14"/>', // an I-beam
  thepCat: '<circle cx="6" cy="7" r="2.5"/><circle cx="6" cy="17" r="2.5"/><path d="M8.2 8.4 20 17M8.2 15.6 20 7"/>', // scissors
  lsx: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3.5h6M9 10h6M9 14h6M9 18h3"/>',
  bg: '<path d="M4 9h14l-3.5-3.5M20 15H6l3.5 3.5"/>',
  xk: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>',
  phieu: '<path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2"/><path d="M7 14h10v6H7z"/>',
  bangke: '<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M4 9h16M4 14h16M10 9v11"/>',
  baocao: '<path d="M4 20h16M7 16v-5M12 16V6M17 16v-8"/>',
  luongcv: '<rect x="3" y="4" width="7" height="5" rx="1"/><rect x="14" y="15" width="7" height="5" rx="1"/><path d="M6.5 9v3h11v3"/>', // a flow: box, step, box
  huongdan: '<circle cx="12" cy="12" r="9"/><path d="M9.4 9.4a2.7 2.7 0 0 1 5.2.9c0 1.8-2.6 2.2-2.6 4M12 17.4h.01"/>', // a question mark in a circle
  quanTri: '<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/>', // shield
  nguoidung: '<circle cx="9" cy="8" r="3"/><path d="M3 19c.5-3.3 3-5 6-5s5.5 1.7 6 5M16 5.5a3 3 0 0 1 0 5.5M18 14.3c1.6.6 2.7 2.2 3 4.7"/>',
  nhatky: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h7"/>',
  chev: '<path d="M6 9l6 6 6-6"/>',
  mini: '<path d="M14 6l-6 6 6 6"/>'
};
const LINES = [ // loai: the sổ tabs of the line (Thép cắt's are not decided: the same three until its data says otherwise)
  { id: 'ck', label: 'Cấu kiện', icon: 'cauKien', loai: ['XCT', 'DC', 'GCN'], ready: true },
  { id: 'tc', label: 'Thép cắt', icon: 'thepCat', loai: ['XCT', 'DC', 'GCN'], ready: false }
];
const MODULES = [
  { id: 'menu', line: true, groups: [{ items: [{ tab: 'lsx', label: 'Lệnh SX' }, { tab: 'bg', label: 'Bàn giao' }, { tab: 'xk', label: 'Xuất kho' },
    // hidden: registered (print.js opens them) but not in the menu; they are opened from icons in the Xuất kho table. Not part of a line.
    { tab: 'phieu', label: 'In phiếu XK', hidden: true, mod: 'Cấu kiện', line: false }, { tab: 'bangke', label: 'In bảng kê', hidden: true, mod: 'Cấu kiện', line: false },
    { tab: 'baocao', label: 'Báo cáo' },
    // a static page (the work-flow diagram): no data, so no line placeholder (line: false) and the breadcrumb names the current line
    { tab: 'luongcv', label: 'Luồng công việc', line: false },
    // the user guide: also a static page, last of the main menu
    { tab: 'huongdan', label: 'Hướng dẫn sử dụng', line: false }] }] },
  // Admin screens: a collapsible card, hidden until admin.js learns the caller's role (it un-hides [data-roles] entries the role is in)
  { id: 'quanTri', label: 'Quản trị', roles: ['root', 'admin'], groups: [{ items: [{ tab: 'nguoidung', label: 'Người dùng' }, { tab: 'nhatky', label: 'Nhật ký hoạt động', roles: ADM_ROLES.nhatky }] }] } // the log: root only (ADM_ROLES is set in admin.js)
];
const svg = (k, c) => '<svg viewBox="0 0 24 24"' + (c ? ' class="' + c + '"' : '') + ' aria-hidden="true">' + ICON[k] + '</svg>';
const NAV = {}; // tab -> { mod, label, line, roles }, for the breadcrumb and the placeholder
// The line is remembered for this browser tab's session only (a reload keeps it); a fresh login always starts on Cấu kiện so nobody
// enters Thép cắt data by habit (the logout hook below clears it).
localStorage.removeItem('line'); // an earlier version kept it for good
state.line = LINES.some(l => l.id === sessionStorage.getItem('line')) ? sessionStorage.getItem('line') : 'ck';
HOOKS.logout.push(() => { sessionStorage.removeItem('line'); setLine('ck'); });

// Switch the product line (remembered). The screen stays the same tab; hooks hear about a real change.
function setLine(id) {
  if (!LINES.some(l => l.id === id)) id = 'ck';
  const changed = state.line !== id;
  state.line = id;
  sessionStorage.setItem('line', id);
  document.body.dataset.line = id; // CSS: the line's colours; --line-name is its name, e.g. content: var(--line-name)
  document.body.style.setProperty('--line-name', JSON.stringify(LINES.find(l => l.id === id).label));
  $$('.line-opt').forEach(b => { const on = b.dataset.line === id; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; });
  if (changed) { showTab(state.tab); runHooks('line', id); }
}
// What would be lost by leaving the current line: the add rows with something typed, an open Sửa dialog. Global on purpose: code that
// owns the data (entry.js, a future Thép cắt screen) may replace it. Only asked of a line that has data (ready).
function lineUnsaved() { return { rows: $$('tr.addrow').filter(t => t.dataset.dirty).length, dialog: $('#dlg').open }; }
// A switch asked for by the user: confirm first when work would be left behind. Default focus is "Ở lại".
function requestLine(id) {
  const from = LINES.find(l => l.id === state.line), to = LINES.find(l => l.id === id), d = $('#line-dlg');
  const u = to && to !== from && from.ready ? lineUnsaved() : { rows: 0, dialog: false };
  if (!u.rows && !u.dialog) return setLine(id);
  if (d.open) return;
  $('#line-dlg-m').textContent = [u.rows && 'Còn ' + u.rows + ' dòng chưa lưu ở ' + from.label + '.', u.dialog && 'Đang mở hộp Sửa chưa lưu ở ' + from.label + '.', 'Chuyển sang ' + to.label + '?'].filter(Boolean).join(' ');
  d.returnValue = '';
  d.onclose = () => { if (d.returnValue === 'go') setLine(id); $('.line-opt[aria-checked=true]').focus(); }; // Esc = stay
  d.showModal();
}
// Open / close the Quản trị card (keep: remember the choice)
function setAdm(on, keep) {
  const t = $('.mod-toggle'), b = $('.adm-body');
  if (!t) return;
  t.setAttribute('aria-expanded', on);
  b.inert = !on;
  if (keep) localStorage.setItem('adm', on ? '1' : '');
}
const navList = () => $$('.side-nav .nav-item, .side-nav .mod-toggle').filter(e => e.offsetParent && !e.closest('[inert]'));

function setupNav() {
  state.tab = tabFromHash() || state.tab; // opened or reloaded on a screen's address
  const nav = $('.side-nav'), body = document.body, mini = $('#side-mini'), sw = $('#linesw');
  sw.innerHTML = LINES.map(l => '<button class="line-opt" type="button" role="radio" data-line="' + l.id + '" aria-label="' + l.label + '" title="' + l.label + '">' +
    svg(l.icon) + '<span class="lbl">' + l.label + '</span></button>').join('');
  sw.addEventListener('click', e => { const b = e.target.closest('.line-opt'); if (b) requestLine(b.dataset.line); });
  sw.addEventListener('keydown', e => { // a radio group: arrows (and Home / End) move and choose; Tab leaves
    const bs = $$('.line-opt', sw), i = bs.indexOf(document.activeElement);
    const j = i < 0 ? null : { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: bs.length - 1 }[e.key];
    if (j == null) return;
    e.preventDefault();
    const b = bs[(j + bs.length) % bs.length];
    b.focus();
    requestLine(b.dataset.line);
  });
  $('#tc-back').addEventListener('click', () => { requestLine('ck'); $('.line-opt[aria-checked=true]').focus(); });
  nav.innerHTML = MODULES.map(m => {
    const groups = m.groups.map(g =>
      (g.label ? '<p class="grp" id="grp-' + g.items[0].tab + '">' + g.label + '</p><ul aria-labelledby="grp-' + g.items[0].tab + '">' : '<ul>') +
      g.items.map(it => {
        NAV[it.tab] = { mod: it.mod || m.label, label: it.label, line: it.line == null ? m.line : it.line, roles: it.roles || m.roles };
        return '<li' + (it.hidden ? ' hidden data-hidden' : it.roles ? ' hidden data-roles="' + it.roles.join(',') + '"' : '') + '><button class="nav-item" type="button" id="tab-' + it.tab + '" data-tab="' + it.tab + '" aria-controls="panel-' + it.tab + '" title="' + it.label + '">' +
          svg(it.tab) + '<span class="lbl">' + it.label + '</span></button></li>';
      }).join('') + '</ul>').join('');
    if (m.roles) return '<div class="mod adm" data-roles="' + m.roles.join(',') + '" hidden><button class="mod-name mod-toggle" type="button" aria-expanded="false" aria-controls="adm-body" title="' + m.label + '">' +
      svg(m.id) + '<span class="lbl">' + m.label + '</span>' + svg('chev', 'chev') + '</button><div class="adm-body" id="adm-body" inert><div class="adm-in">' + groups + '</div></div></div>';
    return '<div class="mod">' + groups + '</div>';
  }).join('');
  setLine(state.line);
  setAdm(localStorage.getItem('adm') === '1');
  nav.addEventListener('click', e => {
    const b = e.target.closest('.nav-item'), t = e.target.closest('.mod-toggle');
    if (b) { showTab(b.dataset.tab); drawer(false); }
    else if (t) setAdm(t.getAttribute('aria-expanded') !== 'true', true);
  });
  nav.addEventListener('keydown', e => { // Up / Down / Home / End move between the entries; Tab works as usual, Enter / Space open
    const list = navList(), i = list.indexOf(document.activeElement);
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
  // A round avatar with the initial of the signed-in e-mail (decoration: the e-mail itself stays in the page)
  const em = $('#user-email'), av = document.createElement('span');
  av.className = 'avatar'; av.setAttribute('aria-hidden', 'true');
  em.before(av);
  const initial = () => { av.textContent = (em.textContent.trim()[0] || '').toUpperCase(); em.parentElement.title = em.textContent; };
  new MutationObserver(initial).observe(em, { childList: true, characterData: true, subtree: true });
  initial();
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
  if (open) { const l = navList(); (l.find(e => e.matches('[aria-current=page]')) || l[0]).focus(); }
  else if (btn.offsetParent) btn.focus(); // ☰ is hidden once the window is wide again
}

boot();
