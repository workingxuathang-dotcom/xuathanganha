'use strict';
// Login screen effects: a raw WebGL1 aurora (curtains + snowy mountains + rippled water reflection) behind the glass card,
// a 2D layer for snow and the submit burst. window.LoginFx.{start, stop, onSubmit, onError, onSuccess, state}.
// Never blocks the login: onSubmit only decorates, the real sign-in runs at once. If anything fails (no WebGL, shader error,
// lost context, reduced motion) the page keeps the static CSS aurora from login.css and the card works the same.
window.LoginFx = (function () {
  const STEP = 1000 / 45;          // ~45 fps cap
  const DPR_CAP = 1.5, EXIT_MS = 900, PENDING_MAX_MS = 8000;
  const reduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  let S = null;                    // the running effect, null when stopped

  const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  const FS = `precision highp float;
uniform vec2 uRes, uMouse; uniform vec3 uCard; uniform float uT, uStorm, uGlow;
const float HZ = .38;
float h11(float n){ return fract(sin(n*127.1)*43758.5453); }
float vn(float x){ float i=floor(x), f=fract(x); f=f*f*(3.-2.*f); return mix(h11(i),h11(i+1.),f); }
float vn2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h11(i.x+i.y*57.),h11(i.x+1.+i.y*57.),f.x), mix(h11(i.x+(i.y+1.)*57.),h11(i.x+1.+(i.y+1.)*57.),f.x), f.y); }
float ridge(float x, float s){ float a=0., amp=.5, f=1.;
  for(int i=0;i<4;i++){ float n=1.-abs(2.*vn(x*f+s)-1.); a+=n*n*amp; amp*=.5; f*=2.03; } return a; }
float nearH(float x){ return HZ + .015 + .27*ridge(x*3.2, 1.); }

vec3 scene(vec2 p, float asp){
  float x = p.x*asp, h = (p.y-HZ)/(1.-HZ);
  vec3 col = mix(vec3(.03,.08,.11), vec3(.012,.02,.05), clamp(h*1.4,0.,1.)) + vec3(.02,.08,.07)*exp(-h*6.);
  vec3 au = vec3(0.);
  for(int i=0;i<3;i++){
    float fi=float(i), sc=2.2+fi*1.6;
    float sway = sin(p.y*(2.+fi)+uT*(.25+.08*fi)+fi*2.1)*.35 + sin(uT*.13+fi*3.)*.6 + (uMouse.x-.5)*.4*(1.+fi*.3);
    float xs = x*sc + sway + fi*7.3;
    float curtain = smoothstep(.32,.72,vn(xs*2.3+uT*.05));
    float top = .42 + .6*vn(xs*.9-uT*.04+11.) + uStorm*.2;
    float rays = .5 + .5*vn(x*(70.+fi*35.)+uT*(.6+.2*fi));
    float env = smoothstep(0.,.04,h) * exp(-h/(top*.7)) * (1.-smoothstep(top-.15,top+.15,h));
    float k = clamp(h/top,0.,1.);
    vec3 c = mix(vec3(.1,1.,.62), vec3(.25,.6,1.), smoothstep(.2,.55,k));
    c = mix(c, vec3(.85,.28,.92), smoothstep(.55,1.,k));
    au += c * curtain * env * rays * (1.-fi*.22) * 1.25;
  }
  float dx = x - uCard.x*asp;
  au *= 1. + uGlow*.5*exp(-dx*dx*4.) + uStorm*.6;
  au = mix(au, vec3(.55,.3,1.)*dot(au,vec3(.45,.4,.3))*1.3, uStorm*.65);
  float d = length((p-uCard.xy)*vec2(asp,1.));
  col += au*1.6 + vec3(.15,.35,.5)*exp(-d*d*6.)*uGlow*.22;
  vec3 tint = vec3(.12,.5,.45)*(.7+uGlow*.3) + vec3(.25,.1,.5)*uStorm;
  // far ridge: pale and hazy
  float rf = HZ + .03 + .17*ridge(x*2.4+2., 5.);
  float mf = 1.-smoothstep(rf-.002, rf+.002, p.y);
  vec3 cf = mix(vec3(.07,.11,.15), vec3(.34,.42,.48), smoothstep(rf-.05, rf, p.y)) + tint*.2;
  col = mix(col, cf, mf*.92);
  // near ridge: dark rock, snow on top, lit by the aurora
  float rn = nearH(x), e = .004;
  float slope = (nearH(x+e)-nearH(x-e))/(2.*e);
  float lit = clamp(.5 - slope*.28, .08, 1.);
  float snow = smoothstep(rn-.06+.025*vn2(vec2(x*22.,p.y*45.)), rn-.012, p.y);
  vec3 cn = mix(vec3(.03,.045,.07)*(.6+.8*lit), vec3(.72,.79,.84)*(.25+.75*lit), snow) + tint*(.3+.4*snow);
  cn = mix(cn, vec3(.06,.2,.22), exp(-(p.y-HZ)*28.)*.5);
  col = mix(col, cn, 1.-smoothstep(rn-.002, rn+.002, p.y));
  return col;
}

void main(){
  vec2 uv = gl_FragCoord.xy/uRes; float asp = uRes.x/uRes.y;
  vec2 q = uv; float dep = 0.;
  if (uv.y < HZ) {                         // water: mirror the scene with a travelling ripple
    dep = (HZ-uv.y)/HZ;
    q.y = HZ + (HZ-uv.y)*.85;
    q.x += sin(uv.y*140.-uT*1.6+vn(uv.x*asp*6.+uT*.1)*6.)*.0035*(.3+dep*2.) + sin(uv.y*55.+uT*.9)*.002;
  }
  vec3 col = scene(q, asp);
  if (uv.y < HZ) {
    col *= mix(vec3(.62,.74,.88), vec3(.25,.36,.56), dep);
    col += vec3(.05,.15,.15)*pow(vn(uv.x*asp*40.+uT*.3)*(.5+.5*sin(uv.y*220.-uT*2.)),3.)*(1.-dep*.6);
    col = mix(col, vec3(.01,.025,.04), dep*.55);
  }
  col += vec3(.3,.7,.7)*.12*exp(-abs(uv.y-HZ)*220.);
  vec2 v = (uv-.5)*vec2(asp*.7,1.);
  col *= 1. - .5*dot(v,v);
  col = pow(max(col,0.), vec3(.92));
  col += (h11(dot(gl_FragCoord.xy,vec2(12.9898,78.233))+uT)-.5)/255.;
  gl_FragColor = vec4(col,1.);
}`;

  function initGL(cv) {
    const gl = cv.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
    if (!gl) return null;
    const g = { gl, sh: [], prog: null, buf: null, u: {} };
    const fail = () => { release(g); return null; };
    const pf = gl.getShaderPrecisionFormat && gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    if (!pf || !pf.precision) return fail();                       // noise needs highp
    const sh = (type, src) => { const s = gl.createShader(type); g.sh.push(s); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; };
    const vs = sh(gl.VERTEX_SHADER, VS), fs = sh(gl.FRAGMENT_SHADER, FS);
    if (!vs || !fs) return fail();
    g.prog = gl.createProgram(); gl.attachShader(g.prog, vs); gl.attachShader(g.prog, fs); gl.linkProgram(g.prog);
    if (!gl.getProgramParameter(g.prog, gl.LINK_STATUS)) return fail();
    gl.useProgram(g.prog);
    g.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); // one big triangle
    const loc = gl.getAttribLocation(g.prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['uRes', 'uMouse', 'uCard', 'uT', 'uStorm', 'uGlow']) g.u[n] = gl.getUniformLocation(g.prog, n);
    const ri = gl.getExtension('WEBGL_debug_renderer_info'), r = ri ? String(gl.getParameter(ri.UNMASKED_RENDERER_WEBGL)) : '';
    g.weak = /swiftshader|llvmpipe|software|mali-[34]\d\d|adreno \(tm\) [1-3]\d\d/i.test(r) || (navigator.hardwareConcurrency || 4) <= 2 || (navigator.deviceMemory || 4) <= 2;
    return g;
  }
  function release(g) {
    const gl = g.gl;
    try {
      if (g.buf) gl.deleteBuffer(g.buf);
      if (g.prog) gl.deleteProgram(g.prog);
      g.sh.forEach(s => gl.deleteShader(s));
      const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); // really free the GPU context
    } catch { }
  }

  const el = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; };

  function start() {
    if (S && S.exiting) stop(); else if (S) return;
    const root = document.getElementById('login'), stage = document.getElementById('lv-stage');
    const card = root && root.querySelector('.lv-card');
    if (!root || !stage || !card) return;
    const s = S = { root, stage, card, gl: null, g: null, raf: 0, last: 0, t0: performance.now(), scale: 1, slow: 0, storm: 0, stormT: 0, glow: .2, glowT: .2,
      mouse: [.5, .55], mouseT: [.5, .55], pend: false, bursted: false, flashed: false, exiting: false, dirty: true, n: 0, cardR: null,
      snow: [], burst: [], timer: 0, cvs: [] };
    if (reduced()) return;                                          // static CSS aurora, card keeps a plain fade
    const cv = el('canvas', '', null); cv.setAttribute('aria-hidden', 'true'); stage.appendChild(cv);
    const g = initGL(cv);
    if (!g) { cv.remove(); return; }                                // no WebGL / shader failed: static CSS aurora
    s.g = g; s.gl = g.gl; s.cv = cv;
    s.scale = g.weak ? .6 : 1;
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); if (S === s) degrade(s); });
    s.top = el('div', 'lv-top', document.body); s.top.setAttribute('aria-hidden', 'true');
    el('div', 'lv-vig', s.top); el('div', 'lv-flash', s.top); el('div', 'lv-wipe', s.top);
    s.fx = el('canvas', '', s.top); s.ctx = s.fx.getContext('2d');
    const w = el('p', 'lv-welcome', s.top); w.textContent = 'Chào mừng đến Kho TP-BTP';
    stage.classList.add('lv-live'); root.classList.add('lv-live');
    const n = Math.min(innerWidth, 900) < 600 ? 45 : 80;
    for (let i = 0; i < n; i++) s.snow.push({ x: Math.random(), y: Math.random(), r: .5 + Math.random() * 1.3, v: .012 + Math.random() * .03, ph: Math.random() * 6.28, a: .35 + Math.random() * .55 });
    s.on = [[window, 'resize', () => { s.dirty = true; measure(s); }], [window, 'pointermove', e => { s.mouseT = [e.clientX / innerWidth, 1 - e.clientY / innerHeight]; s.ptr = inside(s, e); }],
      [card, 'focusin', () => { s.focus = true; measure(s); }], [card, 'focusout', () => { s.focus = false; }],
      [document, 'visibilitychange', () => document.hidden ? halt(s) : run(s)]];
    s.on.forEach(([t, ev, f]) => t.addEventListener(ev, f, { passive: true }));
    measure(s); run(s);
  }
  const inside = (s, e) => { const r = s.card.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
  function measure(s) {
    const r = s.card.getBoundingClientRect();
    if (r.width) s.cardR = r;                                       // keep the last real box: the card is display:none once the app shows
  }
  function degrade(s) { // GL lost: drop to the static CSS look (card keeps working)
    halt(s); s.gl = null; s.cv && s.cv.remove(); s.root.classList.remove('lv-live'); s.stage.classList.remove('lv-live');
    s.top && s.top.remove(); s.top = null; s.card.classList.remove('lv-storm');
  }
  function run(s) { if (S !== s || s.raf || !s.gl || document.hidden) return; s.last = 0; s.raf = requestAnimationFrame(t => frame(s, t)); }
  function halt(s) { if (s.raf) cancelAnimationFrame(s.raf); s.raf = 0; }

  function size(s) {
    const k = Math.min(window.devicePixelRatio || 1, DPR_CAP), w = innerWidth * k, h = innerHeight * k;
    s.cv.width = Math.max(2, Math.round(w * s.scale)); s.cv.height = Math.max(2, Math.round(h * s.scale));
    s.fx.width = Math.round(w); s.fx.height = Math.round(h); s.k = k;
    s.gl.viewport(0, 0, s.cv.width, s.cv.height); s.dirty = false;
  }

  function frame(s, now) {
    if (S !== s) return;
    s.raf = requestAnimationFrame(t => frame(s, t));
    const dt = now - s.last;
    if (dt < STEP) return;
    const first = !s.last; s.last = now - (dt % STEP);              // pace to ~45 fps on average even on a 60 Hz screen
    const d = first ? .016 : Math.min(dt, 100) / 1000;
    if (s.dirty) size(s);
    if (++s.n % 30 === 0) measure(s);
    // adaptive quality: if frames keep arriving slower than ~30 fps, render fewer pixels
    if (!first) { s.slow = dt > 34 ? s.slow + 1 : Math.max(0, s.slow - 1); if (s.slow > 24 && s.scale > .5) { s.scale = Math.max(.5, s.scale * .75); s.slow = 0; s.dirty = true; } }
    const ease = (a, b, r) => a + (b - a) * (1 - Math.exp(-d * r));
    s.storm = ease(s.storm, s.stormT, s.stormT > s.storm ? 9 : 2.5);
    s.glowT = s.focus ? 1 : s.ptr ? .6 : .2; s.glow = ease(s.glow, s.glowT, 3);
    s.mouse = [ease(s.mouse[0], s.mouseT[0], 2), ease(s.mouse[1], s.mouseT[1], 2)];
    const r = s.cardR, gl = s.gl, u = s.g.u;
    gl.uniform2f(u.uRes, s.cv.width, s.cv.height);
    gl.uniform1f(u.uT, ((now - s.t0) / 1000) % 4000);
    gl.uniform1f(u.uStorm, s.storm); gl.uniform1f(u.uGlow, s.glow);
    gl.uniform2f(u.uMouse, s.mouse[0], s.mouse[1]);
    gl.uniform3f(u.uCard, r ? (r.left + r.width / 2) / innerWidth : .5, r ? 1 - (r.top + r.height / 2) / innerHeight : .5, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    particles(s, d, now);
  }

  function particles(s, d, now) {
    const c = s.ctx, W = s.fx.width, H = s.fx.height, k = s.k;
    c.clearRect(0, 0, W, H); c.globalCompositeOperation = 'lighter';
    for (const p of s.snow) {
      p.y += p.v * d; if (p.y > 1.02) { p.y = -.02; p.x = Math.random(); }
      const tw = .65 + .35 * Math.sin(now / 700 + p.ph);
      c.fillStyle = `rgba(225,240,255,${p.a * tw})`;
      c.beginPath(); c.arc((p.x + Math.sin(now / 2600 + p.ph) * .008) * W, p.y * H, p.r * k, 0, 6.283); c.fill();
    }
    for (let i = s.burst.length - 1; i >= 0; i--) {
      const p = s.burst[i]; p.age += d * (p.kill ? 6 : 1);
      if (p.age >= p.life) { s.burst.splice(i, 1); continue; }
      const drag = Math.exp(-d * 1.6); p.vx *= drag; p.vy = p.vy * drag - 14 * d; p.x += p.vx * d; p.y += p.vy * d;
      c.fillStyle = `hsla(${p.h},90%,${p.l}%,${(1 - p.age / p.life) * .9})`;
      c.beginPath(); c.arc(p.x * k, p.y * k, p.r * k, 0, 6.283); c.fill();
    }
  }
  function burst(s) { // the card turns into particles
    const r = s.cardR; if (!r || !s.gl) return;
    s.bursted = true;
    const n = r.width < 360 ? 110 : 170, cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    for (let i = 0; i < n; i++) {
      const x = r.left + Math.random() * r.width, y = r.top + Math.random() * r.height, a = Math.atan2(y - cy, x - cx) + (Math.random() - .5) * .8, sp = 40 + Math.random() * 220;
      s.burst.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, r: 1 + Math.random() * 2.4, age: 0, life: .8 + Math.random() * .8, kill: false,
        h: [165, 175, 190, 265, 285][i % 5], l: 60 + Math.random() * 30 });
    }
  }

  function stop() {
    if (!S) return;
    const s = S; S = null;
    clearTimeout(s.timer); halt(s);
    (s.on || []).forEach(([t, ev, f]) => t.removeEventListener(ev, f));
    if (s.g) release(s.g);
    if (s.cv) { s.cv.width = s.cv.height = 0; s.cv.remove(); }
    if (s.top) s.top.remove();
    s.stage.classList.remove('lv-live', 'lv-exit'); s.root.classList.remove('lv-live');
    s.card.classList.remove('lv-storm', 'lv-pending'); s.card.removeAttribute('aria-busy');
  }
  function onSubmit() {
    const s = S; if (!s || s.pend || s.exiting) return;
    s.pend = true; s.card.setAttribute('aria-busy', 'true');
    clearTimeout(s.timer); s.timer = setTimeout(onError, PENDING_MAX_MS); // a hung request must not leave the card hidden
    if (!s.gl) { s.card.classList.add('lv-pending'); return; }       // reduced motion / no WebGL: a plain fade
    s.card.classList.add('lv-storm'); s.stormT = 1; measure(s);
    s.top.classList.add('lv-storm-on');
    if (!s.flashed) { s.flashed = true; s.top.classList.add('lv-flash-on'); } // one soft flash per login
    burst(s);
  }
  function onError() {
    const s = S; if (!s || s.exiting) return;
    clearTimeout(s.timer); s.pend = false; s.card.removeAttribute('aria-busy');
    s.card.classList.remove('lv-storm', 'lv-pending'); s.stormT = 0;
    if (s.top) s.top.classList.remove('lv-storm-on');
    s.burst.forEach(p => { p.kill = true; });                       // the particles fade out quickly
    s.bursted = false;
  }
  function onSuccess() {
    const s = S; if (!s || s.exiting) return;
    clearTimeout(s.timer); s.pend = false;
    if (!s.gl) return stop();
    s.exiting = true; s.stormT = 1;
    if (!s.bursted) burst(s);
    s.top.classList.add('lv-storm-on', 'lv-exit'); s.stage.classList.add('lv-exit');
    s.timer = setTimeout(stop, EXIT_MS + 30);                       // the app is already on screen; this only fades the aurora out over it
  }
  function state() {
    return { running: !!S, gl: !!(S && S.gl), raf: !!(S && S.raf), exiting: !!(S && S.exiting), pending: !!(S && S.pend),
      scale: S ? S.scale : 0, storm: S ? S.stormT : 0, particles: S ? S.burst.length : 0, flashed: !!(S && S.flashed),
      canvases: document.querySelectorAll('.lv-stage canvas, .lv-top canvas').length };
  }
  return { start, stop, onSubmit, onError, onSuccess, state };
})();
