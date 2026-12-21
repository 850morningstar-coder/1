import { WeaponMode } from './types';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastShotAt = 0;

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private jitter(base: number, pct = 0.08): number {
    return base * (1 + (Math.random() * 2 - 1) * pct);
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0
  ): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, freqStart), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.015, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private noiseBurst(duration: number, volume: number, cutoff = 1200): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const sampleCount = Math.max(128, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;

    const gain = this.ctx.createGain();
    const now = this.ctx.currentTime;
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    source.start(now);
  }

  playShot(mode: WeaponMode): void {
    if (this.muted) return;
    const now = performance.now();
    if (now - this.lastShotAt < 50) return;
    this.lastShotAt = now;

    if (mode === 'twin') {
      this.tone(this.jitter(640), this.jitter(220), 0.075, 'triangle', 0.065);
    } else if (mode === 'spread') {
      this.tone(this.jitter(440), this.jitter(140), 0.1, 'sawtooth', 0.055);
      this.noiseBurst(0.05, 0.04, 1900);
    } else {
      this.tone(this.jitter(980), this.jitter(180), 0.16, 'sawtooth', 0.085);
      this.tone(this.jitter(1420), this.jitter(480), 0.09, 'sine', 0.06);
    }
  }

  playHit(heavy = false): void {
    if (heavy) {
      this.tone(this.jitter(190), this.jitter(65), 0.1, 'square', 0.06);
    } else {
      this.tone(this.jitter(420), this.jitter(210), 0.04, 'triangle', 0.032);
    }
  }

  playExplosion(big = false): void {
    this.noiseBurst(big ? 0.42 : 0.2, big ? 0.18 : 0.11, big ? 760 : 1200);
    this.tone(this.jitter(big ? 120 : 180), 38, big ? 0.36 : 0.18, 'sawtooth', big ? 0.13 : 0.08);
  }

  playDash(): void {
    this.noiseBurst(0.16, 0.09, 2600);
    this.tone(this.jitter(280), this.jitter(640), 0.12, 'sine', 0.07);
  }

  playTelegraph(): void {
    this.tone(this.jitter(520), this.jitter(820), 0.16, 'sine', 0.045);
  }

  playPulse(): void {
    this.tone(180, 960, 0.18, 'sine', 0.12);
    this.tone(520, 95, 0.48, 'sawtooth', 0.11, 0.05);
    this.noiseBurst(0.32, 0.14, 1800);
  }

  playPickup(): void {
    this.tone(560, 840, 0.09, 'sine', 0.075);
    this.tone(840, 1120, 0.12, 'triangle', 0.07, 0.055);
  }

  playPlayerHurt(): void {
    this.noiseBurst(0.24, 0.16, 900);
    this.tone(210, 58, 0.26, 'sawtooth', 0.14);
  }

  playClick(): void {
    this.tone(this.jitter(420, 0.04), 240, 0.032, 'triangle', 0.04);
  }

  playWaveClear(): void {
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((n, i) => this.tone(n, n * 1.01, 0.18, 'triangle', 0.07, i * 0.075));
  }

  playVictory(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => this.tone(n, n * 1.01, 0.3, 'triangle', 0.09, i * 0.09));
  }

  playGameOver(): void {
    const notes = [392, 349.23, 311.13, 261.63];
    notes.forEach((n, i) => this.tone(n, n * 0.94, 0.28, 'sawtooth', 0.065, i * 0.11));
  }
}

export const sound = new SoundEngine();
