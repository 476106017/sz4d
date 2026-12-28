'use strict';
// ───────── WebAudio 合成音效 + 随战斗强度变化的背景乐 ─────────
class Sound {
  constructor() { this.on = true; this.last = {}; this.heat = 0; }
  init() {
    if (this.c) { this.c.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const c = this.c = new C(); this.out = c.createDynamicsCompressor(); this.vol = c.createGain(); this.vol.gain.value = .5; this.out.connect(this.vol).connect(c.destination);
    const b = this.nb = c.createBuffer(1, c.sampleRate, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.next = c.currentTime + .1; this.step = 0;
  }
  tone(f0, f1, t, type = 'square', g = .15, when = 0) {
    const c = this.c, n = c.currentTime + when, o = c.createOscillator(), a = c.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, n); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), n + t);
    a.gain.setValueAtTime(g, n); a.gain.exponentialRampToValueAtTime(.0005, n + t); o.connect(a).connect(this.dst || this.out); o.start(n); o.stop(n + t + .02);
  }
  noise(t, f0, f1, g = .3, when = 0, q = .8, type = 'lowpass') {
    const c = this.c, n = c.currentTime + when, s = c.createBufferSource(), a = c.createGain(), f = c.createBiquadFilter(); s.buffer = this.nb; s.loop = true; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, n); f.frequency.exponentialRampToValueAtTime(f1, n + t); a.gain.setValueAtTime(g, n); a.gain.exponentialRampToValueAtTime(.0005, n + t);
    s.connect(f).connect(a).connect(this.dst || this.out); s.start(n, Math.random() * .8); s.stop(n + t + .02);
  }
  play(e) {
    if (!this.c || !this.on) return; const t = this.c.currentTime, k = e.type, id = k + (e.w || ''); if (t - (this.last[id] || 0) < .035) return; this.last[id] = t;
    if (e.pan && this.c.createStereoPanner) { this.dst = this.c.createStereoPanner(); this.dst.pan.value = e.pan; this.dst.connect(this.out); }
    try { this.make(e, k); } finally { this.dst = null; }
  }
  // 敌人音效：每种敌人有自己的音色。threat = 现身，echarge = 蓄力预警，eshoot = 攻击，edead = 被击毁
  foe(k, w, g) {
    const T = (a, b, t, o, v, d) => this.tone(a, b, t, o, v * g, d), Z = (t, a, b, v, d, q, o) => this.noise(t, a, b, v * g, d, q, o);
    const S = {
      drone: { threat: () => { T(1500, 2100, .06, 'square', .06); T(1900, 2600, .06, 'square', .05, .08); T(1500, 2300, .05, 'square', .04, .16); }, eshoot: () => T(1700, 650, .07, 'square', .08), edead: () => { T(2200, 200, .22, 'square', .08); Z(.1, 6000, 2000, .12); } },
      kamikaze: { threat: () => { T(420, 900, .16, 'sawtooth', .07); T(420, 900, .16, 'sawtooth', .07, .18); }, echarge: () => { for (let i = 0, d = 0; i < 9; i++) { T(1250 + i * 60, 1250 + i * 60, .035, 'square', .1, d); d += .15 - i * .0135; } }, edead: () => { Z(.35, 2500, 100, .3); T(700, 60, .3, 'sawtooth', .1); } },
      dive: { eshoot: () => { T(260, 1300, .7, 'sawtooth', .12); Z(.7, 700, 4200, .2, 0, 2, 'bandpass'); } }, stun: { eshoot: () => { T(190, 60, .2, 'square', .16); T(900, 500, .3, 'sine', .07, .1); T(800, 420, .3, 'sine', .06, .3); } },
      turret: { threat: () => { Z(.05, 3000, 1500, .3); T(140, 210, .3, 'sawtooth', .07, .05); Z(.05, 2400, 1200, .25, .34); }, echarge: () => T(260, 980, .78, 'triangle', .13), eshoot: () => { T(420, 110, .08, 'sawtooth', .12); Z(.05, 4200, 900, .16); }, edead: () => { Z(.5, 1800, 80, .35); for (let i = 0; i < 4; i++) T(900 - i * 150, 700 - i * 150, .05, 'square', .06, i * .07); } },
      heavy: { threat: () => { T(62, 48, .8, 'sawtooth', .2); T(93, 70, .7, 'square', .07, .1); }, eshoot: () => { Z(.28, 900, 90, .5); T(110, 38, .28, 'square', .2); }, edead: () => { Z(1, 900, 40, .5); T(90, 24, .9, 'sawtooth', .25); } },
      orb: { eshoot: () => { T(70, 190, .45, 'sine', .3); T(75, 200, .45, 'triangle', .15); } }, split: { eshoot: () => { Z(.12, 5000, 700, .25); T(820, 1500, .1, 'triangle', .12); } },
      stalker: { threat: () => { Z(.7, 400, 2600, .1, 0, 6, 'bandpass'); T(1480, 1390, .6, 'sine', .035); }, echarge: () => { T(1900, 3300, .68, 'sine', .055); Z(.68, 3000, 7500, .05, 0, 8, 'bandpass'); }, eshoot: () => { Z(.09, 9000, 1500, .35); T(3000, 140, .2, 'sawtooth', .1); Z(.5, 1800, 300, .08, .08); }, edead: () => { Z(.6, 5200, 260, .16, 0, 7, 'bandpass'); T(1400, 180, .6, 'sine', .09); } },
      laser: { eshoot: () => { T(180, 150, 1.6, 'sawtooth', .13); T(361, 296, 1.6, 'sawtooth', .07); Z(1.6, 5200, 3600, .1, 0, 5, 'bandpass'); } },
      slip: { eshoot: () => { Z(.6, 2600, 350, .14, .1, 6, 'bandpass'); T(1100, 240, .5, 'sine', .07, .1); } },
      anchor: { threat: () => { T(196, 194, 1.4, 'sine', .18); T(293, 290, 1.2, 'sine', .1); T(523, 517, .8, 'sine', .05); }, echarge: () => T(98, 196, .4, 'triangle', .2), eshoot: () => { const f = [523, 659, 784, 988][this.bell = ((this.bell || 0) + 1) % 4]; T(f, f * .99, .22, 'sine', .11); }, edead: () => { [784, 659, 523, 392, 196].forEach((f, i) => T(f, f * .97, .5, 'sine', .12, i * .07)); } },
      core: { threat: () => { T(55, 55, 2, 'sawtooth', .18); T(82.5, 82, 2, 'sawtooth', .1); T(110, 116, 2, 'triangle', .1); }, echarge: () => T(70, 280, .4, 'sawtooth', .13), eshoot: () => { T(240, 60, .22, 'sawtooth', .16); Z(.15, 1800, 200, .2); } }, shell: { eshoot: () => { T(520, 65, .8, 'triangle', .22); Z(.7, 300, 3000, .2, 0, 2, 'bandpass'); } },
    };
    const f = S[w] && S[w][k]; if (f) f();
  }
  make(e, k) {
    const far = e.dist ? 1 / (1 + e.dist * .12) : 1;
    switch (k) {
      case 'shoot': ({ pulse: () => this.tone(900, 260, .07, 'sawtooth', .045), cannon: () => { this.tone(320, 70, .28, 'square', .08); this.noise(.12, 900, 150, .12); }, lance: () => this.tone(620, 560, .1, 'triangle', .035), scatter: () => { this.noise(.18, 3500, 200, .2); this.tone(160, 50, .12, 'square', .07); }, rail: () => { this.tone(2200, 90, .35, 'sawtooth', .08); this.noise(.25, 8000, 400, .11); }, ricochet: () => this.noise(.35, 500, 2600, .14), arc: () => { this.noise(.16, 7000, 2500, .16, 0, 3, 'bandpass'); this.tone(1800, 300, .12, 'square', .035); }, meteor: () => this.tone(1300, 260, .4, 'sine', .07), nova: () => { this.tone(300, 1100, .18, 'triangle', .1); } })[e.w](); break;
      case 'threat': case 'echarge': case 'eshoot': case 'edead': this.foe(k, e.w, k === 'threat' ? 1 : .35 + .9 * far); break;
      case 'hit': this.tone(1500, 900, .04, 'square', .05); break;
      case 'ram': this.noise(.16, 900, 120, .4); this.tone(150, 50, .16, 'square', .14); break;
      case 'counter': this.noise(.2, 6000, 1200, .22, 0, 3, 'bandpass'); this.tone(1400, 180, .18, 'square', .07); break;
      case 'deflect': this.tone(2400, 1800, .08, 'sine', .08); break;
      case 'boom': this.noise(.5 * Math.min(2, e.s + .3), 1400, 60, .5 * far * Math.min(1.4, e.s)); this.tone(120, 30, .4, 'sine', .35 * far); break;
      case 'hurt': this.noise(.2, 1200, 200, .35); this.tone(200, 70, .2, 'sawtooth', .16); break;
      case 'pickup': this.tone(620, 1240, .1, 'sine', .1); break;
      case 'alert': this.tone(700, 700, .07, 'square', .06); this.tone(930, 930, .09, 'square', .06, .09); break;
      case 'channel': this.tone(300 + e.n * 70, 330 + e.n * 75, .24, 'sine', .07); this.tone(600 + e.n * 140, 640 + e.n * 150, .18, 'triangle', .025, .06); break;
      case 'morph': this.tone(110, 440, .5, 'sine', .15); this.tone(443, 112, .5, 'sine', .1); break;
      case 'empty': this.tone(140, 120, .06, 'square', .08); break;
      case 'lock': this.tone(900, 900, .05, 'square', .06); this.tone(1350, 1350, .08, 'square', .06, .06); break;
      case 'unlock': this.tone(700, 420, .1, 'square', .05); break;
      case 'doorhit': this.noise(.09, 1600, 300, .25); break;
      case 'door': this.noise(1.1, 1800, 70, .55); for (let i = 0; i < 5; i++) this.noise(.12, 2600 - i * 350, 300, .22, .08 + i * .11); this.tone(330, 660, .7, 'triangle', .1, .35); break;
      case 'glint': this.tone(2093, 2080, .5, 'sine', .06 * far + .008); this.tone(3136, 3120, .4, 'sine', .035 * far + .004, .07); break;
      case 'rare': [1175, 1568, 1976].forEach((f, i) => this.tone(f, f, .3, 'triangle', .07, i * .07)); break;
      case 'holeborn': this.tone(220, 32, 2.8, 'sine', .4); this.noise(2.8, 1400, 60, .35, 0, 4, 'bandpass'); break;
      case 'hole': { const g = 1.4 / (1 + (e.dist / 7) ** 2) + .1; this.tone(58, 41, 1.9, 'sine', .34 * g); this.tone(87, 60, 1.7, 'triangle', .13 * g, .1); this.noise(1.8, 210, 95, .5 * g, 0, 7, 'bandpass'); break; } // 低沉空洞的呜咽，越近越响
      case 'coredead': this.noise(2.5, 3000, 40, .8); this.tone(80, 20, 2.2, 'sawtooth', .4); break;
      case 'portal': case 'mission': case 'guide': [440, 554, 659, 880].forEach((f, i) => this.tone(f, f, .3, 'triangle', .12, i * .08)); break;
      case 'dead': this.tone(300, 30, 1.6, 'sawtooth', .3); this.noise(1.5, 2000, 50, .5); break;
    }
  }
  music(heat, depth) { // 16 步音序器
    if (!this.c || !this.on) return; const c = this.c; this.heat += (heat - this.heat) * .02;
    if (this.next < c.currentTime - .5) this.next = c.currentTime + .05;
    while (this.next < c.currentTime + .12) {
      const w = this.next - c.currentTime, s = this.step % 16, bar = this.step >> 4, root = 49 * 2 ** ([0, 0, 3, -2][bar % 4] / 12) * 2 ** (((depth - 1) % 3) / 12), h = this.heat;
      if (s === 0) this.tone(root, root, 1.9, 'triangle', .13, w);
      if (s % 2 === 0) this.tone(root * [2, 2, 3, 2, 4, 2, 3, 2.4][s / 2], root * 2, .12, 'sawtooth', .018 + .035 * h, w);
      if (h > .25 && s % 4 === 0) this.tone(130, 40, .13, 'sine', .3 * h, w);
      if (h > .4 && s % 2) this.noise(.04, 9000, 6000, .05 * h, w, .8, 'highpass');
      if (h > .5 && s % 8 === 4) this.noise(.13, 3500, 900, .12 * h, w);
      if (bar % 2 && s % 3 === 0) this.tone(root * 8 * [1, 1.189, 1.498, 1.782][(s / 3 + bar) % 4 | 0], root * 8, .25, 'sine', .022, w);
      this.next += 60 / 124 / 4; this.step++;
    }
  }
}
