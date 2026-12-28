'use strict';
// ───────── HUD（2D canvas 叠加层） ─────────
const C_ANA = '#ff4a45', C_KATA = '#4da3ff', C_UI = '#dcb8ff', C_OK = '#5dff8f';
const FONT = '"Bahnschrift","Microsoft YaHei UI","PingFang SC",sans-serif';
class Hud {
  constructor(canvas) { this.c = canvas; this.x = canvas.getContext('2d'); this.msgs = []; this.resetMap(); }
  resize(W, H, dpr) { if (this.c.width !== W || this.c.height !== H) { this.c.width = W; this.c.height = H; } this.W = W / dpr; this.H = H / dpr; this.dpr = dpr; }
  // 掉落物的名字；修复道具返回空
  dropName(g, k) { return k.free && k.mission ? MISSIONS[k.mission].reward : k.weapon ? WEAPONS[k.weapon].name + (g.weaponLv(k.weapon) ? ' Lv' + Math.min(MAXLV, g.weaponLv(k.weapon) + 1) : '') : k.mission ? MISSIONS[k.mission].text(g.missionGoal(k.mission)) : ''; }
  pipRects() { const w = clamp(this.W * .17, 130, 250), h = w * .63, y = 34; return [{ x: this.W - w - 18, y, w, h }, { x: 18, y, w, h }]; }
  text(s, x, y, size, color, align = 'left', weight = 400) { const c = this.x; c.font = `${weight} ${size}px ${FONT}`; c.textAlign = align; c.fillStyle = color; c.fillText(s, x, y); }
  bar(x, y, w, h, v, color, label, val) {
    const c = this.x; c.fillStyle = 'rgba(18,6,30,.55)'; c.fillRect(x, y, w, h); c.fillStyle = color; c.fillRect(x, y, w * clamp(v, 0, 1), h);
    c.fillStyle = 'rgba(0,0,0,.35)'; for (let i = 1; i < 10; i++) c.fillRect(x + w * i / 10, y, 1, h);
    this.text(label, x, y - 4, 11, 'rgba(224,205,245,.8)'); this.text(val, x + w, y - 4, 12, '#fff', 'right', 600);
  }
  project(l, fov) { const s = this.H / 2 / fov; return [this.W / 2 + l[0] / l[2] * s, this.H / 2 - l[1] / l[2] * s]; }
  anaColor(a) { return Math.abs(a) < .6 ? C_OK : a > 0 ? C_ANA : C_KATA; }
  tint4(a) { return `rgb(${shift4([1, .85, .3], a, {}, .75).map(v => v * 255 | 0)})`; } // 与物体、轨迹、墙壁同一套红蓝移
  anaText(a) { return Math.abs(a) < .6 ? '' : (a > 0 ? '▲ ' : '▼ ') + Math.abs(a).toFixed(1); }
  // 说明文字只在前 max 次出现，每次最多 dur 秒；次数跨局保存。中断 2 秒以上再出现算新的一次
  tip(key, max = 3, dur = 5) {
    const now = performance.now() / 1000; if (!this.tips) { try { this.tips = JSON.parse(localStorage.sz4dTips || '{}'); } catch (_) { this.tips = {}; } this.tipT = {}; }
    const t = this.tipT[key] || (this.tipT[key] = { last: -99, start: 0 }), n = this.tips[key] || 0;
    if (n >= max && t.last === -99) return false;
    if (!dur || now - t.last > 2) { if (n >= max) { t.last = now; t.start = -99; return false; } this.tips[key] = n + 1; localStorage.sz4dTips = JSON.stringify(this.tips); t.start = now; }
    t.last = now; return !dur || now - t.start < dur;
  }
  // 屏幕外目标钳到椭圆边缘
  place(l, fov) {
    const rx = this.W * .36, ry = this.H * .36, cx = this.W / 2, cy = this.H / 2;
    if (l[2] > .2) { const [x, y] = this.project(l, fov); if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1.25) return { x, y, on: true }; }
    const a = Math.atan2(-l[1], l[0]); return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry, on: false, a };
  }
  draw(g, fov, ui) {
    const c = this.x, W = this.W, H = this.H, p = g.p, cx = W / 2, cy = H / 2;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.clearRect(0, 0, W, H); if (g.state === 'dead') return;
    c.shadowColor = 'rgba(0,0,0,.7)'; c.shadowBlur = 3; c.lineWidth = 1.5;

    // 敌人标记
    for (const e of g.enemies) {
      if (!e.alert || !e.los) continue; const l = g.local(e.pos), q = this.place(l, fov), col = this.anaColor(l[3]), lock = e === g.lock, hard = e === g.hard;
      const charge = e.wind > 0 ? e.wind / e.d.wind : e.mode === 1 ? e.mt / .75 : 0; // 蓄力预警：圈越缩越小，变白 = 方向已锁死 / 马上冲过来
      if (q.on && charge > 0) { const R = clamp(e.d.r / l[2] * H / 2 / fov, 12, 130) * (.9 + 1.6 * charge); c.strokeStyle = (e.wind || e.mt) < .25 ? '#fff' : '#ffb02e'; c.lineWidth = 2.5; c.beginPath(); c.arc(q.x, q.y, R, 0, Math.PI * 2); c.stroke(); c.lineWidth = 1.5; }
      if (q.on) {
        const r = lock ? clamp(e.d.r * 1.5 / l[2] * H / 2 / fov, 14, 120) : 0;
        if (lock) {
          c.strokeStyle = g.lockOk ? col : '#888'; c.lineWidth = 2;
          for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { c.beginPath(); c.moveTo(q.x + sx * r, q.y + sy * r * .55); c.lineTo(q.x + sx * r, q.y + sy * r); c.lineTo(q.x + sx * r * .55, q.y + sy * r); c.stroke(); }
          if (hard) { c.beginPath(); c.arc(q.x, q.y, r * 1.18, g.time * 2, g.time * 2 + 1.2); c.stroke(); c.beginPath(); c.arc(q.x, q.y, r * 1.18, g.time * 2 + Math.PI, g.time * 2 + Math.PI + 1.2); c.stroke(); }
          c.fillStyle = 'rgba(0,0,0,.5)'; c.fillRect(q.x - 34, q.y + r + 7, 68, 4); c.fillStyle = '#ff3fa8'; c.fillRect(q.x - 34, q.y + r + 7, 68 * e.hp / e.max, 4);
          if (this.tip('foe:' + e.type + (e.rare ? '+' : ''))) this.text(e.d.name, q.x, q.y - r - 20, 12, '#fff', 'center', 600);
          this.text(this.anaText(l[3]) + (!g.lockOk && !hard && this.tip('align') ? g.easy ? '  滚轮对齐' : '  中键对齐' : ''), q.x, q.y - r - 6, 12, g.lockOk ? col : '#ffd36a', 'center', 600);
        } else if (Math.abs(l[3]) > .6) this.tri(q.x, q.y - clamp(e.d.r * 1.3 / l[2] * H / 2 / fov, 10, 60) - 6, 5, l[3] > 0, col);
      } else { c.save(); c.translate(q.x, q.y); c.rotate(q.a); c.fillStyle = col; c.beginPath(); c.moveTo(9, 0); c.lineTo(-4, -6); c.lineTo(-4, 6); c.fill(); c.restore(); }
    }
    // 锁定的掉落物
    const it = g.hard && !g.hard.d ? g.hard : null;
    if (it) {
      const l = g.local(it.pos), q = this.place(l, fov), col = this.anaColor(l[3]), name = this.dropName(g, it) || '修复';
      if (q.on) {
        const r = clamp(.7 / l[2] * H / 2 / fov, 16, 90); c.strokeStyle = col; c.lineWidth = 2;
        for (let i = 0; i < 4; i++) { const a = g.time * 1.5 + i * Math.PI / 2; c.beginPath(); c.arc(q.x, q.y, r, a, a + .9); c.stroke(); }
        this.text(name, q.x, q.y + r + 18, 13, '#fff', 'center', 600); this.text(this.anaText(l[3]), q.x, q.y + r + 33, 11, col, 'center');
      } else { c.save(); c.translate(q.x, q.y); c.rotate(q.a); c.fillStyle = col; c.beginPath(); c.moveTo(13, 0); c.lineTo(-5, -8); c.lineTo(-5, 8); c.fill(); c.restore(); }
    }
    // 导航
    if (g.guideOn && g.guide) {
      const l = g.local(g.guide), q = this.place(l, fov), col = this.anaColor(l[3]); c.strokeStyle = col; c.lineWidth = 2;
      c.beginPath(); c.moveTo(q.x, q.y - 9); c.lineTo(q.x + 9, q.y); c.lineTo(q.x, q.y + 9); c.lineTo(q.x - 9, q.y); c.closePath(); c.stroke();
      if (Math.abs(l[3]) > .6) this.tri(q.x, q.y + (l[3] > 0 ? -17 : 17), 6, l[3] > 0, col);
      this.text(this.anaText(l[3]), q.x + 15, q.y + 4, 12, col, 'left', 600);
    }
    if (ui.map) { const C = Math.cos(.9), Q = Math.sin(.9); this.drawMap(c, g, cx, H * .42, H / 50, [[1, 0, 0], [0, C, Q], [0, -Q, C]], true); } // 斜俯视：正前方朝上
    // 简单模式：四维通路提示
    const ways = g.passages(); ways.forEach((w, i) => {
      const col = w.up ? C_ANA : C_KATA, name = w.up ? '▲ ANA' : '▼ KATA';
      if (w.inside) { this.text(name, cx, cy + 92 + i % 4 * 22, 16, col, 'center', 600); return; }
      const l = g.local(w.pos), q = this.place(l, fov), dy = w.pair ? w.up ? -5 : 15 : 0;
      if (q.on) { q.y += dy; this.text(name, q.x, q.y - 6, 14, '#fff', 'center', 600); }
      else { c.save(); c.translate(q.x, q.y); c.rotate(q.a); c.fillStyle = col; c.beginPath(); c.moveTo(14, 0); if (!w.pair || w.up) c.lineTo(-5, -9); else c.lineTo(-5, 0); if (!w.pair || !w.up) c.lineTo(-5, 9); else c.lineTo(-5, 0); c.fill(); c.restore(); this.text(name, q.x, q.y + (w.pair && !w.up ? 40 : 24), 12, col, 'center', 600); }
    });
    // 【导航】：当前房间每条通道口；没去过的亮，去过的暗。简单模式里第四轴的通道已有 ANA / KATA 标记，不重复画
    if (p.nav) for (const w of g.exits()) {
      if (g.easy && w.axis === 3) continue;
      const l = g.local(w.pos), q = this.place(l, fov), col = this.anaColor(l[3]); c.globalAlpha = w.to.visited ? .5 : 1; c.strokeStyle = c.fillStyle = col;
      const four = Math.abs(l[3]) > .6, ink = w => { c.save(); c.strokeStyle = 'rgba(0,0,0,.75)'; c.lineWidth = w + 3; c.stroke(); c.restore(); c.lineWidth = w; c.stroke(); };
      if (q.on) { // 画面内：框住通道口
        const s = clamp(1.35 / Math.max(.5, l[2]) * H / 2 / fov, 16, 60); c.beginPath();
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { c.moveTo(q.x + sx * s, q.y + sy * s * .5); c.lineTo(q.x + sx * s, q.y + sy * s); c.lineTo(q.x + sx * s * .5, q.y + sy * s); }
        ink(3); if (four) this.tri(q.x, q.y, 10, l[3] > 0, col);
      } else { // 画面外：边缘双箭头
        c.save(); c.translate(q.x, q.y); c.rotate(q.a); c.beginPath(); for (const o of [-9, 1]) { c.moveTo(o - 5, -12); c.lineTo(o + 7, 0); c.lineTo(o - 5, 12); } ink(3.5); c.restore();
        if (four) this.tri(q.x - Math.cos(q.a) * 30, q.y - Math.sin(q.a) * 30, 9, l[3] > 0, col);
      }
      c.globalAlpha = 1;
    }
    // 准星
    c.strokeStyle = g.onTarget ? C_OK : 'rgba(245,235,255,.9)'; c.lineWidth = 1.6; const s = 7 + p.recoil * 5;
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { c.beginPath(); c.moveTo(cx + x * s, cy + y * s); c.lineTo(cx + x * (s + 7), cy + y * (s + 7)); c.stroke(); }
    c.fillStyle = '#fff'; c.fillRect(cx - 1, cy - 1, 2, 2);
    if (g.hitMark > 0) { c.strokeStyle = '#ffe14d'; for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { c.beginPath(); c.moveTo(cx + x * 5, cy + y * 5); c.lineTo(cx + x * 11, cy + y * 11); c.stroke(); } }
    // 受击方向
    for (const h of g.hurts) {
      const l = g.local(h.pos), a = Math.atan2(-l[1], l[0]); c.globalAlpha = h.t; c.strokeStyle = this.tint4(l[3]); c.lineWidth = 5;
      c.beginPath(); c.arc(cx, cy, 78, a - .35, a + .35); c.stroke(); c.globalAlpha = 1;
    }
    // 敌意箭头：指向刚现身的敌人，随视角实时转动，颜色按第四维偏移红蓝移
    let warn = 0;
    for (const h of g.threats) {
      const l = g.local(h.e.pos), a = Math.atan2(-l[1], l[0]), off = Math.hypot(l[0], l[1]); warn = Math.max(warn, h.t);
      if (l[2] > 0 && off < l[2] * .12) continue; // 已经在准星上，不用再指
      c.save(); c.translate(cx, cy); c.rotate(a); c.translate(108 + 6 * Math.sin(h.t * 9), 0); c.globalAlpha = Math.min(1, h.t); c.fillStyle = this.tint4(l[3]); c.strokeStyle = 'rgba(0,0,0,.7)'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(20, 0); c.lineTo(-8, -15); c.lineTo(-1, 0); c.lineTo(-8, 15); c.closePath(); c.fill(); c.stroke(); c.restore();
    }
    if (warn && this.tip('warn')) { c.globalAlpha = Math.min(1, warn); this.text('侦测到敌意', cx, cy + 158, 14, '#ffd84d', 'center', 600); c.globalAlpha = 1; }
    if (g.homeT > 0) { // 回城读条
      const k = g.homeT / HOME_TIME; c.lineWidth = 5; c.strokeStyle = 'rgba(10,4,24,.65)'; c.beginPath(); c.arc(cx, cy, 52, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = '#5dff8f'; c.beginPath(); c.arc(cx, cy, 52, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); c.stroke(); this.text(`回城 ${(HOME_TIME - g.homeT).toFixed(1)}`, cx, cy + 78, 14, '#5dff8f', 'center', 600);
    }
    if (p.out && this.tip('void', 3, 8)) this.text('按 B 回城', cx, cy + 180, 14, C_UI, 'center', 600);
    // 【沉稳】蓄势与无敌、【勇气】期间无害的敌人
    if (p.steady && (p.invul || p.still > .15)) {
      c.strokeStyle = '#ffe14d'; c.lineWidth = p.invul ? 3 : 2; c.globalAlpha = p.invul ? .75 + .25 * Math.sin(g.time * 5) : .6; c.beginPath(); c.arc(cx, cy, 34, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (p.invul ? 1 : p.still)); c.stroke(); c.globalAlpha = 1;
      if (p.invul && this.tip('invul')) this.text('无敌', cx, cy + 54, 13, '#ffe14d', 'center', 600);
    }
    if (p.blockT > 0) { c.strokeStyle = '#ffe14d'; c.lineWidth = 4; c.globalAlpha = p.blockT / .35; c.beginPath(); c.arc(cx, cy, 34 + (1 - p.blockT / .35) * 40, 0, Math.PI * 2); c.stroke(); c.globalAlpha = 1; }
    if (p.brave) for (const e of g.enemies) if (e.fresh > 0 && e.los && e.hp > 0) {
      const l = g.local(e.pos); if (l[2] < .5) continue; const [x, y] = this.project(l, fov), R = clamp(e.d.r / l[2] * H / 2 / fov, 10, 160) + 8;
      c.strokeStyle = '#5dff8f'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * e.fresh); c.stroke(); if (this.tip('fresh')) this.text('无害', x, y + R + 15, 12, '#5dff8f', 'center', 600);
    }
    this.ruler(g, cx, cy);
    // 左下状态
    const bw = clamp(W * .17, 150, 230), bx = 24;
    this.bar(bx, H - 40, bw, 9, p.hull / p.maxHull, p.hull < p.maxHull * .3 ? '#ff3fa8' : '#4dff7c', '船体', Math.ceil(p.hull) + '');
    this.bar(bx, H - 72, bw, 9, p.shield / p.maxShield, '#b84dff', '护盾', Math.ceil(p.shield) + '');
    this.bar(bx, H - 104, bw, 5, p.boost, p.boostLock ? '#ff3fa8' : '#ffe14d', '加力', '');
    // 右下：武器列表（细条 = 冷却）
    const rx = W - 24;
    p.weapons.forEach((w, i) => {
      const D = WEAPONS[w.id], y = H - 34 - (p.weapons.length - 1 - i) * 23, col = `rgb(${D.color.map(v => 90 + v * 165 | 0)})`;
      this.text(D.name, rx - 46, y, 14, col, 'right', 600); this.text(w.lv >= MAXLV ? 'MAX' : 'Lv' + w.lv, rx, y, 12, '#fff', 'right', 600);
      c.fillStyle = 'rgba(18,6,30,.5)'; c.fillRect(rx - 120, y + 5, 120, 2); c.fillStyle = col; c.fillRect(rx - 120, y + 5, 120 * (1 - clamp(w.t / (w.cd || 1), 0, 1)), 2);
    });
    // 左侧：进行中的强化任务
    const pr = this.pipRects()[1], my = ui.pip ? pr.y + pr.h + 46 : 46;
    p.missions.forEach((m, i) => {
      const D = MISSIONS[m.id], y = my + i * 40, w = pr.w;
      this.text(D.short, pr.x, y, 13, '#ffe14d', 'left', 600); this.text(`${Math.floor(m.n)}/${m.goal}`, pr.x + w, y, 13, '#fff', 'right', 600);
      c.fillStyle = 'rgba(18,6,30,.6)'; c.fillRect(pr.x, y + 5, w, 3); c.fillStyle = '#ffe14d'; c.fillRect(pr.x, y + 5, w * clamp(m.n / m.goal, 0, 1), 3);
      if (this.tip('mission:' + m.id, 3, 10)) this.text(D.reward, pr.x, y + 21, 11, 'rgba(224,205,245,.85)');
    });
    // 附近的武器与任务标名
    for (const k of g.pickups) { if (k.type === 'hull' || k === it) continue; const l = g.local(k.pos); if (l[2] < .5 || V.len(l) > 16 || Math.abs(l[3]) > 7) continue; const [x, y] = this.project(l, fov); const up = clamp(.5 / l[2] * H / 2 / fov, 8, 90) + 8; this.text(this.dropName(g, k), x, y - up - 14, 12, k.weapon ? KIND[WEAPONS[k.weapon].kind][1] : '#ffe14d', 'center', 600); if (Math.abs(l[3]) > .6) this.text(this.anaText(l[3]), x, y - up, 11, this.anaColor(l[3]), 'center'); }
    // 画中画边框
    if (ui.pip) this.pipRects().forEach((r, i) => {
      const col = i ? C_KATA : C_ANA; c.strokeStyle = col; c.globalAlpha = .7; c.strokeRect(r.x, r.y, r.w, r.h); c.globalAlpha = 1;
      const d = g.level.raycast(p.pos, V.mul(p.f.A, i ? -1 : 1), 30);
      this.text(i ? '◀ KATA' : 'ANA ▶', i ? r.x : r.x + r.w, r.y - 7, 12, col, i ? 'left' : 'right', 600);
      this.text(d.toFixed(1) + (this.tip('pip' + i, 3, 15) ? g.easy ? i ? '  滚轮向下' : '  滚轮向上' : i ? '  Z 键转入' : '  X 键转入' : ''), i ? r.x : r.x + r.w, r.y + r.h + 15, 11, 'rgba(224,205,245,.85)', i ? 'left' : 'right');
      c.strokeStyle = 'rgba(255,255,255,.4)'; c.beginPath(); c.moveTo(r.x + r.w / 2 - 4, r.y + r.h / 2); c.lineTo(r.x + r.w / 2 + 4, r.y + r.h / 2); c.moveTo(r.x + r.w / 2, r.y + r.h / 2 - 4); c.lineTo(r.x + r.w / 2, r.y + r.h / 2 + 4); c.stroke();
    });
    // 顶部目标
    if (g.goal) this.text(`${g.depth}   ${g.goal.name}` + (g.guideOpen && g.goalDist > 0 ? `   ${g.goalDist} 格` : ''), cx, 26, 14, C_UI, 'center', 600);
    if (!g.guideOpen) { // 探索进度
      const n = g.exploreGoal(), k = Math.min(g.explored(), n), w = 13, x0 = cx - n * w / 2;
      for (let i = 0; i < n; i++) { c.fillStyle = i < k ? C_OK : 'rgba(150,120,175,.45)'; c.fillRect(x0 + i * w, 36, w - 3, 4); }
      if (this.tip('explore', 3, 12)) this.text(`探索 ${n} 个房间后开启目标指引`, cx, 55, 12, 'rgba(224,205,245,.9)', 'center');
    }
    if (g.goal && g.goal.key === 'core' && V.dist(g.coreE.pos, p.pos) < 20) { c.fillStyle = 'rgba(0,0,0,.5)'; c.fillRect(cx - 150, 36, 300, 7); c.fillStyle = '#ffe14d'; c.fillRect(cx - 150, 36, 300 * g.coreE.hp / g.coreE.max, 7); }
    // 消息
    this.msgs = this.msgs.filter(m => m.t > 0); this.msgs.slice(-4).forEach((m, i, a) => { m.t -= ui.dt; c.globalAlpha = Math.min(1, m.t); this.text(m.text, cx, (g.guideOpen ? 62 : 80) + i * 21, 15, m.color || '#fff', 'center', 600); c.globalAlpha = 1; });
    if (ui.hint) { c.font = `600 16px ${FONT}`; const tw = c.measureText(ui.hint).width; c.shadowBlur = 0; c.fillStyle = 'rgba(18,6,30,.8)'; c.fillRect(cx - tw / 2 - 16, H * .74 - 22, tw + 32, 34); c.fillStyle = C_ANA; c.fillRect(cx - tw / 2 - 16, H * .74 - 22, 3, 34); this.text(ui.hint, cx, H * .74 + 1, 16, '#fff', 'center', 600); }
    c.shadowBlur = 0;
  }
  tri(x, y, r, up, col) { const c = this.x, s = up ? -1 : 1; c.fillStyle = col; c.beginPath(); c.moveTo(x, y + s * r); c.lineTo(x - r, y - s * r * .6); c.lineTo(x + r, y - s * r * .6); c.fill(); }
  // 第四轴标尺：沿飞船 ana 轴采样，灰=墙，飞船在正中
  ruler(g, cx, cy) {
    const c = this.x, p = g.p, x = cx + Math.min(this.W * .27, 330), h = Math.min(this.H * .36, 300), R = 7, y = v => cy - v / R * h / 2;
    c.fillStyle = 'rgba(18,6,30,.5)'; c.fillRect(x - 6, cy - h / 2, 12, h);
    for (let v = -R; v < R; v += .25) if (g.level.solidAt(V.mad(p.pos, p.f.A, v + .125))) { c.fillStyle = 'rgba(170,145,195,.55)'; c.fillRect(x - 6, y(v + .25), 12, h / R / 8 + .6); }
    c.fillStyle = C_ANA; c.fillRect(x - 8, cy - h / 2 - 3, 16, 2); c.fillStyle = C_KATA; c.fillRect(x - 8, cy + h / 2 + 1, 16, 2);
    this.text('ANA', x, cy - h / 2 - 9, 11, C_ANA, 'center', 600); this.text('KATA', x, cy + h / 2 + 15, 11, C_KATA, 'center', 600);
    c.fillStyle = '#fff'; c.fillRect(x - 11, cy - 1, 22, 2);
    for (const e of g.enemies) { if (!e.alert || !e.los) continue; const l = g.local(e.pos); if (Math.abs(l[3]) > R) continue; c.fillStyle = this.anaColor(l[3]); c.beginPath(); c.arc(x, y(l[3]), e === g.lock ? 5 : 3, 0, 7); c.fill(); }
    if (g.guideOn && g.guide) { const a = clamp(g.local(g.guide)[3], -R, R); c.strokeStyle = C_OK; c.lineWidth = 2; c.beginPath(); c.moveTo(x + 12, y(a)); c.lineTo(x + 20, y(a) - 5); c.lineTo(x + 20, y(a) + 5); c.closePath(); c.stroke(); }
  }
  // 地图视角：作用在切片三轴(右,上,前)上的旋转矩阵。拖动时绕屏幕轴累积旋转，可转到任意角度
  resetMap() { this.mapM = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; this.turnMap(0, .45); }
  turnMap(ax, ay) {
    const c = Math.cos(ax), s = Math.sin(ax), C = Math.cos(ay), S = Math.sin(ay), [X, Y, Z] = this.mapM;
    const x = X.map((v, i) => v * c - Z[i] * s), z = Z.map((v, i) => v * c + X[i] * s);
    this.mapM = [x, Y.map((v, i) => v * C + z[i] * S), z.map((v, i) => v * C - Y[i] * S)];
    const n = v => { const l = Math.hypot(...v); return v.map(q => q / l); }, d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; // 消除累积误差
    const a = n(this.mapM[0]), k = d(a, this.mapM[1]), b = n(this.mapM[1].map((v, i) => v - a[i] * k));
    this.mapM = [a, b, [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]];
  }
  // 地图：4D 房间图。切片三轴按 mapM 正投影，ana 用红/蓝着色并在屏幕上斜向错开
  map(canvas, g) {
    const dpr = devicePixelRatio || 1, W = canvas.clientWidth, H = canvas.clientHeight; if (!W) return; canvas.width = W * dpr; canvas.height = H * dpr;
    const c = canvas.getContext('2d'); c.scale(dpr, dpr); this.drawMap(c, g, W / 2, H / 2, Math.min(W, H) / 46, this.mapM, false);
    c.textAlign = 'left'; c.font = `12px ${FONT}`; c.fillStyle = C_ANA; c.fillText('■ 在 ANA 侧', 12, H - 12); c.fillStyle = C_KATA; c.fillText('■ 在 KATA 侧', 96, H - 12); c.fillStyle = '#e6d0ff'; c.fillText('■ 同一切片   虚线＝穿越第四维的走廊', 186, H - 12); if (g.pathLv) { c.fillStyle = '#ffd84d'; c.fillText('━ 走过的轨迹（' + PATHS[g.pathLv][0] + '）', 12, H - 30); }
  }
  // over：Tab 覆盖层，半透明、正前方朝上、不画机头箭头
  drawMap(c, g, cx, cy, S, [X, Y, Z], over) {
    const K = over ? .75 : 1; c.save(); c.shadowBlur = 0;
    // 覆盖层用透视：眼睛在飞船后上方 D 个单位处，近大远小；暂停菜单里的地图仍是平行投影
    const D = over ? 20 : 1e9, NZ = -D * .65;
    const me = g.level.home(g.p.pos), view = pos => { const l = Frame.local(g.p.f, V.sub(pos, me)), d = m => m[0] * l[0] + m[1] * l[1] + m[2] * l[2]; return [d(X) + l[3] * .38, d(Y) + l[3] * .3, d(Z), l[3]]; };
    const scr = q => { const k = D / (D + q[2]); return { x: cx + q[0] * S * k, y: cy - q[1] * S * k, a: q[3], z: q[2], k }; }, pj = pos => scr(view(pos));
    const line = (p, q) => { // 裁掉绕到眼睛后面的部分
      if (p[2] < NZ && q[2] < NZ) return null; const at = (u, v) => V.lerp(u, v, (NZ - u[2]) / (v[2] - u[2]));
      return [scr(p[2] < NZ ? at(p, q) : p), scr(q[2] < NZ ? at(q, p) : q)];
    };
    const L = g.level, sec = L.secret && L.secret.visited ? L.secret : null, known = r => r.visited || r.links.some(q => q.visited), col = a => Math.abs(a) <= 1 ? '#e6d0ff' : a > 0 ? C_ANA : C_KATA;
    for (const l of sec ? [...L.links, sec.link] : L.links) { // 走廊画成两端粗细不同的带子；穿越第四维的画成一段段虚线
      if (!l.a.visited && !l.b.visited) continue; const va = view(l.a.c.map(v => v + .5)), vb = view(l.b.c.map(v => v + .5)), ends = line(va, vb); if (!ends) continue;
      const [a, b] = ends, gr = c.createLinearGradient(a.x, a.y, b.x, b.y); gr.addColorStop(0, col(a.a)); gr.addColorStop(1, col(b.a)); c.fillStyle = gr; c.globalAlpha = .55 * K;
      const len = Math.hypot(b.x - a.x, b.y - a.y); if (len < 1) continue; const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len, W0 = over ? 2.8 : 1.5, dash = Math.abs(va[3] - vb[3]) > 5, n = dash ? Math.max(2, Math.round(len / (over ? 18 : 10))) : 1;
      c.beginPath();
      for (let i = 0; i < n; i++) { const t0 = i / n, t1 = dash ? (i + .55) / n : 1, P = t => [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, W0 * (a.k + (b.k - a.k) * t)], u = P(t0), v = P(t1);
        c.moveTo(u[0] + nx * u[2], u[1] + ny * u[2]); c.lineTo(v[0] + nx * v[2], v[1] + ny * v[2]); c.lineTo(v[0] - nx * v[2], v[1] - ny * v[2]); c.lineTo(u[0] - nx * u[2], u[1] - ny * u[2]); }
      c.fill();
    }
    c.globalAlpha = .9 * K; c.strokeStyle = '#ffd84d'; // 走过的轨迹，按远近分四档粗细
    const pp = g.path.pts.map(view), runs = [[], [], [], []];
    for (const [i, j, t] of g.path.edges) if (g.pathFade(t) > 0) { const q = line(pp[i], pp[j]); if (q) runs[over ? clamp(Math.floor(q[0].k * 2 - .4), 0, 3) : 0].push(q); }
    runs.forEach((R, i) => { if (!R.length) return; c.lineWidth = over ? 1 + i : 1.5; c.beginPath(); for (const [p, q] of R) { c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); } c.stroke(); });
    c.globalAlpha = 1; c.textAlign = 'center';
    for (const { r, q } of (sec ? [...L.rooms, sec] : L.rooms).filter(known).map(r => ({ r, q: pj(r.c.map(v => v + .5)) })).filter(o => o.q.z > NZ).sort((a, b) => b.q.z - a.q.z)) { // 远的先画，近的略大
      let s = over ? clamp(S * .85, 13, 22) * q.k : 11 * clamp(1 - q.z * .009, .72, 1.3); if (r.huge || r.boss) s *= 1.55; c.fillStyle = `rgba(30,10,48,${over ? .5 : .95})`; c.strokeStyle = col(q.a); c.globalAlpha = (r.visited ? 1 : .55) * K; c.lineWidth = 2; c.fillRect(q.x - s, q.y - s, s * 2, s * 2); c.strokeRect(q.x - s, q.y - s, s * 2, s * 2);
      const an = L.anchorRooms.includes(r) && g.anchors.some(a => a.hp > 0 && a.room === r), seen = r.visited || g.guideOpen, t = !seen ? '?' : r === sec ? '秘' : r === L.core ? '堆' : an ? '锚' : r === L.start ? '始' : r.visited ? '' : '?'; c.font = `600 ${over ? Math.round(s * .95) : 12}px ${FONT}`; c.fillStyle = !seen ? '#dfe' : r === L.core ? '#ffe14d' : an ? '#ffe14d' : '#dfe'; c.fillText(t, q.x, q.y + (over ? s * .33 : 4)); c.globalAlpha = 1;
    }
    c.fillStyle = c.strokeStyle = C_OK; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, over ? 6 : 5, 0, 7); c.fill();
    if (!over) { // 可自由旋转的地图才需要机头箭头
      const tip = pj(V.mad(me, g.p.f.F, 4.5)), dx = tip.x - cx, dy = tip.y - cy, an = Math.atan2(dy, dx); c.beginPath(); c.moveTo(cx, cy); c.lineTo(tip.x, tip.y); c.stroke();
      if (Math.hypot(dx, dy) > 8) { c.beginPath(); c.moveTo(tip.x + Math.cos(an) * 6, tip.y + Math.sin(an) * 6); c.lineTo(tip.x + Math.cos(an + 2.3) * 6, tip.y + Math.sin(an + 2.3) * 6); c.lineTo(tip.x + Math.cos(an - 2.3) * 6, tip.y + Math.sin(an - 2.3) * 6); c.fill(); }
    }
    c.restore();
  }
}
