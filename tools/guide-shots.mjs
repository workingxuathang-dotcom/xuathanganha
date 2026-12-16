// Makes the pictures of web/huong-dan.html (the user guide): headless Chrome (tests/cdp.mjs) + a fake database with DUMMY data only
// (made-up names, made-up projects; nothing from the real database). Run:  node tools/guide-shots.mjs
// Writes web/img/guide/NN-name.webp (1280 px wide, Chrome's WebP, quality 82) and prints, for every picture, its size and the HTML of its
// numbered markers (<span class="mk" ...>): paste those into web/huong-dan.html when the screens change. Needs Chrome (CHROME_PATH).
import fs from 'node:fs';
import path from 'node:path';
import { openApp, sleep } from '../tests/cdp.mjs';

const OUT = path.join(import.meta.dirname, '..', 'web', 'img', 'guide');
fs.mkdirSync(OUT, { recursive: true });

// ---------- the fake server, runs in the page (stringified) ----------
function fakeInPage() {
  const clone = v => v === undefined ? v : JSON.parse(JSON.stringify(v));
  const pad = (n, w = 4) => String(n).padStart(w, '0');
  const CT = [['CT-A01', 'Nhà xưởng A1', 'Khung kèo K1'], ['CT-B02', 'Kho lạnh B2', 'Xà gồ mái'], ['CT-C03', 'Cầu vượt C3', 'Bản mã chân cột']];
  const ITEM = [['Bản mã', '200*10', 'PL10', 'Tấm', 94.2, 12], ['Thép hộp', '50*100*2.5', '6000', 'Cây', 33.6, 40], ['Thép góc', 'L75*75*6', '6000', 'Cây', 40.2, 60],
    ['Xà gồ C', 'C200*60*2', '6000', 'Cây', 27.5, 150], ['Thép tấm', '1500*6000*8', '6000', 'Tấm', 565.2, 6], ['Bu lông', 'M20*80', '80', 'Bộ', 0.35, 200]];
  // Lệnh SX: T0101 .. T0112, newest (highest id) first
  window.LSX = Array.from({ length: 12 }, (_, k) => {
    const i = k + 1, ct = CT[i % 3], it = ITEM[i % 6], sl = it[5] + i;
    return { id: i, version: 1, loai: 'XCT', so_lenh_sx: 'LSX-12' + pad(i, 2), ngay_ban_hanh: '2026-12-' + pad(1 + i % 9, 2), so_lan_ban_hanh: '1', ma_ct: ct[0], ten_ct: ct[1], hang_muc: ct[2],
      don_vi_gia_cong: 'Xưởng 1', loai_hinh_sx: 'Sản xuất', ma_stt: 'T' + pad(100 + i), chung_loai: 'Thép', ten_mat_hang: it[0], quy_cach: it[1], chieu_dai: it[2], dvt: it[3],
      so_luong: sl, trong_luong_rieng: it[4], tong_khoi_luong: Math.round(sl * it[4] * 100) / 100, ghi_chu: '' };
  });
  const xkRow = (id, l, so, tc, d) => ({ id, version: 1, loai: 'XCT', tham_chieu: tc, ngay_xk: d, so_pxk: so, loai_hinh_xuat: 'Xuất công trình', hinh_thuc_xuat: 'Xe tải',
    ma_ct: l.ma_ct, ten_ct: l.ten_ct, hang_muc: l.hang_muc, ma_stt: l.ma_stt, ten_mat_hang: l.ten_mat_hang, chieu_dai: l.chieu_dai, quy_cach: l.quy_cach, dvt: l.dvt,
    so_luong: l.so_luong, trong_luong_rieng: l.trong_luong_rieng, tong_khoi_luong: l.tong_khoi_luong, ghi_chu: '', so_lenh_xuat: 'LX-1201', so_lenh_van_chuyen: 'VC-001',
    bo_phan_nhan: 'Đội lắp dựng 1', so_xe: '29C-000.00', nguoi_lap_phieu: 'An Nguyễn', nguoi_van_chuyen: 'Văn Hùng', bao_ve: 'Minh', thu_kho: 'Bình Trần', ghi_chu_2: '' });
  const G = [['AH26/12-013', 'BK-1201', '2026-12-03', [1, 2]], ['AH26/12-014', 'BK-1202', '2026-12-07', [3, 4, 5]], ['AH26/12-015', 'BK-1202', '2026-12-10', [6, 7]]];
  window.XK = []; G.forEach(([so, tc, d, ls]) => ls.forEach(n => XK.unshift(xkRow(XK.length + 1, LSX[n - 1], so, tc, d))));
  XK.sort((a, b) => b.id - a.id);
  window.XKID = XK.length; window.NEWP = 0;
  const U = (email, ten, role, active = true, by = 'quan.tri@kho.local', at = '2026-11-05T03:00:00+00:00') => ({ email, ten, role, active, created_at: at, created_by: by });
  window.USERS = [U('quan.tri@kho.local', 'Quản trị kho', 'admin', true, null, '2026-01-02T03:00:00+00:00'), U('an.nguyen@kho.local', 'Nguyễn Văn An', 'user'), U('binh.tran@kho.local', 'Trần Thị Bình', 'user'),
    U('chi.le@kho.local', 'Lê Minh Chi', 'user', true, 'quan.tri@kho.local', '2026-11-20T03:00:00+00:00'), U('dung.pham@kho.local', 'Phạm Quốc Dũng', 'user', false, 'quan.tri@kho.local', '2026-10-12T03:00:00+00:00')];
  // export lines for the dashboard (all three sổ, this year and last)
  const DL = [], C5 = [['CT-A01', 'Nhà xưởng A1'], ['CT-B02', 'Kho lạnh B2'], ['CT-C03', 'Cầu vượt C3'], ['CT-D04', 'Nhà máy D4'], ['CT-E05', 'Trạm biến áp E5']];
  const add = (loai, d, pxk, c, lhx, kl) => DL.push({ loai, d, pxk, ct: C5[c][0], ten: C5[c][1], lhx, kl });
  for (const y of [2025, 2026]) for (let m = 1; m <= 12; m++) {
    if (y === 2026 && m > 12) break;
    const M = pad(m, 2), s = (m * 3719) % 7000;
    add('XCT', `${y}-${M}-08`, `X${y}${m}`, m % 5, 'Xuất công trình', 9000 + s);
    add('XCT', `${y}-${M}-${y === 2026 && m === 12 ? '12' : '20'}`, `X${y}${m}b`, (m + 2) % 5, 'Xuất công trình', 4000 + s / 2);
    add('DC', `${y}-${M}-15`.replace('2026-12-15', '2026-12-11'), `D${y}${m}`, (m + 1) % 5, 'Xuất điều chuyển', 3000 + s / 3);
    add('GCN', `${y}-${M}-10`, `G${y}${m}`, (m + 3) % 5, 'Gia công ngoài', 12000 + s * 1.2);
  }
  const S = a => a.reduce((t, v) => t + v, 0), LX = 1.25;
  const thCt = () => C5.map((c, i) => { const l = 70000 - i * 11000, x = Math.round(l * (0.86 - i * 0.14)); return { loai: i % 2 ? 'DC, GCN' : 'XCT', ma_ct: c[0], ten_ct: c[1], so_dong: 6 + i, sl_lenh: String(120 + i * 15), sl_bg: String(110 + i * 12), sl_xuat: String(90 + i * 10), sl_con: String(30 + i * 5), kl_lenh: String(l), kl_xuat: String(x), kl_con: String(l - x) }; });
  window.handle = q => {
    const has = op => q.ops.find(o => o[0] === op), a = q.args || {}, r = has('range');
    const page = all => { all = clone(all); return { data: r ? all.slice(r[1], r[2] + 1) : all, error: null, count: (q.opts && q.opts.count) || (has('select') && has('select')[2] && has('select')[2].count) ? all.length : null }; };
    if (q.t.startsWith('rpc:')) {
      const f = q.t.slice(4);
      if (f === 'vai_tro_cua_toi') return { data: cfg.role, error: null };
      if (f === 'ghi_nhat_ky') return { data: null, error: null };
      if (f === 'nguoi_dung_ds') return { data: clone(USERS), error: null };
      if (f === 'phieu_xuat_kho') return page(XK.filter(x => x.so_pxk === a.p_so_pxk).reverse().map(x => ({ ma_stt: x.ma_stt, ten_mat_hang: x.ten_mat_hang, quy_cach: x.quy_cach, chieu_dai: x.chieu_dai, dvt: x.dvt,
        trong_luong_rieng: x.trong_luong_rieng, sl_pkl: x.so_luong, sl_da_bg: x.so_luong, sl_da_xuat: x.so_luong, sl_thuc_xuat: x.so_luong, sl_quy_doi: x.tong_khoi_luong, sl_con_lai: 0, ghi_chu: '' })));
      const rows = DL.filter(x => (a.p_loai == null || x.loai === a.p_loai) && (a.p_tu == null || (x.d != null && x.d >= a.p_tu)) && (a.p_den == null || (x.d != null && x.d <= a.p_den)));
      const grp = (key, ten) => { const g = new Map(); rows.forEach(x => { const k = key(x); if (!g.has(k)) g.set(k, []); g.get(k).push(x); });
        return [...g].map(([k, xs]) => ({ nhom: k, ten: ten ? xs[0].ten : null, so_phieu: new Set(xs.map(x => x.loai + '|' + x.pxk)).size, so_dong: xs.length, sl: String(xs.length * 6), kl: String(S(xs.map(x => x.kl))) })); };
      if (f === 'bc_xuat_theo_ngay') return page(a.p_nhom === 'ngay' ? grp(x => x.d).sort((p, q) => p.nhom < q.nhom ? -1 : 1) : a.p_nhom === 'so' ? grp(x => x.loai) : a.p_nhom === 'lhx' ? grp(x => x.lhx) : grp(x => x.ct, true).sort((p, q) => q.kl - p.kl));
      if (f === 'bc_theo_thang') return page(Array.from({ length: 12 }, (_, i) => { const xs = rows.filter(x => x.d && +x.d.slice(5, 7) === i + 1); return { thang: i + 1, so_phieu: xs.length, so_dong: xs.length * 2, sl: String(xs.length * 6), kl: String(S(xs.map(x => x.kl))) }; }));
      if (f === 'bc_phieu') { const g = new Map(); rows.filter(x => x.pxk).forEach(x => { const k = x.loai + '|' + x.pxk; if (!g.has(k)) g.set(k, []); g.get(k).push(x); });
        return page([...g.values()].map(xs => ({ loai: xs[0].loai, so_pxk: xs[0].pxk, ngay_xk: xs[0].d, tham_chieu: null, ma_ct: xs[0].ct, ten_ct: xs[0].ten, loai_hinh_xuat: xs[0].lhx, so_dong: xs.length, sl: '6', kl: String(S(xs.map(x => x.kl))) }))
          .sort((p, q) => (q.ngay_xk || '').localeCompare(p.ngay_xk || '') || q.so_pxk.localeCompare(p.so_pxk))); }
      if (f === 'bc_tinh_hinh') {
        const ct = thCt();
        if (a.p_nhom === 'tong') { const l = S(ct.map(x => +x.kl_lenh)), x = S(ct.map(x => +x.kl_xuat)); return page([{ loai: null, ma_ct: null, ten_ct: null, so_dong: S(ct.map(x => x.so_dong)), kl_lenh: String(l), kl_xuat: String(x), kl_con: String(l - x) }]); }
        if (a.p_nhom === 'ct') return page(ct);
        return page(LSX.map(l => ({ loai: 'XCT', ma_ct: l.ma_ct, ten_ct: l.ten_ct, hang_muc: l.hang_muc, ma_stt: l.ma_stt, ten_mat_hang: l.ten_mat_hang, quy_cach: l.quy_cach, dvt: l.dvt, so_dong: 1,
          sl_lenh: String(l.so_luong), sl_bg: String(l.so_luong), sl_xuat: String(Math.floor(l.so_luong * .6)), sl_con: String(l.so_luong - Math.floor(l.so_luong * .6)), kl_lenh: String(l.tong_khoi_luong), kl_xuat: String(Math.round(l.tong_khoi_luong * .6)), kl_con: String(Math.round(l.tong_khoi_luong * .4)) })));
      }
      return page([]);
    }
    const T = { lenh_sx: LSX, v_xuat_kho: XK }[q.t];
    if (!T) return { data: [], error: null, count: 0 };
    if (q.t === 'lenh_sx' && has('filter')) return { data: /\{4\}/.test(String(has('filter')[3])) ? [{ ma_stt: 'T0112' }] : [], error: null }; // nextStt
    let rows = T.filter(x => q.ops.every(o => {
      if (o[0] === 'eq') return x[o[1]] === undefined || String(x[o[1]]) === String(o[2]);
      if (o[0] === 'in') return o[2].includes(x[o[1]]);
      if (o[0] === 'ilike') return String(x[o[1]] || '').toLowerCase() === String(o[2]).replace(/\\([\\%_])/g, '$1').toLowerCase();
      if (o[0] === 'or') { const m = /%([^%]*)%/.exec(o[1]), s = (m ? m[1] : '').toLowerCase(); return Object.values(x).some(v => String(v).toLowerCase().includes(s)); }
      return true;
    }));
    const asc = q.ops.find(o => o[0] === 'order' && o[1] === 'id' && !(o[2] && o[2].ascending === false));
    rows = rows.slice().sort((p, q) => asc ? p.id - q.id : q.id - p.id);
    return page(rows);
  };
  window.onWrite = q => { // Xuất kho save: the database gives the phiếu its number (AH26/12-016) and the lines join the list
    const w = q.ops.find(o => o[0] === 'upsert');
    if (!w || q.t !== 'xuat_kho') return undefined;
    const so = 'AH26/12-' + pad(16 + NEWP++, 3);
    return { data: [].concat(w[1]).map(r => { const l = LSX.find(x => x.ma_stt === r.ma_stt);
      XK.unshift({ ...xkRow(++XKID, l, so, r.tham_chieu, r.ngay_xk), hinh_thuc_xuat: r.hinh_thuc_xuat }); return { client_id: r.client_id, so_pxk: so }; }), error: null };
  };
  window.cfg.role = 'user';
  window.me = { user: { id: 'u', email: 'an.nguyen@kho.local' } };
  window.peer = (email, extra = {}) => ({ email, tab: 'lsx', loai: 'XCT', adds: { lsx: 0, bg: 0, xk: 0 }, locks: [], pxks: [], ...extra });
}

// ---------- helpers ----------
const app = await openApp({ width: 1280, height: 720, fake: '(' + fakeInPage.toString() + ')()' });
const { ev, send, idle, click, vp } = app;
const J = JSON.stringify, Q = s => 'document.querySelector(' + J(s) + ')';
// the text of an element (not its whole box): for a status line that is as wide as the table
const TXT = sel => `(()=>{const r=document.createRange();r.selectNodeContents(${Q(sel)});return{getBoundingClientRect:()=>r.getBoundingClientRect()}})()`;
const setIn = (sel, v) => ev(`(e=>{e.value=${J(v)};e.dispatchEvent(new Event('input',{bubbles:true}))})(${Q(sel)})`);
const rowSel = (tab, i) => `document.querySelectorAll('#panel-${tab} tr.addrow')[${i}]`;
const fillRow = (tab, i, o) => ev(`(tr=>{const o=${J(o)};for(const k in o){const e=tr.querySelector('[name='+k+']');e.value=o[k];e.dispatchEvent(new Event('input',{bubbles:true}))}})(${rowSel(tab, i)})`);
// scroll a list so that the column named `th` is the first one right of the sticky button column
const toCol = (tab, th) => ev(`(w=>{const t=[...w.querySelectorAll('thead th')].find(x=>x.textContent===${J(th)});w.scrollLeft=t.offsetLeft-w.querySelector('th.act').offsetWidth-8})(${Q('#panel-' + tab + ' .table-wrap')})`);
const wrapLeft = (tab, x) => ev(`${Q('#panel-' + tab + ' .table-wrap')}.scrollLeft=${x}`);
const settle = async (ms = 500) => { await idle(); await sleep(ms); await idle(); };
const report = [];

// shoot(name, markers, clipSel): markers = [[n, elementExpr, fx, fy, px, py], ...]: the marker sits at the element's (fx, fy) fraction plus px / py pixels.
async function shoot(name, markers = [], clipSel) {
  const clip = clipSel ? await ev(`((a,b)=>({x:a.left+scrollX,y:a.top+scrollY-3,width:a.width,height:b.bottom-a.top+10}))(${Q(clipSel[0])}.getBoundingClientRect(),${Q(clipSel[1])}.getBoundingClientRect())`) : { x: 0, y: 0, width: app.width, height: await ev('innerHeight') };
  const spots = [];
  for (const [n, expr, fx = .5, fy = .5, px = 0, py = 0] of markers) {
    const r = await ev(`(e=>{if(!e)return null;const r=e.getBoundingClientRect();return{l:r.left+scrollX,t:r.top+scrollY,w:r.width,h:r.height}})(${expr})`);
    if (!r) throw new Error('marker ' + n + ' of ' + name + ': element not found: ' + expr);
    spots.push(`<span class="mk" style="left:${((r.l + fx * r.w + px - clip.x) / clip.width * 100).toFixed(1)}%;top:${((r.t + fy * r.h + py - clip.y) / clip.height * 100).toFixed(1)}%">${n}</span>`);
  }
  const r = await send('Page.captureScreenshot', { format: 'webp', quality: 82, captureBeyondViewport: !!clipSel, clip: { ...clip, scale: 1 } });
  const buf = Buffer.from(r.data, 'base64');
  fs.writeFileSync(path.join(OUT, name), buf);
  report.push(`${name}  ${Math.round(clip.width)}x${Math.round(clip.height)}  ${(buf.length / 1024).toFixed(0)} KB\n    ${spots.join('\n    ')}`);
}
const side = on => ev(`document.body.classList.contains('side-mini')===${!on}?0:document.getElementById('side-mini').click()`); // on = sidebar expanded

// ---------- 01 login ----------
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); // no intro animation on the dashboard
await ev(`showLogin()`);
await setIn('#login-form [name=email]', 'an.nguyen');
await sleep(1500);
await shoot('01-dang-nhap.webp', [[1, Q('#login-form [name=email]'), .5, 1, 0, 14], [2, Q('#login-form [name=password]'), .5, 1, 0, 14], [3, Q('#login-form .btn.primary'), .96, .5, 0, 0]]);
await ev(`document.getElementById('login').hidden=true;document.getElementById('app').hidden=false;window.LoginFx&&LoginFx.stop&&LoginFx.stop();state.user='u';setLoai('XCT');document.getElementById('user-email').textContent='an.nguyen';runHooks('login',me)`);
await settle(300);
await ev(`rt.up()`);

// ---------- 02 the screen ----------
await ev(`showTab('lsx')`); await settle();
await ev(`document.activeElement.blur()`);
await shoot('02-man-hinh-chinh.webp', [[1, Q('#linesw'), 1, 0, 0, 0], [2, Q('.side-nav'), .96, .12, 0, 0], [3, Q('.topbar .so'), 1, .5, 20, 0], [4, Q('#logout'), .5, 1, 0, 16]]);

// ---------- 03 Lệnh SX list ----------
await side(false); await idle();
await setIn('#panel-lsx input[type=search]', 'Nhà xưởng'); await settle(700);
await shoot('03-lenh-sx-danh-sach.webp', [[1, Q('#panel-lsx input[type=search]'), .5, 0, 0, -2], [2, Q('#panel-lsx [data-act=add]'), .5, 0, 0, -2], [3, Q('#panel-lsx [data-act=edit]'), .5, .5, 0, 0], [4, Q('#panel-lsx .pager'), .5, 0, 0, -2], [5, TXT('#panel-lsx .status'), 1, .5, 24, 0]]);
await setIn('#panel-lsx input[type=search]', ''); await settle(700);

// ---------- 04 add one row (Mã STT suggested) ----------
await click('#panel-lsx [data-act=add]'); await settle(400);
await fillRow('lsx', 0, { so_lenh_sx: 'LSX-1213', ma_ct: 'CT-C03', ten_ct: 'Cầu vượt C3', hang_muc: 'Bản mã chân cột', don_vi_gia_cong: 'Xưởng 1', loai_hinh_sx: 'Sản xuất', chung_loai: 'Thép',
  ten_mat_hang: 'Bản mã', quy_cach: '200*10', chieu_dai: 'PL10', dvt: 'Tấm', so_luong: '20', trong_luong_rieng: '94,2' });
await toCol('lsx', 'Mã STT');
await ev(`${rowSel('lsx', 0)}.querySelector('[name=ma_stt]').focus()`); await settle(200);
const R0 = `${rowSel('lsx', 0)}`;
await shoot('04-lenh-sx-them-dong.webp', [[1, `${R0}.querySelector('[name=ma_stt]')`, .5, 1, 0, 12], [2, `${R0}.querySelector('[data-row=save]')`, .5, 0, 0, -12],
  [3, `${R0}.querySelector('[data-row=cancel]')`, .5, 0, 0, -12], [4, `${R0}.querySelector('[data-row=plus]')`, .5, 0, 0, -12]]);
await click('#panel-lsx [data-act=cancelall]'); await settle(200);

// ---------- 05 paste from Excel ----------
await click('#panel-lsx [data-act=add]'); await settle(300);
const TSV = [['LSX-1213', '08/12/2026', '1', 'CT-C03', 'Cầu vượt C3', 'Bản mã chân cột', 'Xưởng 1', 'Sản xuất', 'T0113', 'Thép', 'Bản mã', '200*10', 'PL10', 'Tấm', '20', '94,2', '1884', ''],
  ['LSX-1213', '15/12/2026', '1', 'CT-C03', 'Cầu vượt C3', 'Bản mã chân cột', 'Xưởng 1', 'Sản xuất', 'T0114', 'Thép', 'Thép hộp', '50*100*2.5', '6000', 'Cây', '40', '33,6', '1344', ''],
  ['LSX-1214', '15/12/2026', '1', 'CT-A01', 'Nhà xưởng A1', 'Khung kèo K1', 'Xưởng 1', 'Sản xuất', 'T0115', 'Thép', 'Thép góc', 'L75*75*6', '6000', 'Cây', '60', '40,2', '2412', '']].map(r => r.join('\t')).join('\n');
await ev(`paste(${Q('#panel-lsx tr.addrow [name=so_lenh_sx]')},${J(TSV)})`); await settle(300);
await ev(`document.activeElement.blur()`);
await shoot('05-dan-tu-excel.webp', [[1, TXT('#panel-lsx .status'), 1, .5, 24, 0], [2, Q('#panel-lsx [data-act=saveall]'), .5, 0, 0, -2], [3, Q('#panel-lsx [data-act=cancelall]'), .5, 0, 0, -2], [4, `${R0}.querySelector('[name=so_lenh_sx]')`, .5, 1, 0, 12]]);
await click('#panel-lsx [data-act=cancelall]'); await settle(200);

// ---------- 06-08 Xuất kho: add lines, the lookup, an unknown Mã STT, the number issued ----------
await ev(`showTab('xk')`); await settle();
await click('#panel-xk [data-act=add]'); await settle(300);
await fillRow('xk', 0, { tham_chieu: 'BK-1203', hinh_thuc_xuat: 'Xe tải', bo_phan_nhan: 'Đội lắp dựng 1', ma_stt: 'T0104' });
await ev(`${rowSel('xk', 0)}.querySelector('[data-row=plus]').click()`); await settle(300);
await fillRow('xk', 1, { ma_stt: 'T0999' }); await settle(700);
await ev(`${rowSel('xk', 0)}.querySelector('[name=tham_chieu]').focus()`); await settle(150);
const X0 = rowSel('xk', 0);
await shoot('06-xuat-kho-them-dong.webp', [[1, `${X0}.querySelector('[name=tham_chieu]')`, .5, 1, 0, 12], [2, `${X0}.querySelector('[name=ngay_xk]')`, .5, 1, 0, 12], [3, `${X0}.querySelector('[name=so_pxk]')`, .5, 1, 0, 12],
  [4, `${X0}.querySelector('[data-row=plus]')`, .5, 0, 0, -12], [5, Q('#panel-xk [data-act=saveall]'), .5, 0, 0, -2]]);
await click('#panel-xk [data-act=saveall]'); await settle(500);
await toCol('xk', 'Mã STT'); await settle(200);
await shoot('07-xuat-kho-ma-stt-khong-co.webp', [[1, `${X0}.querySelector('[name=ma_stt]')`, .5, 0, 0, -12], [2, `${X0}.querySelector('td[data-k=ten_mat_hang]')`, .5, 0, 0, -12], [3, `${rowSel('xk', 1)}.querySelector('td[data-k=ten_mat_hang]')`, .5, 1, 0, 12], [4, TXT('#panel-xk .status'), 1, .5, 24, 0]]);
await ev(`${rowSel('xk', 1)}.querySelector('[data-row=cancel]').click()`); await settle(200);
await ev(`${rowSel('xk', 0)}.querySelector('[data-row=save]').click()`); await settle(900);
await wrapLeft('xk', 0); await ev(`document.activeElement.blur()`); await settle(200);
await shoot('08-xuat-kho-da-luu.webp', [[1, TXT('#panel-xk .status'), 1, .5, 24, 0], [2, `${rowSel('xk', 0)}.querySelector('[name=so_pxk]')`, .5, 1, 0, 12], [3, Q('#toast'), 0, .5, -12, 0]]);
await click('#panel-xk [data-act=cancelall]'); await settle(200);

// ---------- 09 the two print icons ----------
await ev(`showTab('xk')`); await settle();
await wrapLeft('xk', 0);
const PB = Q('#panel-xk tbody tr[data-r="0"] .pbtn[data-act=pbk]'), PP = Q('#panel-xk tbody tr[data-r="0"] .pbtn[data-act=ppx]');
await ev(`document.getElementById('toast').textContent=''`);
await shoot('09-xuat-kho-hai-bieu-tuong-in.webp', [[1, PB, .5, 0, 0, -16], [2, PP, .5, 0, 0, -16], [3, Q('#panel-xk [data-act=bulk]'), .5, 0, 0, -2]]);

// ---------- 10 phiếu xuất kho ----------
await vp(1340, 1000); await settle(200);
await ev(`${PP}.click();document.getElementById('toast').textContent=''`); await settle(500);
await shoot('10-phieu-xuat-kho.webp', [[1, Q('form[data-print=phieu] [data-act=back]'), .5, 0, 0, -2], [2, Q('form[data-print=phieu] [data-act=print]'), .5, 0, 0, -2], [3, Q('#sheet-phieu .letterhead'), .02, .5, 0, 0]], ['form[data-print=phieu]', '#sheet-phieu']);
await ev(`document.querySelector('form[data-print=phieu] [data-act=back]').click()`); await settle(300);

// ---------- 11 bảng kê ----------
await ev(`[...document.querySelectorAll('#panel-xk .pbtn[data-act=pbk]')].find(b=>b.getAttribute('aria-label').endsWith('BK-1202')).click()`); await settle(500);
await shoot('11-bang-ke.webp', [[1, Q('form[data-print=bangke] [data-act=back]'), .5, 0, 0, -2], [2, Q('form[data-print=bangke] [data-act=print]'), .5, 0, 0, -2], [3, Q('#sheet-bangke .letterhead'), .02, .5, 0, 0]], ['form[data-print=bangke]', '#sheet-bangke']);
await vp(1280, 720); await settle(200);

// ---------- 12-13 reports ----------
await ev(`showTab('baocao')`); await settle(1200);
await ev(`document.activeElement.blur()`);
await shoot('12-bao-cao-tong-quan.webp', [[1, Q('#bc-loai'), .72, .5, 0, 0], [2, Q('#bc-dnam'), .9, .5, 0, 0], [3, Q('#panel-baocao .seg'), 1, .5, 14, 0]]);
await ev(`(r=>{r.click()})(${Q('#panel-baocao input[name=bc][value=th]')})`); await settle(900);
await shoot('13-bao-cao-tinh-hinh.webp', [[1, Q('#bc-loai'), 1, 0, 0, 0], [2, Q('#panel-baocao .seg'), 1, .5, 14, 0], [3, Q('#panel-baocao .toolbar[data-rep=th] [name=nhom]'), 1, 0, 0, 0],
  [4, Q('#panel-baocao .toolbar[data-rep=th] [data-act=reload]'), .5, 0, 0, -14], [5, Q('#panel-baocao tbody [data-act=ct]'), 1, 0, 0, 0]]);

// ---------- 14 who is online (a normal user's screen) ----------
await ev(`showTab('lsx')`); await side(true); await settle(300);
await ev(`rt.peers({p1:peer('binh.tran@kho.local',{adds:{lsx:2,bg:0,xk:0}}),p2:peer('chi.le@kho.local'),p3:peer('dung.pham@kho.local')})`);
await ev(`rt.bcast('act',{id:'p1',email:'binh.tran@kho.local',tab:'lsx',n:2,left:560})`);
await ev(`rt.bcast('cells',{id:'p1',tab:'lsx',loai:'XCT',full:true,rows:[[0,['LSX-1215','15/12/2026','1','CT-B02','Kho lạnh B2']],[1,['LSX-1215','15/12/2026','1','CT-B02']]]})`);
await ev(`rt.bcast('lock',{id:'p2',email:'chi.le@kho.local',tab:'lsx',rid:9,on:true})`);
await ev(`rt.bcast('focus',{id:'p3',tab:'lsx',loai:'XCT',rid:11,c:3,rid2:11,c2:3})`);
await settle(700);
await shoot('14-lam-viec-cung-luc.webp', [[1, Q('#cx-strip'), .5, 1, 0, 14], [2, Q('#cx-online'), .5, 0, 0, -12], [3, Q('#panel-lsx tr.cx-act b'), 0, .5, -14, 0], [4, Q('#panel-lsx .cx-flag'), 1, .5, 14, 0], [5, Q('#panel-lsx .cx-badge'), 1, 0, 0, 0]]);

// ---------- 15 admin: Người dùng ----------
await ev(`cfg.role='admin';me.user.email='quan.tri@kho.local';runHooks('logout');runHooks('login',me);document.getElementById('user-email').textContent='quan.tri'`); await settle(400);
await ev(`showTab('nguoidung')`); await settle(800);
await ev(`document.activeElement.blur()`);
await shoot('15-nguoi-dung.webp', [[1, Q('#tab-nguoidung'), 1, .5, 14, 0], [2, Q('#panel-nguoidung [data-act=add]'), .5, 0, 0, -2], [3, Q('#panel-nguoidung [data-act=reload]'), .5, 0, 0, -2], [4, Q('#panel-nguoidung [data-act=edit]'), .5, 0, 0, -14], [5, Q('#panel-nguoidung [data-act=pw]'), .5, 0, 0, -14]]);

console.log(report.join('\n'));
console.log('console errors:', JSON.stringify(app.errors()));
await app.close();
