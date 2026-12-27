'use strict';
// ───────── HUD（2D canvas 叠加层） ─────────
const C_ANA = '#ff4a45', C_KATA = '#4da3ff', C_UI = '#9fe8ff', C_OK = '#6dffc4';
const FONT = '"Bahnschrift","Microsoft YaHei UI","PingFang SC",sans-serif';
class Hud {
  constructor(canvas) { this.c = canvas; this.x = canvas.getContext('2d'); this.msgs = []; this.resetMap(); }
  resize(W, H, dpr) { if (this.c.width !== W || this.c.height !== H) { this.c.width = W; this.c.height = H; } this.W = W / dpr; this.H = H / dpr; this.dpr = dpr; }
  pipRects() { const w = clamp(this.W * .17, 130, 250), h = w * .63, y = 34; return [{ x: this.W - w - 18, y, w, h }, { x: 18, y, w, h }]; }
  text(s, x, y, size, color, align = 'left', weight = 400) { const c = this.x; c.font = `${weight} ${size}px ${FONT}`; c.textAlign = align; c.fillStyle = color; c.fillText(s, x, y); }
  bar(x, y, w, h, v, color, label, val) {
    const c = this.x; c.fillStyle = 'rgba(10,20,30,.55)'; c.fillRect(x, y, w, h); c.fillStyle = color; c.fillRect(x, y, w * clamp(v, 0, 1), h);
    c.fillStyle = 'rgba(0,0,0,.35)'; for (let i = 1; i < 10; i++) c.fillRect(x + w * i / 10, y, 1, h);
    this.text(label, x, y - 4, 11, 'rgba(200,230,240,.75)'); this.text(val, x + w, y - 4, 12, '#fff', 'right', 600);
  }
  project(l, fov) { const s = this.H / 2 / fov; return [this.W / 2 + l[0] / l[2] * s, this.H / 2 - l[1] / l[2] * s]; }
  anaColor(a) { return Math.abs(a) < .6 ? C_OK : a > 0 ? C_ANA : C_KATA; }
  anaText(a) { return Math.abs(a) < .6 ? '切片内' : a > 0 ? `ANA +${a.toFixed(1)}` : `KATA −${(-a).toFixed(1)}`; }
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
      if (q.on) {
        const r = lock ? clamp(e.d.r * 1.5 / l[2] * H / 2 / fov, 14, 120) : 0;
        if (lock) {
          c.strokeStyle = g.lockOk ? col : '#888'; c.lineWidth = 2;
          for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { c.beginPath(); c.moveTo(q.x + sx * r, q.y + sy * r * .55); c.lineTo(q.x + sx * r, q.y + sy * r); c.lineTo(q.x + sx * r * .55, q.y + sy * r); c.stroke(); }
          if (hard) { c.beginPath(); c.arc(q.x, q.y, r * 1.18, g.time * 2, g.time * 2 + 1.2); c.stroke(); c.beginPath(); c.arc(q.x, q.y, r * 1.18, g.time * 2 + Math.PI, g.time * 2 + Math.PI + 1.2); c.stroke(); }
          c.fillStyle = 'rgba(0,0,0,.5)'; c.fillRect(q.x - 34, q.y + r + 7, 68, 4); c.fillStyle = '#ff6a4d'; c.fillRect(q.x - 34, q.y + r + 7, 68 * e.hp / e.max, 4);
          this.text(e.d.name, q.x, q.y - r - 20, 12, '#fff', 'center', 600); this.text(this.anaText(l[3]) + (hard ? ' · 已锁定' : g.lockOk ? '' : ' · 中键锁定'), q.x, q.y - r - 6, 11, g.lockOk ? col : '#ffd36a', 'center');
        } else if (Math.abs(l[3]) > .6) this.tri(q.x, q.y - clamp(e.d.r * 1.3 / l[2] * H / 2 / fov, 10, 60) - 6, 5, l[3] > 0, col);
      } else { c.save(); c.translate(q.x, q.y); c.rotate(q.a); c.fillStyle = col; c.beginPath(); c.moveTo(9, 0); c.lineTo(-4, -6); c.lineTo(-4, 6); c.fill(); c.restore(); }
    }
    // 锁定的掉落物
    const it = g.hard && !g.hard.d ? g.hard : null;
    if (it) {
      const l = g.local(it.pos), q = this.place(l, fov), col = this.anaColor(l[3]), name = it.weapon ? WEAPONS[it.weapon].name + (g.weaponLv(it.weapon) ? ' ▲升级' : ' 新武器') : it.type === 'hull' ? '船体修复' : '经验晶体';
      if (q.on) {
        const r = clamp(.7 / l[2] * H / 2 / fov, 16, 90); c.strokeStyle = col; c.lineWidth = 2;
        for (let i = 0; i < 4; i++) { const a = g.time * 1.5 + i * Math.PI / 2; c.beginPath(); c.arc(q.x, q.y, r, a, a + .9); c.stroke(); }
        this.text(name, q.x, q.y + r + 18, 13, '#fff', 'center', 600); this.text(`${this.anaText(l[3])} · 已锁定 · 距离 ${V.len(l).toFixed(1)}`, q.x, q.y + r + 33, 11, col, 'center');
      } else { c.save(); c.translate(q.x, q.y); c.rotate(q.a); c.fillStyle = col; c.beginPath(); c.moveTo(13, 0); c.lineTo(-5, -8); c.lineTo(-5, 8); c.fill(); c.restore(); }
    }
    // 导航
    if (g.guideOn && g.guide) {
      const l = g.local(g.guide), q = this.place(l, fov), col = this.anaColor(l[3]); c.strokeStyle = col; c.lineWidth = 2;
      c.beginPath(); c.moveTo(q.x, q.y - 9); c.lineTo(q.x + 9, q.y); c.lineTo(q.x, q.y + 9); c.lineTo(q.x - 9, q.y); c.closePath(); c.stroke();
      if (Math.abs(l[3]) > .6) this.tri(q.x, q.y + (l[3] > 0 ? -17 : 17), 6, l[3] > 0, col);
      this.text(this.anaText(l[3]), q.x + 15, q.y + 4, 12, col, 'left', 600);
    }
    // 准星
    c.strokeStyle = g.lock && g.lockOk ? C_OK : 'rgba(220,245,255,.85)'; c.lineWidth = 1.6; const s = 7 + p.recoil * 5;
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { c.beginPath(); c.moveTo(cx + x * s, cy + y * s); c.lineTo(cx + x * (s + 7), cy + y * (s + 7)); c.stroke(); }
    c.fillStyle = '#fff'; c.fillRect(cx - 1, cy - 1, 2, 2);
    if (g.hitMark > 0) { c.strokeStyle = '#ffdf9a'; for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { c.beginPath(); c.moveTo(cx + x * 5, cy + y * 5); c.lineTo(cx + x * 11, cy + y * 11); c.stroke(); } }
    // 受击方向
    for (const h of g.hurts) {
      const a = Math.atan2(-h.l[1], h.l[0]), t = V.len(h.l), k = h.l[3] / (t || 1); c.globalAlpha = h.t; c.strokeStyle = Math.abs(k) > .35 ? this.anaColor(k * 9) : '#ffd84d'; c.lineWidth = 5;
      c.beginPath(); c.arc(cx, cy, 78, a - .35, a + .35); c.stroke(); c.globalAlpha = 1;
    }
    this.ruler(g, cx, cy);
    // 左下状态
    const bw = clamp(W * .17, 150, 230), bx = 24;
    this.bar(bx, H - 40, bw, 9, p.hull / p.maxHull, p.hull < p.maxHull * .3 ? '#ff4a3a' : '#5fe08a', '船体', Math.ceil(p.hull) + '');
    this.bar(bx, H - 72, bw, 9, p.shield / p.maxShield, '#4db8ff', '护盾', Math.ceil(p.shield) + '');
    this.bar(bx, H - 104, bw, 5, p.boost, p.boostLock ? '#ff7755' : '#e8f4ff', '加力', '');
    // 右下：自动武器列表（细条 = 冷却）
    const rx = W - 24;
    p.weapons.forEach((w, i) => {
      const D = WEAPONS[w.id], y = H - 34 - (p.weapons.length - 1 - i) * 23, col = `rgb(${D.color.map(v => 90 + v * 165 | 0)})`;
      this.text(D.name, rx - 46, y, 14, col, 'right', 600); this.text(w.lv >= MAXLV ? 'MAX' : 'Lv' + w.lv, rx, y, 12, '#fff', 'right', 600);
      c.fillStyle = 'rgba(10,20,30,.5)'; c.fillRect(rx - 120, y + 5, 120, 2); c.fillStyle = col; c.fillRect(rx - 120, y + 5, 120 * (1 - clamp(w.t / (w.cd || 1), 0, 1)), 2);
    });
    // 底部经验条
    c.fillStyle = 'rgba(10,20,30,.6)'; c.fillRect(0, H - 6, W, 6); c.fillStyle = '#7fe8ff'; c.fillRect(0, H - 6, W * p.xp / g.xpNeed(), 6);
    this.text(`等级 ${p.lv}`, cx, H - 14, 13, '#c8f5ff', 'center', 600);
    // 附近的武器拾取物标名
    for (const k of g.pickups) { if (!k.weapon || k === it) continue; const l = g.local(k.pos); if (l[2] < .5 || V.len(l) > 16 || Math.abs(l[3]) > 7) continue; const [x, y] = this.project(l, fov), D = WEAPONS[k.weapon], lv = g.weaponLv(k.weapon); this.text(D.name + (lv ? ' ▲升级' : ' 新武器'), x, y - 26, 12, KIND[D.kind][1], 'center', 600); if (Math.abs(l[3]) > .6) this.text(this.anaText(l[3]), x, y - 12, 11, this.anaColor(l[3]), 'center'); }
    // 画中画边框
    if (ui.pip) this.pipRects().forEach((r, i) => {
      const col = i ? C_KATA : C_ANA; c.strokeStyle = col; c.globalAlpha = .7; c.strokeRect(r.x, r.y, r.w, r.h); c.globalAlpha = 1;
      const d = g.level.raycast(p.pos, V.mul(p.f.A, i ? -1 : 1), 30);
      this.text(i ? '◀ KATA 视野' : 'ANA 视野 ▶', i ? r.x : r.x + r.w, r.y - 7, 12, col, i ? 'left' : 'right', 600);
      this.text(`${i ? 'Z' : 'X'} 键转入 · 距墙 ${d.toFixed(1)}`, i ? r.x : r.x + r.w, r.y + r.h + 15, 11, 'rgba(210,230,240,.8)', i ? 'left' : 'right');
      c.strokeStyle = 'rgba(255,255,255,.4)'; c.beginPath(); c.moveTo(r.x + r.w / 2 - 4, r.y + r.h / 2); c.lineTo(r.x + r.w / 2 + 4, r.y + r.h / 2); c.moveTo(r.x + r.w / 2, r.y + r.h / 2 - 4); c.lineTo(r.x + r.w / 2, r.y + r.h / 2 + 4); c.stroke();
    });
    // 顶部目标
    if (g.goal) this.text(`扇区 ${g.depth}   ${g.goal.name}` + (g.guideOpen && g.goalDist > 0 ? `   路程 ${g.goalDist}` : ''), cx, 26, 14, C_UI, 'center', 600);
    if (!g.guideOpen) { // 探索进度
      const n = g.exploreGoal(), k = Math.min(g.explored(), n), w = 13, x0 = cx - n * w / 2;
      for (let i = 0; i < n; i++) { c.fillStyle = i < k ? C_OK : 'rgba(120,150,165,.45)'; c.fillRect(x0 + i * w, 36, w - 3, 4); }
      this.text(`自由探索  ${k}/${n} 个房间后开启导航`, cx, 55, 12, 'rgba(200,225,235,.85)', 'center');
    }
    if (g.goal && g.goal.key === 'core' && V.dist(g.coreE.pos, p.pos) < 16) { c.fillStyle = 'rgba(0,0,0,.5)'; c.fillRect(cx - 150, 36, 300, 7); c.fillStyle = '#ff5a35'; c.fillRect(cx - 150, 36, 300 * g.coreE.hp / g.coreE.max, 7); }
    // 消息
    this.msgs = this.msgs.filter(m => m.t > 0); this.msgs.slice(-4).forEach((m, i, a) => { m.t -= ui.dt; c.globalAlpha = Math.min(1, m.t); this.text(m.text, cx, (g.guideOpen ? 62 : 80) + i * 21, 15, m.color || '#fff', 'center', 600); c.globalAlpha = 1; });
    if (ui.hint) { c.font = `600 16px ${FONT}`; const tw = c.measureText(ui.hint).width; c.shadowBlur = 0; c.fillStyle = 'rgba(6,16,26,.78)'; c.fillRect(cx - tw / 2 - 16, H * .74 - 22, tw + 32, 34); c.fillStyle = C_ANA; c.fillRect(cx - tw / 2 - 16, H * .74 - 22, 3, 34); this.text(ui.hint, cx, H * .74 + 1, 16, '#fff', 'center', 600); }
    c.shadowBlur = 0;
  }
  tri(x, y, r, up, col) { const c = this.x, s = up ? -1 : 1; c.fillStyle = col; c.beginPath(); c.moveTo(x, y + s * r); c.lineTo(x - r, y - s * r * .6); c.lineTo(x + r, y - s * r * .6); c.fill(); }
  // 第四轴标尺：沿飞船 ana 轴采样，灰=墙，飞船在正中
  ruler(g, cx, cy) {
    const c = this.x, p = g.p, x = cx + Math.min(this.W * .27, 330), h = Math.min(this.H * .36, 300), R = 7, y = v => cy - v / R * h / 2;
    c.fillStyle = 'rgba(8,18,28,.5)'; c.fillRect(x - 6, cy - h / 2, 12, h);
    for (let v = -R; v < R; v += .25) if (g.level.solidAt(V.mad(p.pos, p.f.A, v + .125))) { c.fillStyle = 'rgba(150,170,185,.55)'; c.fillRect(x - 6, y(v + .25), 12, h / R / 8 + .6); }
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
    const c = canvas.getContext('2d'); c.scale(dpr, dpr); const [X, Y, Z] = this.mapM, S = Math.min(W, H) / 46;
    const pj = pos => { const l = g.local(pos), d = m => m[0] * l[0] + m[1] * l[1] + m[2] * l[2]; return { x: W / 2 + (d(X) + l[3] * .38) * S, y: H / 2 - (d(Y) + l[3] * .3) * S, a: l[3], z: d(Z) }; };
    const L = g.level, known = r => r.visited || r.links.some(q => q.visited), col = a => Math.abs(a) < 2.5 ? '#c8f5ff' : a > 0 ? C_ANA : C_KATA;
    c.lineWidth = 3;
    for (const l of L.links) { if (!l.a.visited && !l.b.visited) continue; const a = pj(l.a.c.map(v => v + .5)), b = pj(l.b.c.map(v => v + .5)); const gr = c.createLinearGradient(a.x, a.y, b.x, b.y); gr.addColorStop(0, col(a.a)); gr.addColorStop(1, col(b.a)); c.strokeStyle = gr; c.globalAlpha = .55; c.setLineDash(Math.abs(a.a - b.a) > 5 ? [5, 5] : []); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
    c.setLineDash([]); c.globalAlpha = .9; c.lineWidth = 1.5; c.strokeStyle = '#ffd84d'; c.beginPath(); // 走过的轨迹
    const pp = g.path.pts.map(pj); for (const [i, j] of g.path.edges) { c.moveTo(pp[i].x, pp[i].y); c.lineTo(pp[j].x, pp[j].y); } c.stroke();
    c.globalAlpha = 1; c.textAlign = 'center';
    for (const { r, q } of L.rooms.filter(known).map(r => ({ r, q: pj(r.c.map(v => v + .5)) })).sort((a, b) => b.q.z - a.q.z)) { // 远的先画，近的略大
      const s = 11 * clamp(1 - q.z * .009, .72, 1.3); c.fillStyle = r.visited ? 'rgba(20,40,55,.95)' : 'rgba(20,25,30,.9)'; c.strokeStyle = col(q.a); c.globalAlpha = r.visited ? 1 : .55; c.lineWidth = 2; c.fillRect(q.x - s, q.y - s, s * 2, s * 2); c.strokeRect(q.x - s, q.y - s, s * 2, s * 2);
      const an = L.anchorRooms.includes(r) && g.anchors.some(a => a.hp > 0 && a.room === r), seen = r.visited || g.guideOpen, t = !seen ? '?' : r === L.core ? '堆' : an ? '锚' : r === L.start ? '始' : r.visited ? '' : '?'; c.font = `600 12px ${FONT}`; c.fillStyle = !seen ? '#dfe' : r === L.core ? '#ff7a5a' : an ? '#5ff0ff' : '#dfe'; c.fillText(t, q.x, q.y + 4); c.globalAlpha = 1;
    }
    const tip = pj(V.mad(g.p.pos, g.p.f.F, 4.5)), dx = tip.x - W / 2, dy = tip.y - H / 2, an = Math.atan2(dy, dx); // 飞船与机头朝向
    c.fillStyle = c.strokeStyle = C_OK; c.lineWidth = 2; c.beginPath(); c.arc(W / 2, H / 2, 5, 0, 7); c.fill(); c.beginPath(); c.moveTo(W / 2, H / 2); c.lineTo(tip.x, tip.y); c.stroke();
    if (Math.hypot(dx, dy) > 8) { c.beginPath(); c.moveTo(tip.x + Math.cos(an) * 6, tip.y + Math.sin(an) * 6); c.lineTo(tip.x + Math.cos(an + 2.3) * 6, tip.y + Math.sin(an + 2.3) * 6); c.lineTo(tip.x + Math.cos(an - 2.3) * 6, tip.y + Math.sin(an - 2.3) * 6); c.fill(); }
    c.textAlign = 'left'; c.font = `12px ${FONT}`; c.fillStyle = C_ANA; c.fillText('■ 在 ANA 侧', 12, H - 12); c.fillStyle = C_KATA; c.fillText('■ 在 KATA 侧', 96, H - 12); c.fillStyle = '#c8f5ff'; c.fillText('■ 同一切片   虚线＝穿越第四维的走廊', 186, H - 12); c.fillStyle = '#ffd84d'; c.fillText('━ 走过的轨迹', 12, H - 30);
  }
}
