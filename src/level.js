'use strict';
// ───────── 4D 关卡：48⁴ 体素网格，房间是 4D 盒/超球，走廊沿 ±x ±y ±z ±w ─────────
const N = 48, N2 = N * N, N3 = N2 * N, N4 = N3 * N;
const STRIDE = [1, N, N2, N3];
const VOID = 1000; // 阳台外的无限黑暗：飞出去后坐标的 w 整体加上它，和地图上的一切彻底分开
const T_OPEN = 0, T_WALL = 1, T_TRIM = 2, T_LAMP = 3, T_TUNNEL = 4, T_CORE = 5, T_PROP = 6, T_DOOR = 7, T_VOID = 8; // T_DOOR = 隐藏房间前的裂墙，打碎后消失；T_VOID = 阳台外侧纯黑的边界；≥ 16 = 家具（furniture.js）
const cellIdx = (x, y, z, w) => x + N * (y + N * (z + N * w));
// 赛博朋克霓虹三原色。红与蓝专门留给第四维偏移，场景自身绝不使用
const NEON = { P: [.74, .16, 1], G: [.14, 1, .34], Y: [1, .76, .04] };
const NEON_ORDER = ['PGY', 'GYP', 'YPG', 'PYG', 'GPY']; // 每层：[主色, 辅色, 走廊与点缀色]

// 房间风格：决定墙面材质（render.js 的 mat）、灯的排布与室内布置
const S_HULL = 0, S_SERVER = 1, S_ROCK = 2, S_PIPE = 3, S_HEX = 4, S_CONC = 5, S_CORE = 6;
const S_MEET = 7, S_PARK = 8, S_STAIR = 9, S_BALC = 10, S_LIB = 11, S_GARD = 12;
// 主题房间：尺寸固定，水平方向可转 4 个朝向。h 是半尺寸，z 为长边（阳台则为朝外的方向）
const THEMED = { [S_MEET]: [4, 2, 9, 3], [S_PARK]: [7, 2, 9, 3], [S_STAIR]: [3, 9, 4, 3], [S_BALC]: [6, 5, 7, 3], [S_LIB]: [5, 3, 6, 3], [S_GARD]: [4, 3, 6, 3] };
const rotXZ = (x, z, r) => r === 0 ? [x, z] : r === 1 ? [-z, x] : r === 2 ? [-x, -z] : [z, -x]; // 房间内坐标 → 世界（相对房间中心）

const WHOLE = [[0, 0, 0, 1, 1, 1]]; // 普通体素：整格都是实心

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
    if (this.secret) for (const i of this.secret.door) this.cells[i] = T_DOOR; // 光照算完再封门
  }
  // 房间（null = 走廊）自身的霓虹色
  neon(room) { if (room && room.style === S_GARD) return NEON.G; const o = NEON_ORDER[(this.depth - 1) % 5]; return NEON[!room ? o[2] : room === this.core || room === this.secret ? 'Y' : o[[0, 1, 0, 1, 2][this.rooms.indexOf(room) % 5]]]; }
  ri(a, b) { return a + Math.floor(this.rng() * (b - a + 1)); }
  solid(x, y, z, w) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); w = Math.floor(w);
    if (w >= VOID / 2) { const b = this.balcony; w -= VOID; if (!b) return false; // 虚空里只有那栋带阳台的楼
      const d = [x, y, z, w].map((v, i) => v - b.c[i]), e = d[0] * b.front[0] + d[2] * b.front[2] > 0 ? 0 : 1; // 室内那一半连外墙一层一起留着，否则后墙和侧墙是敞开的
      return d.every((v, i) => Math.abs(v) <= b.h[i] + e) && this.cells[cellIdx(x, y, z, w)] !== 0; }
    if (x < 0 || y < 0 || z < 0 || w < 0 || x >= N || y >= N || z >= N || w >= N) return true;
    return this.cells[cellIdx(x, y, z, w)] !== 0;
  }
  home(p) { return p[3] >= VOID / 2 ? [p[0], p[1], p[2], p[3] - VOID] : p; } // 虚空坐标换回地图坐标
  // 在阳台房间里（离四周至少 m 格）？out = 在门外露天那一侧
  inBalcony(p, m = 0) {
    const b = this.balcony; if (!b) return null; const d = p.map((v, i) => v - b.c[i] - .5), [x, z] = rotXZ(d[0], d[2], (4 - b.rot) & 3), h = THEMED[S_BALC];
    return [x, d[1], z, d[3]].every((v, i) => Math.abs(v) <= h[i] + .5 - m) ? { out: z >= 1 } : null;
  }
  solidAt(p) {
    if (!this.solid(p[0], p[1], p[2], p[3])) return false; const c = p.map(Math.floor), F = c.every(v => v >= 0 && v < N) && FURN[this.cells[cellIdx(...c)]]; if (!F) return true;
    const x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2]; return F.some(b => x >= b[0] && x <= b[3] && y >= b[1] && y <= b[4] && z >= b[2] && z <= b[5]);
  }
  idxOf(p) { return cellIdx(Math.floor(p[0]), Math.floor(p[1]), Math.floor(p[2]), Math.floor(p[3])); }
  centerOf(i) {
    const x = i % N, y = Math.floor(i / N) % N, z = Math.floor(i / N2) % N, w = Math.floor(i / N3);
    return [x + 0.5, y + 0.5, z + 0.5, w + 0.5];
  }

  _layout() {
    const rng = this.rng, want = Math.min(14 + this.depth * 2, 22), boxes = [];
    const clash = (c, h, m, skip) => boxes.some(b => b !== skip && [0, 1, 2, 3].every(i => Math.abs(b.c[i] - c[i]) <= b.h[i] + h[i] + m));
    const add = (c, h, parent, axis, sign) => {
      const r = { id: this.rooms.length, c, h, parent, axis, sign, links: [], hops: parent ? parent.hops + 1 : 0, visited: false, shape: 'box' };
      r.huge = Math.max(...h) > 4;
      this.rooms.push(r); boxes.push(r);
      return r;
    };
    add([24, 24, 16, 22], [3, 3, 4, 3], null);
    let miss = 0; const hugeAt = this.depth > 2 ? [4, 8, 12] : [4, 9]; // 第几个房间尝试做成超大房间
    const themes = [S_MEET, S_PARK, S_STAIR, S_BALC, S_LIB, S_GARD].map(s => [rng(), s]).sort((a, b) => a[0] - b[0]).map(v => v[1]); let themeAt = 4, themeMiss = 0; // 每层各来一间，一间放不下就换下一种
    for (let tries = 0; tries < 14000 && this.rooms.length < want; tries++) {
      const n = this.rooms.length;
      // 起点先开三个岔口：前方(z)、第四维(w)、侧面(x/y)；之后优先往已有岔路的房间上加，形成枢纽
      let parent = n <= 3 ? this.rooms[0] : this._branchParent();
      let axis = n === 1 ? 2 : n === 2 ? 3 : n === 3 ? this.ri(0, 1) : rng() < 0.34 ? 3 : this.ri(0, 2);
      const sign = n === 1 ? 1 : rng() < 0.5 ? -1 : 1;
      const theme = n >= themeAt && !hugeAt.includes(n) && themes.length ? themes[0] : 0, rot = theme ? theme === S_BALC ? axis === 2 ? sign > 0 ? 0 : 2 : sign > 0 ? 3 : 1 : this.ri(0, 3) : 0;
      if (theme && ++themeMiss > 500) { themes.shift(); themeMiss = 0; continue; } if (theme === S_BALC && axis !== 0 && axis !== 2) continue; // 阳台总是朝着远离上一间的方向
      const big = hugeAt.includes(n) && miss++ < 700; if (!big && !hugeAt.includes(n)) miss = 0;
      const h = theme ? THEMED[theme].map((v, i) => THEMED[theme][rot & 1 ? 2 - i & 3 : i]).map((v, i) => i === 3 ? THEMED[theme][3] : v) : !big ? [0, 0, 0, 0].map(() => this.ri(3, 4)) : rng() < .7 ? [this.ri(7, 10), this.ri(5, 7), this.ri(7, 10), 4] : [this.ri(6, 8), 5, 4, this.ri(7, 9)], len = this.ri(3, 5);
      if (theme && parent === this.rooms[0]) continue; // 起点旁边只放普通房间
      const line = this._lane(parent, axis) || parent.c; // 同一房间同一轴上的两个通路必须重合在一条直线上
      const c = parent.c.map((v, i) => i === axis ? v + sign * (parent.h[i] + h[i] + len + 1) : theme === S_BALC && i !== 3 ? line[i] + this.ri(-1, 1) : theme && axis === 3 ? line[i] - (i === 1 ? 1 : 0) : // 第四轴通路开在家具上方
         line[i] + this.ri(-this._reach(h[i]), this._reach(h[i])));
      if (c.some((v, i) => v - h[i] < 2 || v + h[i] > N - 3)) continue;
      if (clash(c, h, 2)) continue;
      const lane = line.map((v, i) => i === axis ? 0 : v);
      const a = parent.c[axis] + sign * (parent.h[axis] + 1), b = c[axis] - sign * (h[axis] + 1);
      const tc = lane.slice(), th = [1, 1, 1, 1];
      tc[axis] = (a + b) / 2; th[axis] = Math.abs(b - a) / 2;
      if (clash(tc, th, 1, parent)) continue;
      const r = add(c, h, parent, axis, sign); if (theme) { themes.shift(); themeMiss = 0; themeAt = n + 1; r.style = r.theme = theme; r.rot = rot; r.huge = theme === S_PARK; }
      boxes.push({ c: tc, h: th });
      this.links.push({ a: parent, b: r, axis, lane });
      parent.links.push(r); r.links.push(parent);
    }
    // 反应堆竞技场：专门接在离起点最远的房间后面，放不下再逐级缩小
    let boss = null; const far = this.rooms.filter(r => r.links.length < (r.huge ? 7 : 5) && r.hops > 1 && r.theme !== S_BALC).sort((p, q) => q.hops - p.hops);
    for (const size of [[10, 7, 10, 5], [9, 6, 9, 5], [8, 6, 8, 4], [7, 5, 7, 4]]) for (let t = 0; t < 900 && !boss; t++) {
      const parent = far[Math.floor(rng() ** 2 * far.length)], axis = this.ri(0, 3), sign = rng() < .5 ? -1 : 1, len = this.ri(3, 6), line = this._lane(parent, axis) || parent.c;
      const c = parent.c.map((v, i) => i === axis ? v + sign * (parent.h[i] + size[i] + len + 1) : line[i] + this.ri(-size[i] + 2, size[i] - 2));
      if (c.some((v, i) => v - size[i] < 2 || v + size[i] > N - 3) || clash(c, size, 1)) continue;
      const tc = line.slice(), th = [1, 1, 1, 1], a = parent.c[axis] + sign * (parent.h[axis] + 1), b = c[axis] - sign * (size[axis] + 1); tc[axis] = (a + b) / 2; th[axis] = Math.abs(b - a) / 2;
      if (clash(tc, th, 1, parent)) continue;
      boss = add(c, size.slice(), parent, axis, sign); boss.boss = true; this.links.push({ a: parent, b: boss, axis, lane: line.map((v, i) => i === axis ? 0 : v) }); parent.links.push(boss); boss.links.push(parent);
    }
    this._loops(); this.balcony = this.rooms.find(r => r.theme === S_BALC) || null; if (this.balcony) { const [x, z] = rotXZ(0, 1, this.balcony.rot); this.balcony.front = [x, 0, z, 0]; }
    // 相位锚优先放在其余死胡同
    this.start = this.rooms[0];
    this.core = boss || this.rooms.slice(1).filter(r => !r.huge).sort((p, q) => q.hops - p.hops || p.links.length - q.links.length)[0];
    this._styles(); this._secret();
    const rest = this.rooms.filter(r => r !== this.start && r !== this.core)
      .sort((p, q) => p.links.length - q.links.length || q.hops - p.hops);
    this.anchorRooms = rest.slice(0, Math.min(1 + Math.floor((this.depth + 1) / 2), 3));
    this.treasure = rest.filter(r => !this.anchorRooms.includes(r) && r.links.length === 1);
    if (this.depth === 1 && this.rooms[1] !== this.core && !this.treasure.includes(this.rooms[1])) this.treasure.push(this.rooms[1]);
  }

  // 隐藏房间：藏在某面裂墙后面。不算进 rooms / links，所以地图、探索进度和导航都不会透露它
  _secret() {
    const box = l => { const [p, q] = l.a.c[l.axis] < l.b.c[l.axis] ? [l.a, l.b] : [l.b, l.a], s = p.c[l.axis] + p.h[l.axis] + 1, e = q.c[l.axis] - q.h[l.axis] - 1; return { c: l.lane.map((v, i) => i === l.axis ? (s + e) / 2 : v), h: l.lane.map((v, i) => i === l.axis ? (e - s) / 2 : 1) }; };
    const all = [...this.rooms, ...this.links.map(box)], hit = (c, h, m, skip) => all.some(b => b !== skip && [0, 1, 2, 3].every(i => Math.abs(b.c[i] - c[i]) <= b.h[i] + h[i] + m));
    const from = this.rooms.filter(r => r !== this.start && r !== this.core && r.theme !== S_BALC); this.secret = null;
    for (const h of [[3, 3, 3, 3], [2, 2, 2, 3], [2, 2, 2, 2]]) for (let t = 0; t < 1500 && !this.secret; t++) {
      const a = from[this.ri(0, from.length - 1)], axis = this.ri(0, 3), sign = this.rng() < .5 ? -1 : 1, len = this.ri(2, 4), line = this._lane(a, axis) || a.c; if (a.theme === S_MEET && this._front(a, axis) === sign) continue; // 别把门开在黑板上
      const c = a.c.map((v, i) => i === axis ? v + sign * (a.h[i] + h[i] + len + 1) : line[i] + this.ri(1 - h[i], h[i] - 1));
      if (c.some((v, i) => v - h[i] < 2 || v + h[i] > N - 3) || hit(c, h, 1)) continue;
      const lane = line.map((v, i) => i === axis ? 0 : v), b = { id: -1, c, h, links: [], hops: a.hops + 1, visited: false, shape: 'box', huge: false, style: S_HEX, secret: true, door: [], open: false }, link = { a, b, axis, lane, style: this._tunnel(a.style) }, k = box(link);
      if (hit(k.c, k.h, 1, a)) continue;
      const d = lane.slice(); d[axis] = a.c[axis] + sign * (a.h[axis] + 1); const g = [1, 1, 1, 1]; g[axis] = 0; this._box(d, g, (...q) => b.door.push(cellIdx(...q))); // 门 = 紧贴房间外侧的一层
      b.doorAt = d.map(v => v + .5); b.link = link; this.secret = b;
    }
  }
  doorAt(p) { return !!this.secret && this.cells[this.idxOf(p)] === T_DOOR; }
  openDoor() { for (const i of this.secret.door) this.cells[i] = T_OPEN; this.secret.open = true; }

  _tunnel(s) { return s < S_MEET ? s : s === S_PARK || s === S_STAIR ? S_CONC : S_HULL; } // 走廊不用主题房间的墙面
  _front(r, axis) { const [x, z] = rotXZ(0, -1, r.rot); return axis === 0 ? x : axis === 2 ? z : 0; } // 会议室黑板在哪一侧
  _reach(h) { return h > 4 ? h - 2 : Math.min(2, h - 1); } // 通路可以偏离房间中心多远：大房间的墙上随处可开口
  _styles() { // 相邻房间风格不同，各种风格出现次数尽量平均
    const used = [0, 0, 0, 0, 0, 0], purple = r => this.neon(r) === NEON.P;
    for (const r of [...this.rooms].sort((a, b) => b.huge - a.huge || a.id - b.id)) {
      if (r === this.start) { r.style = S_HULL; used[0]++; continue; } if (r === this.core) { r.style = S_CORE; continue; }
      if (r.theme) { if (r.theme === S_MEET && r.links.some((q, i) => { const l = this.links.filter(l => l.a === r || l.b === r)[i], o = l.a === r ? l.b : l.a; return Math.sign(o.c[l.axis] - r.c[l.axis]) === this._front(r, l.axis) && this._front(r, l.axis); })) r.rot ^= 2; continue; } // 黑板换到没有门的一头
      const cost = s => used[s] * 2 + (r.links.some(q => q.style === s) ? 5 : 0) + (purple(r) && (s === S_ROCK || s === S_HEX) ? 1.5 : 0) + (r.huge && s === S_HEX ? 9 : 0) + this.rng();
      const k = [0, 1, 2, 3, 4, 5].map(cost); r.style = k.indexOf(Math.min(...k)); used[r.style]++;
      if (!r.huge) r.shape = r.style === S_ROCK ? 'cave' : r.style === S_HEX ? 'ball' : this.rng() < .25 ? 'cross' : 'box'; else if (r.style === S_ROCK) r.shape = 'cave';
    }
    for (const l of this.links) { const c = [l.a, l.b].filter(r => r.style !== S_CORE); l.style = this._tunnel(c[Math.floor(this.rng() * c.length)].style); }
  }
  _lane(room, axis) { const l = this.links.find(l => l.axis === axis && (l.a === room || l.b === room)); return l && l.lane; }
  _branchParent() { // 枢纽最多 5 个出口；深处的末端房间也有机会继续延伸
    const w = this.rooms.map(r => r.theme === S_BALC ? 0 : (r.huge ? [0, 3, 3, 3, 2.5, 2, 1] : [0, 1.1, 1.7, 1.5, .9])[r.links.length] || (r.links.length ? 0 : 1)); // 按出口数加权
    let x = this.rng() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < w.length; i++) if ((x -= w[i]) <= 0) return this.rooms[i];
    return this.rooms[this.rooms.length - 1];
  }
  // 给正对着的房间补直通走廊，形成环路；然后重算离起点的步数
  _loops() {
    const R = this.rooms, cand = [];
    for (const a of R) for (const b of R) for (let ax = 0; ax < 4; ax++) {
      const gap = b.c[ax] - b.h[ax] - a.c[ax] - a.h[ax] - 1; // b 在 a 的 +ax 侧
      if (a === b || a.boss || b.boss || a.theme === S_BALC || b.theme === S_BALC || gap < 2 || gap > 16 || a.links.includes(b) || Math.abs(a.hops - b.hops) > 2) continue;
      const lane = [0, 0, 0, 0]; let ok = true;
      for (let i = 0; i < 4; i++) if (i !== ax) {
        const ra = this._reach(a.h[i]), rb = this._reach(b.h[i]), lo = Math.max(a.c[i] - ra, b.c[i] - rb), hi = Math.min(a.c[i] + ra, b.c[i] + rb);
        lane[i] = Math.round((lo + hi) / 2); if (lo > hi) { ok = false; break; }
      }
      if (ok) cand.push({ a, b, axis: ax, lane, gap });
    }
    cand.sort((p, q) => p.gap - q.gap);
    let left = Math.min(2 + this.depth, 10);
    for (const l of cand) {
      if (!left || l.a.links.length > (l.a.huge ? 7 : 4) || l.b.links.length > (l.b.huge ? 7 : 4) || l.a.links.includes(l.b)) continue;
      const la = this._lane(l.a, l.axis), lb = this._lane(l.b, l.axis), ln = la || lb; // 已有通路就沿用它的位置，对不上就不连
      if (la && lb && la.some((v, i) => v !== lb[i])) continue;
      if (ln) { if (ln.some((v, i) => i !== l.axis && (Math.abs(v - l.a.c[i]) > this._reach(l.a.h[i]) || Math.abs(v - l.b.c[i]) > this._reach(l.b.h[i])))) continue; l.lane = ln.slice(); }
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
    for (const r of this.secret ? [...this.rooms, this.secret] : this.rooms) {
      const { c, h } = r;
      this._box(c, h, (x, y, z, w) => {
        const d = [Math.abs(x - c[0]) / (h[0] + .5), Math.abs(y - c[1]) / (h[1] + .5), Math.abs(z - c[2]) / (h[2] + .5), Math.abs(w - c[3]) / (h[3] + .5)];
        if (r.shape === 'ball' && d[0] ** 2 + d[1] ** 2 + d[2] ** 2 + d[3] ** 2 > 1.25) return;
        if (r.shape === 'cross' && d.filter(v => v > 0.6).length > 2) return;
        if (r.shape === 'cave' && (r.huge ? Math.max(...d) ** 4 * .75 : (d[0] ** 2 + d[1] ** 2 + d[2] ** 2 + d[3] ** 2) * .55) + this._noise(x, y, z, w) * .75 > 1) return; // 凹凸不平的洞壁
        C[cellIdx(x, y, z, w)] = T_OPEN;
      });
      if (r === this.core) this._arena(r); else if (r.theme) this._theme(r); else if (r !== this.start && r !== this.secret) this._furnish(r);
    }
    for (const l of this.secret ? [...this.links, this.secret.link] : this.links) { // 直走廊，横截面 3×3×3
      const c = l.lane.slice(), h = [1, 1, 1, 1]; h[l.axis] = 0;
      const end = r => { if (!r.theme) return r.c[l.axis]; const o = r === l.a ? l.b : l.a, g = Math.sign(o.c[l.axis] - r.c[l.axis]); return r.c[l.axis] + g * (l.axis === 3 ? -r.h[3] : r.h[l.axis] - 1); }; // 主题房间只清空门口两格，不破坏里面的布置；第四轴方向要全程畅通，否则滚轮滚不过去
      const ea = end(l.a), eb = end(l.b);
      for (let k = Math.min(ea, eb); k <= Math.max(ea, eb); k++) { c[l.axis] = k; this._box(c, h, (x, y, z, w) => { C[cellIdx(x, y, z, w)] = T_OPEN; }); }
      for (const r of [l.a, l.b]) if (!r.theme && (r.huge || r.boss || r.shape === 'cave')) { // 从通路口到房间中心保证有一条净空的路
        const p = l.lane.slice(); p[l.axis] = r.c[l.axis];
        for (let i = 0; i < 4; i++) for (;;) { this._box(p, [1, 1, 1, 1], (x, y, z, w) => { if ([x, y, z, w].every((v, k) => Math.abs(v - r.c[k]) <= r.h[k])) C[cellIdx(x, y, z, w)] = T_OPEN; }); if (p[i] === r.c[i]) break; p[i] += Math.sign(r.c[i] - p[i]); }
      }
      const lo = l.a.c[l.axis] < l.b.c[l.axis] ? l.a : l.b, hi = lo === l.a ? l.b : l.a, p = lo.c[l.axis] + lo.h[l.axis] + 1, q = hi.c[l.axis] - hi.h[l.axis] - 1;
      l.box = { c: l.lane.map((v, i) => i === l.axis ? (p + q) / 2 : v), h: l.lane.map((v, i) => i === l.axis ? (q - p) / 2 : 1) };
      l.pa = l.lane.map((v, i) => (i === l.axis ? l.axis === 3 ? l.a.c[3] : ea : v) + .5);
      l.pb = l.lane.map((v, i) => (i === l.axis ? l.axis === 3 ? l.b.c[3] : eb : v) + .5);
    }
    // 出生点周围保证净空
    this._box(this.start.c, [1, 1, 1, 1], (x, y, z, w) => { C[cellIdx(x, y, z, w)] = T_OPEN; });
    this._seal();
  }
  // 平滑的 4D 值噪声，约 0..1
  _noise(x, y, z, w) {
    const p = [x, y, z, w].map(v => v / 2.6 + 50), b = p.map(Math.floor), f = p.map((v, i) => { const t = v - b[i]; return t * t * (3 - 2 * t); }); let s = 0;
    for (let m = 0; m < 16; m++) { let k = 1, n = this.seed * 131 + this.depth * 17; for (let i = 0; i < 4; i++) { const o = m >> i & 1; k *= o ? f[i] : 1 - f[i]; n = Math.imul(n ^ (b[i] + o), 0x45d9f3b + i * 2); n ^= n >>> 15; } s += k * ((n >>> 0) % 1024) / 1023; }
    return s;
  }
  // 室内布置；通路和房间中心事后会重新挖通，所以这里只管造型
  _furnish(r) {
    const { c, h, style: s, huge } = r, C = this.cells, ri = (a, b) => this.ri(a, b);
    const put = (x, y, z, w, t) => { const i = cellIdx(x, y, z, w); if (C[i] === T_OPEN) C[i] = t; };
    const each = fn => this._box(c, h, (x, y, z, w) => { const t = fn(x - c[0], y - c[1], z - c[2], w - c[3]); if (t) put(x, y, z, w, t); });
    const mod = (v, m) => (v % m + m) % m, tall = -h[1]; // y 向下为地面
    if (s === S_ROCK) { // 石柱、从顶和底长出来的晶体
      if (huge) each((x, y, z, w) => { const n = this._noise((x + c[0]) * .8, 7, (z + c[2]) * .8, (w + c[3]) * .8); return n > .7 ? T_WALL : 0; });
      const k = huge ? 26 : 7;
      for (let i = 0; i < k; i++) { const p = c.map((v, a) => v + ri(-h[a] + 1, h[a] - 1)), dir = this.rng() < .7 ? -1 : 1; let y = p[1]; while (C[cellIdx(p[0], y + dir, p[2], p[3])] === T_OPEN) y += dir; for (let q = 0, n = ri(1, huge ? 4 : 2); q < n; q++) put(p[0], y - dir * q, p[2], p[3], T_PROP); }
    } else if (s === S_SERVER) { // 一排排机柜，上方留空
      const u = ri(0, 1) * 2, v = 2 - u, top = huge ? Math.ceil(h[1] * .3) : 0;
      each((...d) => mod(d[u], 4) === 2 && Math.abs(d[v]) < h[v] - (huge ? 1 : 0) && d[1] <= top && (!huge || mod(d[v], 6) > 0) && (mod(d[3], 4) !== 2 || !huge) ? T_PROP : 0);
    } else if (s === S_PIPE) { // 纵横交错的管道；超大房间中央有主反应柱
      if (huge) each((x, y, z, w) => Math.max(Math.abs(x), Math.abs(z)) === 3 && Math.abs(x) + Math.abs(z) < 6 && Math.abs(w) < h[3] - 1 ? T_WALL : 0);
      for (let i = 0, n = huge ? 22 : 6; i < n; i++) { const a = ri(0, 3), p = c.map((v, b) => v + ri(-h[b], h[b])); for (let k = -h[a]; k <= h[a]; k++) { p[a] = c[a] + k; put(...p, T_PROP); } }
    } else if (s === S_CONC) { // 台阶与箱堆；超大房间里是高低错落的掩体
      const m = huge ? 3 : 2; each((x, y, z, w) => { const e = Math.max(Math.abs(x) - h[0], Math.abs(z) - h[2]) + m; return e > 0 && y - tall < e ? T_WALL : 0; });
      for (let i = 0, n = huge ? 13 : 3; i < n; i++) {
        const p = c.map((v, b) => v + ri(-h[b] + 1, h[b] - 1)), b = huge ? [ri(1, 2), ri(1, h[1]), ri(1, 2), ri(0, 2)] : [1, 1, 0, 0], t = this.rng() < .5 ? T_WALL : T_PROP;
        for (let x = 0; x <= b[0]; x++) for (let y = 0; y <= b[1]; y++) for (let z = 0; z <= b[2]; z++) for (let w = 0; w <= b[3]; w++) { const q = [p[0] + x, c[1] + tall + y, p[2] + z, p[3] + w]; if (q.every((v, k) => Math.abs(v - c[k]) <= h[k])) put(...q, t); }
      }
    } else if (s === S_HEX) { // 悬浮的发光方块，对称排列
      const o = c.map(() => ri(1, 2)); each((x, y, z, w) => Math.abs(x) === o[0] && Math.abs(y) === o[1] && Math.abs(z) === 2 && Math.abs(w) <= 1 ? T_PROP : 0);
    } else if (huge) { // 机库：成排巨柱 + 半空的走道
      each((x, y, z, w) => mod(x + 1, 7) < 2 && mod(z + 1, 7) < 2 && Math.abs(x) + Math.abs(z) > 3 ? T_TRIM : y === ((h[1] / 3) | 0) && (mod(x + 1, 7) < 2) !== (mod(z + 1, 7) < 2) && Math.abs(w) < 3 ? T_PROP : 0);
    } else { // 对称的 4D 立柱，柱体沿 free 轴贯通
      const free = ri(0, 3);
      for (let m = 0; m < 16; m++) { if (m >> free & 1 || (m + r.id) % 3 === 0) continue; const p = c.map((v, i) => v + (m >> i & 1 ? 2 : -2)); for (let k = -h[free]; k <= h[free]; k++) { p[free] = c[free] + k; put(...p, T_TRIM); } }
    }
  }
  // 主题房间：坐标 (x, y, z, w) 相对房间中心，按 r.rot 转到世界
  _theme(r) {
    const { c, rot, theme } = r, h = THEMED[theme], C = this.cells, ri = (a, b) => this.ri(a, b), at = (x, y, z, w) => { const [X, Z] = rotXZ(x, z, rot); return cellIdx(c[0] + X, c[1] + y, c[2] + Z, c[3] + w); };
    const put = (x, y, z, w, t) => { if (Math.abs(x) > h[0] || Math.abs(y) > h[1] || Math.abs(z) > h[2] || Math.abs(w) > h[3]) return; const i = at(x, y, z, w); if (C[i] === T_OPEN) C[i] = t; };
    const set = (name, x, y, z, w, dir = 0) => { for (const q of FURNITURE[name][(dir + rot) & 3]) { const [X, Z] = rotXZ(q.d[0], q.d[2], (4 - rot) & 3); put(x + X, y + q.d[1], z + Z, w, q.t); } };
    const layers = (a, b, fn) => { for (let w = a; w <= b; w++) fn(w); }, floor = -h[1], pick = l => l[ri(0, l.length - 1)];
    if (theme === S_MEET) { // 长桌、两侧椅子、最前面的黑板与讲台
      for (let z = -4; z <= 7; z++) for (let x = -1; x <= 1; x++) { const n = x === 0 && (z + 4) % 4 === 1 ? 'tableLeg' : x && this.rng() < .4 ? pick(['laptop', 'paper', 'paper']) : 'table'; layers(-3, 3, w => set(n, x, floor, z, w, x < 0 ? 3 : x > 0 ? 1 : 0)); }
      for (let z = -4; z <= 7; z++) for (const s of [-1, 1]) { const gone = ri(-9, 3); layers(-3, 3, w => { if (w !== gone) set('chair', s * 2, floor, z, w, s < 0 ? 3 : 1); }); } // 沿第四轴挪一格，会有几把椅子不见
      layers(-3, 3, w => { set('chair', 0, floor, 8, w, 2); set('podium', 3, floor, -7, w); for (let x = -3; x <= 3; x++) for (let y = -1; y <= 1; y++) set('board', x, y, -9, w); });
    } else if (theme === S_PARK) { // 两排车位、柱子、天花板下的管道
      for (let k = 0; k < 6; k++) for (const s of [-1, 1]) for (const [a, b] of [[-3, -1], [0, 3]]) if (this.rng() < .62) layers(a, b, w => set('car', s > 0 ? 6 : -6, floor, -9 + 3 * k + (s > 0 ? 0 : 1), w, s > 0 ? 1 : 3));
      layers(-3, 3, w => { for (const z of [-7, -1, 5]) for (const x of [-3, 3]) for (let y = -2; y <= 2; y++) put(x, y, z, w, T_WALL); for (let z = -9; z <= 9; z++) for (const x of [-7, 7]) put(x, 2, z, w, T_PROP); });
    } else if (theme === S_STAIR) { // 折返楼梯：每段升 5 格，两头是平台，中间留一条可以直上直下的竖井
      for (let k = 0, y = floor; y <= h[1]; k++, y += 5) { const s = k % 2 ? -1 : 1;
        layers(-3, 3, w => { for (let i = 0; i < 5; i++) { set('steps', -3 * s, y + i, (i - 2) * s, w, s > 0 ? 0 : 2); set('stepsRail', -2 * s, y + i, (i - 2) * s, w, s > 0 ? 0 : 2); }
          for (let x = -3; x <= 3; x++) for (const z of [3, 4]) set('landing', x, y + 4, z * s, w); for (let x = -1; x <= 1; x++) set('rail', x, y + 5, 3 * s, w, s > 0 ? 2 : 0); }); }
    } else if (theme === S_BALC) { // 屋里 → 门洞 → 带栏杆的阳台 → 全黑的外侧
      this._box([0, 0, 0, 0], h, (x, y, z, w) => { if (z > 0 ? y === -3 && z <= 3 && Math.abs(x) <= 4 : z === 0 ? !(Math.abs(x) <= 1 && y >= -2 && y <= 1) : Math.abs(x) > 3 || Math.abs(y) > 2) put(x, y, z, w, T_WALL); });
      layers(-3, 3, w => { for (let x = -3; x <= 3; x++) set('rail', x, -2, 3, w); for (const z of [1, 2]) { set('rail', -4, -2, z, w, 1); set('rail', 4, -2, z, w, 3); } set('railCorner', 4, -2, 3, w, 0); set('railCorner', -4, -2, 3, w, 1);
        set('chair', -3, -2, 1, w, 0); set('bed', 3, -2, 1, w); set('table', -3, -2, -4, w); set('laptop', -3, -2, -5, w, 1); set('chair', -2, -2, -5, w, 1); set('bed', 3, -2, -7, w); set('bed', 3, -2, -1, w); });
    } else if (theme === S_LIB) { // 一排排书架，中间是阅读桌
      layers(-3, 3, w => { for (const z of [-6, -4, 4, 6]) for (let x = -5; x <= 5; x++) for (let y = -3; y <= 0; y++) if (Math.abs(x) > 1 || Math.abs(z) === 6 && y < 0) put(x, y, z, w, T_PROP);
        for (const x of [-3, -2, 2, 3]) for (const s of [-1, 1]) { set(x % 2 ? 'desk' : 'paper', x, floor, 0, w); set('chair', x, floor, s, w, s > 0 ? 2 : 0); } });
    } else { // 温室：花圃、几棵树、顶上垂下来的藤蔓
      const trees = [[-3, -4], [3, -1], [-3, 2], [3, 5]].filter(() => this.rng() < .85);
      layers(-3, 3, w => { for (const [x, z] of trees) { const top = 0; for (let y = floor + 1; y < top; y++) set('trunk', x, y, z, w); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let y = 0; y <= 1; y++) if (Math.abs(a) + Math.abs(b) + y + (Math.abs(w) > 2 ? 1 : 0) < 3) put(x + a, top + y, z + b, w, T_PROP); }
        for (let z = -6; z <= 6; z++) for (const s of [-1, 1]) { if (z % 4 !== 0 || trees.some(t => t[1] === z)) for (const x of [3, 4]) set('bed', s * x, floor, z, w, (z + x & 3)); } });
      for (let i = 0; i < 16; i++) { const x = ri(-4, 4), z = ri(-6, 6), n = ri(1, 3), a = ri(-3, 2); layers(a, a + 1, w => { for (let y = 0; y < n; y++) set('vine', x, h[1] - y, z, w, i & 3); }); }
    }
  }
  // 反应堆竞技场：上下阶梯祭坛 + 能量柱、环形断墙、四角塔楼与横梁、靠墙的环形走道。
  // 断墙的缺口随第四轴轮换方向，所以沿 ANA / KATA 挪一格，掩体就换了样
  _arena(r) {
    const { c, h } = r, C = this.cells, ry = Math.round(h[1] * .45), T = h[0] - 3, Q = h[2] - 3, ring = Math.min(h[0], h[2]) - 4;
    this._box(c, h, (X, Y, Z, W) => {
      const x = X - c[0], y = Y - c[1], z = Z - c[2], w = W - c[3], ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z), m = Math.max(ax, az), i = cellIdx(X, Y, Z, W); let t = 0;
      if (Math.max(m, ay, Math.abs(w)) <= 3 && m + ay < 6) return; // 反应堆四周净空
      const step = h[1] - ay; // 离地面 / 天花板几层
      if (m <= 4 - step && step < 3) t = T_WALL; // 阶梯祭坛（上下各一座）
      else if (m <= 1 && ax + az < 2) t = T_PROP; // 从祭坛通向反应堆的能量柱
      else if (Math.abs(ax - T) <= 1 && Math.abs(az - Q) <= 1 && !(ax === T && az === Q && Math.abs(w) < 2)) t = Math.abs(ax - T) + Math.abs(az - Q) === 2 && ay % 3 === 1 ? 0 : ay % 3 === 0 && Math.abs(ax - T) + Math.abs(az - Q) === 1 ? T_PROP : T_WALL; // 四角塔楼，中空
      else if (y === ry && (ax === T || az === Q) && m > 3) t = T_PROP; // 塔楼之间的横梁走道
      else if (y === -ry && (ax === h[0] || az === h[2]) && (ax + az + Math.abs(w)) % 6 > 0) t = T_PROP; // 靠墙的环形窄台
      else if (m === ring && ay < h[1] - 1 && ay > 0) { // 环形断墙，缺口随 w 换位
        const k = ax === ring ? z : x, open = ((w % 2) + 2) % 2 ? Math.abs(k) < 2 || Math.abs(k) === ring : Math.abs(k) > 1 && Math.abs(k) < ring; if (!open && y < 2) t = y === 1 ? T_PROP : T_WALL;
      }
      if (t && C[i] === T_OPEN) C[i] = t;
    });
  }
  // 从起点走不到的空腔全部填实
  _seal() {
    const C = this.cells, seen = new Uint8Array(N4), q = [this.idxOf(this.start.c)]; seen[q[0]] = 1;
    for (let k = 0; k < q.length; k++) for (const s of STRIDE) for (const j of [q[k] + s, q[k] - s]) if (C[j] === T_OPEN && !seen[j]) { seen[j] = 1; q.push(j); }
    for (let i = 0; i < N4; i++) if (C[i] === T_OPEN && !seen[i]) C[i] = T_WALL;
  }
  roomAt(p) {
    const has = r => p.every((v, i) => v >= r.c[i] - r.h[i] - .01 && v <= r.c[i] + r.h[i] + 1.01);
    return this.rooms.find(has) || (this.secret && has(this.secret) ? this.secret : null);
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
        if (C[j] === T_OPEN || C[j] === T_LAMP || C[j] === T_TRIM || C[j] === T_PROP || C[j] === T_VOID || C[j] >= 16) continue;
        if (room && room.theme) { C[j] = this._themeWall(room, q, a, s); continue; }
        let k = 0;
        for (let b = 0; b < 4; b++) if (b !== a) k += ((q[b] - (room ? room.c[b] : 0)) % 3 + 3) % 3 === 0 ? 1 : 0;
        const st = room ? room.style : S_HULL, m = b => ((q[b] - room.c[b]) % 3 + 3) % 3 === 0, B = [0, 1, 2, 3].filter(b => b !== a);
        if (room && (st === S_ROCK || st === S_SERVER || st === S_CONC || st === S_HEX)) { // 各风格自己的灯：零星晶簇 / 长灯带 / 稀疏方灯 / 密集圆灯
          const rnd = (Math.imul(j, 0x9E3779B1) >>> 8) % 100;
          const on = st === S_ROCK ? rnd < 5 : st === S_SERVER ? m(B[1]) && m(B[2]) && rnd < 80 : st === S_CONC ? k === 3 && rnd < 55 : k === 3;
          C[j] = on ? T_LAMP : k === 0 && st === S_CONC ? T_TRIM : T_WALL;
        } else if (room) C[j] = k === 3 && (q[a] * 7 + q[(a + 1) % 4] * 3 + q[(a + 2) % 4] * 5) % 2 === 0 ? T_LAMP : room === this.core ? T_CORE : k === 0 ? T_TRIM : T_WALL;
        else C[j] = k === 3 ? T_LAMP : T_TUNNEL;
      }
    }
  }
  // 主题房间的墙：灯只装在天花板上；阳台外侧的边界是纯黑的虚空
  _themeWall(r, q, a, s) {
    const d = q.map((v, i) => v - r.c[i]), [x, z] = rotXZ(d[0], d[2], (4 - r.rot) & 3), y = d[1], up = a === 1 && s > 0, m = (v, k) => (v % k + k) % k;
    if (r.theme === S_BALC) return z > 0 && Math.abs(d[a] + s) > r.h[a] ? T_VOID : up && y === 2 && x === 0 && m(z, 3) === 2 || z === 1 && y === 2 && Math.abs(x) === 3 && a !== 1 && a !== 3 ? T_LAMP : T_WALL;
    if (!up || y !== r.h[1]) return r.theme === S_STAIR && a !== 1 && a !== 3 && m(y, 5) === 0 && Math.abs(z) === 4 && x === 0 ? T_LAMP : T_WALL;
    return (r.theme === S_MEET ? Math.abs(x) === 2 && m(z, 4) < 3 : r.theme === S_PARK ? (x === 0 || Math.abs(x) === 5) && m(z, 3) < 2 : r.theme === S_LIB ? m(x, 3) === 0 && m(z, 5) === 0 : m(x, 3) === 0 && m(z, 2) === 0) ? T_LAMP : T_WALL;
  }
  // 漫反射光照：在开放单元上做几十次 4D 扩散迭代
  _light() {
    const C = this.cells, open = []; for (let i = 0; i < N4; i++) if (C[i] === T_OPEN || C[i] >= 16) open.push(i); // 家具所在的格子也要有光
    const n = open.length, id = new Int32Array(N4).fill(-1);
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
      const c = this.neon(room).map(v => .34 + v * .52);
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
  raycast(p, dir, max, whole) { // whole = 家具当成整格实心（寻路用：线能穿过的缝，船未必过得去）
    const c = p.map(Math.floor), st = [0, 0, 0, 0], inv = [0, 0, 0, 0], side = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      st[i] = dir[i] < 0 ? -1 : 1;
      inv[i] = Math.abs(dir[i]) < 1e-9 ? 1e9 : 1 / Math.abs(dir[i]);
      side[i] = (st[i] > 0 ? c[i] + 1 - p[i] : p[i] - c[i]) * inv[i];
    }
    const fine = (t0, t1) => { // 当前格是家具：逐个盒子求交
      const F = c.every(v => v >= 0 && v < N) && FURN[this.cells[cellIdx(c[0], c[1], c[2], c[3])]]; if (!F) return -1; let best = t1 + 1e-6, hit = -1;
      for (const b of F) { let lo = t0, hi = best; for (let i = 0; i < 3 && lo <= hi; i++) { const o = p[i] - c[i]; if (Math.abs(dir[i]) < 1e-9) { if (o < b[i] || o > b[i + 3]) lo = 1e9; continue; } const u = (b[i] - o) / dir[i], v = (b[i + 3] - o) / dir[i]; lo = Math.max(lo, Math.min(u, v)); hi = Math.min(hi, Math.max(u, v)); } if (lo <= hi) { best = lo; hit = lo; } }
      return hit;
    };
    if (!whole) { const f = fine(0, Math.min(...side)); if (f >= 0) return Math.min(f, max); }
    for (let k = 0; k < 400; k++) {
      let a = 0;
      for (let i = 1; i < 4; i++) if (side[i] < side[a]) a = i;
      const t = side[a];
      if (t >= max) return max;
      side[a] += inv[a]; c[a] += st[a];
      if (this.solid(c[0], c[1], c[2], c[3])) { const cell = cellIdx(c[0], c[1], c[2], c[3]); if (whole || !(this.cells[cell] >= 16)) return t; const f = fine(t, Math.min(...side)); if (f >= 0) return Math.min(f, max); }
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
        for (const b of (x >= 0 && y >= 0 && z >= 0 && w >= 0 && x < N && y < N && z < N && w < N && HULL[this.cells[cellIdx(x, y, z, w)]]) || WHOLE) {
        const d = [p[0] - clamp(p[0], x + b[0], x + b[3]), p[1] - clamp(p[1], y + b[1], y + b[4]), p[2] - clamp(p[2], z + b[2], z + b[5]), p[3] - clamp(p[3], w, w + 1)];
        const l = V.len(d);
        if (l < 1e-9 && b !== WHOLE[0]) { // 船心已经在家具里：从最近的面推出去
          const o = [x, y, z]; let m = 9, a = 1, s = 1; for (let i = 0; i < 3; i++) for (const g of [-1, 1]) { const e = g > 0 ? o[i] + b[i + 3] - p[i] : p[i] - o[i] - b[i], j = i === 0 ? x + g : x, k = i === 1 ? y + g : y, q = i === 2 ? z + g : z; if (e < m && !(this.solid(j, k, q, w) && (g > 0 ? b[i + 3] > .9 : b[i] < .1))) { m = e; a = i; s = g; } }
          p[a] += s * (m + r + 1e-5); any = hit = true; if (v && v[a] * s < 0) v[a] = 0; continue;
        }
        if (l >= r || l < 1e-9) continue;
        any = hit = true;
        for (let i = 0; i < 4; i++) p[i] += d[i] / l * (r - l + 1e-5);
        if (v) { const vn = V.dot(v, d) / l; if (vn < 0) for (let i = 0; i < 4; i++) v[i] -= d[i] / l * vn; }
        }
      }
      if (!any) break;
    }
    return hit;
  }
  // 从 target 出发的 BFS 距离场（步数上限 max）
  flow(field, target, max = 30000) {
    if (!field) field = { d: new Int16Array(N4).fill(-1), q: new Int32Array(this.open.length + 16), n: 0 };
    const { d, q } = field, C = this.cells;
    for (let i = 0; i < field.n; i++) d[q[i]] = -1;
    let head = 0, tail = 0;
    const s = this.idxOf(target);
    if (C[s] === T_OPEN || C[s] >= 16) { q[tail++] = s; d[s] = 0; if (C[s] >= 16) { head = 1; for (const j of this._ways(s)) if (C[j] === T_OPEN) { d[j] = 1; q[tail++] = j; } } }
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
  // 从家具所在的格子出发时，哪些邻格真的过得去（比如栏杆只挡住一侧）；全都过不去就不限制
  _ways(i) {
    const all = [], ok = [], h = HULL[this.cells[i]][0];
    for (let a = 0; a < 4; a++) for (const s of [-1, 1]) { const j = i + s * STRIDE[a]; all.push(j); if (a === 3 || !([0, 1, 2].every(b => b === a || h[b] < .5 && h[b + 3] > .5) && (s > 0 ? h[a + 3] > .5 : h[a] < .5))) ok.push(j); }
    return ok.length > 2 ? ok : all; // 只剩沿第四轴的两个方向 = 船心在外壳里，不限制
  }
  // 沿距离场下降一步
  next(field, i) {
    const d = field.d; let best = d[i] < 0 && this.cells[i] >= 16 ? 1e9 : d[i], bi = -1; // 悬在家具那一格里时，从旁边最近的空格继续
    if (best < 0) return -1;
    for (const j of this.cells[i] >= 16 ? this._ways(i) : [i + 1, i - 1, i + N, i - N, i + N2, i - N2, i + N3, i - N3]) if (d[j] >= 0 && d[j] < best) { best = d[j]; bi = j; }
    return bi;
  }
  // 房间内的随机净空点（3⁴ 邻域内全空则更好）
  spot(room, clear = 1, minStart = 0) {
    for (let t = 0; t < 400; t++) {
      const m = t < 300 ? clear : 0;
      const p = room.c.map((v, i) => this.ri(v - room.h[i] + m, v + room.h[i] - m) + .5);
      if (this.solid(...p) || (minStart && V.dist(p, room.c.map(v => v + .5)) < minStart)) continue;
      let ok = true;
      if (m) for (let a = 0; a < 4 && ok; a++) for (const s of [-1, 1]) { const q = p.slice(); q[a] += s; if (this.solid(...q)) { ok = false; break; } }
      if (ok) return p;
    }
    return room.c.map(v => v + .5);
  }
}
