/* ==========================================================================
   Interactive twin: the controller of the demo. Mounted on [data-demo];
   settings in data/demo-config.js, markup in index.html, styles in css/demo.css.

     js/twin-sim.js    the reduced joint model (learned law + finger pad)
     js/twin-view.js   the gaussian viewport
     this file         objects, the tutorial clip, pointer input, overlay, chart

   The demo shows our twin only. The baselines are compared in the clips of
   the results section (js/compare.js).

   Two halves side by side
     left   the tutorial: a clip of the object's twin under drags it never saw
            (trained point, unseen points, a radial pull), cut from the video
            by tools/export_tutorial.py
     right  the twin: the cursor is the hand, the drag vector is the force on the
            grasped point, the twin answers it live with its learned law. The chart
            below follows it, and a tag names the mechanism while it acts (tags of
            data/demo-config.js)
   ========================================================================== */
(function () {
'use strict';
const CFG = window.HAPTWIN_DEMO, Sim = window.HapTwinSim, View = window.HapTwinView;
if (!CFG || !Sim || !View) return;
const V = View.vec, clamp = V.clamp;
const SVG = (tag, attrs, inner) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}>${inner || ''}</${tag}>`;
const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

function mount(root) {
  const $ = n => root.querySelector(`[data-el="${n}"]`);
  const css = n => getComputedStyle(root).getPropertyValue(n).trim();
  const stage = $('stage'), overlay = $('overlay');
  const QS = new URLSearchParams(location.search);
  const st = {
    item: null, twin: null, view: null, laws: {}, sims: [],
    consent: QS.has('autoload'), token: 0,
    finger: null, hover: null, orbit: null, viewS: 0, viewAnim: null, touched: false, acc: 0, gain: CFG.hand.gain,
    chart: null, leverShown: 0, tagUntil: [],
  };

  // ---------- helpers on the current twin ----------
  // q runs from the start pose of the take (q_open) to its goal (q_closed). A take of kind 'open' opens the part,
  // so there the start is the closed pose and the goal the open one.
  const sgC = () => Math.sign(st.twin.q_closed - st.twin.q_open) || 1;                 // +q moves towards the goal
  const goalOpen = () => st.twin.kind === 'open';
  const opening = q => sgC() * (st.twin.q_closed - q) * st.twin.joint.scale;         // deg or cm still to go, 0 = goal
  const ajar = q => (goalOpen() ? opening(st.twin.q_open) - opening(q) : opening(q));  // deg or cm open, 0 = closed
  const toward = () => (goalOpen() ? 'Opening' : 'Closing'), away = () => (goalOpen() ? 'Closing' : 'Opening');
  const fmtOpen = v => `${Math.max(v, 0).toFixed(st.twin.joint.unit === 'cm' ? 1 : 0)}${st.twin.joint.unit === 'cm' ? ' cm' : '°'}`;
  const slide = () => st.twin.joint.type === 'prismatic';
  const LIVE = 0;                                  // the one pane of the view
  const colorOf = () => css('--ours');

  // ---------- object tabs, and the take switch of an object with a closing and an opening twin ----------
  const objects = [];
  for (const t of CFG.twins) { const id = t.object || t.id; let o = objects.find(x => x.id === id);
    if (!o) objects.push(o = { id, first: t, takes: [] }); o.takes.push(t); }
  const kindOf = t => t.take || 'close', objOf = t => objects.find(o => o.takes.includes(t));
  const tabs = $('objects');
  tabs.innerHTML = objects.map(({ id, first: t }) => `<button type="button" role="tab" data-id="${id}" aria-selected="false">
      ${t.poster ? `<img src="${t.poster}" alt="" loading="lazy">` : ''}<span><b>${t.title}</b><small>${t.mechanism}</small></span></button>`).join('');
  tabs.addEventListener('click', e => { const b = e.target.closest('button[data-id]'); if (!b) return;
    const o = objects.find(x => x.id === b.dataset.id), t = o.takes.find(x => kindOf(x) === st.take) || o.takes[0];
    if (t !== st.item) select(t); });
  const takeEl = $('take');
  if (takeEl) takeEl.addEventListener('click', e => { const b = e.target.closest('button[data-take]'); if (!b || !st.item) return;
    const t = objOf(st.item).takes.find(x => kindOf(x) === b.dataset.take); st.take = b.dataset.take; if (t && t !== st.item) select(t); });

  async function select(item) {
    const token = ++st.token;
    st.item = item; st.take = kindOf(item); st.finger = null; st.orbit = null; st.hover = null;
    if (st.view) { st.view.dispose(); st.view = null; const c = $('gl'); c.replaceWith(c.cloneNode(false)); }
    delete root.dataset.ready;
    tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', b.dataset.id === objOf(item).id));
    if (takeEl) { const ts = objOf(item).takes; takeEl.hidden = ts.length < 2;
      takeEl.querySelector('.seg').innerHTML = ts.map(t => `<button type="button" data-take="${kindOf(t)}" aria-pressed="${t === item}">${kindOf(t) === 'open' ? 'Opening' : 'Closing'}</button>`).join(''); }
    showTutorial(item);
    $('gate').hidden = false; $('loading').hidden = true;
    $('poster').hidden = !item.poster; if (item.poster) $('poster').src = item.poster;
    $('loadSize').textContent = `${item.downloadMB} MB`;
    $('load').disabled = true;
    overlay.getContext('2d').clearRect(0, 0, overlay.width, overlay.height);
    try {
      const twin = await (await fetch(item.base + 'twin.json')).json();
      if (token !== st.token) return;
      st.twin = twin; st.laws = {};
      for (const [id, m] of Object.entries(twin.models)) st.laws[id] = Sim.makeLaw(m, twin.body);
      st.viewS = 0;
      rebuild();
      $('load').disabled = false;
      if (st.consent) loadGaussians();
    } catch (err) { fail(err); }
  }
  function fail(err) {
    console.error(err);
    if (location.protocol === 'file:') {      // a page opened from the disk cannot read the twin data: say how to open it
      const page = decodeURIComponent(location.pathname.split('/').pop()) || 'index.html';
      $('gate').hidden = false; $('loading').hidden = true; $('load').hidden = true;
      $('gateNote').innerHTML = `The 3D twins load over HTTP. In the folder of this page, run <code>python3 -m http.server 8000</code><br>and open <code>http://localhost:8000/${page}</code>`;
      $('gateNote').classList.add('is-help');
      return;
    }
    $('gate').hidden = true; $('loading').hidden = false; $('loadtext').textContent = 'Could not load the twin: ' + ((err && err.message) || err);
  }

  async function fetchBin(url, expect, onProgress, parts) {
    if (parts) {              // a file split into parts (hosts with a size limit per file and a list of served types):
                              // name.0.bin, name.1.bin, …, or base64 text name.0.b64.txt, … when parts is { n, b64: true }
      const n = parts.n || parts, b64 = !!parts.b64, got = new Array(n).fill(0);
      const bufs = await Promise.all([...Array(n)].map(async (_, i) => {
        const raw = await fetchBin(url.replace(/\.bin$/, b64 ? `.${i}.b64.txt` : `.${i}.bin`), 0,
          k => { got[i] = b64 ? k * 0.75 : k; onProgress(got.reduce((a, b) => a + b, 0)); });
        if (!b64) return raw;
        const s = atob(new TextDecoder().decode(raw).trim()), u = new Uint8Array(s.length);
        for (let j = 0; j < s.length; j++) u[j] = s.charCodeAt(j);
        return u.buffer; }));
      const out = new Uint8Array(bufs.reduce((a, b) => a + b.byteLength, 0)); let o = 0;
      for (const b of bufs) { out.set(new Uint8Array(b), o); o += b.byteLength; }
      return out.buffer;
    }
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    if (!r.body || !r.body.getReader) return r.arrayBuffer();
    const reader = r.body.getReader();
    let out = new Uint8Array(+r.headers.get('Content-Length') || expect), n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (n + value.length > out.length) { const big = new Uint8Array(Math.max(out.length * 2, n + value.length)); big.set(out.subarray(0, n)); out = big; }
      out.set(value, n); n += value.length; onProgress(n);
    }
    return out.buffer.byteLength === n ? out.buffer : out.slice(0, n).buffer;
  }
  async function loadGaussians() {
    const token = st.token, item = st.item, G = st.twin.gauss;
    st.consent = true;
    $('gate').hidden = true; $('loading').hidden = false;
    try {
      const size = { a: G.n * 32, b: G.n_sh * 45 }, got = { a: 0, b: 0 };
      const show = () => { const f = (got.a + got.b) / (size.a + size.b); $('progress').style.width = `${(f * 100).toFixed(1)}%`; $('loadtext').textContent = `Loading 3D Gaussians… ${(f * 100).toFixed(0)}%`; };
      show();
      const [splats, sh] = await Promise.all([fetchBin(item.base + 'splats.bin', size.a, n => { got.a = n; show(); }, (item.parts || {}).splats),
        G.n_sh ? fetchBin(item.base + 'sh.bin', size.b, n => { got.b = n; show(); }, (item.parts || {}).sh) : null]);
      if (token !== st.token) return;
      $('loadtext').textContent = 'Preparing…';
      await new Promise(r => setTimeout(r, 30));
      const canvas = $('gl');
      const view = View.create({ canvas, twin: st.twin, splats, sh, fit: CFG.view.fit, stageColor: () => css('--stage') });
      if (!view) { $('loadtext').textContent = 'This demo needs WebGL2.'; return; }
      st.view = view; st.viewS = QS.has('view') ? +QS.get('view') : 0;
      // the browser took the context away (GPU reset, too many 3D pages): back to the poster, one click reloads
      canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (st.view !== view) return;
        view.dispose(); st.view = null; canvas.replaceWith(canvas.cloneNode(false)); delete root.dataset.ready; $('loading').hidden = true; $('gate').hidden = false; });
      rebuild();
    } catch (err) { fail(err); }
  }
  $('load').addEventListener('click', loadGaussians);

  // ---------- the tutorial clip of the object: fetched whole (seeking and looping need no range requests),
  // the file itself where fetch cannot read it (a page opened from the disk); it plays while the demo is on screen
  const clip = $('tutorial');
  async function showTutorial(item) {
    if (!clip) return;
    if (clip._url) { URL.revokeObjectURL(clip._url); clip._url = null; }
    const src = item.tutorial + '.mp4';
    clip.poster = item.tutorial + '.webp'; clip.removeAttribute('src');
    try { const r = await fetch(src); if (!r.ok) throw new Error(r.status); const u = URL.createObjectURL(await r.blob());
      if (st.item !== item) { URL.revokeObjectURL(u); return; } clip._url = u; clip.src = u; }
    catch (err) { if (st.item === item) clip.src = src; }
    if (st.clipOn) clip.play().catch(() => {});
  }
  const playClip = on => { if (!clip) return; st.clipOn = on; if (on && !st.clipPaused) clip.play().catch(() => {}); else clip.pause(); };
  if (clip) {
    clip.addEventListener('play', () => { $('play').dataset.playing = '1'; });
    clip.addEventListener('pause', () => { $('play').dataset.playing = '0'; });
    $('play').addEventListener('click', () => { st.clipPaused = !clip.paused; if (clip.paused) clip.play().catch(() => {}); else clip.pause(); });
    clip.addEventListener('click', () => $('play').click());
  }

  // ---------- the pane of the twin ----------
  const startQ = () => { const tw = st.twin; return QS.has('opening') ? tw.q_closed - sgC() * +QS.get('opening') / tw.joint.scale : tw.q_open; };
  function rebuild() {
    const tw = st.twin; if (!tw) return;
    st.sims = [{ law: st.laws.ours, S: { q: startQ(), v: 0, fn: 0 }, along: 0, F: null }];
    st.finger = null; st.acc = 0; st.tagUntil = [];
    if (st.view) st.view.setPanes(1);
    const part = tw.part.toLowerCase();
    $('panes').innerHTML = '<div class="demo-pane"><span class="pane-title">Your Turn<small>Drag anywhere, in any direction</small></span><span class="pane-tag" data-k="tag" hidden></span>' +
      '<div class="pane-gauge" data-ok="0"><span data-k="lab">Along Joint</span><b data-k="val">0.0 N</b>' +
      '<span class="g-bar"><i data-k="have"></i><i data-k="need"></i></span><span class="g-note" data-k="note"></span></div></div>';
    $('dial').hidden = !(st.view && st.view.hasArc);
    $('hint').textContent = `Drag the ${part} anywhere` + (tw.cameras.length > 1 ? ' · drag the background to rotate' : '');
    $('hint').classList.toggle('is-gone', st.touched);
    clearTimeout(st.hintTimer); st.hintTimer = setTimeout(() => $('hint').classList.add('is-gone'), 7000);
    buildChart(); updateReadouts();
  }
  const gainEl = $('gain'); gainEl.min = CFG.hand.gainMin; gainEl.max = CFG.hand.gainMax; gainEl.value = st.gain;
  const showGain = () => { $('gainOut').textContent = `${st.gain.toFixed(2)} N/cm`; };
  gainEl.addEventListener('input', () => { st.gain = +gainEl.value; showGain(); }); showGain();
  $('reset').addEventListener('click', () => { if (!st.twin) return; st.finger = null; st.sims[LIVE].S = { q: startQ(), v: 0, fn: 0 }; st.sims[LIVE].along = 0; st.sims[LIVE].F = null; animateView(0); });

  // ---------- camera: drag the background, the view moves on the arc and springs back at its ends ----------
  const band = s => (s < 0 ? s / (1 - 6 * s) : s > 1 ? 1 + (s - 1) / (1 + 6 * (s - 1)) : s);
  function animateView(to, dur) { st.viewAnim = { from: st.viewS, to, t: 0, dur: dur || 0.45, next: null }; }
  function peek() {          // a short swing that shows the view can move
    if (!st.view || !st.view.hasArc || reduceMotion() || QS.has('view')) return;
    st.viewAnim = { from: 0, to: 0.3, t: 0, dur: 0.8, next: { from: 0.3, to: 0, t: 0, dur: 0.9, next: null } };
  }
  function stepView(dt) {
    const a = st.viewAnim;
    if (a && !st.orbit) {
      a.t += dt; const u = clamp(a.t / a.dur, 0, 1), e = u * u * (3 - 2 * u);
      st.viewS = a.from + (a.to - a.from) * e;
      if (u >= 1) st.viewAnim = a.next;
    }
    if (!st.view) return;
    st.view.setView(st.viewS);
    const k = $('dial').querySelector('[data-k]');
    if (k) { const s = clamp(st.viewS, 0, 1), u = st.view.arcSpan < 0 ? 1 - s : s, a2 = (-38 + 76 * u) * Math.PI / 180;
      k.setAttribute('cx', (30 + 34 * Math.sin(a2)).toFixed(1)); k.setAttribute('cy', (44 - 34 * Math.cos(a2)).toFixed(1)); }
  }

  // ---------- pointer input ----------
  const local = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function planeHit(i, x, y, P, n) {
    const ry = st.view.ray(i, x, y), den = V.dot(ry.dir, n); if (Math.abs(den) < 1e-6) return null;
    const t = V.dot(V.sub(P, ry.eye), n) / den; return t > 0 ? V.add(ry.eye, V.mul(ry.dir, t)) : null;
  }
  const touch = () => { if (!st.touched) { st.touched = true; $('hint').classList.add('is-gone'); } st.viewAnim = null; };
  stage.addEventListener('pointerdown', e => {
    if (!st.view || !st.view.ready || e.button > 0) return;
    const [x, y] = local(e), i = st.view.paneAt(x);
    const hit = i === LIVE ? st.view.pick(i, x, y) : null;
    if (hit) {
      const P = st.view.partPoint(i, hit);      // the drag moves in the view plane through the grasped point
      st.finger = { pane: i, p: hit, P, n: st.view.basis.fwd, target: P, smooth: P, rho: st.view.lever(hit) };
      stage.dataset.cursor = 'pull'; touch();
    } else if (st.view.hasArc) { st.orbit = { x: e.clientX, s: st.viewS }; stage.dataset.cursor = 'orbit'; touch(); }
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', e => {
    if (!st.view || !st.view.ready) return;
    const [x, y] = local(e), f = st.finger;
    if (f) { const w = st.view.paneRect(0).w, h = planeHit(f.pane, x - (st.view.paneAt(x) - f.pane) * w, y, f.P, f.n);   // the same spot in the pane the drag started in
      if (h && V.norm(V.sub(h, f.P)) < 1.5) f.target = h; return; }
    if (st.orbit) { st.viewS = band(st.orbit.s + (e.clientX - st.orbit.x) * CFG.view.dragSpeed / st.view.arcSpan); return; }
    const i = st.view.paneAt(x), hit = i === LIVE ? st.view.pick(i, x, y) : null;
    st.hover = hit ? { pane: i, p: hit } : null;
    stage.dataset.cursor = hit ? 'grab' : (st.view.hasArc ? 'canorbit' : '');
  });
  const release = () => { st.finger = null; if (st.orbit) { st.orbit = null; animateView(clamp(st.viewS, 0, 1), 0.3); } stage.dataset.cursor = ''; };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  stage.addEventListener('pointerleave', () => { if (!st.finger) st.hover = null; });
  stage.addEventListener('contextmenu', e => e.preventDefault());
  // touch: the page scrolls vertically over the stage unless the finger starts on the part
  stage.addEventListener('touchstart', e => { if (st.finger) e.preventDefault(); }, { passive: false });
  stage.addEventListener('touchmove', e => { if (st.finger) e.preventDefault(); }, { passive: false });
  stage.addEventListener('keydown', e => {
    if (!st.view) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { if (!st.view.hasArc) return; e.preventDefault(); touch();
      animateView(clamp(st.viewS + (e.key === 'ArrowRight' ? 0.2 : -0.2) * Math.sign(st.view.arcSpan), 0, 1), 0.25); }
  });

  // ---------- drag mode: the hand pulls the twin ----------
  // The hand is a spring from the grasped point to the drag target, in any direction, critically damped for the
  // part's inertia so that the part follows without ringing. Force = gain x drag vector. Only its component along
  // the direction in which the grasped point moves with the joint makes a generalized force.
  function stepLive(dt) {
    const tk = st.twin.take, h = 1 / (tk.fps * tk.n_sub), f = st.finger, v = st.view;
    st.acc = Math.min(st.acc + dt, 0.25);
    const n = Math.floor(st.acc / h); st.acc -= n * h;
    const k = st.gain * 100, cap = CFG.hand.cap;                    // N per cm -> N per m
    if (f) f.smooth = V.add(f.smooth, V.mul(V.sub(f.target, f.smooth), 1 - Math.exp(-dt / 0.03)));
    for (const s of [st.sims[LIVE]]) {
      if (!s.law) continue;
      const b = f ? 2 * Math.sqrt(k * s.law.I) / f.rho : 0;         // critical for I / rho^2
      let sum = 0, F = null;
      for (let i = 0; i < n; i++) {
        let tau = 0;
        if (f && v) {
          const p = v.partPointAt(f.p, s.S.q), t = v.slide ? v.axis : V.unit(V.cross(v.axis, V.sub(p, v.origin)));   // where the point moves for +q
          F = V.sub(V.mul(V.sub(f.smooth, p), k), V.mul(t, b * s.S.v * f.rho));
          let ft = V.dot(F, t);
          if (Math.abs(ft) > cap) { F = V.mul(F, cap / Math.abs(ft)); ft = Math.sign(ft) * cap; }      // the cap applies to the part that moves the joint
          const fm = V.norm(F); if (fm > 3 * cap) { F = V.mul(F, 3 * cap / fm); ft = V.dot(F, t); }
          tau = ft * f.rho; sum += ft;
        }
        Sim.step(s.S, s.law, null, h, tau);
      }
      if (n || !f) { s.along = f && n ? sum / n : 0; s.F = f ? F : null; }      // force along the joint (N, + = +q) and the force vector
    }
  }
  // ---------- overlay: joint axis, grasp point, force arrows ----------
  function pill(x, text, px, py, color) {
    x.font = `600 13px ${css('--mono')}`;
    const w = x.measureText(text).width + 16, h = 23, bx = px - w / 2, by = py - h / 2;
    x.fillStyle = color; x.beginPath(); if (x.roundRect) x.roundRect(bx, by, w, h, h / 2); else x.rect(bx, by, w, h); x.fill();
    x.fillStyle = '#fff'; x.fillText(text, bx + 8, by + 16);
  }
  function arrow(x, a, b, color, w) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < 4) return;
    const ux = dx / L, uy = dy / L, hl = Math.min(w > 2 ? 13 : 9, L * 0.5);
    x.strokeStyle = color; x.fillStyle = color; x.lineWidth = w || 3.5; x.lineCap = 'round';
    x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0] - ux * hl * 0.8, b[1] - uy * hl * 0.8); x.stroke();
    x.beginPath(); x.moveTo(b[0], b[1]); x.lineTo(b[0] - ux * hl - uy * hl * 0.5, b[1] - uy * hl + ux * hl * 0.5);
    x.lineTo(b[0] - ux * hl + uy * hl * 0.5, b[1] - uy * hl - ux * hl * 0.5); x.closePath(); x.fill();
  }
  function drawOverlay() {
    const v = st.view, dpr = Math.min(window.devicePixelRatio || 1, 2), W = overlay.clientWidth, H = overlay.clientHeight;
    if (overlay.width !== Math.round(W * dpr) || overlay.height !== Math.round(H * dpr)) { overlay.width = Math.round(W * dpr); overlay.height = Math.round(H * dpr); }
    const x = overlay.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
    if (!v || !v.ready) return;
    const force = css('--force'), joint = css('--joint');
    for (let i = 0; i < st.sims.length; i++) {
      const s = st.sims[i], rc = v.paneRect(i);
      x.save(); x.beginPath(); x.rect(rc.x, 0, rc.w, H); x.clip();
      if (!v.slide) {         // the joint axis across the object
        const mid = V.add(v.origin, V.mul(v.axis, V.dot(V.sub(v.center, v.origin), v.axis)));
        const a = v.project(i, V.add(mid, V.mul(v.axis, -0.5 * v.radius))), b = v.project(i, V.add(mid, V.mul(v.axis, 0.5 * v.radius)));
        if (a[2] > 0 && b[2] > 0) { x.setLineDash([5, 5]); x.strokeStyle = joint; x.globalAlpha = 0.55; x.lineWidth = 1.5;
          x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); x.setLineDash([]); x.globalAlpha = 1; }
      }
      {
        const f = st.finger, hv = st.hover;
        if (f) {
          // the applied force (thin, 1 / gain metres per newton, so its tip sits at the cursor) and, bold, its part along the joint's motion
          const P = v.partPoint(i, f.p), p = v.project(i, P), k = st.gain * 100, F = s.F || [0, 0, 0];
          const tipA = v.project(i, V.add(P, V.mul(F, 1 / k))), tipJ = v.project(i, V.add(P, V.mul(v.motionDir(i, f.p), s.along / k)));
          x.globalAlpha = 0.5; arrow(x, p, tipA, force, 1.6);
          x.setLineDash([3, 4]); x.lineWidth = 1.2; x.beginPath(); x.moveTo(tipA[0], tipA[1]); x.lineTo(tipJ[0], tipJ[1]); x.stroke(); x.setLineDash([]);
          const total = V.norm(F);
          if (total - Math.abs(s.along) > 0.2) { x.font = `600 12px ${css('--mono')}`; x.fillStyle = force;      // the applied force, at the tip of its arrow
            x.fillText(`${total.toFixed(1)} N`, clamp(tipA[0] + 8, rc.x + 4, rc.x + rc.w - 54), clamp(tipA[1] - 8, 14, H - 6)); }
          x.globalAlpha = 1; arrow(x, p, tipJ, force, 4);
          x.fillStyle = force; x.beginPath(); x.arc(p[0], p[1], 5, 0, 2 * Math.PI); x.fill();
          const dx = tipJ[0] - p[0], dy = tipJ[1] - p[1], L = Math.hypot(dx, dy) || 1;
          pill(x, `${Math.abs(s.along).toFixed(1)} N`, clamp(tipJ[0] + dx / L * 34, rc.x + 34, rc.x + rc.w - 34), clamp(tipJ[1] + dy / L * 20, 16, H - 16), force);
        } else if (hv && hv.pane === i) {
          const p = v.project(i, v.partPoint(i, hv.p));
          x.strokeStyle = force; x.lineWidth = 2; x.beginPath(); x.arc(p[0], p[1], 8, 0, 2 * Math.PI); x.stroke();
        }
      }
      x.restore();
    }
  }

  // ---------- chart: the force that keeps the part moving towards the goal over its stroke (the learned law, at the
  // lever of the grasped point), the sensor of the recorded take, the live force along the joint; a band for each tag
  // tied to a stretch of the stroke
  function buildChart() {
    const tw = st.twin, box = $('chart'), W = Math.max(box.clientWidth, 280), H = 176, m = { l: 40, r: 14, t: 22, b: 24 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b, R = tw.replay, s = st.sims[LIVE];
    const nice = (lo, hi) => { const raw = (hi - lo) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), stp = [1, 2, 5, 10].map(k => k * mag).find(v => v >= raw);
      return { lo: Math.floor(lo / stp) * stp, hi: Math.ceil(hi / stp) * stp, stp }; };
    const C = st.chart = { W, H, m, pw, ph };
    const grid = Y => { let g = ''; for (let v = Y.lo; v <= Y.hi + 1e-9; v += Y.stp) g += SVG('line', { x1: m.l, x2: W - m.r, y1: C.Y(v), y2: C.Y(v), stroke: 'var(--rule)', 'stroke-width': Math.abs(v) < 1e-9 ? 1.5 : 1 }) +
      SVG('text', { x: m.l - 7, y: C.Y(v) + 4, 'text-anchor': 'end' }, (v < -1e-9 ? '−' : '') + Math.abs(+v.toFixed(2))); return g; };
    const lev = slide() ? 1 : (st.finger ? st.finger.rho : tw.lever); st.leverShown = lev;
    const oMax = opening(tw.q_open), n = 220, qs = [...Array(n)].map((_, i) => tw.q_open + (tw.q_closed - tw.q_open) * i / (n - 1));
    const curve = qs.map(q => s.law.resist(q, sgC()) / lev);
    const dots = []; R.q_vis.forEach((q, t) => { if (R.contact[t]) dots.push([opening(q), R.tau_meas[t] / lev]); });
    const Y = nice(Math.min(0, ...curve, ...dots.map(d => d[1])), Math.max(1, ...curve, ...dots.map(d => d[1])));
    C.X = o => m.l + (1 - clamp(o / oMax, -0.02, 1.02)) * pw; C.Y = v => m.t + (Y.hi - clamp(v, Y.lo, Y.hi)) / (Y.hi - Y.lo) * ph;
    let body = (st.item.tags || []).map((g, k) => { if (g.within == null) return '';
      const x0 = C.X(g.within), x1 = C.X(0), a = Math.min(x0, x1), b = Math.max(x0, x1);      // within = deg or cm before the goal
      return SVG('g', { class: 'band', 'data-c': 'band' + k }, SVG('rect', { x: a.toFixed(1), y: m.t, width: (b - a).toFixed(1), height: ph }) +
        SVG('text', { x: (b - 6).toFixed(1), y: m.t + 13, 'text-anchor': 'end' }, g.label)); }).join('');
    body += grid(Y);
    body += SVG('text', { x: m.l, y: H - 6 }, goalOpen() ? 'Closed' : `Open ${fmtOpen(oMax)}`) +
      SVG('text', { x: W - m.r, y: H - 6, 'text-anchor': 'end' }, goalOpen() ? `Open ${fmtOpen(oMax)}` : 'Closed') +
      SVG('text', { x: W - m.r, y: 11, 'text-anchor': 'end', class: 'ttl' }, `Force to Keep the ${tw.part} ${toward()} (N)`);
    body += dots.map(d => SVG('circle', { cx: C.X(d[0]).toFixed(1), cy: C.Y(d[1]).toFixed(1), r: 2.2, fill: 'var(--sensor)', 'fill-opacity': .7 })).join('');
    body += SVG('path', { d: curve.map((v, k) => `${k ? 'L' : 'M'}${C.X(opening(qs[k])).toFixed(1)},${C.Y(v).toFixed(1)}`).join(''), fill: 'none', stroke: colorOf(), 'stroke-width': 2, 'stroke-linejoin': 'round' });
    body += SVG('line', { 'data-c': 'cursor', y1: m.t, y2: m.t + ph, stroke: 'var(--ink-2)', 'stroke-width': 1 });
    body += SVG('circle', { 'data-c': 'dot', r: 5.5, fill: 'var(--force)', stroke: 'var(--paper)', 'stroke-width': 2 });
    box.innerHTML = SVG('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': 'Force that keeps the part moving over its stroke: the learned law, the sensor of the recorded take, and your drag' }, body);
    C.el = n2 => box.querySelector(`[data-c="${n2}"]`);
    // legend with the live value
    $('legend').innerHTML = `<span class="lg-main" data-l="main"></span>` +
      `<span><i class="dot" style="background:${colorOf()}"></i>Learned law</span>` +
      `<span><i class="dot" style="background:var(--sensor)"></i>Sensor, recorded hand</span>` +
      `<span><i class="dot" style="background:var(--force)"></i>Your drag <b data-l="drag"></b></span>`;
  }
  if ('ResizeObserver' in window) new ResizeObserver(() => { if (st.twin && st.chart && Math.abs($('chart').clientWidth - st.chart.W) > 2) buildChart(); }).observe($('chart'));

  // the mechanism tags: { within } = while the part moves within that many deg or cm of the goal, { when: 'pushed' } =
  // while the hand moves it, { when: 'released' } = while it moves without the hand. Each stays HOLD s after it ends.
  const HOLD = 0.8;
  function tagsNow(now) {
    const s = st.sims[LIVE], moving = Math.abs(s.S.v) * st.twin.joint.scale > 2, held = !!st.finger;   // > 2 deg/s or cm/s
    return (st.item.tags || []).filter((g, k) => {
      const on = g.within != null ? (held || moving) && opening(s.S.q) <= g.within : g.when === 'pushed' ? held && moving : g.when === 'released' ? !held && moving : false;
      if (on) st.tagUntil[k] = now + HOLD;
      return now < (st.tagUntil[k] || 0); });
  }
  function updateReadouts(now) {
    const tw = st.twin; if (!tw || !st.chart) return;
    const set = (n2, t) => { const el = $('legend').querySelector(`[data-l="${n2}"]`); if (el && el.textContent !== t) el.textContent = t; };
    const C = st.chart, s = st.sims[LIVE];
    const lev = slide() ? 1 : (st.finger ? st.finger.rho : tw.lever);
    if (Math.abs(lev - st.leverShown) > 0.005) buildChart();
    const xo = C.X(opening(s.S.q));
    C.el('cursor').setAttribute('x1', xo); C.el('cursor').setAttribute('x2', xo);
    const d = C.el('dot'); d.setAttribute('cx', xo); d.setAttribute('cy', C.Y(sgC() * s.along)); d.setAttribute('visibility', st.finger ? 'visible' : 'hidden');
    set('drag', st.finger ? `${Math.abs(s.along).toFixed(1)} N` : '');
    set('main', `${tw.part} ${fmtOpen(ajar(s.S.q))} open`);
    // the mechanism that acts now
    const tags = st.item.tags || [], act = tagsNow((now || performance.now()) / 1000), tag = $('panes').querySelector('[data-k="tag"]');
    tags.forEach((g, i) => { const b = C.el('band' + i); if (b) b.classList.toggle('is-on', act.includes(g)); });
    if (tag) { const txt = act.map(g => g.label + (g.note ? ` · ${g.note}` : '')).join(' / ');
      if (txt) { if (tag.textContent !== txt) tag.textContent = txt; tag.hidden = false; } else tag.hidden = true; }
    // the gauge: the force along the joint against the force the law needs there, in the direction of the drag
    const g = $('panes').querySelector('.pane-gauge'); if (!g) return;
    const dir = s.along ? Math.sign(s.along) : sgC(), need = Math.max(s.law.resist(s.S.q, dir), 0) / lev, have = Math.abs(s.along), full = Math.max(CFG.hand.gaugeScale, need, have);
    const put = (k2, txt) => { const el = g.querySelector(`[data-k="${k2}"]`); if (el.textContent !== txt) el.textContent = txt; };
    put('lab', `Along Joint · ${dir * sgC() > 0 ? toward() : away()}`); put('val', `${have.toFixed(1)} N`);
    put('note', `Needs ${need.toFixed(1)} N to move` + (s.F ? ` · ${V.norm(s.F).toFixed(1)} N applied` : ''));
    g.querySelector('[data-k="have"]').style.width = `${clamp(have / full, 0, 1) * 100}%`;
    g.querySelector('[data-k="need"]').style.left = `${clamp(need / full, 0, 1) * 100}%`;
    g.dataset.ok = have > need ? '1' : '0';
  }

  // ---------- main loop ----------
  let last = performance.now(), visible = true, wasReady = false;
  if ('IntersectionObserver' in window) new IntersectionObserver(es => { visible = es[0].isIntersecting; playClip(visible); }).observe(root);
  else playClip(true);
  function frame(now) {
    requestAnimationFrame(frame);
    if (!visible || document.hidden || !st.twin) { last = now; return; }      // nothing runs while the demo is off screen
    const dt = Math.min((now - last) / 1000, 0.25); last = now;
    stepView(dt);
    stepLive(dt);
    const v = st.view;
    if (v) {
      st.sims.forEach((s, i) => v.setPose(i, s.S.q));
      v.setLowRes(!!(st.finger || st.orbit || st.viewAnim || Math.abs(st.sims[LIVE].S.v) > 0.02));
      v.render();
      if (v.ready && !wasReady) { $('loading').hidden = true; root.dataset.ready = '1'; peek(); }
      wasReady = v.ready;
    } else wasReady = false;
    drawOverlay(); updateReadouts(now);
  }
  requestAnimationFrame(t => { last = t; frame(t); });
  root._demo = st;          // state of the demo, for the console and the page tests
  select(CFG.twins.find(t => t.id === QS.get('twin')) || CFG.twins[0]);
}

const boot = () => document.querySelectorAll('[data-demo]').forEach(mount);
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
