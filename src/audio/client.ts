import type { ThemeId } from '../scene/themes';
import type { BgmController } from './bgm';
import { defaultIsAudioTestMode, sharedAudioContext } from './context';
import type { PentatonicSynth } from './synth';

export const MUTE_STORAGE_KEY = 'helio-terrarium:muted';
export const BGM_ENABLED_STORAGE_KEY = 'helio-terrarium:bgm-enabled';
export const SFX_ENABLED_STORAGE_KEY = 'helio-terrarium:sfx-enabled';

export type AudioMode = 'all' | 'sfx-only' | 'muted' | 'bgm-only';

export interface AudioModeMeta {
  shortLabel: string;
  toastText: string;
  ariaLabel: string;
  title: string;
}

export const AUDIO_MODE_META: Readonly<Record<AudioMode, AudioModeMeta>> = {
  all: {
    shortLabel: '乐音',
    toastText: '音乐与音效 · 全开',
    ariaLabel: '音频：全开（音乐与音效），点击切换为仅音效',
    title: '全开（音乐+音效）',
  },
  'sfx-only': {
    shortLabel: '仅音效',
    toastText: '仅音效 · 已关音乐',
    ariaLabel: '音频：仅音效（已关音乐），点击切换为全静音',
    title: '仅音效（已关音乐）',
  },
  'bgm-only': {
    shortLabel: '仅音乐',
    toastText: '仅音乐 · 已关音效',
    ariaLabel: '音频：仅音乐（已关音效），点击切换为全静音',
    title: '仅音乐（已关音效）',
  },
  muted: {
    shortLabel: '静音',
    toastText: '已全部静音',
    ariaLabel: '音频：全静音，点击开启音乐与音效',
    title: '全静音',
  },
};

export interface AudioPrefs {
  bgmEnabled: boolean;
  sfxEnabled: boolean;
}

export interface AudioSnapshot extends AudioPrefs {
  mode: AudioMode;
  isMuted: boolean;
}

export function getAudioMode(bgmEnabled: boolean, sfxEnabled: boolean): AudioMode {
  if (bgmEnabled && sfxEnabled) return 'all';
  if (!bgmEnabled && sfxEnabled) return 'sfx-only';
  if (bgmEnabled && !sfxEnabled) return 'bgm-only';
  return 'muted';
}

/**
 * 3-state cycle for the quick header / cover audio toggle:
 * all (BGM+SFX) -> sfx-only (SFX only, BGM off) -> muted (all silent) -> all
 */
export function getNextCycledAudioPrefs(
  bgmEnabled: boolean,
  sfxEnabled: boolean,
): AudioPrefs {
  const mode = getAudioMode(bgmEnabled, sfxEnabled);
  if (mode === 'all') {
    return { bgmEnabled: false, sfxEnabled: true };
  }
  if (mode === 'sfx-only' || mode === 'bgm-only') {
    return { bgmEnabled: false, sfxEnabled: false };
  }
  return { bgmEnabled: true, sfxEnabled: true };
}

function parseStoredBool(raw: string | null): boolean | null {
  if (raw === null) return null;
  if (raw === 'false' || raw === '0') return false;
  if (raw === 'true' || raw === '1') return true;
  return null;
}

/**
 * Reads independent BGM/SFX flags with backward compatibility for legacy
 * `helio-terrarium:muted` ('1' or 'true'). Skips storage entirely in ?testMode=1.
 */
export function readStoredAudioPrefs(
  storage?: Pick<Storage, 'getItem'>,
  testMode = false,
): AudioPrefs {
  if (testMode) {
    return { bgmEnabled: false, sfxEnabled: false };
  }
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return { bgmEnabled: true, sfxEnabled: true };

    const rawBgm = parseStoredBool(store.getItem(BGM_ENABLED_STORAGE_KEY));
    const rawSfx = parseStoredBool(store.getItem(SFX_ENABLED_STORAGE_KEY));

    if (rawBgm !== null && rawSfx !== null) {
      return { bgmEnabled: rawBgm, sfxEnabled: rawSfx };
    }

    const legacyRaw = store.getItem(MUTE_STORAGE_KEY);
    const legacyMuted = legacyRaw === '1' || legacyRaw === 'true';
    const fallbackEnabled = !legacyMuted;

    return {
      bgmEnabled: rawBgm ?? fallbackEnabled,
      sfxEnabled: rawSfx ?? fallbackEnabled,
    };
  } catch {
    return { bgmEnabled: true, sfxEnabled: true };
  }
}

export function writeStoredAudioPrefs(
  prefs: AudioPrefs,
  storage?: Pick<Storage, 'setItem'>,
  testMode = false,
): void {
  if (testMode) return;
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return;
    store.setItem(BGM_ENABLED_STORAGE_KEY, prefs.bgmEnabled ? 'true' : 'false');
    store.setItem(SFX_ENABLED_STORAGE_KEY, prefs.sfxEnabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

let testModeOverride: boolean | null = null;
const listeners = new Set<() => void>();
let synthInstance: PentatonicSynth | null = null;
let synthPromise: Promise<PentatonicSynth> | null = null;
let bgmInstance: BgmController | null = null;
let bgmPromise: Promise<BgmController> | null = null;
let bgmLifecycleCleanup: (() => void) | null = null;
let lifecycleInstalled = false;

let desiredLevelId = 'level01';
let desiredTheme: ThemeId = 'day';

function isTestMode(): boolean {
  if (testModeOverride !== null) return testModeOverride;
  if (typeof window === 'undefined') return false;
  return defaultIsAudioTestMode(window);
}

const initialPrefs = readStoredAudioPrefs(undefined, isTestMode());
let bgmEnabledPref = isTestMode() ? true : initialPrefs.bgmEnabled;
let sfxEnabledPref = isTestMode() ? true : initialPrefs.sfxEnabled;

function computeSnapshot(): AudioSnapshot {
  const effectiveBgm = !isTestMode() && bgmEnabledPref;
  const effectiveSfx = !isTestMode() && sfxEnabledPref;
  return {
    bgmEnabled: effectiveBgm,
    sfxEnabled: effectiveSfx,
    mode: getAudioMode(effectiveBgm, effectiveSfx),
    isMuted: !effectiveBgm && !effectiveSfx,
  };
}

let cachedSnapshot: AudioSnapshot = computeSnapshot();

function refreshSnapshot(): void {
  const next = computeSnapshot();
  if (
    next.bgmEnabled !== cachedSnapshot.bgmEnabled ||
    next.sfxEnabled !== cachedSnapshot.sfxEnabled ||
    next.mode !== cachedSnapshot.mode ||
    next.isMuted !== cachedSnapshot.isMuted
  ) {
    cachedSnapshot = next;
  }
}

function notify(): void {
  refreshSnapshot();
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
      if (!isTestMode()) s.setMuted(!sfxEnabledPref);
      synthInstance = s;
      return s;
    });
  }
  return synthPromise;
}

function ensureBgm(): Promise<BgmController> {
  if (bgmInstance) return Promise.resolve(bgmInstance);
  if (!bgmPromise) {
    bgmPromise = import('./bgm').then((mod) => {
      const b = mod.bgmController;
      b.setTestModeOverride(testModeOverride);
      b.setTheme(desiredTheme);
      b.setLevel(desiredLevelId);
      b.setEnabled(!isTestMode() && bgmEnabledPref);
      if (lifecycleInstalled && !isTestMode()) {
        bgmLifecycleCleanup = b.installLifecycleListeners();
      }
      if (sharedAudioContext.isUnlocked() && !isTestMode() && bgmEnabledPref) {
        b.onAudioUnlocked();
      }
      bgmInstance = b;
      return b;
    });
  }
  return bgmPromise;
}

export function getAudioSnapshot(): AudioSnapshot {
  refreshSnapshot();
  return cachedSnapshot;
}

export function isBgmEnabled(): boolean {
  return !isTestMode() && bgmEnabledPref;
}

export function isSfxEnabled(): boolean {
  return !isTestMode() && sfxEnabledPref;
}

export function isAudioMuted(): boolean {
  return !isBgmEnabled() && !isSfxEnabled();
}

export function setBgmEnabled(next: boolean): void {
  if (isTestMode()) return;
  const normalized = Boolean(next);
  if (bgmEnabledPref === normalized) return;
  bgmEnabledPref = normalized;
  writeStoredAudioPrefs({ bgmEnabled: bgmEnabledPref, sfxEnabled: sfxEnabledPref }, undefined, false);

  if (normalized) {
    sharedAudioContext.unlock();
    void ensureBgm().then((b) => {
      b.setLevel(desiredLevelId);
      b.setTheme(desiredTheme);
      b.setEnabled(true);
      b.onAudioUnlocked();
    });
  } else {
    bgmInstance?.setEnabled(false);
  }
  notify();
}

export function setSfxEnabled(next: boolean): void {
  if (isTestMode()) return;
  const normalized = Boolean(next);
  if (sfxEnabledPref === normalized) return;
  sfxEnabledPref = normalized;
  writeStoredAudioPrefs({ bgmEnabled: bgmEnabledPref, sfxEnabled: sfxEnabledPref }, undefined, false);

  if (normalized) {
    sharedAudioContext.unlock();
  }
  synthInstance?.setMuted(!normalized);
  notify();
}

export function cycleAudioMode(): AudioMode {
  if (isTestMode()) return 'muted';
  const next = getNextCycledAudioPrefs(bgmEnabledPref, sfxEnabledPref);
  const bgmChanged = bgmEnabledPref !== next.bgmEnabled;
  const sfxChanged = sfxEnabledPref !== next.sfxEnabled;
  bgmEnabledPref = next.bgmEnabled;
  sfxEnabledPref = next.sfxEnabled;

  if (bgmChanged || sfxChanged) {
    writeStoredAudioPrefs({ bgmEnabled: bgmEnabledPref, sfxEnabled: sfxEnabledPref }, undefined, false);
  }
  if (bgmEnabledPref || sfxEnabledPref) {
    sharedAudioContext.unlock();
  }
  synthInstance?.setMuted(!sfxEnabledPref);
  if (bgmEnabledPref) {
    void ensureBgm().then((b) => {
      b.setLevel(desiredLevelId);
      b.setTheme(desiredTheme);
      b.setEnabled(true);
      b.onAudioUnlocked();
    });
  } else {
    bgmInstance?.setEnabled(false);
  }
  notify();
  return getAudioSnapshot().mode;
}

export function setAudioMuted(next: boolean): void {
  if (isTestMode()) return;
  const muted = Boolean(next);
  const targetEnabled = !muted;
  bgmEnabledPref = targetEnabled;
  sfxEnabledPref = targetEnabled;
  writeStoredAudioPrefs({ bgmEnabled: bgmEnabledPref, sfxEnabled: sfxEnabledPref }, undefined, false);
  synthInstance?.setMuted(muted);
  if (targetEnabled) {
    sharedAudioContext.unlock();
    void ensureBgm().then((b) => {
      b.setEnabled(true);
      b.onAudioUnlocked();
    });
  } else {
    bgmInstance?.setEnabled(false);
  }
  notify();
}

export function toggleAudioMuted(): boolean {
  if (isTestMode()) return true;
  setAudioMuted(!isAudioMuted());
  return isAudioMuted();
}

export function setAudioTestMode(enabled: boolean | null): void {
  testModeOverride = enabled;
  sharedAudioContext.setTestModeOverride(enabled);
  synthInstance?.setTestModeOverride(enabled);
  bgmInstance?.setTestModeOverride(enabled);
  notify();
}

export function subscribeAudioState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const subscribeAudioMute = subscribeAudioState;

export function syncBgmContext(levelId: string, theme?: ThemeId): void {
  desiredLevelId = levelId;
  if (theme !== undefined) {
    desiredTheme = theme;
  }
  if (isTestMode()) return;

  if (bgmInstance) {
    if (theme !== undefined) bgmInstance.setTheme(theme);
    bgmInstance.setLevel(levelId);
    return;
  }

  if (bgmEnabledPref && sharedAudioContext.isUnlocked()) {
    void ensureBgm().then((b) => {
      if (theme !== undefined) b.setTheme(theme);
      b.setLevel(levelId);
    });
  }
}

export function syncBgmTheme(theme: ThemeId): void {
  desiredTheme = theme;
  if (isTestMode()) return;
  bgmInstance?.setTheme(theme);
}

export function unlockAudio(): boolean {
  if (isTestMode() || typeof window === 'undefined') return false;
  if (!bgmEnabledPref && !sfxEnabledPref) return false;

  const unlocked = sharedAudioContext.unlock();
  if (!unlocked) return false;

  if (sfxEnabledPref && synthInstance) {
    synthInstance.unlockAudio();
  }
  if (bgmEnabledPref) {
    void ensureBgm().then((b) => {
      b.setTheme(desiredTheme);
      b.setLevel(desiredLevelId);
      b.setEnabled(true);
      b.onAudioUnlocked();
    });
  }
  return true;
}

export function installAudioUnlockListeners(): () => void {
  if (typeof window === 'undefined' || isTestMode()) return () => {};
  lifecycleInstalled = true;
  if (bgmInstance) {
    bgmLifecycleCleanup = bgmInstance.installLifecycleListeners();
  }

  let removed = false;
  const onGesture = () => {
    if (isTestMode() || (!bgmEnabledPref && !sfxEnabledPref)) return;
    if (unlockAudio() && !removed) {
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
    lifecycleInstalled = false;
    bgmLifecycleCleanup?.();
    bgmLifecycleCleanup = null;
    if (removed) return;
    removed = true;
    window.removeEventListener('pointerdown', onGesture, true);
    window.removeEventListener('touchstart', onGesture, true);
    window.removeEventListener('keydown', onGesture, true);
  };
}

function invokeSfx(fn: (s: PentatonicSynth) => void): void {
  if (!isSfxEnabled()) return;
  if (synthInstance) {
    fn(synthInstance);
  } else {
    void ensureSynth().then((s) => {
      if (isSfxEnabled()) fn(s);
    });
  }
}

export const playStep = (stepIndex: number): void => invokeSfx((s) => s.playStep(stepIndex));
export const playRotatePrism = (): void => invokeSfx((s) => s.playRotatePrism());
export const playRotateSplitter = (): void => invokeSfx((s) => s.playRotateSplitter());
export const playPushBlock = (hasDrop: boolean, isMirror = false): void =>
  invokeSfx((s) => s.playPushBlock(hasDrop, isMirror));
export const playBridgeChange = (kind: 'light' | 'shadow', active: boolean): void =>
  invokeSfx((s) => s.playBridgeChange(kind, active));
export const playLiftMove = (raised: boolean): void => invokeSfx((s) => s.playLiftMove(raised));
export const playPreview = (): void => invokeSfx((s) => s.playPreview());
export const playUndo = (): void => invokeSfx((s) => s.playUndo());
export const playReject = (): void => invokeSfx((s) => s.playReject());
export const playWin = (): void => invokeSfx((s) => s.playWin());
export const playFinaleWin = (): void => invokeSfx((s) => s.playFinaleWin());
