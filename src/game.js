'use strict';
// ───────── 纯逻辑模拟（不依赖 DOM，可在 node 里跑） ─────────
const ENEMY = {
  drone: { name: '正十六胞无人机', hp: 52, r: .55, speed: 3.6, pref: 5.5, cd: 1.8, dmg: 3.8, bspd: 11, burst: 2, score: 10 }, // 一冲一停，双连发
  kamikaze: { name: '五胞自爆体', hp: 30, r: .55, speed: 5.2, pref: 6.5, cd: 9, dmg: 20, score: 8 }, // 盘旋 → 蓄力 → 直线冲刺，撞墙会晕
  turret: { name: '超立方炮台', hp: 90, r: .85, speed: 0, pref: 0, cd: 2.8, dmg: 4.2, bspd: 15, wind: .8, burst: 5, score: 15 }, // 先用瞄准线锁方向，再连射
  heavy: { name: '二十四胞重甲', hp: 230, r: .95, speed: 2.1, pref: 4, cd: 2.5, dmg: 6, bspd: 8, score: 30 }, // 缓慢压近，扇形弹与分裂弹交替
  stalker: { name: '维度潜行者', hp: 78, r: .65, speed: 4.6, pref: 9, cd: 2.8, dmg: 14, bspd: 26, wind: .7, burst: 1, score: 20 }, // 远处狙击，开完枪就横移
  anchor: { name: '相位锚', hp: 290, r: 1.05, speed: 0, pref: 0, cd: 3.4, dmg: 5, bspd: 5.5, score: 50, still: true }, // 旋臂弹幕
  core: { name: '六百胞反应堆', hp: 1100, r: 1.7, speed: 0, pref: 0, cd: 2, dmg: 7, bspd: 6.5, score: 200, still: true },
};
const PR = .38; // 飞船超球半径
const PATHS = [['关', 0], ['短', 6], ['长', 40], ['永久', Infinity]]; // 轨迹档位：保留最近多少秒
// 爆炸用敌人自己的霓虹色
const BOOM = { drone: [.2, 1, .45], kamikaze: [1, .85, .15], turret: [1, .3, .85], heavy: [.55, 1, .15], stalker: [.76, .3, 1], anchor: [1, .84, .15], core: [1, .84, .15] };
const HOME_TIME = 2; // 回城读条秒数
class Game {
  constructor(seed = (Math.random() * 1e9) | 0) {
    this.seed = seed; this.depth = 0; this.score = 0; this.kills = 0; this.time = 0;
    this.state = 'play'; this.events = [];
    this.guideOn = true; this.pathLv = 3; this.easy = false; this.dry = 0; this.killT = [];
    this.p = {
      pos: [0, 0, 0, 0], vel: [0, 0, 0, 0], f: Frame.identity(), hull: 200, maxHull: 200, shield: 100, maxShield: 100, shieldRegen: 16, shieldDelay: 0,
      boost: 1, speed: 6.6, dmgMul: 1, rate: 1, counter: false, counterT: 0, brave: false, ram: false, hawk: false, motion: [0, 0, 0, 0], steady: false, flame: false, nav: false, still: 0, invul: false, moving: false, blockT: 0, areaMul: 1, gimbal: .9, magnet: 1,
      weapons: [{ id: 'pulse', lv: 1, t: 0 }], missions: [], done: {}, recoil: 0, side: 1, turn: null, snap: null, roll: 0, wheel: 0, slide: 0,
    };
    this.nextLevel();
  }
  emit(type, data) { this.events.push({ type, ...data }); }
  msg(text, color, more = '') { this.emit('msg', { text, color, more }); } // more = 说明文字，只在前几次出现

  nextLevel() {
    this.depth++;
    this.level = new Level(this.seed, this.depth);
    const L = this.level, p = this.p, rng = L.rng;
    this.path = { pts: [], edges: [], at: new Map(), has: new Map(), t: [], last: -1 };
    this.enemies = []; this.bullets = []; this.pickups = []; this.parts = []; this.beams = []; this.lights = []; this.strikes = []; this.blasts = []; this.hard = null; this.homeT = 0;
    this.portal = null; this.hole = null; this.doorHp = 45; this.flameT = 0; this.field = null; this.guideField = null; this.guideKey = ''; this.guide = null; this.trail = []; this.guideOpen = false; this.goalDist = 0; this.curAnchor = null;
    this.fieldT = 0; this.guideT = 0; this.lock = null; this.shake = 0; this.hurts = []; this.threats = []; this.nearRoom = L.start;
    p.pos = L.start.c.map(v => v + .5); p.vel = [0, 0, 0, 0]; p.f = Frame.identity(); p.turn = p.snap = null; p.out = false;
    p.shield = p.maxShield; p.wheel = p.slide = p.still = 0; p.invul = false; if (this.depth > 1) p.hull = Math.min(p.maxHull, p.hull + 60);
    for (const r of L.rooms) {
      if (r === L.start) continue;
      if (r === L.core) {
        this.addEnemy('core', r.c.map(v => v + .5), r);
        for (let i = 0; i < 2 + Math.floor(this.depth / 2); i++) this.addEnemy('turret', L.spot(r, 1, 5), r);
        for (let i = 0; i < 2; i++) this.pickups.push(this.mkPickup('hull', L.spot(r, 1, 6)));
        continue;
      }
      if (L.anchorRooms.includes(r)) {
        const c = r.c.map(v => v + .5); L.collide(c, 1);
        this.addEnemy('anchor', c, r);
      }
      let budget = 1.6 + this.depth * .8 + rng() * 1.5 + (r.id > 2 ? .8 : 0);
      if (r.huge) budget = budget * 1.8 + 1.5; // 超大房间敌人更多，奖励也更多
      if (this.depth === 1 && r.hops === 1) budget *= .6; // 第一扇区里紧挨起点的房间少放些敌人
      if (r.id === 1 && this.depth === 1) budget = 1;
      const costs = { drone: 1, kamikaze: .8, turret: 1.5, stalker: 1.7, heavy: 2.8 };
      const pool = ['drone', 'drone', 'kamikaze', 'turret', ...(this.depth > 1 || r.id > 3 ? ['stalker'] : []), ...(this.depth > 1 ? ['heavy'] : [])];
      while (budget >= .8) {
        const t = r.id === 1 && this.depth === 1 ? 'drone' : pool[Math.floor(rng() * pool.length)];
        if (costs[t] > budget + .3) { budget -= .2; continue; }
        budget -= costs[t]; this.addEnemy(t, L.spot(r, 1, 2), r); if (rng() < .08 && !(r.id === 1 && this.depth === 1)) this.rarify(this.enemies[this.enemies.length - 1]);
      }
      if (r.id === 1 && this.depth === 1) this.pickups.push(this.mkPickup('mission', L.spot(r), 'kill'));
      if (L.treasure.includes(r)) this.pickups.push(this.mkPickup('weapon', L.spot(r), r.id === 1 && this.depth === 1 ? 'cannon' : this.rollWeapon(rng)));
      if (r.huge && rng() < .5 && !L.treasure.includes(r)) this.pickups.push(this.mkPickup('weapon', L.spot(r), this.rollWeapon(rng)));
      if (r.huge || rng() < .5) this.pickups.push(this.mkPickup('hull', L.spot(r)));
    }
    if (L.secret) { const id = this.rollMission(rng), at = L.secret.c.map(v => v + .5), k = this.mkPickup(id ? 'mission' : 'weapon', at, id || this.rollWeapon(rng)); k.free = true; this.pickups.push(k); } // 隐藏房间：直接给任务奖励
    const spare = L.rooms.filter(r => r !== L.start && r !== L.core && r.id > 1); // 每个扇区散落 2 个强化任务
    for (let i = 0; i < 2 && spare.length; i++) { const id = this.rollMission(rng), r = spare.splice(Math.floor(rng() * spare.length), 1)[0]; if (id) this.pickups.push(this.mkPickup('mission', L.spot(r), id)); }
    this.anchors = this.enemies.filter(e => e.type === 'anchor');
    this.coreE = this.enemies.find(e => e.type === 'core');
    this.events.length = 0;
    this.emit('level', {});
    this.msg(`第 ${this.depth} 扇区`, '#dcb8ff', ' · 摧毁相位锚，解除反应堆护盾');
  }
  addEnemy(type, pos, room) {
    const d = ENEMY[type], hp = d.hp * (1 + (this.depth - 1) * (type === 'core' ? .5 : .45)), f = Frame.identity();
    if (!d.still) { Frame.turn(f, 'F', 'R', Math.random() * 6); Frame.turn(f, 'F', 'A', Math.random() * 6); }
    this.enemies.push({ type, d, pos: pos.slice(), vel: [0, 0, 0, 0], hp, max: hp, f, room, alert: false, cd: d.cd * (.5 + Math.random()), burst: 0, bt: 0, strafe: V.rand(), st: 0, flash: 0, los: false, lt: Math.random() * .2, phase: 0 });
  }
  // 稀有怪：体型更大、转得更快、血更厚，各有强化招式，必定掉落
  rarify(e) { const d = e.d; e.rare = true; e.size = 1.45; e.d = { ...d, name: '稀有·' + d.name, r: d.r * 1.45, dmg: d.dmg * 1.2, score: d.score * 3 }; e.hp = e.max = e.max * 2.2; return e; }
  mkPickup(type, pos, id, vel) { return { type, pos: pos.slice(), vel: vel || [0, 0, 0, 0], weapon: type === 'weapon' ? id : null, mission: type === 'mission' ? id : null, f: Frame.identity(), t: Math.random() * 6 }; }

  // ── 每帧 ──
  // 阳台外是无限的黑暗：飞到房间边缘就换到虚空坐标，飞回楼边再换回来。画面是连续的
  roam() {
    const p = this.p, L = this.level, q = L.home(p.pos), at = L.inBalcony(q, 0);
    if (!p.out) { if (at && at.out && !L.inBalcony(q, .6)) this.cross(true); } else if (L.inBalcony(q, .8)) this.cross(false);
  }
  cross(out) {
    const p = this.p, d = out ? VOID : -VOID; p.out = out; p.pos = V.mad(p.pos, [0, 0, 0, 1], d);
    if (this.hole) this.hole.pos = V.mad(this.hole.pos, [0, 0, 0, 1], d); // 黑洞照样追出来
    this.path.last = -1; this.hard = this.lock = null; this.fieldT = this.guideT = 0;
  }
  // B：读条 2 秒后回城；再按一次、移动、开火或受伤都会打断
  callHome() { if (this.state !== 'play') return; if (this.homeT > 0) return this.stopHome(); this.homeT = 1e-6; this.homeN = 0; }
  stopHome() { if (this.homeT > 0) { this.homeT = 0; this.msg('回城中断', '#ffb45c'); } }
  channel(dt, inp) {
    if (!(this.homeT > 0)) return; if (inp.fire || inp.move && V.len(inp.move) > .01) return this.stopHome();
    this.homeT += dt; if (this.homeT >= HOME_TIME) { this.homeT = 0; return this.goHome(); }
    if (this.homeT > this.homeN * .25) this.emit('channel', { n: this.homeN++ });
  }
  // 传送回初始房间，姿态也恢复成开局时的朝向
  goHome() {
    const p = this.p, c = this.level.start.c.map(v => v + .5); if (this.state !== 'play') return;
    this.burst(p.pos, [.4, 1, .8], 24, 5); if (p.out) this.cross(false);
    p.pos = c; p.vel = [0, 0, 0, 0]; p.f = Frame.identity(); p.turn = p.snap = null; p.wheel = p.roll = p.slide = p.still = 0; p.invul = false;
    this.hard = this.lock = null; this.path.last = -1; this.fieldT = this.guideT = 0; // 轨迹从这里另起一段，不画传送的直线
    this.emit('morph', {});
  }
  update(dt, inp) {
    if (this.state !== 'play') return;
    dt = Math.min(dt, .034); this.time += dt;
    if (inp.lock) this.toggleLock(); if (!this.hard) this.pullOf = null;
    const p = this.p, from = p.pos; p.counterT -= dt; p.blockT -= dt; this.channel(dt, inp);
    this.steer(dt, inp); this.move(dt, inp); this.updateLock();
    p.motion = V.mul(V.sub(p.pos, from), 1 / dt);
    this.progress('fourth', Math.abs(V.dot(V.sub(p.pos, from), p.f.A)));
    this.progress('move', V.dist(p.pos, from)); this.roam();
    this.stance(dt, inp);
    this.autoFire(dt, inp.fire);
    this.updateFields(dt);
    for (const e of this.enemies) this.ai(e, dt);
    this.separate(); this.updateHole(dt); this.burn(dt);
    this.updateBullets(dt); this.updatePickups(dt); this.updateFx(dt);
    this.enemies = this.enemies.filter(e => e.hp > 0);
    if (this.portal) {
      this.portal.t += dt; Frame.turn(this.portal.f, 'R', 'A', dt); Frame.turn(this.portal.f, 'F', 'U', dt * .7);
      if (V.dist(this.portal.pos, this.p.pos) < 1.3) { this.state = this.depth === 5 ? 'win' : 'clear'; this.emit('portal', {}); }
    }
  }
  // 裂墙：挨够子弹就碎，露出隐藏房间
  hitDoor(pos, dmg) {
    const L = this.level; this.burst(pos, NEON.Y, 5, 3); if ((this.doorHp -= dmg) > 0) return this.emit('doorhit', {});
    L.openDoor(); this.guideKey = ''; this.fieldT = 0; this.shake = Math.min(1, this.shake + .6);
    for (const i of L.secret.door) this.burst(L.centerOf(i), i % 2 ? NEON.Y : [.8, .75, .85], 5, 4);
    this.emit('door', {}); this.msg('隐藏房间', '#ffe14d');
  }
  // 黑洞：拿走隐藏房间的奖励后成形，直线穿墙缓缓追来。不是敌人：没有血量，不能锁定，也打不到
  updateHole(dt) {
    const s = this.level.secret, p = this.p, h = this.hole;
    const gift = this.pickups.find(k => k.free); // 隐藏房间的奖励只要没被拿走就一直响，但只有在与它相邻的房间（以及裂墙后的通道和隐藏房间里）才听得到，越近越响、越急；墙没碎时声音从裂墙传来
    const here = gift && s && this.level.roomAt(p.pos), near = gift && s && (here === s.link.a || here === s || !here && p.pos.every((v, i) => Math.abs(v - s.link.box.c[i] - .5) <= s.link.box.h[i] + .6));
    if (near && (this.callT = (this.callT || 0) - dt) <= 0) { const pos = s && !s.open ? s.doorAt : gift.pos, d = V.dist(pos, p.pos); this.callT = clamp(.9 + d * .06, .9, 2.6); this.emit('glint', { pos, dist: d }); }
    if (s && !s.open && (this.glintT = (this.glintT || 0) - dt) <= 0) { // 靠近裂墙时有金色碎光
      this.glintT = .22; const d = V.dist(s.doorAt, p.pos);
      if (d < 9) { const i = s.door[Math.floor(Math.random() * s.door.length)], c = V.lerp(this.level.centerOf(i), s.link.a.c.map(v => v + .5), .12); if (!this.level.solidAt(c)) this.burst(c, NEON.Y, 1, .5); }
    }
    if (!h) return;
    h.t += dt; const to = V.sub(p.pos, h.pos), d = V.len(to), grow = clamp(h.t / 3, 0, 1); h.r = Math.min(1.5, .18 * grow + Math.max(0, h.t - 3) * .006); // 刚出现只有拳头大，约 3 分半长到最大
    const bite = h.r * 3 + .4, pull = h.r * 6 + .6; // 伤害与引力范围都随体积增长
    if ((h.hum -= dt) <= 0) { h.hum = 1.5; this.emit('hole', { pos: h.pos, dist: d }); }
    if (grow < 1) return;
    h.pos = V.mad(h.pos, to, Math.min(1, (this.easy ? 1 : 1.2) * dt / (d || 1)));
    if (d < pull && d > .3) { const a = p.f.A, k = V.mad(to, a, -V.dot(to, a)); p.vel = V.mad(p.vel, k, -6 * Math.min(1, h.r + .2) * (1 - d / pull) * dt / d); } // 引力只在切片内拉扯
    if ((h.bite = (h.bite || 0) - dt) > 0) return; h.bite = .2;
    const dmg = q => .2 * (18 + 62 * (1 - q / bite)) * Math.min(1.2, .5 + .5 * h.r); if (d < bite) this.hurt(dmg(d), h.pos, null, true);
    for (const e of this.enemies.slice()) { // 对敌人一视同仁；护盾还在的反应堆除外
      const q = Math.max(0, V.dist(e.pos, h.pos) - e.d.r); if (e.hp > 0 && q < bite && !(e.type === 'core' && !this.coreOpen())) this.damage(e, dmg(q), e.pos, true);
    }
  }
  // 【尾焰】：12 秒内飞过、且还看得见的轨迹持续灼烧敌人
  burning(t) { return this.p.flame && this.time - t < 12 && this.pathFade(t) > 0; }
  burn(dt) {
    if (!this.p.flame || (this.flameT -= dt) > 0) return; this.flameT = .25;
    const P = this.path, hot = P.pts.filter((q, i) => this.burning(P.t[i])); if (!hot.length) return;
    for (const e of this.enemies.slice()) {
      if (e.hp <= 0 || e.type === 'core' && !this.coreOpen()) continue;
      const q = hot.find(q => V.dist(q, e.pos) < e.d.r + .6); if (q) this.damage(e, 9 * this.p.dmgMul * (1 + .4 * (this.depth - 1)), e.pos);
    }
    for (let i = 0; i < 3; i++) this.burst(hot[Math.floor(Math.random() * hot.length)], [1, .7, .1], 1, .6);
  }
  // 是否静止（转动视角不算移动）；【沉稳】：不移动也不开火满 1 秒后无敌，移动才会解除
  stance(dt, inp) {
    const p = this.p; p.moving = V.len(inp.move || [0, 0, 0, 0]) > .05 || Math.abs(p.slide) > .02 || V.len(p.vel) > 1;
    if (p.moving) { p.still = 0; p.invul = false; for (const m of p.missions) if (MISSIONS[m.id].still) m.n = 0; return; }
    if (p.invul) return;
    p.still = inp.fire ? 0 : p.still + dt;
    if (p.steady && p.still >= 1) { p.invul = true; this.emit('lock', {}); }
  }
  local(pos) { return Frame.local(this.p.f, V.sub(pos, this.p.pos)); }

  // 简单模式：第四轴固定为世界 w 轴，看到的切片永远互相平行
  setEasy(on) {
    const p = this.p, f = p.f; this.easy = on; p.turn = p.snap = null; p.wheel = p.slide = 0; if (!on) return;
    const T = [0, 0, 0, f.A[3] < 0 ? -1 : 1], c = clamp(V.dot(f.A, T), -1, 1);
    if (c < 1 - 1e-9) { Frame.turnWorld(f, f.A.slice(), V.norm(V.mad(T, f.A, -c)), Math.acos(c)); this.emit('morph', {}); }
    this.flatten();
  }
  flatten() { const f = this.p.f; f.R[3] = f.U[3] = f.F[3] = 0; Frame.ortho(f); }
  // 简单模式：当前房间里通往第四维的入口。pos 在玩家所在切片内，up=true 表示滚轮向上（ANA）
  passages() {
    if (!this.easy) return [];
    const p = this.p, L = this.level, cur = L.roomAt(p.pos), out = [], s = p.f.A[3] < 0 ? -1 : 1;
    for (const l of L.secret && L.secret.open ? [...L.links, L.secret.link] : L.links) {
      if (l.axis !== 3) continue;
      const pos = [l.lane[0] + .5, l.lane[1] + .5, l.lane[2] + .5, p.pos[3]], inside = [0, 1, 2].every(i => Math.abs(p.pos[i] - pos[i]) < 1.5), w = p.pos[3];
      const mid = !cur && inside && w > Math.min(l.a.c[3], l.b.c[3]) && w < Math.max(l.a.c[3], l.b.c[3]) + 1; // 正在通路中间：两头都提示
      for (const [from, to] of [[l.a, l.b], [l.b, l.a]]) if (from === cur || mid) out.push({ pos, up: (to.c[3] - from.c[3]) * s > 0, to, inside, mid });
    }
    for (const q of out) q.pair = out.some(o => o.up !== q.up && o.pos.every((v, i) => v === q.pos[i])); // 两个方向在同一位置
    return out;
  }
  // 【导航】：当前房间（或所在走廊）的每条通道口在哪、通向谁。没打碎的裂墙不在内
  exits() {
    const L = this.level, p = this.p.pos, all = L.secret && L.secret.open ? [...L.links, L.secret.link] : L.links, cur = L.roomAt(p);
    const mouth = (l, r, k) => { const o = r === l.a ? l.b : l.a, s = Math.sign(o.c[l.axis] - r.c[l.axis]); return l.lane.map((v, i) => (i === l.axis ? r.c[i] + s * (r.h[i] + k) : v) + .5); };
    if (cur) return all.filter(l => l.a === cur || l.b === cur).map(l => ({ pos: mouth(l, cur, 1), to: l.a === cur ? l.b : l.a, axis: l.axis }));
    const l = all.find(l => p.every((v, i) => Math.abs(v - l.box.c[i] - .5) <= l.box.h[i] + .6)); // 在走廊里：两头
    return l ? [l.a, l.b].map(r => ({ pos: mouth(l, r, 0), to: r, axis: l.axis })) : [];
  }
  // 锁定的牵引：刚锁上时缓缓转过去（起步柔和，最快约 75°/秒），对齐之后才紧跟目标
  pull(id, ang, k, cap, dt) {
    if (this.pullOf !== this.hard) { this.pullOf = this.hard; this.pullAt = this.time; this.held = {}; }
    const age = this.time - this.pullAt + dt; ang = Math.max(0, ang); if (ang < .05) this.held[id] = true;
    if (!this.held[id]) { k = Math.min(k, 6); cap = Math.min(cap, 1.3 * Math.min(1, age / .35) + Math.max(0, age - 3)); } // 追不上快速目标时逐渐加力
    return Math.min(ang * (1 - Math.exp(-k * dt)), dt * cap);
  }
  // 只在切片内转向，把机头对准目标在当前切片里的投影
  focus(t, dt, k = 9) {
    const f = this.p.f, l = this.local(t), h = Math.hypot(l[0], l[1]); if (Math.hypot(h, l[2]) < .4) return;
    const u = h > 1e-4 ? [l[0] / h, l[1] / h, 0, 0] : [1, 0, 0, 0], ang = Math.atan2(h, l[2]);
    Frame.turnWorld(f, f.F.slice(), Frame.world(f, u), this.hard ? this.pull('aim', ang, k, 4.5, dt) : Math.min(ang * (1 - Math.exp(-k * dt)), dt * 4.5)); this.p.snap = null;
  }
  steerEasy(dt, inp) {
    const p = this.p, f = p.f;
    Frame.turn(f, 'F', 'R', inp.yaw || 0); Frame.turn(f, 'F', 'U', inp.pitch || 0);
    p.roll += ((inp.roll || 0) * 2.4 - p.roll) * (1 - Math.exp(-10 * dt)); Frame.turn(f, 'U', 'R', p.roll * dt);
    if (inp.yaw || inp.pitch || inp.roll) p.snap = null;
    if (inp.wheel) p.slide = clamp(p.slide + inp.wheel * 24 / Math.PI * .5, -3, 3); // 每格滚轮沿第四轴平移半个体素
    if (inp.quick) this.msg('', '#ffe14d', '简单模式用滚轮沿第四轴平移');
    if (inp.level) { p.snap = Frame.snapped(f); this.emit('morph', {}); }
    if (p.snap) { Frame.approach(f, p.snap, 1 - Math.exp(-9 * dt)); if (V.dist(f.F, p.snap.F) + V.dist(f.U, p.snap.U) < .004) p.snap = null; }
    const t = this.hard ? this.hard.pos : inp.align ? this.lock ? this.lock.pos : this.guide : null;
    if (t) this.focus(t, dt, this.hard && this.auto ? 4 : 9); // 鹰眼的牵引更轻，随时能甩开
    this.flatten();
  }
  steer(dt, inp) {
    if (this.easy) return this.steerEasy(dt, inp);
    const p = this.p, f = p.f;
    Frame.turn(f, 'F', 'R', inp.yaw || 0); Frame.turn(f, 'F', 'U', inp.pitch || 0);
    p.roll += ((inp.roll || 0) * 2.4 - p.roll) * (1 - Math.exp(-10 * dt)); if (inp.roll) p.snap = null;
    Frame.turn(f, 'U', 'R', p.roll * dt);
    // 滚轮：平滑地在 前↔ANA 平面内旋转（锁定时忽略，避免按中键时误滚）
    if (inp.wheel && !this.hard) { p.wheel = clamp(p.wheel + inp.wheel, -Math.PI, Math.PI); p.snap = null; }
    if (p.wheel) { const a = p.wheel * (1 - Math.exp(-13 * dt)); Frame.turn(f, 'F', 'A', a); p.wheel -= a; if (Math.abs(p.wheel) < 1e-3) p.wheel = 0; }
    Frame.turn(f, 'F', 'A', inp.turnA || 0); Frame.turn(f, 'U', 'A', inp.tiltA || 0);
    if (inp.yaw || inp.pitch || inp.turnA || inp.tiltA) p.snap = null;
    if (inp.quick && !p.turn) { p.turn = { s: inp.quick, left: Math.PI / 2 }; p.snap = null; p.wheel = 0; this.hard = null; this.emit('morph', {}); }
    if (p.turn) {
      const a = Math.min(p.turn.left, dt * 3.6 * (.35 + Math.min(1, p.turn.left)));
      Frame.turn(f, 'F', 'A', a * p.turn.s); p.turn.left -= a;
      if (p.turn.left < 1e-4) p.turn = null;
    }
    if (inp.level) { p.snap = Frame.snapped(f); p.turn = null; this.emit('morph', {}); }
    if (p.snap) { Frame.approach(f, p.snap, 1 - Math.exp(-9 * dt)); if (V.dist(f.F, p.snap.F) + V.dist(f.U, p.snap.U) + V.dist(f.R, p.snap.R) < .004) p.snap = null; }
    if (this.hard && this.hard.d) this.assist(this.hard, dt); else if (this.hard) this.track(this.hard.pos, dt);
    else if (inp.align) {
      const t = this.lock ? this.lock.pos : this.guide; // 把目标旋进当前 3D 切片
      if (t) this.rotateInto(t, dt * 2.8);
    }
    Frame.ortho(f);
  }
  // 锁定敌人：只负责第四轴（把它转进当前切片）并让它留在视野里，准星要玩家自己瞄
  assist(e, dt) {
    const f = this.p.f, ang = this.rotateInto(e.pos, 0); this.rotateInto(e.pos, this.pull('ana', Math.abs(ang), 12, 2.8, dt));
    const l = this.local(e.pos), h = Math.hypot(l[0], l[1]), scr = Math.atan2(h, l[2]);
    if (scr > .3 && h > 1e-4 && !this.auto) Frame.turnWorld(f, f.F.slice(), Frame.world(f, [l[0] / h, l[1] / h, 0, 0]), this.pull('aim', scr - .3, 9, 4, dt));
    this.p.snap = null; this.p.wheel = 0;
  }
  // 锁定掉落物：沿 4D 最短弧把机头转向目标，目标因此同时居中并落入切片
  track(t, dt) {
    const f = this.p.f, d = V.norm(V.sub(t, this.p.pos)), c = clamp(V.dot(d, f.F), -1, 1), v = V.mad(d, f.F, -c), l = V.len(v);
    if (l < 1e-4 || V.dist(t, this.p.pos) < .5) return;
    const ang = Math.atan2(l, c);
    Frame.turnWorld(f, f.F.slice(), V.mul(v, 1 / l), this.pull('aim', ang, 9, 4.5, dt));
    this.p.snap = null; this.p.wheel = 0;
  }
  // 选锁定目标：有视线的敌人或掉落物，优先靠近准星（按投影位置，线框幽灵也算）与距离近的
  pickTarget(auto) {
    let best = null, bs = 1e9;
    const consider = (o, bias) => {
      const l = this.local(o.pos), d = V.len(l); if (d > 30) return;
      const h = Math.hypot(l[0], l[1], l[2]), scr = Math.atan2(Math.hypot(l[0], l[1]), l[2]), ana = Math.atan2(Math.abs(l[3]), h);
      const s = scr * 1.2 + ana * .4 + d * .12 + bias * Math.min(1, scr / .3); // 准星直接指着掉落物时不减分
      if (s < bs && (bias === 0 || this.level.los(this.p.pos, o.pos))) { bs = s; best = o; }
    };
    for (const e of this.enemies) if (e.hp > 0 && e.los && (!auto || e.alert) && !(e.type === 'core' && !this.coreOpen())) consider(e, 0);
    if (!auto) for (const k of this.pickups) if (this.wants(k)) consider(k, .5);
    return best;
  }
  wants(k) { return !(k.type === 'hull' && this.p.hull >= this.p.maxHull); }
  toggleLock() {
    if (this.hard) { this.hawkSkip = this.auto ? this.hard : null; this.hard = null; this.emit('unlock', {}); return; }
    this.hard = this.pickTarget(false); this.lostT = 0; this.auto = false;
    if (this.hard && this.hard.d) for (const m of this.p.missions) if (MISSIONS[m.id].free) m.n = 0;
    if (this.hard) { this.p.turn = null; this.emit('lock', {}); } else { this.emit('empty', {}); }
  }
  rotateInto(t, maxAng) {
    const f = this.p.f, l = this.local(t), h = Math.hypot(l[0], l[1], l[2]);
    if (h < .05 && Math.abs(l[3]) < .05) return 0;
    const dir = h < .05 ? [0, 0, 1] : [l[0] / h, l[1] / h, l[2] / h], ang = Math.atan2(l[3], h);
    Frame.turnWorld(f, Frame.world(f, [...dir, 0]), f.A.slice(), clamp(ang, -maxAng, maxAng));
    return ang;
  }
  move(dt, inp) {
    const p = this.p, m = inp.move || [0, 0, 0, 0], l = Math.max(1, V.len(m));
    p.boosting = !!(inp.boost && p.boost > .02 && V.len(m) > .1 && !p.boostLock);
    p.boost = clamp(p.boost + dt * (p.boosting ? -.45 : .3), 0, 1);
    if (p.boost < .03) p.boostLock = true; if (p.boost > .3 || !inp.boost) p.boostLock = false;
    const drag = 3.2, acc = p.speed * drag * (p.boosting ? 1.75 : 1);
    p.vel = V.mad(p.vel, Frame.world(p.f, m), acc / l * dt);
    p.vel = V.mul(p.vel, Math.exp(-drag * dt));
    const steps = Math.ceil(V.len(p.vel) * dt / .25) || 1;
    for (let i = 0; i < steps; i++) { p.pos = V.mad(p.pos, p.vel, dt / steps); this.level.collide(p.pos, PR, p.vel); }
    if (p.slide) { // 滚轮平移：撞墙就停
      const d = p.slide * (1 - Math.exp(-12 * dt)), n = Math.ceil(Math.abs(d) / .2), from = p.pos;
      for (let i = 0; i < n; i++) { p.pos = V.mad(p.pos, p.f.A, d / n); this.level.collide(p.pos, PR, p.vel); }
      p.slide = Math.abs(p.slide) < .004 || V.dot(V.sub(p.pos, from), p.f.A) / d < .3 ? 0 : p.slide - d;
    }
    this.track4();
    const r = this.level.roomAt(p.pos); if (r && r === this.level.core) this.progress('core', 1);
    if (r) { this.nearRoom = r; if (!r.visited) { r.visited = true; this.emit('room', { r }); if (r !== this.level.start) this.progress('room', 1); } }
    p.shieldDelay -= dt; if (p.shieldDelay <= 0) p.shield = Math.min(p.maxShield, p.shield + p.shieldRegen * dt);
  }
  // 飞行轨迹：每个体素最多一个点，走回头路会并入旧点，所以是一张图而不是越缠越乱的线
  track4() {
    if (this.p.out) return; // 虚空里不记轨迹
    const P = this.path, pos = this.p.pos, last = P.pts[P.last];
    if (last && V.dist(last, pos) < .75) { P.t[P.last] = this.time; return; }
    const cell = this.level.idxOf(pos); let i = P.at.get(cell);
    if (i === undefined) { i = P.pts.length; P.pts.push(pos.slice()); P.at.set(cell, i); }
    P.t[i] = this.time;
    if (last && i !== P.last) { const k = Math.min(i, P.last) * 65536 + Math.max(i, P.last); const e = P.has.get(k); if (e) e[2] = this.time; else { const q = [P.last, i, this.time]; P.has.set(k, q); P.edges.push(q); } }
    P.last = i;
  }
  // 某时刻经过的轨迹现在的可见度：短/长档会像尾气一样逐渐消散
  pathFade(t) { const L = PATHS[this.pathLv][1]; return L === Infinity ? 1 : L ? clamp((L - this.time + t) / (L * .5), 0, 1) : 0; }
  // 万向节锁定：准星附近（按投影位置）且 ana 夹角在允许范围内的目标
  updateLock() {
    const p = this.p; let best = null, bs = 1e9;
    if (this.hard) { // 目标死亡或丢失视线 → 自动换下一个，没有就解除
      const h = this.hard, item = !h.d, los = item ? this.level.los(p.pos, h.pos) : h.los;
      this.lostT = los ? 0 : (this.lostT || 0) + 1 / 60;
      if (item) { if (h.taken || this.lostT > 1.2) { this.hard = null; this.emit('unlock', {}); } } // 掉落物：捡到即解除
      else if (this.auto && (h.hp <= 0 || this.lostT > 1.2 || this.offView(h) > .3 + h.d.r / V.dist(h.pos, p.pos))) { this.hard = null; this.auto = false; }
      else if (h.hp <= 0 || this.lostT > 1.2) { this.hard = this.pickTarget(true); this.lostT = 0; this.emit(this.hard ? 'lock' : 'unlock', {}); }
    }
    for (const e of this.enemies) {
      const l = this.local(e.pos), h = Math.hypot(l[0], l[1], l[2]);
      e.l = l;
      if (l[2] < .3 || h > 34) continue;
      const scr = Math.atan2(Math.hypot(l[0], l[1]), l[2]), ana = Math.atan2(Math.abs(l[3]), h);
      e.anaAng = ana;
      if (scr > .2 + e.d.r / h || !e.los) continue;
      const s = scr + ana * .3 + (ana > p.gimbal ? 1 : 0) - (e === this.lock ? .03 : 0);
      if (s < bs) { bs = s; best = e; }
    }
    this.hawkEye();
    if (this.hard && this.hard.d) best = this.hard.l[2] > .3 ? this.hard : null;
    this.lock = best; this.lockOk = !!best && Math.abs(best.l[3]) < best.d.r + .1; // 第四轴偏离超过半径就打不中
    this.onTarget = this.lockOk && best.l[2] > 0 && Math.hypot(best.l[0], best.l[1], best.l[3]) < best.d.r + .1;
  }
  // 弹道始终沿机头方向、留在当前切片内；锁定目标只决定双炮口在多远处汇聚
  // 【鹰眼】：准星压在敌人（含半透明投影）上 0.12 秒就自动锁定；手动解除过的，要先移开准星才会再锁
  hawkEye() {
    if (!this.p.hawk || this.hard) { this.hawkT = 0; return; }
    let best = null, bd = 30;
    for (const e of this.enemies) if (e.hp > 0 && e.los && e.l && e.l[2] > .3 && e.l[2] < bd && Math.hypot(e.l[0], e.l[1]) < e.d.r + .15 && !(e.type === 'core' && !this.coreOpen())) { best = e; bd = e.l[2]; }
    if (best !== this.hawkSkip) this.hawkSkip = null;
    if (!best || best === this.hawkSkip || best !== this.hawkE) { this.hawkE = best; this.hawkT = 0; return; }
    if ((this.hawkT += 1 / 60) > .12) { this.hard = best; this.auto = true; this.lostT = 0; this.hawkT = 0; this.p.turn = null; this.emit('lock', {}); }
  }
  aimPoint() {
    const p = this.p, wall = this.level.raycast(p.pos, p.f.F, 40);
    return V.mad(p.pos, p.f.F, Math.max(2, Math.min(wall, this.lock ? this.lock.l[2] : 25)));
  }
  autoFire(dt, trigger) {
    const p = this.p; p.recoil *= Math.exp(-12 * dt);
    for (const s of this.strikes) { s.t -= dt; if (s.t <= 0) this.blast(s.pos, s.r, s.dmg, s.color); }
    this.strikes = this.strikes.filter(s => s.t > 0);
    // 按住左键才开火；foes 只供闪电链与范围武器挑选目标
    const foes = this.enemies.filter(e => e.hp > 0 && e.los).map(e => ({ e, d: V.dist(e.pos, p.pos) })).filter(q => q.d < (q.e.alert ? 26 : 15)).sort((a, b) => a.d - b.d).map(q => q.e);
    for (const w of p.weapons) {
      w.t -= dt; if (w.t > 0) continue;
      if (!trigger) { w.t = 0; continue; }
      const W = WEAPONS[w.id], s = W.stat(w.lv); w.cd = s.cd / p.rate;
      if (this.fireWeapon(w.id, W, s, foes)) { w.t = w.cd * (.95 + Math.random() * .1); this.emit('shoot', { w: w.id }); } else w.t = .15;
    }
  }
  fireWeapon(id, W, s, foes) {
    const p = this.p, dmg = s.dmg * p.dmgMul, A = p.areaMul;
    const shot = (from, d, o) => this.bullets.push({ pos: from.slice(), vel: V.mul(d, s.speed), r: s.size * A, dmg, mine: true, life: s.bounce ? 4 : 2.6, color: W.color, bounce: s.bounce || 0, pierce: s.pierce || 0, hits: new Set(), A: p.f.A.slice(), trail: id === 'ricochet', ...o });
    if (W.kind === 'front') {
      p.recoil = 1; p.side = -p.side;
      const from = V.add(p.pos, Frame.world(p.f, [.2 * p.side, -.16, .2, 0])), aim = V.norm(V.sub(this.aimPoint(), from));
      this.light(from, W.color, 4, .06);
      if (id === 'rail' || id === 'lance') { this.rail(from, aim, dmg, s.size * A, W.color, s.range); return true; }
      for (let i = 0; i < s.n; i++) {
        let d = aim, o = from;
        if (id === 'pulse' && s.n > 1) o = V.mad(from, p.f.R, (i - (s.n - 1) / 2) * .16);
        d = V.norm(V.mad(d, this.flat(), s.spread * Math.sqrt(Math.random()) * 1.4)); shot(o, d, { splash: s.splash ? s.splash * A : 0 });
      }
      return true;
    }
    if (id === 'arc') {
      let at = p.pos, hit = new Set();
      for (let i = 0; i < s.n; i++) {
        let b = null, bd = i ? 6 : s.range;
        for (const e of foes) { const d = V.dist(e.pos, at) - e.d.r; if (!hit.has(e) && d < bd && (i || this.offNose(e) < .14 + e.d.r / (d + e.d.r)) && !(e.type === 'core' && !this.coreOpen()) && (!i || this.level.los(at, e.pos))) { b = e; bd = d; } }
        if (!b) break;
        const a = i ? at : V.mad(p.pos, p.f.U, -.25), pts = [a]; // 锯齿电弧
        for (let k = 1; k < 5; k++) pts.push(V.mad(V.lerp(a, b.pos, k / 5), V.rand(), .28)); pts.push(b.pos);
        for (let k = 0; k < 5; k++) this.beams.push({ a: pts[k], b: pts[k + 1], life: .22, max: .22, color: W.color, thin: true });
        hit.add(b); at = b.pos.slice(); this.damage(b, dmg, at);
      }
      return hit.size > 0;
    }
    if (id === 'meteor') { // 一半落点靠近切片内的随机敌人，其余在切片内完全随机
      const near = foes.filter(e => Math.abs(this.local(e.pos)[3]) < 1.2);
      for (let i = 0; i < s.n; i++) {
        const q = near.length && Math.random() < .5, o = q ? near[Math.floor(Math.random() * near.length)].pos : p.pos, d = this.flat();
        const t = Math.min(this.level.raycast(o, d, 40) - .2, q ? Math.random() * 1.8 : 2.5 + Math.random() * (s.range - 2.5));
        this.strikes.push({ pos: V.mad(o, d, Math.max(0, t)), t: .35 + i * .09, r: s.splash * A, dmg, color: W.color });
      }
      return true;
    }
    const near = foes.filter(e => Math.abs(this.local(e.pos)[3]) < e.d.r + .1);
    for (let i = 0; i < s.n; i++) { // nova：当前切片内向四周齐射，一半大致偏向切片内的敌人
      let d = this.flat(); if (i & 1 && near.length) d = V.norm(V.mad(V.norm(V.sub(near[Math.floor(Math.random() * near.length)].pos, p.pos)), d, .4));
      shot(p.pos, d, { bounce: 1 });
    }
    return true;
  }
  flat() { const a = V.rand(), f = this.p.f; return V.norm(V.mad(a, f.A, -V.dot(a, f.A))); } // 当前切片内的随机方向
  offView(e) { const l = this.local(e.pos); return Math.atan2(Math.hypot(l[0], l[1]), l[2]); } // 画面上与准星的夹角（不计第四轴）
  offNose(e) { return Math.acos(clamp(V.dot(V.norm(V.sub(e.pos, this.p.pos)), this.p.f.F), -1, 1)); } // 与机头的 4D 夹角
  blast(pos, r, dmg, color, skip) {
    this.blasts.push({ pos: pos.slice(), r, life: .32, max: .32, color }); this.explode(pos, color, r * .4);
    for (const e of this.enemies) if (e !== skip && e.hp > 0) { const d = V.dist(e.pos, pos) - e.d.r; if (d < r) this.damage(e, dmg * (1 - .5 * Math.max(0, d) / r), e.pos); }
  }
  rail(from, d, dmg, size, color, range) {
    const wall = this.level.raycast(from, d, 60), t = Math.min(wall, range || 60), end = V.mad(from, d, t);
    for (const e of this.enemies) {
      const k = clamp(V.dot(V.sub(e.pos, from), d), 0, t);
      if (V.dist(V.mad(from, d, k), e.pos) < e.d.r + size) this.damage(e, dmg, V.mad(from, d, k));
    }
    if (t === wall && this.level.doorAt(V.mad(from, d, t + .02))) this.hitDoor(end, dmg);
    this.beams.push({ a: from, b: end, life: range ? .1 : .35, max: range ? .1 : .35, color }); if (!range) this.burst(end, color, 8, 3); else if (t === wall) this.burst(end, color, 1, 2);
  }
  // ── 成长 ──
  // 还没有的武器更容易出现
  rollWeapon(rng = Math.random) { const ids = Object.keys(WEAPONS), w = id => KIND[WEAPONS[id].kind][2] * (this.weaponLv(id) ? this.weaponLv(id) < MAXLV ? 1 : 0 : 3); let q = rng() * ids.reduce((a, id) => a + w(id), 0); return ids.find(id => (q -= w(id)) < 0) || ids[0]; }
  // 不会与进行中、或已经掉在地上的任务重复；没有可选的就返回 null
  rollMission(rng = Math.random) {
    const p = this.p, ids = Object.keys(MISSIONS).filter(id => (p.done[id] || 0) < (MISSIONS[id].once ? 1 : MISSION_MAX) && !p.missions.some(m => m.id === id) && !this.pickups.some(k => k.mission === id));
    return ids.length ? ids[Math.floor(rng() * ids.length)] : null;
  }
  missionGoal(id) { return MISSIONS[id].goal + MISSIONS[id].step * (this.p.done[id] || 0); }
  gainMission(id) {
    const m = { id, n: 0, goal: this.missionGoal(id) }; if (this.p.missions.some(q => q.id === id)) return;
    this.p.missions.push(m); this.msg(MISSIONS[id].text(m.goal), '#ffe14d');
    if (id === 'arsenal') this.progress('arsenal', 0);
  }
  // 推进所有对应的任务
  progress(kind, k) {
    const p = this.p; if (!p.missions.length) return;
    for (const m of p.missions) {
      const D = MISSIONS[m.id]; if (D.kind !== kind || D.still && p.moving || D.free && this.hard && this.hard.d) continue;
      m.n = kind === 'arsenal' ? p.weapons.length : kind === 'combo' ? k : m.n + k;
      if (m.n < m.goal) continue;
      m.over = true; p.done[m.id] = (p.done[m.id] || 0) + 1; D.f(p);
      this.msg(D.reward, '#5dff8f', D.desc ? ' ' + D.desc : ''); this.emit('mission', {});
    }
    p.missions = p.missions.filter(m => !m.over);
  }
  // 反击：电击打中自己的近处敌人；它已经死了（自爆）就换成最近的敌人。可以打到切片外
  counter(by) {
    const p = this.p, near = e => e.hp > 0 && V.dist(e.pos, p.pos) - e.d.r < 7 && !(e.type === 'core' && !this.coreOpen()) && this.level.los(p.pos, e.pos);
    if (!p.counter || p.counterT > 0) return;
    const e = by && near(by) ? by : by && by.hp > 0 ? null : this.enemies.filter(near).sort((a, b) => V.dist(a.pos, p.pos) - V.dist(b.pos, p.pos))[0]; if (!e) return;
    p.counterT = .5; const a = V.mad(p.pos, p.f.U, -.25), color = [1, .86, .2];
    for (let j = 0; j < 3; j++) { const pts = [a]; for (let k = 1; k < 5; k++) pts.push(V.mad(V.lerp(a, e.pos, k / 5), V.rand(), .3)); pts.push(e.pos.slice()); for (let k = 0; k < 5; k++) this.beams.push({ a: pts[k], b: pts[k + 1], life: .3, max: .3, color, thin: true }); }
    this.burst(e.pos, color, 14, 5); this.emit('counter', {}); this.damage(e, 45 * p.dmgMul * (1 + .4 * (this.depth - 1)), e.pos.slice());
  }
  weaponLv(id) { const w = this.p.weapons.find(w => w.id === id); return w ? w.lv : 0; }
  gainWeapon(id) {
    const p = this.p; if (this.weaponLv(id) >= MAXLV) { const o = Object.keys(WEAPONS).filter(k => this.weaponLv(k) < MAXLV); if (!o.length) { p.hull = Math.min(p.maxHull, p.hull + 80); return this.msg('武器已全部满级，船体 +80', '#5dff8f'); } id = o[Math.floor(Math.random() * o.length)]; }
    let w = p.weapons.find(w => w.id === id); if (w) w.lv++; else p.weapons.push(w = { id, lv: 1, t: 0 });
    this.msg(w.lv === 1 ? WEAPONS[id].name : `${WEAPONS[id].name} Lv${w.lv}`, KIND[WEAPONS[id].kind][1], w.lv === 1 ? ' ' + WEAPONS[id].desc : '');
    this.progress('arsenal', 0);
  }

  updateFields(dt) {
    this.fieldT -= dt; this.guideT -= dt;
    if (this.fieldT <= 0) { this.fieldT = .45; this.field = this.level.flow(this.field, this.p.pos, 20); }
    if (this.p.out) { this.goal = null; this.guide = null; this.trail = []; return; } // 虚空里没有路可指
    // 导航：到当前目标的 4D 最短路径
    const o = this.objective(); this.goal = o;
    if (!this.guideOpen) { // 先自由探索：探明一半房间，或摧毁全部相位锚后才开启导航
      if (this.explored() < this.exploreGoal() && !this.coreOpen()) return;
      this.guideOpen = true; this.emit('guide', {}); this.msg('目标指引已开启', '#5dff8f', '：跟着光点与 ◇ 走（N 开关）');
    }
    if (o && o.key !== this.guideKey) { this.guideKey = o.key; this.guideField = this.level.flow(this.guideField, o.pos); this.guideT = 0; }
    if (this.guideT <= 0 && o) {
      this.guideT = .12; this.goalDist = this.guideField.d[this.level.idxOf(this.p.pos)];
      const r = this.route(this.guideField); this.trail = r.trail; this.guide = r.guide;
      if (V.dist(this.p.pos, o.pos) < 9 && this.level.los(this.p.pos, o.pos)) this.guide = o.pos;
    }
  }
  explored() { return this.level.rooms.filter(r => r.visited).length; }
  exploreGoal() { return Math.ceil(this.level.rooms.length / 2); }
  route(field) { // 沿距离场取接下来的路径，以及其中最远的可直视点
    const trail = []; let i = this.level.idxOf(this.p.pos), guide = null;
    for (let k = 0; k < 26; k++) { i = this.level.next(field, i); if (i < 0) break; trail.push(this.level.centerOf(i)); }
    if (this.level.cells[this.level.idxOf(this.p.pos)] < 16) for (const c of trail) { const d = V.sub(c, this.p.pos), l = V.len(d); if (l < 1e-6 || this.level.raycast(this.p.pos, V.mul(d, 1 / l), l, true) >= l) guide = c; }
    return { trail, guide: guide || trail[0] || null };
  }
  objective() {
    if (this.portal) return { key: 'portal', pos: this.portal.pos, name: '传送门' };
    const an = this.anchors.filter(a => a.hp > 0);
    if (an.length) { // 锁定当前目标直到其被摧毁，避免来回跳
      if (!this.curAnchor || !an.includes(this.curAnchor)) {
        const f = this.level.flow(null, this.p.pos).d; this.curAnchor = an.sort((a, b) => f[this.level.idxOf(a.pos)] - f[this.level.idxOf(b.pos)])[0];
      }
      return { key: 'a' + this.anchors.indexOf(this.curAnchor), pos: this.curAnchor.pos, name: `相位锚 ×${an.length}` };
    }
    return this.coreE && this.coreE.hp > 0 ? { key: 'core', pos: this.coreE.pos, name: '反应堆' } : null;
  }

  // ── 敌人 ──
  ai(e, dt) {
    if (e.hp <= 0) return;
    const p = this.p, d = e.d, L = this.level; e.flash *= Math.exp(-10 * dt);
    // 在切片外待满 1 秒后再进入切片 = 刚从第四轴出现（【勇气】期间伤不到玩家）
    e.fresh = Math.max(0, (e.fresh || 0) - dt);
    if (Math.abs(V.dot(V.sub(e.pos, p.pos), p.f.A)) > d.r + .1) e.away = (e.away || 0) + dt; else { if (e.away > 1) e.fresh = 2; e.away = 0; }
    const sp = d.still ? .45 : e.rare ? 2.4 : .8; Frame.turn(e.f, 'R', 'A', dt * sp); Frame.turn(e.f, 'U', 'F', dt * sp * .8); // 四维双旋转：两个互相垂直的平面同时转，形体会不断内外翻转
    Frame.turn(e.f, 'F', 'A', dt * .25); if (Math.random() < .05) Frame.ortho(e.f);
    const to = V.sub(p.pos, e.pos), dist = V.len(to);
    if (e.rare && e.los && Math.random() < dt * 14) this.parts.push({ pos: V.mad(e.pos, V.rand(), d.r), vel: V.mul(V.rand(), .5), life: .7, max: .7, color: [1, .9, .45], size: .07 }); // 稀有怪身边的金色闪光
    e.lt -= dt; if (e.lt <= 0) { e.lt = .18; e.los = dist < 34 && L.los(e.pos, p.pos); }
    if (!e.alert) {
      if (e.los && dist < (e.type === 'core' ? 15 : d.still ? 11 : 13) && (this.depth > 1 || this.time > 12 || dist < 6)) { e.alert = true; e.cd = Math.max(e.cd, .9); this.emit('alert', {}); for (const o of this.enemies) if (o.room === e.room && !o.d.still) o.alert = true; }
      else return;
    }
    // 敌人现身（或消失 4 秒后再次现身）→ 敌意箭头
    if (!e.los) e.hid = (e.hid === undefined ? 9 : e.hid) + dt;
    else { if (e.hid === undefined || e.hid > 4) { this.threats.push({ e, t: 3 }); this.emit('threat', { w: e.type, pos: e.pos }); if (e.rare) this.emit('rare', { pos: e.pos }); } e.hid = 0; }
    const dir = V.mul(to, 1 / (dist || 1));
    if (d.speed) {
      let want = [0, 0, 0, 0], hold = null, fast = 1, grip = 3; // fast = 速度倍率，grip = 转向的灵敏度
      e.st -= dt;
      if (e.st <= 0) { e.st = e.type === 'drone' ? .7 + Math.random() * .5 : 1 + Math.random() * 1.6; e.strafe = V.rand(); e.phase = Math.random() < .5 ? -1 : 1; }
      if (e.los) {
        const st = V.mad(e.strafe, p.f.A, -.75 * V.dot(e.strafe, p.f.A)), s = V.norm(V.mad(st, dir, -V.dot(st, dir))); // 闪避以切片内为主，否则玩家没法瞄
        const near = clamp((dist - d.pref) * .6, -1, 1), mix = (a, b) => V.mad(V.mul(dir, near * a), s, b);
        if (e.type === 'drone') { want = mix(.6, 1); fast = e.st > .4 ? 1.7 : .15; grip = 8; } // 冲一下、停一下
        else if (e.type === 'heavy') want = mix(1, .12);
        else if (e.type === 'stalker') { want = mix(.9, .3); if (e.slipT > 0) { e.slipT -= dt; if (this.slip(e)) e.slipT = 0; } if (e.dash > 0) { e.dash -= dt; want = s; fast = 3; grip = 12; } else if (e.wind > 0) fast = .1; }
        else { want = mix(.8, .9); [want, fast, grip] = this.dive(e, dt, dir, dist, want); }
        const off = V.dot(V.sub(e.pos, p.pos), p.f.A);
        // 第四轴：平时停在原地；不在玩家切片里时先随机等 2~7 秒，再以随机的慢速滑过来，停在切片内的随机位置
        if (!e.slide) {
          if (Math.abs(off) > d.r * .8) {
            if (e.wait === undefined) e.wait = 2 + Math.random() * 5;
            if ((e.wait -= dt * (Math.abs(off) > 4 ? 2 : 1)) <= 0) { e.slide = true; e.goal = (Math.random() - .5) * d.r * .8; }
          } else {
            e.wait = undefined;
          }
          if (e.slide) e.pace = Math.max(.45, d.speed * (.14 + .16 * Math.random()));
        }
        const go = e.slide ? e.goal - off : 0; if (e.slide && Math.abs(go) < .08) { e.slide = false; e.wait = undefined; }
        if (!e.slide) e.stuck = 0;
        const free = e.stuck > .4; // 被走廊壁挡住滑不过来：先松开第四轴，朝玩家飞进房间，再继续滑
        if (free) { want = V.mul(dir, dist > 2.5 ? 1 : 0); e.stuck += dt; if (e.stuck > (L.roomAt(e.pos) ? 1.2 : 3)) e.stuck = 0; }
        want = V.mad(want, p.f.A, -V.dot(want, p.f.A)); const l = V.len(want); if (l > 1) want = V.mul(want, 1 / l);
        hold = free ? 0 : Math.sign(go) * Math.min(e.pace || 0, Math.abs(go) * 3);
      } else if (this.field) {
        const i = L.idxOf(e.pos), n = L.next(this.field, i);
        if (n >= 0) want = V.norm(V.sub(L.centerOf(n), e.pos));
      }
      const wl = V.len(want); if (wl > 1) want = V.mul(want, 1 / wl);
      e.vel = V.lerp(e.vel, V.mul(want, d.speed * fast * (1 + this.depth * .03)), 1 - Math.exp(-grip * dt));
      if (hold !== null) e.vel = V.mad(e.vel, p.f.A, hold - V.dot(e.vel, p.f.A));
      const from = e.pos; e.pos = V.mad(e.pos, e.vel, dt); const sp0 = V.len(e.vel), bump = L.collide(e.pos, Math.min(d.r, .7), e.vel);
      if (e.mode === 2 && bump && V.len(e.vel) < sp0 * .7) { e.mode = 3; e.mt = 1.1; e.vel = V.mul(dir, -1); this.burst(e.pos, BOOM.kamikaze, 8, 3); this.emit('eshoot', { w: 'stun', dist, pos: e.pos }); } // 冲刺撞墙：晕一会儿
      if (hold === 0 && !e.slide && bump) { const q = V.mad(e.pos, p.f.A, -V.dot(V.sub(e.pos, from), p.f.A)); const R = Math.min(d.r, .7); if (!L.collide(q.slice(), R)) e.pos = q; else if (!L.collide(from.slice(), R)) e.pos = from; } // 墙角不许把停住的敌人沿第四轴挤走
      if (hold && Math.abs(V.dot(V.sub(e.pos, from), p.f.A)) < Math.abs(hold) * dt * .3) e.stuck = (e.stuck || 0) + dt;
    }
    if (e.type === 'kamikaze') {
      const near = d.r + .6; if (dist < near) this.ram(e); // 主动撞上去：有【冲撞】时可能在它自爆前先撞碎
      if (dist < near && e.hp > 0) { e.hp = 0; if (e.rare) this.loot(e); this.hurt(d.dmg, e.pos, e); this.explode(e.pos, BOOM.kamikaze, 1.4); }
      return;
    }
    e.cd -= dt * (e.los ? 1 : .3);
    const say = (w, k = 'eshoot') => this.emit(k, { w, dist, pos: e.pos });
    if (e.wind > 0) { // 炮台与潜行者：瞄准线先跟着玩家，最后 0.25 秒锁死方向，看准了就能躲
      e.wind -= dt; if (e.wind > .25) e.aim = this.lead(e, .5);
      if (!e.los) { e.wind = 0; e.cd = .7; }
      else { const end = V.mad(e.pos, e.aim, Math.min(30, L.raycast(e.pos, e.aim, 30))); this.beams.push({ a: V.mad(e.pos, e.aim, d.r), b: end, life: .03, max: e.wind > .25 ? .12 : .045, color: BOOM[e.type], thin: true }); if (e.wind <= 0) { if (e.rare && e.type === 'turret') { e.laser = 1.6; e.bt = 0; say('laser'); } else { e.burst = d.burst; e.bt = 0; } } }
    }
    if (e.laser > 0) { // 稀有炮台：持续激光，慢慢扫向玩家，横向飞开就能躲
      e.laser -= dt; const want = dir, c = clamp(V.dot(e.aim, want), -1, 1), a = Math.acos(c); if (a > 1e-3) e.aim = V.norm(V.lerp(e.aim, want, Math.min(1, .5 * dt / a)));
      const t = Math.min(34, L.raycast(e.pos, e.aim, 34)), k = clamp(V.dot(to, e.aim), 0, t), from = V.mad(e.pos, e.aim, d.r); this.beams.push({ a: from, b: V.mad(e.pos, e.aim, t), life: .034, max: .034, color: [1, .3, .85] }); this.light(V.mad(e.pos, e.aim, t), [1, .3, .85], 4, .05);
      if ((e.bt -= dt) <= 0) { e.bt = .1; if (V.dist(V.mad(e.pos, e.aim, k), p.pos) < PR + .15) this.hurt(d.dmg * .75 * (1 + (this.depth - 1) * .12), e.pos, e); }
    }
    if (e.burst > 0) {
      e.bt -= dt; if (e.bt <= 0) {
        e.burst--; e.bt = e.type === 'turret' ? .09 : .14; say(e.type);
        if (d.wind) this.shot(e, V.norm(V.mad(e.aim, V.rand(), e.type === 'turret' ? .025 : 0)), d.bspd, e.type === 'stalker' ? { r: .13, trail: true } : null); else this.enemyShot(e, .04);
        if (e.type === 'stalker') { e.dash = .4; if (Math.random() < (this.easy ? .35 : .5) + (e.rare ? .35 : 0)) e.slipT = e.rare ? 4 : 2; }
      }
    }
    if (e.spin > 0) { // 旋臂弹幕（相位锚 / 反应堆）：在切片内转着圈洒出去
      e.spin -= dt; e.bt -= dt; if (e.bt <= 0) { e.bt = .15; e.sa += .42; const arms = e.type === 'core' ? 3 : 2; for (let i = 0; i < arms; i++) { const a = e.sa + i * Math.PI * 2 / arms; this.shot(e, V.norm(V.mad(V.mul(e.su, Math.cos(a)), e.sv, Math.sin(a))), 5.5); } say(e.type); }
    }
    if (e.cd <= 0 && e.los && dist < 26 && !(e.wind > 0) && !(e.spin > 0) && !(e.laser > 0)) {
      e.cd = d.cd * (.8 + Math.random() * .4) / (1 + this.depth * .04); e.n = (e.n || 0) + 1;
      if (d.wind) { e.wind = d.wind; e.aim = dir; say(e.type, 'echarge'); }
      else if (e.type === 'drone') { e.burst = d.burst * (e.rare ? 2 : 1); e.bt = 0; }
      else if (e.type === 'heavy') {
        if (e.n % 2 || e.rare) { const [u, v] = this.plane(e), n = e.rare ? 4 : 2; for (let i = -n; i <= n; i++) this.shot(e, V.norm(V.mad(u, v, i * .17)), d.bspd, { r: .2 }); say('heavy'); }
        if (!(e.n % 2) || e.rare) { this.shot(e, this.lead(e, .4), 5.5, { r: e.rare ? .5 : .36, split: 8, again: e.rare ? 5 : 0, life: Math.max(.3, Math.min(1.8, (dist - 2) / 5.5)) }); say('orb'); }
      } else if (e.type === 'anchor') this.spiral(e, 2);
      else this.coreFire(e, say);
    }
    if (e.type === 'core' && this.coreOpen()) {
      const st = e.hp < e.max * .33 ? 2 : e.hp < e.max * .66 ? 1 : 0;
      if (st > e.phase) { e.phase = st; this.msg('反应堆召来援军！', '#ff4fb0'); for (let i = 0; i < 2; i++) { this.addEnemy(st === 1 ? 'drone' : 'kamikaze', L.spot(e.room, 1, 2.5), e.room); this.enemies[this.enemies.length - 1].alert = true; } }
    }
  }
  coreOpen() { return this.anchors.every(a => a.hp <= 0); }
  coreFire(e, say) { // 轮流：瞄准齐射 → 旋臂（残血或更深的扇区）→ 4D 弹壳
    if (e.n % 3 === 0) { for (const v of Poly.cell24.v) this.shot(e, Frame.world(e.f, v), 4.6); return say('shell'); } // 正二十四胞体的 24 个顶点方向
    if (e.n % 3 === 2 && (e.phase > 0 || this.depth > 1)) return this.spiral(e, 1.8);
    for (let i = 0; i < 4 + this.depth; i++) this.enemyShot(e, .16); say('core');
  }
  // 潜行者开枪后有几率溜进第四维：挑一侧有空间的方向快速滑出 2~3.5 格，过几秒再悄悄回来；脚下没空间就边游走边找，最多找 2 秒
  slip(e) {
    const A = this.p.f.A, off = V.dot(V.sub(e.pos, this.p.pos), A); if (Math.abs(off) > e.d.r || e.slide) return false;
    const room = s => this.level.raycast(e.pos, V.mul(A, s), e.rare ? 9 : 5) - Math.min(e.d.r, .7) - .1, side = [1, -1].filter(s => room(s) > 1.3); if (!side.length) return false;
    const s = side[Math.floor(Math.random() * side.length)];
    e.slide = true; e.stuck = 0; e.wait = undefined; e.goal = off + s * Math.min(room(s), e.rare ? 4 + Math.random() * 3 : 2 + Math.random() * 1.5); e.pace = e.rare ? 4.5 : 3; this.emit('eshoot', { w: 'slip', dist: V.dist(e.pos, this.p.pos), pos: e.pos }); return true;
  }
  spiral(e, t) { [e.su, e.sv] = this.plane(e); e.spin = t; e.bt = .35; e.sa = -.42 * (1 + Math.floor(Math.random() * 5)); // 转到第几发时正对玩家是随机的，但一定会扫过来
    e.cd += t; this.emit('echarge', { w: e.type, pos: e.pos, dist: V.dist(e.pos, this.p.pos) }); }
  // 切片内的一对正交方向：u 指向玩家，v 随机垂直
  plane(e) { const u = this.lead(e, .3); let v = this.flat(); v = V.mad(v, u, -V.dot(u, v)); return [u, V.norm(v)]; }
  // 自爆体的俯冲：盘旋 → 蓄力 0.75 秒 → 锁定方向直线冲刺 → 力竭或撞墙后喘息
  dive(e, dt, dir, dist, want) {
    const go = m => { e.mode = m; e.mt = [1.2 + Math.random() * 1.8, .75, e.rare ? 2 : 1, e.rare ? .5 : .9][m]; }; if (e.mode === undefined) go(0);
    e.mt -= dt; const inSlice = Math.abs(V.dot(V.sub(e.pos, this.p.pos), this.p.f.A)) < e.d.r;
    if (e.mode === 0) { if (e.mt <= 0 && dist < (e.rare ? 18 : 11) && inSlice) { go(1); this.emit('echarge', { w: 'kamikaze', dist, pos: e.pos }); } return [want, .8, 3]; }
    if (e.mode === 1) { e.flash = Math.sin(e.mt * (50 - 35 * e.mt)) > 0 ? .9 : 0; if (e.mt <= 0) { go(2); e.aim = V.norm(V.sub(V.mad(this.p.pos, this.p.vel, dist / 14 * .5), e.pos)); this.emit('eshoot', { w: 'dive', dist, pos: e.pos }); } return [dir, -.25, 6]; }
    if (e.mode === 2) { if (e.mt <= 0) go(3); this.parts.push({ pos: e.pos.slice(), vel: [0, 0, 0, 0], life: .3, max: .3, color: BOOM.kamikaze, size: .1 }); return [e.aim, 2.7, 14]; }
    if (e.mt <= 0) go(0); return [want, .1, 4];
  }
  // 提前量瞄准方向
  lead(e, k = .55) { return V.norm(V.sub(V.mad(this.p.pos, this.p.vel, V.dist(e.pos, this.p.pos) / e.d.bspd * k), e.pos)); }
  enemyShot(e, err) { this.shot(e, V.norm(V.mad(this.lead(e), V.rand(), err * Math.random() * 1.5)), e.d.bspd); }
  shot(e, dir, speed, o) {
    this.bullets.push({ pos: V.mad(e.pos, dir, e.d.r * .8), vel: V.mul(dir, speed), r: .17, dmg: e.d.dmg * (1 + (this.depth - 1) * .12), mine: false, by: e, life: 5, color: e.type === 'stalker' ? [.85, .35, 1] : [1, .22, .72], src: e.pos.slice(), bounce: 0, pierce: 0, ...o });
  }
  // 飞船主动撞上敌人（朝它的速度够快才算）；同一个敌人隔 0.8 秒才能再撞一次
  ram(e) {
    const p = this.p, d = V.sub(e.pos, p.pos), l = V.len(d) || 1, v = V.dot(p.motion, d) / l;
    if (v < 2.5 || e.hp <= 0 || this.time < (e.ramT || 0)) return;
    e.ramT = this.time + .8; e.alert = true; const at = V.mad(p.pos, d, PR / l);
    if (e.d.speed) e.vel = V.mad(e.vel, d, (4 + v * .6) / l);
    this.shake = Math.min(1, this.shake + .25); this.burst(at, [1, .86, .2], 10, 4); this.emit('ram', {});
    if (p.shield > 0) for (const m of p.missions) if (m.id === 'ram') { m.hit = m.hit || new Set(); if (!m.hit.has(e)) { m.hit.add(e); this.progress('ram', 1); break; } }
    if (p.ram) this.damage(e, (25 + 5 * v) * p.dmgMul * (1 + .4 * (this.depth - 1)), at);
  }
  separate() {
    const E = this.enemies;
    for (const e of E) if (V.dist(e.pos, this.p.pos) < e.d.r + PR) this.ram(e);
    for (let i = 0; i < E.length; i++) for (let j = 0; j < i; j++) {
      const a = E[i], b = E[j]; if (!a.alert || !b.alert) continue;
      let d = V.sub(a.pos, b.pos); if (this.easy) d = V.mad(d, this.p.f.A, -V.dot(d, this.p.f.A)); // 简单模式里只在切片内互相推开
      const l = V.len(d), m = a.d.r + b.d.r + .2;
      if (l < m && l > 1e-6) { const k = (m - l) * .1 / l; if (a.d.speed) a.pos = V.mad(a.pos, d, k); if (b.d.speed) b.pos = V.mad(b.pos, d, -k); }
    }
    for (const e of E) if (e.d.still) { // 大型目标是实体，推开飞船
      const d = V.sub(this.p.pos, e.pos), l = V.len(d), m = e.d.r * .85 + PR;
      if (l < m && l > 1e-6) { this.p.pos = V.mad(e.pos, d, m / l); this.level.collide(this.p.pos, PR, this.p.vel); }
    }
  }
  damage(e, dmg, at, env) { // env = 黑洞造成的：不算命中，也不惊动敌人
    if (e.hp <= 0) return;
    if (e.type === 'core' && !this.coreOpen()) { this.emit('deflect', {}); this.burst(at, [.76, .3, 1], 4, 3); if (!this.warned || this.time - this.warned > 4) { this.warned = this.time; this.msg('', '#d68cff', '先摧毁相位锚，才能打破反应堆护盾'); } return; }
    e.hp -= dmg; e.flash = 1;
    if (env) this.burst(at, [.5, .3, .7], 2, 2); else { e.alert = true; this.burst(at, [1, .8, .5], 3, 3); this.emit('hit', {}); this.hitMark = .12; }
    if (e.hp > 0) return;
    this.emit('edead', { w: e.type, pos: e.pos, dist: V.dist(e.pos, this.p.pos) });
    this.kills++; this.score += e.d.score * this.depth;
    const big = e.d.still || e.type === 'heavy';
    this.explode(e.pos, BOOM[e.type], big ? 2.4 : 1.3);
    this.killT = this.killT.filter(t => this.time - t < 5); this.killT.push(this.time);
    this.progress('kill', 1); this.progress('combo', this.killT.length); if (e.type === 'anchor') this.progress('anchor', 1);
    // 掉落只在当前切片内散开；太久没掉武器时必掉
    if (e.rare) {
      this.loot(e);
      if (e.type === 'drone') for (const s of [1, -1]) { // 稀有无人机：被击毁时裂成两架普通无人机
        const q = V.mad(e.pos, this.p.f.R, s * .7), at = this.level.solidAt(q) ? e.pos.slice() : q; this.level.collide(at, .55); this.addEnemy('drone', this.level.solidAt(at) ? e.pos : at, e.room); const n = this.enemies[this.enemies.length - 1]; n.alert = true; n.vel = V.mul(this.p.f.R, s * 4);
      }
      return;
    }
    const r = Math.random(), drop = (type, id) => this.pickups.push(this.mkPickup(type, e.pos, id, V.mul(this.flat(), 1.5)));
    if (e.type === 'anchor' || r < .04 || ++this.dry >= 18) { this.dry = 0; drop('weapon', this.rollWeapon()); }
    else if (r < .07) { const id = this.rollMission(); drop(id ? 'mission' : 'hull', id); }
    else if (r < .2) drop('hull');
    if (e.type === 'anchor') { const k = this.anchors.filter(a => a.hp > 0).length; this.msg(k ? `相位锚已摧毁，还剩 ${k} 个` : '反应堆护盾已解除！', '#5dff8f'); }
    if (e.type === 'core') {
      this.portal = { pos: e.pos.slice(), f: Frame.identity(), t: 0 };
      this.bullets = this.bullets.filter(b => b.mine);
      for (const o of this.enemies) if (o !== e && o.room === e.room && o.hp > 0) { o.hp = 0; this.explode(o.pos, BOOM[o.type], 1.2); }
      this.shake = 1.4; this.emit('coredead', {}); this.msg('反应堆崩解——传送门已开启', '#5dff8f');
      for (let i = 0; i < 5; i++) this.explode(V.mad(e.pos, V.rand(), 1.2), i % 2 ? [.76, .3, 1] : [1, .84, .15], 2);
    }
  }
  // 稀有怪必掉：武器、任务或船体修复
  loot(e) {
    const r = Math.random(), id = r < .5 ? null : r < .8 && this.rollMission(), type = r < .5 ? 'weapon' : id ? 'mission' : 'hull';
    this.pickups.push(this.mkPickup(type, e.pos, type === 'weapon' ? this.rollWeapon() : id, V.mul(this.flat(), 1.5)));
  }
  hurt(dmg, src, by, env) { // env = 环境伤害，不触发反击
    const p = this.p; if (this.state !== 'play' || this.god) return;
    if (p.invul || p.brave && by && by.fresh > 0) { p.blockT = .35; this.burst(src === p.pos ? p.pos : V.mad(p.pos, V.norm(V.sub(src, p.pos)), .6), [1, .86, .2], 6, 3); return this.emit('deflect', {}); }
    const s = Math.min(p.shield, dmg); p.shield -= s; p.hull -= dmg - s; p.shieldDelay = 3.5;
    this.shake = Math.min(1, this.shake + dmg * .025); this.hurts.push({ pos: src.slice(), t: 1 }); this.emit('hurt', { hull: dmg > s });
    this.stopHome();
    if (p.hull <= 0) { p.hull = 0; this.state = 'dead'; this.explode(p.pos, [1, .84, .15], 2.5); this.emit('dead', {}); return; }
    for (const m of p.missions) if (MISSIONS[m.id].reset) m.n = 0;
    if (!env) this.counter(by);
  }
  explode(pos, color, s) {
    this.burst(pos, color, Math.round(26 * s), 4.5 * s); this.burst(pos, [1, 1, .85], 8, 2 * s);
    this.light(pos, color, 7 * s, .45); this.emit('boom', { s, dist: V.dist(pos, this.p.pos) });
  }
  burst(pos, color, n, speed) {
    for (let i = 0; i < n && this.parts.length < 700; i++) {
      const life = .3 + Math.random() * .6;
      this.parts.push({ pos: pos.slice(), vel: V.mul(V.rand(), speed * (.3 + Math.random())), life, max: life, color, size: .05 + Math.random() * .07 });
    }
  }
  light(pos, color, r, life) { this.lights.push({ pos: pos.slice(), color, r, life, max: life }); if (this.lights.length > 12) this.lights.shift(); }

  updateBullets(dt) {
    const L = this.level, p = this.p, keep = [];
    for (const b of this.bullets) {
      b.life -= dt; let dead = b.life <= 0;
      const n = Math.ceil(V.len(b.vel) * dt / .3) || 1;
      for (let s = 0; s < n && !dead; s++) {
        const prev = b.pos; b.pos = V.mad(b.pos, b.vel, dt / n);
        if (L.solidAt(b.pos)) {
          if (b.bounce > 0) {
            if (b.mine && L.doorAt(b.pos)) this.hitDoor(prev, b.dmg);
            b.bounce--;
            let turned = false;
            for (let a = 0; a < 4; a++) { // 在发射时的切片内反弹，弹体不会弹进第四维
              const q = prev.slice(); q[a] = b.pos[a]; if (!L.solidAt(q)) continue;
              const m = [0, 0, 0, 0]; m[a] = 1; const nrm = b.A ? V.norm(V.mad(m, b.A, -b.A[a])) : m; b.vel = V.mad(b.vel, nrm, -2 * V.dot(b.vel, nrm)); turned = true;
            }
            if (!turned) b.vel = V.mul(b.vel, -1); // 正好撞在棱上：原路弹回
            if (b.hits) b.hits.clear(); // 弹回来可以再次命中同一个敌人
            b.pos = prev; if (b.trail) this.burst(prev, b.color, 2, 2); continue;
          }
          if (b.mine && L.doorAt(b.pos)) this.hitDoor(prev, b.dmg);
          b.pos = prev; dead = true; this.impact(b); break;
        }
        if (b.mine) {
          for (const e of this.enemies) if (e.hp > 0 && !(b.hits && b.hits.has(e)) && V.dist(e.pos, b.pos) < e.d.r + b.r) {
            this.damage(e, b.dmg, b.pos);
            if (b.pierce > 0) { b.pierce--; b.hits.add(e); } else { dead = true; this.impact(b, e); break; }
          }
        } else if (V.dist(p.pos, b.pos) < PR * .8 + b.r) { dead = true; this.hurt(b.dmg, b.src, b.by); this.burst(b.pos, b.color, 5, 3); }
      }
      if (dead && b.split && b.life <= 0) { // 重甲的分裂弹：到点后在切片内炸成一圈
        const u = V.norm(b.vel); let v = this.flat(); v = V.norm(V.mad(v, u, -V.dot(u, v)));
        for (let i = 0; i < b.split; i++) { const a = i * Math.PI * 2 / b.split; keep.push({ ...b, pos: b.pos.slice(), vel: V.mul(V.mad(V.mul(u, Math.cos(a)), v, Math.sin(a)), 7), r: b.again ? .22 : .15, dmg: b.dmg * .7, split: b.again || 0, again: 0, life: b.again ? .7 : 2.5 }); } // 稀有重甲的碎片会再裂一次
        this.burst(b.pos, b.color, 8, 3); this.emit('eshoot', { w: 'split', dist: V.dist(b.pos, p.pos), pos: b.pos });
      }
      if (!dead) keep.push(b);
      if (b.trail && !dead) this.parts.push({ pos: b.pos.slice(), vel: [0, 0, 0, 0], life: .22, max: .22, color: b.color, size: .07 });
    }
    this.bullets = keep;
  }
  impact(b, direct) {
    if (b.splash) {
      this.blast(b.pos, b.splash, b.dmg * .6, b.color, direct);
    } else this.burst(b.pos, b.color, 3, 2);
  }
  updatePickups(dt) {
    const p = this.p, keep = [];
    for (const k of this.pickups) {
      if ((k.lt = (k.lt || Math.random() * .2) - dt) <= 0) { k.lt = .2; k.los = V.dist(k.pos, p.pos) < 26 && this.level.los(p.pos, k.pos); }
      k.t += dt; Frame.turn(k.f, 'R', 'F', dt * 1.5); Frame.turn(k.f, 'U', 'A', dt * .4);
      const need = this.wants(k);
      const d = V.sub(p.pos, k.pos), l = V.len(d), R = (k.free ? 2 : k.type === 'hull' ? 3.5 : 6) * p.magnet;
      if (need && l < R && k.t > .3 && this.level.los(k.pos, p.pos)) k.vel = V.lerp(k.vel, V.mul(d, 11 / l), 1 - Math.exp(-6 * dt));
      else k.vel = V.mul(k.vel, Math.exp(-2.5 * dt));
      if (V.len(k.vel) > .02) { k.pos = V.mad(k.pos, k.vel, dt); this.level.collide(k.pos, .2, k.vel); }
      if (need && l < .8) { k.taken = true; this.take(k); continue; }
      keep.push(k);
    }
    this.pickups = keep;
  }
  take(k) {
    const p = this.p;
    if (k.free) this.reap(k);
    else if (k.type === 'mission') this.gainMission(k.mission);
    else if (k.type === 'hull') { p.hull = Math.min(p.maxHull, p.hull + 50); }
    else this.gainWeapon(k.weapon);
    this.emit('pickup', { t: k.type });
  }
  // 隐藏房间的奖励：不用做任务，直接生效；随后黑洞在原地成形
  reap(k) {
    const p = this.p; let id = k.mission; if (id && (p.done[id] || 0) >= (MISSIONS[id].once ? 1 : MISSION_MAX)) id = this.rollMission();
    if (id) { const D = MISSIONS[id]; p.done[id] = (p.done[id] || 0) + 1; D.f(p); if (D.once) p.missions = p.missions.filter(m => m.id !== id); this.msg(D.reward, '#5dff8f', D.desc ? ' ' + D.desc : ''); this.emit('mission', {}); }
    else this.gainWeapon(k.weapon || this.rollWeapon());
    this.hole = { pos: this.level.secret.c.map(v => v + .5), r: 0, t: 0, hum: .2 }; this.shake = Math.min(1, this.shake + .5); this.emit('holeborn', {});
  }
  updateFx(dt) {
    for (const q of this.parts) { q.life -= dt; q.pos = V.mad(q.pos, q.vel, dt); q.vel = V.mul(q.vel, 1 - 2 * dt); }
    this.parts = this.parts.filter(q => q.life > 0);
    for (const b of this.beams) b.life -= dt; this.beams = this.beams.filter(b => b.life > 0);
    for (const b of this.blasts) b.life -= dt; this.blasts = this.blasts.filter(b => b.life > 0);
    for (const b of this.lights) b.life -= dt; this.lights = this.lights.filter(b => b.life > 0);
    for (const h of this.hurts) h.t -= dt; this.hurts = this.hurts.filter(h => h.t > 0);
    for (const h of this.threats) h.t -= dt; this.threats = this.threats.filter(h => h.t > 0 && h.e.hp > 0);
    this.shake *= Math.exp(-4 * dt); this.hitMark = Math.max(0, (this.hitMark || 0) - dt);
  }
}
