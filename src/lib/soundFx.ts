import type { BacksoundPreset, ClickSfxPreset } from '../types/comic';

class SoundFxEngine {
  private ctx: AudioContext | null = null;
  private backsoundEl: HTMLAudioElement | null = null;
  private synthTimer: number | null = null;
  private activePreset: BacksoundPreset = 'none';
  private activeCustomUrl = '';
  private backsoundVolume = 0.25;
  public muted = false;
  public clickPreset: ClickSfxPreset = 'paper-crisp';

  private ensureCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public setMuted(nextMuted: boolean) {
    this.muted = nextMuted;
    if (this.backsoundEl) {
      this.backsoundEl.muted = nextMuted;
      if (!nextMuted && this.activePreset === 'custom-url' && this.activeCustomUrl) {
        void this.backsoundEl.play().catch(() => {});
      }
    }
    if (nextMuted) {
      this.stopSynthLoop();
    } else if (this.activePreset !== 'none' && this.activePreset !== 'custom-url') {
      this.startSynthLoop(this.activePreset);
    }
  }

  public playPageFlip(preset?: ClickSfxPreset) {
    const mode = preset || this.clickPreset;
    if (mode === 'silent') return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (mode === 'wood-tap') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.09);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.11);
      return;
    }

    if (mode === 'chime-soft') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.14);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.17);
      return;
    }

    if (mode === 'arcade-pop') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(680, now + 0.07);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
      return;
    }

    // Default: crisp physical paper curl
    const duration = 0.22;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.sin((i / bufferSize) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env * 0.28;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1100, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + duration);
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + duration);
  }

  public playChoiceClick(preset?: ClickSfxPreset) {
    const mode = preset || this.clickPreset;
    if (mode === 'silent') return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = mode === 'arcade-pop' ? 'square' : 'triangle';
    osc.frequency.setValueAtTime(mode === 'wood-tap' ? 320 : 520, now);
    osc.frequency.exponentialRampToValueAtTime(mode === 'wood-tap' ? 440 : 780, now + 0.08);

    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playStoryStamp() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [440, 554.37, 659.25].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.055);
      gain.gain.setValueAtTime(0.08, now + idx * 0.055);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.26);
    });
  }

  public playErrorBuzz() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.linearRampToValueAtTime(135, now + 0.18);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  private stopSynthLoop() {
    if (this.synthTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
  }

  private startSynthLoop(preset: BacksoundPreset) {
    this.stopSynthLoop();
    if (preset === 'none' || preset === 'custom-url' || this.muted || typeof window === 'undefined') {
      return;
    }

    const scales: Record<Exclude<BacksoundPreset, 'none' | 'custom-url'>, number[]> = {
      'batavia-noir': [220, 261.63, 293.66, 329.63, 246.94],
      'sky-adventure': [261.63, 329.63, 392.0, 523.25, 440.0],
      'stem-focus': [293.66, 349.23, 440.0, 523.25, 392.0],
      'playful-sd': [392.0, 440.0, 523.25, 587.33, 659.25],
    };
    const notes = scales[preset] || scales['stem-focus'];
    let step = 0;

    const triggerNote = () => {
      const ctx = this.ensureCtx();
      if (!ctx || this.muted) return;
      const now = ctx.currentTime;
      const freq = notes[step % notes.length];
      step += 1;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = preset === 'batavia-noir' ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);

      const peak = Math.max(0.005, Math.min(0.06, this.backsoundVolume * 0.09));
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.35);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 2.2);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 2.25);
    };

    triggerNote();
    this.synthTimer = window.setInterval(triggerNote, 2400);
  }

  public startBacksound(preset: BacksoundPreset, customUrl?: string, volume = 0.25) {
    this.activePreset = preset;
    this.activeCustomUrl = (customUrl || '').trim();
    this.backsoundVolume = Math.max(0, Math.min(1, volume));
    this.stopSynthLoop();

    if (this.backsoundEl) {
      this.backsoundEl.pause();
      this.backsoundEl.src = '';
    }

    if (preset === 'none') return;

    if (preset === 'custom-url' && this.activeCustomUrl && typeof Audio !== 'undefined') {
      try {
        const audio = new Audio(this.activeCustomUrl);
        audio.loop = true;
        audio.volume = this.backsoundVolume;
        audio.muted = this.muted;
        audio.onerror = () => {
          // Graceful fallback to ambient focus synth so user never hits dead silence/error
          this.startSynthLoop('stem-focus');
        };
        this.backsoundEl = audio;
        if (!this.muted) {
          void audio.play().catch(() => {
            // Browser autoplay policy may wait for next click gesture; synth will remain safe fallback
          });
        }
        return;
      } catch {
        this.startSynthLoop('stem-focus');
        return;
      }
    }

    this.startSynthLoop(preset);
  }

  public setBacksoundVolume(volume: number) {
    this.backsoundVolume = Math.max(0, Math.min(1, volume));
    if (this.backsoundEl) {
      this.backsoundEl.volume = this.backsoundVolume;
    }
  }

  public stopBacksound() {
    this.activePreset = 'none';
    this.stopSynthLoop();
    if (this.backsoundEl) {
      this.backsoundEl.pause();
      this.backsoundEl.src = '';
      this.backsoundEl = null;
    }
  }
}

export const soundFx = new SoundFxEngine();
