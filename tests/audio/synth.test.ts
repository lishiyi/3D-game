import { describe, expect, it, vi } from 'vitest';
import { createPentatonicSynth, MUTE_STORAGE_KEY } from '../../src/audio/synth';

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

function createMockAudioContextClass() {
  const createdContexts: Array<{
    state: string;
    resume: ReturnType<typeof vi.fn>;
    oscCount: number;
    noiseCount: number;
  }> = [];

  class MockAudioContext {
    state = 'suspended';
    currentTime = 1.0;
    sampleRate = 44100;
    destination = { connect: vi.fn() };
    oscCount = 0;
    noiseCount = 0;
    resume = vi.fn(() => {
      this.state = 'running';
      return Promise.resolve();
    });

    constructor() {
      createdContexts.push(this);
    }

    createGain() {
      return {
        gain: {
          value: 1,
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      };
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

    createBiquadFilter() {
      return {
        type: 'lowpass',
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        Q: {
          setValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      };
    }

    createBuffer(_channels: number, length: number) {
      const data = new Float32Array(length);
      return {
        getChannelData: () => data,
      };
    }

    createBufferSource() {
      this.noiseCount += 1;
      return {
        buffer: null as unknown,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
    }
  }

  return { MockAudioContext, createdContexts };
}

function invokeAllSynthMethods(synth: ReturnType<typeof createPentatonicSynth>) {
  synth.playStep(0);
  synth.playStep(3);
  synth.playStep(8);
  synth.playRotatePrism();
  synth.playRotateSplitter();
  synth.playPushBlock(false);
  synth.playPushBlock(true);
  synth.playPushBlock(false, true);
  synth.playPushBlock(true, true);
  synth.playBridgeChange('light', true);
  synth.playBridgeChange('light', false);
  synth.playBridgeChange('shadow', true);
  synth.playBridgeChange('shadow', false);
  synth.playLiftMove(true);
  synth.playLiftMove(false);
  synth.playPreview();
  synth.playReject();
  synth.playWin();
  synth.playFinaleWin();
}

describe('Web Audio pentatonic synthesizer', () => {
  it('persists mute state in localStorage under helio-terrarium:muted', () => {
    const storage = createMemoryStorage();
    const fakeWin = {
      location: { search: '' },
      localStorage: storage,
    } as unknown as Window & typeof globalThis;

    const synth = createPentatonicSynth({ getWindow: () => fakeWin });
    expect(synth.isMuted()).toBe(false);

    const listener = vi.fn();
    const unsub = synth.subscribeMute(listener);

    expect(synth.toggleMuted()).toBe(true);
    expect(synth.isMuted()).toBe(true);
    expect(storage.setItem).toHaveBeenCalledWith(MUTE_STORAGE_KEY, 'true');
    expect(listener).toHaveBeenCalledTimes(1);

    // New instance restores muted state from localStorage
    const restored = createPentatonicSynth({ getWindow: () => fakeWin });
    expect(restored.isMuted()).toBe(true);

    restored.setMuted(false);
    expect(restored.isMuted()).toBe(false);
    expect(storage.setItem).toHaveBeenCalledWith(MUTE_STORAGE_KEY, 'false');

    unsub();
  });

  it('skips localStorage reads/writes and stays silently muted in ?testMode=1', () => {
    const storage = createMemoryStorage({ [MUTE_STORAGE_KEY]: 'false' });
    const { MockAudioContext, createdContexts } = createMockAudioContextClass();
    const fakeWin = {
      location: { search: '?testMode=1' },
      localStorage: storage,
      AudioContext: MockAudioContext,
    } as unknown as Window & typeof globalThis;

    const synth = createPentatonicSynth({ getWindow: () => fakeWin });
    expect(synth.isMuted()).toBe(true);
    expect(storage.getItem).not.toHaveBeenCalled();

    synth.setMuted(false);
    expect(synth.isMuted()).toBe(true);
    expect(storage.setItem).not.toHaveBeenCalled();

    expect(synth.unlockAudio()).toBe(false);
    expect(() => invokeAllSynthMethods(synth)).not.toThrow();
    expect(createdContexts).toHaveLength(0);
  });

  it('acts as a safe no-op without throwing when AudioContext or window is unavailable', () => {
    const headlessSynth = createPentatonicSynth({ getWindow: () => undefined });
    expect(headlessSynth.unlockAudio()).toBe(false);
    expect(() => invokeAllSynthMethods(headlessSynth)).not.toThrow();

    const noAudioWin = {
      location: { search: '' },
      localStorage: createMemoryStorage(),
    } as unknown as Window & typeof globalThis;
    const noAudioSynth = createPentatonicSynth({ getWindow: () => noAudioWin });
    expect(noAudioSynth.unlockAudio()).toBe(false);
    expect(() => invokeAllSynthMethods(noAudioSynth)).not.toThrow();
  });

  it('unlocks AudioContext on gesture and synthesizes all game SFX cleanly', () => {
    const storage = createMemoryStorage();
    const { MockAudioContext, createdContexts } = createMockAudioContextClass();
    const fakeWin = {
      location: { search: '' },
      localStorage: storage,
      AudioContext: MockAudioContext,
    } as unknown as Window & typeof globalThis;

    const synth = createPentatonicSynth({ getWindow: () => fakeWin });
    expect(synth.unlockAudio()).toBe(true);
    expect(createdContexts).toHaveLength(1);
    expect(createdContexts[0]!.resume).toHaveBeenCalled();

    expect(() => invokeAllSynthMethods(synth)).not.toThrow();
    expect(createdContexts[0]!.oscCount).toBeGreaterThan(20);
    expect(createdContexts[0]!.noiseCount).toBeGreaterThan(4);

    // Muting prevents any further node scheduling
    const oscBeforeMute = createdContexts[0]!.oscCount;
    synth.setMuted(true);
    invokeAllSynthMethods(synth);
    expect(createdContexts[0]!.oscCount).toBe(oscBeforeMute);
  });
});
