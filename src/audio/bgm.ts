/**
 * Three-movement minimalist Guqin / Shakuhachi Web Audio BGM engine.
 * - Signal chain: AudioBufferSourceNode (loop: true) -> BiquadFilterNode (lowpass)
 *   -> fadeGain -> masterBgmGain -> audioContext.destination.
 * - Reuses the shared AudioContext (never <audio> elements) for iOS Safari compatibility.
 * - Keeps at most 1 decoded AudioBuffer resident in memory (single-slot release on switch).
 * - Guards rapid cross-movement switches with monotonic requestId + AbortController.
 * - Smoothly modulates lowpass cutoff across Day / Dusk / Night themes and suspends when hidden.
 */

import type { ThemeId } from '../scene/themes';
import {
  createSharedAudioContextManager,
  sharedAudioContext,
  type SharedAudioContextManager,
} from './context';

export type BgmTrackId = 'guqin' | 'shakuhachi' | 'finale';

export const BGM_TRACK_URLS: Readonly<Record<BgmTrackId, string>> = {
  guqin: './audio/bgm-guqin.m4a',
  shakuhachi: './audio/bgm-shakuhachi.m4a',
  finale: './audio/bgm-finale.m4a',
};

/**
 * Restrained master BGM gain (~32% of SFX master gain 0.36) so ambient guqin/shakuhachi
 * frames the courtyard without overpowering chimes, stone pushes, or victory chords.
 */
export const MASTER_BGM_GAIN = 0.115;

/** Theme-linked lowpass filter cutoff frequencies (Hz). */
export const THEME_FILTER_HZ: Readonly<Record<ThemeId, number>> = {
  day: 16000,
  dusk: 4200,
  night: 2800,
};

export const BGM_FADE_OUT_SEC = 1.5;
export const BGM_CROSSFADE_PAUSE_MS = 350;
export const BGM_FADE_IN_SEC = 1.8;
export const BGM_STOP_FADE_SEC = 0.45;
export const BGM_VISIBILITY_FADE_SEC = 0.18;
export const BGM_RESUME_FADE_SEC = 0.65;
export const BGM_FILTER_TIME_CONSTANT = 0.25;

/**
 * Pure level-to-movement mapping:
 * - levelE* (e.g. levelEa / levelEb / levelEc) -> 'finale'
 * - level01–level18 (Chapters 1–3)             -> 'guqin'
 * - level19+        (Chapter 4+ main levels)   -> 'shakuhachi'
 */
export function getBgmTrackForLevel(levelId: string): BgmTrackId {
  const trimmed = levelId.trim();
  if (/^levelE[a-z0-9]*$/i.test(trimmed)) return 'finale';
  const match = /^level(\d+)[a-z]*$/i.exec(trimmed);
  if (!match) return 'guqin';
  const num = Number.parseInt(match[1]!, 10);
  if (!Number.isFinite(num) || num <= 18) return 'guqin';
  return 'shakuhachi';
}

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface BgmEngineEnv {
  contextManager?: SharedAudioContextManager;
  getWindow?: () => (Window & typeof globalThis) | undefined;
  getDocument?: () => Document | undefined;
  fetchImpl?: FetchLike;
  isTestMode?: () => boolean;
  setTimeoutImpl?: typeof globalThis.setTimeout;
  clearTimeoutImpl?: typeof globalThis.clearTimeout;
  nowMs?: () => number;
  fadeOutSec?: number;
  crossfadePauseMs?: number;
  fadeInSec?: number;
  stopFadeSec?: number;
}

export interface BgmController {
  setEnabled: (enabled: boolean) => void;
  isEnabled: () => boolean;
  setLevel: (levelId: string) => void;
  setTheme: (theme: ThemeId) => void;
  onAudioUnlocked: () => void;
  setTestModeOverride: (enabled: boolean | null) => void;
  installLifecycleListeners: () => () => void;
  getActiveTrack: () => BgmTrackId | null;
  getTargetTrack: () => BgmTrackId;
  getCurrentFilterHz: () => number;
  hasActiveBuffer: () => boolean;
  dispose: () => void;
}

function setParamSmooth(
  param: AudioParam,
  target: number,
  now: number,
  timeConstant: number,
): void {
  if (typeof param.setTargetAtTime === 'function') {
    param.setTargetAtTime(target, now, timeConstant);
  } else if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(target, now);
  } else {
    param.value = target;
  }
}

function rampGain(
  param: AudioParam,
  fromValue: number,
  toValue: number,
  now: number,
  durationSec: number,
): void {
  if (typeof param.cancelScheduledValues === 'function') {
    param.cancelScheduledValues(now);
  }
  if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(fromValue, now);
  } else {
    param.value = fromValue;
  }
  if (durationSec <= 0 || typeof param.linearRampToValueAtTime !== 'function') {
    if (typeof param.setValueAtTime === 'function') {
      param.setValueAtTime(toValue, now);
    } else {
      param.value = toValue;
    }
    return;
  }
  param.linearRampToValueAtTime(toValue, now + durationSec);
}

interface ActiveSlot {
  track: BgmTrackId;
  source: AudioBufferSourceNode;
  buffer: AudioBuffer | null;
  fadeInStartedAtMs: number;
  fadeInDurationMs: number;
}

export function createBgmController(env: BgmEngineEnv = {}): BgmController {
  const getWin = () =>
    env.getWindow ? env.getWindow() : typeof window !== 'undefined' ? window : undefined;
  const getDoc = () =>
    env.getDocument ? env.getDocument() : typeof document !== 'undefined' ? document : undefined;
  const scheduleTimer = env.setTimeoutImpl ?? globalThis.setTimeout.bind(globalThis);
  const cancelTimer = env.clearTimeoutImpl ?? globalThis.clearTimeout.bind(globalThis);
  const nowMs = env.nowMs ?? (() => Date.now());

  const fadeOutSec = env.fadeOutSec ?? BGM_FADE_OUT_SEC;
  const crossfadePauseMs = env.crossfadePauseMs ?? BGM_CROSSFADE_PAUSE_MS;
  const fadeInSec = env.fadeInSec ?? BGM_FADE_IN_SEC;
  const stopFadeSec = env.stopFadeSec ?? BGM_STOP_FADE_SEC;

  const ctxMgr =
    env.contextManager ??
    (env.getWindow || env.isTestMode
      ? createSharedAudioContextManager({
          getWindow: env.getWindow,
          isTestMode: env.isTestMode,
        })
      : sharedAudioContext);

  let enabled = true;
  let targetTrack: BgmTrackId = 'guqin';
  let currentTheme: ThemeId = 'day';
  let currentFilterHz: number = THEME_FILTER_HZ.day;
  let requestId = 0;
  let inFlightTrack: BgmTrackId | null = null;
  let abortController: AbortController | null = null;

  // Shared signal chain: source -> filterNode -> fadeGain -> masterBgmGain -> destination
  let filterNode: BiquadFilterNode | null = null;
  let fadeGainNode: GainNode | null = null;
  let masterBgmGain: GainNode | null = null;
  let boundCtx: AudioContext | null = null;

  // Single-slot memory residency: at most 1 decoded AudioBuffer referenced at a time.
  let activeSlot: ActiveSlot | null = null;
  let retiringSlot: ActiveSlot | null = null;
  let retireTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingStartTimer: ReturnType<typeof setTimeout> | null = null;
  let suspendTimer: ReturnType<typeof setTimeout> | null = null;
  let hiddenByLifecycle = false;
  let lifecycleCleanup: (() => void) | null = null;

  const isPageHidden = (): boolean => {
    if (hiddenByLifecycle) return true;
    const doc = getDoc();
    return Boolean(doc?.hidden);
  };

  const clearPendingStartTimer = () => {
    if (pendingStartTimer !== null) {
      cancelTimer(pendingStartTimer);
      pendingStartTimer = null;
    }
  };

  const clearRetireTimer = () => {
    if (retireTimer !== null) {
      cancelTimer(retireTimer);
      retireTimer = null;
    }
  };

  const clearSuspendTimer = () => {
    if (suspendTimer !== null) {
      cancelTimer(suspendTimer);
      suspendTimer = null;
    }
  };

  const abortInFlight = () => {
    inFlightTrack = null;
    if (abortController) {
      try {
        abortController.abort();
      } catch {
        // Ignore abort errors
      }
      abortController = null;
    }
  };

  const ensureGraph = (): {
    ctx: AudioContext;
    filter: BiquadFilterNode;
    fadeGain: GainNode;
    master: GainNode;
  } | null => {
    if (ctxMgr.isTestMode()) return null;
    const ctx = ctxMgr.ensureContext();
    if (!ctx) return null;

    if (boundCtx !== ctx || !filterNode || !fadeGainNode || !masterBgmGain) {
      if (
        typeof ctx.createBiquadFilter !== 'function' ||
        typeof ctx.createGain !== 'function'
      ) {
        return null;
      }
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      const targetHz = THEME_FILTER_HZ[currentTheme] ?? THEME_FILTER_HZ.day;
      currentFilterHz = targetHz;
      if (typeof filter.frequency.setValueAtTime === 'function') {
        filter.frequency.setValueAtTime(targetHz, ctx.currentTime);
      } else {
        filter.frequency.value = targetHz;
      }

      const fade = ctx.createGain();
      if (typeof fade.gain.setValueAtTime === 'function') {
        fade.gain.setValueAtTime(0, ctx.currentTime);
      } else {
        fade.gain.value = 0;
      }

      const master = ctx.createGain();
      const initialMaster = isPageHidden() ? 0 : MASTER_BGM_GAIN;
      if (typeof master.gain.setValueAtTime === 'function') {
        master.gain.setValueAtTime(initialMaster, ctx.currentTime);
      } else {
        master.gain.value = initialMaster;
      }

      // source (attached per track) -> filter -> fadeGain -> masterBgmGain -> destination
      filter.connect(fade);
      fade.connect(master);
      master.connect(ctx.destination);

      boundCtx = ctx;
      filterNode = filter;
      fadeGainNode = fade;
      masterBgmGain = master;
    }

    return { ctx, filter: filterNode, fadeGain: fadeGainNode, master: masterBgmGain };
  };

  const teardownSlotImmediately = (slot: ActiveSlot) => {
    try {
      slot.source.stop();
    } catch {
      // Already stopped
    }
    try {
      slot.source.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    try {
      slot.source.buffer = null;
    } catch {
      // Some Web Audio engines disallow reassigning buffer after start
    }
    slot.buffer = null;
  };

  const flushRetiringSlot = () => {
    clearRetireTimer();
    if (retiringSlot) {
      const slot = retiringSlot;
      retiringSlot = null;
      teardownSlotImmediately(slot);
    }
  };

  const estimateSlotGain = (slot: ActiveSlot): number => {
    if (slot.fadeInDurationMs <= 0) return 1;
    const elapsed = Math.max(0, nowMs() - slot.fadeInStartedAtMs);
    return Math.min(1, elapsed / slot.fadeInDurationMs);
  };

  const fadeOutAndReleaseActive = (durationSec: number): boolean => {
    flushRetiringSlot();
    const slot = activeSlot;
    if (!slot) return false;
    activeSlot = null;

    const ctx = ctxMgr.getContext();
    if (!ctx || !fadeGainNode || durationSec <= 0) {
      teardownSlotImmediately(slot);
      return true;
    }

    const fromVal = Math.max(0.0001, estimateSlotGain(slot));
    rampGain(fadeGainNode.gain, fromVal, 0, ctx.currentTime, durationSec);

    retiringSlot = slot;
    const delayMs = Math.ceil(durationSec * 1000);
    retireTimer = scheduleTimer(() => {
      retireTimer = null;
      if (retiringSlot === slot) {
        retiringSlot = null;
        teardownSlotImmediately(slot);
      }
    }, delayMs);
    return true;
  };

  const startSlotWithFadeIn = (
    track: BgmTrackId,
    buffer: AudioBuffer,
    myRequestId: number,
  ) => {
    if (myRequestId !== requestId) return;
    if (ctxMgr.isTestMode() || !enabled || isPageHidden()) return;
    const graph = ensureGraph();
    if (!graph) return;

    // Guarantee single-slot residency: stop, disconnect, and release any previous source/buffer
    flushRetiringSlot();
    if (activeSlot) {
      const prev = activeSlot;
      activeSlot = null;
      teardownSlotImmediately(prev);
    }

    const { ctx, filter, fadeGain } = graph;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    source.connect(filter);
    rampGain(fadeGain.gain, 0, 1, ctx.currentTime, fadeInSec);
    source.start(0);

    activeSlot = {
      track,
      source,
      buffer,
      fadeInStartedAtMs: nowMs(),
      fadeInDurationMs: fadeInSec * 1000,
    };
  };

  const resolveFetch = (): FetchLike | null => {
    if (env.fetchImpl) return env.fetchImpl;
    const win = getWin();
    if (win && typeof win.fetch === 'function') {
      return win.fetch.bind(win);
    }
    if (typeof globalThis.fetch === 'function') {
      return globalThis.fetch.bind(globalThis);
    }
    return null;
  };

  const transitionToTrack = (track: BgmTrackId) => {
    if (ctxMgr.isTestMode() || !enabled || !ctxMgr.isUnlocked() || isPageHidden()) {
      return;
    }

    // Same-movement continuity: keep flowing without refetching or restarting
    if (activeSlot?.track === track && inFlightTrack === null) {
      return;
    }
    if (inFlightTrack === track) {
      return;
    }

    const fetchFn = resolveFetch();
    const graph = ensureGraph();
    if (!fetchFn || !graph) return;

    // Cancel stale request and any pending delayed start
    requestId += 1;
    const myRequestId = requestId;
    clearPendingStartTimer();
    abortInFlight();

    const hadActive = fadeOutAndReleaseActive(fadeOutSec);
    const earliestStartAtMs = hadActive
      ? nowMs() + Math.round(fadeOutSec * 1000) + crossfadePauseMs
      : nowMs();

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    abortController = controller;
    inFlightTrack = track;

    const url = BGM_TRACK_URLS[track];
    void (async () => {
      try {
        const res = await fetchFn(url, controller ? { signal: controller.signal } : undefined);
        if (!res || !res.ok) {
          throw new Error(`BGM fetch failed: ${res?.status ?? 'unknown'}`);
        }
        const arrayBuffer = await res.arrayBuffer();
        if (myRequestId !== requestId) return;

        const ctx = ctxMgr.ensureContext();
        if (!ctx || typeof ctx.decodeAudioData !== 'function') return;
        const decoded = await ctx.decodeAudioData(arrayBuffer);
        if (myRequestId !== requestId) return;

        if (abortController === controller) {
          abortController = null;
        }
        if (inFlightTrack === track) {
          inFlightTrack = null;
        }

        if (ctxMgr.isTestMode() || !enabled || isPageHidden()) {
          return;
        }

        const waitMs = Math.max(0, earliestStartAtMs - nowMs());
        if (waitMs > 0) {
          pendingStartTimer = scheduleTimer(() => {
            pendingStartTimer = null;
            startSlotWithFadeIn(track, decoded, myRequestId);
          }, waitMs);
        } else {
          startSlotWithFadeIn(track, decoded, myRequestId);
        }
      } catch {
        // Offline / network failure / AbortError: fail silently without impacting SFX or gameplay
        if (abortController === controller) {
          abortController = null;
        }
        if (myRequestId === requestId && inFlightTrack === track) {
          inFlightTrack = null;
        }
      }
    })();
  };

  const setEnabled = (nextEnabled: boolean) => {
    const normalized = Boolean(nextEnabled);
    if (ctxMgr.isTestMode()) {
      enabled = false;
      return;
    }
    if (enabled === normalized) {
      if (normalized && ctxMgr.isUnlocked() && !activeSlot && !inFlightTrack && !isPageHidden()) {
        transitionToTrack(targetTrack);
      }
      return;
    }
    enabled = normalized;
    if (!enabled) {
      requestId += 1;
      clearPendingStartTimer();
      abortInFlight();
      fadeOutAndReleaseActive(stopFadeSec);
    } else if (ctxMgr.isUnlocked() && !isPageHidden()) {
      transitionToTrack(targetTrack);
    }
  };

  const setLevel = (levelId: string) => {
    const nextTrack = getBgmTrackForLevel(levelId);
    targetTrack = nextTrack;
    if (ctxMgr.isTestMode() || !enabled || !ctxMgr.isUnlocked() || isPageHidden()) {
      return;
    }
    transitionToTrack(nextTrack);
  };

  const setTheme = (theme: ThemeId) => {
    currentTheme = theme;
    const targetHz = THEME_FILTER_HZ[theme] ?? THEME_FILTER_HZ.day;
    currentFilterHz = targetHz;
    if (ctxMgr.isTestMode()) return;
    if (filterNode && boundCtx) {
      setParamSmooth(filterNode.frequency, targetHz, boundCtx.currentTime, BGM_FILTER_TIME_CONSTANT);
    }
  };

  const onAudioUnlocked = () => {
    if (ctxMgr.isTestMode() || !enabled || isPageHidden()) return;
    if (activeSlot?.track === targetTrack) return;
    transitionToTrack(targetTrack);
  };

  const handleHidden = () => {
    if (ctxMgr.isTestMode()) return;
    hiddenByLifecycle = true;
    clearSuspendTimer();
    const ctx = ctxMgr.getContext();
    if (masterBgmGain && ctx) {
      rampGain(
        masterBgmGain.gain,
        MASTER_BGM_GAIN,
        0,
        ctx.currentTime,
        BGM_VISIBILITY_FADE_SEC,
      );
    }
    suspendTimer = scheduleTimer(() => {
      suspendTimer = null;
      void ctxMgr.suspend();
    }, Math.ceil(BGM_VISIBILITY_FADE_SEC * 1000) + 20);
  };

  const handleVisible = () => {
    if (ctxMgr.isTestMode()) return;
    hiddenByLifecycle = false;
    clearSuspendTimer();
    if (!enabled) return;
    const ctx = ctxMgr.getContext();
    if (ctx) {
      void ctxMgr.resume().then(() => {
        if (isPageHidden() || !enabled || ctxMgr.isTestMode()) return;
        if (masterBgmGain && boundCtx) {
          rampGain(
            masterBgmGain.gain,
            0,
            MASTER_BGM_GAIN,
            boundCtx.currentTime,
            BGM_RESUME_FADE_SEC,
          );
        }
        if (ctxMgr.isUnlocked() && !activeSlot && !inFlightTrack) {
          transitionToTrack(targetTrack);
        }
      });
    } else if (ctxMgr.isUnlocked() && !activeSlot && !inFlightTrack) {
      transitionToTrack(targetTrack);
    }
  };

  const installLifecycleListeners = (): (() => void) => {
    if (ctxMgr.isTestMode()) return () => {};
    if (lifecycleCleanup) return lifecycleCleanup;

    const win = getWin();
    const doc = getDoc();
    const onVisibilityChange = () => {
      if (doc?.hidden) {
        handleHidden();
      } else {
        handleVisible();
      }
    };
    const onPageHide = () => {
      handleHidden();
    };
    const onPageShow = () => {
      if (!doc?.hidden) {
        handleVisible();
      }
    };
    const onOnline = () => {
      if (!isPageHidden() && enabled && ctxMgr.isUnlocked() && !activeSlot && !inFlightTrack) {
        transitionToTrack(targetTrack);
      }
    };

    doc?.addEventListener?.('visibilitychange', onVisibilityChange);
    win?.addEventListener?.('pagehide', onPageHide);
    win?.addEventListener?.('pageshow', onPageShow);
    win?.addEventListener?.('online', onOnline);

    const cleanup = () => {
      doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
      win?.removeEventListener?.('pagehide', onPageHide);
      win?.removeEventListener?.('pageshow', onPageShow);
      win?.removeEventListener?.('online', onOnline);
      lifecycleCleanup = null;
    };
    lifecycleCleanup = cleanup;
    return cleanup;
  };

  const setTestModeOverride = (override: boolean | null) => {
    ctxMgr.setTestModeOverride(override);
    if (override === true) {
      requestId += 1;
      clearPendingStartTimer();
      clearSuspendTimer();
      flushRetiringSlot();
      abortInFlight();
      if (activeSlot) {
        teardownSlotImmediately(activeSlot);
        activeSlot = null;
      }
    }
  };

  const dispose = () => {
    requestId += 1;
    clearPendingStartTimer();
    clearSuspendTimer();
    flushRetiringSlot();
    abortInFlight();
    if (activeSlot) {
      teardownSlotImmediately(activeSlot);
      activeSlot = null;
    }
    lifecycleCleanup?.();
  };

  return {
    setEnabled,
    isEnabled: () => !ctxMgr.isTestMode() && enabled,
    setLevel,
    setTheme,
    onAudioUnlocked,
    setTestModeOverride,
    installLifecycleListeners,
    getActiveTrack: () => activeSlot?.track ?? null,
    getTargetTrack: () => targetTrack,
    getCurrentFilterHz: () => currentFilterHz,
    hasActiveBuffer: () => activeSlot !== null && activeSlot.buffer !== null,
    dispose,
  };
}

export const bgmController = createBgmController();
