// parseNum / parseDate / parseDates from web/app.js, run in Node (no browser).
import fs from 'node:fs';
import path from 'node:path';
import { ok, done } from './cdp.mjs';

const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'web', 'app.js'), 'utf8');
const a = src.indexOf('function parseNum'), b = src.indexOf('function parseDate(s)');
const f = new Function('pad2', src.slice(a, src.indexOf('\n', b)) + '; return {parseNum, parseDates, parseDate};')(n => String(n).padStart(2, '0'));
const eq = (got, want, what) => ok(what + ' -> ' + JSON.stringify(want), JSON.stringify(got) === JSON.stringify(want), got);

const N = { '-0,125': '-0.125', '+5': '5', '1.': '1', '0x1A': null, '1.23E+05': '1.23E+05', '0,125': '0.125', '2,123.38': '2123.38', '          9,983.00 ': '9983.00',
  '               1.00 ': '1.00', '             -   ': '0', '-1,234.50 ': '-1234.50', '0.09': '0.09', '2123.38': '2123.38', '9983': '9983',
  '1,130': '1130', '1,000,000': '1000000', '0,09': '0.09', '2,5': '2.5', '1.130,4': '1130.4', '1.234.567': '1234567', '1.000': '1.000', 'abc': null, '12a': null, ' 1,000.5 ': '1000.5' };
for (const [k, v] of Object.entries(N)) eq(f.parseNum(k), v, 'num ' + JSON.stringify(k));
eq(f.parseDate('2 Tháng Giêng 2026'), '2026-01-02', 'vn long 1');
eq(f.parseDate('15 Tháng Mười Một 2026'), '2026-11-15', 'vn long 11');
eq(f.parseDate('15 Tháng Mười Hai 2026'), '2026-12-15', 'vn long 12');
eq(f.parseDate('15 Tháng Mười 2026'), '2026-10-15', 'vn long 10');
eq(f.parseDate('5 tháng 3 2026'), '2026-03-05', 'vn numeric month');
eq(f.parseDate('14 Tháng Chính 2026'), '2026-01-14', 'Chính');
eq(f.parseDate('31 Tháng Hai 2026'), null, 'bad day');
eq(f.parseDate('1/5/2026'), '2026-01-05', 'en-US m/d/yyyy');
eq(f.parseDate('01-05-26'), '2026-01-05', 'mm-dd-yy');
eq(f.parseDate('2026-01-05'), '2026-01-05', 'iso');
eq(f.parseDates(['05/01/2026', '25/01/2026']), ['2026-01-05', '2026-01-25'], 'vi-VN column detected');
eq(f.parseDates(['1/5/2026', '1/25/2026']), ['2026-01-05', '2026-01-25'], 'en-US column');
eq(f.parseDate('13/13/2026'), null, 'invalid');
eq(f.parseDate('DP07-0915'), null, 'junk');
await done();
