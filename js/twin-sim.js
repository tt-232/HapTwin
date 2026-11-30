/* ==========================================================================
   The reduced 1-DoF twin: the joint equation of the paper with the learned
   resistance law and the finger pad, in physical units (N, m, rad).

       I q'' = tau_grav(q) + g(q) - c q' - f(q) tanh(K q') + tau_c
       tau_grav = gA cos(w q) + gB sin(w q)         (w = 1 hinge, 0 slide)
       g = -dV/dq,  f = softplus(u0 + m(q))         (two tanh MLPs on Fourier features)
       tau_c = s rho F_n,  F_n = [k_n rho sin(s (phi - q)) + c_n s rho (phi' - q')]+

   Same terms and the same integrator as the planner's model in the experiment
   repo (articulation/fit_law_rollout.py: rollout). No DOM in this file: the
   page and the node check (tools/check_sim.mjs) both load it.
   ========================================================================== */
(function (root) {
'use strict';

const softplus = z => (z > 20 ? z : Math.log1p(Math.exp(z)));
const softplusInv = a => { a = Math.max(a, 1e-4); return a > 20 ? a : Math.log(Math.expm1(a)); };

/* model: {nets: {V, F}, q_range, f0, c, k, lo, hi} of twin.json; body: {I, gA, gB, w, tanh_k} */
function makeLaw(model, body) {
  const H = model.nets.V.b1.length, D = model.nets.V.W1[0].length, FF = (D - 1) / 2;
  const pack = p => ({ W1: Float64Array.from(p.W1.flat()), b1: Float64Array.from(p.b1), W2: Float64Array.from(p.W2.flat()),
                       b2: Float64Array.from(p.b2), w3: Float64Array.from(p.w3), b3: p.b3[0] });
  const V = pack(model.nets.V), F = pack(model.nets.F);
  const phi = new Float64Array(D), dphi = new Float64Array(D), h1 = new Float64Array(H), d1 = new Float64Array(H);
  const [qa, qb] = model.q_range, span = qb - qa, u0 = softplusInv(Math.max(model.f0, 0));
  function mlp(p, out) {          // out[0] = value, out[1] = d value / dx at the current features
    for (let j = 0; j < H; j++) { let a = p.b1[j], da = 0;
      for (let i = 0; i < D; i++) { const w = p.W1[j * D + i]; a += w * phi[i]; da += w * dphi[i]; }
      const t = Math.tanh(a); h1[j] = t; d1[j] = (1 - t * t) * da; }
    let v = p.b3, dv = 0;
    for (let j = 0; j < H; j++) { let a = p.b2[j], da = 0;
      for (let i = 0; i < H; i++) { const w = p.W2[j * H + i]; a += w * h1[i]; da += w * d1[i]; }
      const t = Math.tanh(a); v += p.w3[j] * t; dv += p.w3[j] * (1 - t * t) * da; }
    out[0] = v; out[1] = dv;
  }
  const o = [0, 0], res = { g: 0, f: 0 };
  /* g(q) and f(q); beyond the trained range the input is clamped, g = 0 there */
  function evalLaw(q) {
    const xr = 2 * (q - qa) / span - 1, x = Math.min(Math.max(xr, -1), 1);
    phi[0] = x; dphi[0] = 1;
    for (let k = 1; k <= FF; k++) { const w = k * Math.PI;
      phi[2 * k - 1] = Math.sin(w * x); dphi[2 * k - 1] = w * Math.cos(w * x);
      phi[2 * k] = Math.cos(w * x); dphi[2 * k] = -w * Math.sin(w * x); }
    mlp(V, o); res.g = xr >= -1 && xr <= 1 ? -o[1] * 2 / span : 0;
    mlp(F, o); res.f = softplus(u0 + o[0]);
    return res;
  }
  const L = { eval: evalLaw, c: model.c, k: model.k || 0, lo: model.lo, hi: model.hi,
              I: body.I, gA: body.gA, gB: body.gB, w: body.w, K: body.tanh_k };
  L.grav = q => L.gA * Math.cos(L.w * q) + L.gB * Math.sin(L.w * q);
  /* static generalized force that keeps the part moving in direction dir (+1 / -1), without the hand's inertia */
  L.resist = (q, dir) => { const e = evalLaw(q); return dir * (-(L.grav(q) + e.g - L.k * q)) + e.f; };
  return L;
}

/* One substep. S = {q, v, fn}; finger = null or {phi, phid, rho, sd, k_n, c_n, cap}: the pad at joint
   coordinate phi moving at phid, lever rho (1 on a slide), acting in direction sd. S.fn = pad force (N).
   tauExt = a generalized force applied from outside (N*m, N on a slide), the hand of the drag mode. */
function step(S, L, finger, dt, tauExt) {
  const e = L.eval(S.q);
  let drive = L.grav(S.q) + e.g - L.c * S.v - L.k * S.q + (tauExt || 0), fn = 0;
  if (finger) {
    const x = finger.sd * (finger.phi - S.q), pen = finger.rho * (L.w ? Math.sin(Math.max(-1.5708, Math.min(1.5708, x))) : x);
    fn = Math.min(Math.max(finger.k_n * pen + finger.c_n * finger.sd * finger.rho * (finger.phid - S.v), 0), finger.cap);
    drive += finger.sd * fn * finger.rho;
  }
  const th = Math.tanh(L.K * S.v);
  S.v += dt * (drive - e.f * th) / (L.I + dt * (e.f * L.K * (1 - th * th) + L.c));   // friction and damping implicit in v
  S.q += dt * S.v;
  if (S.q < L.lo) { S.q = L.lo; if (S.v < 0) S.v = 0; } else if (S.q > L.hi) { S.q = L.hi; if (S.v > 0) S.v = 0; }
  S.fn = fn;
}

/* The recorded take, open loop from its first frame: {q[], f[]} per frame 1..T-1 (the check of the port) */
function replayTake(L, take) {
  const T = take.phi.length, dt = 1 / take.fps / take.n_sub, S = { q: take.q_seed, v: take.v_seed, fn: 0 };
  const q = [], f = [], fg = { phi: 0, phid: 0, rho: 1, sd: 1, k_n: take.k_n, c_n: take.c_n, cap: take.cap };
  for (let j = 0; j < T - 1; j++) {
    const ph0 = take.phi[j], ph1 = take.phi[j + 1], on = take.on[j + 1];
    fg.rho = take.rho[j + 1]; fg.sd = take.s[j + 1]; fg.phid = (ph1 - ph0) * take.fps;
    let sum = 0;
    for (let i = 0; i < take.n_sub; i++) {
      fg.phi = ph0 + (ph1 - ph0) * (i + 1) / take.n_sub;
      step(S, L, on ? fg : null, dt);
      sum += S.fn;
    }
    q.push(S.q); f.push(sum / take.n_sub);
  }
  return { q, f };
}

root.HapTwinSim = { makeLaw, step, replayTake };
})(typeof window !== 'undefined' ? window : globalThis);
