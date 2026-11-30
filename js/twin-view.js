/* ==========================================================================
   Gaussian-splat viewport of one twin (WebGL2). One canvas, one or two panes
   side by side: every pane draws the same gaussians with its own pose of the
   moving part, so two twins can answer the same action next to each other.

   The eye moves only on the arc between the recording cameras of twin.json
   (one camera: the view is fixed) and always looks at the object.

   No page logic in this file: js/demo.js owns the interaction.
   ========================================================================== */
(function (root) {
'use strict';

const sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const add = (a, b) => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
const mul = (a, s) => [a[0]*s, a[1]*s, a[2]*s];
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const norm = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => mul(a, 1 / norm(a));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Rodrigues rotation matrix (row-major 3x3) about the unit axis k by angle t
function rotMat(k, t) {
  const c = Math.cos(t), s = Math.sin(t), v = 1 - c, [x, y, z] = k;
  return [c + x*x*v, x*y*v - z*s, x*z*v + y*s,
          y*x*v + z*s, c + y*y*v, y*z*v - x*s,
          z*x*v - y*s, z*y*v + x*s, c + z*z*v];
}
const mv = (M, a) => [M[0]*a[0]+M[1]*a[1]+M[2]*a[2], M[3]*a[0]+M[4]*a[1]+M[5]*a[2], M[6]*a[0]+M[7]*a[1]+M[8]*a[2]];
const vec = { sub, add, mul, dot, cross, norm, unit, clamp, rotMat, mv };

const VS = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D uData;
uniform mat3 uView; uniform vec3 uEye; uniform vec2 uFocal; uniform vec2 uViewport; uniform vec2 uPP;
uniform mat3 uPartR; uniform vec3 uOrigin; uniform vec3 uPartT; uniform int uNPart;
uniform highp sampler2D uSH; uniform float uShR[15]; uniform int uShOn; uniform int uNSh;
in vec2 aCorner; in uint aIndex;
out vec4 vColor; out vec2 vPos;
// view-dependent colour of the 15 higher SH coefficients (degree 3, 3DGS convention);
// d = unit direction from the eye to the gaussian in the gaussian's own (rest) frame
vec3 shColor(int i, vec3 d) {
  ivec2 b = ivec2((i % 341) * 12, i / 341);
  float s[48];
  for (int j = 0; j < 12; j++) { vec4 t = texelFetch(uSH, b + ivec2(j, 0), 0);
    s[4*j] = t.x; s[4*j+1] = t.y; s[4*j+2] = t.z; s[4*j+3] = t.w; }
  vec3 k[15];
  for (int j = 0; j < 15; j++) k[j] = (vec3(s[3*j], s[3*j+1], s[3*j+2]) * 2.0 - 1.0) * uShR[j];
  float x = d.x, y = d.y, z = d.z, xx = x*x, yy = y*y, zz = z*z;
  vec3 c = 0.4886025119029199 * (-y * k[0] + z * k[1] - x * k[2]);
  c += 1.0925484305920792 * x*y * k[3] - 1.0925484305920792 * y*z * k[4]
     + 0.31539156525252005 * (2.0*zz - xx - yy) * k[5] - 1.0925484305920792 * x*z * k[6]
     + 0.5462742152960396 * (xx - yy) * k[7];
  c += -0.5900435899266435 * y * (3.0*xx - yy) * k[8] + 2.890611442640554 * x*y*z * k[9]
     - 0.4570457994644658 * y * (4.0*zz - xx - yy) * k[10] + 0.3731763325901154 * z * (2.0*zz - 3.0*xx - 3.0*yy) * k[11]
     - 0.4570457994644658 * x * (4.0*zz - xx - yy) * k[12] + 1.445305721320277 * z * (xx - yy) * k[13]
     - 0.5900435899266435 * x * (xx - 3.0*yy) * k[14];
  return c;
}
void main() {
  int i = int(aIndex);
  ivec2 b = ivec2((i & 511) * 4, i >> 9);
  vec4 t0 = texelFetch(uData, b, 0), t1 = texelFetch(uData, b + ivec2(1,0), 0);
  vec4 t2 = texelFetch(uData, b + ivec2(2,0), 0), t3 = texelFetch(uData, b + ivec2(3,0), 0);
  vec3 p = t0.xyz;
  mat3 S = mat3(t1.x, t1.y, t1.z, t1.y, t1.w, t2.x, t1.z, t2.x, t2.y);
  if (i < uNPart) { p = uPartR * (p - uOrigin) + uOrigin + uPartT; S = uPartR * S * transpose(uPartR); }
  vec3 c = uView * (p - uEye);                       // x right, y down, z forward
  if (c.z < 0.02) { gl_Position = vec4(0, 0, 2, 1); return; }
  mat3 J = mat3(uFocal.x / c.z, 0., 0., 0., uFocal.y / c.z, 0., -uFocal.x * c.x / (c.z*c.z), -uFocal.y * c.y / (c.z*c.z), 0.);
  mat3 T = J * uView;
  mat3 C = T * S * transpose(T);
  float a = C[0][0] + 0.3, bb = C[0][1], d = C[1][1] + 0.3;
  float mid = 0.5 * (a + d), rad = length(vec2(0.5 * (a - d), bb));
  float l1 = mid + rad, l2 = max(mid - rad, 0.1);
  vec2 dir = normalize(vec2(bb, l1 - a) + vec2(1e-6, 0.));
  vec2 ax1 = min(sqrt(2.0 * l1), 1024.) * dir, ax2 = min(sqrt(2.0 * l2), 1024.) * vec2(dir.y, -dir.x);
  vec2 px = vec2(uFocal.x * c.x / c.z, uFocal.y * c.y / c.z) + uPP + aCorner.x * ax1 + aCorner.y * ax2;
  vec2 ndc = px / (0.5 * uViewport);
  gl_Position = vec4(ndc.x, -ndc.y, 0., 1.);
  vec3 rgb = t3.rgb;
  if (uShOn == 1 && i < uNSh) {
    vec3 d = normalize(p - uEye);
    if (i < uNPart) d = transpose(uPartR) * d;       // SH turns with the part
    rgb = max(rgb + shColor(i, d), 0.0);
  }
  vColor = vec4(rgb, t3.a); vPos = aCorner;
}`;
const FS = `#version 300 es
precision highp float;
in vec4 vColor; in vec2 vPos; out vec4 o;
void main() {
  float A = -dot(vPos, vPos);
  if (A < -4.0) discard;
  float B = exp(A) * vColor.a;
  if (B < 1./255.) discard;
  o = vec4(vColor.rgb * B, B);
}`;
// depth sort in a worker (16-bit counting sort, far to near), one request per pane
const SORT_SRC = `let C, N, NP;
onmessage = e => { const m = e.data;
  if (m.centers) { C = m.centers; N = C.length / 3; NP = m.nPart; return; }
  const f = m.fwd, e0 = m.eye, R = m.R, o = m.o, t = m.t, depth = new Float32Array(N);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < N; i++) { let x = C[3*i], y = C[3*i+1], z = C[3*i+2];
    if (i < NP) { const a = x-o[0], b = y-o[1], c = z-o[2];
      x = R[0]*a+R[1]*b+R[2]*c+o[0]+t[0]; y = R[3]*a+R[4]*b+R[5]*c+o[1]+t[1]; z = R[6]*a+R[7]*b+R[8]*c+o[2]+t[2]; }
    const d = (x-e0[0])*f[0] + (y-e0[1])*f[1] + (z-e0[2])*f[2]; depth[i] = d; if (d < lo) lo = d; if (d > hi) hi = d; }
  const K = 65535, s = K / Math.max(hi - lo, 1e-6), cnt = new Uint32Array(K + 1), key = new Uint16Array(N);
  for (let i = 0; i < N; i++) { const k = K - ((depth[i] - lo) * s | 0); key[i] = k; cnt[k]++; }
  for (let k = 1; k <= K; k++) cnt[k] += cnt[k-1];
  const out = new Uint32Array(N);
  for (let i = N - 1; i >= 0; i--) out[--cnt[key[i]]] = i;
  postMessage({ pane: m.pane, order: out }, [out.buffer]); };`;

/* opts: {canvas, twin, splats: ArrayBuffer, sh: ArrayBuffer|null, fit, stageColor: () => '#rrggbb'} */
function create(opts) {
  const { canvas, twin } = opts, G = twin.gauss, J = twin.joint;
  const slide = J.type === 'prismatic', axis = J.axis, origin = J.origin, restQ = G.rest_q, UP = [0, 0, -1];   // world z points down
  const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: true, alpha: false });
  if (!gl) return null;
  if (gl.isContextLost()) throw new Error('the WebGL context of this canvas was lost');
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o) || 'shader did not compile'); return o; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'shader program did not link');
  gl.useProgram(prog);
  const U = {};
  for (const n of ['uData','uView','uEye','uFocal','uViewport','uPP','uPartR','uOrigin','uPartT','uNPart','uSH','uShR','uShOn','uNSh']) U[n] = gl.getUniformLocation(prog, n);

  // ---- gaussians: 4 RGBA32F texels each (centre, covariance 6, colour)
  const N = G.n, nPart = G.n_part, rows = Math.ceil(N / 512), tex = new Float32Array(2048 * rows * 4);
  const dv = new DataView(opts.splats), centers = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const o = i * 32, x = dv.getFloat32(o, true), y = dv.getFloat32(o+4, true), z = dv.getFloat32(o+8, true);
    const sx = dv.getFloat32(o+12, true), sy = dv.getFloat32(o+16, true), sz = dv.getFloat32(o+20, true);
    const r = dv.getUint8(o+24)/255, g = dv.getUint8(o+25)/255, bl = dv.getUint8(o+26)/255, al = dv.getUint8(o+27)/255;
    let w = (dv.getUint8(o+28)-128)/128, qx = (dv.getUint8(o+29)-128)/128, qy = (dv.getUint8(o+30)-128)/128, qz = (dv.getUint8(o+31)-128)/128;
    const n = Math.hypot(w, qx, qy, qz) || 1; w/=n; qx/=n; qy/=n; qz/=n;
    const R = [1-2*(qy*qy+qz*qz), 2*(qx*qy-w*qz), 2*(qx*qz+w*qy),
               2*(qx*qy+w*qz), 1-2*(qx*qx+qz*qz), 2*(qy*qz-w*qx),
               2*(qx*qz-w*qy), 2*(qy*qz+w*qx), 1-2*(qx*qx+qy*qy)];
    const s = [sx*sx, sy*sy, sz*sz];
    const Sg = (a, b) => R[a*3]*R[b*3]*s[0] + R[a*3+1]*R[b*3+1]*s[1] + R[a*3+2]*R[b*3+2]*s[2];
    const base = ((i >> 9) * 2048 + (i & 511) * 4) * 4;
    tex.set([x, y, z, 0, Sg(0,0), Sg(0,1), Sg(0,2), Sg(1,1), Sg(1,2), Sg(2,2), 0, 0, r, g, bl, al], base);
    centers[i*3] = x; centers[i*3+1] = y; centers[i*3+2] = z;
  }
  const t0 = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t0);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 2048, rows, 0, gl.RGBA, gl.FLOAT, tex);
  for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
  gl.uniform1i(U.uData, 0);
  // ---- higher SH: 45 u8 per gaussian, 12 RGBA8 texels each, 341 gaussians per row
  if (opts.sh && G.n_sh && G.sh_range.length === 15) {
    const nSh = G.n_sh, rowsSH = Math.ceil(nSh / 341), shTex = new Uint8Array(4092 * rowsSH * 4), src = new Uint8Array(opts.sh);
    for (let i = 0; i < nSh; i++) shTex.set(src.subarray(i * 45, i * 45 + 45), (Math.floor(i / 341) * 4092 + (i % 341) * 12) * 4);
    gl.activeTexture(gl.TEXTURE1);
    const ts = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, ts);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 4092, rowsSH, 0, gl.RGBA, gl.UNSIGNED_BYTE, shTex);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(U.uSH, 1); gl.uniform1fv(U.uShR, G.sh_range); gl.uniform1i(U.uShOn, 1); gl.uniform1i(U.uNSh, nSh);
  } else gl.uniform1i(U.uShOn, 0);
  gl.uniform3fv(U.uOrigin, origin); gl.uniform1i(U.uNPart, nPart);

  const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-2,-2, 2,-2, -2,2, 2,2]), gl.STATIC_DRAW);
  const la = gl.getAttribLocation(prog, 'aCorner'), li = gl.getAttribLocation(prog, 'aIndex');
  gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.enable(gl.SCISSOR_TEST);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);   // back-to-front, premultiplied

  // ---- panes: a pose and a depth order each
  const panes = [];
  function makePane() {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(la); gl.vertexAttribPointer(la, 2, gl.FLOAT, false, 0, 0);
    const idx = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, idx);
    gl.bufferData(gl.ARRAY_BUFFER, new Uint32Array(N), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(li); gl.vertexAttribIPointer(li, 1, gl.UNSIGNED_INT, 0, 0); gl.vertexAttribDivisor(li, 1);
    return { q: restQ, vao, idx, have: false, busy: false, sortKey: '', ver: 0 };
  }
  let dead = false;
  const worker = new Worker(URL.createObjectURL(new Blob([SORT_SRC], { type: 'text/javascript' })));
  worker.postMessage({ centers, nPart });
  worker.onmessage = e => {
    if (dead) return;
    const p = panes[e.data.pane]; if (!p) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, p.idx); gl.bufferSubData(gl.ARRAY_BUFFER, 0, e.data.order);
    p.busy = false; p.have = true; p.ver++;
  };

  const pose = q => (slide ? { R: [1,0,0, 0,1,0, 0,0,1], t: mul(axis, q - restQ) } : { R: rotMat(axis, q - restQ), t: [0, 0, 0] });
  // ---- bounds of the object over the stroke of its part: what the camera frames
  const bLo = G.bbox[0].slice(), bHi = G.bbox[1].slice();
  for (const q of [twin.q_open, twin.q_closed]) { const P = pose(q);
    for (const p of twin.pick) { const w = add(add(origin, mv(P.R, sub(p, origin))), P.t);
      for (let k = 0; k < 3; k++) { if (w[k] < bLo[k]) bLo[k] = w[k]; if (w[k] > bHi[k]) bHi[k] = w[k]; } } }
  const center = mul(add(bLo, bHi), 0.5), radius = 0.5 * norm(sub(bHi, bLo));
  // ---- camera on the arc between the recording cameras
  const cams = twin.cameras, f0 = unit(sub(center, cams[0].position));
  const e1 = unit(sub(f0, mul(UP, dot(f0, UP)))), e2 = cross(UP, e1);        // yaw-0 horizontal forward
  const polar = pos => { const d = sub(center, pos), dist = norm(d), f = mul(d, 1 / dist), h = unit(sub(f, mul(UP, dot(f, UP))));
    return { yaw: Math.atan2(dot(h, e2), dot(h, e1)), pitch: Math.asin(clamp(-dot(f, UP), -1, 1)), dist }; };
  const arcA = polar(cams[0].position), arcB = cams[1] ? polar(cams[1].position) : arcA;
  let viewS = 0, basis = null;
  // the eight corners of the bounds: the focal length is the largest that keeps them in the pane at both ends of the arc
  const corners = []; for (let k = 0; k < 8; k++) corners.push([k & 1 ? bHi[0] : bLo[0], k & 2 ? bHi[1] : bLo[1], k & 4 ? bHi[2] : bLo[2]]);
  let spanX = 1, spanY = 1, offX = 0, offY = 0;     // extent of the corners in x / z and y / z, and the shift that centres them
  function measure() { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const c of corners) { const d = sub(c, basis.eye), z = dot(d, basis.fwd); if (z <= 0.05) continue;
      const x = dot(d, basis.right) / z, y = dot(d, basis.down) / z;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return [x0, x1, y0, y1]; }
  function setView(s) {     // s outside [0, 1] is allowed for the rubber band of the drag
    viewS = s; const yaw = arcA.yaw + (arcB.yaw - arcA.yaw) * s, pitch = arcA.pitch + (arcB.pitch - arcA.pitch) * s;
    const dist = arcA.dist + (arcB.dist - arcA.dist) * clamp(s, 0, 1);
    const hor = add(mul(e1, Math.cos(yaw)), mul(e2, Math.sin(yaw)));
    const fwd = unit(add(mul(hor, Math.cos(pitch)), mul(UP, -Math.sin(pitch))));
    const right = unit(cross(fwd, UP));
    basis = { eye: sub(center, mul(fwd, dist)), fwd, right, down: cross(fwd, right) };
    const m = measure(); offX = -(m[0] + m[1]) / 2; offY = -(m[2] + m[3]) / 2;
  }
  for (const s of [0, 1]) { setView(s); const m = measure(), w = m[1] - m[0], h = m[3] - m[2]; spanX = s ? Math.max(spanX, w) : w; spanY = s ? Math.max(spanY, h) : h; }
  setView(0);

  // ---- geometry helpers, CSS pixels of the stage
  let cssW = 1, cssH = 1, dpr = 1, lowRes = false;
  /* opts.wipe: every pane covers the whole canvas, pane 0 is drawn left of the split, pane 1 right of it */
  let split = 0.5;
  const wipe = !!opts.wipe, paneW = () => (wipe ? cssW : cssW / panes.length), paneX = i => (wipe ? 0 : i * paneW());
  // the bounds of the object fill opts.fit of the pane
  const focal = () => (opts.fit || 1) * Math.min(paneW() / spanX, cssH / spanY);
  const partPointAt = (pRest, q) => { const P = pose(q); return add(add(origin, mv(P.R, sub(pRest, origin))), P.t); };
  const partPoint = (i, pRest) => partPointAt(pRest, panes[i].q);
  function project(i, p) {
    const d = sub(p, basis.eye), z = dot(d, basis.fwd), f = focal();
    return [paneX(i) + paneW() / 2 + f * (dot(d, basis.right) / z + offX), cssH / 2 + f * (dot(d, basis.down) / z + offY), z];
  }
  function ray(i, x, y) {
    const f = focal(), lx = (x - paneX(i) - paneW() / 2) / f - offX, ly = (y - cssH / 2) / f - offY;
    return { eye: basis.eye, dir: unit(add(basis.fwd, add(mul(basis.right, lx), mul(basis.down, ly)))) };
  }
  function pick(i, x, y) {      // the nearest point of the part within 14 px of the cursor
    const P = pose(panes[i].q), r2 = 14 * 14;
    let best = null, bz = Infinity, near = Infinity;
    for (const p of twin.pick) {
      const s = project(i, add(add(origin, mv(P.R, sub(p, origin))), P.t));
      if (s[2] <= 0) continue;
      const d2 = (s[0] - x) ** 2 + (s[1] - y) ** 2;
      if (d2 < r2 && (s[2] < bz - 0.01 || (Math.abs(s[2] - bz) < 0.01 && d2 < near))) { bz = s[2]; near = d2; best = p; }
    }
    return best;
  }

  let lastKey = '';
  function requestSort(i) {
    const p = panes[i]; if (p.busy) return;
    const key = [basis.fwd.map(v => v.toFixed(3)), basis.eye.map(v => v.toFixed(3)), (p.q * (slide ? 300 : 57.3)).toFixed(1)].join();
    if (key === p.sortKey) return;
    p.sortKey = key; p.busy = true;
    const P = pose(p.q);
    worker.postMessage({ pane: i, fwd: basis.fwd, eye: basis.eye, R: P.R, o: origin, t: P.t });
  }
  /* draws when something changed; lowRes = 1 device pixel per CSS pixel (while the view or the part moves) */
  function render() {
    cssW = canvas.clientWidth; cssH = canvas.clientHeight;
    if (!cssW || !cssH) return false;
    dpr = lowRes ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.round(cssW * dpr), H = Math.round(cssH * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const bg = (opts.stageColor() || '#e4e8ee').replace('#', '').match(/.{2}/g).map(x => parseInt(x, 16) / 255);
    const key = [viewS, W, H, split, bg.join(), panes.map(p => p.q.toFixed(5) + ':' + p.ver).join()].join('|');
    for (let i = 0; i < panes.length; i++) requestSort(i);
    if (key === lastKey) return false;
    lastKey = key;
    const f = focal() * dpr, n = panes.length;
    gl.uniformMatrix3fv(U.uView, true, [...basis.right, ...basis.down, ...basis.fwd]);   // rows right, down, fwd
    gl.uniform3fv(U.uEye, basis.eye); gl.uniform2f(U.uFocal, f, f); gl.uniform2f(U.uPP, f * offX, f * offY);
    for (let i = 0; i < n; i++) {
      const x0 = Math.round(i * W / n), x1 = Math.round((i + 1) * W / n), p = panes[i], P = pose(p.q);
      if (wipe) { const xs = Math.round(split * W), a = i ? xs : 0, b = i ? W : xs; gl.viewport(0, 0, W, H); gl.scissor(a, 0, Math.max(b - a, 0), H); }
      else { gl.viewport(x0, 0, x1 - x0, H); gl.scissor(x0, 0, x1 - x0, H); }
      gl.clearColor(bg[0], bg[1], bg[2], 1); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(U.uViewport, wipe ? W : x1 - x0, H);
      gl.uniformMatrix3fv(U.uPartR, true, P.R); gl.uniform3fv(U.uPartT, P.t);
      if (p.have) { gl.bindVertexArray(p.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, N); }
    }
    return true;
  }

  const api = {
    vec, twin, slide, axis, origin, restQ, center, radius,
    hasArc: Math.abs(arcB.yaw - arcA.yaw) > 1e-6, arcSpan: arcB.yaw - arcA.yaw, cameraNames: cams.map(c => c.name),
    get ready() { return panes.length > 0 && panes.every(p => p.have); },
    get panes() { return panes.length; }, get viewS() { return viewS; }, get basis() { return basis; },
    setPanes(n) {
      while (panes.length < n) panes.push(makePane());
      while (panes.length > n) { const p = panes.pop(); gl.deleteBuffer(p.idx); gl.deleteVertexArray(p.vao); }
      lastKey = '';
    },
    setSplit(u) { split = clamp(u, 0, 1); },
    setPose(i, q) { if (panes[i]) panes[i].q = q; },
    setView(s) { setView(s); },
    setLowRes(v) { lowRes = v; },
    render, project, ray, pick, partPoint, partPointAt,
    paneAt: x => wipe ? (x < split * cssW ? 0 : 1) : clamp(Math.floor(x / paneW()), 0, panes.length - 1),
    paneRect: i => ({ x: paneX(i), y: 0, w: paneW(), h: cssH }),
    lever(pRest) { if (slide) return 1; const r = sub(pRest, origin); return Math.max(norm(sub(r, mul(axis, dot(r, axis)))), 0.03); },
    /* unit direction in which a point of the part moves for +q, at pane i's pose */
    motionDir(i, pRest) { if (slide) return axis; const p = partPoint(i, pRest); return unit(cross(axis, sub(p, origin))); },
    dispose() { dead = true; worker.terminate(); const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); },
  };
  api.setPanes(1);
  return api;
}

root.HapTwinView = { create, vec };
})(window);
