// Login screen effects (web/login.js + web/login.css) on design/login-preview.html.
// Cases: WebGL path (skipped with a note when this Chrome has no WebGL), no-WebGL fallback, shader-compile failure, reduced motion,
// burst cancelled on error, flash once, resources released on stop(), pause when hidden, fps cap, focus rings, phone width, contrast.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openApp, ok, done, sleep } from './cdp.mjs';

const PREVIEW = pathToFileURL(path.join(import.meta.dirname, '..', 'design', 'login-preview.html')).href;
const app = await openApp({});
const { ev, send, waitFor } = app;
const real = e => !/^warning|favicon/.test(e); // GPU driver warnings are not page errors

// Counts what the page does with GL so the tests can see resources being freed.
const SPY = `(()=>{window.__c={draw:0,lose:0,delProg:0,delBuf:0};const P=WebGLRenderingContext.prototype;
for(const [m,k] of [['drawArrays','draw'],['deleteProgram','delProg'],['deleteBuffer','delBuf']]){const o=P[m];P[m]=function(...a){__c[k]++;return o.apply(this,a)}}
const ge=P.getExtension;P.getExtension=function(n){const e=ge.call(this,n);if(n==='WEBGL_lose_context'&&e&&!e.__w){const l=e.loseContext;e.loseContext=function(){__c.lose++;return l.call(this)};e.__w=1}return e};
window.__fl=0;addEventListener('animationstart',e=>{if(e.animationName==='lv-flash')__fl++},true);})();`;
const NO_GL = `(()=>{const g=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,...a){return /webgl/.test(t)?null:g.call(this,t,...a)}})();`;
const BAD_SHADER = `(()=>{WebGLRenderingContext.prototype.getShaderParameter=()=>false})();`;

async function open(q = '', { inject = '', reduced = false, w = 1366, h = 768 } = {}) {
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] });
  await app.vp(w, h);
  const r = await send('Page.addScriptToEvaluateOnNewDocument', { source: SPY + inject });
  app.logs.length = 0;
  await send('Page.navigate', { url: PREVIEW + q });
  await waitFor(`document.readyState==='complete'&&window.LoginFx&&!document.getElementById('login').hidden`);
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: r.identifier });
  await waitFor(`document.getAnimations().every(a=>!(a.effect.target&&a.effect.target.classList.contains('lv-card')))`, 8000); // card entrance done: sizes are final
}
const st = () => ev(`LoginFx.state()`);
const submit = pw => ev(`(()=>{const f=document.getElementById('login-form');f.email.value='an@kho.vn';f.password.value=${JSON.stringify(pw)};f.requestSubmit()})()`);
const cardCls = () => ev(`document.querySelector('.lv-card').className`);
const errText = () => ev(`document.querySelector('#login .error').textContent`);

// ---------- 1. WebGL path ----------
await open('?delay=1500');
const gl = (await st()).gl;
if (!gl) console.log('NOTE this Chrome has no WebGL: the WebGL-only checks are skipped');
ok('login shows the new card (heading, labels, same field names)', await ev(`document.querySelector('#login h1').textContent==='Chào mừng trở lại'&&document.querySelector('.f span').textContent==='Tên đăng nhập hoặc e-mail'&&document.querySelector('[name=email]').type==='text'&&['email','password'].every(n=>document.querySelector('#login-form [name='+n+']'))&&document.querySelector('[name=email]').autocomplete==='username'&&document.querySelector('[name=password]').autocomplete==='current-password'`));
ok('canvas layers are aria-hidden', await ev(`[...document.querySelectorAll('#lv-stage, .lv-top')].every(e=>e.getAttribute('aria-hidden')==='true')`));
if (gl) {
  let s = await st();
  ok('WebGL: running, 2 canvases (aurora + particles), login marked live', s.running && s.gl && s.raf && s.canvases === 2 && await ev(`document.getElementById('login').classList.contains('lv-live')`), s);
  ok('weak-GPU / adaptive scale is within 0.5..1', s.scale >= .5 && s.scale <= 1, s);
  // fps cap: draws in 2 s must not exceed ~45/s
  const d0 = await ev(`__c.draw`); await sleep(2000); const n = (await ev(`__c.draw`)) - d0;
  ok('fps capped near 45 (draws in 2 s <= 100, and it is drawing)', n <= 100 && n > 4, n);
  // paused when the tab is hidden
  await ev(`Object.defineProperty(document,'hidden',{get:()=>true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))`);
  ok('hidden tab: render loop stopped', !(await st()).raf);
  await ev(`delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))`);
  ok('visible again: render loop resumes', (await st()).raf);

  // submit: the effect starts at once, the sign-in is not delayed
  await submit('dung');
  await sleep(150);
  s = await st();
  ok('submit: storm class on the card, burst particles, one flash, aria-busy', /lv-storm/.test(await cardCls()) && s.particles > 50 && s.flashed && await ev(`document.querySelector('.lv-card').getAttribute('aria-busy')==='true'`), s);
  ok('submit: the button is disabled while signing in (real handler ran immediately)', await ev(`document.querySelector('#login-form button').disabled`));
  await waitFor(`document.getElementById('login').hidden`, 4000);
  ok('success: app is shown at once', await ev(`!document.getElementById('app').hidden`));
  s = await st();
  ok('success: dissolve is running (exiting), auto-stops within ~1 s', s.exiting || !s.running);
  await sleep(1100);
  s = await st();
  ok('after the exit animation everything is freed', !s.running && !s.raf && s.canvases === 0 && !(await ev(`document.getElementById('login').classList.contains('lv-live')`)), s);
  const c = await ev(`__c`);
  ok('GL resources deleted and context released', c.delProg >= 1 && c.delBuf >= 1 && c.lose >= 1, c);

  // logout: effect comes back
  await ev(`document.getElementById('logout').click()`);
  await waitFor(`LoginFx.state().canvases===2`, 3000);
  ok('logging out recreates the effect', (await st()).gl);

  // error: card returns, burst cancelled, flash only once per login
  const fl0 = await ev(`__fl`);
  await submit('sai');
  await sleep(150);
  ok('error attempt: storm starts', /lv-storm/.test(await cardCls()));
  await waitFor(`document.querySelector('#login .error').textContent!==''`, 4000);
  await sleep(100);
  s = await st();
  ok('error: message is in the card at once', (await errText()).length > 3 && !/lv-storm|lv-pending/.test(await cardCls()), await cardCls());
  ok('error: effect cancelled (not pending, storm 0, aria-busy removed)', !s.pending && s.storm === 0 && await ev(`!document.querySelector('.lv-card').hasAttribute('aria-busy')`), s);
  await waitFor(`LoginFx.state().particles===0`, 5000).catch(() => { });
  ok('error: burst particles gone', (await st()).particles === 0, await st());
  await waitFor(`+getComputedStyle(document.querySelector('.lv-card')).opacity>.95`, 3000);
  ok('error: card fully visible again', true);
  await submit('sai'); await waitFor(`document.querySelector('#login .error').textContent!==''`, 4000);
  ok('second attempt: no second flash in the same login', (await ev(`__fl`)) === fl0 + 1, [fl0, await ev(`__fl`)]);

  // stop() frees everything and is repeatable
  await ev(`LoginFx.stop()`);
  s = await st(); const c2 = await ev(`__c`);
  ok('stop(): no raf, no canvases, no top layer, lose_context called', !s.running && !s.raf && s.canvases === 0 && await ev(`!document.querySelector('.lv-top')&&!document.getElementById('login').classList.contains('lv-live')`) && c2.lose >= 2, { s, c2 });
  await ev(`LoginFx.stop(); LoginFx.onError(); LoginFx.onSuccess(); LoginFx.onSubmit()`);
  ok('hooks are harmless when stopped', !(await st()).running);
  await ev(`LoginFx.start(); LoginFx.start()`);
  ok('start() twice keeps a single set of canvases', (await st()).canvases === 2);
  ok('no console errors on the WebGL path', app.errors().filter(real).length === 0, app.errors());
}

// ---------- 2. focus rings, keyboard, phone ----------
await open('', { inject: gl ? '' : NO_GL });
await ev(`document.querySelector('[name=email]').focus()`);
ok('email focus ring visible', await ev(`(()=>{const c=getComputedStyle(document.querySelector('[name=email]'));return c.outlineStyle!=='none'&&parseFloat(c.outlineWidth)>=2})()`));
await app.key('Tab'); await app.key('Tab');
ok('keyboard reaches the button; its focus ring is visible', await ev(`document.activeElement===document.querySelector('#login-form button')&&getComputedStyle(document.activeElement).outlineStyle==='solid'`));
await open('', { w: 390, h: 780, inject: gl ? '' : NO_GL });
ok('phone 390x780: no scroll, card fits inside the screen', await ev(`document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight&&(()=>{const r=document.querySelector('.lv-card').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})()`));
const tall = await ev(`[...document.querySelectorAll('#login input, #login button')].map(e=>Math.round(e.getBoundingClientRect().height))`);
ok('phone: tap targets >= 44px high', tall.length === 3 && tall.every(h => h >= 44), tall);

// ---------- 3. no WebGL ----------
await open('?delay=500', { inject: NO_GL });
let s = await st();
ok('no WebGL: static fallback, no canvases, not live', s.running && !s.gl && s.canvases === 0 && await ev(`!document.getElementById('login').classList.contains('lv-live')&&getComputedStyle(document.getElementById('lv-stage')).display==='none'`), s);
ok('no WebGL: static gradient is painted on the login screen', await ev(`/gradient/.test(getComputedStyle(document.getElementById('login')).backgroundImage)`));
await submit('sai'); await sleep(100);
ok('no WebGL: submit gives a plain fade (lv-pending), no dissolve', /lv-pending/.test(await cardCls()) && !/lv-storm/.test(await cardCls()));
await waitFor(`document.querySelector('#login .error').textContent!==''`, 3000); await sleep(50);
ok('no WebGL: error shown, card returns', !/lv-pending/.test(await cardCls()) && (await errText()).length > 3);
await submit('dung'); await waitFor(`document.getElementById('login').hidden`, 3000);
ok('no WebGL: login still succeeds and the effect stops itself', !(await st()).running);
ok('no WebGL: no console errors', app.errors().filter(real).length === 0, app.errors());

// ---------- 4. shader compile failure ----------
if (gl) {
  await open('', { inject: BAD_SHADER });
  s = await st(); const c = await ev(`__c`);
  ok('shader fails: falls back to CSS, canvas removed, context released', s.running && !s.gl && s.canvases === 0 && c.lose >= 1, { s, c });
  ok('shader fails: no console errors', app.errors().filter(real).length === 0, app.errors());
}

// ---------- 5. reduced motion ----------
await open('?delay=500', { reduced: true });
s = await st();
ok('reduced motion: no canvases, no GL, no animation loop', s.running && !s.gl && !s.raf && s.canvases === 0, s);
ok('reduced motion: card entrance is a simple fade', await ev(`getComputedStyle(document.querySelector('.lv-card')).animationName==='lv-fade'`));
await submit('sai'); await sleep(100);
ok('reduced motion: submit = fade only, no blur / scale / flash / burst', await ev(`(()=>{const c=getComputedStyle(document.querySelector('.lv-card'));return c.filter==='none'&&(c.transform==='none'||c.transform==='matrix(1, 0, 0, 1, 0, 0)')})()`) && (await st()).particles === 0 && !(await st()).flashed);
await waitFor(`document.querySelector('#login .error').textContent!==''`, 3000);
ok('reduced motion: error shown', (await errText()).length > 3);

// ---------- 6. contrast (worst case: the brightest possible backdrop under the translucent card) ----------
await open('', { inject: NO_GL });
await ev(`document.querySelector('#login .error').textContent='Email hoặc mật khẩu không đúng.'`);
const cs = await ev(`(()=>{const q=s=>document.querySelector(s),g=(e,p)=>getComputedStyle(e)[p],card=q('.lv-card');
  return {h1:g(q('#login h1'),'color'),sub:g(q('#login .muted'),'color'),label:g(q('.f span'),'color'),input:g(q('[name=email]'),'color'),inputBg:g(q('[name=email]'),'backgroundColor'),
    inputBorder:g(q('[name=email]'),'borderTopColor'),cardBg:g(card,'backgroundImage'),err:g(q('#login .error'),'color'),errBg:g(q('#login .error'),'backgroundColor'),
    btn:g(q('#login-form button'),'color'),btnBg:g(q('#login-form button'),'backgroundImage'),border:g(card,'borderTopColor')}})()`);
const num = t => t.match(/[\d.]+/g).map(Number);
const rgba = t => { const [r, g, b, a = 1] = num(t); return [r, g, b, a]; };
const over = (top, bot) => { const [r, g, b, a] = top; return [0, 1, 2].map(i => (top[i] * a + bot[i] * (1 - a))); };
const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const WHITE = [255, 255, 255];
const cardStops = [...cs.cardBg.matchAll(/rgba?\(([^)]+)\)/g)].map(m => rgba('(' + m[1] + ')'));
const cardBg = cardStops.map(c => over(c, WHITE)).sort((a, b) => lum(b) - lum(a))[0];   // lighter stop over pure white
const inBg = over(rgba(cs.inputBg), cardBg), errBg = over(rgba(cs.errBg), cardBg);
const btnStops = [...cs.btnBg.matchAll(/rgb\(([^)]+)\)/g)].map(m => num('(' + m[1] + ')'));
const res = {
  h1: cr(num(cs.h1), cardBg), sub: cr(num(cs.sub), cardBg), label: cr(num(cs.label), cardBg), input: cr(num(cs.input), inBg), error: cr(num(cs.err), errBg),
  button: Math.min(...btnStops.map(b => cr(num(cs.btn), b))), inputBorder: cr(over(rgba(cs.inputBorder), cardBg), inBg),
};
console.log('contrast (worst case):', Object.entries(res).map(([k, v]) => k + ' ' + v.toFixed(1)).join(', '));
ok('text contrast >= 4.5:1 (heading, sub, label, input, error, button)', ['h1', 'sub', 'label', 'input', 'error', 'button'].every(k => res[k] >= 4.5), res);
ok('input border contrast >= 3:1 against the card', res.inputBorder >= 3, res);

// ---------- 7. the real form in web/index.html: a bare login name is sent as name@kho.local ----------
const real2 = await openApp({ fake: `window.signIns=[];window.db.auth.signInWithPassword=async a=>{signIns.push(a);return{error:null}};0` });
const signIn = async v => { await real2.ev(`signIns.length=0;(()=>{const f=document.getElementById('login-form');f.email.value=${JSON.stringify(v)};f.password.value='pw-12345678';f.requestSubmit()})()`); await sleep(100); return real2.ev(`signIns`); };
ok('real form: label, plain text input (no browser e-mail check), autocomplete username', await real2.ev(`(()=>{const i=document.querySelector('#login-form [name=email]');return i.labels[0].textContent.includes('Tên đăng nhập hoặc e-mail')&&i.type==='text'&&i.autocomplete==='username'&&i.required})()`));
ok('real form: a bare name (trimmed, lower-cased) is sent as name@kho.local', JSON.stringify(await signIn('  An.Nguyen ')) === JSON.stringify([{ email: 'an.nguyen@kho.local', password: 'pw-12345678' }]));
ok('real form: an e-mail is sent unchanged', JSON.stringify(await signIn('Bao@Gmail.com')) === JSON.stringify([{ email: 'Bao@Gmail.com', password: 'pw-12345678' }]));
await real2.close();

await done();
