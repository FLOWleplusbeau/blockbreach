/** Tiny WebAudio synth — every sound is generated, the repo ships zero audio files. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;

  /** Call from a user gesture (click / keydown) so the context is allowed to start. */
  ensure() {
    if (this.ctx) return;
    try {
      this.ctx = new AudioContext();
      const len = this.ctx.sampleRate * 0.5;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    } catch {
      this.ctx = null;
    }
  }

  private noise(duration: number, gain: number, filterFreq: number, delay = 0) {
    if (!this.ctx || !this.noiseBuf) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(filter).connect(g).connect(this.ctx.destination);
    src.start(t);
    src.stop(t + duration);
  }

  private tone(freq: number, duration: number, gain: number, type: OscillatorType = 'square', delay = 0, slide = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide !== 0) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + duration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + duration);
  }

  shot(pitch: number) {
    this.noise(0.12, 0.22, 2400);
    this.tone(pitch, 0.08, 0.1, 'square', 0, -pitch * 0.5);
  }

  kick() {
    this.noise(0.2, 0.5, 500);
    this.tone(70, 0.18, 0.4, 'sine', 0, -30);
  }

  doorOpen() {
    this.noise(0.3, 0.06, 700);
  }

  flash() {
    this.noise(0.35, 0.5, 6000);
    this.tone(1900, 0.7, 0.12, 'sine');
  }

  death() {
    this.tone(160, 0.25, 0.16, 'sawtooth', 0, -100);
  }

  go() {
    this.tone(700, 0.08, 0.14, 'square');
    this.tone(1000, 0.1, 0.14, 'square', 0.09);
  }

  secure() {
    this.tone(520, 0.12, 0.14, 'sine');
    this.tone(780, 0.2, 0.14, 'sine', 0.12);
  }

  win() {
    [440, 550, 660, 880].forEach((f, i) => this.tone(f, 0.22, 0.13, 'triangle', i * 0.13));
  }

  lose() {
    [330, 262, 208, 165].forEach((f, i) => this.tone(f, 0.3, 0.13, 'triangle', i * 0.16));
  }
}
