'use strict';
// collab.js: who is where, row locks and live refresh. Registers hooks (see HOOKS in core.js). Loaded before app.js.
// Two private Realtime channels (backend: migration 008):
//   kho:presence  presence: who is online. Payload = collabState(): email, tab, sổ, how many add rows are pending (a number), my Sửa lock.
//   kho:live      broadcast: 'focus' {id,tab,loai,rid,c}, 'lock' {id,email,tab,rid,on}, and 'db' {t,op,loai} sent by the database on any change.
// What a person types into their add rows IS sent, live, in 'cells' messages (one row = its texts, each cut at 500 characters), so the others see
// it in read-only "ghost" rows like Google Sheets. It travels over the private kho:live channel to every signed-in app user; the RLS policies on
// realtime.messages ("kho send / receive", migration 008) are the access control. No other message (focus, afocus, lock, plock, res, act, presence)
// carries a value. Everything received is untrusted: shape and ranges checked here, shown with textContent only.
// Without realtime (file://, offline, a failing channel) none of this runs and the app works as before.
// ROOT IS INVISIBLE to everybody else (the owner's rule). Every message leaves through cxOut(): until admin.js has told us the role nothing
// leaves at all; root never tracks presence (so it is never listed or counted) and sends NO broadcast at all (no outline, name flag, ghost row,
// "đang nhập" row, and no lock / phiếu hold / code reservation either, not even without a name: the others never see an unnamed holder).
// Concurrent edits with root stay safe through the version column check and the database error codes. Root's own screen still shows everyone,
// by name, and root gives way on a clash of automatic codes. The role is never sent. (A root page loaded before this rule may still send
// unnamed holds until it is reloaded: the receiving code keeps handling those.)

const collab = {
  role: null,         // from admin.js (HOOKS.role); null = not known yet
  TRACK_MS: 7500,     // presence is tracked at most this often
  HB_MS: 20000,       // a hold is re-announced this often while its holder works (receivers count down from the seconds left it carries)
  IDLE_MS: 600000,    // a Sửa lock with no activity for this long is released
  REFRESH_MS: 3000,   // live refresh: events inside this window (it starts at the first one) become one reload
  SEL_MS: 150,        // my selection is sent at most this often
  FRESH_MS: 15000,    // a Số PXK the database just issued to me is held this long after the save
  fresh: new Map(),   // Số PXK -> ts: numbers issued to me
  seen: new Map(), tickT: null,
  recent: new Map(),  // 'tab:id' -> { email, ts }: who just released a Sửa lock (= probably saved that row)
  base: 2000,         // first retry delay (ms); doubles each time, capped at 60 s
  lastTrack: -1e12, lastSel: -1e12, sent: '', now: () => Date.now(),
  id: '', email: '', pch: null, lch: null, ok: {}, retries: 0,
  peers: new Map(),   // presence key -> { email, tab, loai, adds }
  plocks: new Map(),  // Số PXK -> { peer, email, ts }: phiếu held by someone else
  pmine: new Map(),   // Số PXK -> { ts, beat }: phiếu I hold
  locks: new Map(),   // 'tab:id' -> { peer, email, ts }
  cells: new Map(),   // 'peer|tab' -> { loai, rows: Map(ri -> [texts]), ts }: what that person has typed in their add rows (ghost rows)
  cdirty: new Set(), snapSig: {}, cT: null,
  afocus: new Map(),  // peer -> { tab, loai, ri, c, ts }: the cell they are in inside their add rows (row index in their add area, column number)
  lastAF: -1e12, lastAFs: '',
  focus: new Map(),   // peer -> { tab, loai, rid, c, ts }
  res: new Map(),     // peer -> { email, loai, codes: Set, ts }: the automatic Mã STT their open add rows hold
  resSent: '', resBeat: -1e12,
  acts: new Map(),    // 'peer|tab' -> { peer, email, tab, n, ts }: people with pending add rows
  amine: new Map(),   // tab -> { n, ts, beat }: my pending add rows, as announced
  mine: null,         // my Sửa lock { tab, id, ts, beat }
  delay: n => Math.min(60000, collab.base * 2 ** n),
  sweep() { // expire idle locks (and stale focus), release my own idle lock
    const t = collab.now();
    for (const [k, l] of collab.locks) if (t - l.ts >= collab.IDLE_MS) collab.locks.delete(k);
    for (const [k, f] of collab.focus) if (t - f.ts >= 60000) collab.focus.delete(k);
    for (const [k, f] of collab.afocus) if (t - f.ts >= 60000) collab.afocus.delete(k);
    for (const [k, u] of collab.cells) if (t - u.ts >= collab.IDLE_MS) collab.cells.delete(k);
    if (collab.mine && t - collab.mine.ts >= collab.IDLE_MS) collabRelease();
    for (const [k, l] of collab.plocks) if (t - l.ts >= collab.IDLE_MS) collab.plocks.delete(k);
    for (const [k, a] of collab.acts) if (t - a.ts >= collab.IDLE_MS) collab.acts.delete(k);
    for (const [k, r] of collab.res) if (t - r.ts >= 3.5 * collab.HB_MS) collab.res.delete(k); // its holder stopped re-announcing
    cxPaint();
    collabTouch(false);
  }
};

// ---------- untrusted input ----------
const cxStr = (v, n = 80) => typeof v === 'string' ? v.slice(0, n) : '';
const cxTabOf = v => typeof v === 'string' && Object.hasOwn(VIEWS, v) ? v : null;
const cxIdOf = v => typeof v === 'number' || typeof v === 'string' ? String(v).slice(0, 20) : null;
const cxAdds = v => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? Math.min(99, Math.max(0, n)) : 0; };
// A colour per person, from the e-mail. Saturated and mid-dark: white text on it, and it on a white or pale-blue cell, both keep >= 4.5:1.
// The hues skip the blues of the app's own selection and header, so it is never taken for the UI.
const CX_HUES = [0, 25, 45, 80, 130, 165, 270, 295, 320, 345];
function collabColor(s) {
  let h = 0;
  for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return 'hsl(' + CX_HUES[h % CX_HUES.length] + ',70%,28%)';
}
const CX_ANON = '#4b5563'; // a holder with no name: neutral grey, white text on it keeps 7.5:1
const cxColor = email => email ? collabColor(email) : CX_ANON;

// ---------- what may leave this client ----------
// The ONE gate for every broadcast. Returns the payload to send, or null (send nothing). Non-root: as is. Root: nothing at all (focus, afocus,
// cells, act, lock, plock, res and any event added later), so no holder with or without a name ever shows for the others. The data stays
// protected by the version check and the database error codes. Root's own clash on an automatic code is settled in cxResolve (root yields).
function cxOut(event, p) {
  if (!collab.role) return null; // who we are is not known yet: it could be root
  return collab.role === 'root' ? null : p;
}

// ---------- my state (what presence carries) ----------
function collabState() {
  const adds = {};
  for (const k in VIEWS) adds[k] = $$('#panel-' + k + ' tr.addrow').filter(r => r.dataset.dirty).length;
  return { email: collab.email, tab: state.tab, loai: state.loai, adds, locks: collab.mine ? [{ t: collab.mine.tab, id: collab.mine.id }] : [], pxks: [...collab.pmine.keys()].slice(0, 5) };
}
// Track presence when something changed, at most once per TRACK_MS (a change inside the window waits for it).
function collabTouch(active) {
  if (!collab.role) return; // role not known yet: announce nothing (the role hook calls this again)
  const tg = active && active.target; // an Event: only a touch inside an add row or a toolbar keeps the add-row activity alive
  cxSyncP(active !== false); // sweep passes false: a timer is not activity
  cxSyncRes();
  cxSyncAct(active !== false, !(tg && tg.closest) || !!tg.closest('tr.addrow, .toolbar'));
  if (!collab.ok.presence || !collab.pch || collab.role === 'root') return; // root is never tracked: it must not be listed or counted
  const s = JSON.stringify(collabState());
  if (s === collab.sent) return;
  const wait = collab.lastTrack + collab.TRACK_MS - collab.now();
  if (wait > 0) { if (!collab.tt) collab.tt = setTimeout(() => { collab.tt = null; collabTouch(false); }, wait); return; }
  clearTimeout(collab.tt); collab.tt = null;
  collab.lastTrack = collab.now(); collab.sent = s;
  try { Promise.resolve(collab.pch.track(JSON.parse(s))).catch(() => { }); } catch (e) { /* the channel is going away */ }
}
function cxSend(event, payload) {
  const out = collab.ok.live && collab.lch && cxOut(event, payload);
  if (!out) return;
  try { Promise.resolve(collab.lch.send({ type: 'broadcast', event, payload: out })).catch(() => { }); } catch (e) { /* ditto */ }
}

// ---------- Sửa row lock ----------
// A row is held by someone else when they have it open in Sửa, or (Xuất kho) when they hold its whole phiếu: a Sửa open on any line of
// the Số PXK, or add rows typed into it. The PXK series is shared by the 3 sổ, so a phiếu lock ignores the sổ. A phiếu with no Số PXK
// yet (empty or "#...") is held by row only. Only the Số PXK and the holder go over the wire, never typed values.
const cxPxk = v => typeof v === 'string' && v.trim() && v.trim()[0] !== '#' ? v.trim().slice(0, 40) : '';
function cxLock(key, id, row) {
  const t = collab.now(), l = collab.locks.get(key + ':' + id);
  if (l && l.peer !== collab.id && t - l.ts < collab.IDLE_MS) return l;
  const px = key === 'xk' && row ? cxPxk(row.so_pxk) : '', p = px && collab.plocks.get(px);
  return p && p.peer !== collab.id && t - p.ts < collab.IDLE_MS ? { ...p, pxk: px } : null;
}
// The phiếu other users hold right now (their add rows or Sửa; not expired) -> lists.js heldElsewhere / pxkHeldMsg. Mine are never in plocks.
function collabHeldPxk() {
  const t = collab.now();
  return new Set([...collab.plocks].filter(([, l]) => t - l.ts < collab.IDLE_MS).map(([k]) => k));
}
function collabHolder(so) { const l = collab.plocks.get(so); return l && collab.now() - l.ts < collab.IDLE_MS ? l.email || 'người khác' : ''; }
// A number the database just issued to me stays mine for FRESH_MS (while I finish the phiếu), even with no add row typed into it.
function collabIssued(so) { collab.fresh.set(so, collab.now()); collabTouch(); }
const cxLeft = ts => Math.max(0, Math.min(600, Math.ceil((ts + collab.IDLE_MS - collab.now()) / 1000)));
const cxTs = left => { const n = Math.trunc(Number(left)); return collab.now() - (Number.isFinite(n) && n >= 0 && n <= 600 ? collab.IDLE_MS - n * 1000 : 0); };
const cxName = e => (e || '').split('@')[0] || 'người khác';
// lists.js, at click time: true (and says so) when another user holds this row.
function collabBlocked(key, row) {
  const l = row && cxLock(key, row.id, row);
  if (l) toast((l.pxk ? 'Phiếu ' + l.pxk : 'Dòng này') + ' đang được ' + cxName(l.email) + ' giữ. Thử lại sau.');
  return !!l;
}
function collabHold(key, row) {
  const t = collab.now();
  collab.mine = { tab: key, id: row.id, pxk: key === 'xk' ? cxPxk(row.so_pxk) : '', ts: t, beat: t };
  cxSend('lock', { id: collab.id, email: collab.email, tab: key, rid: row.id, on: true, left: cxLeft(t) });
  collabTouch();
}
function collabRelease() {
  const m = collab.mine;
  if (!m) return;
  collab.mine = null;
  cxSend('lock', { id: collab.id, email: collab.email, tab: m.tab, rid: m.id, on: false });
  collabTouch(false); // letting go is not activity
}
// The phiếu I hold: the Số PXK of the line open in Sửa, and of my pending Xuất kho add rows. Told to the others on change, refreshed
// while I work (active), dropped after IDLE_MS without activity.
function cxSyncP(active) {
  const t = collab.now(), want = new Set(), say = (k, on, ts) => cxSend('plock', { id: collab.id, email: collab.email, pxk: k, on, left: on ? cxLeft(ts) : 0 });
  if (collab.mine && collab.mine.pxk) want.add(collab.mine.pxk);
  for (const [k, ts] of collab.fresh) { if (t - ts >= collab.FRESH_MS) collab.fresh.delete(k); else want.add(k); }
  for (const tr of $$('#panel-xk tr.addrow')) { const i = tr.dataset.dirty && $('[name=so_pxk]', tr), v = i && cxPxk(i.value); if (v) want.add(v); }
  for (const [k, h] of collab.pmine) if (!want.has(k) || t - h.ts >= collab.IDLE_MS) { collab.pmine.delete(k); say(k, false, h.ts); }
  if (!active) return;
  for (const k of want) {
    const h = collab.pmine.get(k);
    if (!h) { collab.pmine.set(k, { ts: t, beat: t }); say(k, true, t); }
    else { h.ts = t; if (t - h.beat >= collab.HB_MS) { h.beat = t; say(k, true, t); } }
  }
}
// Add rows per tab: announced as {tab, n, left} (a count, never what is typed) from the moment the area is open, typed in or not; kept alive
// while I interact in it (area: the event was in an add row or a toolbar, or no event at all = the app opened / closed rows), dropped when the
// rows are gone and after IDLE_MS without interaction there, so a forgotten untouched row does not show forever.
function cxSyncAct(active, area) {
  const t = collab.now();
  for (const k in VIEWS) {
    const n = $$('#panel-' + k + ' tr.addrow').length, h = collab.amine.get(k), say = (m, ts) => cxSend('act', { id: collab.id, email: collab.email, tab: k, n: m, left: m ? cxLeft(ts) : 0 });
    if (h && (!n || t - h.ts >= collab.IDLE_MS)) { collab.amine.delete(k); say(0); delete collab.snapSig[k]; }
    else if (n && active) {
      if (!h) { if (area) { collab.amine.set(k, { n, ts: t, beat: t }); say(n, t); cxSnap(true); } }
      else { if (area || h.n !== n) h.ts = t; if (h.n !== n || t - h.beat >= collab.HB_MS) { h.n = n; h.beat = t; say(n, h.ts); cxSnap(true); } }
    }
  }
}
function cxActive() { // typing in the Sửa dialog keeps my lock alive; others are told once a minute
  const m = collab.mine;
  if (!m) return;
  m.ts = collab.now();
  if (m.ts - m.beat >= collab.HB_MS) { m.beat = m.ts; cxSend('lock', { id: collab.id, email: collab.email, tab: m.tab, rid: m.id, on: true, left: cxLeft(m.ts) }); }
}

// ---------- automatic Mã STT reservations (Lệnh SX add rows) ----------
// Each client announces the codes the app gave its open add rows (dataset.seeded, never typed text) as {loai, codes}, again every HB_MS.
// Seeding skips codes others hold (entry.js seedStt). If two seeded rows still got the same code, the holder whose key
// (e-mail, then client id) sorts later renumbers and the other keeps it. A typed or pasted code is never changed, only flagged.
function cxMyCodes() {
  if (typeof addRows !== 'function') return [];
  return addRows('lsx').map(tr => [normStt(($('[name=ma_stt]', tr) || {}).value), tr.dataset.seeded]).filter(([c, sd]) => c && sd === c).map(([c]) => c).slice(0, 200);
}
function cxSyncRes() {
  const t = collab.now(), codes = cxMyCodes(), s = JSON.stringify([state.loai, codes]);
  if (!collab.on || (s === collab.resSent && !(codes.length && t - collab.resBeat >= collab.HB_MS))) return;
  collab.resSent = s; collab.resBeat = t;
  cxSend('res', { id: collab.id, email: collab.email, loai: state.loai, codes });
}
// entry.js: codes other users hold in this sổ
function collabReserved(loai) {
  const out = new Set();
  for (const r of collab.res.values()) if (r.loai === loai && collab.now() - r.ts < 3.5 * collab.HB_MS) r.codes.forEach(c => out.add(c));
  return out;
}
// entry.js: my add rows changed (a code seeded, rows saved or cancelled): announce and re-check, once per task
function collabReserve() {
  if (!collab.on || collab.resT) return;
  collab.resT = setTimeout(() => { collab.resT = null; cxSyncRes(); cxResolve(); cxSnap(); }, 0);
}
function cxResolve() {
  if (!collab.on || typeof addRows !== 'function') return;
  const mine = collab.email + '\n' + collab.id;
  for (const tr of addRows('lsx')) {
    const code = normStt(($('[name=ma_stt]', tr) || {}).value);
    let other = null, give = false;
    for (const [peer, r] of collab.res) {
      if (!code || r.loai !== state.loai || !r.codes.has(code)) continue;
      other = r;
      // root announces nothing, so the others cannot give way to it: root always does
      if (tr.dataset.seeded === code && (collab.role === 'root' || mine > r.email + '\n' + peer)) give = true;
    }
    if (give) { reseedRow(tr); continue; }
    let w = $('.cx-clash', tr);
    if (other && !tr.dataset.seeded) { // typed or pasted: leave it, warn
      if (!w) { w = document.createElement('span'); w.className = 'cx-clash'; w.setAttribute('role', 'status'); $('td.act', tr).append(w); }
      w.textContent = 'đang trùng với dòng đang nhập của ' + cxName(other.email);
    } else if (w) w.remove();
  }
}
function cxOnRes(p) {
  if (!p || typeof p !== 'object' || p.id === collab.id || typeof p.id !== 'string') return;
  const codes = new Set((Array.isArray(p.codes) ? p.codes.slice(0, 200) : []).filter(c => typeof c === 'string' && /^[A-Z0-9-]{1,20}$/.test(c))), peer = collab.peers.get(p.id);
  if (codes.size) { const email = peer ? peer.email : cxStr(p.email); collab.res.set(p.id.slice(0, 64), { email, anon: !email, loai: cxStr(p.loai, 8), codes, ts: collab.now() }); }
  else collab.res.delete(p.id.slice(0, 64));
  cxResolve();
}

// ---------- receiving ----------
function cxSync() {
  const st = collab.pch ? collab.pch.presenceState() : {}, next = new Map();
  for (const key in st) {
    const m = key !== collab.id && Array.isArray(st[key]) && st[key][st[key].length - 1];
    if (!m || typeof m !== 'object') continue;
    const adds = {}, a = m.adds && typeof m.adds === 'object' ? m.adds : {};
    for (const k in VIEWS) adds[k] = cxAdds(a[k]);
    const p = { email: cxStr(m.email), tab: cxTabOf(m.tab), loai: cxStr(m.loai, 8), adds };
    next.set(key, p);
    if (!collab.peers.has(key) && Array.isArray(m.pxks)) { // ...and the phiếu it already holds
      for (const x of m.pxks.slice(0, 5)) { const px = cxPxk(x); if (px && !collab.plocks.has(px)) collab.plocks.set(px, { peer: key, email: p.email, ts: collab.now() }); }
    }
    if (!collab.peers.has(key) && Array.isArray(m.locks)) { // a peer seen for the first time: the locks it already holds
      for (const l of m.locks.slice(0, 5)) {
        const tab = l && cxTabOf(l.t), id = l && cxIdOf(l.id);
        if (tab && id != null && !collab.locks.has(tab + ':' + id)) collab.locks.set(tab + ':' + id, { peer: key, email: p.email, ts: collab.now() });
      }
    }
  }
  // its owner left (a holder with no name is an OLD root page and was never in presence: it ends by its own message or by the clock)
  for (const [k, l] of collab.locks) if (!l.anon && !next.has(l.peer)) collab.locks.delete(k);
  for (const [k, l] of collab.plocks) if (!l.anon && !next.has(l.peer)) collab.plocks.delete(k);
  for (const [k, a] of collab.acts) if (!next.has(a.peer)) collab.acts.delete(k);
  for (const [k, r] of collab.res) if (!r.anon && !next.has(k)) collab.res.delete(k);
  for (const k of collab.focus.keys()) if (!next.has(k)) collab.focus.delete(k);
  for (const k of collab.afocus.keys()) if (!next.has(k)) collab.afocus.delete(k);
  for (const k of collab.cells.keys()) if (!next.has(k.split('|')[0])) collab.cells.delete(k);
  collab.peers = next;
  collab.synced = true; // joins and leaves are announced from the 2nd sync on (the first one after login is the silent baseline)
  cxPaint();
  cxResolve();
}
// A remote selection: the cell (rid, c) and the opposite corner (rid2, c2) of a range. Only coordinates, never cell text.
function cxOnFocus(p) {
  if (!p || typeof p !== 'object' || p.id === collab.id || typeof p.id !== 'string') return;
  const tab = cxTabOf(p.tab), rid = cxIdOf(p.rid), c = Math.trunc(Number(p.c)), good = n => Number.isFinite(n) && n >= 0 && n <= 99;
  if (!tab || rid == null || !good(c)) collab.focus.delete(p.id.slice(0, 64));
  else {
    const rid2 = cxIdOf(p.rid2), c2 = Math.trunc(Number(p.c2));
    collab.focus.set(p.id.slice(0, 64), { tab, loai: cxStr(p.loai, 8), rid, c, rid2: rid2 == null ? rid : rid2, c2: good(c2) ? c2 : c, ts: collab.now() });
  }
  cxPaint();
}
// A remote add-row cell: which of their add rows (0 = the first) and which column. Only two small numbers, never text.
function cxOnAFocus(p) {
  if (!p || typeof p !== 'object' || p.id === collab.id || typeof p.id !== 'string') return;
  const tab = cxTabOf(p.tab), ri = Math.trunc(Number(p.ri)), c = Math.trunc(Number(p.c)), good = n => Number.isFinite(n) && n >= 0 && n <= 99;
  if (!tab || !good(ri) || !good(c)) collab.afocus.delete(p.id.slice(0, 64));
  else collab.afocus.set(p.id.slice(0, 64), { tab, loai: cxStr(p.loai, 8), ri, c, ts: collab.now() });
  cxPaint();
}
// A remote person's add rows: [[row index, [text per column]]], full = forget what I had of them in this tab first (a snapshot).
function cxOnCells(p) {
  if (!p || typeof p !== 'object' || p.id === collab.id || typeof p.id !== 'string' || !Array.isArray(p.rows)) return;
  const tab = cxTabOf(p.tab);
  if (!tab) return;
  const k = p.id.slice(0, 64) + '|' + tab;
  let u = collab.cells.get(k);
  if (!u || p.full === true) { u = { loai: '', rows: new Map(), ts: 0 }; collab.cells.set(k, u); }
  u.loai = cxStr(p.loai, 8); u.ts = collab.now();
  for (const r of p.rows.slice(0, 50)) {
    if (!Array.isArray(r) || !Array.isArray(r[1])) continue;
    const ri = Math.trunc(Number(r[0]));
    if (!(ri >= 0 && ri < 200) || (!u.rows.has(ri) && u.rows.size >= 200)) continue;
    u.rows.set(ri, r[1].slice(0, 60).map(x => typeof x === 'string' ? x.slice(0, 500) : ''));
  }
  cxPaint();
}
function cxOnLock(p) {
  if (!p || typeof p !== 'object' || p.id === collab.id || typeof p.id !== 'string') return;
  const tab = cxTabOf(p.tab), rid = cxIdOf(p.rid), k = tab + ':' + rid;
  if (!tab || rid == null) return;
  if (p.on === true) {
    const peer = collab.peers.get(p.id), email = peer ? peer.email : cxStr(p.email);
    collab.locks.set(k, { peer: p.id, email, anon: !email, ts: cxTs(p.left) });
  } else if (collab.locks.has(k) && collab.locks.get(k).peer === p.id) {
    collab.recent.set(k, { email: collab.locks.get(k).email, ts: collab.now() });
    collab.locks.delete(k);
  }
  cxPaint();
}
function cxOnPLock(p) {
  const px = p && typeof p === 'object' && p.id !== collab.id && typeof p.id === 'string' && cxPxk(p.pxk);
  if (!px) return;
  if (p.on === true) {
    const peer = collab.peers.get(p.id), email = peer ? peer.email : cxStr(p.email);
    collab.plocks.set(px, { peer: p.id, email, anon: !email, ts: cxTs(p.left) });
  } else if (collab.plocks.has(px) && collab.plocks.get(px).peer === p.id) collab.plocks.delete(px);
  cxPaint();
}
function cxOnAct(p) {
  if (!p || typeof p !== 'object' || p.id === collab.id || typeof p.id !== 'string') return;
  const tab = cxTabOf(p.tab), n = cxAdds(p.n), k = p.id.slice(0, 64) + '|' + tab;
  if (!tab) return;
  if (n) { const peer = collab.peers.get(p.id), email = peer ? peer.email : cxStr(p.email); if (email) collab.acts.set(k, { peer: p.id, email, tab, n, ts: cxTs(p.left) }); } // no name = hidden: no "đang nhập" row
  else { collab.acts.delete(k); collab.afocus.delete(p.id.slice(0, 64)); collab.cells.delete(k); }
  cxPaint();
}
function cxOnDb(p) {
  if (!p || typeof p !== 'object') return;
  bcStale(); // any change, any sổ: the remembered reports are out of date (they are fetched again when shown)
  const so = state.tab === 'baocao' ? $('#bc-loai').value : state.loai; // the sổ the visible screen is about ('' = all)
  if (p.loai != null && so && p.loai !== so) return;
  if (!collab.dt) collab.dt = setTimeout(() => { collab.dt = null; cxRefresh(); }, collab.REFRESH_MS);
}
// Reload what is on screen. Rows being typed live outside the loaded rows (loadList keeps them); a Sửa dialog is left alone until it closes.
function cxRefresh() {
  if ($('#dlg').open || cellSel.drag || document.visibilityState === 'hidden') { collab.later = true; for (const k in state.lists) state.lists[k].stale = true; bcStale(); return; } // a hidden browser tab reloads when it is shown again
  collab.later = false;
  for (const k in state.lists) state.lists[k].stale = true;
  bcStale();
  const key = state.tab, before = VIEWS[key] ? new Map(state.lists[key].rows.map(r => [String(r.id), String(r.version)])) : null;
  if (before) loadList(key).then(() => cxFlash(key, before));
  else if (key === 'baocao') loadBc();
}
// Rows another user changed or added flash in that user's colour (whoever just closed Sửa on the row; else amber).
function cxFlash(key, before) {
  const t = collab.now();
  for (const tr of $$('#panel-' + key + ' tbody tr[data-id]')) {
    if (before.get(tr.dataset.id) === tr.dataset.ver) continue;
    const r = collab.recent.get(key + ':' + tr.dataset.id);
    tr.style.setProperty('--cx', r && t - r.ts < 60000 ? cxColor(r.email) : '#8a5a00');
    tr.classList.add('cx-flash');
    setTimeout(() => { tr.classList.remove('cx-flash'); tr.style.removeProperty('--cx'); }, 1600);
  }
  for (const [k, r] of collab.recent) if (t - r.ts >= 60000) collab.recent.delete(k);
}

// ---------- screen ----------
function cxEnsureUi() {
  if ($('#cx-strip')) return;
  const strip = document.createElement('span');
  strip.id = 'cx-strip'; strip.className = 'cx-strip'; strip.setAttribute('role', 'group'); strip.setAttribute('aria-label', 'Đang trực tuyến');
  const dot = document.createElement('span');
  dot.id = 'cx-dot'; dot.className = 'cx-dot'; dot.dataset.s = 'off';
  strip.append(dot);
  const live = document.createElement('span'); // announces when someone starts or stops, never the ticking seconds
  live.id = 'cx-live'; live.className = 'sr-only'; live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');
  strip.append(live);
  $('.topbar .user').prepend(strip);
  const ol = document.createElement('section'); // the sidebar block "Đang trực tuyến (N)"
  ol.id = 'cx-online'; ol.className = 'cx-online'; ol.hidden = true;
  $('#side').append(ol);
  for (const k in VIEWS) {
    const a = document.createElement('span');
    a.className = 'cx-adds'; a.hidden = true; a.setAttribute('role', 'status');
    $('#panel-' + k + ' .toolbar').append(a);
    new MutationObserver(recs => { if (recs.some(r => [...r.addedNodes, ...r.removedNodes].some(n => !(n.classList && (n.classList.contains('cx-act') || n.classList.contains('cx-ghost')))))) cxPaint(); }).observe($('#panel-' + k + ' tbody'), { childList: true }); // a reloaded list: draw locks and outlines again
  }
  $('#dlg').addEventListener('close', () => { collabRelease(); if (collab.later) cxRefresh(); });
  $('#dlg').addEventListener('input', cxActive);
  $('#dlg').addEventListener('keydown', cxActive);
  document.addEventListener('input', collabTouch);
  document.addEventListener('keydown', collabTouch);
  document.addEventListener('input', cxResolve); // a typed code may now clash with someone's
  document.addEventListener('click', collabTouch);
  for (const ev of ['mousedown', 'mousemove', 'mouseup', 'keydown']) document.addEventListener(ev, cxSelSoon);
  document.addEventListener('focusin', cxAFSoon);
  document.addEventListener('input', cxCellsInput);
  document.addEventListener('paste', () => setTimeout(cxSnap, 0)); // a paste writes many cells without input events
  document.addEventListener('focusout', () => setTimeout(cxAFSoon, 0)); // the new focus is known only after this event
  for (const ev of ['keydown', 'click', 'input']) document.addEventListener(ev, () => setTimeout(cxAFSoon, 0)); // rows opened, closed or moved
  addEventListener('resize', cxPaint);
  addEventListener('pagehide', collabRelease);
  document.addEventListener('visibilitychange', () => { // back from a hidden tab: catch up on what was held back
    if (document.visibilityState !== 'visible' || !collab.on) return;
    if (collab.later) cxRefresh();
    cxSelSend(); cxAFSend();
  });
  setInterval(collab.sweep, 15000);
}

function cxStatus() {
  const dot = $('#cx-dot');
  if (!dot) return;
  const s = !collab.pch || collab.rt ? 'off' : collab.ok.presence && collab.ok.live ? 'ok' : 'wait';
  dot.dataset.s = s;
  dot.title = s === 'ok' ? 'Đang trực tuyến cùng mọi người' : s === 'wait' ? 'Đang kết nối…' : 'Không có kết nối trực tuyến. Vẫn làm việc bình thường, nhưng chưa thấy người khác.';
}

function cxPaint() {
  const strip = $('#cx-strip');
  if (!strip) return;
  cxStatus();
  // who is online: me first, then each other e-mail once
  $$('.cx-av, .cx-more', strip).forEach(e => e.remove());
  const seen = new Set(), people = [];
  if (collab.on) for (const e of [collab.email, ...[...collab.peers.values()].map(p => p.email)]) if (e && !seen.has(e)) { seen.add(e); people.push(e); }
  for (const e of people.slice(0, 6)) {
    const a = document.createElement('span');
    a.className = 'cx-av'; a.textContent = ([...e][0] || '?').toUpperCase(); a.title = shortId(e) + (e === collab.email ? ' (bạn)' : '');
    a.style.setProperty('--cx', collabColor(e));
    strip.append(a);
  }
  if (people.length > 6) { const m = document.createElement('span'); m.className = 'cx-more'; m.textContent = '+' + (people.length - 6); strip.append(m); }
  // per list: row locks, other people's cells, pending add rows
  for (const k in VIEWS) {
    const p = $('#panel-' + k);
    $$('.cx-sel, .cx-badge, tr.cx-act, tr.cx-ghost', p).forEach(e => e.remove());
    $$('tr.cx-locked', p).forEach(e => { e.classList.remove('cx-locked'); e.style.removeProperty('--cx'); });
    $$('button[data-cx]', p).forEach(b => { b.disabled = false; b.title = ''; delete b.dataset.cx; });
    const rows = $$('tbody tr[data-id]', p), placed = new Set(), tb = $('tbody', p), ncol = $$('thead th', p).length;
    const actRow = (who, color, a, b, until, key) => { // "[tên] đang ..." + a countdown to the end of the hold
      const tr = document.createElement('tr'), td = document.createElement('td'), n = document.createElement('b'), t1 = document.createElement('span'), cd = document.createElement('span');
      tr.className = 'cx-act'; tr.dataset.cx = key; tr.style.setProperty('--cx', color); td.colSpan = ncol;
      if (!who) tr.dataset.anon = '1'; // a holder with no name (root): shown, never announced
      n.textContent = cxName(who) + ' ' + a; t1.textContent = ' ' + b;
      cd.className = 'cx-cd'; cd.setAttribute('aria-live', 'off'); cd.dataset.until = until; cd.textContent = cxCd(until);
      td.append(n, t1, cd); tr.append(td);
      return tr;
    };
    const ghosts = a => Array.from({ length: Math.min(a.n, 20) }, (_, i) => { // read-only stand-ins for their add rows: same columns, empty, tinted
      const tr = document.createElement('tr');
      tr.className = 'cx-ghost'; tr.setAttribute('aria-hidden', 'true'); tr.dataset.cx = a.peer; tr.dataset.i = i; tr.style.setProperty('--cx', collabColor(a.email || a.peer));
      const u = collab.cells.get(a.peer.slice(0, 64) + '|' + a.tab), texts = (u && u.loai === (collab.peers.get(a.peer) || { loai: u.loai }).loai && u.rows.get(i)) || [];
      for (let j = 0; j < ncol; j++) { const td = document.createElement('td'); if (!j) td.className = 'act'; else td.textContent = texts[j - 1] || ''; tr.append(td); }
      return tr;
    });
    for (const a of [...collab.acts.values()].reverse()) if (a.tab === k && collab.now() - a.ts < collab.IDLE_MS && (collab.peers.get(a.peer) || { loai: state.loai }).loai === state.loai)
      tb.prepend(actRow(a.email, collabColor(a.email || a.peer), 'đang nhập', a.n + ' dòng', a.ts + collab.IDLE_MS, 'a:' + a.peer + a.tab), ...ghosts(a));
    for (const tr of rows) {
      const l = cxLock(k, tr.dataset.id, state.lists[k].rows[+tr.dataset.r]);
      if (!l) continue;
      tr.classList.add('cx-locked');
      tr.style.setProperty('--cx', cxColor(l.email));
      $$('button[data-act=edit], button[data-act=del]', tr).forEach(b => { b.disabled = true; b.dataset.cx = '1'; b.title = 'Đang được ' + (shortId(l.email) || 'người khác') + ' giữ'; });
      const bd = document.createElement('span'); // a visible badge, not only a tooltip
      bd.className = 'cx-badge'; bd.textContent = 'đang được ' + cxName(l.email) + ' giữ';
      $('td.act', tr).append(bd);
      const hk = l.pxk ? 'p:' + l.pxk : 'r:' + k + tr.dataset.id; // the first line of each hold gets the "đang giữ ... còn" row above it
      if (!placed.has(hk)) { placed.add(hk); tr.before(actRow(l.email, cxColor(l.email), 'đang giữ', l.pxk ? 'phiếu ' + l.pxk : 'dòng ' + (tr.dataset.r * 1 + 1), l.ts + collab.IDLE_MS, hk)); }
    }
    // other people's selections: a box over the cells with a name flag, inside the scroller (so it scrolls with the rows and is clipped by it)
    const wrap = $('.table-wrap', p), taken = new Map();
    const outline = (peer, A, B) => {
      const w = wrap.getBoundingClientRect(), ra = A.getBoundingClientRect(), rb = B.getBoundingClientRect();
      const x = Math.min(ra.left, rb.left) - w.left - wrap.clientLeft + wrap.scrollLeft, y = Math.min(ra.top, rb.top) - w.top - wrap.clientTop + wrap.scrollTop;
      const wd = Math.max(ra.right, rb.right) - Math.min(ra.left, rb.left), ht = Math.max(ra.bottom, rb.bottom) - Math.min(ra.top, rb.top);
      const same = [x, y, wd, ht].map(Math.round).join(), n = taken.get(same) || 0, g = n * 3; // the same cells again: a bigger box, so both outlines show
      taken.set(same, n + 1);
      const pr = collab.peers.get(peer), em = pr && pr.email || '', el = document.createElement('div'), fl = document.createElement('span');
      el.className = 'cx-sel';
      el.style.cssText = 'left:' + (x - g) + 'px;top:' + (y - g) + 'px;width:' + (wd + 2 * g) + 'px;height:' + (ht + 2 * g) + 'px';
      el.style.setProperty('--cx', collabColor(em || peer));
      fl.className = 'cx-flag'; fl.textContent = (em.split('@')[0] || '?').slice(0, 20);
      el.append(fl);
      wrap.append(el);
    };
    for (const [peer, f] of collab.focus) {
      if (f.tab !== k || f.loai !== state.loai || !wrap) continue;
      const at = (rid, c) => { const tr = rows.find(r => r.dataset.id === rid); return tr && tr.cells[c + 1]; }; // column 0 = Sửa / Xóa
      let A = at(f.rid, f.c), B = at(f.rid2, f.c2);
      if (!A && !B) continue;
      outline(peer, A || B, B || A);
    }
    for (const [peer, f] of collab.afocus) { // their cell inside their add rows: on the ghost row of that index
      if (f.tab !== k || f.loai !== state.loai || !wrap) continue;
      const g = $$('tr.cx-ghost', p).find(r => r.dataset.cx === peer && +r.dataset.i === f.ri), cell = g && g.cells[f.c + 1];
      if (cell) outline(peer, cell, cell);
    }
    let n = 0;
    const who = [];
    for (const pr of collab.peers.values()) if (pr.loai === state.loai && pr.adds[k]) { n += pr.adds[k]; who.push(pr.email); }
    const el = $('.cx-adds', p);
    if (el) { el.hidden = !n; el.textContent = n ? 'đang nhập ' + n + ' dòng' : ''; el.title = who.map(shortId).join(', '); }
  }
  cxOnline();
  // announce a hold or add-row activity when it starts or ends (the countdown itself is aria-live off)
  const now = new Map($$('tr.cx-act:not([data-anon])').map(r => [r.dataset.cx, $('b', r).textContent + $('b', r).nextSibling.textContent]));
  for (const [k, t] of now) if (!collab.seen.has(k)) cxSay(t);
  for (const [k, t] of collab.seen) if (!now.has(k)) cxSay(t.split(' ')[0] + ' đã xong');
  collab.seen = now;
  // one shared 1 s timer, only while a countdown is on screen
  if ($$('.cx-cd').length) { if (!collab.tickT) collab.tickT = setInterval(cxTick, 1000); }
  else { clearInterval(collab.tickT); collab.tickT = null; }
}
// ---------- sidebar: who else is online and what they are doing ----------
// From presence and the hold / add-row announcements already broadcast: never typed text. Names go in with textContent.
function cxDoing(key) {
  const rowOf = (tab, id) => { const r = state.lists[tab] && state.lists[tab].rows.find(x => String(x.id) === String(id)); return r && r.ma_stt; };
  const px = [...collab.plocks].find(([, l]) => l.peer === key), lk = [...collab.locks].find(([, l]) => l.peer === key), ad = [...collab.acts.values()].find(a => a.peer === key);
  if (px && ad) return 'đang thêm phiếu · giữ ' + px[0];
  if (px) return 'đang sửa phiếu ' + px[0];
  if (lk) { const [tab, id] = lk[0].split(':'), m = rowOf(tab, id); return 'đang sửa dòng' + (m ? ' ' + m : ''); }
  if (ad) return 'đang thêm ' + ad.n + ' dòng';
  return 'đang xem';
}
function cxOnline() {
  const box = $('#cx-online');
  if (!box) return;
  const people = new Map(); // one entry per e-mail (a second tab of the same account is the same person here)
  if (collab.on) for (const [key, p] of collab.peers) if (p.email && !people.has(p.email)) people.set(p.email, cxDoing(key));
  box.hidden = !people.size;
  box.replaceChildren();
  const names = [...people.keys()].map(cxName);
  if (collab.olSeen) { // join / leave, announced politely; the first sync after login is silent
    for (const e of people.keys()) if (!collab.olSeen.has(e)) cxSay(cxName(e) + ' vừa vào');
    for (const e of collab.olSeen) if (!people.has(e)) cxSay(cxName(e) + ' đã rời');
  }
  collab.olSeen = collab.on && collab.synced ? new Set(people.keys()) : null;
  if (!people.size) return;
  const n = people.size + 1, label = 'Đang trực tuyến (' + n + ')';
  box.setAttribute('aria-label', label + ': ' + names.join(', '));
  box.title = label + ': ' + names.join(', ');
  const t = document.createElement('p'), dot = document.createElement('span'), tt = document.createElement('span'), cn = document.createElement('span'), ul = document.createElement('ul');
  t.className = 'cx-ol-title'; dot.className = 'cx-ol-dot'; tt.className = 'cx-ol-t'; cn.className = 'cx-ol-n';
  tt.textContent = label; cn.textContent = n; ul.className = 'cx-ol-list';
  t.append(dot, tt, cn);
  const all = [...people];
  for (const [e, what] of all.slice(0, 5)) {
    const li = document.createElement('li'), av = document.createElement('span'), nm = document.createElement('span'), wh = document.createElement('span');
    av.className = 'cx-ol-av'; av.setAttribute('aria-hidden', 'true'); av.textContent = ([...e][0] || '?').toUpperCase(); av.style.setProperty('--cx', collabColor(e));
    nm.className = 'cx-ol-name'; nm.textContent = cxName(e);
    wh.className = 'cx-ol-what'; wh.textContent = what; // aria-live is off: only join / leave are announced
    li.append(av, nm, wh);
    ul.append(li);
  }
  if (all.length > 5) { const m = document.createElement('li'); m.className = 'cx-ol-more'; m.textContent = '+' + (all.length - 5) + ' nữa'; ul.append(m); }
  box.append(t, ul);
}
const cxSay = t => { const l = $('#cx-live'); if (l) l.textContent = t; };
function cxCd(until) {
  const s = Math.max(0, Math.ceil((until - collab.now()) / 1000));
  return ' \u00b7 còn ' + pad2(Math.floor(s / 60)) + ':' + pad2(s % 60);
}
function cxTick() {
  const els = $$('.cx-cd');
  if (!els.length) { clearInterval(collab.tickT); collab.tickT = null; return; }
  let over = false;
  for (const e of els) { e.textContent = cxCd(+e.dataset.until); if (+e.dataset.until <= collab.now()) over = true; }
  if (over) cxPaint(); // a hold that ran out disappears
}
collab.tick1 = cxTick;

// My own selection (cellSel in core.js) as row ids and column numbers, never cell text. Sent at most every SEL_MS, only when it changed;
// no selection (cleared, other tab) is sent as rid null.
function cxMySel() {
  const c = cellSel, ls = state.lists[c.key];
  if (!collab.on || !c.a || !c.b || c.key !== state.tab || !ls) return null;
  const a = ls.rows[c.a.r], b = ls.rows[c.b.r];
  return a && b ? { tab: c.key, rid: a.id, c: c.a.c, rid2: b.id, c2: c.b.c } : null;
}
function cxSelSend() {
  clearTimeout(collab.selT); collab.selT = null;
  if (document.visibilityState === 'hidden' && !collab.bye) return; // nobody is looking: the outline is sent when the tab is shown again
  collab.lastSel = collab.now();
  const p = { id: collab.id, tab: null, loai: state.loai, rid: null, c: null, ...cxMySel() }, s = JSON.stringify(p);
  if (s === collab.lastFocus) return;
  collab.lastFocus = s;
  cxSend('focus', p);
}
// My cell inside my add rows: the index of the row among my add rows and the column number. Never text. Sent at most every SEL_MS.
function cxMyAF() {
  const el = document.activeElement, tr = collab.on && el && el.closest && el.closest('tr.addrow'), pan = tr && tr.closest('[id^=panel-]');
  if (!pan || pan.hidden) return null;
  const tab = pan.id.slice(6), td = el.closest('td'), ri = addRows(tab).indexOf(tr), c = td ? td.cellIndex - 1 : -1;
  return ri >= 0 && c >= 0 && cxTabOf(tab) ? { tab, ri, c } : null;
}
function cxAFSend() {
  clearTimeout(collab.afT); collab.afT = null;
  if (document.visibilityState === 'hidden' && !collab.bye) return;
  collab.lastAF = collab.now();
  const p = { id: collab.id, tab: null, loai: state.loai, ri: null, c: null, ...cxMyAF() }, s = JSON.stringify(p);
  if (s === collab.lastAFs) return;
  collab.lastAFs = s;
  cxSend('afocus', p);
}
function cxAFSoon() {
  if (!collab.on) return;
  const wait = collab.lastAF + collab.SEL_MS - collab.now();
  if (wait <= 0) cxAFSend(); else if (!collab.afT) collab.afT = setTimeout(cxAFSend, wait);
}
// ---------- what I type in my add rows, live ----------
const CX_CELL = 500, CX_ROWS = 50, CX_MAX = 200000;
const cxRowTexts = tr => $$('td', tr).slice(1).map(td => { const i = $('input', td); return i ? i.value.slice(0, CX_CELL) : ''; });
function cxSendRows(tab, items, full) { // items: [[row index, texts]], 50 rows to a message; one too big is dropped, never thrown
  for (let i = 0; i < Math.max(1, items.length); i += CX_ROWS) {
    const p = { id: collab.id, email: collab.email, tab, loai: state.loai, rows: items.slice(i, i + CX_ROWS) };
    if (i === 0 && full) p.full = true;
    let n = 0;
    try { n = JSON.stringify(p).length; } catch (e) { continue; }
    if (n <= CX_MAX) cxSend('cells', p);
  }
}
// Every add row of every tab, as a snapshot (a new row, a paste, a seeded code, the re-announce): late joiners and reconnects converge.
function cxSnap(force) {
  if (!collab.on || typeof addRows !== 'function') return;
  for (const k in VIEWS) {
    const rows = addRows(k).slice(0, 200);
    if (!rows.length) { delete collab.snapSig[k]; continue; }
    const items = rows.map((tr, i) => [i, cxRowTexts(tr)]), sig = JSON.stringify(items);
    if (!force && collab.snapSig[k] === sig) continue;
    collab.snapSig[k] = sig;
    cxSendRows(k, items, true);
  }
}
function cxCellsFlush() { // the rows typed in since the last flush, with their latest values
  collab.cT = null;
  const by = {};
  for (const tr of collab.cdirty) {
    const pan = tr.isConnected && tr.closest('[id^=panel-]'), k = pan && pan.id.slice(6), i = k ? addRows(k).indexOf(tr) : -1;
    if (i >= 0 && i < 200) (by[k] = by[k] || []).push([i, cxRowTexts(tr)]);
  }
  collab.cdirty.clear();
  for (const k in by) cxSendRows(k, by[k], false);
}
function cxCellsInput(e) { // trailing throttle: at most one message per CX_FLUSH ms, carrying the last value of every row touched
  const tr = collab.on && e.target.closest && e.target.closest('tr.addrow');
  if (!tr) return;
  collab.cdirty.add(tr);
  if (!collab.cT) collab.cT = setTimeout(cxCellsFlush, 100);
}
function cxSelSoon() {
  if (!collab.on) return;
  const wait = collab.lastSel + collab.SEL_MS - collab.now();
  if (wait <= 0) cxSelSend(); else if (!collab.selT) collab.selT = setTimeout(cxSelSend, wait);
}

// ---------- connect / retry ----------
function cxConnect() {
  cxDisconnect();
  if (!db || typeof db.channel !== 'function') return cxPaint(); // no realtime: work alone
  try {
    try { if (db.realtime && db.realtime.setAuth) db.realtime.setAuth(); } catch (e) { /* the client keeps its own token */ }
    const p = db.channel('kho:presence', { config: { private: true, presence: { key: collab.id } } });
    const l = db.channel('kho:live', { config: { private: true, broadcast: { self: false } } });
    collab.pch = p; collab.lch = l;
    p.on('presence', { event: 'sync' }, cxSync);
    l.on('broadcast', { event: 'focus' }, m => cxOnFocus(m && m.payload));
    l.on('broadcast', { event: 'afocus' }, m => cxOnAFocus(m && m.payload));
    l.on('broadcast', { event: 'cells' }, m => cxOnCells(m && m.payload));
    l.on('broadcast', { event: 'lock' }, m => cxOnLock(m && m.payload));
    l.on('broadcast', { event: 'res' }, m => cxOnRes(m && m.payload));
    l.on('broadcast', { event: 'act' }, m => cxOnAct(m && m.payload));
    l.on('broadcast', { event: 'plock' }, m => cxOnPLock(m && m.payload));
    l.on('broadcast', { event: 'db' }, m => cxOnDb(m && m.payload));
    p.subscribe(s => cxOnStatus('presence', s, p));
    l.subscribe(s => cxOnStatus('live', s, l));
  } catch (e) {
    console.error('collab connect', e && e.message);
    cxFail();
  }
  cxPaint();
}
// Both channels are up (or the role has just become known): the others forgot what I held, say it all again.
function cxAnnounce() {
  collab.sent = ''; collab.lastTrack = -1e12;
  collab.resSent = ''; collab.pmine = new Map(); collab.amine = new Map();
  collabTouch();
  if (collab.mine) cxSend('lock', { id: collab.id, email: collab.email, tab: collab.mine.tab, rid: collab.mine.id, on: true, left: cxLeft(collab.mine.ts) });
}
function cxOnStatus(which, s, ch) {
  if (ch !== (which === 'presence' ? collab.pch : collab.lch)) return; // an old channel
  if (s === 'SUBSCRIBED') {
    collab.ok[which] = true;
    if (collab.ok.presence && collab.ok.live) { collab.retries = 0; cxAnnounce(); }
  } else if (s === 'CHANNEL_ERROR' || s === 'CLOSED' || s === 'TIMED_OUT') {
    collab.ok[which] = false;
    cxFail();
  }
  cxPaint();
}
// Something broke: forget the others (we can no longer see them or their locks) and try again, slower each time.
function cxFail() {
  collab.synced = false;
  collab.peers = new Map(); collab.locks = new Map(); collab.plocks = new Map(); collab.acts = new Map(); collab.res = new Map(); collab.focus = new Map(); collab.afocus = new Map(); collab.cells = new Map();
  if (!collab.rt) collab.rt = setTimeout(() => { collab.rt = null; if (collab.on) cxConnect(); }, collab.delay(collab.retries++));
  cxPaint();
}
function cxDisconnect() {
  clearTimeout(collab.tt); collab.tt = null;
  for (const ch of [collab.pch, collab.lch]) if (ch) try { Promise.resolve(db.removeChannel(ch)).catch(() => { }); } catch (e) { /* already gone */ }
  collab.pch = collab.lch = null; collab.ok = {};
}

function cxStart(session) {
  collab.id = uuid();
  collab.email = cxStr(session && session.user && session.user.email);
  collab.retries = 0; collab.lastFocus = ''; collab.lastAFs = ''; collab.on = true; collab.synced = false;
  collab.role = state.role || null; // normally still unknown: admin.js asks the server and tells us through HOOKS.role
  cxEnsureUi();
  cxConnect();
}
function cxStop() {
  collabRelease();
  collab.bye = true; // the goodbyes below go out even from a hidden tab
  collab.lastFocus = ''; collab.lastAFs = ''; collab.on = true; cxSelSend(); // tell the others my selection is gone
  collab.lastAFs = 'x'; cxAFSend(); // ...and my add-row cell
  for (const k of collab.amine.keys()) cxSend('act', { id: collab.id, email: collab.email, tab: k, n: 0, left: 0 });
  collab.amine = new Map();
  if (collab.resSent && !collab.resSent.endsWith(',[]]')) cxSend('res', { id: collab.id, email: collab.email, loai: state.loai, codes: [] });
  collab.resSent = '';
  for (const k of collab.pmine.keys()) cxSend('plock', { id: collab.id, email: collab.email, pxk: k, on: false });
  collab.pmine = new Map(); collab.fresh = new Map(); collab.snapSig = {}; collab.cdirty.clear(); clearTimeout(collab.cT); collab.cT = null;
  collab.on = false; collab.synced = false; collab.role = null; // (after the goodbyes above: they need the role to be sent the right way)
  collab.bye = false;
  clearTimeout(collab.rt); collab.rt = null;
  clearTimeout(collab.dt); collab.dt = null;
  cxDisconnect();
  collab.peers = new Map(); collab.locks = new Map(); collab.plocks = new Map(); collab.acts = new Map(); collab.res = new Map(); collab.focus = new Map(); collab.afocus = new Map(); collab.cells = new Map(); collab.snapSig = {};
  cxPaint();
}

HOOKS.login.push(cxStart);
HOOKS.logout.push(cxStop);
HOOKS.role = HOOKS.role || []; // admin.js runs it when it knows the role (and with null at logout, which is ignored: cxStop clears it after the goodbyes)
HOOKS.role.push(role => { if (!role || !collab.on) return; collab.role = role; if (collab.pch && collab.ok.presence && collab.ok.live) cxAnnounce(); cxPaint(); });
HOOKS.tab.push(() => { collabTouch(); if (collab.on) { cxSelSend(); cxAFSend(); } cxPaint(); });
HOOKS.loai.push(() => { collabTouch(); if (collab.on) cxSelSend(); cxPaint(); });
