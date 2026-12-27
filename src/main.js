'use strict';
// ───────── 输入、界面、主循环 ─────────
const $ = id => document.getElementById(id);
const view = $('view'), hud = new Hud($('hud')), snd = new Sound();
let R, G = null, mode = 'title', sens = +(localStorage.sz4dSens || 1), invert = localStorage.sz4dInv === '1', pip = true, morph = 0, hurtFx = 0, cards = [], cardT = 0, busy = false;
const keys = {}, acc = { yaw: 0, pitch: 0, ta: 0, tilt: 0, wheel: 0 }, once = {}, btn = {};
try { R = new Renderer(view); } catch (e) { $('err').textContent = '渲染初始化失败：' + e.message; $('err').style.display = 'block'; throw e; }

// 新手引导：完成条件满足后进入下一条
const HINTS = [
  ['移动鼠标转向，WASD 平移，空格 / C 升降，Q / E 滚转，Shift 加力', g => g.moved3 > 2.2],
  ['按住鼠标右键再按 E / Q，沿第四维 ANA / KATA 移动——看墙壁如何变形，右侧标尺显示你在第四轴的位置', g => g.movedA > 1.6],
  ['滚动滚轮，把视野转向第四维——偏红＝在 ANA 侧，偏蓝＝在 KATA 侧，越远越透明（X / Z 可一键转 90°）', g => g.turnedA > 1.2 || g.quickN > 0],
  ['自由探索吧：到处是岔路，有些洞口只在 ANA / KATA 小窗里看得见。黄线是你走过的轨迹，Tab 看地图', g => g.explored() > 2],
  ['武器会自动开火。按鼠标中键锁定敌人或掉落物，镜头会自动跟踪它，包括切片外的线框“幽灵”', g => !!g.hard || g.kills > 2],
  ['拾取晶体升级，三选一；捡到发光的武器会直接获得或升级它', g => g.p.lv > 1],
];
let hintI = localStorage.sz4dHints2 === 'done' ? 99 : 0;

function show(id) { for (const e of document.querySelectorAll('.panel')) e.classList.toggle('on', e.id === id); document.body.classList.toggle('playing', !id); }
function lockPtr() { try { const r = view.requestPointerLock({ unadjustedMovement: true }); if (r && r.catch) r.catch(() => { try { const q = view.requestPointerLock(); if (q && q.catch) q.catch(() => { }); } catch (_) { } }); } catch (_) { } }
function play() { mode = 'play'; show(null); snd.init(); lockPtr(); clearInput(); }
function clearInput() { for (const k in keys) keys[k] = false; for (const k in btn) btn[k] = false; for (const k in once) delete once[k]; acc.yaw = acc.pitch = acc.ta = acc.tilt = acc.wheel = 0; }
function pause() { if (mode !== 'play') return; mode = 'pause'; if (document.pointerLockElement) document.exitPointerLock(); inventory(); show('pause'); }
function loading(fn) { if (busy) return; busy = true; snd.init(); show('load'); setTimeout(() => { try { fn(); } finally { busy = false; } play(); }, 60); }
function start(seed) { loading(() => { G = new Game(seed); Object.assign(G, { moved3: 0, movedA: 0, turnedA: 0, quickN: 0, levelN: 0 }); hud.msgs = []; R.setLevel(G.level); }); }

function best() { return JSON.parse(localStorage.sz4dBest || 'null'); }
function record() { const b = best(); if (!b || G.score > b.score) localStorage.sz4dBest = JSON.stringify({ score: G.score, depth: G.depth }); }
function summary() { return `抵达第 ${G.depth} 扇区 · 击毁 ${G.kills} · 得分 ${G.score} · 用时 ${(G.time / 60) | 0}:${String((G.time % 60) | 0).padStart(2, '0')}<br>种子 ${G.seed}`; }
function titleInfo() { const b = best(); $('best').textContent = b ? `最佳：${b.score} 分 / 第 ${b.depth} 扇区` : ''; }

function inventory() {
  const p = G.p;
  $('inv').innerHTML = p.weapons.map(w => { const D = WEAPONS[w.id], k = KIND[D.kind], s = D.stat(w.lv); return `<div class="gun" style="--c:${k[1]}"><b>${D.name}</b><i>${k[0]} · ${w.lv >= MAXLV ? '满级' : w.lv + ' 级'}</i><span>伤害 ${(s.dmg * p.dmgMul).toFixed(0)} · 数量 ${s.n} · 冷却 ${(s.cd * p.cdMul).toFixed(2)}s</span></div>`; }).join('')
    + Object.entries(p.passives).map(([id, l]) => `<div class="gun" style="--c:#a8c4d4"><b>${PASSIVES[id].name}</b><i>被动 · ${l} 级</i></div>`).join('');
  $('lv').textContent = p.lv;
}
// 升级三选一：点击卡片或按 1/2/3
function openCards(next) {
  mode = 'cards'; cards = G.choices(); cardT = performance.now(); if (document.pointerLockElement) document.exitPointerLock();
  $('cardhead').textContent = next ? `第 ${G.depth} 扇区已清除` : `升到 ${G.p.lv - G.pending + 1} 级`; $('cardsub').textContent = next ? '传送途中获得一次额外强化，并修复 30 船体。点击或按 1 / 2 / 3 选择。' : '点击或按 1 / 2 / 3 选择。';
  $('ups').innerHTML = cards.map((u, i) => `<button class="card" data-i="${i}" style="--c:${u.tag[1]}"><i>${i + 1} · ${u.tag[0]}</i><b>${u.name}</b><em>${u.lv ? `${u.lv} → ${u.lv + 1} 级` : '新获得'}</em><span>${u.desc}</span></button>`).join('');
  show('upgrade');
}
function pick(i) {
  if (mode !== 'cards' || busy || !cards[i] || performance.now() - cardT < 250) return;
  const c = cards[i]; cards = []; G.choose(c); events();
  if (G.pending > 0) return openCards(G.state !== 'play');
  if (G.state !== 'play') return loading(() => { G.state = 'play'; hud.msgs = []; G.nextLevel(); R.setLevel(G.level); });
  mode = 'play'; show(null); lockPtr(); last = performance.now();
}
function nextSector() { G.pending++; openCards(true); }

function events() {
  for (const e of G.events) {
    snd.play(e);
    if (e.type === 'msg') hud.msgs.push({ text: e.text, color: e.color, t: 4 });
    else if (e.type === 'morph') morph = 1; else if (e.type === 'hurt') hurtFx = Math.min(1, hurtFx + .5);
  }
  G.events.length = 0;
}
function input(dt) {
  const k = c => keys[c] ? 1 : 0, hold = btn[2], s = .0021 * sens, qe = k('KeyE') - k('KeyQ');
  const inp = {
    move: [k('KeyD') - k('KeyA'), k('Space') - k('KeyC'), k('KeyW') - k('KeyS'), hold ? qe : 0],
    yaw: acc.yaw * s + (k('ArrowRight') - k('ArrowLeft')) * dt * 1.8, pitch: -acc.pitch * s * (invert ? -1 : 1) + (k('ArrowUp') - k('ArrowDown')) * dt * 1.8,
    // Q/E=切片内滚转；按住右键时 Q/E=沿第四轴平移，拖动=前↔ANA / 上↔ANA 旋转
    roll: hold ? 0 : qe, turnA: acc.ta * s, tiltA: -acc.tilt * s, wheel: acc.wheel,
    boost: k('ShiftLeft') || k('ShiftRight'), align: k('KeyV'), level: once.level, quick: once.quick, lock: once.lock,
  };
  acc.yaw = acc.pitch = acc.ta = acc.tilt = acc.wheel = 0; for (const q in once) delete once[q];
  if (inp.quick) G.quickN++; if (inp.level) G.levelN++; G.turnedA += Math.abs(inp.wheel) + Math.abs(inp.turnA);
  return inp;
}

addEventListener('keydown', e => {
  if (e.code === 'Tab' || (mode === 'play' && !e.ctrlKey && !e.metaKey && !/^F\d+$/.test(e.code))) e.preventDefault();
  if (e.repeat) return;
  if (e.code === 'Tab' || e.code === 'Escape') { if (mode === 'play') return pause(); if (mode === 'pause' && !(e.code === 'Escape')) return play(); return; }
  if (mode === 'play' || mode === 'cards') keys[e.code] = true;
  const d = /^(?:Digit|Numpad)([1-3])$/.exec(e.code); if (d) pick(+d[1] - 1);
  if (mode !== 'play') return;
  ({ KeyX: () => { once.quick = 1; }, KeyZ: () => { once.quick = -1; }, KeyG: () => { once.level = true; }, KeyN: () => { G.guideOn = !G.guideOn; }, KeyT: () => { G.pathOn = !G.pathOn; }, KeyB: () => { pip = !pip; }, KeyM: () => { snd.on = !snd.on; hud.msgs.push({ text: snd.on ? '声音：开' : '声音：关', t: 2 }); }, KeyH: () => { hintI = 99; localStorage.sz4dHints2 = 'done'; } })[e.code]?.();
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('mousemove', e => { if (mode !== 'play') return; const x = clamp(e.movementX, -250, 250), y = clamp(e.movementY, -250, 250); if (btn[2]) { acc.ta += x; acc.tilt += y; } else { acc.yaw += x; acc.pitch += y; } });
view.addEventListener('mousedown', e => { if (mode !== 'play') return; e.preventDefault(); if (!document.pointerLockElement) lockPtr(); btn[e.button] = true; if (e.button === 1) once.lock = true; });
addEventListener('mouseup', e => { btn[e.button] = false; });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('wheel', e => { if (mode === 'play') acc.wheel += clamp(-(e.deltaY || e.deltaX) / (e.deltaMode === 1 ? 3 : 100), -3, 3) * Math.PI / 24; }, { passive: true });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) pause(); });
addEventListener('blur', () => { clearInput(); pause(); });
$('go').onclick = () => start($('seed').value.trim() ? [...$('seed').value.trim()].reduce((h, c) => /^\d+$/.test($('seed').value.trim()) ? +$('seed').value.trim() : (h * 31 + c.charCodeAt(0)) | 0, 7) : undefined);
$('resume').onclick = play; $('again').onclick = $('again2').onclick = () => start(); $('quit').onclick = () => { mode = 'title'; G = null; titleInfo(); show('title'); };
$('endless').onclick = nextSector; $('ups').onclick = e => { const b = e.target.closest('.card'); if (b) pick(+b.dataset.i); };
$('sens').value = sens; $('sens').oninput = e => { sens = +e.target.value; localStorage.sz4dSens = sens; }; $('invy').checked = invert; $('invy').onchange = e => { invert = e.target.checked; localStorage.sz4dInv = invert ? '1' : '0'; };
$('map').onpointerdown = e => { try { $('map').setPointerCapture(e.pointerId); } catch (_) { } };
$('map').onpointermove = e => { if (e.buttons) hud.turnMap(e.movementX * .009, e.movementY * .009); };
$('map').ondblclick = () => hud.resetMap();

let last = performance.now(), slow = 0, ema = 16, trial = null, adapt = true;
function frame(now) {
  requestAnimationFrame(frame); tick(Math.min(.1, (now - last) / 1000), now - last); last = now;
}
function tick(dt, ms = 16) {
  if (!G || busy) return;
  if (mode === 'play') {
    const inp = input(dt); G.update(dt, inp); events();
    const v = G.local(V.add(G.p.pos, G.p.vel)); G.moved3 += Math.hypot(v[0], v[1], v[2]) * dt; G.movedA += Math.abs(v[3]) * dt;
    if (hintI < HINTS.length && HINTS[hintI][1](G)) { hintI++; if (hintI === HINTS.length) localStorage.sz4dHints2 = 'done'; }
    if (G.state === 'dead') { mode = 'dead'; record(); $('deadinfo').innerHTML = summary(); if (document.pointerLockElement) document.exitPointerLock(); setTimeout(() => { if (mode === 'dead') show('dead'); }, 1300); }
    else if (G.state === 'win') { mode = 'win'; record(); $('wininfo').innerHTML = summary(); if (document.pointerLockElement) document.exitPointerLock(); show('win'); }
    else if (G.state === 'upgrade') { record(); nextSector(); }
    else if (G.pending > 0) openCards(false);
    // 自适应分辨率
    if (ms < 100) ema += (ms - ema) * .05;
    if (trial && ++trial.n > 90) { if (ema > trial.ms * .93) { R.scale = trial.s; adapt = false; } trial = null; } // 降分辨率没变快 → 瓶颈不在 GPU，还原
    if (adapt && !trial && ema > 21) { if (++slow > 60 && R.scale > .55) { trial = { n: 0, ms: ema, s: R.scale }; R.scale = Math.max(.55, R.scale * .8); slow = 0; } } else slow = 0;
  } else if (mode === 'dead') G.updateFx(dt);
  snd.music(mode === 'play' && G.enemies.some(e => e.alert && e.los) ? 1 : .1, G.depth);
  morph *= Math.exp(-3 * dt); hurtFx *= Math.exp(-4 * dt);
  const dpr = Math.min(devicePixelRatio || 1, 1.5), W = Math.max(2, innerWidth * dpr | 0), H = Math.max(2, innerHeight * dpr | 0);
  hud.resize(W, H, dpr);
  const live = mode === 'play', rects = hud.pipRects().map(r => ({ x: r.x * dpr, y: r.y * dpr, w: r.w * dpr, h: r.h * dpr }));
  R.render(G, W, H, { pip: pip && live, pipRects: rects, hurt: hurtFx, morph });
  if (live) hud.draw(G, R.fov, { pip, dt, hint: hintI < HINTS.length ? `${HINTS[hintI][0]}` : '' }); else hud.x.clearRect(0, 0, W, H);
  if (mode === 'pause') hud.map($('map'), G);
}
titleInfo(); show('title'); requestAnimationFrame(frame);
