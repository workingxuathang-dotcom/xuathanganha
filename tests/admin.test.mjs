// Admin: role gating, activity reporting, Người dùng (user management) and Nhật ký hoạt động (activity log).
import { openApp, ok, done, sleep } from './cdp.mjs';

// ---------- the fake server, runs in the page (stringified) ----------
function fakeInPage() {
  const clone = v => v === undefined ? v : JSON.parse(JSON.stringify(v));
  const U = (email, ten, role, active = true, by = 'bao@x.vn', at = '2026-11-05T03:00:00+00:00') => ({ email, ten, role, active, created_at: at, created_by: by });
  window.BASE_USERS = [
    U('zed@x.vn', 'Zed', 'user'),
    U('bao@x.vn', 'Bảo', 'root', true, 'seed 010', '2026-01-02T03:00:00+00:00'),
    U('ad@x.vn', 'Quản trị', 'admin', true, 'seed 010', '2026-01-02T03:00:00+00:00'),
    U('amy@x.vn', '<img src=x onerror="window.__xss=1">', 'user', false),
    U('root2@x.vn', 'Root Hai', 'root'),
    U('ann@x.vn', null, 'user'),
  ];
  window.USERS = clone(BASE_USERS);
  const T0 = Date.parse('2026-12-14T09:00:00+07:00');
  window.LOGS = Array.from({ length: 120 }, (_, i) => ({
    id: (i % 2 ? 't' : 'd') + (900 - i), at: new Date(T0 - i * 3600e3).toISOString(), email: i % 4 ? 'bao@x.vn' : 'zed@x.vn',
    ten: i % 4 ? 'Bảo' : null, loai_nguon: i % 2 ? 'thao_tac' : 'du_lieu', hanh_dong: i % 2 ? 'in_phieu' : 'UPDATE', bang: i % 2 ? null : 'lenh_sx',
    row_id: i % 2 ? null : 100 + i, mo_ta: i % 2 ? 'In phiếu PXK-' + i : 'Sửa Lệnh SX T0' + i + ': so_luong 12 → 10',
    chi_tiet: i % 2 ? { loai: 'GCN' } : { so_luong: { tu: 12, den: 10 }, ghi_chu: { tu: null, den: 'đã sửa' } }, nguon: i % 10 === 0 ? 'import' : i % 7 === 0 ? 'sql' : 'app',
  }));
  LOGS[0].mo_ta = '<img src=x onerror="window.__xss=2">';
  LOGS[0].ten = '<b id=boldname>Tên</b>';
  LOGS[0].chi_tiet = { doi_tuong: '<img src=x onerror="window.__xss=3">', cu: { role: 'user', active: true }, moi: { role: 'admin', active: true }, ds: [1, 2] };
  LOGS[1].chi_tiet = null;
  window.rpcs = []; window.fnCalls = []; window.events = []; window.signOuts = []; window.logQ = [];
  Object.assign(cfg, { role: 'root', logs: 'normal' });

  window.handle = q => {
    if (q.t.startsWith('rpc:')) {
      const f = q.t.slice(4), a = q.args || {};
      rpcs.push({ f, a: clone(q.args) });
      if (f === 'vai_tro_cua_toi') return cfg.roleErr ? { data: null, error: { message: 'TypeError: Failed to fetch' } } : { data: cfg.role, error: null };
      if (f === 'nguoi_dung_ds') return cfg.dsErr ? { data: null, error: cfg.dsErr } : { data: clone(q.snap || USERS), error: null };
      if (f === 'nguoi_dung_doi') {
        if (cfg.doiErr) return { data: null, error: cfg.doiErr };
        const u = USERS.find(x => x.email === a.p_email);
        if (u) { if (a.p_ten) u.ten = a.p_ten; if (a.p_role) u.role = a.p_role; if (a.p_active != null) u.active = a.p_active; }
        return { data: clone(u), error: null };
      }
      if (f === 'ghi_nhat_ky') return cfg.ghiErr ? { data: null, error: cfg.ghiErr } : { data: null, error: null };
      if (f === 'nhat_ky_don') return cfg.donErr ? { data: null, error: cfg.donErr } : { data: { giu_thang: a.p_giu_thang, cutoff: '2026-06-14', nhat_ky: 7, audit_log: 40 }, error: null };
      return { data: null, error: { message: 'unknown rpc ' + f } };
    }
    if (q.t === 'v_nhat_ky') {
      logQ.push(clone(q.ops));
      if (cfg.logs === 'error') return { data: null, error: { code: '42501', message: 'permission denied for view v_nhat_ky' }, count: null };
      const all = cfg.logs === 'empty' ? [] : q.snap || LOGS, r = q.ops.find(o => o[0] === 'range');
      return { data: clone(all.slice(r[1], r[2] + 1)), error: null, count: all.length };
    }
    return { data: [{ id: 1, loai: 'GCN', ma_stt: 'T0001', ten_mat_hang: 'Bản mã' }, { id: 2, loai: 'GCN', ma_stt: 'T0002', ten_mat_hang: 'Bản mã' }], error: null, count: 2 };
  };

  const W = window.db, origRpc = W.rpc; // bare `db` is core.js's own variable, still null here
  W.rpc = (f, a, o) => { events.push('rpc:' + f + (f === 'ghi_nhat_ky' ? ':' + a.p_hanh_dong : '')); return origRpc(f, a, o); };
  W.auth.signOut = async o => { events.push('signOut'); signOuts.push(clone(o)); setTimeout(() => showLogin(), 0); return { error: null }; };
  W.functions = {
    invoke: async (name, o) => {
      __inflight++;
      try {
        fnCalls.push({ name, body: clone(o && o.body) }); events.push('fn:' + name);
        if (cfg.fnDelay) await new Promise(r => setTimeout(r, cfg.fnDelay));
        if (cfg.fnErr) { // what supabase-js gives for a non-2xx answer
          const e = new Error('Edge Function returned a non-2xx status code'); e.name = 'FunctionsHttpError';
          e.context = new Response(JSON.stringify({ error: cfg.fnErr }), { status: 400 });
          return { data: null, error: e };
        }
        if (cfg.fnNet) { const e = new Error('Failed to send a request to the Edge Function'); e.name = 'FunctionsFetchError'; e.context = new TypeError('x'); return { data: null, error: e }; }
        if (o.body.action === 'tao') USERS.push(U(o.body.email, o.body.ten || null, o.body.role, true, 'bao@x.vn', '2026-12-14T02:00:00+00:00'));
        return { data: { ok: true }, error: null };
      } finally { __inflight--; }
    }
  };
  window.__confirm = window.confirm;
  window.reset = () => { USERS = clone(BASE_USERS); rpcs.length = fnCalls.length = events.length = signOuts.length = logQ.length = 0; };
}

const app = await openApp({ fake: `(${fakeInPage})()` });
const { ev, click, idle, key, shot, vp, noScroll, waitFor } = app;
const J = JSON.stringify;
const login = async (role, email = 'bao@x.vn', id = 'id-' + role) => {
  await ev(`(()=>{ cfg.role=${J(role)}; state.user=null; showApp({user:{id:${J(id)},email:${J(email)}}}); })()`);
  await idle(); await sleep(60); await idle();
};
const logout = async () => { await ev(`showLogin()`); await idle(); };
const ghi = () => ev(`rpcs.filter(r=>r.f==='ghi_nhat_ky').map(r=>r.a)`);
const calls = f => ev(`rpcs.filter(r=>r.f===${J(f)}).map(r=>r.a)`);
const nCalls = f => ev(`rpcs.filter(r=>r.f===${J(f)}).length`);
const visible = sel => ev(`(()=>{const e=document.querySelector(${J(sel)});return !!e&&!!e.offsetParent})()`);
const text = sel => ev(`(document.querySelector(${J(sel)})||{}).textContent`);
const setv = (sel, v) => ev(`(()=>{const i=document.querySelector(${J(sel)});i.value=${J(v)};i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}))})()`);
const tab = async t => { await click('#tab-' + t); await idle(); await sleep(30); await idle(); };
const emails = () => ev(`[...document.querySelectorAll('#panel-nguoidung tbody tr[data-email]')].map(r=>r.dataset.email)`);
const U = '#panel-nguoidung', L = '#panel-nhatky', D = '#dlg';
const rowAct = email => ev(`[...document.querySelectorAll('${U} tr[data-email="${email}"] [data-act]')].map(b=>b.dataset.act)`);
const dlgOpen = () => ev(`document.getElementById('dlg').open`);
const lastLogQ = () => ev(`logQ[logQ.length-1]`);
const op = (q, name) => (q || []).filter(o => o[0] === name);
const submit = sel => ev(`document.querySelector(${J(sel)}).requestSubmit()`);
const gateShown = () => ev(`(()=>{const g=document.getElementById('adm-gate');return !!g&&!g.hidden&&g.getClientRects().length>0})()`);
const lum = c => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map(v => { v = v / 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };

// ===== A. role gating =====
for (const role of ['root', 'admin', 'user']) {
  await ev(`reset()`);
  await login(role, role + '@x.vn');
  const staff = role !== 'user';
  ok(`${role}: state.role and body[data-role] set`, (await ev(`state.role`)) === role && (await ev(`document.body.dataset.role`)) === role);
  // Changed on purpose: Nhật ký hoạt động is for root only (an admin sees Quản trị > Người dùng, not the log)
  ok(`${role}: admin entries: Quản trị and Người dùng ${staff ? 'visible' : 'hidden'}, Nhật ký hoạt động ${role === 'root' ? 'visible' : 'hidden'}`,
    (await ev(`[...document.querySelectorAll('[data-roles]')].every(e=>e.hidden===!e.dataset.roles.split(',').includes(${J(role)}))`)) && (await visible('#tab-nguoidung')) === staff && (await visible('#tab-nhatky')) === (role === 'root'));
  ok(`${role}: no blocking screen, app usable`, !(await gateShown()) && (await ev(`!document.getElementById('app').inert`)));
  const g = await ghi();
  ok(`${role}: dang_nhap reported once, all three arguments`, g.length === 1 && J(g[0]) === J({ p_hanh_dong: 'dang_nhap', p_doi_tuong: null, p_chi_tiet: null }), g);
  await ev(`showTab('lsx')`); await idle();
  const del = await ev(`[...document.querySelectorAll('#panel-lsx [data-act=del]')].map(b=>getComputedStyle(b).display)`);
  ok(`${role}: delete buttons ${role === 'user' ? 'hidden' : 'shown'}`, del.length === 2 && del.every(d => (d === 'none') === (role === 'user')), del);
  await logout();
  ok(`${role}: logout resets role, hides admin entries`, (await ev(`state.role`)) == null && (await ev(`document.body.dataset.role`)) === 'none' && (await ev(`[...document.querySelectorAll('[data-roles]')].every(e=>e.hidden)`)));
}

// dang_nhap: once per login, not on a token refresh
await ev(`reset()`);
await login('root');
await ev(`showApp({user:{id:'id-root',email:'bao@x.vn'}})`); await idle(); // token refresh: same user id
ok('token refresh (same user) does not report dang_nhap again', (await ghi()).length === 1);
await logout(); await login('root');
ok('a new login after sign-out reports dang_nhap again', (await ghi()).length === 2);
await logout();

// the role in a login that lands on an admin screen: a plain user is sent back to Lệnh SX
await ev(`reset();state.tab='nguoidung'`);
await login('user', 'user@x.vn');
ok('plain user whose last screen was an admin screen is moved to Lệnh SX', (await ev(`state.tab`)) === 'lsx' && (await visible('#panel-lsx')));
await logout();

// no access: blocking screen
await ev(`reset()`);
await login(null, 'nobody@x.vn');
ok('no role: blocking screen titled "Tài khoản chưa được cấp quyền" with the e-mail and an instruction',
  (await gateShown()) && (await text('#adm-gate h1')) === 'Tài khoản chưa được cấp quyền' && (await text('#adm-gate')).includes('nobody@x.vn') && (await text('#adm-gate')).includes('Liên hệ quản trị viên'));
ok('no role: the app is inert (no keyboard or mouse use) and admin entries stay hidden, body[data-role]=none',
  (await ev(`document.getElementById('app').inert`)) && (await ev(`document.body.dataset.role`)) === 'none' && (await ev(`[...document.querySelectorAll('[data-roles]')].every(e=>e.hidden)`)));
ok('no role: nothing reported (a non-member cannot write the log)', (await ghi()).length === 0);
ok('no role: focus is on the sign-out button', (await ev(`document.activeElement.dataset.act`)) === 'signout' && (await ev(`document.activeElement.textContent`)) === 'Đăng xuất');
await shot('90-admin-gate.png');
await click('#adm-gate [data-act=signout]'); await idle(); await sleep(60);
ok('no role: Đăng xuất signs out this browser only (scope local) and clears the screen',
  J(await ev(`signOuts`)) === J([{ scope: 'local' }]) && !(await gateShown()) && (await ev(`!document.getElementById('app').inert`)));

// the role call fails: retry notice, never the app
await ev(`reset();cfg.roleErr=true`);
await login('root');
ok('role call fails: a retry notice with the reason, app inert, not shown as admin',
  (await gateShown()) && (await text('#adm-gate')).includes('Không kết nối được máy chủ') && (await ev(`document.getElementById('app').inert`)) && (await ev(`state.role`)) == null &&
  (await ev(`[...document.querySelectorAll('[data-roles]')].every(e=>e.hidden)`)));
ok('role call fails: buttons Thử lại and Đăng xuất', (await ev(`[...document.querySelectorAll('#adm-gate button')].map(b=>b.textContent)`)).join() === 'Thử lại,Đăng xuất');
await ev(`cfg.roleErr=false;cfg.role='admin'`);
await click('#adm-gate [data-act=retry]'); await idle(); await sleep(60); await idle();
ok('retry: role loaded, gate gone, app usable, dang_nhap reported once', !(await gateShown()) && (await ev(`state.role`)) === 'admin' && (await ev(`!document.getElementById('app').inert`)) && (await ghi()).length === 1);
await logout();
ok('logout while the gate is up hides it', await (async () => { await ev(`cfg.roleErr=true`); await login('root'); const was = await gateShown(); await logout(); return was && !(await gateShown()) && (await ev(`!document.getElementById('app').inert`)); })());
await ev(`cfg.roleErr=false`);

// ===== B. reporting =====
await ev(`reset()`);
await login('root');
await ev(`events.length=0`);
await click('#logout'); await idle(); await sleep(60);
const ev1 = await ev(`events`);
ok('dang_xuat is reported before sign-out, once', J(ev1.slice(0, 2)) === J(['rpc:ghi_nhat_ky:dang_xuat', 'signOut']) && ev1.filter(e => e === 'rpc:ghi_nhat_ky:dang_xuat').length === 1, ev1);
ok('the click was not stopped: signed out', (await ev(`signOuts.length`)) === 1 && (await ev(`state.role`)) == null);
// unsaved rows: the app asks; a "no" is not a logout
await ev(`reset()`); await login('root');
await ev(`document.querySelector('#panel-lsx tbody').insertAdjacentHTML('beforeend','<tr class="addrow" data-dirty="1"></tr>');window.confirm=()=>false`);
await click('#logout'); await idle(); await sleep(60);
ok('unsaved rows, user answers no: no dang_xuat, no sign-out', (await ghi()).filter(g => g.p_hanh_dong === 'dang_xuat').length === 0 && (await ev(`signOuts.length`)) === 0 && (await ev(`state.role`)) === 'root');
await ev(`window.confirm=window.__confirm`);
await click('#logout'); await idle(); await sleep(60);
ok('unsaved rows, user answers yes: dang_xuat reported, signed out', (await ghi()).filter(g => g.p_hanh_dong === 'dang_xuat').length === 1 && (await ev(`signOuts.length`)) === 1);
await ev(`document.querySelectorAll('tr.addrow').forEach(r=>r.remove())`);

await ev(`reset()`); await login('admin', 'ad@x.vn');
const printRpc = async (tabName, k, sheet) => {
  await ev(`showTab(${J(tabName)});document.querySelector('#panel-${tabName} [name=key]').value=${J(k)};document.getElementById('sheet-${tabName}').innerHTML=${J(sheet)};rpcs.length=0;dispatchEvent(new Event('beforeprint'))`);
  await idle(); return ghi();
};
let pr = await printRpc('phieu', 'PXK-77', '<table></table>');
ok('beforeprint on In phiếu reports in_phieu with the loaded Số PXK and the sổ', pr.length === 1 && J(pr[0]) === J({ p_hanh_dong: 'in_phieu', p_doi_tuong: 'PXK-77', p_chi_tiet: { loai: 'GCN' } }), pr);
pr = await printRpc('bangke', 'BK-9', '<table></table>');
ok('beforeprint on In bảng kê reports in_bang_ke with the Tham chiếu', pr.length === 1 && J(pr[0]) === J({ p_hanh_dong: 'in_bang_ke', p_doi_tuong: 'BK-9', p_chi_tiet: { loai: 'GCN' } }), pr);
pr = await printRpc('bangke', 'BK-9', '');
ok('printing with nothing loaded reports nothing', pr.length === 0, pr);
await ev(`showTab('lsx');rpcs.length=0;dispatchEvent(new Event('beforeprint'))`); await idle();
ok('beforeprint on another screen reports nothing', (await ghi()).length === 0);
await ev(`cfg.ghiErr={code:'54000',message:'Quá nhiều thao tác'}`);
pr = await printRpc('phieu', 'PXK-78', '<table></table>');
await sleep(60);
ok('a failing ghi_nhat_ky is ignored silently (no console error, no alert)', pr.length === 1 && app.errors().length === 0, app.errors());
await ev(`cfg.ghiErr=null`);
await logout();

// ===== C. Người dùng =====
await ev(`reset()`); await login('root');
await tab('nguoidung');
const em = await emails();
ok('user list: sorted root, admin, user, then e-mail', J(em) === J(['bao@x.vn', 'root2@x.vn', 'ad@x.vn', 'amy@x.vn', 'ann@x.vn', 'zed@x.vn']), em);
ok('user list: one nguoi_dung_ds call on show; screen shown, crumb', (await nCalls('nguoi_dung_ds')) === 1 && (await ev(`document.getElementById('crumb').textContent`)) === 'Quản trị › Người dùng');
const rowTxt = email => ev(`[...document.querySelector('${U} tr[data-email="${email}"]').cells].map(c=>c.textContent.trim())`);
const zed = await rowTxt('zed@x.vn'), amy = await rowTxt('amy@x.vn'), bao = await rowTxt('bao@x.vn');
ok('row: e-mail, tên, role label text, status text, creator, date dd/mm/yyyy', zed.slice(1).join('|') === 'zed@x.vn|Zed|Người dùng|Hoạt động|bao@x.vn|05/11/2026', zed);
ok('row: locked user shows "Đã khóa" (text, not colour only); own row is marked "(bạn)"', amy.includes('Đã khóa') && bao[1].includes('(bạn)'), [amy, bao]);
ok('row: roles have text labels Root / Admin / Người dùng', bao[3] === 'Root' && (await rowTxt('ad@x.vn'))[3] === 'Admin');
ok('table is a labelled, keyboard-focusable scroll region; status is a live region', await ev(`(()=>{const w=document.querySelector('${U} .table-wrap');return w.tabIndex===0&&w.getAttribute('role')==='region'&&!!w.getAttribute('aria-label')&&document.querySelector('${U} .status').getAttribute('role')==='status'})()`));
ok('XSS: a name of <img onerror> is text, nothing ran, no element created', (await text(`${U} tr[data-email="amy@x.vn"] td:nth-child(3)`)).includes('<img src=x') && (await ev(`!document.querySelector('${U} img')&&window.__xss===undefined`)));
ok('matrix (root): own row = Sửa only', J(await rowAct('bao@x.vn')) === J(['edit']), await rowAct('bao@x.vn'));
ok('matrix (root): another root / admin / user = Sửa, Khóa, Đặt lại mật khẩu', J(await rowAct('root2@x.vn')) === J(['edit', 'lock', 'pw']) && J(await rowAct('ad@x.vn')) === J(['edit', 'lock', 'pw']) && J(await rowAct('zed@x.vn')) === J(['edit', 'lock', 'pw']));
ok('matrix (root): a locked user offers "Mở khóa"', (await ev(`document.querySelector('${U} tr[data-email="amy@x.vn"] [data-act=lock]').textContent`)) === 'Mở khóa' && (await ev(`document.querySelector('${U} tr[data-email="zed@x.vn"] [data-act=lock]').textContent`)) === 'Khóa');
await shot('91-users-root.png');

// Sửa
await click(`${U} tr[data-email="zed@x.vn"] [data-act=edit]`);
ok('Sửa: dialog opens with the name and role filled in, focus inside, labelled inputs',
  (await dlgOpen()) && (await ev(`document.querySelector('${D} [name=ten]').value`)) === 'Zed' && (await ev(`document.querySelector('${D} [name=role]').value`)) === 'user' &&
  (await ev(`document.getElementById('dlg').contains(document.activeElement)`)) && (await ev(`[...document.querySelectorAll('${D} input,${D} select')].every(i=>i.labels&&i.labels.length)`)));
ok('Sửa (root, other user): role choices root / admin / user', (await ev(`[...document.querySelectorAll('${D} [name=role] option')].map(o=>o.value).join()`)) === 'root,admin,user');
await setv(`${D} [name=ten]`, 'Zed Hai'); await setv(`${D} [name=role]`, 'admin');
await ev(`rpcs.length=0`);
await click(`${D} [type=submit]`); await idle(); await sleep(60); await idle();
ok('Sửa: nguoi_dung_doi gets e-mail, name, role; active null (unchanged)', J(await calls('nguoi_dung_doi')) === J([{ p_email: 'zed@x.vn', p_ten: 'Zed Hai', p_role: 'admin', p_active: null }]), await calls('nguoi_dung_doi'));
ok('Sửa: dialog closed, list reloaded, the new name and role shown, focus back on that row\'s Sửa',
  !(await dlgOpen()) && (await nCalls('nguoi_dung_ds')) === 1 && (await rowTxt('zed@x.vn')).includes('Zed Hai') && (await rowTxt('zed@x.vn'))[3] === 'Admin' &&
  (await ev(`document.activeElement.dataset.act+':'+document.activeElement.dataset.email`)) === 'edit:zed@x.vn');
ok('Sửa: success line in the live region', (await text(`${U} .adm-ok`)).includes('zed@x.vn'));

// Sửa, server says no: its message is shown, dialog stays
await ev(`cfg.doiErr={code:'42501',message:'Không đủ quyền'};rpcs.length=0`);
await ev(`document.querySelector('${U} tr[data-email="ann@x.vn"] [data-act=edit]').focus()`); // as a real click does
await click(`${U} tr[data-email="ann@x.vn"] [data-act=edit]`);
await setv(`${D} [name=ten]`, 'Ann Mới');
await click(`${D} [type=submit]`); await idle(); await sleep(60);
ok('Sửa refused by the server: its Vietnamese message in the dialog, dialog open, buttons usable again', (await dlgOpen()) && (await text(`${D} .error`)) === 'Không đủ quyền' && (await ev(`!document.querySelector('${D} [type=submit]').disabled`)));
// nothing to change: no call
await ev(`cfg.doiErr=null;rpcs.length=0`);
await setv(`${D} [name=ten]`, '');
await click(`${D} [type=submit]`); await idle();
ok('Sửa with no change: no call, a message, dialog stays', (await nCalls('nguoi_dung_doi')) === 0 && (await dlgOpen()) && (await text(`${D} .error`)).includes('Chưa thay đổi'));
await ev(`document.querySelector('${D} [data-close]').click()`); await sleep(40);
ok('Hủy closes the dialog, focus back on the opener', !(await dlgOpen()) && (await ev(`document.activeElement.dataset.act+':'+document.activeElement.dataset.email`)) === 'edit:ann@x.vn');

// own row: rename only
await click(`${U} tr[data-email="bao@x.vn"] [data-act=edit]`);
ok('Sửa own row (root): role select disabled with the reason', (await ev(`document.querySelector('${D} [name=role]').disabled`)) && (await text(D)).includes('chính mình'));
await setv(`${D} [name=ten]`, 'Bảo Root');
await ev(`rpcs.length=0`);
await click(`${D} [type=submit]`); await idle(); await sleep(60); await idle();
ok('Sửa own row: role is sent as null', J(await calls('nguoi_dung_doi')) === J([{ p_email: 'bao@x.vn', p_ten: 'Bảo Root', p_role: null, p_active: null }]), await calls('nguoi_dung_doi'));

// double submit
await ev(`cfg.delay=q=>q.t==='rpc:nguoi_dung_doi'?400:0;rpcs.length=0`);
await click(`${U} tr[data-email="ann@x.vn"] [data-act=edit]`);
await setv(`${D} [name=ten]`, 'Ann Ba');
await ev(`(()=>{const f=document.querySelector('${D} form');f.requestSubmit();f.requestSubmit();})()`);
await sleep(100);
ok('busy: buttons disabled while the call runs', (await ev(`document.querySelector('${D} [type=submit]').disabled&&document.querySelector('${D} [data-close]').disabled`)) && (await ev(`[...document.querySelectorAll('${U} tbody button')].every(b=>b.disabled)`)));
await key('Escape'); await sleep(40);
ok('busy: Esc does not close the dialog while the call runs', await dlgOpen());
await idle(); await sleep(500); await idle();
ok('double submit sends ONE call', (await nCalls('nguoi_dung_doi')) === 1 && !(await dlgOpen()));
ok('after the call the row buttons are usable again', await ev(`[...document.querySelectorAll('${U} tbody button')].every(b=>!b.disabled)`));
await ev(`cfg.delay=0`);

// Khóa / Mở khóa
await ev(`rpcs.length=0;window.confirm=()=>false`);
await click(`${U} tr[data-email="zed@x.vn"] [data-act=lock]`); await idle();
ok('Khóa, user answers no: no call', (await nCalls('nguoi_dung_doi')) === 0);
await ev(`window.confirm=m=>{window.lastConfirm=m;return true}`);
await click(`${U} tr[data-email="zed@x.vn"] [data-act=lock]`); await idle(); await sleep(60); await idle();
ok('Khóa: confirm names the e-mail; nguoi_dung_doi with p_active false only', (await ev(`lastConfirm`)).includes('zed@x.vn') && J(await calls('nguoi_dung_doi')) === J([{ p_email: 'zed@x.vn', p_ten: null, p_role: null, p_active: false }]), await calls('nguoi_dung_doi'));
ok('Khóa: row now "Đã khóa" with "Mở khóa", list reloaded', (await rowTxt('zed@x.vn')).includes('Đã khóa') && (await ev(`document.querySelector('${U} tr[data-email="zed@x.vn"] [data-act=lock]').textContent`)) === 'Mở khóa' && (await ev(`document.activeElement.dataset.act+':'+document.activeElement.dataset.email`)) === 'lock:zed@x.vn');
await ev(`rpcs.length=0`);
await click(`${U} tr[data-email="zed@x.vn"] [data-act=lock]`); await idle(); await sleep(60);
ok('Mở khóa: p_active true', J(await calls('nguoi_dung_doi')) === J([{ p_email: 'zed@x.vn', p_ten: null, p_role: null, p_active: true }]));
// server refuses (even though the UI offered it): last root message
await ev(`cfg.doiErr={code:'ND002',message:'Không thể hạ quyền hoặc khóa root cuối cùng'}`);
await click(`${U} tr[data-email="root2@x.vn"] [data-act=lock]`); await idle(); await sleep(60);
ok('server refusal (ND002 last root) shown whole in an alert line, the list still there', (await text(`${U} .error[role=alert]`)) === 'Không thể hạ quyền hoặc khóa root cuối cùng' && (await emails()).length === 6);
await ev(`cfg.doiErr=null`);
await click(`${U} tr[data-email="ann@x.vn"] [data-act=lock]`); await idle(); await sleep(60);
ok('the error line clears on the next action', (await text(`${U} .error[role=alert]`)) === '');
await ev(`reset()`);

// Đặt lại mật khẩu
await tab('lsx'); await tab('nguoidung');
await click(`${U} tr[data-email="zed@x.vn"] [data-act=pw]`);
const pwTypes = () => ev(`[...document.querySelectorAll('${D} input[type=password],${D} input[data-pw]')].map(i=>i.type)`);
ok('Đặt lại mật khẩu: two password boxes, hidden by default, labelled; a show toggle', J(await pwTypes()) === J(['password', 'password']) && (await ev(`[...document.querySelectorAll('${D} input')].every(i=>i.labels&&i.labels.length)`)) && (await visible(`${D} [name=show]`)));
await ev(`fnCalls.length=0`);
await setv(`${D} [name=password]`, 'short'); await setv(`${D} [name=password2]`, 'short');
await click(`${D} [type=submit]`); await idle();
ok('password under 10 characters: error, no call', (await text(`${D} .error`)).includes('ít nhất 10') && (await ev(`fnCalls.length`)) === 0);
await setv(`${D} [name=password]`, 'Mat-khau-moi-1'); await setv(`${D} [name=password2]`, 'Mat-khau-moi-2');
await click(`${D} [type=submit]`); await idle();
ok('passwords that differ: error, no call', (await text(`${D} .error`)).includes('không khớp') && (await ev(`fnCalls.length`)) === 0);
await click(`${D} [name=show]`);
ok('show toggle turns both boxes into text', J(await pwTypes()) === J(['text', 'text']));
await click(`${D} [name=show]`);
await setv(`${D} [name=password2]`, 'Mat-khau-moi-1');
await ev(`cfg.fnErr='Mật khẩu quá yếu'`);
await click(`${D} [type=submit]`); await idle(); await sleep(60); await idle();
ok('edge function error: the body of the FunctionsHttpError shown, dialog open', (await dlgOpen()) && (await text(`${D} .error`)) === 'Mật khẩu quá yếu' && (await ev(`!document.querySelector('${D} [type=submit]').disabled`)));
await ev(`cfg.fnErr=null;cfg.fnNet=true`);
await click(`${D} [type=submit]`); await idle(); await sleep(60); await idle();
ok('edge function unreachable: a plain network message', (await text(`${D} .error`)).includes('Không kết nối được máy chủ'));
await ev(`cfg.fnNet=false;fnCalls.length=0;cfg.fnDelay=300`);
await ev(`(()=>{const f=document.querySelector('${D} form');f.requestSubmit();f.requestSubmit();})()`);
await sleep(600); await idle();
ok('reset ok: ONE call to admin-users with action, e-mail, password; dialog closed', J(await ev(`fnCalls`)) === J([{ name: 'admin-users', body: { action: 'dat_lai_mat_khau', email: 'zed@x.vn', password: 'Mat-khau-moi-1' } }]) && !(await dlgOpen()), await ev(`fnCalls`));
ok('reset ok: the password is not left in the page', !(await ev(`document.body.innerHTML.includes('Mat-khau-moi')||[...document.querySelectorAll('input')].some(i=>i.value.includes('Mat-khau'))`)));
ok('reset ok: success line says to pass the new password on', (await text(`${U} .adm-ok`)).includes('zed@x.vn'));
await ev(`cfg.fnDelay=0`);

// Thêm người dùng
await click(`${U} [data-act=add]`);
ok('Thêm: dialog with e-mail, name, role, temporary password; role choices root / admin / user for root',
  (await dlgOpen()) && (await ev(`[...document.querySelectorAll('${D} [name=role] option')].map(o=>o.value).join()`)) === 'root,admin,user' && (await ev(`document.querySelector('${D} [name=role]').value`)) === 'user' &&
  (await ev(`document.querySelector('${D} [name=password]').type`)) === 'password' && (await ev(`document.querySelector('${D} [name=email]').labels.length`)) === 1);
await ev(`fnCalls.length=0`);
await setv(`${D} [name=email]`, 'not-an-email'); await setv(`${D} [name=password]`, 'Tam-thoi-12345');
await click(`${D} [type=submit]`); await idle();
ok('Thêm: bad e-mail refused before any call', (await text(`${D} .error`)).includes('E-mail') && (await ev(`fnCalls.length`)) === 0);
await setv(`${D} [name=email]`, '  New.Person@X.vn '); await setv(`${D} [name=ten]`, ' Người Mới '); await setv(`${D} [name=password]`, 'ngan');
await click(`${D} [type=submit]`); await idle();
ok('Thêm: short temporary password refused', (await text(`${D} .error`)).includes('ít nhất 10') && (await ev(`fnCalls.length`)) === 0);
await setv(`${D} [name=password]`, 'Tam-thoi-12345'); await setv(`${D} [name=role]`, 'admin');
await ev(`rpcs.length=0;cfg.fnDelay=200`);
await ev(`(()=>{const f=document.querySelector('${D} form');f.requestSubmit();f.requestSubmit();})()`);
await sleep(500); await idle(); await sleep(60); await idle();
ok('Thêm: ONE call, action tao with trimmed lower-case e-mail, name, role, password', J(await ev(`fnCalls`)) === J([{ name: 'admin-users', body: { action: 'tao', email: 'new.person@x.vn', ten: 'Người Mới', role: 'admin', password: 'Tam-thoi-12345' } }]), await ev(`fnCalls`));
ok('Thêm: dialog closed, list reloaded with the new row, success line tells what to send', !(await dlgOpen()) && (await emails()).includes('new.person@x.vn') && (await text(`${U} .adm-ok`)) === 'Đã thêm new.person@x.vn; gửi cho họ e-mail và mật khẩu tạm để đăng nhập.', await text(`${U} .adm-ok`));
ok('Thêm: the password is not left in the page', !(await ev(`document.body.innerHTML.includes('Tam-thoi')||[...document.querySelectorAll('input')].some(i=>i.value.includes('Tam-thoi'))`)));
await ev(`cfg.fnDelay=0;cfg.fnErr='Người dùng đã tồn tại'`);
await click(`${U} [data-act=add]`);
await setv(`${D} [name=email]`, 'zed@x.vn'); await setv(`${D} [name=password]`, 'Tam-thoi-12345');
await click(`${D} [type=submit]`); await idle(); await sleep(60); await idle();
ok('Thêm refused (exists): the function\'s message shown, dialog open', (await dlgOpen()) && (await text(`${D} .error`)) === 'Người dùng đã tồn tại');
await click(`${D} [data-close]`); await idle(); await ev(`cfg.fnErr=null`);

// reload failure and stale responses
await ev(`cfg.dsErr={message:'TypeError: Failed to fetch'}`);
await click(`${U} [data-act=reload]`); await idle(); await sleep(30);
ok('list load fails: error in the status line (Vietnamese network message)', (await ev(`document.querySelector('${U} .status').classList.contains('error')`)) && (await text(`${U} .status`)).includes('Không kết nối được máy chủ'));
await ev(`cfg.dsErr=null`);
await ev(`reset();window.held=[];cfg.gate=q=>{if(q.t==='rpc:nguoi_dung_ds'){q.snap=JSON.parse(JSON.stringify(USERS));return window.held.shift()}}`);
// first reload: held back with the OLD list; second reload runs at once with the NEW list
await ev(`(()=>{let rel;window.held.push(new Promise(r=>{rel=r}));window.release=rel;})()`);
await click(`${U} [data-act=reload]`); await sleep(50);
await ev(`USERS=USERS.filter(u=>u.email!=='ann@x.vn')`);
await click(`${U} [data-act=reload]`); await sleep(150);
await ev(`release()`); await idle(); await sleep(60);
ok('stale guard: a slow older answer does not overwrite the newer list', !(await emails()).includes('ann@x.vn') && (await emails()).length === 5, await emails());
await ev(`cfg.gate=null`);
await logout();

// admin sees only what the server lets him do. The fake server here still answers with the root rows (as the server did before 013):
// the screen must hide them anyway (second lock), so root is in no row, count, creator column or role choice.
await ev(`reset()`); await login('admin', 'ad@x.vn');
await tab('nguoidung');
ok('admin: no root row in the user list (the server\'s answer held 2 root rows), the rest as before', J(await emails()) === J(['ad@x.vn', 'amy@x.vn', 'ann@x.vn', 'zed@x.vn']), await emails());
ok('admin: the total says 4 người dùng, root is not counted', (await text(`${U} .status`)) === '4 người dùng.', await text(`${U} .status`));
ok('admin: a user whose creator is a root shows no creator (zed was made by bao, a root); another creator still shows', (await rowTxt('zed@x.vn'))[5] === '' && (await rowTxt('ad@x.vn'))[5] === 'seed 010', await rowTxt('zed@x.vn'));
ok('admin: no trace of a root in the screen (e-mail, name "Root Hai", label "Root")', await ev(`(t=>!/bao@x\\.vn|root2@x\\.vn|Root Hai|Root/.test(t))(document.getElementById('panel-nguoidung').textContent)`));
ok('matrix (admin): actions only on user rows; none on the admin row (with a visible reason)',
  J(await rowAct('zed@x.vn')) === J(['edit', 'lock', 'pw']) && (await rowAct('ad@x.vn')).length === 0 && (await text(`${U} tr[data-email="ad@x.vn"] td.act`)).trim().length > 5);
await click(`${U} tr[data-email="zed@x.vn"] [data-act=edit]`);
ok('matrix (admin): Sửa a user can only keep the role "user" (select disabled)', (await ev(`document.querySelector('${D} [name=role]').disabled`)) && (await ev(`[...document.querySelectorAll('${D} [name=role] option')].map(o=>o.value).join()`)) === 'user');
await click(`${D} [data-close]`); await idle();
await click(`${U} [data-act=add]`);
ok('matrix (admin): Thêm can only add role "user"', (await ev(`document.querySelector('${D} [name=role]').disabled`)) && (await ev(`document.querySelector('${D} [name=role]').value`)) === 'user');
await setv(`${D} [name=email]`, 'staff@x.vn'); await setv(`${D} [name=password]`, 'Tam-thoi-12345'); await ev(`fnCalls.length=0`);
await click(`${D} [type=submit]`); await idle(); await sleep(60); await idle();
ok('admin adds: the call carries role user', (await ev(`fnCalls[0].body.role`)) === 'user');
await shot('92-users-admin.png');
await logout();

// ===== D. Nhật ký hoạt động =====
await ev(`reset()`); await login('root');
await ev(`logQ.length=0;rpcs.length=0`);
await tab('nhatky');
let q0 = await lastLogQ();
ok('log: first query = select * with exact count, newest first, rows 0-49', J(op(q0, 'select')[0].slice(1)) === J(['*', { count: 'exact' }]) && J(op(q0, 'order')[0].slice(1)) === J(['at', { ascending: false }]) && J(op(q0, 'range')[0].slice(1)) === J([0, 49]) && op(q0, 'eq').length === 0, q0);
ok('log: 50 rows, status says 120 dòng', (await ev(`document.querySelectorAll('${L} tbody tr.adm-row').length`)) === 50 && (await text(`${L} .status`)).includes('120'));
const row = i => ev(`[...document.querySelectorAll('${L} tbody tr.adm-row')[${i}].cells].map(c=>c.textContent.trim())`);
const r1 = await row(1), r2 = await row(2);
ok('log row: Thời gian dd/mm/yyyy HH:mm in Vietnam time, người (tên), thao tác (mo_ta), nguồn', r1[0] === '14/12/2026 08:00' && r1[1] === 'Bảo' && r1[2] === 'In phiếu PXK-1' && r1[3] === 'App', r1);
ok('log row: no name -> the e-mail', (await row(4))[1] === 'zed@x.vn' && r2[1] === 'Bảo');
const srcs = await ev(`[...new Set([...document.querySelectorAll('${L} tbody tr.adm-row')].map(r=>r.cells[3].textContent.trim()))].sort().join()`);
ok('log: sources shown as App, Import, SQL', srcs === 'App,Import,SQL', srcs);
ok('XSS: mo_ta, ten of <img>/<b> are text, nothing ran, no element created', (await text(`${L} tbody tr.adm-row:first-child`)).includes('<img src=x onerror=') && (await ev(`!document.querySelector('${L} img,${L} #boldname')&&window.__xss===undefined`)));
ok('every control of the log has a label; status is a live region', (await ev(`[...document.querySelectorAll('${L} input,${L} select')].every(i=>(i.labels&&i.labels.length)||i.getAttribute('aria-label'))`)) && (await ev(`document.querySelector('${L} .status').getAttribute('role')`)) === 'status');
await shot('93-log-root.png');
// the people select
ok('log: Người thực hiện lists everyone from nguoi_dung_ds by e-mail, "Tất cả" first', (await ev(`[...document.querySelectorAll('${L} [name=email] option')].map(o=>o.value).join()`)) === ',ad@x.vn,amy@x.vn,ann@x.vn,bao@x.vn,root2@x.vn,zed@x.vn' && (await ev(`document.querySelector('${L} [name=email] option').textContent`)) === 'Tất cả');

// filters
await ev(`logQ.length=0`);
await setv(`${L} [name=email]`, 'zed@x.vn'); await idle();
ok('filter Người thực hiện -> eq email', J(op(await lastLogQ(), 'eq').map(o => o.slice(1))) === J([['email', 'zed@x.vn']]), await lastLogQ());
await setv(`${L} [name=loai]`, 'du_lieu'); await idle();
ok('filter Loại Dữ liệu -> eq loai_nguon du_lieu', J(op(await lastLogQ(), 'eq').map(o => o.slice(1))) === J([['email', 'zed@x.vn'], ['loai_nguon', 'du_lieu']]));
await setv(`${L} [name=bang]`, 'xuat_kho'); await idle();
ok('filter Bảng -> eq bang', J(op(await lastLogQ(), 'eq').map(o => o.slice(1)).pop()) === J(['bang', 'xuat_kho']));
await setv(`${L} [name=loai]`, 'thao_tac'); await idle();
ok('Loại Thao tác: Bảng is disabled and reset (a thao tác has no bảng)', (await ev(`document.querySelector('${L} [name=bang]').disabled`)) && (await ev(`document.querySelector('${L} [name=bang]').value`)) === '' && op(await lastLogQ(), 'eq').every(o => o[1] !== 'bang'));
await setv(`${L} [name=loai]`, ''); await setv(`${L} [name=bang]`, ''); await setv(`${L} [name=email]`, ''); await idle();
await setv(`${L} [name=tu]`, '1/12/2026'); await setv(`${L} [name=den]`, '10-12-2026');
await submit(`${L} form.adm-filters`); await idle();
q0 = await lastLogQ();
ok('filter dates dd/mm/yyyy -> gte at 00:00 of the first day, lt at 00:00 of the day after the last, Vietnam time (+07:00)', J(op(q0, 'gte').map(o => o.slice(1))) === J([['at', '2026-12-01T00:00:00+07:00']]) && J(op(q0, 'lt').map(o => o.slice(1))) === J([['at', '2026-12-11T00:00:00+07:00']]), q0);
await ev(`logQ.length=0`);
await setv(`${L} [name=tu]`, 'abc'); await submit(`${L} form.adm-filters`); await idle();
ok('unreadable date: visible error tied to the box, box marked invalid, no query', (await ev(`logQ.length`)) === 0 && (await ev(`document.querySelector('${L} [name=tu]').getAttribute('aria-invalid')`)) === 'true' && (await ev(`(()=>{const i=document.querySelector('${L} [name=tu]');const e=document.getElementById(i.getAttribute('aria-describedby'));return !!e&&e.textContent.includes('dd/mm/yyyy')&&!!e.offsetParent})()`)));
await setv(`${L} [name=tu]`, '20/12/2026'); await submit(`${L} form.adm-filters`); await idle();
ok('Từ ngày after Đến ngày: error, no query', (await ev(`logQ.length`)) === 0 && (await text(`${L} .adm-fe:not(:empty)`)).length > 5);
await setv(`${L} [name=tu]`, ''); await setv(`${L} [name=den]`, ''); await idle();
ok('clearing the dates drops the date filters and the errors', op(await lastLogQ(), 'gte').length === 0 && op(await lastLogQ(), 'lt').length === 0 && (await ev(`document.querySelector('${L} [name=tu]').getAttribute('aria-invalid')`)) == null);
await setv(`${L} [name=q]`, '50% _x'); await sleep(500); await idle();
ok('search -> ilike mo_ta, % _ and \\ escaped, debounced', J(op(await lastLogQ(), 'ilike').map(o => o.slice(1))) === J([['mo_ta', '%50\\% \\_x%']]), op(await lastLogQ(), 'ilike'));
await ev(`logQ.length=0`);
await setv(`${L} [name=q]`, ''); await sleep(500); await idle();
await click(`${L} [data-act=clear]`); await idle();
ok('Xóa bộ lọc resets every box', await ev(`[...document.querySelectorAll('${L} form.adm-filters :is(input,select):not(.pagego)')].every(i=>i.value==='')`));

// paging
const pageInfo = () => ev(`document.querySelector('${L} .pagego').value+'/'+document.querySelector('${L} .pages').textContent`);
ok('pager: page 1 of 3, Trang trước disabled', (await pageInfo()) === '1/3' && (await ev(`document.querySelector('${L} [data-act=prev]').disabled`)) && (await ev(`!document.querySelector('${L} [data-act=next]').disabled`)));
await click(`${L} [data-act=next]`); await idle();
ok('Trang sau: range 50-99, page 2', J(op(await lastLogQ(), 'range')[0].slice(1)) === J([50, 99]) && (await pageInfo()) === '2/3');
await setv(`${L} .pagego`, '3'); await idle();
ok('go to page 3 (change): range 100-149, 20 rows', J(op(await lastLogQ(), 'range')[0].slice(1)) === J([100, 149]) && (await ev(`document.querySelectorAll('${L} tbody tr.adm-row').length`)) === 20 && (await ev(`document.querySelector('${L} [data-act=next]').disabled`)));
await setv(`${L} .pagego`, '99'); await idle();
ok('go to page out of range is clamped to the last page', (await pageInfo()) === '3/3');
await setv(`${L} .pagego`, '1'); await idle();
await ev(`logQ.length=0`);
await setv(`${L} [name=loai]`, 'du_lieu'); await idle();
ok('a new filter goes back to page 1', J(op(await lastLogQ(), 'range')[0].slice(1)) === J([0, 49]));
await setv(`${L} [name=loai]`, ''); await idle();

// expand a row
const detailOf = i => ev(`(()=>{const tr=document.querySelectorAll('${L} tbody tr.adm-row')[${i}],d=tr.nextElementSibling;return d&&d.classList.contains('adm-detail')?d.textContent.replace(/\\s+/g,' ').trim():null})()`);
await ev(`document.querySelectorAll('${L} tbody tr.adm-row')[2].click()`);
const d2 = await detailOf(2);
ok('click on a row expands its chi_tiet as key / value (updates: from -> to), aria-expanded', d2 && d2.includes('so_luong') && d2.includes('12 → 10') && d2.includes('ghi_chu') && d2.includes('đã sửa') && (await ev(`document.querySelectorAll('${L} tbody tr.adm-row')[2].querySelector('.adm-exp').getAttribute('aria-expanded')`)) === 'true', d2);
await ev(`document.querySelectorAll('${L} tbody tr.adm-row')[2].click()`);
ok('click again collapses it', (await detailOf(2)) === null && (await ev(`document.querySelectorAll('${L} tbody tr.adm-row')[2].querySelector('.adm-exp').getAttribute('aria-expanded')`)) === 'false');
await ev(`document.querySelectorAll('${L} tbody tr.adm-row')[3].querySelector('.adm-exp').focus()`);
await key('Enter');
ok('Enter on the focused row button expands it (keyboard)', (await detailOf(3)) != null && (await ev(`document.activeElement.classList.contains('adm-exp')`)));
await key('Enter');
ok('Enter again collapses it, focus stays', (await detailOf(3)) === null && (await ev(`document.activeElement.classList.contains('adm-exp')`)));
const tabbed = await (async () => { await ev(`document.querySelectorAll('${L} tbody tr.adm-row')[2].querySelector('.adm-exp').focus()`); return ev(`getComputedStyle(document.activeElement).outlineStyle!=='none'&&parseFloat(getComputedStyle(document.activeElement).outlineWidth)>=2`); })();
ok('the row button shows a focus ring', tabbed);
await ev(`document.querySelectorAll('${L} tbody tr.adm-row')[0].click()`);
const d0 = await detailOf(0);
ok('chi_tiet nested objects are flattened to key / value; arrays as JSON; untrusted text stays text', d0.includes('cu.role') && d0.includes('moi.role') && d0.includes('admin') && d0.includes('ds') && d0.includes('[1,2]') && d0.includes('<img src=x onerror=') && (await ev(`!document.querySelector('${L} img')&&window.__xss===undefined`)), d0);
await ev(`document.querySelectorAll('${L} tbody tr.adm-row')[1].click()`);
ok('a row without chi_tiet says so', ((await detailOf(1)) || '').includes('Không có chi tiết'));

// empty / error / stale
await ev(`cfg.logs='empty'`); await click(`${L} [data-act=reload]`); await idle();
ok('empty log: message in the table, 0 dòng, pager at 1/1', (await text(`${L} tbody td.empty`)).includes('Chưa có') && (await pageInfo()) === '1/1');
await setv(`${L} [name=q]`, 'zzz'); await sleep(500); await idle();
ok('empty with a filter: "no row matches"', (await text(`${L} tbody td.empty`)).includes('khớp'));
await setv(`${L} [name=q]`, ''); await sleep(500);
await ev(`cfg.logs='error'`); await click(`${L} [data-act=reload]`); await idle();
ok('error: status line red with a Vietnamese message', (await ev(`document.querySelector('${L} .status').classList.contains('error')`)) && (await text(`${L} .status`)).length > 8 && !(await text(`${L} .status`)).includes('permission denied for view'));
await ev(`cfg.logs='normal'`); await click(`${L} [data-act=reload]`); await idle();
ok('Tải lại recovers', (await ev(`document.querySelectorAll('${L} tbody tr.adm-row').length`)) === 50 && !(await ev(`document.querySelector('${L} .status').classList.contains('error')`)));
await ev(`window.held=[];cfg.gate=q=>{if(q.t==='v_nhat_ky'){const h=window.held.shift();q.snap=h?LOGS:LOGS.slice(10);return h}}`);
await ev(`(()=>{window.held.push(new Promise(r=>{window.release=r}))})()`);
await click(`${L} [data-act=reload]`); await sleep(50);
await click(`${L} [data-act=reload]`); await sleep(150);
const firstNow = await row(0);
await ev(`release()`); await idle(); await sleep(60);
ok('log stale guard: a slow older answer does not replace the newer one (110 rows, first = 13/12/2026 23:00)', J(await row(0)) === J(firstNow) && firstNow[0] === '13/12/2026 23:00' && (await text(`${L} .status`)).includes('110'), firstNow);
await ev(`cfg.gate=null`);

// retention
ok('Dọn nhật ký cũ… visible for root', await visible(`${L} [data-act=prune]`));
await ev(`rpcs.length=0`);
await click(`${L} [data-act=prune]`);
ok('Dọn: dialog with months, default 12, labelled, focus inside', (await dlgOpen()) && (await ev(`document.querySelector('${D} [name=months]').value`)) === '12' && (await ev(`document.querySelector('${D} [name=months]').labels.length`)) === 1 && (await ev(`document.getElementById('dlg').contains(document.activeElement)`)));
await setv(`${D} [name=months]`, '2'); await click(`${D} [type=submit]`); await idle();
ok('Dọn: fewer than 3 months refused before any call', (await text(`${D} .error`)).includes('ít nhất 3') && (await nCalls('nhat_ky_don')) === 0);
await setv(`${D} [name=months]`, 'abc'); await click(`${D} [type=submit]`); await idle();
ok('Dọn: not a number refused', (await text(`${D} .error`)).length > 5 && (await nCalls('nhat_ky_don')) === 0);
await setv(`${D} [name=months]`, '6');
await ev(`window.confirm=()=>false`); await click(`${D} [type=submit]`); await idle();
ok('Dọn: confirm answered no -> no call, dialog stays', (await nCalls('nhat_ky_don')) === 0 && (await dlgOpen()));
await ev(`window.confirm=m=>{window.lastConfirm=m;return true};logQ.length=0;cfg.delay=q=>q.t==='rpc:nhat_ky_don'?300:0`);
await ev(`(()=>{const f=document.querySelector('${D} form');f.requestSubmit();f.requestSubmit();})()`);
await sleep(600); await idle(); await sleep(60); await idle();
ok('Dọn: confirm text says 6 months; ONE nhat_ky_don call with p_giu_thang 6', (await ev(`lastConfirm`)).includes('6 tháng') && J(await calls('nhat_ky_don')) === J([{ p_giu_thang: 6 }]), await calls('nhat_ky_don'));
ok('Dọn: dialog closed, result message with the counts and the cutoff date, log reloaded', !(await dlgOpen()) && (await text(`${L} .adm-ok`)) === 'Đã xóa 7 dòng thao tác và 40 dòng dữ liệu cũ hơn 14/06/2026.' && (await ev(`logQ.length`)) >= 1, await text(`${L} .adm-ok`));
await ev(`cfg.delay=0;cfg.donErr={code:'42501',message:'Không đủ quyền'}`);
await click(`${L} [data-act=prune]`); await click(`${D} [type=submit]`); await idle(); await sleep(60); await idle();
ok('Dọn refused by the server: its message shown in the dialog', (await dlgOpen()) && (await text(`${D} .error`)) === 'Không đủ quyền');
await click(`${D} [data-close]`); await idle(); await ev(`cfg.donErr=null`);
await logout();
// Changed on purpose (was: "admin: the log works but Dọn is not offered"): the log is for root only.
await ev(`reset()`); await login('admin', 'ad@x.vn');
ok('admin: Nhật ký hoạt động is not in the menu (Người dùng is), and the roles live in one place: ADM_ROLES', !(await visible('#tab-nhatky')) && (await visible('#tab-nguoidung'))
  && J(await ev(`ADM_ROLES`)) === J({ nguoidung: ['root', 'admin'], nhatky: ['root'] }));
await ev(`logQ.length=0;rpcs.length=0`);
await ev(`showTab('nhatky')`); await idle(); await sleep(60); await idle();
ok('admin forces the screen open: "Không đủ quyền.", the same as a plain user gets; no log query, no user list call', (await text(L)) === 'Không đủ quyền.' && (await ev(`logQ.length`)) === 0 && (await nCalls('nguoi_dung_ds')) === 0 && (await nCalls('nhat_ky_don')) === 0, [await text(L), await ev(`logQ.length`)]);
await logout();
await ev(`reset();state.tab='nhatky'`); await login('admin', 'ad@x.vn');
ok('admin whose last screen was Nhật ký is moved to Lệnh SX at login, nothing of the log was asked for', (await ev(`state.tab`)) === 'lsx' && (await visible('#panel-lsx')) && (await ev(`logQ.length`)) === 0);
await logout();
await ev(`reset();state.tab='lsx'`); await login('user', 'user@x.vn');
await ev(`showTab('nhatky')`); await idle(); await sleep(60);
ok('a plain user gets the same notice and no log query', (await text(L)) === 'Không đủ quyền.' && (await ev(`logQ.length`)) === 0);
await logout();
await ev(`reset()`); await login('root'); await tab('nhatky');
ok('root: the log opens, "Dọn nhật ký cũ…" is offered, the menu has the entry', (await ev(`document.querySelectorAll('${L} tbody tr.adm-row').length`)) === 50 && (await visible(`${L} [data-act=prune]`)) && (await visible('#tab-nhatky')));
await logout();
// the screens are cleared on sign-out (the next person must not see them)
ok('after sign-out the admin panels hold no data', (await ev(`document.getElementById('panel-nguoidung').textContent.trim()+document.getElementById('panel-nhatky').textContent.trim()`)) === '');

// ===== fixes: logout clears dialogs and state, callFn timeout, single announcement, gate focus =====
await ev(`reset()`); await login('root');
await tab('nguoidung');
await ev(`document.querySelector('${U} tr[data-email="zed@x.vn"] [data-act=pw]').focus()`);
await click(`${U} tr[data-email="zed@x.vn"] [data-act=pw]`);
await setv(`${D} [name=password]`, 'Geheim-12345-x');
ok('dialog with a typed password is open before logout', await dlgOpen());
await logout(); await sleep(60);
ok('logout closes the dialog and wipes it (no password left in the page)', !(await dlgOpen()) && !(await ev(`document.getElementById('dlg').innerHTML.includes('input')||[...document.querySelectorAll('input')].some(i=>i.value.includes('Geheim'))`)));
// logout while a call runs: busy and per-user state reset
await login('root'); await tab('nguoidung');
await ev(`cfg.fnDelay=500`);
await click(`${U} tr[data-email="zed@x.vn"] [data-act=pw]`);
await setv(`${D} [name=password]`, 'Geheim-12345-x'); await setv(`${D} [name=password2]`, 'Geheim-12345-x');
await ev(`document.querySelector('${D} form').requestSubmit()`); await sleep(80);
await logout(); await sleep(700); await idle();
ok('logout during a call: dialog closed and stays closed, buttons not stuck busy', !(await dlgOpen()) && !(await ev(`document.querySelector('.adm-busy,#panel-nguoidung button[disabled]')`)));
await ev(`cfg.fnDelay=0`);
await login('root'); await tab('nhatky');
await click(`${L} [data-act=next]`); await idle();
await logout(); await login('root'); await tab('nhatky');
ok('log page is back to 1 for the next login', (await ev(`document.querySelector('${L} .pagego').value`)) === '1');
await ev(`state.tab='lsx';showTab('lsx')`);
// the gate closes an open dialog
await tab('nguoidung');
await click(`${U} [data-act=add]`);
ok('Thêm dialog open', await dlgOpen());
await ev(`cfg.roleErr=true`); await logout(); await login('root');
ok('a gate shown closes any dialog', (await gateShown()) && !(await dlgOpen()));
ok('gate while loading/err has a focus target (container tabindex -1 or a button), not body', await ev(`document.getElementById('adm-gate').contains(document.activeElement)||document.activeElement===document.getElementById('adm-gate')`));
ok('gate container is focusable (tabindex -1)', (await ev(`document.getElementById('adm-gate').getAttribute('tabindex')`)) === '-1');
await ev(`cfg.roleErr=false`); await logout();
// loading state: hold the role answer
await ev(`cfg.gate=q=>q.t==='rpc:vai_tro_cua_toi'?new Promise(r=>{window.relRole=r}):undefined`);
await ev(`cfg.role='root';state.user=null;showApp({user:{id:'idw',email:'bao@x.vn'}})`); await sleep(100);
ok('loading gate (no buttons): focus is on the gate container', (await ev(`document.activeElement.id`)) === 'adm-gate');
await ev(`relRole()`); await idle(); await sleep(60); await ev(`cfg.gate=null`);
// callFn timeout
await ev(`window.ADM_FN_TIMEOUT=300;cfg.fnDelay=2000`);
await tab('nguoidung');
await click(`${U} tr[data-email="zed@x.vn"] [data-act=pw]`);
await setv(`${D} [name=password]`, 'Mat-khau-moi-1'); await setv(`${D} [name=password2]`, 'Mat-khau-moi-1');
await ev(`document.querySelector('${D} form').requestSubmit()`); await sleep(700);
ok('hung edge function: after the timeout a Vietnamese message, dialog open, buttons usable again', (await dlgOpen()) && (await text(`${D} .error`)).includes('không trả lời') && (await ev(`!document.querySelector('${D} [type=submit]').disabled`)));
await ev(`window.ADM_FN_TIMEOUT=0;cfg.fnDelay=0`);
await click(`${D} [data-close]`); await idle(); await sleep(2100); await idle();
// one announcement: the persistent line is not a second live region
await ev(`cfg.doiErr=null`);
await click(`${U} tr[data-email="ann@x.vn"] [data-act=lock]`); await idle(); await sleep(60);
ok('success: toast is the live region; .adm-ok text is not role=status (no double announcement)', (await text(`${U} .adm-ok`)).length > 3 && (await ev(`document.getElementById('toast').getAttribute('aria-live')`)) === 'polite' && (await ev(`document.querySelector('${U} .adm-ok').getAttribute('role')`)) == null);
await logout();

// ===== E. colours (contrast) =====
await ev(`reset()`); await login('root');
await tab('nguoidung');
const tagColours = await ev(`[...document.querySelectorAll('${U} .adm-role, ${U} .adm-st')].map(e=>{const s=getComputedStyle(e);return [e.className,s.color,s.backgroundColor]})`);
const lows = tagColours.filter(([, fg, bg]) => ratio(fg, /rgba\(0, 0, 0, 0\)|transparent/.test(bg) ? 'rgb(255, 255, 255)' : bg) < 4.5);
ok('role and status labels: text contrast >= 4.5:1', tagColours.length >= 8 && lows.length === 0, lows);
await tab('nhatky');
const srcColours = await ev(`[...document.querySelectorAll('${L} .adm-src')].map(e=>{const s=getComputedStyle(e);return [e.textContent,s.color,s.backgroundColor]})`);
const lows2 = srcColours.filter(([, fg, bg]) => ratio(fg, /rgba\(0, 0, 0, 0\)|transparent/.test(bg) ? 'rgb(255, 255, 255)' : bg) < 4.5);
ok('source labels: text contrast >= 4.5:1', srcColours.length >= 30 && lows2.length === 0, lows2.slice(0, 3));

// ===== F. no outer scrollbar at the five sizes =====
for (const [w, h, mobile] of [[1366, 768, false], [1366, 657, false], [1280, 609, false], [390, 780, true], [360, 640, true]]) {
  await vp(w, h, mobile); await idle();
  for (const t of ['nguoidung', 'nhatky']) {
    await ev(`showTab(${J(t)})`); await idle(); await sleep(60); await idle();
    const fit = await noScroll();
    const wrap = await ev(`(()=>{const w=document.querySelector('#panel-${t} .table-wrap').getBoundingClientRect();return [Math.round(w.height),Math.round(w.bottom),innerHeight,document.documentElement.scrollHeight]})()`);
    ok(`${w}x${h} ${t}: no outer scrollbar (table scrolls in its own box)`, fit && wrap[1] <= wrap[2], { fit, wrap });
    if (w === 360 || w === 1280) await shot(`94-${t}-${w}.png`);
  }
}
await vp(1366, 768); await idle();
// the phone's filter panel opens over the table: the page does not grow
await vp(360, 640, true); await idle();
await ev(`showTab('nhatky')`); await idle(); await sleep(60);
ok('360x640: filters are folded behind "Bộ lọc" (collapsed, aria-expanded=false)', !(await visible(`${L} [name=email]`)) && (await ev(`document.querySelector('${L} [data-act=ftoggle]').getAttribute('aria-expanded')`)) === 'false');
await click(`${L} [data-act=ftoggle]`);
ok('360x640: Bộ lọc opens the panel (aria-expanded=true), still no outer scrollbar', (await visible(`${L} [name=email]`)) && (await ev(`document.querySelector('${L} [data-act=ftoggle]').getAttribute('aria-expanded')`)) === 'true' && (await noScroll()), await ev(`[document.querySelector("${L} form").className,document.querySelector("${L} [data-act=ftoggle]").getAttribute("aria-expanded"),state.tab]`));
await shot('96-filters-360.png');
await setv(`${L} [name=loai]`, 'du_lieu'); await idle();
ok('360x640: an active filter is counted on the toggle', (await text(`${L} [data-act=ftoggle]`)) === 'Bộ lọc (1)');
await setv(`${L} [name=tu]`, 'xx'); await submit(`${L} form.adm-filters`); await idle();
ok('360x640: a bad date keeps the panel open on the error', (await visible(`${L} #adm-fe-tu`)));
await click(`${L} [data-act=clear]`); await idle();
await vp(1366, 768); await idle();
// a dialog on a phone does not push the page either
await vp(360, 640, true); await idle();
await ev(`showTab('nguoidung')`); await idle(); await sleep(60);
await click(`${U} [data-act=add]`);
ok('360x640: Thêm dialog fits the window (scrolls inside, no outer scrollbar)', (await noScroll()) && (await ev(`document.getElementById('dlg').getBoundingClientRect().right<=innerWidth+1`)));
await shot('95-dialog-360.png');
await click(`${D} [data-close]`); await idle();
await vp(1366, 768); await idle();

// ===== no console errors anywhere =====
ok('no console errors or exceptions', app.errors().length === 0, app.errors());
await done();
