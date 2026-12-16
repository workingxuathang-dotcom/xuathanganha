// Deploy rules, no browser: every local script / stylesheet of index.html carries ?v= (vercel.json caches those for a year), all with the
// SAME version, and vercel.json is valid and keeps the immutable rule tied to ?v=.
import fs from 'node:fs';
import { ok, done } from './cdp.mjs';
const html = fs.readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const urls = [...html.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="([^"]+)"/g)].map(m => m[1]).filter(u => /\.(js|css)(\?|$)/.test(u) && !/^(https?:)?\/\//.test(u));
ok('index.html lists the local scripts and stylesheets', urls.length >= 17, urls.length);
ok('every local script / stylesheet has ?v=', urls.every(u => /\?v=\w+$/.test(u)), urls.filter(u => !/\?v=/.test(u)));
ok('they all carry the same version', new Set(urls.map(u => u.split('?v=')[1])).size === 1, [...new Set(urls.map(u => u.split('?v=')[1]))]);
ok('every referenced file exists', urls.every(u => fs.existsSync(new URL('../web/' + u.split('?')[0], import.meta.url))));
const vj = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const imm = vj.headers.find(h => /immutable/.test(JSON.stringify(h.headers)));
ok('vercel.json: serves web/, no build', vj.outputDirectory === 'web' && vj.buildCommand === null);
ok('vercel.json: immutable cache only for js/css that have ?v=', imm && /js\|css/.test(imm.source) && imm.has && imm.has[0].type === 'query' && imm.has[0].key === 'v');
ok('index.html is never cached as immutable', !vj.headers.some(h => /immutable/.test(JSON.stringify(h.headers)) && /index|\(\.\*\)$/.test(h.source) && !h.has));
await done();
