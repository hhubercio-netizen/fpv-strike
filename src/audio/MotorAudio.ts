/** Proceduralny dźwięk silników + szum powietrza. */
export class MotorAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private motorGain!: GainNode;
  private windGain!: GainNode;
  private oscs: OscillatorNode[] = [];
  private filter!: BiquadFilterNode;
  private noiseBuf!: AudioBuffer;

  init(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.6;
    this.master.connect(ctx.destination);

    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 2500;
    this.motorGain = ctx.createGain();
    this.motorGain.gain.value = 0;
    this.filter.connect(this.motorGain).connect(this.master);
    for (const detune of [0, 9, -7, 15]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 100;
      o.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = 0.25;
      o.connect(g).connect(this.filter);
      o.start();
      this.oscs.push(o);
    }

    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuf;
    noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(bp).connect(this.windGain).connect(this.master);
    noise.start();
  }

  update(motor: number, rateDemand: number, speed: number, active: boolean, volume: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(volume, t, 0.05);
    const f = 110 + Math.sqrt(motor) * 520 + rateDemand * 25;
    this.oscs.forEach((o, i) => o.frequency.setTargetAtTime(f * (1 + i * 0.012), t, 0.03));
    this.filter.frequency.setTargetAtTime(1200 + motor * 4000, t, 0.05);
    this.motorGain.gain.setTargetAtTime(active ? 0.04 + motor * 0.16 : 0, t, 0.04);
    this.windGain.gain.setTargetAtTime(active ? Math.min(1, speed / 40) * 0.35 : 0, t, 0.1);
  }

  crash(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.8, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    src.connect(lp).connect(g).connect(this.master);
    src.start();
    src.stop(ctx.currentTime + 0.7);
  }

  explode(scale = 1): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dur = Math.min(2.2, 1.0 + scale * 0.5);

    // Basowe uderzenie
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(95, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + dur * 0.6);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(Math.min(1, 0.7 * scale), now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.7);
    sub.connect(subGain).connect(this.master);
    sub.start(now);
    sub.stop(now + dur);

    // Szum detonacji
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2200, now);
    lp.frequency.exponentialRampToValueAtTime(160, now + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.min(1, 0.85 * scale), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(lp).connect(g).connect(this.master);
    src.start(now);
    src.stop(now + dur + 0.05);
  }

  mute(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.motorGain.gain.setTargetAtTime(0, t, 0.05);
    this.windGain.gain.setTargetAtTime(0, t, 0.05);
  }
}
