/**
 * Bespoke studio-grade procedural Web Audio automotive sound synthesizer.
 * Simulates a flat-plane V10 combustion bank, dual-cavity titanium exhaust,
 * intake induction roar, twin-scroll turbo spool & wastegate flutter,
 * dual-clutch shift bark, lift-off crackle/backfire pops, wet-asphalt tire scrub,
 * carbon-ceramic brake resonance, aerodynamic wind shear, and rain ambience.
 */

export interface AudioTelemetry {
  rpm: number;
  throttle: number; // 0..1
  brake: number; // 0..1
  speedMs: number;
  turboBoost: number; // 0..1
  slipAngle: number; // radians
  brakeGlow: number; // 0..1
  rainDensity: number; // 0..1
  wetness: number; // 0..1
  boosting: boolean;
  shiftDir: -1 | 0 | 1;
  blowOffPulse: number;
  backfirePulse: number;
  wallHitImpulse: number;
  active: boolean;
}

function createSaturationCurve(drive: number, samples = 1024): Float32Array<ArrayBuffer> {
  const buf = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    // Asymmetric tube/exhaust harmonic saturation (adds rich even+odd overtones)
    curve[i] = Math.tanh(x * drive) + 0.14 * Math.tanh((x + 0.25) * drive * 0.7) - 0.14 * Math.tanh(0.25 * drive * 0.7);
  }
  return curve;
}

function createNoiseBuffer(ctx: AudioContext, seconds = 2.0, pink = false): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  if (!pink) {
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  } else {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
      b6 = white * 0.115926;
    }
  }
  return buf;
}

export class EngineAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private oscPrimary: OscillatorNode | null = null;
  private oscHarmonic: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private oscGrowl: OscillatorNode | null = null;
  private exhaustFilterLow: BiquadFilterNode | null = null;
  private exhaustFilterMid: BiquadFilterNode | null = null;
  private exhaustFilterRasp: BiquadFilterNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private tireGain: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private brakeOsc: OscillatorNode | null = null;
  private brakeGain: GainNode | null = null;
  private whiteNoise: AudioBuffer | null = null;
  private pinkNoise: AudioBuffer | null = null;

  private muted = false;
  private initialized = false;
  private userGestured = false;
  private lastBackfireTime = 0;
  private lastBlowOffTime = 0;
  private lastWallTime = 0;
  private shiftCutUntil = 0;
  private revTestUntil = 0;

  public unlock(): void {
    this.userGestured = true;
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;

      this.whiteNoise = createNoiseBuffer(ctx, 2.0, false);
      this.pinkNoise = createNoiseBuffer(ctx, 2.5, true);

      // Gentle master dynamics compressor so pops & rev climbs feel punchy without clipping
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 18;
      comp.ratio.value = 4.5;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.72;
      comp.connect(master);
      master.connect(ctx.destination);
      this.masterGain = master;

      // ---- Flat-plane V10 Combustion Engine Bank ----
      const engineBus = ctx.createGain();
      engineBus.gain.value = 0.0;
      this.engineGain = engineBus;

      const driveShaper = ctx.createWaveShaper();
      driveShaper.curve = createSaturationCurve(3.4);
      driveShaper.oversample = '2x';

      // Dual exhaust cavity & titanium megaphone EQ
      const fLow = ctx.createBiquadFilter();
      fLow.type = 'lowpass';
      fLow.frequency.value = 950;
      fLow.Q.value = 1.2;

      const fMid = ctx.createBiquadFilter();
      fMid.type = 'peaking';
      fMid.frequency.value = 310;
      fMid.Q.value = 1.8;
      fMid.gain.value = 6.5;

      const fRasp = ctx.createBiquadFilter();
      fRasp.type = 'peaking';
      fRasp.frequency.value = 1480;
      fRasp.Q.value = 2.6;
      fRasp.gain.value = 5.0;

      // Primary V10 firing-order oscillator (5 pulses per crank revolution!)
      const oscPrimary = ctx.createOscillator();
      oscPrimary.type = 'sawtooth';
      const pGain = ctx.createGain();
      pGain.gain.value = 0.42;

      // Slightly detuned twin-bank harmonic pair
      const oscHarmonic = ctx.createOscillator();
      oscHarmonic.type = 'sawtooth';
      const hGain = ctx.createGain();
      hGain.gain.value = 0.28;

      // Crank sub-bass chest thump
      const oscSub = ctx.createOscillator();
      oscSub.type = 'triangle';
      const sGain = ctx.createGain();
      sGain.gain.value = 0.46;

      // Mid-range mechanical valve-train & induction growl
      const oscGrowl = ctx.createOscillator();
      oscGrowl.type = 'square';
      const gGain = ctx.createGain();
      gGain.gain.value = 0.09;

      oscPrimary.connect(pGain).connect(driveShaper);
      oscHarmonic.connect(hGain).connect(driveShaper);
      oscSub.connect(sGain).connect(fMid);
      oscGrowl.connect(gGain).connect(driveShaper);

      driveShaper.connect(fLow).connect(fMid).connect(fRasp).connect(engineBus).connect(comp);

      oscPrimary.start();
      oscHarmonic.start();
      oscSub.start();
      oscGrowl.start();

      this.oscPrimary = oscPrimary;
      this.oscHarmonic = oscHarmonic;
      this.oscSub = oscSub;
      this.oscGrowl = oscGrowl;
      this.exhaustFilterLow = fLow;
      this.exhaustFilterMid = fMid;
      this.exhaustFilterRasp = fRasp;

      // ---- Twin-scroll Turbo Turbine Whine ----
      const turboOsc = ctx.createOscillator();
      turboOsc.type = 'sine';
      turboOsc.frequency.value = 2800;
      const turboGain = ctx.createGain();
      turboGain.gain.value = 0;
      turboOsc.connect(turboGain).connect(comp);
      turboOsc.start();
      this.turboOsc = turboOsc;
      this.turboGain = turboGain;

      // ---- Wet Tire Scrub & Water Spray Loop ----
      const tireSrc = ctx.createBufferSource();
      tireSrc.buffer = this.whiteNoise;
      tireSrc.loop = true;
      const tireFilter = ctx.createBiquadFilter();
      tireFilter.type = 'bandpass';
      tireFilter.frequency.value = 1350;
      tireFilter.Q.value = 1.6;
      const tireGain = ctx.createGain();
      tireGain.gain.value = 0;
      tireSrc.connect(tireFilter).connect(tireGain).connect(comp);
      tireSrc.start();
      this.tireFilter = tireFilter;
      this.tireGain = tireGain;

      // ---- Aerodynamic Wind Shear Loop ----
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = this.pinkNoise;
      windSrc.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 420;
      windFilter.Q.value = 0.7;
      const windGain = ctx.createGain();
      windGain.gain.value = 0;
      windSrc.connect(windFilter).connect(windGain).connect(comp);
      windSrc.start();
      this.windFilter = windFilter;
      this.windGain = windGain;

      // ---- Subtle Rain Ambience Bed ----
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = this.pinkNoise;
      rainSrc.loop = true;
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'highpass';
      rainFilter.frequency.value = 1800;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;
      rainSrc.connect(rainFilter).connect(rainGain).connect(comp);
      rainSrc.start();
      this.rainGain = rainGain;

      // ---- Carbon-Ceramic Brake Resonance ----
      const brakeOsc = ctx.createOscillator();
      brakeOsc.type = 'sine';
      brakeOsc.frequency.value = 3950;
      const brakeGain = ctx.createGain();
      brakeGain.gain.value = 0;
      brakeOsc.connect(brakeGain).connect(comp);
      brakeOsc.start();
      this.brakeOsc = brakeOsc;
      this.brakeGain = brakeGain;

      this.initialized = true;
    } catch {
      // Ignore Web Audio blocks gracefully
    }
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.72, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * Milled-aluminum mechanical UI click detent (short, dry, non-stereotyped).
   */
  public playMechanicalClick(pitch = 1.0): void {
    if (!this.userGestured) return;
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.whiteNoise || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2100 * pitch;
    bp.Q.value = 4.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
    src.connect(bp).connect(g).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.028);
  }

  /**
   * Triggers a dramatic showroom rev sweep (bark + turbo flutter + exhaust crackle!).
   */
  public triggerShowroomRev(): void {
    this.unlock();
    if (!this.ctx) return;
    this.revTestUntil = this.ctx.currentTime + 2.3;
    this.playBackfireBurst(0.7, 0.65);
  }

  /**
   * Fires a countdown gantry tone (clean brassy motorsport chime).
   */
  public playCountdownTone(isGo: boolean): void {
    if (!this.userGestured) return;
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = isGo ? 2600 : 1200;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(isGo ? 0.22 : 0.14, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.55 : 0.22));
    osc.connect(filt).connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.6);
  }

  private playBackfireBurst(intensity: number, delay = 0): void {
    if (!this.ctx || !this.masterGain || !this.whiteNoise || this.muted) return;
    const now = this.ctx.currentTime + delay;
    const pops = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < pops; i++) {
      const t = now + i * (0.045 + Math.random() * 0.075);
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoise;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(190 + Math.random() * 480, t);
      bp.Q.value = 1.1;
      const g = this.ctx.createGain();
      const peak = (0.28 + Math.random() * 0.2) * intensity;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.08 + Math.random() * 0.06);
      src.connect(bp).connect(g).connect(this.masterGain);
      src.start(t);
      src.stop(t + 0.16);
    }
  }

  private playBlowOffFlutter(intensity: number): void {
    if (!this.ctx || !this.masterGain || !this.whiteNoise || this.muted) return;
    const now = this.ctx.currentTime;
    // Authentic turbo compressor surge "stu-tu-tu" pulses
    for (let i = 0; i < 4; i++) {
      const t = now + i * 0.078;
      const amp = intensity * 0.11 * Math.pow(0.68, i);
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoise;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400 - i * 280, t);
      bp.Q.value = 3.2;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.014);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
      src.connect(bp).connect(g).connect(this.masterGain);
      src.start(t);
      src.stop(t + 0.08);
    }
  }

  private playShiftBark(dir: -1 | 1): void {
    if (!this.ctx || !this.masterGain || !this.whiteNoise || this.muted) return;
    const now = this.ctx.currentTime;
    if (dir === 1) {
      this.shiftCutUntil = now + 0.075;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(dir === 1 ? 340 : 620, now);
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    src.connect(bp).connect(g).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.12);
  }

  private playGuardrailScrape(impulse: number): void {
    if (!this.ctx || !this.masterGain || !this.whiteNoise || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoise;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900 + impulse * 1600, now);
    lp.frequency.exponentialRampToValueAtTime(180, now + 0.24);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.45 * impulse, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    src.connect(lp).connect(g).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.28);
  }

  public update(t: AudioTelemetry): void {
    if (!this.initialized || !this.ctx || !this.engineGain) return;
    const now = this.ctx.currentTime;

    if (!t.active && now >= this.revTestUntil) {
      this.engineGain.gain.setTargetAtTime(0.0, now, 0.1);
      this.turboGain?.gain.setTargetAtTime(0.0, now, 0.08);
      this.tireGain?.gain.setTargetAtTime(0.0, now, 0.08);
      this.windGain?.gain.setTargetAtTime(0.0, now, 0.08);
      this.rainGain?.gain.setTargetAtTime(t.rainDensity * 0.025, now, 0.15);
      this.brakeGain?.gain.setTargetAtTime(0.0, now, 0.08);
      return;
    }

    // Override RPM/throttle cleanly during Showroom Rev Test!
    let rpm = t.rpm;
    let throttle = t.throttle;
    let turbo = t.turboBoost;
    if (now < this.revTestUntil) {
      const rem = this.revTestUntil - now;
      const p = 1 - rem / 2.3;
      if (p < 0.42) {
        rpm = 1100 + Math.pow(p / 0.42, 0.78) * 7900;
        throttle = 1.0;
        turbo = p / 0.42;
      } else {
        rpm = 9000 - ((p - 0.42) / 0.58) * 7900;
        throttle = 0.0;
        turbo = Math.max(0, 1 - (p - 0.42) * 3.0);
        if (p > 0.43 && p < 0.47 && now - this.lastBlowOffTime > 0.8) {
          this.lastBlowOffTime = now;
          this.playBlowOffFlutter(0.95);
          this.playBackfireBurst(0.95, 0.08);
        }
      }
    }

    // Flat-plane V10 firing frequency: 5 combustion events per crank rev!
    const crankHz = rpm / 60;
    const jitter = 1 + Math.sin(now * 37.3) * 0.008 * (1 - throttle * 0.6);
    const fundamental = crankHz * 2.5 * jitter;

    this.oscPrimary?.frequency.setTargetAtTime(fundamental, now, 0.015);
    this.oscHarmonic?.frequency.setTargetAtTime(fundamental * 1.502, now, 0.015);
    this.oscSub?.frequency.setTargetAtTime(crankHz * 1.0, now, 0.015);
    this.oscGrowl?.frequency.setTargetAtTime(fundamental * 2.01, now, 0.015);

    const loadBright = 420 + throttle * 2100 + (rpm / 9200) * 1850 + (t.boosting ? 750 : 0);
    this.exhaustFilterLow?.frequency.setTargetAtTime(loadBright, now, 0.025);
    this.exhaustFilterMid?.frequency.setTargetAtTime(220 + (rpm / 9200) * 260, now, 0.03);
    this.exhaustFilterRasp?.frequency.setTargetAtTime(1100 + (rpm / 9200) * 1400, now, 0.03);

    const cutMult = now < this.shiftCutUntil ? 0.16 : 1.0;
    const targetEngineGain = (0.11 + throttle * 0.24 + (rpm / 9200) * 0.14 + (t.boosting ? 0.08 : 0)) * cutMult;
    this.engineGain.gain.setTargetAtTime(targetEngineGain, now, 0.02);

    // Turbo spool whine
    this.turboOsc?.frequency.setTargetAtTime(3400 + turbo * 5800, now, 0.04);
    this.turboGain?.gain.setTargetAtTime(turbo * 0.028, now, 0.05);

    // One-shot mechanical foley events
    if (t.shiftDir !== 0) {
      this.playShiftBark(t.shiftDir);
    }
    if (t.blowOffPulse > 0.55 && now - this.lastBlowOffTime > 0.45) {
      this.lastBlowOffTime = now;
      this.playBlowOffFlutter(t.blowOffPulse);
    }
    if (t.backfirePulse > 0.65 && now - this.lastBackfireTime > 0.35) {
      this.lastBackfireTime = now;
      this.playBackfireBurst(t.backfirePulse);
    }
    if (t.wallHitImpulse > 0.18 && now - this.lastWallTime > 0.22) {
      this.lastWallTime = now;
      this.playGuardrailScrape(t.wallHitImpulse);
    }

    // Wet tire scrub + water spray
    const slipEnergy = Math.min(1, Math.max(0, (Math.abs(t.slipAngle) - 0.07) * 2.8));
    const speedNorm = Math.min(1, Math.abs(t.speedMs) / 70);
    const sprayBase = t.wetness * speedNorm * 0.065;
    this.tireFilter?.frequency.setTargetAtTime(950 + slipEnergy * 1150 + t.wetness * 650, now, 0.04);
    this.tireGain?.gain.setTargetAtTime(sprayBase + slipEnergy * 0.15 * speedNorm, now, 0.04);

    // Carbon-ceramic brake squeal
    const squeal = t.brake > 0.4 && t.speedMs > 12 ? t.brakeGlow * 0.016 : 0;
    this.brakeOsc?.frequency.setTargetAtTime(3750 + t.speedMs * 8, now, 0.04);
    this.brakeGain?.gain.setTargetAtTime(squeal, now, 0.06);

    // Aerodynamic wind shear
    this.windFilter?.frequency.setTargetAtTime(280 + speedNorm * 950, now, 0.06);
    this.windGain?.gain.setTargetAtTime(Math.pow(speedNorm, 2.2) * 0.11, now, 0.06);

    // Rain ambience
    this.rainGain?.gain.setTargetAtTime(t.rainDensity * 0.045, now, 0.15);
  }

  public dispose(): void {
    try {
      this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.initialized = false;
  }
}
