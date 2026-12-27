'use strict';
// ───────── 4D 关卡：48⁴ 体素网格，房间是 4D 盒/超球，走廊沿 ±x ±y ±z ±w ─────────
const N = 48, N2 = N * N, N3 = N2 * N, N4 = N3 * N;
const STRIDE = [1, N, N2, N3];
const T_OPEN = 0, T_WALL = 1, T_TRIM = 2, T_LAMP = 3, T_TUNNEL = 4, T_CORE = 5;
const cellIdx = (x, y, z, w) => x + N * (y + N * (z + N * w));
const wHue = w => 165 + 165 * clamp(w / N, 0, 1); // 世界 w 坐标 -> 色相（青绿 → 粉紫）

class Level {
  constructor(seed, depth) {
    this.seed = seed; this.depth = depth;
    this.rng = makeRng(seed * 7919 + depth * 104729 + 13);
    this.cells = new Uint8Array(N4).fill(T_WALL);
    this.rooms = []; this.links = [];
    this._bfsQueue = null;
    this._layout();
    this._carve();
    this._lamps();
    this._light();
  }
  ri(a, b) { return a + Math.floor(this.rng() * (b - a + 1)); }
  solid(x, y, z, w) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); w = Math.floor(w);
    if (x < 0 || y < 0 || z < 0 || w < 0 || x >= N || y >= N || z >= N || w >= N) return true;
    return this.cells[cellIdx(x, y, z, w)] !== 0;
  }
  solidAt(p) { return this.solid(p[0], p[1], p[2], p[3]); }
  idxOf(p) { return cellIdx(Math.floor(p[0]), Math.floor(p[1]), Math.floor(p[2]), Math.floor(p[3])); }
  centerOf(i) {
    const x = i % N, y = Math.floor(i / N) % N, z = Math.floor(i / N2) % N, w = Math.floor(i / N3);
    return [x + 0.5, y + 0.5, z + 0.5, w + 0.5];
  }

  _layout() {
    const rng = this.rng, want = Math.min(11 + this.depth * 2, 19), boxes = [];
    const clash = (c, h, m, skip) => boxes.some(b => b !== skip && [0, 1, 2, 3].every(i => Math.abs(b.c[i] - c[i]) <= b.h[i] + h[i] + m));
    const add = (c, h, parent, axis, sign) => {
      const r = { id: this.rooms.length, c, h, parent, axis, sign, links: [], hops: parent ? parent.hops + 1 : 0, visited: false, shape: 'box' };
      const x = rng();
      if (r.id && x < 0.3) r.shape = 'ball'; else if (r.id && x < 0.5) r.shape = 'cross';
      this.rooms.push(r); boxes.push(r);
      return r;
    };
    add([24, 24, 16, 22], [3, 3, 4, 3], null);
    for (let tries = 0; tries < 6000 && this.rooms.length < want; tries++) {
      const n = this.rooms.length;
      // 起点先开三个岔口：前方(z)、第四维(w)、侧面(x/y)；之后优先往已有岔路的房间上加，形成枢纽
      let parent = n <= 3 ? this.rooms[0] : this._branchParent();
      let axis = n === 1 ? 2 : n === 2 ? 3 : n === 3 ? this.ri(0, 1) : rng() < 0.34 ? 3 : this.ri(0, 2);
      const sign = n === 1 ? 1 : rng() < 0.5 ? -1 : 1;
      const h = [0, 0, 0, 0].map(() => this.ri(3, 4)), len = this.ri(3, 5);
      const c = parent.c.map((v, i) => i === axis ? v + sign * (parent.h[i] + h[i] + len + 1) : v + this.ri(-2, 2));
      if (c.some((v, i) => v - h[i] < 2 || v + h[i] > N - 3)) continue;
      if (clash(c, h, 2)) continue;
      const lane = c.map((v, i) => i === axis ? 0 : Math.round((v + parent.c[i]) / 2));
      const a = parent.c[axis] + sign * (parent.h[axis] + 1), b = c[axis] - sign * (h[axis] + 1);
      const tc = lane.slice(), th = [1, 1, 1, 1];
      tc[axis] = (a + b) / 2; th[axis] = Math.abs(b - a) / 2;
      if (clash(tc, th, 1, parent)) continue;
      const r = add(c, h, parent, axis, sign);
      boxes.push({ c: tc, h: th });
      this.links.push({ a: parent, b: r, axis, lane });
      parent.links.push(r); r.links.push(parent);
    }
    this._loops();
    // 反应堆在最深的房间；相位锚优先放在其余死胡同
    this.start = this.rooms[0];
    this.core = this.rooms.slice(1).sort((p, q) => q.hops - p.hops || p.links.length - q.links.length)[0];
    this.core.shape = 'box';
    const rest = this.rooms.filter(r => r !== this.start && r !== this.core)
      .sort((p, q) => p.links.length - q.links.length || q.hops - p.hops);
    this.anchorRooms = rest.slice(0, Math.min(1 + Math.floor((this.depth + 1) / 2), 3));
    this.treasure = rest.filter(r => !this.anchorRooms.includes(r) && r.links.length === 1);
    if (this.depth === 1 && this.rooms[1] !== this.core && !this.treasure.includes(this.rooms[1])) this.treasure.push(this.rooms[1]);
  }

  _branchParent() { // 枢纽最多 5 个出口；深处的末端房间也有机会继续延伸
    const w = this.rooms.map(r => [0, 1.1, 1.7, 1.5, .9][r.links.length] || (r.links.length ? 0 : 1)); // 按出口数加权
    let x = this.rng() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < w.length; i++) if ((x -= w[i]) <= 0) return this.rooms[i];
    return this.rooms[this.rooms.length - 1];
  }
  // 给正对着的房间补直通走廊，形成环路；然后重算离起点的步数
  _loops() {
    const R = this.rooms, cand = [];
    for (const a of R) for (const b of R) for (let ax = 0; ax < 4; ax++) {
      const gap = b.c[ax] - b.h[ax] - a.c[ax] - a.h[ax] - 1; // b 在 a 的 +ax 侧
      if (a === b || gap < 2 || gap > 16 || a.links.includes(b) || Math.abs(a.hops - b.hops) > 2) continue;
      const lane = [0, 0, 0, 0]; let ok = true;
      for (let i = 0; i < 4; i++) if (i !== ax) {
        const lo = Math.max(a.c[i] - 2, b.c[i] - 2), hi = Math.min(a.c[i] + 2, b.c[i] + 2);
        if (lo > hi) { ok = false; break; } lane[i] = Math.round((lo + hi) / 2);
      }
      if (ok) cand.push({ a, b, axis: ax, lane, gap });
    }
    cand.sort((p, q) => p.gap - q.gap);
    let left = 2 + this.depth;
    for (const l of cand) {
      if (!left || l.a.links.length > 4 || l.b.links.length > 4 || l.a.links.includes(l.b)) continue;
      const tc = l.lane.slice(), th = [1, 1, 1, 1]; tc[l.axis] = l.a.c[l.axis] + l.a.h[l.axis] + (l.gap + 1) / 2; th[l.axis] = (l.gap - 1) / 2;
      if (R.some(r => r !== l.a && r !== l.b && [0, 1, 2, 3].every(i => Math.abs(r.c[i] - tc[i]) <= r.h[i] + th[i] + 1))) continue;
      this.links.push({ a: l.a, b: l.b, axis: l.axis, lane: l.lane, loop: true }); l.a.links.push(l.b); l.b.links.push(l.a); left--;
    }
    for (const r of R) r.hops = -1;
    const q = [R[0]]; R[0].hops = 0;
    for (const r of q) for (const n of r.links) if (n.hops < 0) { n.hops = r.hops + 1; q.push(n); }
  }

  _box(c, h, fn) {
    for (let w = c[3] - h[3]; w <= c[3] + h[3]; w++) for (let z = c[2] - h[2]; z <= c[2] + h[2]; z++)
      for (let y = c[1] - h[1]; y <= c[1] + h[1]; y++) for (let x = c[0] - h[0]; x <= c[0] + h[0]; x++) fn(x, y, z, w);
  }
  _carve() {
    const C = this.cells;
    for (const r of this.rooms) {
      const { c, h } = r;
      this._box(c, h, (x, y, z, w) => {
        const d = [Math.abs(x - c[0]) / (h[0] + .5), Math.abs(y - c[1]) / (h[1] + .5), Math.abs(z - c[2]) / (h[2] + .5), Math.abs(w - c[3]) / (h[3] + .5)];
        if (r.shape === 'ball' && d[0] ** 2 + d[1] ** 2 + d[2] ** 2 + d[3] ** 2 > 1.25) return;
        if (r.shape === 'cross' && d.filter(v => v > 0.6).length > 2) return;
        C[cellIdx(x, y, z, w)] = T_OPEN;
      });
      if (r !== this.start && r !== this.core && r.shape === 'box') { // 对称的 4D 立柱
        const o = [0, 1, 2, 3].map(() => 2), free = this.ri(0, 3); // 柱体沿 free 轴贯通
        for (let m = 0; m < 16; m++) {
          if (m >> free & 1) continue;
          if ((m + r.id) % 3 === 0) continue;
          const p = c.map((v, i) => v + (m >> i & 1 ? o[i] : -o[i]));
          for (let k = -h[free]; k <= h[free]; k++) { p[free] = c[free] + k; C[cellIdx(...p)] = T_TRIM; }
        }
      }
    }
    for (const l of this.links) { // 直走廊，横截面 3×3×3
      const s = Math.min(l.a.c[l.axis], l.b.c[l.axis]), e = Math.max(l.a.c[l.axis], l.b.c[l.axis]);
      const c = l.lane.slice(), h = [1, 1, 1, 1];
      c[l.axis] = s; h[l.axis] = 0;
      for (let k = s; k <= e; k++) { c[l.axis] = k; this._box(c, h, (x, y, z, w) => { C[cellIdx(x, y, z, w)] = T_OPEN; }); }
      l.pa = l.lane.map((v, i) => (i === l.axis ? l.a.c[i] : v) + .5);
      l.pb = l.lane.map((v, i) => (i === l.axis ? l.b.c[i] : v) + .5);
    }
    // 出生点周围保证净空
    this._box(this.start.c, [1, 1, 1, 1], (x, y, z, w) => { C[cellIdx(x, y, z, w)] = T_OPEN; });
  }
  roomAt(p) {
    return this.rooms.find(r => p.every((v, i) => v >= r.c[i] - r.h[i] - .01 && v <= r.c[i] + r.h[i] + 1.01)) || null;
  }

  _lamps() {
    const C = this.cells, open = [];
    for (let i = 0; i < N4; i++) if (C[i] === T_OPEN) open.push(i);
    this.open = Int32Array.from(open);
    const inRoom = new Set();
    for (const i of open) {
      const p = this.centerOf(i), q = p.map(Math.floor), room = this.roomAt(p);
      if (room) inRoom.add(i);
      for (let a = 0; a < 4; a++) for (const s of [-1, 1]) {
        const j = i + s * STRIDE[a];
        if (C[j] === T_OPEN || C[j] === T_LAMP || C[j] === T_TRIM) continue;
        let k = 0;
        for (let b = 0; b < 4; b++) if (b !== a) k += ((q[b] - (room ? room.c[b] : 0)) % 3 + 3) % 3 === 0 ? 1 : 0;
        if (room) C[j] = k === 3 && (q[a] * 7 + q[(a + 1) % 4] * 3 + q[(a + 2) % 4] * 5) % 2 === 0 ? T_LAMP : room === this.core ? T_CORE : k === 0 ? T_TRIM : T_WALL;
        else C[j] = k === 3 ? T_LAMP : T_TUNNEL;
      }
    }
  }
  // 漫反射光照：在开放单元上做几十次 4D 扩散迭代
  _light() {
    const C = this.cells, open = this.open, n = open.length, id = new Int32Array(N4).fill(-1);
    for (let k = 0; k < n; k++) id[open[k]] = k;
    const nb = new Int32Array(n * 8);
    for (let k = 0; k < n; k++) for (let a = 0; a < 4; a++) {
      const p = open[k] + STRIDE[a], m = open[k] - STRIDE[a];
      nb[k * 8 + a * 2] = C[p] === T_LAMP ? -2 : id[p];
      nb[k * 8 + a * 2 + 1] = C[m] === T_LAMP ? -2 : id[m];
    }
    const emit = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      const p = this.centerOf(open[k]), room = this.roomAt(p);
      const c = room === this.core && room ? [1.5, .28, .16] : hsl(wHue(p[3]), .75, .62);
      emit.set(c, k * 3);
    }
    let L = new Float32Array(n * 3), M = new Float32Array(n * 3);
    for (let it = 0; it < 22; it++) {
      for (let k = 0; k < n; k++) {
        let r = 0, g = 0, b = 0;
        const sr = L[k * 3], sg = L[k * 3 + 1], sb = L[k * 3 + 2];
        for (let q = k * 8, e = q + 8; q < e; q++) {
          const j = nb[q];
          if (j >= 0) { r += L[j * 3]; g += L[j * 3 + 1]; b += L[j * 3 + 2]; }
          else if (j === -2) { r += emit[k * 3] * 4; g += emit[k * 3 + 1] * 4; b += emit[k * 3 + 2] * 4; }
          else { r += sr * .55; g += sg * .55; b += sb * .55; }
        }
        M[k * 3] = r / 8; M[k * 3 + 1] = g / 8; M[k * 3 + 2] = b / 8;
      }
      [L, M] = [M, L];
    }
    let mean = 0; for (let i = 0; i < L.length; i++) mean += L[i];
    const sc = .3 / (mean / L.length + 1e-6);
    this.light = L; this.lightId = id;
    for (let i = 0; i < L.length; i++) L[i] = Math.min(2, .03 + L[i] * sc);
  }
  lightAt(p) {
    const k = this.lightId[this.idxOf(p)];
    return k === undefined || k < 0 ? [.15, .15, .2] : [this.light[k * 3], this.light[k * 3 + 1], this.light[k * 3 + 2]];
  }
  // 打包为 3D 纹理：rgb=光照(sqrt)，a=体素类型
  static TEX = [N, N * 8, N * 6];
  texture() {
    const [W, H] = Level.TEX, out = new Uint8Array(N4 * 4);
    for (let w = 0, i = 0; w < N; w++) for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) {
      let o = 4 * (W * ((y + N * (w & 7)) + H * (z + N * (w >> 3))));
      for (let x = 0; x < N; x++, i++, o += 4) {
        out[o + 3] = this.cells[i];
        const k = this.lightId[i];
        if (k >= 0) for (let c = 0; c < 3; c++) out[o + c] = Math.sqrt(this.light[k * 3 + c] / 2) * 255;
      }
    }
    return out;
  }

  // 4D DDA 射线；dir 为单位向量，返回命中距离（无命中返回 max）
  raycast(p, dir, max) {
    const c = p.map(Math.floor), st = [0, 0, 0, 0], inv = [0, 0, 0, 0], side = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      st[i] = dir[i] < 0 ? -1 : 1;
      inv[i] = Math.abs(dir[i]) < 1e-9 ? 1e9 : 1 / Math.abs(dir[i]);
      side[i] = (st[i] > 0 ? c[i] + 1 - p[i] : p[i] - c[i]) * inv[i];
    }
    for (let k = 0; k < 400; k++) {
      let a = 0;
      for (let i = 1; i < 4; i++) if (side[i] < side[a]) a = i;
      const t = side[a];
      if (t >= max) return max;
      side[a] += inv[a]; c[a] += st[a];
      if (this.solid(c[0], c[1], c[2], c[3])) return t;
    }
    return max;
  }
  los(a, b) {
    const d = V.sub(b, a), l = V.len(d);
    return l < 1e-6 || this.raycast(a, V.mul(d, 1 / l), l) >= l;
  }
  // 超球 vs 体素：推出并去掉法向速度，返回是否接触
  collide(p, r, v) {
    let hit = false;
    for (let it = 0; it < 3; it++) {
      let any = false;
      const lo = p.map(q => Math.floor(q - r)), hi = p.map(q => Math.floor(q + r));
      for (let w = lo[3]; w <= hi[3]; w++) for (let z = lo[2]; z <= hi[2]; z++) for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) {
        if (!this.solid(x, y, z, w)) continue;
        const d = [p[0] - clamp(p[0], x, x + 1), p[1] - clamp(p[1], y, y + 1), p[2] - clamp(p[2], z, z + 1), p[3] - clamp(p[3], w, w + 1)];
        const l = V.len(d);
        if (l >= r || l < 1e-9) continue;
        any = hit = true;
        for (let i = 0; i < 4; i++) p[i] += d[i] / l * (r - l + 1e-5);
        if (v) { const vn = V.dot(v, d) / l; if (vn < 0) for (let i = 0; i < 4; i++) v[i] -= d[i] / l * vn; }
      }
      if (!any) break;
    }
    return hit;
  }
  // 从 target 出发的 BFS 距离场（步数上限 max）
  flow(field, target, max = 30000) {
    if (!field) field = { d: new Int16Array(N4).fill(-1), q: new Int32Array(this.open.length + 8), n: 0 };
    const { d, q } = field, C = this.cells;
    for (let i = 0; i < field.n; i++) d[q[i]] = -1;
    let head = 0, tail = 0;
    const s = this.idxOf(target);
    if (C[s] === T_OPEN) { q[tail++] = s; d[s] = 0; }
    while (head < tail) {
      const i = q[head++], e = d[i] + 1;
      if (e > max) continue;
      for (let a = 0; a < 4; a++) {
        const p = i + STRIDE[a], m = i - STRIDE[a];
        if (C[p] === T_OPEN && d[p] < 0) { d[p] = e; q[tail++] = p; }
        if (C[m] === T_OPEN && d[m] < 0) { d[m] = e; q[tail++] = m; }
      }
    }
    field.n = tail;
    return field;
  }
  // 沿距离场下降一步
  next(field, i) {
    const d = field.d; let best = d[i], bi = -1;
    if (best < 0) return -1;
    for (let a = 0; a < 4; a++) for (const s of [STRIDE[a], -STRIDE[a]]) if (d[i + s] >= 0 && d[i + s] < best) { best = d[i + s]; bi = i + s; }
    return bi;
  }
  // 房间内的随机净空点（3⁴ 邻域内全空则更好）
  spot(room, clear = 1, minStart = 0) {
    for (let t = 0; t < 400; t++) {
      const m = t < 300 ? clear : 0;
      const p = room.c.map((v, i) => this.ri(v - room.h[i] + m, v + room.h[i] - m) + .5);
      if (this.solidAt(p) || (minStart && V.dist(p, room.c.map(v => v + .5)) < minStart)) continue;
      let ok = true;
      if (m) for (let a = 0; a < 4 && ok; a++) for (const s of [-1, 1]) { const q = p.slice(); q[a] += s; if (this.solidAt(q)) { ok = false; break; } }
      if (ok) return p;
    }
    return room.c.map(v => v + .5);
  }
}
