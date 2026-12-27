'use strict';
// ───────── 4D 向量 / 旋转 ─────────
// 向量为 [x,y,z,w]；飞船姿态为四个互相垂直的单位向量 {R,U,F,A}（右、上、前、ana）。
const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s, a[3] * s],
  mad: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s, a[3] + b[3] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3],
  len: a => Math.hypot(a[0], a[1], a[2], a[3]),
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]),
  norm(a) { const l = V.len(a) || 1; return V.mul(a, 1 / l); },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t],
  // 三个 4D 向量的广义叉积；cross(e0,e1,e2) = +e3
  cross(a, b, c) {
    const d = (i, j, k) => a[i] * (b[j] * c[k] - b[k] * c[j]) - a[j] * (b[i] * c[k] - b[k] * c[i]) + a[k] * (b[i] * c[j] - b[j] * c[i]);
    return [-d(1, 2, 3), d(0, 2, 3), -d(0, 1, 3), d(0, 1, 2)];
  },
  rand(rng = Math.random) { // 3-球面上的均匀随机方向
    for (;;) {
      const v = [rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1], l = V.len(v);
      if (l > 0.05 && l <= 1) return V.mul(v, 1 / l);
    }
  },
};

const Frame = {
  identity: () => ({ R: [1, 0, 0, 0], U: [0, 1, 0, 0], F: [0, 0, 1, 0], A: [0, 0, 0, 1] }),
  copy: f => ({ R: f.R.slice(), U: f.U.slice(), F: f.F.slice(), A: f.A.slice() }),
  // 在自身的 (i,j) 平面内旋转：i 轴转向 j 轴
  turn(f, i, j, ang) {
    if (!ang) return;
    const c = Math.cos(ang), s = Math.sin(ang), a = f[i], b = f[j];
    f[i] = V.add(V.mul(a, c), V.mul(b, s));
    f[j] = V.sub(V.mul(b, c), V.mul(a, s));
  },
  // 在世界平面 (u,v) 内旋转整个姿态：u 转向 v（u、v 正交单位向量）
  turnWorld(f, u, v, ang) {
    const c = Math.cos(ang) - 1, s = Math.sin(ang);
    for (const k of ['R', 'U', 'F', 'A']) {
      const b = f[k], bu = V.dot(b, u), bv = V.dot(b, v);
      f[k] = V.add(b, V.add(V.mul(u, c * bu - s * bv), V.mul(v, c * bv + s * bu)));
    }
  },
  ortho(f) { // Gram-Schmidt，A 由叉积给出，保证手性不变
    f.F = V.norm(f.F);
    f.U = V.norm(V.mad(f.U, f.F, -V.dot(f.U, f.F)));
    f.R = V.mad(f.R, f.F, -V.dot(f.R, f.F));
    f.R = V.norm(V.mad(f.R, f.U, -V.dot(f.R, f.U)));
    f.A = V.norm(V.cross(f.R, f.U, f.F));
  },
  // 最接近当前姿态的网格对齐姿态
  snapped(f) {
    const used = [0, 0, 0, 0], out = {};
    for (const k of ['F', 'U', 'R']) {
      let best = -1, bi = 0;
      for (let i = 0; i < 4; i++) if (!used[i] && Math.abs(f[k][i]) > best) { best = Math.abs(f[k][i]); bi = i; }
      used[bi] = 1;
      out[k] = [0, 0, 0, 0]; out[k][bi] = f[k][bi] < 0 ? -1 : 1;
    }
    out.A = V.cross(out.R, out.U, out.F);
    return out;
  },
  approach(f, g, t) {
    for (const k of ['R', 'U', 'F']) f[k] = V.lerp(f[k], g[k], t);
    Frame.ortho(f);
  },
  // 世界向量 -> 本地坐标 [右,上,前,ana]
  local: (f, d) => [V.dot(d, f.R), V.dot(d, f.U), V.dot(d, f.F), V.dot(d, f.A)],
  world: (f, l) => [0, 1, 2, 3].map(i => f.R[i] * l[0] + f.U[i] * l[1] + f.F[i] * l[2] + f.A[i] * l[3]),
};

function makeRng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
function hsl(h, s, l) {
  const f = n => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}
