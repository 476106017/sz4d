'use strict';
// ───────── 输入、界面、主循环 ─────────
const $ = id => document.getElementById(id);
const view = $('view'), hud = new Hud($('hud')), snd = new Sound();
let R, G = null, mode = 'title', sens = +(localStorage.sz4dSens || 1), invert = localStorage.sz4dInv === '1', easy = localStorage.sz4dEasy === '1', pathLv = +(localStorage.sz4dPath ?? 3), pip = localStorage.sz4dPip !== '0', mapOn = false, pausedAt = 0, morph = 0, hurtFx = 0, busy = false;
const keys = {}, acc = { yaw: 0, pitch: 0, ta: 0, tilt: 0, wheel: 0 }, once = {}, btn = {};
try { R = new Renderer(view); } catch (e) { $('err').textContent = '渲染初始化失败：' + e.message; $('err').style.display = 'block'; throw e; }

// 新手引导：完成条件满足后进入下一条；第三、四项是简单模式下的文字与条件
const HINTS = [
  ['鼠标转向，WASD 平移，空格 / C 升降，Q / E 滚转，Shift 加力', g => g.moved3 > 2.2],
  ['按住右键 + E / Q：沿第四维移动', g => g.movedA > 1.6, '滚轮：沿第四维移动', g => g.turnedA > .5],
  ['滚轮：把视野转向第四维。红＝ANA 侧，蓝＝KATA 侧', g => g.turnedA > 1.2 || g.quickN > 0, '红＝ANA 侧，滚轮向上；蓝＝KATA 侧，滚轮向下', g => g.turnedA > 1.4],
  ['自由探索。Tab 地图，B 回初始房间', g => g.explored() > 2],
  ['左键开火。半透明的敌人不在当前切片，按中键对齐', g => !!g.hard || g.kills > 2, '左键开火。半透明的敌人不在当前切片，滚轮移过去再打', g => !!g.hard || g.kills > 2],
];
const hint = k => { const h = HINTS[hintI]; return h && (easy && h[k + 2] || h[k]); };
let hintI = localStorage.sz4dHints2 === 'done' ? 99 : 0;

function show(id) { for (const e of document.querySelectorAll('.panel')) e.classList.toggle('on', e.id === id); document.body.classList.toggle('playing', !id); }
function lockPtr() { try { const r = view.requestPointerLock({ unadjustedMovement: true }); if (r && r.catch) r.catch(() => { try { const q = view.requestPointerLock(); if (q && q.catch) q.catch(() => { }); } catch (_) { } }); } catch (_) { } }
function play() { mode = 'play'; show(null); snd.init(); lockPtr(); clearInput(); }
function clearInput() { for (const k in keys) keys[k] = false; for (const k in btn) btn[k] = false; for (const k in once) delete once[k]; acc.yaw = acc.pitch = acc.ta = acc.tilt = acc.wheel = 0; }
function pause() { if (mode !== 'play') return; mode = 'pause'; pausedAt = performance.now(); if (document.pointerLockElement) document.exitPointerLock(); inventory(); show('pause'); }
function loading(fn) { if (busy) return; busy = true; snd.init(); show('load'); setTimeout(() => { try { fn(); } finally { busy = false; } play(); }, 60); }
function start(seed) { loading(() => { G = new Game(seed); Object.assign(G, { moved3: 0, movedA: 0, turnedA: 0, quickN: 0, levelN: 0, pathLv }); G.setEasy(easy); hud.msgs = []; R.setLevel(G.level); }); }

function setEasy(on) { easy = on; localStorage.sz4dEasy = on ? '1' : '0'; $('easy').checked = $('easy2').checked = on; if (G) G.setEasy(on); }
function setPip(on) { pip = on; localStorage.sz4dPip = on ? '1' : '0'; $('pip').checked = on; }
function setPath(l) { pathLv = l; localStorage.sz4dPath = l; $('path').value = l; if (G) G.pathLv = l; }
function best() { return JSON.parse(localStorage.sz4dBest || 'null'); }
function record() { const b = best(); if (!b || G.score > b.score) localStorage.sz4dBest = JSON.stringify({ score: G.score, depth: G.depth }); }
function summary() { return `抵达第 ${G.depth} 扇区 · 击毁 ${G.kills} · 得分 ${G.score} · 用时 ${(G.time / 60) | 0}:${String((G.time % 60) | 0).padStart(2, '0')}<br>种子 ${G.seed}`; }
function titleInfo() { const b = best(); $('best').textContent = b ? `最佳：${b.score} 分 / 第 ${b.depth} 扇区` : ''; }

function inventory() {
  const p = G.p;
  $('inv').innerHTML = p.missions.map(m => { const D = MISSIONS[m.id]; return `<div class="gun" style="--c:#ffe14d"><b>${D.text(m.goal)}</b><i>任务 · ${Math.floor(m.n)}/${m.goal}</i><span>奖励：${D.reward}${D.desc ? '，' + D.desc : ''}</span></div>`; }).join('')
    + p.weapons.map(w => { const D = WEAPONS[w.id], k = KIND[D.kind], s = D.stat(w.lv); return `<div class="gun" style="--c:${k[1]}"><b>${D.name}</b><i>${k[0]} · ${w.lv >= MAXLV ? '满级' : w.lv + ' 级'}</i><span>伤害 ${(s.dmg * p.dmgMul).toFixed(0)} · 数量 ${s.n} · 冷却 ${(s.cd / p.rate).toFixed(2)}s</span></div>`; }).join('')
    + Object.entries(p.done).map(([id, n]) => `<div class="gun" style="--c:#5dff8f"><b>${MISSIONS[id].reward}</b><i>已获得${n > 1 ? ' ×' + n : ''}</i>${MISSIONS[id].desc ? `<span>${MISSIONS[id].desc}</span>` : ''}</div>`).join('');
}
function nextSector() { loading(() => { G.state = 'play'; hud.msgs = []; G.nextLevel(); R.setLevel(G.level); }); }

function events() {
  for (const e of G.events) {
    if (e.pos) { const l = G.local(e.pos); e.pan = clamp(l[0] / (V.len(l) + .5), -1, 1) * .8; } // 按方位分左右声道
    snd.play(e);
    if (e.type === 'msg') { const text = e.text + (e.more && hud.tip('msg:' + e.more, 3, 0) ? e.more : ''); if (text) hud.msgs.push({ text, color: e.color, t: e.more ? 4 : 2.5 }); }
    else if (e.type === 'door') R.patch(G.level, G.level.secret.door); else if (e.type === 'morph') morph = 1; else if (e.type === 'hurt') hurtFx = Math.min(1, hurtFx + .5);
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
    fire: btn[0], boost: k('ShiftLeft') || k('ShiftRight'), align: k('KeyV'), level: once.level, quick: once.quick, lock: once.lock,
  };
  acc.yaw = acc.pitch = acc.ta = acc.tilt = acc.wheel = 0; for (const q in once) delete once[q];
  if (inp.quick) G.quickN++; if (inp.level) G.levelN++; G.turnedA += Math.abs(inp.wheel) + Math.abs(inp.turnA);
  return inp;
}

addEventListener('keydown', e => {
  if (e.code === 'Tab' || (mode === 'play' && !e.ctrlKey && !e.metaKey && !/^F\d+$/.test(e.code))) e.preventDefault();
  if (e.repeat) return;
  if (e.code === 'Tab') { if (mode === 'play') mapOn = !mapOn; return; }
  if (e.code === 'Escape') { if (mode === 'play') return pause(); if (mode === 'pause' && performance.now() - pausedAt > 300) return play(); return; } // 浏览器释放鼠标的那次 Esc 不算“继续”
  if (mode === 'play') keys[e.code] = true;
  if (mode !== 'play') return;
  ({ KeyX: () => { once.quick = 1; }, KeyZ: () => { once.quick = -1; }, KeyG: () => { once.level = true; }, KeyN: () => { G.guideOn = !G.guideOn; }, KeyT: () => { setPath((pathLv + 1) % PATHS.length); hud.msgs.push({ text: '轨迹：' + PATHS[pathLv][0], t: 2 }); }, KeyB: () => { G.callHome(); }, KeyP: () => { setPip(!pip); }, KeyM: () => { snd.on = !snd.on; hud.msgs.push({ text: snd.on ? '声音：开' : '声音：关', t: 2 }); }, KeyH: () => { hintI = 99; localStorage.sz4dHints2 = 'done'; } })[e.code]?.();
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('mousemove', e => { if (mode !== 'play') return; const x = clamp(e.movementX, -250, 250), y = clamp(e.movementY, -250, 250); if (btn[2] && !easy) { acc.ta += x; acc.tilt += y; } else { acc.yaw += x; acc.pitch += y; } });
view.addEventListener('mousedown', e => { if (mode !== 'play') return; e.preventDefault(); if (!document.pointerLockElement) lockPtr(); btn[e.button] = true; if (e.button === 1) once.lock = true; });
addEventListener('mouseup', e => { btn[e.button] = false; });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('wheel', e => { if (mode === 'play') acc.wheel += clamp(-(e.deltaY || e.deltaX) / (e.deltaMode === 1 ? 3 : 100), -3, 3) * Math.PI / 24; }, { passive: true });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) pause(); });
addEventListener('blur', () => { clearInput(); pause(); });
$('go').onclick = () => start($('seed').value.trim() ? [...$('seed').value.trim()].reduce((h, c) => /^\d+$/.test($('seed').value.trim()) ? +$('seed').value.trim() : (h * 31 + c.charCodeAt(0)) | 0, 7) : undefined);
$('resume').onclick = play; $('again').onclick = $('again2').onclick = () => start(); $('quit').onclick = () => { mode = 'title'; G = null; titleInfo(); show('title'); };
$('endless').onclick = nextSector;
$('sens').value = sens; $('sens').oninput = e => { sens = +e.target.value; localStorage.sz4dSens = sens; }; $('invy').checked = invert; $('invy').onchange = e => { invert = e.target.checked; localStorage.sz4dInv = invert ? '1' : '0'; };
$('path').innerHTML = PATHS.map((q, i) => `<option value="${i}">${q[0]}</option>`).join(''); $('path').onchange = e => setPath(+e.target.value); setPath(pathLv);
$('easy').onchange = $('easy2').onchange = e => setEasy(e.target.checked); setEasy(easy); $('pip').onchange = e => setPip(e.target.checked); setPip(pip);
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
    if (hintI < HINTS.length && hint(1)(G)) { hintI++; if (hintI === HINTS.length) localStorage.sz4dHints2 = 'done'; }
    if (G.state === 'dead') { mode = 'dead'; record(); $('deadinfo').innerHTML = summary(); if (document.pointerLockElement) document.exitPointerLock(); setTimeout(() => { if (mode === 'dead') show('dead'); }, 1300); }
    else if (G.state === 'win') { mode = 'win'; record(); $('wininfo').innerHTML = summary(); if (document.pointerLockElement) document.exitPointerLock(); show('win'); }
    else if (G.state === 'clear') { record(); nextSector(); }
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
  if (live) hud.draw(G, R.fov, { pip, dt, map: mapOn, hint: hintI < HINTS.length ? hint(0) : '' }); else hud.x.clearRect(0, 0, W, H);
  if (mode === 'pause') hud.map($('map'), G);
}
titleInfo(); show('title'); requestAnimationFrame(frame);
