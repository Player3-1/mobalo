// Procedural Web Audio API sound effects (zero external asset dependencies)

class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureCtx(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public play(kind: 'hit' | 'spell' | 'levelup' | 'gold' | 'kill' | 'tower' | 'recall' | 'click' | 'nexus_boom') {
    const ctx = this.ensureCtx();
    if (!ctx) return;

    const now = ctx.currentTime;
    if (kind === 'nexus_boom') {
      // Stage 1: Energy core overload whine (0s -> 0.55s)
      const chargeOsc = ctx.createOscillator();
      const chargeGain = ctx.createGain();
      chargeOsc.type = 'sine';
      chargeOsc.frequency.setValueAtTime(180, now);
      chargeOsc.frequency.exponentialRampToValueAtTime(640, now + 0.54);
      chargeGain.gain.setValueAtTime(0.03, now);
      chargeGain.gain.exponentialRampToValueAtTime(0.14, now + 0.52);
      chargeGain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
      chargeOsc.connect(chargeGain);
      chargeGain.connect(ctx.destination);
      chargeOsc.start(now);
      chargeOsc.stop(now + 0.57);

      // Stage 2: Deep sub-bass detonation at t = 0.55s
      const boomAt = now + 0.55;
      const subOsc = ctx.createOscillator();
      const subGain = ctx.createGain();
      subOsc.type = 'sawtooth';
      subOsc.frequency.setValueAtTime(145, boomAt);
      subOsc.frequency.exponentialRampToValueAtTime(28, boomAt + 1.15);
      subGain.gain.setValueAtTime(0.22, boomAt);
      subGain.gain.exponentialRampToValueAtTime(0.001, boomAt + 1.2);
      subOsc.connect(subGain);
      subGain.connect(ctx.destination);
      subOsc.start(boomAt);
      subOsc.stop(boomAt + 1.22);

      // Stage 3: Crystalline shatter tail
      const tailOsc = ctx.createOscillator();
      const tailGain = ctx.createGain();
      tailOsc.type = 'triangle';
      tailOsc.frequency.setValueAtTime(320, boomAt);
      tailOsc.frequency.exponentialRampToValueAtTime(62, boomAt + 0.9);
      tailGain.gain.setValueAtTime(0.14, boomAt);
      tailGain.gain.exponentialRampToValueAtTime(0.001, boomAt + 0.92);
      tailOsc.connect(tailGain);
      tailGain.connect(ctx.destination);
      tailOsc.start(boomAt);
      tailOsc.stop(boomAt + 0.94);
      return;
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    switch (kind) {
      case 'click': {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(240, now + 0.06);
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
        osc.start(now);
        osc.stop(now + 0.065);
        break;
      }
      case 'hit': {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(190, now);
        osc.frequency.exponentialRampToValueAtTime(75, now + 0.09);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        osc.start(now);
        osc.stop(now + 0.1);
        break;
      }
      case 'spell': {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(360, now);
        osc.frequency.exponentialRampToValueAtTime(740, now + 0.12);
        gain.gain.setValueAtTime(0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.start(now);
        osc.stop(now + 0.19);
        break;
      }
      case 'gold': {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.setValueAtTime(1320, now + 0.05);
        gain.gain.setValueAtTime(0.07, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.start(now);
        osc.stop(now + 0.19);
        break;
      }
      case 'levelup': {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.setValueAtTime(554, now + 0.08);
        osc.frequency.setValueAtTime(659, now + 0.16);
        osc.frequency.setValueAtTime(880, now + 0.24);
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
        osc.start(now);
        osc.stop(now + 0.56);
        break;
      }
      case 'kill': {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.35);
        gain.gain.setValueAtTime(0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        osc.start(now);
        osc.stop(now + 0.4);
        break;
      }
      case 'tower': {
        osc.type = 'square';
        osc.frequency.setValueAtTime(130, now);
        osc.frequency.exponentialRampToValueAtTime(48, now + 0.45);
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
        osc.start(now);
        osc.stop(now + 0.48);
        break;
      }
      case 'recall': {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(300, now);
        osc.frequency.exponentialRampToValueAtTime(920, now + 0.32);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
        osc.start(now);
        osc.stop(now + 0.36);
        break;
      }
    }
  }
}

export const soundEngine = new SoundEngine();
