/* ---------- 소리: 녹음 파일 없이 합성 (킁킁, 헥헥, 멍, 냠냠) ---------- */
class Sfx {
  constructor() { this.ctx = null; this.on = true; this.noise = null; }
  init() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      this.ctx = new AC();
      const len = this.ctx.sampleRate, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
    } catch (e) { this.ctx = null; }
  }
  _out(pan, vol) {
    const c = this.ctx, g = c.createGain(); g.gain.value = vol;
    if (c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); p.connect(c.destination); }
    else g.connect(c.destination);
    return g;
  }
  _burst(t, out, f, q, a, dur, peak) {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.noise;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0008, t + a + dur);
    s.connect(bp); bp.connect(g); g.connect(out); s.start(t, Math.random() * 0.5); s.stop(t + a + dur + 0.05);
  }
  play(kind, pan = 0, vol = 1) {
    if (!this.on || !this.ctx || this.ctx.state !== 'running') return;
    const c = this.ctx, t = c.currentTime + 0.01, out = this._out(pan, vol);
    if (kind === 'sniff') {
      const n = 3 + (Math.random() * 3 | 0);
      for (let i = 0; i < n; i++) this._burst(t + i * rand(0.085, 0.12), out, rand(2200, 3400), 1.4, 0.012, 0.05, 0.28);
    } else if (kind === 'pant') {
      this._burst(t, out, 1300, 0.9, 0.05, 0.12, 0.07); this._burst(t + 0.16, out, 1700, 0.9, 0.04, 0.1, 0.05);
    } else if (kind === 'chew') {
      for (let i = 0; i < 6; i++) this._burst(t + i * 0.3 + rand(0, 0.05), out, rand(900, 1500), 2, 0.005, 0.06, 0.2);
    } else if (kind === 'bark') {
      const pitch = this.pitch || 1;
      for (let k = 0; k < 2; k++) {
        const t0 = t + k * 0.24, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
        o.type = 'sawtooth'; o.frequency.setValueAtTime(760 * pitch, t0); o.frequency.exponentialRampToValueAtTime(430 * pitch, t0 + 0.11);
        f.type = 'bandpass'; f.frequency.value = 1500 * pitch; f.Q.value = 1.6;
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.32, t0 + 0.008); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.14);
        o.connect(f); f.connect(g); g.connect(out); o.start(t0); o.stop(t0 + 0.16);
        this._burst(t0, out, 2400 * pitch, 1.1, 0.004, 0.06, 0.14);
      }
    }
  }
}
