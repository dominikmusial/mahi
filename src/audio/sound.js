class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.volume = 0.45;
    this.ambientNode = null;
    this.ambientGain = null;
    this.lastTickAt = 0;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlockAndStartAmbient() {
    const ctx = this.ensureContext();
    if (!ctx || this.ambientNode) return;
    try {
      const length = ctx.sampleRate * 3;
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        const waveMod = 0.65 + 0.35 * Math.sin((i / length) * Math.PI * 2);
        data[i] = lastOut * 2.2 * waveMod;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 340;

      const gain = ctx.createGain();
      gain.gain.value = this.muted ? 0 : 0.14;

      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      source.start();

      this.ambientNode = source;
      this.ambientGain = gain;
    } catch {
      // Ignore Web Audio restrictions if unavailable
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.04);
    }
    if (!this.muted) {
      this.unlockAndStartAmbient();
    }
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, Number(val) || 0));
    if (this.master && this.ctx && !this.muted) {
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.04);
    }
  }

  playTone(freqStart, freqEnd, duration, type = 'sine', gainPeak = 0.18, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + duration);
    }
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(gainPeak, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  playNoise(duration, filterFreq, q = 1, gainPeak = 0.2, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const t = ctx.currentTime + delay;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / sampleCount, 1.3);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, t);
    filter.Q.value = q;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t);
  }

  playCast() {
    this.playNoise(0.28, 1200, 1.4, 0.18);
    this.playTone(320, 680, 0.18, 'triangle', 0.08);
  }

  playSplash(intensity = 1) {
    const dur = 0.22 + 0.18 * intensity;
    const freq = 650 + 250 * intensity;
    this.playNoise(dur, freq, 0.9, Math.min(0.4, 0.18 * intensity));
    this.playTone(220, 75, 0.14, 'sine', 0.12 * Math.min(1.4, intensity));
  }

  playPopper() {
    this.playTone(260, 520, 0.08, 'sine', 0.15);
    this.playNoise(0.14, 980, 1.2, 0.14, 0.02);
  }

  playChum() {
    this.playSplash(0.5);
    this.playSplash(0.45);
    this.playTone(440, 290, 0.12, 'triangle', 0.09);
  }

  playBite() {
    this.playTone(587, 880, 0.11, 'triangle', 0.22);
    this.playTone(880, 1175, 0.14, 'sine', 0.18, 0.08);
    this.playSplash(0.8);
  }

  playHookset(perfect = false) {
    if (perfect) {
      this.playTone(523.25, 1046.5, 0.18, 'triangle', 0.24);
      this.playTone(783.99, 1567.98, 0.2, 'sine', 0.16, 0.05);
    } else {
      this.playTone(360, 620, 0.15, 'triangle', 0.18);
    }
  }

  playDragTick(tensionRatio = 0.4) {
    const now = performance.now();
    const interval = Math.max(45, 130 - tensionRatio * 75);
    if (now - this.lastTickAt < interval) return;
    this.lastTickAt = now;
    const freq = 620 + tensionRatio * 740;
    this.playTone(freq, freq * 0.85, 0.035, 'square', 0.045 + tensionRatio * 0.04);
  }

  playJumpWarning() {
    this.playSplash(1.35);
    this.playTone(698, 987, 0.12, 'sine', 0.16);
    this.playTone(987, 1318, 0.16, 'triangle', 0.14, 0.07);
  }

  playSnap() {
    this.playNoise(0.18, 2200, 1.8, 0.26);
    this.playTone(440, 110, 0.34, 'sawtooth', 0.18);
  }

  playCatch(isTrophy = false) {
    const notes = isTrophy
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
      : [440, 554.37, 659.25, 880];
    notes.forEach((n, idx) => {
      this.playTone(n, n, 0.28, 'triangle', 0.18, idx * 0.07);
    });
  }
}

export const sound = new SoundEngine();
