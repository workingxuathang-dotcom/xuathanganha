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
  runHooks('login', session);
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
  runHooks('tab', tab);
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
  quanTri: '<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/>', // shield
  nguoidung: '<circle cx="9" cy="8" r="3"/><path d="M3 19c.5-3.3 3-5 6-5s5.5 1.7 6 5M16 5.5a3 3 0 0 1 0 5.5M18 14.3c1.6.6 2.7 2.2 3 4.7"/>',
  nhatky: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h7"/>',
  mini: '<path d="M14 6l-6 6 6 6"/>'
};
const MODULES = [
  { id: 'cauKien', label: 'Cấu kiện', groups: [
    { label: 'Dữ liệu', items: [{ tab: 'lsx', label: 'Lệnh SX' }, { tab: 'bg', label: 'Bàn giao' }, { tab: 'xk', label: 'Xuất kho' }] },
    { label: 'In', items: [{ tab: 'phieu', label: 'In phiếu XK' }, { tab: 'bangke', label: 'In bảng kê' }] },
    { items: [{ tab: 'baocao', label: 'Báo cáo' }] }] }, // no heading: a separator (a "Báo cáo" heading over "Báo cáo" says nothing)
  // Admin screens: hidden until admin.js learns the caller's role (it un-hides [data-roles] entries the role is in)
  { id: 'quanTri', label: 'Quản trị', roles: ['root', 'admin'], groups: [{ items: [{ tab: 'nguoidung', label: 'Người dùng' }, { tab: 'nhatky', label: 'Nhật ký hoạt động' }] }] },
  { id: 'thepCat', label: 'Thép cắt', soon: true }
];
const svg = k => '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[k] + '</svg>';
const NAV = {}; // tab -> { mod, label }, for the breadcrumb

function setupNav() {
  const nav = $('.side-nav'), body = document.body, mini = $('#side-mini');
  nav.innerHTML = MODULES.map(m => m.soon
    ? '<div class="mod soon"><button class="mod-name" type="button" aria-disabled="true" title="Kho ' + m.label + ': sắp có, chưa dùng được">' + svg(m.id) +
      '<span class="lbl">' + m.label + '</span><span class="badge">Sắp có</span></button></div>'
    : '<div class="mod"' + (m.roles ? ' data-roles="' + m.roles.join(',') + '" hidden' : '') + '><p class="mod-name" title="' + m.label + '">' + svg(m.id) + '<span class="lbl">' + m.label + '</span></p>' + m.groups.map(g =>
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
  if (open) ($('.nav-item[aria-current=page]') || $('.nav-item')).focus();
  else if (btn.offsetParent) btn.focus(); // ☰ is hidden once the window is wide again
}

boot();
