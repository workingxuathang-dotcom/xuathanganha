// The user guide (web/huong-dan.html): a static page, checked as text (no browser): every picture exists and is described, every link inside the
// page has a target, the markers match their legends, and the words the owner ruled out are not there.
import fs from 'node:fs';
import path from 'node:path';
import { ok, done } from './cdp.mjs';

const WEB = path.join(import.meta.dirname, '..', 'web');
const html = fs.readFileSync(path.join(WEB, 'huong-dan.html'), 'utf8');
const attr = (tag, name) => (new RegExp('\\s' + name + '="([^"]*)"').exec(tag) || [])[1];

// ----- pictures -----
const imgs = [...html.matchAll(/<img\b[^>]*>/g)].map(m => m[0]);
ok('the guide has 10 to 16 pictures', imgs.length >= 10 && imgs.length <= 16, imgs.length);
const bad = [];
let total = 0;
for (const t of imgs) {
  const src = attr(t, 'src'), file = path.join(WEB, src || '?');
  if (!src || /^[a-z]+:|^\//i.test(src) || src.includes('..')) bad.push('not a plain relative path: ' + src);
  else if (!fs.existsSync(file)) bad.push('missing file: ' + src);
  else { const size = fs.statSync(file).size; total += size; if (size > 250 * 1024) bad.push(src + ' is over 250 KB'); }
  if (!(attr(t, 'alt') || '').trim()) bad.push('empty alt: ' + src);
  if (!(+attr(t, 'width') > 0 && +attr(t, 'height') > 0)) bad.push('no width / height: ' + src);
  if (attr(t, 'loading') !== 'lazy') bad.push('not lazy: ' + src);
}
ok('every <img>: a relative src that exists on disk (under 250 KB), a non-empty alt, width and height, loading=lazy', !bad.length, bad);
ok('the pictures weigh under 1.5 MB in all', total < 1.5 * 1024 * 1024, total);
const files = fs.readdirSync(path.join(WEB, 'img', 'guide'));
ok('no picture in img/guide that the page does not use', files.every(f => imgs.some(t => attr(t, 'src') === 'img/guide/' + f)), files);

// ----- figures: every red marker has its legend line -----
const figs = [...html.matchAll(/<figure\b[\s\S]*?<\/figure>/g)].map(m => m[0]);
ok('every picture is in a figure with a caption and a legend', figs.length === imgs.length && figs.every(f => /<figcaption>/.test(f) && /<ol class="legend"/.test(f)), figs.length);
const mism = figs.filter(f => (f.match(/class="mk"/g) || []).length !== (f.match(/<ol class="legend"[\s\S]*?<\/ol>/)[0].match(/<li>/g) || []).length);
ok('in every figure the number of red markers equals the number of legend lines', !mism.length, mism.length);
ok('the markers are text, positioned in percent of the picture, hidden from screen readers (the legend says the same)', figs.every(f => [...f.matchAll(/<span class="mk"[^>]*>/g)].every(m => /aria-hidden="true"/.test(m[0]) && /left:[\d.]+%;top:[\d.]+%/.test(m[0]))));

// ----- anchors -----
const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
const toc = html.match(/<nav class="toc"[\s\S]*?<\/nav>/)[0];
const tocLinks = [...toc.matchAll(/href="#([^"]+)"/g)].map(m => m[1]);
ok('the table of contents lists the 10 sections, every anchor has a target', tocLinks.length === 10 && tocLinks.every(a => ids.has(a)), tocLinks.filter(a => !ids.has(a)));
const sections = [...html.matchAll(/<section id="([^"]+)"/g)].map(m => m[1]);
ok('every section is in the table of contents, in the same order', JSON.stringify(sections) === JSON.stringify(tocLinks), sections);
const all = [...html.matchAll(/href="#([^"]*)"/g)].map(m => m[1]);
ok('every in-page link (the "Về đầu trang" ones included) has a target', all.length > 10 && all.every(a => ids.has(a)), all.filter(a => !ids.has(a)));
ok('a "Về đầu trang" link closes each section', (html.match(/<a class="top" href="#top">Về đầu trang<\/a>/g) || []).length === sections.length && ids.has('top'));
ok('print: the table of contents is not sticky on paper', /@media print[\s\S]*\.toc\s*\{[^}]*position:\s*static/.test(html));
ok('works from file://: no absolute or remote URL, no script', !/(src|href)="(https?:|\/\/|\/)/.test(html) && !/<script/i.test(html));

// ----- words the guide must not contain; no e-mail address, no password -----
const ruled = { root: /\broot\b/i, 'quản trị cao nhất': /quản trị cao nhất/i, 'khôi phục': /khôi phục/i, 'hoàn tác': /hoàn tác/i, 'nhật ký': /nhật ký/i };
const hits = Object.entries(ruled).filter(([, re]) => re.test(html)).map(([k]) => k);
ok('none of: root, quản trị cao nhất, khôi phục, hoàn tác, nhật ký (anywhere in the file, alt texts included)', !hits.length, hits);
ok('no e-mail address and no real password in the text', !/[\w.-]+@[\w-]+\.\w+/.test(html) && !/mật khẩu\s*[:=]\s*\S/i.test(html));
ok('the guide names the sổ and the roles it should: Xuất công trình, Điều chuyển, Gia công ngoài; quản trị viên', ['Xuất công trình', 'Điều chuyển', 'Gia công ngoài', 'quản trị viên'].every(w => html.includes(w)));
await done();
