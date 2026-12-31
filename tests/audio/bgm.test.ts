import { describe, expect, it, vi } from 'vitest';
import {
  BGM_TRACK_URLS,
  createBgmController,
  getBgmTrackForLevel,
  MASTER_BGM_GAIN,
  THEME_FILTER_HZ,
} from '../../src/audio/bgm';
import {
  BGM_ENABLED_STORAGE_KEY,
  getAudioMode,
  getNextCycledAudioPrefs,
  MUTE_STORAGE_KEY,
  readStoredAudioPrefs,
  SFX_ENABLED_STORAGE_KEY,
  writeStoredAudioPrefs,
} from '../../src/audio/client';
import { createSharedAudioContextManager } from '../../src/audio/context';
import { createPentatonicSynth } from '../../src/audio/synth';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, val: string) => {
      store.set(key, val);
    }),
    removeItem: vi.fn((key: string) => {
      store.delete(key);
    }),
    snapshot: () => Object.fromEntries(store.entries()),
  };
}

interface MockSourceRecord {
  buffer: unknown;
  loop: boolean;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockFilterRecord {
  type: string;
  frequency: {
    value: number;
    setValueAtTime: ReturnType<typeof vi.fn>;
    setTargetAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  Q: { setValueAtTime: ReturnType<typeof vi.fn> };
  connect: ReturnType<typeof vi.fn>;
}

interface MockGainRecord {
  gain: {
    value: number;
    setValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    cancelScheduledValues: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

function createMockWebAudio() {
  const createdContexts: MockAudioContext[] = [];

  class MockAudioContext {
    state: AudioContextState = 'suspended';
    currentTime = 10.0;
    sampleRate = 44100;
    destination = { connect: vi.fn() };
    sources: MockSourceRecord[] = [];
    filters: MockFilterRecord[] = [];
    gains: MockGainRecord[] = [];
    oscCount = 0;

    resume = vi.fn(async () => {
      this.state = 'running';
    });

    suspend = vi.fn(async () => {
      this.state = 'suspended';
    });

    decodeAudioData = vi.fn(async (ab: ArrayBuffer) => {
      return {
        duration: 95,
        length: 44100 * 95,
        numberOfChannels: 2,
        sampleRate: 44100,
        tag: ab.byteLength,
      } as unknown as AudioBuffer;
    });

    constructor() {
      createdContexts.push(this);
    }

    createGain(): MockGainRecord {
      const node: MockGainRecord = {
        gain: {
          value: 1,
          setValueAtTime: vi.fn((v: number) => {
            node.gain.value = v;
          }),
          linearRampToValueAtTime: vi.fn((v: number) => {
            node.gain.value = v;
          }),
          exponentialRampToValueAtTime: vi.fn((v: number) => {
            node.gain.value = v;
          }),
          cancelScheduledValues: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      this.gains.push(node);
      return node;
    }

    createDynamicsCompressor() {
      return {
        threshold: { value: 0 },
        knee: { value: 0 },
        ratio: { value: 1 },
        attack: { value: 0 },
        release: { value: 0 },
        connect: vi.fn(),
      };
    }

    createOscillator() {
      this.oscCount += 1;
      return {
        type: 'sine',
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
    }

    createBiquadFilter(): MockFilterRecord {
      const node: MockFilterRecord = {
        type: 'lowpass',
        frequency: {
          value: 350,
          setValueAtTime: vi.fn((v: number) => {
            node.frequency.value = v;
          }),
          setTargetAtTime: vi.fn((v: number) => {
            node.frequency.value = v;
          }),
          exponentialRampToValueAtTime: vi.fn((v: number) => {
            node.frequency.value = v;
          }),
        },
        Q: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
      };
      this.filters.push(node);
      return node;
    }

    createBuffer(_channels: number, length: number) {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    }

    createBufferSource(): MockSourceRecord {
      const src: MockSourceRecord = {
        buffer: null,
        loop: false,
        start: vi.fn(),
        stop: vi.fn(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      this.sources.push(src);
      return src;
    }
  }

  return { MockAudioContext, createdContexts };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe('Three-movement Guqin / Shakuhachi BGM engine', () => {
  it('maps L01-L18 -> guqin, L19-L37 (and future main levels) -> shakuhachi, and LEa/LEb/LEc -> finale', () => {
    for (let i = 1; i <= 18; i += 1) {
      const id = `level${String(i).padStart(2, '0')}`;
      expect(getBgmTrackForLevel(id)).toBe('guqin');
    }
    for (let i = 19; i <= 37; i += 1) {
      const id = `level${String(i).padStart(2, '0')}`;
      expect(getBgmTrackForLevel(id)).toBe('shakuhachi');
    }
    // Future main-campaign expansion beyond level37 stays on shakuhachi
    expect(getBgmTrackForLevel('level38')).toBe('shakuhachi');
    expect(getBgmTrackForLevel('level50')).toBe('shakuhachi');
    // Decoupled finale namespace (levelEa-levelEc and future levelEd)
    expect(getBgmTrackForLevel('levelEa')).toBe('finale');
    expect(getBgmTrackForLevel('levelEb')).toBe('finale');
    expect(getBgmTrackForLevel('levelEc')).toBe('finale');
    expect(getBgmTrackForLevel('levelEd')).toBe('finale');
    expect(getBgmTrackForLevel('custom')).toBe('guqin');

    expect(BGM_TRACK_URLS.guqin).toBe('./audio/bgm-guqin.m4a');
    expect(BGM_TRACK_URLS.shakuhachi).toBe('./audio/bgm-shakuhachi.m4a');
    expect(BGM_TRACK_URLS.finale).toBe('./audio/bgm-finale.m4a');
  });

  it('transitions seamlessly across levelEa -> levelEb -> levelEc without refetching finale audio', async () => {
    const { MockAudioContext } = createMockWebAudio();
    const fakeWin = {
      location: { search: '' },
      localStorage: createMemoryStorage(),
      AudioContext: MockAudioContext,
    } as unknown as Window & typeof globalThis;

    const sharedMgr = createSharedAudioContextManager({ getWindow: () => fakeWin });
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(16),
    })) as unknown as typeof fetch;

    const bgm = createBgmController({
      contextManager: sharedMgr,
      getWindow: () => fakeWin,
      fetchImpl: fetchMock,
      fadeOutSec: 0,
      crossfadePauseMs: 0,
      fadeInSec: 0.1,
    });

    sharedMgr.unlock();
    bgm.setLevel('levelEa');
    bgm.onAudioUnlocked();
    await flushMicrotasks();

    expect(bgm.getActiveTrack()).toBe('finale');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    bgm.setLevel('levelEb');
    await flushMicrotasks();
    expect(bgm.getActiveTrack()).toBe('finale');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    bgm.setLevel('levelEc');
    await flushMicrotasks();
    expect(bgm.getActiveTrack()).toBe('finale');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    bgm.dispose();
  });

  it('reuses a single shared AudioContext between pentatonic SFX and BGM', async () => {
    const { MockAudioContext, createdContexts } = createMockWebAudio();
    const fakeWin = {
      location: { search: '' },
      localStorage: createMemoryStorage(),
      AudioContext: MockAudioContext,
    } as unknown as Window & typeof globalThis;

    const sharedMgr = createSharedAudioContextManager({ getWindow: () => fakeWin });
    const synth = createPentatonicSynth({
      getWindow: () => fakeWin,
      sharedContext: sharedMgr,
      persistMute: false,
    });
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(16),
    })) as unknown as typeof fetch;

    const bgm = createBgmController({
      contextManager: sharedMgr,
      getWindow: () => fakeWin,
      fetchImpl: fetchMock,
      fadeOutSec: 0,
      crossfadePauseMs: 0,
      fadeInSec: 0.1,
    });

    expect(sharedMgr.unlock()).toBe(true);
    synth.playRotatePrism();
    bgm.setLevel('level01');
    bgm.onAudioUnlocked();
    await flushMicrotasks();

    expect(createdContexts).toHaveLength(1);
    expect(createdContexts[0]!.oscCount).toBeGreaterThan(0);
    expect(bgm.getActiveTrack()).toBe('guqin');
    expect(bgm.hasActiveBuffer()).toBe(true);
    bgm.dispose();
  });

  it('keeps same-movement levels uninterrupted and performs single-slot abort-guarded cross-movement switches', async () => {
    const { MockAudioContext, createdContexts } = createMockWebAudio();
    const fakeWin = {
      location: { search: '' },
      AudioContext: MockAudioContext,
    } as unknown as Window & typeof globalThis;

    const sharedMgr = createSharedAudioContextManager({ getWindow: () => fakeWin });

    const abortSignals: AbortSignal[] = [];
    const deferredResolvers: Array<() => void> = [];
    let callIndex = 0;

    const fetchMock = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
      const idx = callIndex;
      callIndex += 1;
      if (init?.signal) abortSignals.push(init.signal);

      if (idx === 1) {
        // Make the shakuhachi fetch stay pending so rapid switch to finale aborts it
        return new Promise<Response>((resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
          deferredResolvers.push(() =>
            resolve({
              ok: true,
              status: 200,
              arrayBuffer: async () => new ArrayBuffer(32),
            } as unknown as Response),
          );
        });
      }

      return Promise.resolve({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(16 + idx),
      } as unknown as Response);
    }) as unknown as typeof fetch;

    const bgm = createBgmController({
      contextManager: sharedMgr,
      getWindow: () => fakeWin,
      fetchImpl: fetchMock,
      fadeOutSec: 0,
      crossfadePauseMs: 0,
      fadeInSec: 0.1,
    });

    sharedMgr.unlock();
    bgm.setLevel('level01');
    bgm.onAudioUnlocked();
    await flushMicrotasks();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenLastCalledWith('./audio/bgm-guqin.m4a', expect.any(Object));
    expect(bgm.getActiveTrack()).toBe('guqin');

    const ctx = createdContexts[0]!;
    // First source is the 1-sample silent prime; second source is guqin
    const guqinSource = ctx.sources[ctx.sources.length - 1]!;
    expect(guqinSource.loop).toBe(true);
    expect(guqinSource.start).toHaveBeenCalledTimes(1);

    // Same movement (L01 -> L02 -> L18) must NOT re-fetch or restart playback
    bgm.setLevel('level02');
    bgm.setLevel('level18');
    await flushMicrotasks();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(guqinSource.stop).not.toHaveBeenCalled();

    // Rapid cross-movement jump: L18 -> L19 (aborted) -> LEc (finale wins)
    bgm.setLevel('level19');
    bgm.setLevel('levelEc');
    await flushMicrotasks();

    expect(abortSignals[1]?.aborted).toBe(true);
    expect(guqinSource.stop).toHaveBeenCalledTimes(1);
    expect(guqinSource.disconnect).toHaveBeenCalledTimes(1);
    expect(guqinSource.buffer).toBeNull();
    expect(bgm.getActiveTrack()).toBe('finale');
    expect(fetchMock).toHaveBeenLastCalledWith('./audio/bgm-finale.m4a', expect.any(Object));

    const finaleSource = ctx.sources[ctx.sources.length - 1]!;
    expect(finaleSource.loop).toBe(true);
    expect(finaleSource.start).toHaveBeenCalledTimes(1);

    // Verify signal chain wiring: source -> lowpass filter -> fadeGain -> masterBgmGain -> destination
    const filter = ctx.filters[0]!;
    expect(filter.type).toBe('lowpass');
    expect(finaleSource.connect).toHaveBeenCalledWith(filter);
    expect(ctx.gains.some((g) => g.gain.value === MASTER_BGM_GAIN)).toBe(true);

    bgm.dispose();
  });

  it('smoothly modulates lowpass filter frequency across day / dusk / night themes', async () => {
    const { MockAudioContext, createdContexts } = createMockWebAudio();
    const fakeWin = {
      location: { search: '' },
      AudioContext: MockAudioContext,
    } as unknown as Window & typeof globalThis;

    const sharedMgr = createSharedAudioContextManager({ getWindow: () => fakeWin });
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(16),
    })) as unknown as typeof fetch;

    const bgm = createBgmController({
      contextManager: sharedMgr,
      getWindow: () => fakeWin,
      fetchImpl: fetchMock,
      fadeOutSec: 0,
      crossfadePauseMs: 0,
    });

    sharedMgr.unlock();
    bgm.setLevel('level01');
    bgm.onAudioUnlocked();
    await flushMicrotasks();

    const filter = createdContexts[0]!.filters[0]!;
    expect(bgm.getCurrentFilterHz()).toBe(THEME_FILTER_HZ.day);

    bgm.setTheme('dusk');
    expect(bgm.getCurrentFilterHz()).toBe(THEME_FILTER_HZ.dusk);
    expect(filter.frequency.setTargetAtTime).toHaveBeenCalledWith(
      THEME_FILTER_HZ.dusk,
      expect.any(Number),
      expect.any(Number),
    );

    bgm.setTheme('night');
    expect(bgm.getCurrentFilterHz()).toBe(THEME_FILTER_HZ.night);
    expect(filter.frequency.setTargetAtTime).toHaveBeenCalledWith(
      THEME_FILTER_HZ.night,
      expect.any(Number),
      expect.any(Number),
    );

    bgm.dispose();
  });

  it('suspends AudioContext on visibilitychange hidden and resumes gently when visible', async () => {
    vi.useFakeTimers();
    try {
      const { MockAudioContext, createdContexts } = createMockWebAudio();
      const winListeners = new Map<string, () => void>();
      const docListeners = new Map<string, () => void>();
      let hidden = false;

      const fakeWin = {
        location: { search: '' },
        AudioContext: MockAudioContext,
        addEventListener: vi.fn((ev: string, fn: () => void) => winListeners.set(ev, fn)),
        removeEventListener: vi.fn((ev: string) => winListeners.delete(ev)),
      } as unknown as Window & typeof globalThis;

      const fakeDoc = {
        get hidden() {
          return hidden;
        },
        addEventListener: vi.fn((ev: string, fn: () => void) => docListeners.set(ev, fn)),
        removeEventListener: vi.fn((ev: string) => docListeners.delete(ev)),
      } as unknown as Document;

      const sharedMgr = createSharedAudioContextManager({ getWindow: () => fakeWin });
      const fetchMock = vi.fn(async () => ({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(16),
      })) as unknown as typeof fetch;

      const bgm = createBgmController({
        contextManager: sharedMgr,
        getWindow: () => fakeWin,
        getDocument: () => fakeDoc,
        fetchImpl: fetchMock,
        fadeOutSec: 0,
        crossfadePauseMs: 0,
      });

      const uninstall = bgm.installLifecycleListeners();
      sharedMgr.unlock();
      bgm.setLevel('level01');
      bgm.onAudioUnlocked();
      await vi.advanceTimersByTimeAsync(10);

      const ctx = createdContexts[0]!;
      ctx.state = 'running';

      // Page goes to background -> fade down + suspend()
      hidden = true;
      docListeners.get('visibilitychange')?.();
      await vi.advanceTimersByTimeAsync(250);
      expect(ctx.suspend).toHaveBeenCalledTimes(1);

      // Page returns to foreground -> resume() + gentle fade-in
      hidden = false;
      docListeners.get('visibilitychange')?.();
      await vi.advanceTimersByTimeAsync(10);
      expect(ctx.resume).toHaveBeenCalled();

      uninstall();
      bgm.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('swallows offline fetch errors silently and retries cleanly when re-enabled', async () => {
    const { MockAudioContext } = createMockWebAudio();
    const fakeWin = {
      location: { search: '' },
      AudioContext: MockAudioContext,
    } as unknown as Window & typeof globalThis;

    const sharedMgr = createSharedAudioContextManager({ getWindow: () => fakeWin });
    let fail = true;
    const fetchMock = vi.fn(async () => {
      if (fail) throw new TypeError('Failed to fetch (offline)');
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(16),
      } as unknown as Response;
    }) as unknown as typeof fetch;

    const bgm = createBgmController({
      contextManager: sharedMgr,
      getWindow: () => fakeWin,
      fetchImpl: fetchMock,
      fadeOutSec: 0,
      crossfadePauseMs: 0,
    });

    sharedMgr.unlock();
    bgm.setLevel('level20');
    bgm.onAudioUnlocked();
    await flushMicrotasks();
    expect(bgm.getActiveTrack()).toBeNull();

    // Network recovers -> re-enabling retries without throwing
    fail = false;
    bgm.setEnabled(false);
    bgm.setEnabled(true);
    await flushMicrotasks();
    expect(bgm.getActiveTrack()).toBe('shakuhachi');
    bgm.dispose();
  });

  it('performs zero fetch, zero AudioContext, zero timers, and zero throws in ?testMode=1 and headless envs', async () => {
    const { MockAudioContext, createdContexts } = createMockWebAudio();
    const fetchMock = vi.fn();
    const timerMock = vi.fn();

    const testWin = {
      location: { search: '?testMode=1' },
      AudioContext: MockAudioContext,
    } as unknown as Window & typeof globalThis;

    const testBgm = createBgmController({
      getWindow: () => testWin,
      fetchImpl: fetchMock as unknown as typeof fetch,
      setTimeoutImpl: timerMock as unknown as typeof setTimeout,
    });

    const cleanup = testBgm.installLifecycleListeners();
    testBgm.setLevel('level01');
    testBgm.setTheme('night');
    testBgm.onAudioUnlocked();
    testBgm.setLevel('levelEc');
    await flushMicrotasks();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(createdContexts).toHaveLength(0);
    expect(timerMock).not.toHaveBeenCalled();
    cleanup();
    testBgm.dispose();

    // Environment without AudioContext
    const noAudioWin = { location: { search: '' } } as unknown as Window & typeof globalThis;
    const noAudioBgm = createBgmController({
      getWindow: () => noAudioWin,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(() => {
      noAudioBgm.setLevel('level24');
      noAudioBgm.setTheme('dusk');
      noAudioBgm.onAudioUnlocked();
    }).not.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
    noAudioBgm.dispose();
  });

  it('supports independent BGM/SFX persistence, 3-state cycle, legacy muted migration, and ?testMode=1 storage skip', () => {
    // 1. Fresh storage defaults both true
    const freshStorage = createMemoryStorage();
    expect(readStoredAudioPrefs(freshStorage, false)).toEqual({
      bgmEnabled: true,
      sfxEnabled: true,
    });

    // 2. Legacy helio-terrarium:muted === '1' migrates both flags to false when new keys absent
    const legacyOne = createMemoryStorage({ [MUTE_STORAGE_KEY]: '1' });
    expect(readStoredAudioPrefs(legacyOne, false)).toEqual({
      bgmEnabled: false,
      sfxEnabled: false,
    });

    // Also supports legacy 'true' value
    const legacyTrue = createMemoryStorage({ [MUTE_STORAGE_KEY]: 'true' });
    expect(readStoredAudioPrefs(legacyTrue, false)).toEqual({
      bgmEnabled: false,
      sfxEnabled: false,
    });

    // 3. Explicit new keys override legacy key independently
    const splitStorage = createMemoryStorage({
      [MUTE_STORAGE_KEY]: '1',
      [BGM_ENABLED_STORAGE_KEY]: 'false',
      [SFX_ENABLED_STORAGE_KEY]: 'true',
    });
    expect(readStoredAudioPrefs(splitStorage, false)).toEqual({
      bgmEnabled: false,
      sfxEnabled: true,
    });

    // 4. Write persists new independent keys
    writeStoredAudioPrefs({ bgmEnabled: false, sfxEnabled: true }, freshStorage, false);
    expect(freshStorage.setItem).toHaveBeenCalledWith(BGM_ENABLED_STORAGE_KEY, 'false');
    expect(freshStorage.setItem).toHaveBeenCalledWith(SFX_ENABLED_STORAGE_KEY, 'true');

    // 5. ?testMode=1 skips all localStorage reads and writes
    const testStorage = createMemoryStorage({
      [BGM_ENABLED_STORAGE_KEY]: 'true',
      [SFX_ENABLED_STORAGE_KEY]: 'true',
    });
    expect(readStoredAudioPrefs(testStorage, true)).toEqual({
      bgmEnabled: false,
      sfxEnabled: false,
    });
    writeStoredAudioPrefs({ bgmEnabled: true, sfxEnabled: true }, testStorage, true);
    expect(testStorage.getItem).not.toHaveBeenCalled();
    expect(testStorage.setItem).not.toHaveBeenCalled();

    // 6. 3-state cycle: all -> sfx-only -> muted -> all
    expect(getAudioMode(true, true)).toBe('all');
    const step1 = getNextCycledAudioPrefs(true, true);
    expect(step1).toEqual({ bgmEnabled: false, sfxEnabled: true });
    expect(getAudioMode(step1.bgmEnabled, step1.sfxEnabled)).toBe('sfx-only');

    const step2 = getNextCycledAudioPrefs(step1.bgmEnabled, step1.sfxEnabled);
    expect(step2).toEqual({ bgmEnabled: false, sfxEnabled: false });
    expect(getAudioMode(step2.bgmEnabled, step2.sfxEnabled)).toBe('muted');

    const step3 = getNextCycledAudioPrefs(step2.bgmEnabled, step2.sfxEnabled);
    expect(step3).toEqual({ bgmEnabled: true, sfxEnabled: true });
    expect(getAudioMode(step3.bgmEnabled, step3.sfxEnabled)).toBe('all');
  });
});
