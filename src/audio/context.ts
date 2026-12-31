/**
 * Shared singleton Web Audio API AudioContext manager for Helio-Terrarium.
 * Ensures pentatonic SFX and instrumental BGM share one AudioContext, unlocks
 * synchronously inside iOS Safari user gestures, and stays a strict no-op in ?testMode=1.
 */

type WebkitWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

export interface AudioContextEnv {
  getWindow?: () => (Window & typeof globalThis) | undefined;
  isTestMode?: () => boolean;
}

export function defaultIsAudioTestMode(
  win: (Window & typeof globalThis) | undefined,
): boolean {
  if (!win) return false;
  try {
    return new URLSearchParams(win.location.search).get('testMode') === '1';
  } catch {
    return false;
  }
}

export interface SharedAudioContextManager {
  isTestMode: () => boolean;
  setTestModeOverride: (enabled: boolean | null) => void;
  getContext: () => AudioContext | null;
  ensureContext: () => AudioContext | null;
  unlock: () => boolean;
  isUnlocked: () => boolean;
  suspend: () => Promise<void>;
  resume: () => Promise<void>;
  subscribeUnlock: (listener: () => void) => () => void;
}

export function createSharedAudioContextManager(
  env: AudioContextEnv = {},
): SharedAudioContextManager {
  const getWin = () =>
    env.getWindow ? env.getWindow() : typeof window !== 'undefined' ? window : undefined;

  let testModeOverride: boolean | null = null;
  let audioCtx: AudioContext | null = null;
  let didSilentPrime = false;
  let unlocked = false;
  const unlockListeners = new Set<() => void>();

  const isTestMode = (): boolean => {
    if (testModeOverride !== null) return testModeOverride;
    if (env.isTestMode) return env.isTestMode();
    return defaultIsAudioTestMode(getWin());
  };

  const getAudioContextCtor = (): typeof AudioContext | null => {
    const win = getWin();
    if (!win) return null;
    const ctor = win.AudioContext ?? (win as WebkitWindow).webkitAudioContext;
    return typeof ctor === 'function' ? ctor : null;
  };

  const ensureContext = (): AudioContext | null => {
    if (isTestMode()) return null;
    try {
      if (!audioCtx) {
        const Ctor = getAudioContextCtor();
        if (!Ctor) return null;
        audioCtx = new Ctor();
      }
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        const res = audioCtx.resume();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      }
      return audioCtx;
    } catch {
      return null;
    }
  };

  const notifyUnlock = () => {
    for (const fn of unlockListeners) {
      try {
        fn();
      } catch {
        // Ignore subscriber errors
      }
    }
  };

  const unlock = (): boolean => {
    if (isTestMode()) return false;
    try {
      const ctx = ensureContext();
      if (!ctx) return false;
      if (!didSilentPrime && typeof ctx.createBuffer === 'function') {
        didSilentPrime = true;
        const silent = ctx.createBuffer(1, 1, ctx.sampleRate || 22050);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(ctx.destination);
        src.start(0);
      }
      const firstUnlock = !unlocked;
      unlocked = true;
      if (firstUnlock) {
        notifyUnlock();
      }
      return true;
    } catch {
      return false;
    }
  };

  const suspend = async (): Promise<void> => {
    if (isTestMode() || !audioCtx) return;
    try {
      if (audioCtx.state === 'running' && typeof audioCtx.suspend === 'function') {
        await audioCtx.suspend();
      }
    } catch {
      // Ignore suspend errors
    }
  };

  const resume = async (): Promise<void> => {
    if (isTestMode() || !audioCtx) return;
    try {
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        await audioCtx.resume();
      }
    } catch {
      // Ignore resume errors
    }
  };

  const setTestModeOverride = (enabled: boolean | null) => {
    testModeOverride = enabled;
  };

  const subscribeUnlock = (listener: () => void) => {
    unlockListeners.add(listener);
    return () => {
      unlockListeners.delete(listener);
    };
  };

  return {
    isTestMode,
    setTestModeOverride,
    getContext: () => (isTestMode() ? null : audioCtx),
    ensureContext,
    unlock,
    isUnlocked: () => !isTestMode() && unlocked,
    suspend,
    resume,
    subscribeUnlock,
  };
}

export const sharedAudioContext = createSharedAudioContextManager();
