/**
 * Procedural Web Audio API sound synthesizer (zero external audio files).
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private driftNoise: AudioBufferSourceNode | null = null;
  private driftFilter: BiquadFilterNode | null = null;
  private driftGain: GainNode | null = null;
  private enabled = true;
  private volume = 0.65;
  private started = false;

  setConfig(enabled: boolean, volume: number): void {
    this.enabled = enabled;
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.enabled ? this.volume * 0.45 : 0,
        this.ctx.currentTime,
        0.05
      );
    }
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? this.volume * 0.45 : 0;
      this.masterGain.connect(this.ctx.destination);
      this.setupContinuousLoops();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private setupContinuousLoops(): void {
    if (!this.ctx || !this.masterGain || this.started) return;
    this.started = true;

    // Engine dual-oscillator synth
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 320;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;

    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc1.frequency.value = 55;

    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'triangle';
    this.engineOsc2.frequency.value = 110;

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.engineOsc1.start();
    this.engineOsc2.start();

    // Tire drift filtered white noise
    const bufferSize = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    this.driftNoise = this.ctx.createBufferSource();
    this.driftNoise.buffer = buffer;
    this.driftNoise.loop = true;

    this.driftFilter = this.ctx.createBiquadFilter();
    this.driftFilter.type = 'bandpass';
    this.driftFilter.frequency.value = 1100;
    this.driftFilter.Q.value = 2.4;

    this.driftGain = this.ctx.createGain();
    this.driftGain.gain.value = 0;

    this.driftNoise.connect(this.driftFilter);
    this.driftFilter.connect(this.driftGain);
    this.driftGain.connect(this.masterGain);
    this.driftNoise.start();
  }

  updateContinuous(
    active: boolean,
    speed: number,
    throttleOrReverse: boolean,
    drifting: boolean,
    frenzyMode: boolean,
    rpmNorm = 0
  ): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter || !this.driftGain) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!active || !this.enabled) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.driftGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const normSpeed = Math.min(2.2, speed / 85);
    const gearFreq = 50 + rpmNorm * 68 + normSpeed * 28;
    const baseFreq = frenzyMode
      ? 72 + Math.min(240, speed * 0.65)
      : gearFreq + (throttleOrReverse ? 12 : 0);

    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(
      baseFreq * (frenzyMode ? 2.5 : 2.0),
      now,
      0.05
    );
    this.engineFilter.frequency.setTargetAtTime(
      frenzyMode ? 950 : 280 + normSpeed * 420 + rpmNorm * 220,
      now,
      0.06
    );
    this.engineGain.gain.setTargetAtTime(
      throttleOrReverse ? 0.22 : 0.1,
      now,
      0.06
    );

    const driftLevel = drifting ? Math.min(0.16, (speed / 70) * 0.14) : 0;
    this.driftGain.gain.setTargetAtTime(driftLevel, now, 0.05);
  }

  playCheckpoint(): void {
    this.playTone(587.33, 880, 0.14, 'triangle', 0.28);
  }

  playCountdownTick(isGo: boolean): void {
    if (isGo) {
      this.playTone(880, 1046.5, 0.24, 'triangle', 0.3);
    } else {
      this.playTone(440, 435, 0.14, 'triangle', 0.24);
    }
  }

  playGearShift(gear: number): void {
    const f0 = 260 + gear * 35;
    this.playTone(f0, f0 * 1.38, 0.14, 'triangle', 0.18);
  }

  playRampBoost(): void {
    this.playTone(220, 620, 0.24, 'sawtooth', 0.22);
  }

  playRecover(): void {
    this.playTone(420, 260, 0.16, 'sine', 0.25);
  }

  playFinish(): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this.playTone(freq, freq * 1.01, 0.22, 'triangle', 0.28, idx * 0.09);
    });
  }

  private playTone(
    f0: number,
    f1: number,
    duration: number,
    type: OscillatorType,
    peakGain: number,
    delay = 0
  ): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + duration);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(peakGain, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  dispose(): void {
    try {
      this.engineOsc1?.stop();
      this.engineOsc2?.stop();
      this.driftNoise?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
    this.ctx = null;
    this.started = false;
  }
}
