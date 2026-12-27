// node test/run.js —— 数学/关卡/模型校验 + 机器人通关模拟
const fs = require('fs'), path = require('path'), assert = require('assert');
const src = ['math4', 'level', 'models', 'weapons', 'game'].map(f => fs.readFileSync(path.join(__dirname, '../src', f + '.js'), 'utf8').replace("'use strict';", '')).join('\n');
const { V, Frame, Level, Poly, Models, sliceModel, Game, N, WEAPONS, MAXLV } = new Function(src + '\nreturn {V,Frame,Level,Poly,Models,sliceModel,Game,N,WEAPONS,MAXLV}')();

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
  let ms = 0, wl = 0, tl = 0, rooms = 0, forks = 0, loops = 0, hops = 0;
  for (let s = 1; s <= 24; s++) {
    const t = Date.now(), depth = 1 + s % 5, L = new Level(s, depth); ms += Date.now() - t;
    assert(L.rooms.length >= 11, '房间太少 ' + L.rooms.length); assert(L.anchorRooms.length);
    assert(L.start.links.length >= 3, '起点岔路太少'); assert(L.core.hops >= 2, '反应堆离起点太近');
    rooms += L.rooms.length; forks += L.rooms.filter(r => r.links.length >= 3).length; loops += L.links.filter(l => l.loop).length; hops += L.core.hops;
    const f = L.flow(null, L.start.c.map(v => v + .5));
    for (const r of L.rooms) assert(f.d[L.idxOf(r.c.map(v => v + .5))] >= 0 || L.solidAt(r.c.map(v => v + .5)), '房间不可达');
    assert(L.links.some(l => l.axis === 3), '没有 ana 走廊'); wl += L.links.filter(l => l.axis === 3).length; tl += L.links.length;
    for (const i of L.open) { const p = L.centerOf(i); assert(p.every(v => v > 1 && v < N - 1), '挖穿边界'); }
  }
  console.log(`✓ 关卡生成 平均 ${(ms / 24) | 0}ms，ana 走廊占 ${(wl / tl * 100) | 0}%；平均 ${(rooms / 24).toFixed(1)} 房间，${(forks / rooms * 100) | 0}% 是三岔以上，${(loops / 24).toFixed(1)} 条环路，反应堆深 ${(hops / 24).toFixed(1)} 步`);
  assert(forks / rooms > .3, '岔路不够多');
}
for (const id in WEAPONS) { // 单武器靶场：每把武器单独都能造成伤害，且满级明显强于 1 级
  const dps = lv => { const g = new Game(5); g.god = true; g.p.weapons = [{ id, lv, t: 0 }]; g.enemies = []; g.pickups = []; let done = 0;
    const c = g.p.pos.slice(); for (const o of [[0, 0, 3, 0], [1, 0, 3, 1.2], [-1, .5, 2.5, -1]]) { g.addEnemy('turret', V.add(c, o), g.level.start); const e = g.enemies[g.enemies.length - 1]; e.hp = e.max = 1e6; }
    g.fieldT = g.guideT = 1e9; g.goal = null; for (let i = 0; i < 1200; i++) { g.update(1 / 60, {}); } for (const e of g.enemies) done += 1e6 - e.hp; return done / 20; };
  const a = dps(1), b = dps(MAXLV); console.log(`  ${id}: ${a.toFixed(0)} → ${b.toFixed(0)} DPS（3 靶）`); assert(a > 5 && b > a * 2, id);
}
{ // 锁定：无论目标在 4D 哪个方向，都能转到机头正前方
  for (let k = 0; k < 40; k++) { const g = new Game(5); g.god = true; g.p.weapons = []; g.enemies = []; g.pickups = [g.mkPickup('nanite', V.add(g.p.pos, [0, 1.6, 2.4, 0]))]; g.p.magnet = 0; g.addEnemy('turret', V.mad(g.p.pos, V.rand(), 2.9), g.level.start); const e = g.enemies[0]; e.los = true; g.update(1 / 60, { lock: true }); assert(g.hard === e);
    for (let i = 0; i < 120; i++) { g.update(1 / 60, {}); } const l = g.local(e.pos); assert(Math.abs(l[3]) < .15 && l[2] > 2 && Math.hypot(l[0], l[1]) < .15, '锁定未对准 ' + l); e.hp = 0; g.update(1 / 60, {}); assert(!g.hard); }
  for (const [type, weapon] of [['weapon', 'nova'], ['hull'], ['nanite']]) for (let k = 0; k < 20; k++) { // 掉落物：锁定 → 只按前进就能捡到 → 自动解除
    const g = new Game(5); g.god = true; g.enemies = []; g.p.hull = 50; g.pickups = [g.mkPickup(type, V.mad(g.p.pos, V.rand(), 2.9), weapon)]; const it = g.pickups[0];
    g.p.magnet = .1; g.update(1 / 60, { lock: true }); assert(g.hard === it); for (let i = 0; i < 180 && !it.taken; i++) g.update(1 / 60, { move: [0, 0, i > 60 ? 1 : 0, 0] });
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
function bot(seed, levels, god) {
  const g = new Game(seed); g.god = god; let t = 0, stuck = 0, dmgTaken = 0, lastHull = g.p.hull + g.p.shield;
  const log = []; let way = null, still = 0, xf = null, xr = null, xl = 0, unlock = [];
  while (g.depth <= levels && t < 60 * 120 * levels && still < 60 * 40) {
    const p = g.p, inp = { move: [0, 0, 0, 0] };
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
      if (xr) way = g.route(xf).guide;
    } else if (unlock.length < g.depth) unlock.push(`${g.explored()}/${g.level.rooms.length}`);
    const aim = foe ? foe.pos : way;
    if (aim) {
      const l = g.local(aim), rate = .06; // ≈ 200°/s
      inp.yaw = Math.max(-rate, Math.min(rate, Math.atan2(l[0], Math.hypot(l[2], l[1])) * .3 * 1 + (l[2] < 0 ? rate : 0))); inp.pitch = Math.max(-rate, Math.min(rate, Math.atan2(l[1], Math.abs(l[2])) * .3));
      if (Math.abs(l[3]) > .5 && !foe) inp.align = true;
      inp.lock = !!foe !== !!g.hard;
    }
    if (way && !(foe && !foe.d.still && V.dist(foe.pos, p.pos) < 7)) { const d = g.local(way), n = V.len(d); if (n > .2) inp.move = V.mul(d, 1 / n); if (foe && foe.d.still && V.dist(foe.pos, p.pos) < 5) inp.move = [Math.sin(t / 60), 0, 0, Math.cos(t / 60)]; }
    else inp.move = [Math.sin(t / 40), Math.cos(t / 55), 0, 0];
    const before = p.pos.slice(), seen = g.explored(), foesN = g.enemies.length; g.update(1 / 60, inp); t++; while (g.pending) { const c = g.choices(); g.choose(c[Math.floor(Math.random() * c.length)]); }
    assert(p.pos.every(Number.isFinite), 'NaN'); assert(!g.level.solidAt(p.pos), '飞船进墙');
    for (const e of g.enemies) assert(!g.level.solidAt(e.pos), e.type + ' 进墙');
    still = V.dist(before, p.pos) > .02 && g.guideOpen || g.explored() !== seen || g.enemies.length !== foesN ? 0 : still + 1;
    const tot = p.hull + p.shield; if (tot < lastHull) dmgTaken += lastHull - tot; lastHull = tot;
    if (g.state === 'dead') return { ok: false, depth: g.depth, t: t / 60 | 0, lv: p.lv, dmgTaken: dmgTaken | 0 };
    if (g.state !== 'play') { log.push(t / 60 | 0);
      { // 轨迹：全部连通、从起点开始、不进墙、相邻点不跳跃
        const P = g.path, adj = P.pts.map(() => []); for (const [a, b] of P.edges) { adj[a].push(b); adj[b].push(a); assert(V.dist(P.pts[a], P.pts[b]) < 2.6, '轨迹跳跃'); }
        const seen = new Set([0]); for (const i of seen) for (const j of adj[i]) seen.add(j);
        assert(P.pts.length > 40 && seen.size === P.pts.length, '轨迹断开'); assert(P.pts.every(q => !g.level.solidAt(q))); assert(V.dist(P.pts[0], g.level.start.c.map(v => v + .5)) < 1.5);
      }
 g.state = 'play'; if (g.depth === levels) return { ok: true, log, unlock: unlock.join(' '), kills: g.kills, lv: p.lv, w: p.weapons.map(w => w.id + w.lv).join(' '), dmgTaken: dmgTaken | 0 }; g.nextLevel(); }
    g.events.length = 0;
  }
  return { ok: false, timeout: true, depth: g.depth, goal: g.goal && g.goal.name, dist: g.goalDist, dbg: { way: way && g.local(way).map(v => +v.toFixed(2)), vel: g.p.vel.map(v => +v.toFixed(2)), xr: xr && [xr.id, xr.visited], path: xf && g.route(xf).trail.slice(0, 4), pos: g.p.pos.map(v => +v.toFixed(2)), guide: g.guide && g.local(g.guide).map(v => +v.toFixed(2)), lock: g.lock && g.lock.type, foes: g.enemies.filter(e => e.alert).map(e => [e.type, e.los, +V.dist(e.pos, g.p.pos).toFixed(1), e.hp | 0]) } };
}
// 每个任务一个子进程，并行执行（最多占用一半核心）
const { spawn } = require('child_process'), os = require('os');
if (process.argv[2] === 'unit') unit();
else if (process.argv[2] === 'bot') console.log(JSON.stringify(bot(+process.argv[3], +process.argv[5] || 5, process.argv[4] === 'god')));
else (async () => {
  const jobs = [['unit']]; for (const m of ['god', 'mortal']) for (let i = 1; i <= 6; i++) jobs.push(['bot', i, m]);
  let bad = 0;
  const work = async () => { for (let j; (j = jobs.shift());) await new Promise(res => {
    let out = ''; const c = spawn(process.execPath, [__filename, ...j.map(String)]);
    c.stdout.on('data', d => out += d); c.stderr.on('data', d => out += d);
    c.on('close', code => { if (code || (j[2] === 'god' && !out.includes('"ok":true')) || out.includes('timeout')) bad++; console.log(j.join(' ') + ': ' + out.trim()); res(); });
  }); };
  await Promise.all(Array.from({ length: Math.max(2, Math.min(6, os.cpus().length >> 1)) }, work));
  console.log(bad ? `✗ ${bad} 项失败` : '✓ 全部通过'); process.exit(bad ? 1 : 0);
})();
