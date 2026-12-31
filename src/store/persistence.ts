import type { StarRating } from '../core/types';
import { getLevelById, LEVELS } from '../levels';
import { isValidThemeId, type ThemeId } from '../scene/themes';

export const STARS_STORAGE_KEY = 'helio-terrarium-stars-v2';
export const CURRENT_LEVEL_STORAGE_KEY = 'helio-terrarium:current-level-v2';
export const BEST_MOVES_STORAGE_KEY = 'helio-terrarium:best-moves-v2';
export const THEME_STORAGE_KEY = 'helio-terrarium:theme';
export const SKIP_COVER_ONCE_SESSION_KEY = 'helio-terrarium:skip-cover-once';
export const SEEN_TIPS_STORAGE_KEY = 'helio-terrarium:seen-tips-v2';

export function isTestModeUrl(search?: string): boolean {
  if (search === undefined && typeof window === 'undefined') return false;
  try {
    const raw = search ?? window.location.search;
    return new URLSearchParams(raw).get('testMode') === '1';
  } catch {
    return false;
  }
}

export function isDebugModeUrl(search?: string): boolean {
  if (search === undefined && typeof window === 'undefined') return false;
  try {
    const raw = search ?? window.location.search;
    return new URLSearchParams(raw).get('debug') === '1';
  } catch {
    return false;
  }
}

export function readStoredStars(): Record<string, StarRating> {
  if (isTestModeUrl()) return {};
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(STARS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    const out: Record<string, StarRating> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v === 1 || v === 2 || v === 3) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function writeStoredStars(stars: Record<string, StarRating>): void {
  if (isTestModeUrl()) return;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STARS_STORAGE_KEY, JSON.stringify(stars));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function readStoredBestMoves(): Record<string, number> {
  if (isTestModeUrl()) return {};
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(BEST_MOVES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isInteger(v) && v >= 0) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function writeStoredBestMoves(bestMoves: Record<string, number>): void {
  if (isTestModeUrl()) return;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(BEST_MOVES_STORAGE_KEY, JSON.stringify(bestMoves));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export interface BestMovesEvaluation {
  bestMoves: number;
  isNewBestMoves: boolean;
  isOptimal: boolean;
}

/**
 * Pure evaluator for level completion best-moves record and optimal-solution badge.
 */
export function evaluateBestMovesRecord(
  prevBest: number | undefined,
  moves: number,
  parMoves: number,
): BestMovesEvaluation {
  const isNewBestMoves = prevBest === undefined || moves < prevBest;
  const bestMoves = isNewBestMoves ? moves : prevBest;
  return {
    bestMoves,
    isNewBestMoves,
    isOptimal: moves <= parMoves,
  };
}

export function readStoredLevelId(): string | null {
  if (isTestModeUrl()) return null;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(CURRENT_LEVEL_STORAGE_KEY);
    if (!raw) return null;
    return getLevelById(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function writeStoredLevelId(levelId: string): void {
  if (isTestModeUrl()) return;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(CURRENT_LEVEL_STORAGE_KEY, levelId);
  } catch {
    // Ignore storage quota or iOS private-mode errors
  }
}

export function resolveInitialLevel() {
  const storedId = readStoredLevelId();
  if (storedId) {
    const found = getLevelById(storedId);
    if (found) return found;
  }
  return LEVELS[0]!;
}

export function readStoredTheme(storage?: Pick<Storage, 'getItem'>, search?: string): ThemeId {
  if (isTestModeUrl(search)) return 'day';
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return 'day';
    const raw = store.getItem(THEME_STORAGE_KEY);
    return isValidThemeId(raw) ? raw : 'day';
  } catch {
    return 'day';
  }
}

export function writeStoredTheme(
  theme: ThemeId,
  storage?: Pick<Storage, 'setItem'>,
  search?: string,
): void {
  if (isTestModeUrl(search)) return;
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return;
    store.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

/**
 * Cold start shows ZenCover unless ?testMode=1, ?debug=1, or a one-time
 * post-update reload marker was stored in sessionStorage.
 */
export function resolveInitialShowCover(): boolean {
  if (typeof window === 'undefined') return false;
  if (isTestModeUrl() || isDebugModeUrl()) return false;
  try {
    if (window.sessionStorage?.getItem(SKIP_COVER_ONCE_SESSION_KEY) === '1') {
      window.sessionStorage.removeItem(SKIP_COVER_ONCE_SESSION_KEY);
      return false;
    }
  } catch {
    // Ignore restricted sessionStorage
  }
  return true;
}

/**
 * Pure star-rating cap evaluator: explicit (tier 2) hints cap the run's earned stars at 2,
 * while free (tier 1) hints preserve full 3-star eligibility.
 */
export function evaluateEarnedStars(
  rawStars: StarRating,
  usedExplicitHint: boolean,
): StarRating {
  if (!usedExplicitHint) return rawStars;
  return Math.min(rawStars, 2) as StarRating;
}

export function readStoredSeenTips(
  storage?: Pick<Storage, 'getItem'>,
  search?: string,
): Record<string, true> {
  if (isTestModeUrl(search)) return {};
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return {};
    const raw = store.getItem(SEEN_TIPS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    const out: Record<string, true> = {};
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === 'string' && item.length > 0) out[item] = true;
      }
      return out;
    }
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (v === true && k.length > 0) out[k] = true;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function writeStoredSeenTips(
  tips: Record<string, true>,
  storage?: Pick<Storage, 'setItem'>,
  search?: string,
): void {
  if (isTestModeUrl(search)) return;
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return;
    store.setItem(SEEN_TIPS_STORAGE_KEY, JSON.stringify(Object.keys(tips)));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}
