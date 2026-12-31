/**
 * Pure Web Audio API pentatonic synthesizer for Helio-Terrarium.
 * Zero external audio assets; safe no-op in headless/unsupported environments and ?testMode=1.
 */

import {
  createSharedAudioContextManager,
  defaultIsAudioTestMode,
  sharedAudioContext,
  type SharedAudioContextManager,
} from './context';

export { sharedAudioContext, createSharedAudioContextManager };
export const getSharedAudioContext = () => sharedAudioContext.getContext();
export const ensureSharedAudioContext = () => sharedAudioContext.ensureContext();
export const unlockSharedAudioContext = () => sharedAudioContext.unlock();

export const MUTE_STORAGE_KEY = 'helio-terrarium:muted';

// C major pentatonic scale (C5, D5, E5, G5, A5, C6)
const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5] as const;

interface SynthEnvironment {
  getWindow?: () => (Window & typeof globalThis) | undefined;
  isTestMode?: () => boolean;
  sharedContext?: SharedAudioContextManager;
  persistMute?: boolean;
}

function readStoredMute(
  win: (Window & typeof globalThis) | undefined,
  testMode: boolean,
): boolean {
  if (testMode || !win) return false;
  try {
    const raw = win.localStorage?.getItem(MUTE_STORAGE_KEY);
    return raw === 'true' || raw === '1';
  } catch {
    return false;
  }
}

function writeStoredMute(
  win: (Window & typeof globalThis) | undefined,
  testMode: boolean,
  muted: boolean,
): void {
  if (testMode || !win) return;
  try {
    win.localStorage?.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // Ignore private-mode or storage quota errors
  }
}

export interface PentatonicSynth {
  isMuted: () => boolean;
  setMuted: (muted: boolean) => void;
  toggleMuted: () => boolean;
  setTestModeOverride: (enabled: boolean | null) => void;
  subscribeMute: (listener: () => void) => () => void;
  unlockAudio: () => boolean;
  installUnlockListeners: () => () => void;
  playStep: (stepIndex: number) => void;
  playRotatePrism: () => void;
  playRotateSplitter: () => void;
  playPushBlock: (hasDrop: boolean, isMirror?: boolean) => void;
  playBridgeChange: (kind: 'light' | 'shadow', active: boolean) => void;
  playLiftMove: (raised: boolean) => void;
  playPreview: () => void;
  playUndo: () => void;
  playReject: () => void;
  playWin: () => void;
  playFinaleWin: () => void;
}

export function createPentatonicSynth(env: SynthEnvironment = {}): PentatonicSynth {
  const getWin = () =>
    env.getWindow ? env.getWindow() : typeof window !== 'undefined' ? window : undefined;
  const persistMute = env.persistMute ?? true;

  let testModeOverride: boolean | null = null;
  const checkTestMode = (): boolean => {
    if (testModeOverride !== null) return testModeOverride;
    if (env.isTestMode) return env.isTestMode();
    return defaultIsAudioTestMode(getWin());
  };

  const ctxMgr =
    env.sharedContext ??
    createSharedAudioContextManager({
      getWindow: env.getWindow,
      isTestMode: checkTestMode,
    });

  let muted = persistMute ? readStoredMute(getWin(), checkTestMode()) : false;
  let boundCtx: AudioContext | null = null;
  let masterOut: AudioNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const fn of listeners) {
      try {
        fn();
      } catch {
        // Ignore subscriber errors
      }
    }
  };

  const isEffectivelyMuted = (): boolean => checkTestMode() || muted;

  const ensureContext = (): { ctx: AudioContext; out: AudioNode } | null => {
    if (isEffectivelyMuted()) return null;
    try {
      const ctx = ctxMgr.ensureContext();
      if (!ctx) return null;

      if (boundCtx !== ctx || !masterOut) {
        const masterGain = ctx.createGain();
        masterGain.gain.value = 0.36;

        if (typeof ctx.createDynamicsCompressor === 'function') {
          try {
            const limiter = ctx.createDynamicsCompressor();
            limiter.threshold.value = -14;
            limiter.knee.value = 18;
            limiter.ratio.value = 6;
            limiter.attack.value = 0.004;
            limiter.release.value = 0.12;
            masterGain.connect(limiter);
            limiter.connect(ctx.destination);
          } catch {
            masterGain.connect(ctx.destination);
          }
        } else {
          masterGain.connect(ctx.destination);
        }
        boundCtx = ctx;
        masterOut = masterGain;
        noiseBuffer = null;
      }

      if (!masterOut) return null;
      return { ctx, out: masterOut };
    } catch {
      return null;
    }
  };

  const getNoiseBuffer = (ctx: AudioContext): AudioBuffer | null => {
    if (noiseBuffer) return noiseBuffer;
    try {
      const length = Math.max(1, Math.floor(ctx.sampleRate * 0.6));
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      // Deterministic LCG noise (zero Math.random)
      let seed = 0x1a2b3c4d;
      for (let i = 0; i < length; i += 1) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        data[i] = (seed / 0xffffffff) * 2 - 1;
      }
      noiseBuffer = buffer;
      return buffer;
    } catch {
      return null;
    }
  };

  const unlockAudio = (): boolean => {
    if (isEffectivelyMuted()) return false;
    try {
      const unlocked = ctxMgr.unlock();
      if (!unlocked) return false;
      ensureContext();
      return true;
    } catch {
      return false;
    }
  };

  const scheduleTone = (
    ctx: AudioContext,
    out: AudioNode,
    opts: {
      type: OscillatorType;
      freqStart: number;
      freqEnd?: number;
      startTime: number;
      attack: number;
      decay: number;
      peakGain: number;
      filterType?: BiquadFilterType;
      filterFreq?: number;
      filterQ?: number;
    },
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = opts.type;

    const t0 = opts.startTime;
    const tPeak = t0 + Math.max(0.002, opts.attack);
    const tEnd = tPeak + Math.max(0.02, opts.decay);

    osc.frequency.setValueAtTime(opts.freqStart, t0);
    if (opts.freqEnd !== undefined && opts.freqEnd !== opts.freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), tEnd);
    }

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(opts.peakGain, tPeak);
    gain.gain.exponentialRampToValueAtTime(0.0001, tEnd);

    if (opts.filterType && typeof ctx.createBiquadFilter === 'function') {
      const filter = ctx.createBiquadFilter();
      filter.type = opts.filterType;
      filter.frequency.setValueAtTime(opts.filterFreq ?? 1800, t0);
      if (opts.filterQ !== undefined) {
        filter.Q.setValueAtTime(opts.filterQ, t0);
      }
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }

    gain.connect(out);
    osc.start(t0);
    osc.stop(tEnd + 0.015);
  };

  const scheduleFilteredNoise = (
    ctx: AudioContext,
    out: AudioNode,
    opts: {
      startTime: number;
      attack: number;
      decay: number;
      peakGain: number;
      filterType: BiquadFilterType;
      freqStart: number;
      freqEnd?: number;
      q?: number;
    },
  ) => {
    const buffer = getNoiseBuffer(ctx);
    if (!buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType;
    const t0 = opts.startTime;
    const tPeak = t0 + Math.max(0.002, opts.attack);
    const tEnd = tPeak + Math.max(0.015, opts.decay);

    filter.frequency.setValueAtTime(opts.freqStart, t0);
    if (opts.freqEnd !== undefined && opts.freqEnd !== opts.freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.freqEnd), tEnd);
    }
    if (opts.q !== undefined) {
      filter.Q.setValueAtTime(opts.q, t0);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(opts.peakGain, tPeak);
    gain.gain.exponentialRampToValueAtTime(0.0001, tEnd);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(t0);
    src.stop(tEnd + 0.015);
  };

  const withAudio = (fn: (ctx: AudioContext, out: AudioNode, now: number) => void) => {
    if (isEffectivelyMuted()) return;
    try {
      const pair = ensureContext();
      if (!pair) return;
      fn(pair.ctx, pair.out, pair.ctx.currentTime);
    } catch {
      // Never throw on Web Audio errors
    }
  };

  const playStep = (stepIndex: number) => {
    withAudio((ctx, out, now) => {
      // Warm bamboo / marimba tap ascending gently along pentatonic scale
      const safeIdx = Math.max(0, Math.floor(stepIndex));
      const baseHz = PENTATONIC_HZ[safeIdx % PENTATONIC_HZ.length]!;
      const octaveBoost = safeIdx >= PENTATONIC_HZ.length ? 1.122 : 1.0; // gentle upper lift on long walks
      const fundamental = Math.min(baseHz * 0.5 * octaveBoost, 660);

      scheduleTone(ctx, out, {
        type: 'triangle',
        freqStart: fundamental,
        freqEnd: fundamental * 0.985,
        startTime: now,
        attack: 0.004,
        decay: 0.085,
        peakGain: 0.2,
        filterType: 'lowpass',
        filterFreq: 1650,
      });
      // Woody 3rd-ish harmonic knock
      scheduleTone(ctx, out, {
        type: 'sine',
        freqStart: fundamental * 2.95,
        startTime: now,
        attack: 0.002,
        decay: 0.032,
        peakGain: 0.06,
      });
    });
  };

  const playRotatePrism = () => {
    withAudio((ctx, out, now) => {
      // Crisp highpass glass wind-chime shimmer + short brass base click
      scheduleFilteredNoise(ctx, out, {
        startTime: now,
        attack: 0.002,
        decay: 0.024,
        peakGain: 0.14,
        filterType: 'bandpass',
        freqStart: 2400,
        freqEnd: 1700,
        q: 2.8,
      });
      scheduleTone(ctx, out, {
        type: 'sine',
        freqStart: PENTATONIC_HZ[2], // E5
        startTime: now + 0.008,
        attack: 0.006,
        decay: 0.34,
        peakGain: 0.19,
        filterType: 'highpass',
        filterFreq: 520,
      });
      scheduleTone(ctx, out, {
        type: 'sine',
        freqStart: PENTATONIC_HZ[5] * 1.5, // G6-ish glass overtone
        startTime: now + 0.012,
        attack: 0.004,
        decay: 0.24,
        peakGain: 0.085,
        filterType: 'highpass',
        filterFreq: 900,
      });
    });
  };

  const playRotateSplitter = () => {
    withAudio((ctx, out, now) => {
      // Brass base click + twin-tone crystal harmony (G5 + C6)
      scheduleFilteredNoise(ctx, out, {
        startTime: now,
        attack: 0.002,
        decay: 0.026,
        peakGain: 0.15,
        filterType: 'bandpass',
        freqStart: 2600,
        freqEnd: 1800,
        q: 3.0,
      });
      scheduleTone(ctx, out, {
        type: 'sine',
        freqStart: PENTATONIC_HZ[3], // G5
        startTime: now + 0.006,
        attack: 0.006,
        decay: 0.36,
        peakGain: 0.17,
        filterType: 'highpass',
        filterFreq: 600,
      });
      scheduleTone(ctx, out, {
        type: 'sine',
        freqStart: PENTATONIC_HZ[5], // C6
        startTime: now + 0.028,
        attack: 0.006,
        decay: 0.34,
        peakGain: 0.15,
        filterType: 'highpass',
        filterFreq: 750,
      });
    });
  };

  const playPushBlock = (hasDrop: boolean, isMirror = false) => {
    withAudio((ctx, out, now) => {
      // Heavy stone sliding scrape (low bandpass noise + subtle stone body)
      scheduleFilteredNoise(ctx, out, {
        startTime: now,
        attack: 0.016,
        decay: 0.18,
        peakGain: isMirror ? 0.26 : 0.32,
        filterType: 'bandpass',
        freqStart: isMirror ? 340 : 260,
        freqEnd: isMirror ? 185 : 145,
        q: 1.6,
      });
      scheduleTone(ctx, out, {
        type: 'triangle',
        freqStart: isMirror ? 156 : 132,
        freqEnd: isMirror ? 104 : 88,
        startTime: now,
        attack: 0.012,
        decay: 0.15,
        peakGain: isMirror ? 0.14 : 0.18,
        filterType: 'lowpass',
        filterFreq: 360,
      });

      if (isMirror) {
        // Subtle crisp jade/glazed-crystal shimmer overtone distinguishing Mirror Block from inkstone
        scheduleTone(ctx, out, {
          type: 'sine',
          freqStart: PENTATONIC_HZ[4], // A5 jade resonance
          startTime: now + 0.01,
          attack: 0.008,
          decay: 0.19,
          peakGain: 0.068,
          filterType: 'highpass',
          filterFreq: 720,
        });
        scheduleTone(ctx, out, {
          type: 'sine',
          freqStart: PENTATONIC_HZ[5] * 1.5, // G6 delicate glass sparkle
          startTime: now + 0.018,
          attack: 0.006,
          decay: 0.14,
          peakGain: 0.042,
          filterType: 'highpass',
          filterFreq: 1100,
        });
      }

      if (hasDrop) {
        // Delayed deep heavy stone impact thud on landing
        const landAt = now + 0.17;
        scheduleTone(ctx, out, {
          type: 'sine',
          freqStart: 118,
          freqEnd: 44,
          startTime: landAt,
          attack: 0.005,
          decay: 0.22,
          peakGain: 0.38,
        });
        scheduleFilteredNoise(ctx, out, {
          startTime: landAt,
          attack: 0.004,
          decay: 0.12,
          peakGain: 0.28,
          filterType: 'lowpass',
          freqStart: 240,
          freqEnd: 95,
        });
        if (isMirror) {
          scheduleTone(ctx, out, {
            type: 'sine',
            freqStart: PENTATONIC_HZ[5], // C6 brief jade landing chime
            startTime: landAt + 0.006,
            attack: 0.004,
            decay: 0.16,
            peakGain: 0.055,
            filterType: 'highpass',
            filterFreq: 800,
          });
        }
      }
    });
  };

  const playBridgeChange = (kind: 'light' | 'shadow', active: boolean) => {
    withAudio((ctx, out, now) => {
      if (!active) {
        // Soft decaying airy sigh on dissolve
        scheduleFilteredNoise(ctx, out, {
          startTime: now + 0.02,
          attack: 0.02,
          decay: 0.2,
          peakGain: 0.12,
          filterType: 'bandpass',
          freqStart: kind === 'light' ? 1400 : 720,
          freqEnd: kind === 'light' ? 620 : 310,
          q: 2.0,
        });
        scheduleTone(ctx, out, {
          type: 'sine',
          freqStart: kind === 'light' ? PENTATONIC_HZ[2] : PENTATONIC_HZ[0] * 0.5,
          freqEnd: kind === 'light' ? PENTATONIC_HZ[0] : PENTATONIC_HZ[0] * 0.42,
          startTime: now + 0.02,
          attack: 0.01,
          decay: 0.18,
          peakGain: 0.08,
        });
        return;
      }

      if (kind === 'light') {
        // Bright ascending harmonic bloom for materialized LightBridge
        scheduleTone(ctx, out, {
          type: 'sine',
          freqStart: PENTATONIC_HZ[3], // G5
          startTime: now + 0.025,
          attack: 0.015,
          decay: 0.3,
          peakGain: 0.14,
        });
        scheduleTone(ctx, out, {
          type: 'sine',
          freqStart: PENTATONIC_HZ[5], // C6
          startTime: now + 0.065,
          attack: 0.015,
          decay: 0.38,
          peakGain: 0.15,
        });
      } else {
        // Warm deep bronze singing-bowl resonance for materialized ShadowBridge
        const bowlBase = PENTATONIC_HZ[0] * 0.5; // C4 (261.63 Hz)
        scheduleTone(ctx, out, {
          type: 'sine',
          freqStart: bowlBase,
          startTime: now + 0.02,
          attack: 0.022,
          decay: 0.52,
          peakGain: 0.2,
        });
        scheduleTone(ctx, out, {
          type: 'sine',
          freqStart: bowlBase + 2.2, // gentle bronze shimmer beat
          startTime: now + 0.02,
          attack: 0.025,
          decay: 0.46,
          peakGain: 0.11,
        });
        scheduleTone(ctx, out, {
          type: 'triangle',
          freqStart: PENTATONIC_HZ[3] * 0.5, // G4 warm overtone
          startTime: now + 0.03,
          attack: 0.02,
          decay: 0.36,
          peakGain: 0.08,
          filterType: 'lowpass',
          filterFreq: 900,
        });
      }
    });
  };

  const playLiftMove = (raised: boolean) => {
    withAudio((ctx, out, now) => {
      // Soft stone-pillar resonant upward/downward glide
      const fromHz = raised ? 220 : 392;
      const toHz = raised ? 392 : 220;
      scheduleTone(ctx, out, {
        type: 'triangle',
        freqStart: fromHz,
        freqEnd: toHz,
        startTime: now + 0.015,
        attack: 0.025,
        decay: 0.3,
        peakGain: 0.17,
        filterType: 'lowpass',
        filterFreq: 860,
      });
      scheduleTone(ctx, out, {
        type: 'sine',
        freqStart: fromHz * 1.5,
        freqEnd: toHz * 1.5,
        startTime: now + 0.02,
        attack: 0.03,
        decay: 0.26,
        peakGain: 0.08,
      });
    });
  };

  const playPreview = () => {
    withAudio((ctx, out, now) => {
      // Ultra-soft crystal shimmer cue for long-press optical preview
      scheduleTone(ctx, out, {
        type: 'sine',
        freqStart: PENTATONIC_HZ[4], // A5
        startTime: now,
        attack: 0.016,
        decay: 0.19,
        peakGain: 0.075,
        filterType: 'highpass',
        filterFreq: 680,
      });
      scheduleTone(ctx, out, {
        type: 'sine',
        freqStart: PENTATONIC_HZ[5] * 1.25, // E6 soft harmonic
        startTime: now + 0.014,
        attack: 0.014,
        decay: 0.16,
        peakGain: 0.042,
        filterType: 'highpass',
        filterFreq: 1000,
      });
    });
  };

  const playUndo = () => {
    withAudio((ctx, out, now) => {
      // Crisp, gentle descending 2-note pentatonic rewind pluck (G5 -> D5)
      scheduleTone(ctx, out, {
        type: 'sine',
        freqStart: PENTATONIC_HZ[3], // G5
        startTime: now,
        attack: 0.005,
        decay: 0.095,
        peakGain: 0.11,
      });
      scheduleTone(ctx, out, {
        type: 'triangle',
        freqStart: PENTATONIC_HZ[1], // D5
        startTime: now + 0.052,
        attack: 0.006,
        decay: 0.135,
        peakGain: 0.125,
        filterType: 'lowpass',
        filterFreq: 1200,
      });
    });
  };

  const playReject = () => {
    withAudio((ctx, out, now) => {
      // Short low soft double-tone rollback cue
      scheduleTone(ctx, out, {
        type: 'triangle',
        freqStart: 246.94,
        startTime: now,
        attack: 0.005,
        decay: 0.075,
        peakGain: 0.16,
        filterType: 'lowpass',
        filterFreq: 680,
      });
      scheduleTone(ctx, out, {
        type: 'triangle',
        freqStart: 196.0,
        startTime: now + 0.085,
        attack: 0.005,
        decay: 0.11,
        peakGain: 0.16,
        filterType: 'lowpass',
        filterFreq: 620,
      });
    });
  };

  const playWin = () => {
    withAudio((ctx, out, now) => {
      // Soothing pentatonic wind-chime arpeggio (C5 -> D5 -> E5 -> G5 -> A5 -> C6)
      PENTATONIC_HZ.forEach((hz, i) => {
        const onset = now + i * 0.092;
        const isTop = i === PENTATONIC_HZ.length - 1;
        scheduleTone(ctx, out, {
          type: 'sine',
          freqStart: hz,
          startTime: onset,
          attack: 0.014,
          decay: isTop ? 1.15 : 0.72,
          peakGain: isTop ? 0.2 : 0.15,
        });
        scheduleTone(ctx, out, {
          type: 'triangle',
          freqStart: hz * 2,
          startTime: onset + 0.008,
          attack: 0.01,
          decay: isTop ? 0.65 : 0.32,
          peakGain: 0.055,
          filterType: 'highpass',
          filterFreq: 1100,
        });
      });
    });
  };

  const playFinaleWin = () => {
    withAudio((ctx, out, now) => {
      // Deep temple bronze singing-bowl foundation (C3 + subtle detune shimmer + G3 + C4)
      const bowlC3 = PENTATONIC_HZ[0] * 0.25; // ~130.81 Hz
      scheduleTone(ctx, out, {
        type: 'sine',
        freqStart: bowlC3,
        startTime: now,
        attack: 0.04,
        decay: 3.1,
        peakGain: 0.24,
      });
      scheduleTone(ctx, out, {
        type: 'sine',
        freqStart: bowlC3 + 1.35, // warm meditative bronze beat
        startTime: now,
        attack: 0.045,
        decay: 2.85,
        peakGain: 0.14,
      });
      scheduleTone(ctx, out, {
        type: 'triangle',
        freqStart: bowlC3 * 1.5, // G3
        startTime: now + 0.025,
        attack: 0.04,
        decay: 2.4,
        peakGain: 0.1,
        filterType: 'lowpass',
        filterFreq: 720,
      });
      scheduleTone(ctx, out, {
        type: 'sine',
        freqStart: bowlC3 * 2, // C4
        startTime: now + 0.04,
        attack: 0.03,
        decay: 2.2,
        peakGain: 0.11,
      });

      // Extended ascending 9-note pentatonic wind-chime cascade (C5 -> G6)
      const finaleNotes = [
        ...PENTATONIC_HZ,
        PENTATONIC_HZ[1] * 2, // D6
        PENTATONIC_HZ[2] * 2, // E6
        PENTATONIC_HZ[3] * 2, // G6
      ];
      finaleNotes.forEach((hz, i) => {
        const onset = now + 0.08 + i * 0.115;
        const isTop = i === finaleNotes.length - 1;
        scheduleTone(ctx, out, {
          type: 'sine',
          freqStart: hz,
          startTime: onset,
          attack: 0.018,
          decay: isTop ? 1.85 : 0.95,
          peakGain: isTop ? 0.18 : 0.135,
        });
        scheduleTone(ctx, out, {
          type: 'triangle',
          freqStart: Math.min(hz * 2, 4200),
          startTime: onset + 0.01,
          attack: 0.012,
          decay: isTop ? 0.95 : 0.42,
          peakGain: 0.048,
          filterType: 'highpass',
          filterFreq: 1200,
        });
      });

      // Dawn culmination harmonic bloom (C5 + G5 + C6) synced near 1.2s
      const bloomAt = now + 1.18;
      for (const hz of [PENTATONIC_HZ[0], PENTATONIC_HZ[3], PENTATONIC_HZ[5]]) {
        scheduleTone(ctx, out, {
          type: 'sine',
          freqStart: hz,
          startTime: bloomAt,
          attack: 0.09,
          decay: 1.75,
          peakGain: 0.1,
        });
      }
    });
  };

  const setMuted = (nextMuted: boolean) => {
    if (checkTestMode()) {
      // In ?testMode=1 skip localStorage writes and stay muted
      notify();
      return;
    }
    if (muted === nextMuted) return;
    muted = nextMuted;
    if (persistMute) {
      writeStoredMute(getWin(), false, muted);
    }
    if (!muted) {
      unlockAudio();
    }
    notify();
  };

  const toggleMuted = (): boolean => {
    const next = !isEffectivelyMuted();
    setMuted(next);
    return isEffectivelyMuted();
  };

  const setTestModeOverride = (enabled: boolean | null) => {
    testModeOverride = enabled;
    ctxMgr.setTestModeOverride(enabled);
    notify();
  };

  const subscribeMute = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const installUnlockListeners = () => {
    const win = getWin();
    if (!win || typeof win.addEventListener !== 'function') {
      return () => {};
    }
    const onGesture = () => {
      unlockAudio();
    };
    const opts: AddEventListenerOptions = { capture: true, passive: true };
    win.addEventListener('pointerdown', onGesture, opts);
    win.addEventListener('touchstart', onGesture, opts);
    win.addEventListener('keydown', onGesture, opts);
    return () => {
      win.removeEventListener('pointerdown', onGesture, opts);
      win.removeEventListener('touchstart', onGesture, opts);
      win.removeEventListener('keydown', onGesture, opts);
    };
  };

  return {
    isMuted: isEffectivelyMuted,
    setMuted,
    toggleMuted,
    setTestModeOverride,
    subscribeMute,
    unlockAudio,
    installUnlockListeners,
    playStep,
    playRotatePrism,
    playRotateSplitter,
    playPushBlock,
    playBridgeChange,
    playLiftMove,
    playPreview,
    playUndo,
    playReject,
    playWin,
    playFinaleWin,
  };
}

export const audioSynth = createPentatonicSynth({
  sharedContext: sharedAudioContext,
  persistMute: false,
});

export const isAudioMuted = () => audioSynth.isMuted();
export const setAudioMuted = (muted: boolean) => audioSynth.setMuted(muted);
export const toggleAudioMuted = () => audioSynth.toggleMuted();
export const setAudioTestMode = (enabled: boolean | null) => audioSynth.setTestModeOverride(enabled);
export const subscribeAudioMute = (listener: () => void) => audioSynth.subscribeMute(listener);
export const unlockAudio = () => audioSynth.unlockAudio();
export const installAudioUnlockListeners = () => audioSynth.installUnlockListeners();
export const playStep = (stepIndex: number) => audioSynth.playStep(stepIndex);
export const playRotatePrism = () => audioSynth.playRotatePrism();
export const playRotateSplitter = () => audioSynth.playRotateSplitter();
export const playPushBlock = (hasDrop: boolean, isMirror = false) =>
  audioSynth.playPushBlock(hasDrop, isMirror);
export const playBridgeChange = (kind: 'light' | 'shadow', active: boolean) =>
  audioSynth.playBridgeChange(kind, active);
export const playLiftMove = (raised: boolean) => audioSynth.playLiftMove(raised);
export const playPreview = () => audioSynth.playPreview();
export const playUndo = () => audioSynth.playUndo();
export const playReject = () => audioSynth.playReject();
export const playWin = () => audioSynth.playWin();
export const playFinaleWin = () => audioSynth.playFinaleWin();
