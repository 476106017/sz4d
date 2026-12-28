// node test/run.js —— 数学/关卡/模型校验 + 机器人通关模拟
const fs = require('fs'), path = require('path'), assert = require('assert');
const src = ['math4', 'furniture', 'level', 'models', 'weapons', 'game'].map(f => fs.readFileSync(path.join(__dirname, '../src', f + '.js'), 'utf8').replace("'use strict';", '')).join('\n');
const { V, Frame, Level, Poly, Models, sliceModel, Game, N, WEAPONS, MAXLV, MISSIONS, STRIDE, rotXZ, cellIdx, S_BALC, S_MEET, T_VOID, VOID } = new Function(src + '\nreturn {V,Frame,Level,Poly,Models,sliceModel,Game,N,WEAPONS,MAXLV,MISSIONS,STRIDE,rotXZ,cellIdx,S_BALC,S_MEET,T_VOID,VOID}')();

function unit() {
{ // 旋转
  assert.deepStrictEqual(V.cross([1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]).map(x => x + 0), [0, 0, 0, 1]);
  const f = Frame.identity(), ks = ['R', 'U', 'F', 'A'];
  for (let i = 0; i < 3000; i++) { const a = Math.floor(Math.random() * 4), b = (a + 1 + Math.floor(Math.random() * 3)) % 4; Frame.turn(f, ks[a], ks[b], Math.random() - .5); const A = f.A; Frame.ortho(f); assert(V.dist(A, f.A) < 1e-6, '手性翻转'); }
  for (const a of ks) for (const b of ks) assert(Math.abs(V.dot(f[a], f[b]) - (a === b)) < 1e-9);
  const s = Frame.snapped(f); for (const k of ks) assert.strictEqual(s[k].filter(x => x).length, 1);
  console.log('✓ 旋转');
}
{ // 多胞体：胞数、棱数，以及切片体积积分 = 4D 超体积（验证剖分无缝）
  const want = { cell5: [5, 10], cell8: [8, 32], cell16: [16, 24], cell24: [24, 96], cell600: [600, 720] };
  for (const k in want) assert.deepStrictEqual([Poly[k].cells.length, Poly[k].e.length], want[k], k);
  const vol = { cell8: 1, cell16: 2 / 3, cell24: 2, cell600: 50 * Math.SQRT2 / ((1 + 5 ** .5) / 2) ** 4 * 0 + 3.8627 };
  const buf = new Float32Array(400000), { f } = { f: Frame.identity() };
  Frame.turn(f, 'R', 'A', .7); Frame.turn(f, 'F', 'A', .4); Frame.turn(f, 'U', 'R', .3);
  for (const k in vol) {
    const P = Poly[k], m = { nv: P.v.length, v: Float32Array.from(P.v.flat()), rad: 2, t: Uint16Array.from(P.cells.flat(2)), n: [], c: new Float32Array(P.cells.flat().length * 4), e: [] };
    for (const t of P.cells.flat()) { const [a, b, c, d] = t.map(i => P.v[i]); let n = V.norm(V.cross(V.sub(b, a), V.sub(c, a), V.sub(d, a))); if (V.dot(n, a) < 0) n = V.mul(n, -1); m.n.push(...n); }
    let sum = 0; const h = .01;
    for (let w = -1.2 + h / 2; w < 1.2; w += h) {
      const o = sliceModel(m, [0, 0, 0, 0], f, 1, { p: V.mul([0, 0, 0, 1], w), f: Frame.identity() }, [1, 1, 1], 0, buf, 0);
      for (let i = 0; i < o; i += 30) { // 散度定理：体积 = Σ 面积·(p·n)/3
        const p = j => [buf[i + j * 10], buf[i + j * 10 + 1], buf[i + j * 10 + 2]], [a, b, c] = [p(0), p(1), p(2)], u = b.map((x, q) => x - a[q]), v = c.map((x, q) => x - a[q]);
        const ar = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
        sum += h * ar * (a[0] * buf[i + 3] + a[1] * buf[i + 4] + a[2] * buf[i + 5]) / 3;
      }
    }
    assert(Math.abs(sum - vol[k]) < .02 * vol[k], `${k} 超体积 ${sum} ≠ ${vol[k]}`);
  }
  console.log('✓ 多胞体切片（超体积吻合）');
}
{ // 关卡
  let ms = 0, wl = 0, tl = 0, rooms = 0, forks = 0, loops = 0, hops = 0, huge = 0, clashN = 0, bossN = 0, bossV = 0; const styles = [];
  for (let s = 1; s <= 24; s++) {
    const t = Date.now(), depth = 1 + s % 5, L = new Level(s, depth); ms += Date.now() - t;
    assert(L.rooms.length >= 11, '房间太少 ' + L.rooms.length); assert(L.anchorRooms.length);
    assert(L.start.links.length >= 3, '起点岔路太少'); assert(L.core.hops >= 2, '反应堆离起点太近');
    rooms += L.rooms.length; forks += L.rooms.filter(r => r.links.length >= 3).length; loops += L.links.filter(l => l.loop).length; hops += L.core.hops;
    const f = L.flow(null, L.start.c.map(v => v + .5));
    for (const r of L.rooms) assert(f.d[L.idxOf(r.c.map(v => v + .5))] >= 0 || L.solidAt(r.c.map(v => v + .5)), '房间不可达');
    assert(L.links.some(l => l.axis === 3), '没有 ana 走廊'); wl += L.links.filter(l => l.axis === 3).length; tl += L.links.length;
    for (const l of L.links) for (const e of [l.pa, l.pb]) assert(f.d[L.idxOf(e)] >= 0, '通路口被堵住');
    assert(L.rooms.every(r => !L.solidAt(r.c.map(v => v + .5)))); huge += L.rooms.filter(r => r.huge).length; if (L.core.boss) { bossN++; bossV += L.core.h[0] * 2 + 1; assert(L.core.links.length === 1); } { const [x, y, z, w] = L.core.c; for (const d of [-2, 2]) assert(!L.solid(x + d, y, z, w) && !L.solid(x, y + d, z, w) && !L.solid(x, y, z + d, w) && !L.solid(x, y, z, w + d), '反应堆被围死'); } for (const r of L.rooms) styles[r.style] = (styles[r.style] || 0) + 1; clashN += L.links.filter(l => l.a.style === l.b.style).length;
    for (const i of L.open) { const p = L.centerOf(i); assert(p.every(v => v > 1 && v < N - 1), '挖穿边界'); }
  }
  assert(huge >= 24, '超大房间太少 ' + huge); assert(styles.length === 13 && Math.min(...styles.slice(0, 6)) >= 40 && styles.slice(6).every(v => v === 24), '风格不均 ' + styles);
  assert(bossN === 24, '反应堆竞技场没放下 ' + bossN); console.log(`  反应堆竞技场平均宽 ${(bossV / 24).toFixed(1)}`);
  console.log(`  超大房间平均 ${(huge / 24).toFixed(1)} 个，风格分布 ${styles}，相邻同风格 ${clashN} 处`);
  { // 家具：射线、碰撞、点是否在内三者一致；阳台外侧能飞出去，边界是虚空；栏杆挡得住但翻得过
    const L = new Level(3, 1), near = L.open.filter(i => STRIDE.some(s => L.cells[i + s] >= 16 || L.cells[i - s] >= 16)); let hit = 0, thru = 0, graze = 0; assert(near.length > 500);
    for (let k = 0; k < 4000; k++) {
      const p = L.centerOf(near[k * 7919 % near.length]).map(v => v + Math.random() * .8 - .4), d = V.rand(), t = L.raycast(p, d, 6); let u = 0; while (u < 6 && !L.solidAt(V.mad(p, d, u))) u += .004;
      assert(t <= u + 1e-6, `射线穿过了家具 ${t} ${u}`); if (u - t > .02) { let any = false; for (let e = -.003; e <= .003; e += .0005) any = any || L.solidAt(V.mad(p, d, t + e)); if (!any) graze++; }
      const _ = 0; if (t < 3 && L.cells[L.idxOf(V.mad(p, d, t + 1e-4))] >= 16) hit++; else thru++; const q = L.centerOf(near[k * 7919 % near.length]); for (let n = 0; n < 30; n++) { for (let i = 0; i < 4; i++) q[i] += d[i] * .11; L.collide(q, .4, d); assert(!L.solidAt(q), '飞进了家具里'); }
    }
    assert(graze < 12, '射线打中了空气 ' + graze); // 擦着棱角的极少数除外
    assert(hit > 300 && thru > 300, `${hit} ${thru}`);
    for (let s = 1; s <= 6; s++) { const L = new Level(s, s), b = L.rooms.find(r => r.theme === S_BALC), at = (x, y, z) => { const [X, Z] = rotXZ(x, z, b.rot); return [b.c[0] + X, b.c[1] + y, b.c[2] + Z, b.c[3]]; }; assert(L.flow(null, L.start.c.map(v => v + .5)).d[cellIdx(...at(5, 4, 6))] > 0, '飞不到阳台外面'); for (const p of [at(0, 0, 8), at(7, 0, 5), at(0, 6, 5), at(0, -6, 5)]) assert.strictEqual(L.cells[cellIdx(...p)], T_VOID); assert(L.cells[cellIdx(...at(0, -2, 3))] >= 16 && !L.solid(...at(0, -1, 3))); assert(b.links.length === 1); }
    for (let s = 1; s <= 12; s++) { const L = new Level(s, 1 + s % 6), m = L.rooms.find(r => r.theme === S_MEET), n = L.cells.reduce((a, v) => a + (v >= 16), 0); assert(m && n > 1500 && L.rooms.length < 24); let miss = 0; for (let x = -3; x <= 3; x++) { const [X, Z] = rotXZ(x, -9, m.rot); if (L.cells[cellIdx(m.c[0] + X, m.c[1], m.c[2] + Z, m.c[3])] < 16) miss++; } assert(miss <= 3, '黑板缺了 ' + miss); }
    console.log(`✓ 主题房间与家具（射线打中家具 ${hit} 次）`);
  }
  { // 阳台外的无限黑暗：能一直飞、什么都碰不到、敌人看不见；能飞回来，也能回城
    for (let seed = 1; seed <= 6; seed++) {
      const g = new Game(seed), L = g.level, b = L.balcony; assert(b, '没有阳台'); g.god = true; g.pickups = []; const [fx, fz] = rotXZ(0, 1, b.rot), F = [fx, 0, fz, 0];
      const start = () => { g.p.pos = [b.c[0] + .5 + fx * 4, b.c[1] + 1.5, b.c[2] + .5 + fz * 4, b.c[3] + .5]; g.p.vel = [0, 0, 0, 0]; g.p.f = { R: [fz, 0, -fx, 0], U: [0, 1, 0, 0], F: F.slice(), A: [0, 0, 0, 1] }; assert(!L.solidAt(g.p.pos)); };
      const run = (n, move) => { for (let i = 0; i < n; i++) { g.update(1 / 60, { move }); assert(g.p.pos.every(Number.isFinite) && !L.solidAt(g.p.pos), '虚空里撞墙'); } };
      start(); assert(!g.p.out); const from = g.p.pos.slice(); run(60 * 40, [0, 0, 1, 0]); assert(g.p.out && g.p.pos[3] > VOID / 2); const gone = V.dist(L.home(g.p.pos), from); assert(gone > 150, '飞不远 ' + gone);
      assert(!g.goal && !g.guide && g.passages().length === 0 && g.exits().length === 0 && g.enemies.every(e => !e.los), '虚空里还有东西看得见你');
      assert(L.raycast(g.p.pos, F, 60) === 60 && L.raycast(g.p.pos, F.map(v => -v), 40) === 40);
      g.p.vel = [0, 0, 0, 0]; run(60 * 40, [0, 0, -1, 0]); assert(!g.p.out && g.p.pos[3] < 48 && L.roomAt(g.p.pos) === b, '飞不回阳台 ' + g.p.pos);
      start(); run(60 * 5, [0, 0, 1, 0]); assert(g.p.out); g.callHome(); run(150, [0, 0, 0, 0]); assert(!g.p.out && V.dist(g.p.pos, L.start.c.map(v => v + .5)) < .1);
      for (const [dir, k] of [[[0, 1, 0, 0], 'U'], [[fz, 0, -fx, 0], 'R']]) { start(); run(60 * 6, k === 'U' ? [0, 1, 0, 0] : [1, 0, 0, 0]); assert(g.p.out, '向' + k + '飞不出去'); g.cross(false); }
      start(); run(60 * 6, [0, 0, 0, 1]); assert(g.p.out, '沿第四轴飞不出去');
      { const at = (x, y, z) => { const [X, Z] = rotXZ(x, z, b.rot); return [b.c[0] + .5 + X, b.c[1] + .5 + y, b.c[2] + .5 + Z, b.c[3] + .5 + VOID]; }; let walls = 0; for (let x = -3; x <= 3; x++) for (let y = -2; y <= 2; y++) walls += L.solid(...at(x, y, -8));
        assert(walls >= 20, '楼的后墙是敞开的 ' + walls); assert(!L.solid(...at(0, 0, 9)) && !L.solid(...at(8, 0, 3)) && !L.solid(...at(0, 7, 3))); }
    }
    console.log('✓ 阳台外的无限虚空');
  }
  console.log(`✓ 关卡生成 平均 ${(ms / 24) | 0}ms，ana 走廊占 ${(wl / tl * 100) | 0}%；平均 ${(rooms / 24).toFixed(1)} 房间，${(forks / rooms * 100) | 0}% 是三岔以上，${(loops / 24).toFixed(1)} 条环路，反应堆深 ${(hops / 24).toFixed(1)} 步`);
  assert(forks / rooms > .3, '岔路不够多');
}
for (const id in WEAPONS) { // 单武器靶场：每把武器单独都能造成伤害，且满级明显强于 1 级
  const dps = lv => { const g = new Game(5); g.god = true; g.p.weapons = [{ id, lv, t: 0 }]; g.enemies = []; g.pickups = []; let done = 0;
    const c = g.p.pos.slice(); for (const o of [[0, 0, 3, 0], [1, 0, 3, 1.2], [-1, .5, 2.5, -1]]) { g.addEnemy('turret', V.add(c, o), g.level.start); const e = g.enemies[g.enemies.length - 1]; e.hp = e.max = 1e6; }
    g.fieldT = g.guideT = 1e9; g.goal = null; for (let i = 0; i < 1200; i++) { g.update(1 / 60, { fire: true }); } for (const e of g.enemies) done += 1e6 - e.hp; return done / 20; };
  const a = dps(1), b = dps(MAXLV); console.log(`  ${id}: ${a.toFixed(0)} → ${b.toFixed(0)} DPS（3 靶）`); assert(a > 5 && b > a * 2, id);
}
{ // 命中规则：直射武器只打准星上、且在当前切片内的敌人；虚影会被穿过去
  const fire = (id, o, hold) => { const g = new Game(5), L = g.level; g.god = true; g.p.pos = V.add(L.start.c.map(v => v + .5), [0, 0, -2, 0]); g.p.weapons = [{ id, lv: 1, t: 0 }]; g.enemies = []; g.pickups = []; g.addEnemy('turret', V.add(g.p.pos, o), L.start); const e = g.enemies[0]; e.hp = e.max = 1e6; e.cd = 1e9; e.los = true;
    let past = false; for (let i = 0; i < 180; i++) { e.cd = 1e9; g.p.vel = [0, 0, 0, 0]; g.update(1 / 60, { fire: !hold }); past = past || g.bullets.some(b => b.mine && g.local(b.pos)[2] > o[2] + .3) || g.beams.some(b => g.local(b.b)[2] > o[2] + .3); } return { dmg: 1e6 - e.hp, past }; };
  for (const id of ['pulse', 'rail', 'cannon', 'lance']) {
    assert(fire(id, [0, 0, 3, 0]).dmg > 0, id + ' 正对着却打不中');
    for (const a of [1.3, -1.3]) { const q = fire(id, [0, 0, 3, a]); assert(q.dmg === 0 && q.past, id + ' 没有穿过虚影 ' + JSON.stringify(q)); }
    assert(fire(id, [1.4, 0, 3, 0]).dmg === 0, id + ' 没瞄准也打中了');
  }
  for (const id in WEAPONS) { const q = fire(id, [0, 0, 3, 0], true); assert(q.dmg === 0 && !q.past, id + ' 没按左键就开火'); }
  console.log('✓ 虚影打不中，直射要瞄准，按住左键才开火');
}
{ // 简单模式：从任意姿态切入都回到平行切片；滚轮只沿 w 平移、撞墙即停；中键对准投影
  for (let k = 0; k < 30; k++) {
    const g = new Game(5), c = g.level.start.c.map(v => v + .5); g.god = true; g.enemies = []; g.pickups = []; g.p.weapons = [];
    for (let i = 0; i < 6; i++) Frame.turnWorld(g.p.f, g.p.f.F.slice(), k % 2 ? g.p.f.A.slice() : g.p.f.R.slice(), Math.random() * 3), Frame.turn(g.p.f, 'U', 'A', Math.random());
    g.setEasy(true); assert(Math.abs(g.p.f.A[3]) === 1 && g.p.f.F[3] === 0); const f0 = Frame.copy(g.p.f), s = g.p.f.A[3];
    g.update(1 / 60, { wheel: Math.PI / 24 }); for (let i = 0; i < 90; i++) g.update(1 / 60, {});
    assert(Math.abs((g.p.pos[3] - c[3]) * s - .5) < .02 && Math.hypot(...[0, 1, 2].map(i => g.p.pos[i] - c[i])) < 1e-6, '滚轮平移 ' + g.p.pos); assert(V.dist(g.p.f.F, f0.F) < 1e-6);
    for (let i = 0; i < 200; i++) g.update(1 / 60, { wheel: Math.PI / 24 }); assert(!g.level.solidAt(g.p.pos)); for (let i = 0; i < 90; i++) g.update(1 / 60, {}); assert(g.p.slide === 0);
    g.p.pos = c.slice(); const d = V.rand(); if (Math.hypot(d[0], d[1], d[2]) < .3) continue; g.addEnemy('turret', V.mad(c, d, 2.9), g.level.start); const e = g.enemies[0]; e.los = true; g.update(1 / 60, { lock: true }); assert(g.hard === e);
    for (let i = 0; i < 300; i++) g.update(1 / 60, {}); const l = g.local(e.pos); assert(g.p.f.F[3] === 0 && l[2] > 0 && Math.hypot(l[0], l[1]) < .15 && Math.abs(Math.abs(l[3]) - Math.abs(d[3] * 2.9)) < .05, '投影未居中 ' + l);
  }
  console.log('✓ 简单模式');
}
{ // 同一房间同一轴上的通路完全重合
  let two = 0; for (let s = 1; s <= 40; s++) for (const L = new Level(s, 1 + s % 5), R = L.rooms, i = { v: 0 }; i.v < R.length; i.v++) for (let ax = 0; ax < 4; ax++) {
    const ls = L.links.filter(l => l.axis === ax && (l.a === R[i.v] || l.b === R[i.v])); if (ls.length > 1) two++;
    assert(ls.every(l => l.lane.every((v, k) => v === ls[0].lane[k])), '通路没有对齐');
  }
  assert(two > 0); console.log(`✓ 通路对齐（${two} 组对向通路）`);
}
{ // 四维通路提示：照着提示飞进框里、朝指定方向滚滚轮，一定能到达对面房间
  let n = 0; for (let s = 1; s <= 8; s++) {
    const g = new Game(s); g.god = true; g.enemies = []; g.pickups = []; assert(!g.passages().length, '普通模式不该提示'); g.setEasy(true); if (s % 2) { Frame.turn(g.p.f, 'R', 'A', Math.PI); g.setEasy(true); assert(g.p.f.A[3] === -1); }
    for (const r of g.level.rooms) {
      g.p.pos = r.c.map(v => v + .5); const want = g.level.links.filter(l => l.axis === 3 && (l.a === r || l.b === r)).length, ways = g.passages(); assert(ways.length === want, '通路数量不符');
      for (const w of ways) {
        n++; g.enemies = []; g.pickups = []; g.p.pos = w.pos.slice(); g.p.vel = [0, 0, 0, 0]; g.p.slide = 0; let ok = false, mid = false;
        for (let i = 0; i < 900 && !ok; i++) { g.update(1 / 60, { wheel: i % 6 ? 0 : (w.up ? 1 : -1) * Math.PI / 24 }); ok = g.level.roomAt(g.p.pos) === w.to; const m = g.passages(); if (m.length && m[0].mid) { mid = true; assert(m.length === 2 && m[0].up !== m[1].up); } }
        assert(ok && mid, '照提示走不通'); g.p.pos = r.c.map(v => v + .5);
      }
    }
  }
  console.log(`✓ 四维通路提示（${n} 个入口都走得通）`);
}
{ // 敌人在切片内时不沿第四轴晃动；玩家离开切片后，等一会儿才慢慢滑回来，而且每个敌人时机不同
  const back = [];
  for (const easy of [true, false]) for (const type of ['drone', 'heavy', 'stalker', 'kamikaze']) for (let k = 0; k < 4; k++) {
    if (type === 'stalker') continue; // 潜行者开枪后会主动溜出切片，另有测试
    const g = new Game(5); g.god = true; g.setEasy(easy); g.enemies = []; g.pickups = []; g.p.weapons = []; const A = g.p.f.A, c = g.p.pos.slice(); g.addEnemy(type, V.add(c, [0, 0, 2.5, .2]), g.level.start);
    const e = g.enemies[0]; e.alert = true; e.hp = e.max = 1e9; const off = () => Math.abs(V.dot(V.sub(e.pos, g.p.pos), A)); let w = 0, last;
    const run = (n, stop) => { w = 0; last = e.pos[3]; let i = 0; for (; i < n && e.hp > 0 && !(stop && stop()); i++) { g.update(1 / 60, {}); w += Math.abs(e.pos[3] - last); last = e.pos[3]; } return i / 60; };
    run(300); assert(w < .05, type + ' 交战时在第四轴晃动 ' + w);
    if (type === 'kamikaze') continue;
    g.p.pos = V.mad(c, A, 1.8); g.p.vel = [0, 0, 0, 0]; const o0 = off(), t = run(1500, () => off() < e.d.r); assert(t > 2 && t < 24, type + ' 回到切片的时间不对 ' + t); back.push(t);
    run(300); assert(w < e.d.r * 1.4 + .1, type + ' 回来后仍在晃动 ' + w); run(300); assert(w < .1, type + ' 停不下来 ' + w); // 先滑到切片内的随机停点（±0.4 半径），然后不动
  }
  back.sort((a, b) => a - b); assert(back[back.length - 1] - back[0] > 2, '不够随机');
  console.log(`✓ 敌人不急着进切片（${back[0].toFixed(1)}~${back[back.length - 1].toFixed(1)} 秒，中位 ${back[back.length >> 1].toFixed(1)}）`);
}
{ // 强化任务：计数、完成、目标递增、不重复；集齐武器得到反击
  const mk = () => { const g = new Game(5); g.enemies = []; g.pickups = []; return g; };
  const slay = g => { g.addEnemy('drone', V.add(g.p.pos, [0, 0, 3, 0]), g.level.start); g.damage(g.enemies.pop(), 1e9, g.p.pos); g.pickups = []; };
  { const g = mk(); g.gainMission('kill'); for (let i = 0; i < 9; i++) slay(g); assert(g.p.missions[0].n === 9 && g.p.rate === 1); slay(g); assert(!g.p.missions.length && Math.abs(g.p.rate - 1.1) < 1e-9 && g.missionGoal('kill') === 15); }
  { const g = mk(); g.gainMission('streak'); slay(g); slay(g); g.hurt(1, [0, 0, 0, 0]); assert(g.p.missions[0].n === 0); for (let i = 0; i < 5; i++) slay(g); assert(g.p.dmgMul > 1); }
  { const g = mk(); g.gainMission('combo'); slay(g); g.time += 6; slay(g); assert(g.p.missions.length); g.time += 1; slay(g); assert(g.p.missions.length); g.time += 1; slay(g); assert(g.p.areaMul > 1); }
  { const g = mk(); g.gainMission('anchor'); for (let i = 0; i < 2; i++) { g.addEnemy('anchor', g.p.pos, g.level.start); g.damage(g.enemies.pop(), 1e9, g.p.pos); } assert(g.p.maxHull === 250); }
  { const g = mk(); g.god = true; g.gainMission('fourth'); for (let i = 0; i < 900 && g.p.missions.length; i++) g.update(1 / 60, { move: [0, 0, 0, i % 60 < 30 ? 1 : -1] }); assert(!g.p.missions.length, '第四轴任务没有推进'); }
  { const g = mk(), ids = new Set(); for (let id; (id = g.rollMission()); ) { assert(!ids.has(id)); ids.add(id); if (ids.size % 2) g.gainMission(id); else g.pickups.push(g.mkPickup('mission', g.p.pos, id)); } assert(ids.size === Object.keys(MISSIONS).length); }
  for (const late of [true, false]) { const g = mk(); if (!late) g.gainMission('arsenal'); for (const id in WEAPONS) { assert(!g.p.counter); if (!g.weaponLv(id)) g.gainWeapon(id); } if (late) { assert(!g.p.counter); g.gainMission('arsenal'); } assert(g.p.counter && !g.p.missions.length); }
  { // 反击：只打近处、打伤自己的敌人，有间隔，没拿到奖励时不触发
    const hit = (d, on) => { const g = mk(); g.p.counter = on; g.p.pos = V.add(g.level.start.c.map(v => v + .5), [0, 0, -2, 0]); g.addEnemy('heavy', V.add(g.p.pos, [0, 0, 3, 0]), g.level.start); const e = g.enemies[0]; if (d) e.pos = V.add(g.p.pos, [0, 0, d, 0]); g.hurt(5, e.pos, e); const a = e.max - e.hp; g.hurt(5, e.pos, e); assert(e.max - e.hp === a, '反击没有间隔'); return a; };
    assert(hit(3, true) > 0 && hit(3, false) === 0 && hit(20, true) === 0);
    const g = mk(); g.p.counter = true; g.addEnemy('drone', V.add(g.p.pos, [0, 0, 2, 0]), g.level.start); g.addEnemy('kamikaze', g.p.pos, g.level.start); const [e, k] = g.enemies; k.hp = 0; g.hurt(5, k.pos, k); assert(e.hp < e.max, '自爆后没有反击');
  }
  { // 勇气：离开切片一段时间后再出现的敌人，2 秒内伤不到玩家；没拿到、别的敌人、超过 2 秒都照常受伤
    const at = (brave, wait, other) => { const g = mk(), A = g.p.f.A, A0 = g.p.pos.slice(); g.p.brave = brave; g.addEnemy('turret', V.mad(V.add(A0, [0, 0, 2.5, 0]), A, 1.6), g.level.start); const e = g.enemies[0]; const run = n => { for (let i = 0; i < n; i++) { e.cd = 99; g.update(1 / 60, {}); } };
      run(90); assert(!e.fresh); e.pos = V.add(A0, [0, 0, 2.5, 0]); run(1); assert(e.fresh > 1.9); run(wait * 60); const h = g.p.shield; g.hurt(5, e.pos, other ? {} : e); return h - g.p.shield; };
    assert(at(true, 0) === 0 && at(true, 1.8) === 0 && at(true, 2.1) > 0 && at(false, 0) > 0 && at(true, 0, true) > 0, '勇气');
  }
  { // 沉稳：移动会清零连杀；静止且不开火 1 秒后无敌，无敌后开火仍有效，一移动就解除
    const g = mk(), run = (n, inp) => { for (let i = 0; i < n; i++) g.update(1 / 60, inp); }, go = { move: [1, 0, 0, 0] }, dmg = () => { g.p.shield = 100; g.hurt(5, V.add(g.p.pos, [0, 0, 1, 0])); return 100 - g.p.shield; }; g.p.weapons = [];
    g.gainMission('still'); run(5, {}); slay(g); slay(g); assert(g.p.missions[0].n === 2); run(3, go); assert(g.p.missions[0].n === 0); slay(g); assert(g.p.missions[0].n === 0, '移动中也计数了');
    run(90, {}); assert(dmg() > 0); for (let i = 0; i < 3; i++) { slay(g); run(5, { yaw: .02 }); } assert(g.p.steady && !g.p.missions.length); run(1, go);
    run(120, { fire: true }); assert(!g.p.invul && dmg() > 0, '开火时不该无敌'); run(50, {}); assert(dmg() > 0); run(15, {}); assert(dmg() === 0); run(60, { fire: true }); assert(dmg() === 0); run(1, go); assert(dmg() > 0);
    run(120, {}); assert(dmg() === 0); g.setEasy(true); run(1, { wheel: .3 }); assert(dmg() > 0, '滚轮平移也算移动');
  }
  { // 冲撞：带护盾、不同的敌人才计数；得到后撞击造成伤害；慢慢蹭上去不算
    const setup = (type = 'heavy') => { const g = mk(); g.god = true; g.p.weapons = []; g.p.pos = V.add(g.level.start.c.map(v => v + .5), [0, 0, -3, 0]); g.addEnemy(type, V.add(g.p.pos, [0, 0, 2.6, 0]), g.level.start); return g; };
    const hit = (g, z = 1) => { const e = g.enemies[0], at = e.pos.slice(), home = V.sub(at, [0, 0, 2.6, 0]); g.p.pos = home; g.p.vel = [0, 0, 0, 0]; g.time += 1; for (let i = 0; i < 45; i++) { if (g.enemies.includes(e)) { e.pos = at.slice(); e.vel = [0, 0, 0, 0]; e.cd = 99; } g.update(1 / 60, { move: [0, 0, z, 0] }); } g.enemies = g.enemies.filter(q => q === e); return e; };
    const g = setup(); g.gainMission('ram'); let e = hit(g); assert(g.p.missions[0].n === 1 && e.hp === e.max); hit(g); assert(g.p.missions[0].n === 1, '同一个敌人重复计数');
    const swap = () => { const at = g.enemies[0].pos; g.enemies = []; g.addEnemy('heavy', at, g.level.start); };
    swap(); g.p.shield = 0; g.p.shieldDelay = 99; hit(g); assert(g.p.missions[0].n === 1, '没有护盾也计数'); g.p.shield = 50; hit(g); assert(g.p.missions[0].n === 2); swap(); hit(g); assert(g.p.ram && !g.p.missions.length);
    e = hit(g); assert(e.hp < e.max, '冲撞没有伤害'); const h = e.hp; hit(g, .2); assert(e.hp === h, '太慢也算撞击'); g.p.ram = false; hit(g); assert(e.hp === h);
    { const s = setup('turret'); s.p.ram = true; const t = hit(s); assert(t.hp < t.max, '撞炮台没有伤害'); }
    for (const on of [true, false]) { const k = setup('kamikaze'); k.god = false; k.p.ram = on; k.enemies[0].alert = true; hit(k); assert((k.p.shield === 100 && k.p.hull === 200) === on, '自爆体'); }
  }
  for (const easy of [false, true]) { // 鹰眼：不锁定才计数，手动锁定会清零；得到后瞄到就锁，死了就松开，能甩开，也能手动解除
    const g = mk(); g.god = true; g.setEasy(easy); g.p.weapons = []; g.enemies = []; g.pickups = []; const run = (n, inp) => { for (let i = 0; i < n; i++) g.update(1 / 60, inp); };
    const foe = (d = [0, 0, 2.6, 0]) => { g.addEnemy('turret', V.add(g.p.pos, d), g.level.start); const e = g.enemies[g.enemies.length - 1]; e.hp = e.max = 1e9; return e; };
    g.gainMission('hawk'); for (let i = 0; i < 4; i++) slay(g); assert(g.p.missions[0].n === 4); g.enemies = []; let e = foe(); run(20, {}); assert(!g.hard, '还没得到就自动锁定'); run(1, { lock: true }); assert(g.hard === e && g.p.missions[0].n === 0, '手动锁定没有清零');
    e.hp = 0; g.progress('kill', 1); assert(g.p.missions[0].n === 0, '锁定时也计数了'); g.enemies = []; run(3, {}); assert(!g.hard); for (let i = 0; i < 5; i++) slay(g); assert(g.p.hawk && !g.p.missions.length);
    g.enemies = []; e = foe(); run(30, {}); assert(g.hard === e && g.auto, '瞄准了却没自动锁定'); run(1, { lock: true }); run(40, {}); assert(!g.hard, '手动解除后又立刻锁上');
    g.enemies = []; run(2, {}); e = foe([0, 0, 2.4, 1.2]); run(30, {}); assert(g.hard === e, '虚影没锁上'); run(40, {}); assert(g.hard === e && (easy || g.lockOk), '锁上虚影后没有对齐');
    g.enemies = []; g.hard = null; g.p.f = Frame.identity(); run(2, {}); e = foe(); run(30, {}); assert(g.hard === e); for (let i = 0; i < 20; i++) g.update(1 / 60, { yaw: .06 }); assert(!g.hard, '甩不开'); 
    g.enemies = []; g.p.f = Frame.identity(); run(2, {}); e = foe(); const other = foe([2.2, 0, 1.2, 0]); run(30, {}); assert(g.hard === e); g.enemies = [other]; e.hp = 0; run(3, {}); assert(!g.hard, '击杀后跳去锁别的敌人');
  }
  console.log('✓ 强化任务与反击、勇气、沉稳、冲撞、鹰眼');
}
{ // 每种敌人的移动与攻击各不相同
  const watch = (type, secs = 14, z = 6) => {
    const g = new Game(5); g.god = true; g.enemies = []; g.pickups = []; g.p.weapons = [];
    // 大房间里找一对同切片、互相看得见、相距约 z 格的位置
    const L = g.level, big = L.rooms.find(r => r.huge && !r.theme) || L.core; let at = null;
    for (let i = 0; i < 20000 && !at; i++) { const a = L.spot(big, 1, 0), b = L.spot(big, 1, 0); b[3] = a[3]; if (!L.solidAt(b) && Math.abs(V.dist(a, b) - z) < .7 && L.los(a, b) && !L.collide(a.slice(), .9, [0, 0, 0, 0]) && !L.collide(b.slice(), .9, [0, 0, 0, 0])) at = [a, b]; }
    assert(at, '大房间里没有合适的站位'); g.p.pos = at[0];
    g.addEnemy(type, at[1], big); const e = g.enemies[0]; e.alert = true; e.hp = e.max = 1e9;
    const o = { ev: {}, speed: 0, slow: 0, n: 0, bspd: 0, bullets: 0, size: 0, hurt: 0, frames: 0 }, seen = new Set(); g.hurt = (d, s, by) => { o.hurt++; };
    for (let i = 0; i < secs * 60 && e.hp > 0; i++) { g.events.length = 0; g.update(1 / 60, {}); for (const q of g.events) if (/^e(shoot|charge)$/.test(q.type)) o.ev[q.type + ':' + q.w] = (o.ev[q.type + ':' + q.w] || 0) + 1; const v = V.len(e.vel); o.speed = Math.max(o.speed, v); o.frames++; if (v < .6) o.slow++; for (const b of g.bullets) if (!seen.has(b)) { seen.add(b); o.bullets++; o.bspd = Math.max(o.bspd, V.len(b.vel)); o.size = Math.max(o.size, b.r); } }
    o.alive = e.hp > 0; return o;
  };
  const W = {}; for (const t of ['drone', 'turret', 'heavy', 'stalker', 'anchor', 'core']) { W[t] = watch(t); assert(W[t].hurt > 0, t + ' 打不到站着不动的玩家 ' + JSON.stringify(W[t])); }
  assert(W.drone.speed > 4 && W.drone.ev['eshoot:drone'] >= 6 && !W.drone.ev['echarge:drone']);
  assert(W.turret.ev['echarge:turret'] >= 2 && W.turret.ev['eshoot:turret'] >= 4 * W.turret.ev['echarge:turret'] - 4 && W.turret.bspd > 14);
  assert(W.heavy.speed < 3 && W.heavy.ev['eshoot:heavy'] && W.heavy.ev['eshoot:orb'] && W.heavy.ev['eshoot:split'] && W.heavy.size > .3, JSON.stringify(W.heavy));
  assert(W.stalker.bspd > 24 && W.stalker.ev['echarge:stalker'] && W.stalker.speed > 6, JSON.stringify(W.stalker)); assert(W.anchor.bullets >= 40 && W.anchor.bspd < 6); assert(W.core.ev['eshoot:shell']);
  for (const easy of [false, true]) { // 潜行者开枪后有几率（不是每次）溜出切片，过几秒会回来
    let shots = 0, slips = 0, out = 0, back = 0; // 在第四轴最宽的房间里
    for (let k = 0; k < 8; k++) {
      const g = new Game(5); g.god = true; g.setEasy(easy); g.enemies = []; g.pickups = []; g.p.weapons = []; { const big = g.level.rooms.slice(1).filter(r => !r.theme && !r.boss).sort((a, b) => b.h[3] - a.h[3])[0]; let a, b; for (let i = 0; i < 5000; i++) { a = g.level.spot(big, 1, 0); b = g.level.spot(big, 1, 0); if (V.dist(a, b) > 3 && g.level.los(a, b)) break; } g.p.pos = a; g.addEnemy('stalker', b, big); } const e = g.enemies[0]; e.alert = true; e.hp = e.max = 1e9; let gone = false;
      for (let i = 0; i < 60 * 45; i++) { g.events.length = 0; g.update(1 / 60, {}); for (const q of g.events) if (q.type === 'eshoot') { if (q.w === 'stalker') shots++; if (q.w === 'slip') slips++; } const o = Math.abs(g.local(e.pos)[3]); if (!gone && o > 1.4) { gone = true; out++; } if (gone && o < e.d.r) { gone = false; back++; } assert(!g.level.solidAt(e.pos), '潜行者进墙'); }
    }
    assert(slips >= 6 && slips < shots * .7 && out >= slips * .7 && back >= out - 8 && back >= 3, `潜行者溜走 easy=${easy} 开枪${shots} 溜走${slips} 离开${out} 回来${back}`); console.log(`  潜行者${easy ? '（简单）' : ''}：开枪 ${shots} 次，溜走 ${slips} 次，回来 ${back} 次`);
  }
  let dives = 0, stuns = 0; for (let i = 0; i < 12; i++) { const k = watch('kamikaze', 12); assert(k.ev['echarge:kamikaze'], '自爆体没有蓄力'); if (k.ev['eshoot:dive']) { dives++; assert(k.speed > 9); } if (!k.alive) stuns++; } assert(dives >= 10 && stuns >= 6, '自爆体 ' + dives + ' ' + stuns);
  console.log('✓ 敌人各有特性');
}
{ // 隐藏房间：每层一间，封着门时走不到、也不算进探索进度；打碎裂墙后可以进去
  let wAxis = 0; const all = [];
  for (let seed = 1; seed <= 8; seed++) for (const depth of [1, 3, 5]) {
    const L = new Level(seed, depth), s = L.secret; assert(s, `没有隐藏房间 ${seed}/${depth}`); if (s.link.axis === 3) wAxis++;
    const c = s.c.map(v => v + .5), st = L.start.c.map(v => v + .5); assert(!L.rooms.includes(s) && !L.links.includes(s.link) && !L.solidAt(c) && s.door.length === 27);
    assert(L.flow(null, st).d[L.idxOf(c)] < 0, '没开门就能进隐藏房间'); assert(L.roomAt(c) === s); L.openDoor(); const d = L.flow(null, st).d; assert(d[L.idxOf(c)] > 0, '开了门也进不去'); assert(s.door.every(i => d[i] > 0)); all.push(s.h[0]);
  }
  console.log(`✓ 隐藏房间 24/24，其中 ${wAxis} 间在第四轴方向，完整尺寸 ${all.filter(h => h === 3).length} 间`);
}
{ // 打碎裂墙 → 拿奖励 → 黑洞
  const go = (weapon, seed = 5) => {
    const g = new Game(seed), L = g.level, s = L.secret, l = s.link; g.enemies = []; g.pickups = g.pickups.filter(k => k.free); g.p.weapons = [{ id: weapon, lv: 1, t: 0 }]; g.god = true;
    const dir = [0, 0, 0, 0]; dir[l.axis] = Math.sign(s.c[l.axis] - l.a.c[l.axis]); g.p.pos = V.mad(s.doorAt, dir, -2.2); assert(!L.solidAt(g.p.pos)); const F = dir, o = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]].filter(v => V.dot(v, F) === 0); g.p.f = { R: o[0], U: o[1], F, A: o[2] };
    let n = 0; for (; n < 600 && !s.open; n++) { g.p.vel = [0, 0, 0, 0]; g.update(1 / 60, { fire: true }); } return { g, s, dir, n };
  };
  for (const id of ['pulse', 'cannon', 'lance', 'scatter', 'rail', 'ricochet'].filter(id => WEAPONS[id])) { const q = go(id); assert(q.s.open, id + ' 打不开裂墙'); }
  for (const seed of [5, 6, 7]) {
    const { g, s, dir } = go('pulse', seed), p = g.p; const k = g.pickups.find(k => k.free); assert(k && k.mission && !g.hole); g.pickups = [k]; const before = Object.keys(p.done).length;
    for (let i = 0; i < 900 && !g.hole; i++) { const d = g.local(k.pos); g.update(1 / 60, { move: V.mul(d, 1 / Math.max(1, V.len(d))) }); }
    assert(g.hole && s.visited && Object.keys(p.done).length === before + 1 && !p.missions.length, `奖励没有直接生效 ${!!g.hole} ${s.visited} ${Object.keys(p.done)} ${p.missions.length} ${g.local(k.pos)}`); assert(g.explored() <= g.level.rooms.filter(r => r.visited).length && g.explored() < 3, '隐藏房间算进了探索进度');
    g.god = false; p.hull = p.shield = 100; g.enemies = []; const run = (n, inp = {}) => { for (let i = 0; i < n; i++) g.update(1 / 60, inp); };
    run(60); assert(p.hull >= 100 && p.shield >= 100, '黑洞成形前不该伤人'); p.steady = false;
    g.toggleLock(); assert(!g.hard, '黑洞可以被锁定'); assert(g.enemies.length === 0);
    p.pos = g.level.start.c.map(v => v + .5); const d0 = V.dist(g.hole.pos, p.pos); run(240); const d1 = V.dist(g.hole.pos, p.pos), v = (d0 - d1) / 4; assert(d0 < 12 || v > .6 && v < 1.5, '黑洞速度 ' + v);
    let t = 0; while (g.state === 'play' && t < 60 * 60) { g.p.vel = [0, 0, 0, 0]; if (V.dist(g.hole.pos, p.pos) < g.hole.r * 3 + .4) t++; g.update(1 / 60, {}); if (g.time > 200) break; } assert(g.state === 'dead' && t < 60 * 10, `黑洞没追上或掉血太慢 ${g.state} ${t / 60}`);
  }
  { // 奖励没拿走就一直响，但只在相邻房间、裂墙后的通道和隐藏房间里；拿走就停
    const g = new Game(5), s = g.level.secret; g.god = true; g.enemies = []; g.p.weapons = []; const k = g.pickups.find(k => k.free); g.pickups = [k]; let n = 0, src = null; const emit = g.emit.bind(g); g.emit = (t, e) => { if (t === 'glint') { n++; src = e.pos; } emit(t, e); };
    const count = pos => { n = 0; g.callT = 0; for (let i = 0; i < 1200; i++) { g.p.pos = pos.slice(); g.updateHole(1 / 60); } return n; };
const A = s.link.a, mid = r => r.c.map(v => v + .5); for (const r of g.level.rooms) assert(count(mid(r)) > 0 === (r === A), '不相邻的房间也听得到，或相邻的听不到');
    assert(count(mid(A)) >= 7 && src === s.doorAt); g.level.openDoor(); assert(count(mid(A)) >= 7 && src === k.pos, '开门后不响了'); assert(count(s.doorAt) >= 7 && count(mid(s)) >= 7, '通道或隐藏房间里听不到');
    g.reap(k); g.pickups = g.pickups.filter(q => q !== k); assert(count(mid(A)) === 0 && count(mid(s)) === 0, '拿走后还在响');
  }
  { const { g } = go('pulse'); g.enemies = []; g.p.weapons = []; g.reap(g.mkPickup('mission', g.p.pos, 'kill')); const R = []; for (let i = 0; i < 60 * 260; i++) { if (i % 60 === 0 && [4, 60, 120, 250].includes(i / 60)) R.push(+g.hole.r.toFixed(2)); g.fieldT = g.guideT = 9; g.update(1 / 60, {}); } assert(R[0] < .25 && R[1] > R[0] * 2 && R[2] > R[1] * 1.4 && R[3] === 1.5, '黑洞没有由小变大 ' + R); console.log('  黑洞半径（4 / 60 / 120 / 250 秒）：' + R.join(' → ')); g.nextLevel(); assert(!g.hole); }
  { // 黑洞也伤敌：近的掉血直到死，远的没事，不惊动敌人；反应堆护盾没破就不受影响；体积越大越疼
    const lost = (r, dist, type = 'turret') => { const g = new Game(5), at = g.level.start.c.map(v => v + .5); g.god = true; g.enemies = []; g.pickups = []; g.p.weapons = []; g.p.pos = g.level.spot(g.level.rooms[1]); g.addEnemy(type, V.add(at, [0, 0, dist, 0]), g.level.start); const e = g.enemies[0]; e.hp = e.max = 1e6; g.hole = { pos: at, r, t: 3 + (r - .18) / .006, hum: 9 }; for (let i = 0; i < 60; i++) { g.hole.pos = at; e.pos = V.add(at, [0, 0, dist, 0]); g.updateHole(1 / 60); } assert(!e.alert && !g.hitMark); return 1e6 - e.hp; };
    const a = lost(.3, 1.5), b = lost(1.2, 1.5); assert(a > 3 && b > a * 1.4 && lost(.3, 4) === 0 && lost(1.2, 1.5, 'core') === 0, `黑洞伤敌 ${a} ${b}`);
    const g = new Game(5); g.god = true; g.enemies = []; g.pickups = []; g.addEnemy('drone', g.p.pos, g.level.start); g.hole = { pos: g.p.pos.slice(), r: 1, t: 140, hum: 9 }; for (let i = 0; i < 180; i++) g.updateHole(1 / 60); assert(g.enemies[0].hp <= 0, '黑洞杀不死敌人');
  }
  console.log('✓ 裂墙、免费奖励与黑洞');
}
{ // 导航：到反应堆房间得到；每个房间的通道标记数量、位置都对；不泄露没打碎的裂墙
  const g = new Game(5), L = g.level; g.god = true; g.enemies = []; g.pickups = []; g.gainMission('core'); g.update(1 / 60, {}); assert(!g.p.nav); g.p.pos = L.spot(L.core, 1, 3); g.update(1 / 60, {}); assert(g.p.nav && !g.p.missions.length);
  const at = p => { g.p.pos = p.slice(); return g.exits(); }; let n = 0;
  for (const r of L.rooms) { const c = r.c.map(v => v + .5), q = at(c); assert(q.length === r.links.length && q.every(w => r.links.includes(w.to))); for (const w of q) { n++; assert(!L.solidAt(w.pos) && !L.roomAt(w.pos), '通道口位置不对'); const e = at(w.pos); assert(e.length === 2 && e.some(k => k.to === r) && e.some(k => k.to === w.to), '走廊里没有标两头'); } }
  const s = L.secret, a = s.link.a, had = at(a.c.map(v => v + .5)).length; L.openDoor(); assert(at(a.c.map(v => v + .5)).length === had + 1 && at(s.c.map(v => v + .5)).length === 1); console.log(`✓ 导航（${n} 个通道口）`);
}
{ // 尾焰：移动 400 米得到；刚飞过的轨迹伤敌，轨迹关掉或太久以前的不算
  const g0 = new Game(5); g0.god = true; g0.enemies = []; g0.pickups = []; g0.gainMission('move'); let n = 0; for (; n < 60 * 300 && g0.p.missions.length; n++) g0.update(1 / 60, { move: [0, 0, n % 60 < 30 ? 1 : -1, 0] }); assert(g0.p.flame && n > 60 * 40, '尾焰任务 ' + n);
  const burn = (lv, flame, wait) => { const g = new Game(5); g.god = true; g.pathLv = lv; g.p.flame = flame; g.enemies = []; g.pickups = []; g.p.weapons = []; const at = g.p.pos.slice(); for (let i = 0; i < 50; i++) g.update(1 / 60, { move: [0, 0, 1, 0] }); g.time += wait; g.addEnemy('turret', at, g.level.start); const e = g.enemies[0]; e.cd = 99; const h = e.hp; for (let i = 0; i < 60; i++) g.update(1 / 60, {}); return h - e.hp; };
  assert(burn(3, true, 0) > 20 && burn(1, true, 0) > 20 && burn(0, true, 0) === 0 && burn(3, false, 0) === 0 && burn(3, true, 15) === 0, '尾焰伤害不对'); console.log('✓ 尾焰');
}
{ // 稀有怪：会出现；更大更厚；必掉东西；各有强化招式
  let rare = 0, tot = 0; for (let s = 1; s <= 4; s++) { const g = new Game(s); for (let d = 0; d < 3; d++) { rare += g.enemies.filter(e => e.rare).length; tot += g.enemies.length; g.nextLevel(); } } assert(rare > tot * .03 && rare < tot * .14, `稀有怪比例 ${rare}/${tot}`);
  const mk = (type, z = 6, on = true) => { const g = new Game(5); g.god = true; g.enemies = []; g.pickups = []; g.p.weapons = []; const L = g.level, big = L.rooms.find(r => r.huge && !r.theme) || L.core; let at = null; for (let i = 0; i < 20000 && !at; i++) { const a = L.spot(big, 1, 0), b = L.spot(big, 1, 0); b[3] = a[3]; if (!L.solidAt(b) && Math.abs(V.dist(a, b) - z) < .7 && L.los(a, b)) at = [a, b]; } g.p.pos = at[0]; g.addEnemy(type, at[1], big); const e = g.enemies[0]; if (on) g.rarify(e); e.alert = true; return { g, e }; };
  for (const type of ['drone', 'kamikaze', 'turret', 'heavy', 'stalker']) for (let i = 0; i < 12; i++) { const { g, e } = mk(type), n = mk(type, 6, false).e; assert(e.d.r > n.d.r * 1.4 && e.hp > n.hp * 2 && !n.rare && n.d !== e.d); g.damage(e, 1e9, e.pos); assert(g.pickups.length === 1, type + ' 稀有怪没掉东西'); assert(g.enemies.filter(q => q.hp > 0).length === (type === 'drone' ? 2 : 0)); for (const q of g.enemies) assert(!g.level.solidAt(q.pos)); }
  { const { g, e } = mk('kamikaze'); e.hp = e.max; g.p.pos = V.mad(e.pos, [0, 0, 1, 0], .5); let got = 0; const loot = g.loot.bind(g); g.loot = q => { got++; loot(q); }; g.update(1 / 60, {}); assert(e.hp <= 0 && got === 1, '稀有自爆体自爆后没掉东西'); }
  { let hit = 0, still = 0; const { g, e } = mk('turret'); e.hp = 1e9; g.hurt = () => { hit++; }; for (let i = 0; i < 60 * 12; i++) { g.update(1 / 60, {}); if (e.laser > 0) still++; } assert(hit > 10 && still > 60, `激光 ${hit} ${still}`); }
  { let far = [0, 0]; for (const on of [true, false]) for (let k = 0; k < 14; k++) { const { g, e } = mk('stalker', 5, on); e.hp = 1e9; for (let i = 0; i < 60 * 25; i++) { g.update(1 / 60, {}); assert(!g.level.solidAt(e.pos)); far[+on] += Math.abs(g.local(e.pos)[3]) / 21000; } } assert(far[1] > far[0] * 1.3, '稀有潜行者没有更爱往第四维跑 ' + far); console.log(`  潜行者平均偏离切片：普通 ${far[0].toFixed(2)}，稀有 ${far[1].toFixed(2)}`); }
  console.log(`✓ 稀有怪（占 ${(rare / tot * 100).toFixed(1)}%）`);
}
{ // 弹射弹：穿透敌人、撞墙反弹、始终留在发射时的切片内
  for (let s = 1; s <= 6; s++) {
    const g = new Game(s); g.god = true; g.pickups = []; g.enemies = []; Frame.turn(g.p.f, 'F', 'A', s * .23); Frame.turn(g.p.f, 'R', 'U', s * .4); const p0 = g.p.pos.slice(), A = g.p.f.A.slice(), F = g.p.f.F.slice();
    for (const d of [1.6, 1.9]) { g.addEnemy('turret', V.mad(p0, F, d), g.level.start); const e = g.enemies[g.enemies.length - 1]; e.hp = e.max = 1e6; }
    g.p.weapons = [{ id: 'ricochet', lv: 1, t: 0 }]; g.update(1 / 60, { fire: true }); const b = g.bullets.find(b => b.mine), b0 = b.bounce; assert(b, '没有发射');
    let both = false; for (let i = 0; i < 260 && b.life > 0; i++) { g.p.weapons = []; g.update(1 / 60, {}); both = both || g.enemies.every(e => e.hp < 1e6); if (g.bullets.includes(b)) assert(Math.abs(V.dot(V.sub(b.pos, p0), A)) < .02, '弹出了切片'); }
    assert(both, '没有穿透'); assert(b.bounce < b0, '没有反弹');
  }
  console.log('✓ 弹射弹');
}
{ // 敌意箭头：敌人现身时出现一次，不重复；消失一段时间后再现身会再提示
  const g = new Game(5); g.god = true; g.enemies = []; g.p.weapons = []; g.p.pos = g.level.start.c.map(v => v + .5); g.addEnemy('turret', V.add(g.p.pos, [2, 0, 0, 1]), g.level.start); const e = g.enemies[0]; let n = 0;
  const run = k => { for (let i = 0; i < k; i++) { g.events.length = 0; g.update(1 / 60, {}); n += g.events.filter(q => q.type === 'threat').length; } };
  run(40); assert(n === 1 && g.threats[0].e === e); run(240); assert(n === 1 && !g.threats.length, '箭头没有消失');
  const at = e.pos; e.pos = g.level.core.c.map(v => v + .5); run(300); assert(n === 1); e.pos = at; run(30); assert(n === 2, '再次现身没有提示 ' + n); console.log('✓ 敌意箭头');
}
{ // 轨迹档位
  const g = new Game(5); g.time = 100; const v = l => { g.pathLv = l; return [100, 97, 90, 50, 0].map(t => +g.pathFade(t).toFixed(2)); };
  assert.deepStrictEqual([0, 1, 2, 3].map(v), [[0, 0, 0, 0, 0], [1, 1, 0, 0, 0], [1, 1, 1, 0, 0], [1, 1, 1, 1, 1]]); console.log('✓ 轨迹档位');
}
{ // B：传送回初始房间，轨迹不会连出一条穿墙直线
  const g = new Game(5), home = g.level.start.c.map(v => v + .5), far = g.level.rooms.find(r => r.hops >= 2); g.god = true; g.enemies = []; g.update(1 / 60, {});
  g.path.last = -1; g.p.pos = far.c.map(v => v + .5); g.level.collide(g.p.pos, .4); Frame.turn(g.p.f, 'F', 'A', 1); g.update(1 / 60, {});
  { const at = g.p.pos.slice(), run = (n, inp = {}) => { for (let i = 0; i < n; i++) g.update(1 / 60, inp); }, away = () => V.dist(g.p.pos, home) > 3; // 读条：不到 2 秒不走；移动、开火、受伤、再按都打断
    for (const stop of [() => run(1, { move: [0, 0, 1, 0] }), () => run(1, { fire: true }), () => { g.god = false; g.hurt(1, g.p.pos); g.god = true; }, () => g.callHome()]) { g.callHome(); run(60); assert(g.homeT > .9 && away()); stop(); assert(!g.homeT, '没打断'); run(150); assert(away(), '打断后还是传送了'); g.p.pos = at.slice(); g.p.vel = [0, 0, 0, 0]; }
    g.callHome(); run(115); assert(away(), '读条不到 2 秒就传送了'); run(8); }
  assert(V.dist(g.p.pos, home) < .1 && V.dist(g.p.f.F, [0, 0, 1, 0]) < 1e-6); for (const [a, b] of g.path.edges) assert(V.dist(g.path.pts[a], g.path.pts[b]) < 2.6, '传送画出了直线');
  console.log('✓ 返回初始房间');
}
{ // 锁定：无论目标在 4D 哪个方向，都能转到机头正前方
  for (let k = 0; k < 40; k++) { const g = new Game(5); g.god = true; g.p.weapons = []; g.enemies = []; g.pickups = []; g.addEnemy('turret', V.mad(g.p.pos, V.rand(), 2.9), g.level.start); const e = g.enemies[0]; e.los = true; g.update(1 / 60, { lock: true }); assert(g.hard === e);
    const off = () => { const l = g.local(e.pos); return Math.max(Math.abs(Math.atan2(l[3], Math.hypot(l[0], l[1], l[2]))), Math.atan2(Math.hypot(l[0], l[1]), l[2]) - .3); }, o0 = off(); for (let i = 0; i < 15; i++) g.update(1 / 60, {}); assert(o0 < .5 || off() > o0 - .4, '对齐太快'); for (let i = 0; i < 285; i++) { g.update(1 / 60, {}); } const l = g.local(e.pos); assert(Math.abs(l[3]) < .15 && Math.atan2(Math.hypot(l[0], l[1]), l[2]) < .36, '锁定未对齐切片 ' + l); e.hp = 0; g.update(1 / 60, {}); assert(!g.hard); }
  for (const [type, weapon] of [['weapon', 'nova'], ['hull'], ['mission', 'kill']]) for (let k = 0; k < 20; k++) { // 掉落物：锁定 → 只按前进就能捡到 → 自动解除
    const g = new Game(5); g.god = true; g.enemies = []; g.p.hull = 50; g.pickups = [g.mkPickup(type, V.mad(g.p.pos, V.rand(), 2.9), weapon)]; const it = g.pickups[0];
    g.p.magnet = .1; g.update(1 / 60, { lock: true }); assert(g.hard === it); for (let i = 0; i < 420 && !it.taken; i++) g.update(1 / 60, { move: [0, 0, i > 200 ? 1 : 0, 0] });
    assert(it.taken, '没捡到 ' + type); g.update(1 / 60, {}); assert(!g.hard); }
  { // 准星指着掉落物时优先掉落物；否则优先敌人；满血时不锁修复道具
    const g = new Game(5), at = o => V.add(g.p.pos, o); g.god = true; g.enemies = []; g.addEnemy('turret', at([2, 0, 2, 0]), g.level.start); g.enemies[0].los = true;
    g.pickups = [g.mkPickup('weapon', at([0, 0, 2.8, .5]), 'arc')]; assert(g.pickTarget(false) === g.pickups[0]);
    g.pickups = [g.mkPickup('weapon', at([-2, 0, 2, 0]), 'arc')]; assert(g.pickTarget(false) === g.enemies[0]);
    g.pickups = [g.mkPickup('hull', at([0, 0, 2.8, 0]))]; assert(g.pickTarget(false) === g.enemies[0]); }
  console.log('✓ 自动锁定（敌人与掉落物）');
}

}
// 机器人：只用玩家可用的输入（移动/瞄准/对齐），检验能否通关
function bot(seed, levels, god, easy) {
  const g = new Game(seed); g.god = god; g.setEasy(!!easy); let t = 0, stuck = 0, dmgTaken = 0, lastHull = g.p.hull + g.p.shield;
  const log = []; let way = null, still = 0, xf = null, xr = null, xl = 0, unlock = [];
  while (g.depth <= levels && t < 60 * 200 * levels && still < 60 * 40) {
    const p = g.p, inp = { move: [0, 0, 0, 0] };
    if (p.out) { if (!(g.homeT > 0)) g.callHome(); g.update(1 / 60, inp); g.events.length = 0; t++; continue; } // 飞进了阳台外的黑暗：按 B 回城
    const foe = g.enemies.filter(e => e.alert && e.los && !(e.type === 'core' && !g.coreOpen())).sort((a, b) => V.dist(a.pos, p.pos) - V.dist(b.pos, p.pos))[0];
    way = g.guide;
    if (!g.guideOpen) { // 导航未开启：自己探索，前往最近的、与已访问房间相连的未知房间
      assert(!g.guide && !g.trail.length, '导航提前泄露');
      if (!xr || xr.visited || xl !== g.depth) {
        if (xl !== g.depth) xf = null; // 距离场缓存按关卡大小分配，不能跨关复用
        const f = g.level.flow(null, p.pos).d, gate = r => { const l = g.level.links.find(l => (l.a === r && l.b.visited) || (l.b === r && l.a.visited)); return l.a === r ? l.pa : l.pb; };
        xr = g.level.rooms.filter(r => !r.visited && r.links.some(q => q.visited)).sort((a, b) => f[g.level.idxOf(gate(a))] - f[g.level.idxOf(gate(b))])[0]; xl = g.depth;
        if (xr) xf = g.level.flow(xf, gate(xr));
      }
      if (xr) way = g.route(xf).guide; if (!way) xr = null; // 打碎裂墙进了隐藏房间：旧路线里没有这里，重算
    } else if (unlock.length < g.depth) unlock.push(`${g.explored()}/${g.level.rooms.length}`);
    const aim = foe ? V.mad(foe.pos, foe.vel, V.dist(foe.pos, p.pos) / 34) : way; // 打提前量
    if (aim) {
      const l = g.local(aim), rate = .06; // ≈ 200°/s
      inp.yaw = Math.max(-rate, Math.min(rate, Math.atan2(l[0], Math.hypot(l[2], l[1])) * .3 * 1 + (l[2] < 0 ? rate : 0))); inp.pitch = Math.max(-rate, Math.min(rate, Math.atan2(l[1], Math.abs(l[2])) * .3));
      if (Math.abs(l[3]) > .5 && !foe) inp.align = true;
      inp.fire = !!foe;
      inp.lock = foe ? g.hard ? !g.hard.d : l[2] > 0 && Math.hypot(l[0], l[1]) < l[2] * .3 : !!g.hard; // 先瞄向敌人再锁；误锁掉落物就解除
    }
    if (way && !(foe && !foe.d.still && V.dist(foe.pos, p.pos) < 7)) { const d = g.local(way), n = V.len(d); if (n > .2) inp.move = V.mul(d, 1 / n); if (foe && foe.d.still && V.dist(foe.pos, p.pos) < 5) inp.move = [Math.sin(t / 60), 0, 0, Math.cos(t / 60)]; }
    else inp.move = [Math.sin(t / 40), Math.cos(t / 55), 0, 0];
    if (easy && foe && V.dist(foe.pos, p.pos) < 10 && Math.abs(p.slide) < .1) inp.wheel = Math.max(-1, Math.min(1, g.local(foe.pos)[3] * 2)) * Math.PI / 24;
    if (easy && foe && foe.type === 'turret' && V.dist(foe.pos, p.pos) < 10 && Math.abs(g.local(foe.pos)[3]) > foe.d.r) { const d = g.local(foe.pos); inp.move = V.mul(d, 1 / V.len(d)); } // 炮台不会动：对不齐切片就沿视线飞过去
    if (!foe) { // 顺手去捡看得见的掉落物
      const k = g.pickups.filter(k => k.los && g.wants(k) && V.dist(k.pos, p.pos) < 12).sort((a, b) => V.dist(a.pos, p.pos) - V.dist(b.pos, p.pos))[0];
      if (k && (k.tries = (k.tries || 0) + 1) < 400) { const d = g.local(k.pos); inp.move = V.mul(d, 1 / Math.max(.1, V.len(d))); }
    }
    const before = p.pos.slice(), seen = g.explored(), foesN = g.enemies.length, hpSum = () => g.enemies.reduce((a, e) => a + e.hp, 0), hp0 = hpSum(); g.update(1 / 60, inp); t++;
    if (easy) assert(p.f.R[3] === 0 && p.f.U[3] === 0 && p.f.F[3] === 0 && Math.abs(p.f.A[3]) > .999999, '简单模式切片倾斜');
    assert(p.pos.every(Number.isFinite), 'NaN'); assert(!g.level.solidAt(p.pos), '飞船进墙');
    for (const e of g.enemies) assert(!g.level.solidAt(e.pos), e.type + ' 进墙');
    still = V.dist(before, p.pos) > .02 && g.guideOpen || g.explored() !== seen || g.enemies.length !== foesN || hpSum() < hp0 ? 0 : still + 1;
    const tot = p.hull + p.shield; if (tot < lastHull) dmgTaken += lastHull - tot; lastHull = tot;
    if (g.state === 'dead') return { ok: false, depth: g.depth, t: t / 60 | 0, mis: Object.entries(p.done).map(q => q.join('')).join(' '), cnt: p.counter, dmgTaken: dmgTaken | 0 };
    if (g.state !== 'play') { log.push(t / 60 | 0);
      { // 轨迹：全部连通、从起点开始、不进墙、相邻点不跳跃
        const P = g.path, adj = P.pts.map(() => []); for (const [a, b] of P.edges) { adj[a].push(b); adj[b].push(a); assert(V.dist(P.pts[a], P.pts[b]) < 3, '轨迹跳跃'); }
        const seen = new Set([0]); for (const i of seen) for (const j of adj[i]) seen.add(j);
        assert(P.pts.length > 40 && seen.size === P.pts.length, '轨迹断开'); assert(P.pts.every(q => !g.level.solidAt(q))); assert(V.dist(P.pts[0], g.level.start.c.map(v => v + .5)) < 1.5);
      }
 g.state = 'play'; if (g.depth === levels) return { ok: true, log, unlock: unlock.join(' '), kills: g.kills, mis: Object.entries(p.done).map(q => q.join('')).join(' '), cnt: p.counter, w: p.weapons.map(w => w.id + w.lv).join(' '), dmgTaken: dmgTaken | 0 }; g.nextLevel(); }
    g.events.length = 0;
  }
  return { ok: false, timeout: true, depth: g.depth, goal: g.goal && g.goal.name, dist: g.goalDist, dbg: { t: t / 60 | 0, still, log, open: g.guideOpen, near: g.pickups.filter(k => V.dist(k.pos, g.p.pos) < 12).map(k => [k.type, k.los, k.tries, g.local(k.pos).map(v => +v.toFixed(1)).join()]), way: way && g.local(way).map(v => +v.toFixed(2)), vel: g.p.vel.map(v => +v.toFixed(2)), xr: xr && [xr.id, xr.visited], path: xf && g.route(xf).trail.slice(0, 4), pos: g.p.pos.map(v => +v.toFixed(2)), guide: g.guide && g.local(g.guide).map(v => +v.toFixed(2)), lock: g.lock && g.lock.type, hard: g.hard && g.hard.type, foes: g.enemies.filter(e => e.alert).map(e => [e.type, e.los, +V.dist(e.pos, g.p.pos).toFixed(1), e.hp | 0]) } };
}
// 每个任务一个子进程，并行执行（最多占用一半核心）
const { spawn } = require('child_process'), os = require('os');
if (process.argv[2] === 'unit') unit();
else if (process.argv[2] === 'bot') console.log(JSON.stringify(bot(+process.argv[3], +process.argv[5] || 5, process.argv[4] !== 'mortal', process.argv[4] === 'easy')));
else (async () => {
  const jobs = [['unit']]; for (const m of ['god', 'mortal']) for (let i = 1; i <= 6; i++) jobs.push(['bot', i, m]); for (let i = 1; i <= 4; i++) jobs.push(['bot', i, 'easy']);
  let bad = 0;
  const work = async () => { for (let j; (j = jobs.shift());) await new Promise(res => {
    let out = ''; const c = spawn(process.execPath, [__filename, ...j.map(String)]);
    c.stdout.on('data', d => out += d); c.stderr.on('data', d => out += d);
    c.on('close', code => { if (code || (j[2] !== 'mortal' && j[0] === 'bot' && !out.includes('"ok":true')) || out.includes('timeout')) bad++; console.log(j.join(' ') + ': ' + out.trim()); res(); });
  }); };
  await Promise.all(Array.from({ length: Math.max(2, Math.min(6, os.cpus().length >> 1)) }, work));
  console.log(bad ? `✗ ${bad} 项失败` : '✓ 全部通过'); process.exit(bad ? 1 : 0);
})();
