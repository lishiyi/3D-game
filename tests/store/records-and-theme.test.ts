import { describe, expect, it, vi } from 'vitest';
import {
  applyThemeToDocument,
  getNextThemeId,
  getSceneTheme,
  isValidThemeId,
  SCENE_THEMES,
} from '../../src/scene/themes';
import {
  evaluateBestMovesRecord,
  readStoredTheme,
  THEME_STORAGE_KEY,
  writeStoredTheme,
} from '../../src/store/persistence';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: vi.fn((k: string) => map.get(k) ?? null),
    setItem: vi.fn((k: string, v: string) => {
      map.set(k, v);
    }),
  };
}

describe('best moves record evaluation', () => {
  it('records first clear as new best and marks optimal when moves <= parMoves', () => {
    expect(evaluateBestMovesRecord(undefined, 2, 2)).toEqual({
      bestMoves: 2,
      isNewBestMoves: true,
      isOptimal: true,
    });
    expect(evaluateBestMovesRecord(undefined, 4, 2)).toEqual({
      bestMoves: 4,
      isNewBestMoves: true,
      isOptimal: false,
    });
  });

  it('overwrites only when strictly fewer moves, and preserves prior best otherwise', () => {
    // Strictly better clear overwrites
    expect(evaluateBestMovesRecord(5, 3, 3)).toEqual({
      bestMoves: 3,
      isNewBestMoves: true,
      isOptimal: true,
    });

    // Equal clear preserves best and is not marked new record
    expect(evaluateBestMovesRecord(3, 3, 3)).toEqual({
      bestMoves: 3,
      isNewBestMoves: false,
      isOptimal: true,
    });

    // Worse clear preserves prior smaller best
    expect(evaluateBestMovesRecord(2, 4, 2)).toEqual({
      bestMoves: 2,
      isNewBestMoves: false,
      isOptimal: false,
    });
  });
});

describe('day/dusk/night themes and persistence', () => {
  it('cycles day -> dusk -> night -> day and validates theme ids', () => {
    expect(getNextThemeId('day')).toBe('dusk');
    expect(getNextThemeId('dusk')).toBe('night');
    expect(getNextThemeId('night')).toBe('day');

    expect(isValidThemeId('day')).toBe(true);
    expect(isValidThemeId('dusk')).toBe(true);
    expect(isValidThemeId('night')).toBe(true);
    expect(isValidThemeId('midnight')).toBe(false);
    expect(isValidThemeId(null)).toBe(false);
  });

  it('preserves v1.0 exact day palette and persists non-testMode theme selection', () => {
    expect(SCENE_THEMES.day.bodyBg).toBe('#EDE8DF');
    expect(SCENE_THEMES.day.themeColor).toBe('#EDE8DF');
    expect(getSceneTheme('dusk').themeColor).not.toBe('#EDE8DF');
    expect(getSceneTheme('night').themeColor).not.toBe('#EDE8DF');

    const storage = createMemoryStorage();
    expect(readStoredTheme(storage, '')).toBe('day');

    writeStoredTheme('night', storage, '');
    expect(storage.setItem).toHaveBeenCalledWith(THEME_STORAGE_KEY, 'night');
    expect(readStoredTheme(storage, '')).toBe('night');

    // ?testMode=1 always forces 'day' and skips storage reads/writes
    storage.getItem.mockClear();
    storage.setItem.mockClear();
    expect(readStoredTheme(storage, '?testMode=1')).toBe('day');
    expect(storage.getItem).not.toHaveBeenCalled();

    writeStoredTheme('dusk', storage, '?testMode=1');
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(readStoredTheme(storage, '')).toBe('night');
  });

  it('syncs document body background, CSS variable, and theme-color meta cleanly', () => {
    const setProperty = vi.fn();
    const setAttribute = vi.fn();
    const fakeDoc = {
      documentElement: { style: { setProperty } },
      body: { style: { backgroundColor: '' } },
      querySelector: vi.fn(() => ({ setAttribute })),
    } as unknown as Document;

    applyThemeToDocument('night', fakeDoc);
    expect(setProperty).toHaveBeenCalledWith('--bg-washi', SCENE_THEMES.night.bodyBg);
    expect(fakeDoc.body.style.backgroundColor).toBe(SCENE_THEMES.night.bodyBg);
    expect(setAttribute).toHaveBeenCalledWith('content', SCENE_THEMES.night.themeColor);
  });
});
