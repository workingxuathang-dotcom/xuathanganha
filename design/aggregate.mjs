// Builds the aggregate the Tổng quan prototype needs from a backup folder and writes it into tongquan-dark.html
// (the line `const DATA = ...;`). Mirrors v_xuat_kho / bc_*: an XK row's KL = lenh_sx so_luong × trong_luong_rieng
// of its (loai, ma_stt); lines without Ngày XK stay out of time series; a phiếu is (loai, so_pxk) with so_pxk non-blank.
// Usage: node aggregate.mjs [backupDir] [asOf YYYY-MM-DD]
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';

const here = import.meta.dirname;
const dir = process.argv[2] || path.join(here, '..', 'backups', '20261214_2246');
const asOf = process.argv[3] || '2026-12-14'; // the backup's date: "today" for the prototype
const read = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const L = read('lenh_sx.json'), X = read('xuat_kho.json');

const SO = ['XCT', 'DC', 'GCN'];
const r1 = v => Math.round(v * 10) / 10; // kg to 0,1
const lenh = new Map(L.map(l => [l.loai + '|' + l.ma_stt, l]));
const lhx = [], lhxIdx = s => { const k = (s || '').trim().toUpperCase() || '(TRỐNG)'; let i = lhx.indexOf(k); if (i < 0) i = lhx.push(k) - 1; return i; };
const ctName = {};
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const w30 = [addDays(asOf, -29), asOf], w30p = [addDays(asOf, -59), addDays(asOf, -30)];
const inW = (d, [a, b]) => d && d >= a && d <= b;

const out = { asOf, lhx, ctName, so: {} };
for (const s of SO) {
  const xs = X.filter(x => x.loai === s);
  const day = {}, mon = {}, yr = {}, ct = {}, sets = {}, ph = new Map();
  const bump = (o, k, kl, p) => { const v = o[k] ||= [0, 0, 0]; v[0] += kl; v[2]++; if (p) (sets[k] ||= new Set()).add(p); };
  let undRows = 0, undKl = 0;
  const ct30 = new Set(), ct30p = new Set();
  for (const x of xs) {
    const l = lenh.get(s + '|' + x.ma_stt) || {};
    const kl = (l.so_luong || 0) * (l.trong_luong_rieng || 0);
    const p = (x.so_pxk || '').trim() ? x.so_pxk : null;
    const ma = l.ma_ct || '';
    if (ma && l.ten_ct) ctName[ma] = l.ten_ct;
    if (p) { // bc_phieu: one row per (loai, so_pxk)
      const q = ph.get(p) || { ngay: null, ten: new Set(), kl: 0, dong: 0 };
      if (x.ngay_xk && (!q.ngay || x.ngay_xk > q.ngay)) q.ngay = x.ngay_xk;
      if (l.ten_ct) q.ten.add(l.ten_ct);
      q.kl += kl; q.dong++; ph.set(p, q);
    }
    const d = x.ngay_xk;
    if (!d) { undRows++; undKl += kl; continue; }
    bump(day, d, kl, p && 'd' + d + p); bump(mon, d.slice(0, 7), kl, p && 'm' + d.slice(0, 7) + p); bump(yr, d.slice(0, 4), kl, p && 'y' + d.slice(0, 4) + p);
    const dl = day[d][3] ||= {}; const li = lhxIdx(x.loai_hinh_xuat); dl[li] = (dl[li] || 0) + kl;
    const cm = (ct[d.slice(0, 7)] ||= {}); cm[ma] = (cm[ma] || 0) + kl;
    if (inW(d, w30)) ct30.add(ma); else if (inW(d, w30p)) ct30p.add(ma);
  }
  // distinct phiếu per period, then round
  for (const [o, pre] of [[day, 'd'], [mon, 'm'], [yr, 'y']])
    for (const k in o) { o[k][1] = (sets[k] && [...sets[k]].filter(z => z[0] === pre).length) || 0; o[k][0] = r1(o[k][0]);
      if (o[k][3]) for (const i in o[k][3]) o[k][3][i] = r1(o[k][3][i]); }
  for (const m in ct) for (const k in ct[m]) ct[m][k] = r1(ct[m][k]);
  // % đã xuất (bc_tinh_hinh 'tong'): KL lệnh, and KL lệnh × number of XK rows of the Mã STT
  const nX = new Map(); for (const x of xs) nX.set(x.ma_stt, (nX.get(x.ma_stt) || 0) + 1);
  let klL = 0, klX = 0;
  for (const l of L) if (l.loai === s) { const k = (l.so_luong || 0) * (l.trong_luong_rieng || 0); klL += k; klX += k * (nX.get(l.ma_stt) || 0); }
  const recent = [...ph].sort((a, b) => (b[1].ngay || '').localeCompare(a[1].ngay || '') || b[0].localeCompare(a[0])).slice(0, 8)
    .map(([p, q]) => [p, q.ngay, [...q.ten].join(', '), r1(q.kl), q.dong]);
  out.so[s] = { day, mon, yr, ct, und: [undRows, r1(undKl)], lenh: [r1(klL), r1(klX)], recent, ct30: [...ct30], ct30p: [...ct30p] };
}

// self-check: the per-day KL adds up to the dated rows' KL, the phiếu count matches the distinct (loai, so_pxk)
const totDay = SO.reduce((a, s) => a + Object.values(out.so[s].day).reduce((b, v) => b + v[0], 0) + out.so[s].und[1], 0);
const totRaw = X.reduce((a, x) => { const l = lenh.get(x.loai + '|' + x.ma_stt) || {}; return a + (l.so_luong || 0) * (l.trong_luong_rieng || 0); }, 0);
assert(Math.abs(totDay - totRaw) < 50, `KL mismatch ${totDay} vs ${totRaw}`);
const phY = SO.reduce((a, s) => a + Object.values(out.so[s].yr).reduce((b, v) => b + v[1], 0), 0);
assert(phY <= new Set(X.filter(x => (x.so_pxk || '').trim()).map(x => x.loai + '|' + x.so_pxk)).size);

const json = JSON.stringify(out);
const html = path.join(here, 'tongquan-dark.html');
const src = fs.readFileSync(html, 'utf8');
assert(/^const DATA = .*;$/m.test(src), 'tongquan-dark.html has no `const DATA = ...;` line');
fs.writeFileSync(html, src.replace(/^const DATA = .*;$/m, () => 'const DATA = ' + json + ';'));
console.log(`DATA: ${(json.length / 1024).toFixed(1)} KB, KL ${(totRaw / 1000).toFixed(1)} t, ${phY} phiếu-năm, ${lhx.length} loại hình`);
