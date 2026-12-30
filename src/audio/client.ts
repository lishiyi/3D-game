import type { PentatonicSynth } from './synth';

export const MUTE_STORAGE_KEY = 'helio-terrarium:muted';

let testModeOverride: boolean | null = null;
const listeners = new Set<() => void>();
let synthInstance: PentatonicSynth | null = null;
let synthPromise: Promise<PentatonicSynth> | null = null;

function isTestMode(): boolean {
  if (testModeOverride !== null) return testModeOverride;
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('testMode') === '1';
  } catch {
    return false;
  }
}

function readStoredMute(): boolean {
  if (isTestMode() || typeof window === 'undefined') return false;
  try {
    return window.localStorage?.getItem(MUTE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeStoredMute(next: boolean): void {
  if (isTestMode() || typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem(MUTE_STORAGE_KEY, next ? 'true' : 'false');
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

let muted = readStoredMute();

function notify(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  }
}

function ensureSynth(): Promise<PentatonicSynth> {
  if (synthInstance) return Promise.resolve(synthInstance);
  if (!synthPromise) {
    synthPromise = import('./synth').then((mod) => {
      const s = mod.audioSynth;
      s.setTestModeOverride(testModeOverride);
      if (!isTestMode()) s.setMuted(muted);
      synthInstance = s;
      return s;
    });
  }
  return synthPromise;
}

export function isAudioMuted(): boolean {
  return isTestMode() || muted;
}

export function setAudioMuted(next: boolean): void {
  if (isTestMode()) return;
  const normalized = Boolean(next);
  if (muted === normalized) return;
  muted = normalized;
  writeStoredMute(normalized);
  synthInstance?.setMuted(normalized);
  notify();
}

export function toggleAudioMuted(): boolean {
  if (isTestMode()) return true;
  setAudioMuted(!muted);
  return isAudioMuted();
}

export function setAudioTestMode(enabled: boolean | null): void {
  testModeOverride = enabled;
  synthInstance?.setTestModeOverride(enabled);
  notify();
}

export function subscribeAudioMute(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function unlockAudio(): boolean {
  if (isAudioMuted() || typeof window === 'undefined') return false;
  if (synthInstance) return synthInstance.unlockAudio();
  void ensureSynth().then((s) => s.unlockAudio());
  return true;
}

export function installAudioUnlockListeners(): () => void {
  if (typeof window === 'undefined') return () => {};
  let removed = false;
  const onGesture = () => {
    if (isAudioMuted()) return;
    unlockAudio();
    if (!removed) {
      removed = true;
      window.removeEventListener('pointerdown', onGesture, true);
      window.removeEventListener('touchstart', onGesture, true);
      window.removeEventListener('keydown', onGesture, true);
    }
  };
  window.addEventListener('pointerdown', onGesture, { capture: true, passive: true });
  window.addEventListener('touchstart', onGesture, { capture: true, passive: true });
  window.addEventListener('keydown', onGesture, { capture: true, passive: true });
  return () => {
    if (removed) return;
    removed = true;
    window.removeEventListener('pointerdown', onGesture, true);
    window.removeEventListener('touchstart', onGesture, true);
    window.removeEventListener('keydown', onGesture, true);
  };
}

function invoke(fn: (s: PentatonicSynth) => void): void {
  if (isAudioMuted()) return;
  if (synthInstance) {
    fn(synthInstance);
  } else {
    void ensureSynth().then(fn);
  }
}

export const playStep = (stepIndex: number): void => invoke((s) => s.playStep(stepIndex));
export const playRotatePrism = (): void => invoke((s) => s.playRotatePrism());
export const playRotateSplitter = (): void => invoke((s) => s.playRotateSplitter());
export const playPushBlock = (hasDrop: boolean, isMirror = false): void =>
  invoke((s) => s.playPushBlock(hasDrop, isMirror));
export const playBridgeChange = (kind: 'light' | 'shadow', active: boolean): void =>
  invoke((s) => s.playBridgeChange(kind, active));
export const playLiftMove = (raised: boolean): void => invoke((s) => s.playLiftMove(raised));
export const playPreview = (): void => invoke((s) => s.playPreview());
export const playReject = (): void => invoke((s) => s.playReject());
export const playWin = (): void => invoke((s) => s.playWin());
export const playFinaleWin = (): void => invoke((s) => s.playFinaleWin());
