'use strict';
// ───────── 纯逻辑模拟（不依赖 DOM，可在 node 里跑） ─────────
const ENEMY = {
  drone: { name: '正十六胞无人机', hp: 52, r: .55, speed: 3.6, pref: 6, cd: 1.5, dmg: 7, bspd: 9, score: 10 },
  kamikaze: { name: '五胞自爆体', hp: 30, r: .5, speed: 5.2, pref: 0, cd: 9, dmg: 22, score: 8 },
  turret: { name: '超立方炮台', hp: 90, r: .75, speed: 0, pref: 0, cd: 2.4, dmg: 7, bspd: 11, burst: 3, score: 15 },
  heavy: { name: '二十四胞重甲', hp: 230, r: .8, speed: 2.1, pref: 5, cd: 2.3, dmg: 8, bspd: 8, spread: 6, score: 30 },
  stalker: { name: '维度潜行者', hp: 78, r: .6, speed: 4.6, pref: 5, cd: 1.9, dmg: 10, bspd: 12, score: 20 },
  anchor: { name: '相位锚', hp: 290, r: .95, speed: 0, pref: 0, cd: 3.2, dmg: 8, bspd: 7, score: 50, still: true },
  core: { name: '六百胞反应堆', hp: 1300, r: 1.55, speed: 0, pref: 0, cd: 2, dmg: 9, bspd: 6.5, score: 200, still: true },
};
const PR = .38; // 飞船超球半径
class Game {
  constructor(seed = (Math.random() * 1e9) | 0) {
    this.seed = seed; this.depth = 0; this.score = 0; this.kills = 0; this.time = 0;
    this.state = 'play'; this.events = [];
    this.guideOn = true; this.pathOn = true; this.pending = 0;
    this.p = {
      pos: [0, 0, 0, 0], vel: [0, 0, 0, 0], f: Frame.identity(), hull: 200, maxHull: 200, shield: 100, maxShield: 100, shieldRegen: 16, shieldDelay: 0,
      boost: 1, speed: 6.6, dmgMul: 1, cdMul: 1, areaMul: 1, gimbal: .9, magnet: 1,
      xp: 0, lv: 1, weapons: [{ id: 'pulse', lv: 1, t: 0 }], passives: {}, recoil: 0, side: 1, turn: null, snap: null, roll: 0, wheel: 0,
    };
    this.nextLevel();
  }
  emit(type, data) { this.events.push({ type, ...data }); }
  msg(text, color) { this.emit('msg', { text, color }); }

  nextLevel() {
    this.depth++;
    this.level = new Level(this.seed, this.depth);
    const L = this.level, p = this.p, rng = L.rng;
    this.path = { pts: [], edges: [], at: new Map(), has: new Set(), last: -1 };
    this.enemies = []; this.bullets = []; this.pickups = []; this.parts = []; this.beams = []; this.lights = []; this.strikes = []; this.blasts = []; this.hard = null;
    this.portal = null; this.field = null; this.guideField = null; this.guideKey = ''; this.guide = null; this.trail = []; this.guideOpen = false; this.goalDist = 0; this.curAnchor = null;
    this.fieldT = 0; this.guideT = 0; this.lock = null; this.shake = 0; this.hurts = []; this.nearRoom = L.start;
    p.pos = L.start.c.map(v => v + .5); p.vel = [0, 0, 0, 0]; p.f = Frame.identity(); p.turn = p.snap = null;
    p.shield = p.maxShield; p.wheel = 0; if (this.depth > 1) p.hull = Math.min(p.maxHull, p.hull + 60);
    for (const r of L.rooms) {
      if (r === L.start) continue;
      if (r === L.core) {
        this.addEnemy('core', r.c.map(v => v + .5), r);
        for (let i = 0; i < 1 + Math.floor(this.depth / 2); i++) this.addEnemy('turret', L.spot(r, 1, 3), r);
        continue;
      }
      if (L.anchorRooms.includes(r)) {
        const c = r.c.map(v => v + .5); L.collide(c, 1);
        this.addEnemy('anchor', c, r);
      }
      let budget = 1.6 + this.depth * .8 + rng() * 1.5 + (r.id > 2 ? .8 : 0);
      if (r.id === 1 && this.depth === 1) budget = 1;
      const costs = { drone: 1, kamikaze: .8, turret: 1.5, stalker: 1.7, heavy: 2.8 };
      const pool = ['drone', 'drone', 'kamikaze', 'turret', ...(this.depth > 1 || r.id > 3 ? ['stalker'] : []), ...(this.depth > 1 ? ['heavy'] : [])];
      while (budget >= .8) {
        const t = r.id === 1 && this.depth === 1 ? 'drone' : pool[Math.floor(rng() * pool.length)];
        if (costs[t] > budget + .3) { budget -= .2; continue; }
        budget -= costs[t]; this.addEnemy(t, L.spot(r, 1, 2), r);
      }
      if (L.treasure.includes(r)) this.pickups.push(this.mkPickup('weapon', L.spot(r), r.id === 1 && this.depth === 1 ? 'seeker' : this.rollWeapon(rng)));
      if (rng() < .5) this.pickups.push(this.mkPickup('hull', L.spot(r)));
      for (let i = 0; i < 3; i++) this.pickups.push(this.mkPickup('nanite', L.spot(r)));
    }
    this.anchors = this.enemies.filter(e => e.type === 'anchor');
    this.coreE = this.enemies.find(e => e.type === 'core');
    this.events.length = 0;
    this.emit('level', {});
    this.msg(`第 ${this.depth} 扇区 · 摧毁 ${this.anchors.length} 个相位锚，解除反应堆护盾`, '#9fe8ff');
  }
  addEnemy(type, pos, room) {
    const d = ENEMY[type], hp = d.hp * (1 + (this.depth - 1) * (type === 'core' ? .5 : .45)), f = Frame.identity();
    if (!d.still) { Frame.turn(f, 'F', 'R', Math.random() * 6); Frame.turn(f, 'F', 'A', Math.random() * 6); }
    this.enemies.push({ type, d, pos: pos.slice(), vel: [0, 0, 0, 0], hp, max: hp, f, room, alert: false, cd: d.cd * (.5 + Math.random()), burst: 0, bt: 0, strafe: V.rand(), st: 0, flash: 0, los: false, lt: Math.random() * .2, phase: 0 });
  }
  mkPickup(type, pos, weapon, vel) { return { type, pos: pos.slice(), vel: vel || [0, 0, 0, 0], weapon, f: Frame.identity(), t: Math.random() * 6 }; }

  // ── 每帧 ──
  update(dt, inp) {
    if (this.state !== 'play') return;
    dt = Math.min(dt, .034); this.time += dt;
    if (inp.lock) this.toggleLock();
    this.steer(dt, inp); this.move(dt, inp); this.updateLock();
    this.autoFire(dt);
    this.updateFields(dt);
    for (const e of this.enemies) this.ai(e, dt);
    this.separate();
    this.updateBullets(dt); this.updatePickups(dt); this.updateFx(dt);
    this.enemies = this.enemies.filter(e => e.hp > 0);
    if (this.portal) {
      this.portal.t += dt; Frame.turn(this.portal.f, 'R', 'A', dt); Frame.turn(this.portal.f, 'F', 'U', dt * .7);
      if (V.dist(this.portal.pos, this.p.pos) < 1.3) { this.state = this.depth === 5 ? 'win' : 'upgrade'; this.emit('portal', {}); }
    }
  }
  local(pos) { return Frame.local(this.p.f, V.sub(pos, this.p.pos)); }

  steer(dt, inp) {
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
    if (this.hard) this.track(this.hard.pos, dt);
    else if (inp.align) {
      const t = this.lock ? this.lock.pos : this.guide; // 把目标旋进当前 3D 切片
      if (t) this.rotateInto(t, dt * 2.8);
    }
    Frame.ortho(f);
  }
  // 硬锁定：沿 4D 最短弧把机头转向目标，目标因此同时居中并落入切片
  track(t, dt) {
    const f = this.p.f, d = V.norm(V.sub(t, this.p.pos)), c = clamp(V.dot(d, f.F), -1, 1), v = V.mad(d, f.F, -c), l = V.len(v);
    if (l < 1e-4 || V.dist(t, this.p.pos) < .5) return;
    const ang = Math.atan2(l, c);
    Frame.turnWorld(f, f.F.slice(), V.mul(v, 1 / l), Math.min(ang * (1 - Math.exp(-9 * dt)), dt * 4.5));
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
    if (!auto) for (const k of this.pickups) if (this.wants(k)) consider(k, k.type === 'nanite' ? 9 : .5); // 晶体很多，除非直接指着，否则排最后
    return best;
  }
  wants(k) { return !(k.type === 'hull' && this.p.hull >= this.p.maxHull); }
  toggleLock() {
    if (this.hard) { this.hard = null; this.emit('unlock', {}); return; }
    this.hard = this.pickTarget(false); this.lostT = 0;
    if (this.hard) { this.p.turn = null; this.emit('lock', {}); } else { this.emit('empty', {}); this.msg('附近没有可锁定的目标', '#ffd36a'); }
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
    this.track4();
    const r = this.level.roomAt(p.pos);
    if (r) { this.nearRoom = r; if (!r.visited) { r.visited = true; this.emit('room', { r }); } }
    p.shieldDelay -= dt; if (p.shieldDelay <= 0) p.shield = Math.min(p.maxShield, p.shield + p.shieldRegen * dt);
  }
  // 飞行轨迹：每个体素最多一个点，走回头路会并入旧点，所以是一张图而不是越缠越乱的线
  track4() {
    const P = this.path, pos = this.p.pos, last = P.pts[P.last];
    if (last && V.dist(last, pos) < .75) return;
    const cell = this.level.idxOf(pos); let i = P.at.get(cell);
    if (i === undefined) { i = P.pts.length; P.pts.push(pos.slice()); P.at.set(cell, i); }
    if (last && i !== P.last) { const k = Math.min(i, P.last) * 65536 + Math.max(i, P.last); if (!P.has.has(k)) { P.has.add(k); P.edges.push([P.last, i]); } }
    P.last = i;
  }
  // 万向节锁定：准星附近（按投影位置）且 ana 夹角在允许范围内的目标
  updateLock() {
    const p = this.p; let best = null, bs = 1e9;
    if (this.hard) { // 目标死亡或丢失视线 → 自动换下一个，没有就解除
      const h = this.hard, item = !h.d, los = item ? this.level.los(p.pos, h.pos) : h.los;
      this.lostT = los ? 0 : (this.lostT || 0) + 1 / 60;
      if (item) { if (h.taken || this.lostT > 1.2) { this.hard = null; this.emit('unlock', {}); } } // 掉落物：捡到即解除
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
    if (this.hard && this.hard.d) best = this.hard.l[2] > .3 ? this.hard : null;
    this.lock = best; this.lockOk = !!best && best.anaAng <= p.gimbal;
  }
  aimPoint(speed) {
    const p = this.p, e = this.lock;
    const wall = this.level.raycast(p.pos, p.f.F, 40);
    if (!e || !this.lockOk) return V.mad(p.pos, p.f.F, Math.max(2, Math.min(wall, 25)));
    const d = V.dist(e.pos, p.pos), lead = speed ? Math.min(d / speed, 1.2) : 0;
    const l = this.local(V.mad(e.pos, V.sub(e.vel, [0, 0, 0, 0]), lead)), h = Math.hypot(l[0], l[1], l[2]);
    const cone = (e.d.r * 1.4) / h + .05, scr = Math.atan2(Math.hypot(l[0], l[1]), l[2]);
    const k = scr < cone ? .8 : 0; // 准星足够近时轻微吸附；ana 分量完全自动
    return V.add(p.pos, Frame.world(p.f, [l[0] * k, l[1] * k, h, l[3]]));
  }
  autoFire(dt) {
    const p = this.p; p.recoil *= Math.exp(-12 * dt);
    for (const s of this.strikes) { s.t -= dt; if (s.t <= 0) this.blast(s.pos, s.r, s.dmg, s.color); }
    this.strikes = this.strikes.filter(s => s.t > 0);
    // 视线内有敌人才开火
    const foes = this.enemies.filter(e => e.hp > 0 && e.los).map(e => ({ e, d: V.dist(e.pos, p.pos) })).filter(q => q.d < (q.e.alert ? 26 : 15)).sort((a, b) => a.d - b.d).map(q => q.e);
    for (const w of p.weapons) {
      w.t -= dt; if (w.t > 0) continue;
      if (!foes.length) { w.t = 0; continue; }
      const W = WEAPONS[w.id], s = W.stat(w.lv); w.cd = s.cd * p.cdMul;
      if (this.fireWeapon(w.id, W, s, foes)) { w.t = w.cd * (.95 + Math.random() * .1); this.emit('shoot', { w: w.id }); } else w.t = .15;
    }
  }
  fireWeapon(id, W, s, foes) {
    const p = this.p, dmg = s.dmg * p.dmgMul, A = p.areaMul;
    const shot = (from, d, o) => this.bullets.push({ pos: from.slice(), vel: V.mul(d, s.speed), r: s.size * A, dmg, mine: true, life: 2.6, color: W.color, bounce: 0, pierce: s.pierce || 0, hit: null, ...o });
    if (W.kind === 'front') {
      p.recoil = 1; p.side = -p.side;
      const from = V.add(p.pos, Frame.world(p.f, [.2 * p.side, -.16, .2, 0])), aim = V.norm(V.sub(this.aimPoint(s.speed), from));
      this.light(from, W.color, 4, .06);
      if (id === 'rail') { this.rail(from, aim, dmg, s.size * A, W.color); return true; }
      for (let i = 0; i < s.n; i++) {
        let d = aim, o = from;
        if (id === 'pulse' && s.n > 1) o = V.mad(from, p.f.R, (i - (s.n - 1) / 2) * .16);
        d = V.norm(V.mad(d, V.rand(), s.spread * Math.sqrt(Math.random()) * 1.4)); shot(o, d);
      }
      return true;
    }
    if (id === 'seeker') {
      for (let i = 0; i < s.n; i++) shot(p.pos, V.norm(V.mad(p.f.F, V.rand(), .8)), { homing: 7, splash: s.splash * A, missile: true, life: 4, target: foes[i % foes.length] });
      return true;
    }
    if (id === 'arc') {
      let at = p.pos, hit = new Set();
      for (let i = 0; i < s.n; i++) {
        let b = null, bd = i ? 6 : s.range;
        for (const e of foes) { const d = V.dist(e.pos, at) - e.d.r; if (!hit.has(e) && d < bd && !(e.type === 'core' && !this.coreOpen()) && (!i || this.level.los(at, e.pos))) { b = e; bd = d; } }
        if (!b) break;
        const a = i ? at : V.mad(p.pos, p.f.U, -.25), pts = [a]; // 锯齿电弧
        for (let k = 1; k < 5; k++) pts.push(V.mad(V.lerp(a, b.pos, k / 5), V.rand(), .28)); pts.push(b.pos);
        for (let k = 0; k < 5; k++) this.beams.push({ a: pts[k], b: pts[k + 1], life: .22, max: .22, color: W.color, thin: true });
        hit.add(b); at = b.pos.slice(); this.damage(b, dmg, at);
      }
      return hit.size > 0;
    }
    if (id === 'meteor') { // 一半落点靠近随机敌人，其余完全随机
      for (let i = 0; i < s.n; i++) {
        const near = Math.random() < .5, o = near ? foes[Math.floor(Math.random() * foes.length)].pos : p.pos, d = V.rand();
        const t = Math.min(this.level.raycast(o, d, 40) - .2, near ? Math.random() * 1.8 : 2.5 + Math.random() * (s.range - 2.5));
        this.strikes.push({ pos: V.mad(o, d, Math.max(0, t)), t: .35 + i * .09, r: s.splash * A, dmg, color: W.color });
      }
      return true;
    }
    for (let i = 0; i < s.n; i++) { // nova：4D 方向太多，一半弹丸偏向敌群，并轻微追踪
      let d = V.rand(); if (i & 1) d = V.norm(V.mad(V.norm(V.sub(foes[Math.floor(Math.random() * foes.length)].pos, p.pos)), d, .45));
      shot(p.pos, d, { homing: 1.5, bounce: 1 });
    }
    return true;
  }
  blast(pos, r, dmg, color, skip) {
    this.blasts.push({ pos: pos.slice(), r, life: .32, max: .32, color }); this.explode(pos, color, r * .4);
    for (const e of this.enemies) if (e !== skip && e.hp > 0) { const d = V.dist(e.pos, pos) - e.d.r; if (d < r) this.damage(e, dmg * (1 - .5 * Math.max(0, d) / r), e.pos); }
  }
  rail(from, d, dmg, size, color) {
    const t = this.level.raycast(from, d, 60), end = V.mad(from, d, t);
    for (const e of this.enemies) {
      const k = clamp(V.dot(V.sub(e.pos, from), d), 0, t);
      if (V.dist(V.mad(from, d, k), e.pos) < e.d.r + size) this.damage(e, dmg, V.mad(from, d, k));
    }
    this.beams.push({ a: from, b: end, life: .35, max: .35, color }); this.burst(end, color, 8, 3);
  }
  // ── 成长 ──
  rollWeapon(rng = Math.random) { const ids = Object.keys(WEAPONS); return ids[Math.floor(rng() * ids.length)]; }
  weaponLv(id) { const w = this.p.weapons.find(w => w.id === id); return w ? w.lv : 0; }
  gainWeapon(id) {
    const p = this.p; if (this.weaponLv(id) >= MAXLV) { const o = Object.keys(WEAPONS).filter(k => this.weaponLv(k) < MAXLV); if (!o.length) { p.hull = Math.min(p.maxHull, p.hull + 80); return this.msg('武器已全部满级，船体 +80', '#7dff9a'); } id = o[Math.floor(Math.random() * o.length)]; }
    let w = p.weapons.find(w => w.id === id); if (w) w.lv++; else p.weapons.push(w = { id, lv: 1, t: 0 });
    this.msg(w.lv === 1 ? `获得 ${WEAPONS[id].name}——${WEAPONS[id].desc}` : `${WEAPONS[id].name} 升到 ${w.lv} 级`, KIND[WEAPONS[id].kind][1]);
  }
  xpNeed() { return 5 + this.p.lv * 4; }
  addXp(n) { const p = this.p; p.xp += n; while (p.xp >= this.xpNeed()) { p.xp -= this.xpNeed(); p.lv++; this.pending++; this.emit('levelup', {}); } }
  // 三选一：武器权重高于被动
  choices() {
    const pool = [];
    for (const id in WEAPONS) { const l = this.weaponLv(id); if (l < MAXLV) pool.push({ type: 'weapon', id, lv: l, w: l ? 3 : 2.4, name: WEAPONS[id].name, desc: levelText(id, l), tag: KIND[WEAPONS[id].kind] }); }
    for (const id in PASSIVES) { const l = this.p.passives[id] || 0; if (l < PASSIVE_MAX) pool.push({ type: 'passive', id, lv: l, w: id === 'hull' && this.p.hull < this.p.maxHull * .5 ? 4 : 1.2, name: PASSIVES[id].name, desc: PASSIVES[id].desc, tag: ['被动', '#a8c4d4'] }); }
    const out = [];
    while (out.length < 3 && pool.length) { let r = Math.random() * pool.reduce((a, b) => a + b.w, 0), i = 0; while (i < pool.length - 1 && (r -= pool[i].w) > 0) i++; out.push(pool.splice(i, 1)[0]); }
    return out.length ? out : [{ type: 'heal', name: '紧急修复', desc: '船体 +100', lv: 0, tag: ['补给', '#7dff9a'] }];
  }
  choose(c) {
    this.pending = Math.max(0, this.pending - 1); const p = this.p;
    if (c.type === 'weapon') this.gainWeapon(c.id);
    else if (c.type === 'passive') { p.passives[c.id] = (p.passives[c.id] || 0) + 1; PASSIVES[c.id].f(p); }
    else p.hull = Math.min(p.maxHull, p.hull + 100);
  }

  updateFields(dt) {
    this.fieldT -= dt; this.guideT -= dt;
    if (this.fieldT <= 0) { this.fieldT = .45; this.field = this.level.flow(this.field, this.p.pos, 20); }
    // 导航：到当前目标的 4D 最短路径
    const o = this.objective(); this.goal = o;
    if (!this.guideOpen) { // 先自由探索：探明一半房间，或摧毁全部相位锚后才开启导航
      if (this.explored() < this.exploreGoal() && !this.coreOpen()) return;
      this.guideOpen = true; this.emit('guide', {}); this.msg('导航已校准：跟着光点与 ◇ 前往目标（N 开关）', '#6dffc4');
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
    for (const c of trail) if (this.level.los(this.p.pos, c)) guide = c;
    return { trail, guide: guide || trail[0] || null };
  }
  objective() {
    if (this.portal) return { key: 'portal', pos: this.portal.pos, name: '进入传送门' };
    const an = this.anchors.filter(a => a.hp > 0);
    if (an.length) { // 锁定当前目标直到其被摧毁，避免来回跳
      if (!this.curAnchor || !an.includes(this.curAnchor)) {
        const f = this.level.flow(null, this.p.pos).d; this.curAnchor = an.sort((a, b) => f[this.level.idxOf(a.pos)] - f[this.level.idxOf(b.pos)])[0];
      }
      return { key: 'a' + this.anchors.indexOf(this.curAnchor), pos: this.curAnchor.pos, name: `摧毁相位锚 (剩 ${an.length})` };
    }
    return this.coreE && this.coreE.hp > 0 ? { key: 'core', pos: this.coreE.pos, name: '摧毁六百胞反应堆' } : null;
  }

  // ── 敌人 ──
  ai(e, dt) {
    if (e.hp <= 0) return;
    const p = this.p, d = e.d, L = this.level; e.flash *= Math.exp(-10 * dt);
    Frame.turn(e.f, 'R', 'F', dt * (d.still ? .5 : 1.1)); Frame.turn(e.f, 'U', 'A', dt * (d.still ? .35 : .8));
    Frame.turn(e.f, 'F', 'A', dt * .3); if (Math.random() < .05) Frame.ortho(e.f);
    const to = V.sub(p.pos, e.pos), dist = V.len(to);
    e.lt -= dt; if (e.lt <= 0) { e.lt = .18; e.los = dist < 34 && L.los(e.pos, p.pos); }
    if (!e.alert) {
      if (e.los && dist < (d.still ? 11 : 13) && (this.depth > 1 || this.time > 12 || dist < 6)) { e.alert = true; e.cd = Math.max(e.cd, .9); this.emit('alert', {}); for (const o of this.enemies) if (o.room === e.room && !o.d.still) o.alert = true; }
      else return;
    }
    const dir = V.mul(to, 1 / (dist || 1));
    if (d.speed) {
      let want = [0, 0, 0, 0];
      e.st -= dt;
      if (e.st <= 0) { e.st = 1 + Math.random() * 1.6; e.strafe = V.rand(); e.phase = Math.random() < .5 ? -1 : 1; }
      if (e.los) {
        const s = V.norm(V.mad(e.strafe, dir, -V.dot(e.strafe, dir)));
        want = V.mad(V.mul(dir, d.pref ? clamp((dist - d.pref) * .6, -1, 1) : 1.2), s, e.type === 'kamikaze' ? .15 : .7);
        const off = V.dot(V.sub(e.pos, p.pos), p.f.A);
        // 潜行者故意停在切片之外；其他敌人会慢慢滑入玩家的切片
        const goal = e.type === 'stalker' ? 2.2 * e.phase * (e.cd < .5 ? .2 : 1) : 0;
        want = V.mad(want, p.f.A, clamp((goal - off) * .5, -.8, .8));
      } else if (this.field) {
        const i = L.idxOf(e.pos), n = L.next(this.field, i);
        if (n >= 0) want = V.norm(V.sub(L.centerOf(n), e.pos));
      }
      const wl = V.len(want); if (wl > 1) want = V.mul(want, 1 / wl);
      e.vel = V.lerp(e.vel, V.mul(want, d.speed * (1 + this.depth * .03)), 1 - Math.exp(-3 * dt));
      e.pos = V.mad(e.pos, e.vel, dt); L.collide(e.pos, Math.min(d.r, .7), e.vel);
    }
    if (e.type === 'kamikaze') {
      if (dist < 1.15) { e.hp = 0; this.hurt(d.dmg, e.pos); this.explode(e.pos, [1, .8, .2], 1.4); }
      return;
    }
    e.cd -= dt * (e.los ? 1 : .3);
    if (e.burst > 0) { e.bt -= dt; if (e.bt <= 0) { e.burst--; e.bt = .13; this.enemyShot(e, .04); } }
    if (e.cd <= 0 && e.los && dist < 26) {
      e.cd = d.cd * (.8 + Math.random() * .4) / (1 + this.depth * .04);
      if (d.burst) { e.burst = d.burst; e.bt = 0; }
      else if (d.spread) for (let i = 0; i < d.spread; i++) this.enemyShot(e, .22);
      else if (e.type === 'core') this.coreFire(e);
      else this.enemyShot(e, .05);
      this.emit('eshoot', { dist });
    }
    if (e.type === 'core' && this.coreOpen()) {
      const st = e.hp < e.max * .33 ? 2 : e.hp < e.max * .66 ? 1 : 0;
      if (st > e.phase) { e.phase = st; this.msg('反应堆召来援军！', '#ff7755'); for (let i = 0; i < 2; i++) { this.addEnemy(st === 1 ? 'drone' : 'kamikaze', L.spot(e.room, 1, 2.5), e.room); this.enemies[this.enemies.length - 1].alert = true; } }
    }
  }
  coreOpen() { return this.anchors.every(a => a.hp <= 0); }
  coreFire(e) {
    e.n = (e.n || 0) + 1;
    if (e.n % 3) { for (let i = 0; i < 4 + this.depth; i++) this.enemyShot(e, .16); return; }
    // 沿正二十四胞体的 24 个顶点方向齐射：一道膨胀的 4D 弹壳
    for (const v of Poly.cell24.v) this.shot(e, Frame.world(e.f, v), 4.6);
  }
  enemyShot(e, err) {
    const t = V.dist(e.pos, this.p.pos) / e.d.bspd, aim = V.mad(this.p.pos, this.p.vel, t * .55);
    this.shot(e, V.norm(V.mad(V.norm(V.sub(aim, e.pos)), V.rand(), err * Math.random() * 1.5)), e.d.bspd);
  }
  shot(e, dir, speed) {
    this.bullets.push({ pos: V.mad(e.pos, dir, e.d.r * .8), vel: V.mul(dir, speed), r: .17, dmg: e.d.dmg * (1 + (this.depth - 1) * .12), mine: false, life: 5, color: e.type === 'stalker' ? [.8, .3, 1] : [1, .62, .12], src: e.pos.slice(), bounce: 0, pierce: 0 });
  }
  separate() {
    const E = this.enemies;
    for (let i = 0; i < E.length; i++) for (let j = 0; j < i; j++) {
      const a = E[i], b = E[j]; if (!a.alert || !b.alert) continue;
      const d = V.sub(a.pos, b.pos), l = V.len(d), m = a.d.r + b.d.r + .2;
      if (l < m && l > 1e-6) { const k = (m - l) * .1 / l; if (a.d.speed) a.pos = V.mad(a.pos, d, k); if (b.d.speed) b.pos = V.mad(b.pos, d, -k); }
    }
    for (const e of E) if (e.d.still) { // 大型目标是实体，推开飞船
      const d = V.sub(this.p.pos, e.pos), l = V.len(d), m = e.d.r * .85 + PR;
      if (l < m && l > 1e-6) { this.p.pos = V.mad(e.pos, d, m / l); this.level.collide(this.p.pos, PR, this.p.vel); }
    }
  }
  damage(e, dmg, at) {
    if (e.hp <= 0) return;
    if (e.type === 'core' && !this.coreOpen()) { this.emit('deflect', {}); this.burst(at, [.3, .7, 1], 4, 3); if (!this.warned || this.time - this.warned > 4) { this.warned = this.time; this.msg('反应堆有相位护盾——先摧毁相位锚', '#7ac8ff'); } return; }
    e.hp -= dmg; e.flash = 1; e.alert = true;
    this.burst(at, [1, .8, .5], 3, 3); this.emit('hit', {}); this.hitMark = .12;
    if (e.hp > 0) return;
    this.kills++; this.score += e.d.score * this.depth;
    const big = e.d.still || e.type === 'heavy';
    this.explode(e.pos, e.type === 'anchor' ? [.3, .9, 1] : [1, .55, .2], big ? 2.4 : 1.3);
    const n = Math.round((e.d.score / 8 + 1) * (.7 + Math.random() * .6));
    for (let i = 0; i < Math.min(n, 14); i++) this.pickups.push(this.mkPickup('nanite', e.pos, null, V.mul(V.rand(), 2 + Math.random() * 2)));
    const r = Math.random();
    if (r < .13) this.pickups.push(this.mkPickup('hull', e.pos, null, V.mul(V.rand(), 1.5)));
    else if (r < .17 || e.type === 'anchor') this.pickups.push(this.mkPickup('weapon', e.pos, this.rollWeapon(), V.mul(V.rand(), 1.5)));
    if (e.type === 'anchor') { const k = this.anchors.filter(a => a.hp > 0).length; this.msg(k ? `相位锚已摧毁，还剩 ${k} 个` : '反应堆护盾已解除！', '#7fffd4'); }
    if (e.type === 'core') {
      this.portal = { pos: e.pos.slice(), f: Frame.identity(), t: 0 };
      this.bullets = this.bullets.filter(b => b.mine);
      for (const o of this.enemies) if (o !== e && o.room === e.room && o.hp > 0) { o.hp = 0; this.explode(o.pos, [1, .5, .2], 1.2); }
      this.shake = 1.4; this.emit('coredead', {}); this.msg('反应堆崩解——传送门已开启', '#7fffd4');
      for (let i = 0; i < 5; i++) this.explode(V.mad(e.pos, V.rand(), 1.2), [1, .4, .15], 2);
    }
  }
  hurt(dmg, src) {
    const p = this.p; if (this.state !== 'play' || this.god) return;
    const s = Math.min(p.shield, dmg); p.shield -= s; p.hull -= dmg - s; p.shieldDelay = 3.5;
    this.shake = Math.min(1, this.shake + dmg * .025); this.hurts.push({ l: this.local(src), t: 1 }); this.emit('hurt', { hull: dmg > s });
    if (p.hull <= 0) { p.hull = 0; this.state = 'dead'; this.explode(p.pos, [1, .5, .2], 2.5); this.emit('dead', {}); }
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
      if (b.homing && !dead) {
        let t = b.target && b.target.hp > 0 ? b.target : null;
        if (!t) { let bd = 12; for (const e of this.enemies) { const d = V.dist(e.pos, b.pos); if (d < bd && e.hp > 0 && V.dot(V.sub(e.pos, b.pos), b.vel) > 0) { bd = d; t = e; } } }
        if (t) { const s = V.len(b.vel); b.vel = V.mul(V.norm(V.lerp(V.mul(b.vel, 1 / s), V.norm(V.sub(t.pos, b.pos)), 1 - Math.exp(-b.homing * dt))), s); }
      }
      const n = Math.ceil(V.len(b.vel) * dt / .3) || 1;
      for (let s = 0; s < n && !dead; s++) {
        const prev = b.pos; b.pos = V.mad(b.pos, b.vel, dt / n);
        if (L.solidAt(b.pos)) {
          if (b.bounce > 0) {
            b.bounce--;
            for (let a = 0; a < 4; a++) { const q = prev.slice(); q[a] = b.pos[a]; if (L.solidAt(q)) b.vel[a] *= -1; }
            b.pos = prev; continue;
          }
          b.pos = prev; dead = true; this.impact(b); break;
        }
        if (b.mine) {
          for (const e of this.enemies) if (e.hp > 0 && e !== b.hit && V.dist(e.pos, b.pos) < e.d.r + b.r) {
            this.damage(e, b.dmg, b.pos);
            if (b.pierce > 0) { b.pierce--; b.hit = e; } else { dead = true; this.impact(b, e); break; }
          }
        } else if (V.dist(p.pos, b.pos) < PR * .8 + b.r) { dead = true; this.hurt(b.dmg, b.src); this.burst(b.pos, b.color, 5, 3); }
      }
      if (!dead) keep.push(b);
      if (b.missile && !dead) this.parts.push({ pos: b.pos.slice(), vel: V.mul(V.rand(), .4), life: .4, max: .4, color: [1, .6, .25], size: .1 });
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
      const d = V.sub(p.pos, k.pos), l = V.len(d), R = (k.type === 'nanite' ? 4.5 : 2.8) * p.magnet;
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
    if (k.type === 'nanite') this.addXp(1);
    else if (k.type === 'hull') { p.hull = Math.min(p.maxHull, p.hull + 50); this.msg('船体 +50', '#7dff9a'); }
    else this.gainWeapon(k.weapon);
    this.emit('pickup', { t: k.type });
  }
  updateFx(dt) {
    for (const q of this.parts) { q.life -= dt; q.pos = V.mad(q.pos, q.vel, dt); q.vel = V.mul(q.vel, 1 - 2 * dt); }
    this.parts = this.parts.filter(q => q.life > 0);
    for (const b of this.beams) b.life -= dt; this.beams = this.beams.filter(b => b.life > 0);
    for (const b of this.blasts) b.life -= dt; this.blasts = this.blasts.filter(b => b.life > 0);
    for (const b of this.lights) b.life -= dt; this.lights = this.lights.filter(b => b.life > 0);
    for (const h of this.hurts) h.t -= dt; this.hurts = this.hurts.filter(h => h.t > 0);
    this.shake *= Math.exp(-4 * dt); this.hitMark = Math.max(0, (this.hitMark || 0) - dt);
  }
}
