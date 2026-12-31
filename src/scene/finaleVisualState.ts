/**
 * Minimal shared FinalePhase FSM type, reduced-motion detector, and mutable frame-rate
 * visual snapshot shared between `useGameStore`, `CameraRig` (sole writer),
 * `WashiSkyBackdrop`, `FinaleBeamPillar`, and `FinaleLotusScene`.
 *
 * Kept intentionally tiny (< 1 KB) so importing it from `useGameStore.ts` adds near-zero
 * bytes to the first-load JS bundle while full camera mathematics stay lazy-loaded.
 */

export type FinalePhase =
  | 'idle'      // Standard gameplay
  | 'tower'     // Beat 1: Dawn & 3-tier pagoda merge (~1.8s)
  | 'rising'    // Beat 2: Ascent to polar=0.02 & brick fade (~2.0s)
  | 'bloom'     // Beat 3: 4-fold kaleidoscope unfold (~1.5s)
  | 'showcase'  // Beat 4: Free tilt drag (35° pagoda <-> 90° lotus) + bottom bar
  | 'hidden';   // Clean screenshot mode (HUD & showcase bar hidden)

export const FINALE_TOWER_POLAR_DEFAULT = Math.atan(Math.SQRT2);

export interface FinaleVisualSnapshot {
  active: boolean;
  phase: FinalePhase;
  polar: number;
  azimuth: number;
  /** 0 at oblique 35° tower view -> 1 at 90° top-down view (polar=0.02). */
  topFactor: number;
  /** 1.0 solid pagoda bricks -> 0.04 architectural ghost at polar=0.02. */
  brickOpacity: number;
  /** 0 single primary beam -> 1 full 4-fold kaleidoscope unfold. */
  bloomProgress: number;
  /** 0->1 pagoda vertical merge progress during Beat 1. */
  towerProgress: number;
  /** 0->1 dawn sky progress (shared with WashiSkyBackdrop). */
  dawnProgress: number;
}

export const finaleVisualState: FinaleVisualSnapshot = {
  active: false,
  phase: 'idle',
  polar: FINALE_TOWER_POLAR_DEFAULT,
  azimuth: Math.PI / 4,
  topFactor: 0,
  brickOpacity: 1,
  bloomProgress: 0,
  towerProgress: 0,
  dawnProgress: 0,
};

export function resetFinaleVisualState(): void {
  finaleVisualState.active = false;
  finaleVisualState.phase = 'idle';
  finaleVisualState.polar = FINALE_TOWER_POLAR_DEFAULT;
  finaleVisualState.azimuth = Math.PI / 4;
  finaleVisualState.topFactor = 0;
  finaleVisualState.brickOpacity = 1;
  finaleVisualState.bloomProgress = 0;
  finaleVisualState.towerProgress = 0;
  finaleVisualState.dawnProgress = 0;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}
