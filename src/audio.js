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
    a.gain.setValueAtTime(g, n); a.gain.exponentialRampToValueAtTime(.0005, n + t); o.connect(a).connect(this.out); o.start(n); o.stop(n + t + .02);
  }
  noise(t, f0, f1, g = .3, when = 0, q = .8, type = 'lowpass') {
    const c = this.c, n = c.currentTime + when, s = c.createBufferSource(), a = c.createGain(), f = c.createBiquadFilter(); s.buffer = this.nb; s.loop = true; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, n); f.frequency.exponentialRampToValueAtTime(f1, n + t); a.gain.setValueAtTime(g, n); a.gain.exponentialRampToValueAtTime(.0005, n + t);
    s.connect(f).connect(a).connect(this.out); s.start(n, Math.random() * .8); s.stop(n + t + .02);
  }
  play(e) {
    if (!this.c || !this.on) return; const t = this.c.currentTime, k = e.type; if (t - (this.last[e.w || k] || 0) < .035) return; this.last[e.w || k] = t;
    const far = e.dist ? 1 / (1 + e.dist * .12) : 1;
    switch (k) {
      case 'shoot': ({ pulse: () => this.tone(900, 260, .07, 'sawtooth', .045), scatter: () => { this.noise(.18, 3500, 200, .2); this.tone(160, 50, .12, 'square', .07); }, rail: () => { this.tone(2200, 90, .35, 'sawtooth', .08); this.noise(.25, 8000, 400, .11); }, seeker: () => this.noise(.35, 500, 2600, .14), arc: () => { this.noise(.16, 7000, 2500, .16, 0, 3, 'bandpass'); this.tone(1800, 300, .12, 'square', .035); }, meteor: () => this.tone(1300, 260, .4, 'sine', .07), nova: () => { this.tone(300, 1100, .18, 'triangle', .1); } })[e.w](); break;
      case 'eshoot': this.tone(500, 160, .14, 'triangle', .14 * far); break;
      case 'hit': this.tone(1500, 900, .04, 'square', .05); break;
      case 'deflect': this.tone(2400, 1800, .08, 'sine', .08); break;
      case 'boom': this.noise(.5 * Math.min(2, e.s + .3), 1400, 60, .5 * far * Math.min(1.4, e.s)); this.tone(120, 30, .4, 'sine', .35 * far); break;
      case 'hurt': this.noise(.2, 1200, 200, .35); this.tone(200, 70, .2, 'sawtooth', .16); break;
      case 'pickup': this.tone(e.t === 'nanite' ? 1200 : 620, e.t === 'nanite' ? 1700 : 1240, .1, 'sine', .1); break;
      case 'alert': this.tone(700, 700, .07, 'square', .06); this.tone(930, 930, .09, 'square', .06, .09); break;
      case 'morph': this.tone(110, 440, .5, 'sine', .15); this.tone(443, 112, .5, 'sine', .1); break;
      case 'empty': this.tone(140, 120, .06, 'square', .08); break;
      case 'lock': this.tone(900, 900, .05, 'square', .06); this.tone(1350, 1350, .08, 'square', .06, .06); break;
      case 'unlock': this.tone(700, 420, .1, 'square', .05); break;
      case 'coredead': this.noise(2.5, 3000, 40, .8); this.tone(80, 20, 2.2, 'sawtooth', .4); break;
      case 'portal': case 'levelup': [440, 554, 659, 880].forEach((f, i) => this.tone(f, f, .3, 'triangle', .12, i * .08)); break;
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
