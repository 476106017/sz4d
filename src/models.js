'use strict';
// ───────── 4D 正多胞体，边界剖分成四面体；切片时四面体 ∩ 超平面 = 三角形/四边形 ─────────
const Poly = (() => {
  const minEdges = v => {
    let m = 1e9; const e = [];
    for (let i = 0; i < v.length; i++) for (let j = 0; j < i; j++) m = Math.min(m, V.dist(v[i], v[j]));
    for (let i = 0; i < v.length; i++) for (let j = 0; j < i; j++) if (V.dist(v[i], v[j]) < m * 1.01) e.push([j, i]);
    return e;
  };
  const pack = (v, cells) => ({ v, cells, e: minEdges(v) }); // cells: 四面体列表的列表（按胞分组）
  function cell5() {
    const s = Math.sqrt(5), v = [[1, 1, 1, -1 / s], [1, -1, -1, -1 / s], [-1, 1, -1, -1 / s], [-1, -1, 1, -1 / s], [0, 0, 0, 4 / s]].map(V.norm);
    return pack(v, [0, 1, 2, 3, 4].map(k => [[0, 1, 2, 3, 4].filter(i => i !== k)]));
  }
  function cell16() {
    const v = []; for (let a = 0; a < 4; a++) for (const s of [1, -1]) { const p = [0, 0, 0, 0]; p[a] = s; v.push(p); }
    const c = []; for (let m = 0; m < 16; m++) c.push([[0, 1, 2, 3].map(a => a * 2 + (m >> a & 1))]);
    return pack(v, c);
  }
  function cell8() {
    const v = []; for (let m = 0; m < 16; m++) v.push([0, 1, 2, 3].map(a => m >> a & 1 ? .5 : -.5));
    const c = [];
    for (let a = 0; a < 4; a++) for (const s of [0, 1]) {
      const [i, j, k] = [0, 1, 2, 3].filter(b => b !== a), base = s << a, t = [];
      for (const [p, q, r] of [[i, j, k], [i, k, j], [j, i, k], [j, k, i], [k, i, j], [k, j, i]])
        t.push([base, base | 1 << p, base | 1 << p | 1 << q, base | 1 << p | 1 << q | 1 << r]);
      c.push(t);
    }
    return pack(v, c);
  }
  function cell24() {
    const v = [], h = Math.SQRT1_2;
    for (let a = 0; a < 4; a++) for (let b = 0; b < a; b++) for (const s of [h, -h]) for (const t of [h, -h]) { const p = [0, 0, 0, 0]; p[a] = s; p[b] = t; v.push(p); }
    const ns = cell16().v.concat(cell8().v), c = [];
    for (const n of ns) {
      const ds = v.map(p => V.dot(p, n)), mx = Math.max(...ds);
      const o = v.map((_, i) => i).filter(i => ds[i] > mx - 1e-6), far = (i, j) => V.dist(v[i], v[j]) > 1.2;
      const a = o[0], b = o.find(i => far(a, i)), ring = o.filter(i => i !== a && i !== b), t = [];
      for (let i = 0; i < 4; i++) for (let j = 0; j < i; j++) if (!far(ring[i], ring[j])) t.push([a, b, ring[i], ring[j]]);
      c.push(t);
    }
    return pack(v, c);
  }
  function cell600() {
    const f = (1 + Math.sqrt(5)) / 2, v = cell16().v.concat(cell8().v);
    const even = []; // 偶排列
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) for (let c = 0; c < 4; c++) for (let d = 0; d < 4; d++) {
      const p = [a, b, c, d]; if (new Set(p).size < 4) continue;
      let inv = 0; for (let i = 0; i < 4; i++) for (let j = 0; j < i; j++) if (p[j] > p[i]) inv++;
      if (inv % 2 === 0) even.push(p);
    }
    for (const p of even) for (let m = 0; m < 8; m++) {
      const s = [(m & 1 ? -1 : 1) * f / 2, (m & 2 ? -1 : 1) / 2, (m & 4 ? -1 : 1) / (2 * f), 0], q = [0, 0, 0, 0];
      p.forEach((to, i) => { q[to] = s[i]; }); v.push(q);
    }
    const r = pack(v, []), adj = v.map(() => new Set());
    for (const [i, j] of r.e) { adj[i].add(j); adj[j].add(i); }
    for (let i = 0; i < 120; i++) for (const j of adj[i]) if (j > i) for (const k of adj[i]) if (k > j && adj[j].has(k)) for (const l of adj[i]) if (l > k && adj[j].has(l) && adj[k].has(l)) r.cells.push([[i, j, k, l]]);
    return r;
  }
  return { cell5: cell5(), cell8: cell8(), cell16: cell16(), cell24: cell24(), cell600: cell600() };
})();

// 由若干缩放/平移过的多胞体零件拼装模型
function buildModel(parts) {
  const v = [], t = [], nrm = [], col = [], e = [];
  let rad = 0;
  for (const p of parts) {
    const P = Poly[p.p], s = typeof p.s === 'number' ? [p.s, p.s, p.s, p.s] : p.s, at = p.at || [0, 0, 0, 0], base = v.length;
    for (const q of P.v) { const w = q.map((x, i) => x * s[i] + at[i]); v.push(w); rad = Math.max(rad, V.len(w)); }
    P.cells.forEach((cell, ci) => {
      const shade = .55 + .75 * ((ci * 0.618) % 1);
      for (const tet of cell) {
        const [a, b, c, d] = tet.map(i => v[base + i]);
        let n = V.norm(V.cross(V.sub(b, a), V.sub(c, a), V.sub(d, a)));
        if (V.dot(n, V.sub(a, at)) < 0) n = V.mul(n, -1);
        t.push(...tet.map(i => i + base)); nrm.push(...n);
        col.push(p.c[0] * shade, p.c[1] * shade, p.c[2] * shade, p.glow || 0);
      }
    });
    if (!p.noWire) for (const [i, j] of P.e) e.push(base + i, base + j);
  }
  return { nv: v.length, v: Float32Array.from(v.flat()), t: Uint16Array.from(t), n: Float32Array.from(nrm), c: Float32Array.from(col), e: Uint16Array.from(e), rad };
}
const pods = (r, s, c, axes = [0, 1, 2, 3]) => axes.flatMap(a => [1, -1].map(sg => { const at = [0, 0, 0, 0]; at[a] = sg * r; return { p: 'cell8', s, c, at, noWire: true }; }));
const Models = {
  drone: buildModel([{ p: 'cell16', s: .62, c: [.75, .2, .16] }, ...pods(.5, .22, [.3, .3, .36], [0, 3]), { p: 'cell16', s: [.2, .2, .75, .2], c: [1, .5, .2], glow: 1.2, noWire: true }]),
  kamikaze: buildModel([{ p: 'cell5', s: .62, c: [.9, .65, .1], glow: .25 }, { p: 'cell16', s: .3, c: [1, .9, .3], glow: 1.5, noWire: true }]),
  turret: buildModel([{ p: 'cell8', s: .85, c: [.42, .45, .55] }, ...pods(.55, .3, [.8, .25, .5]).map(q => ({ ...q, glow: .5 }))]),
  heavy: buildModel([{ p: 'cell24', s: .95, c: [.36, .42, .3] }, ...pods(.85, .32, [.95, .5, .12]).map(q => ({ ...q, glow: .6 }))]),
  stalker: buildModel([{ p: 'cell16', s: [.35, .35, .9, .7], c: [.4, .2, .8], glow: .15 }, { p: 'cell5', s: .4, c: [.8, .4, 1], glow: 1, noWire: true }]),
  anchor: buildModel([{ p: 'cell24', s: .55, c: [.12, .6, .75], glow: .7 }, ...pods(.85, .4, [.5, .55, .65])]),
  core: buildModel([{ p: 'cell600', s: 1.5, c: [.9, .18, .1], glow: .35 }, ...pods(1.62, .5, [.35, .33, .38])]),
  portal: buildModel([{ p: 'cell24', s: 1.1, c: [.15, .7, .5], glow: .6 }]),
  hull: buildModel([{ p: 'cell8', s: [.34, .12, .12, .3], c: [.2, 1, .4], glow: .8 }, { p: 'cell8', s: [.12, .34, .12, .3], c: [.2, 1, .4], glow: .8, noWire: true }]),
  missile: buildModel([{ p: 'cell16', s: [.13, .13, .36, .3], c: [1, .55, .15], glow: .7 }]),
  nanite: buildModel([{ p: 'cell16', s: .16, c: [.5, .9, 1], glow: 1.2 }]),
  weapon: buildModel([{ p: 'cell8', s: [.2, .2, .7, .4], c: [.9, .85, .5], glow: .5 }, { p: 'cell24', s: .24, c: [1, 1, 1], glow: 1.2, noWire: true }]),
  gun: buildModel([{ p: 'cell8', s: [.09, .09, .5, 1], c: [.35, .38, .45] }, { p: 'cell8', s: [.13, .12, .22, 1], c: [.22, .24, .3], at: [0, -.01, -.2, 0] }, { p: 'cell8', s: [.045, .045, .14, 1], c: [.4, .9, 1], glow: 1.1, at: [0, 0, .24, 0] }]),
};

// 把模型按 cam 的超平面切片，三角形写入 out（相机坐标 xyz, 法线 xyz, 颜色 rgb, 自发光）。
// frame/pos/scale 为模型姿态；返回写入后的浮点偏移。
const _cv = new Float64Array(4 * 512);
function toCamVerts(model, pos, frame, scale, cam) {
  const d = Frame.local(cam.f, V.sub(pos, cam.p));
  const B = [frame.R, frame.U, frame.F, frame.A].map(b => Frame.local(cam.f, b));
  const v = model.v;
  for (let i = 0, n = model.nv * 4; i < n; i += 4) {
    const a = v[i] * scale, b = v[i + 1] * scale, c = v[i + 2] * scale, e = v[i + 3] * scale;
    for (let k = 0; k < 4; k++) _cv[i + k] = d[k] + B[0][k] * a + B[1][k] * b + B[2][k] * c + B[3][k] * e;
  }
  return { d, B };
}
const _pt = new Float64Array(12);
function sliceModel(model, pos, frame, scale, cam, tint, glow, out, o) {
  const { d, B } = toCamVerts(model, pos, frame, scale, cam);
  if (Math.abs(d[3]) > model.rad * scale) return o;
  const T = model.t, C = model.c, Nn = model.n, pI = [0, 0, 0, 0], nI = [0, 0, 0, 0];
  for (let i = 0, k = 0; i < T.length; i += 4, k++) {
    let np = 0, nn = 0;
    for (let j = 0; j < 4; j++) { const q = T[i + j] * 4; if (_cv[q + 3] > 0) pI[np++] = q; else nI[nn++] = q; }
    if (!np || !nn) continue;
    let m = 0;
    const cut = (a, b) => {
      const s = _cv[a + 3] / (_cv[a + 3] - _cv[b + 3]);
      for (let c = 0; c < 3; c++) _pt[m * 3 + c] = _cv[a + c] + (_cv[b + c] - _cv[a + c]) * s;
      m++;
    };
    if (np === 2) { cut(pI[0], nI[0]); cut(pI[0], nI[1]); cut(pI[1], nI[1]); cut(pI[1], nI[0]); }
    else if (np === 1) { cut(pI[0], nI[0]); cut(pI[0], nI[1]); cut(pI[0], nI[2]); }
    else { cut(pI[0], nI[0]); cut(pI[1], nI[0]); cut(pI[2], nI[0]); }
    const a = Nn[k * 4], b = Nn[k * 4 + 1], c = Nn[k * 4 + 2], e = Nn[k * 4 + 3];
    let nx = B[0][0] * a + B[1][0] * b + B[2][0] * c + B[3][0] * e, ny = B[0][1] * a + B[1][1] * b + B[2][1] * c + B[3][1] * e, nz = B[0][2] * a + B[1][2] * b + B[2][2] * c + B[3][2] * e;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    if (o + 60 > out.length) return o;
    for (const j of m === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]) {
      out[o] = _pt[j * 3]; out[o + 1] = _pt[j * 3 + 1]; out[o + 2] = _pt[j * 3 + 2];
      out[o + 3] = nx; out[o + 4] = ny; out[o + 5] = nz;
      out[o + 6] = C[k * 4] * tint[0]; out[o + 7] = C[k * 4 + 1] * tint[1]; out[o + 8] = C[k * 4 + 2] * tint[2];
      out[o + 9] = C[k * 4 + 3] + glow; o += 10;
    }
  }
  return o;
}
