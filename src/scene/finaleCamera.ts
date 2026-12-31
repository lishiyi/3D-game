/**
 * Pure camera mathematics, explicit FinalePhase FSM timing, and shared frame-synced
 * visual state for the Grand Finale 3-tier pagoda -> 90-degree kaleidoscope lotus sequence.
 *
 * Architecture invariant (Single Writer):
 * Only `CameraRig` in `GameCanvas.tsx` mutates the Three.js OrthographicCamera and updates
 * `finaleVisualState`. `FinaleLotusScene`, `WashiSkyBackdrop`, and `FinaleBeamPillar` read
 * `finaleVisualState` without ever writing to the camera.
 */

import {
  finaleVisualState,
  prefersReducedMotion,
  resetFinaleVisualState,
  type FinalePhase,
  type FinaleVisualSnapshot,
} from './finaleVisualState';

export {
  finaleVisualState,
  prefersReducedMotion,
  resetFinaleVisualState,
  type FinalePhase,
  type FinaleVisualSnapshot,
};

export const FINALE_TOWER_DURATION_SEC = 1.8;
export const FINALE_RISING_DURATION_SEC = 2.0;
export const FINALE_BLOOM_DURATION_SEC = 1.5;
export const FINALE_TOTAL_SEQUENCE_SEC =
  FINALE_TOWER_DURATION_SEC + FINALE_RISING_DURATION_SEC + FINALE_BLOOM_DURATION_SEC;
export const FINALE_SKIP_SHOW_DELAY_MS = 1000;

/** Locked Phase B0 baseline constants */
export const FINALE_TOP_POLAR = 0.02;
export const FINALE_TOWER_POLAR = Math.atan(Math.SQRT2); // ~0.9553 rad (35.26° elevation)
export const FINALE_SHOWCASE_MIN_POLAR = 0.02;
export const FINALE_SHOWCASE_MAX_POLAR = 1.12;
export const NORMAL_MIN_POLAR = 0.72;
export const NORMAL_MAX_POLAR = 1.12;
/** One-way magnetic snap threshold on pointer release (< 6° -> 0.02 rad). */
export const FINALE_SNAP_POLAR_THRESHOLD = (6 * Math.PI) / 180;
/** Locked B0 top-down zoom at 390x844 reference portrait viewport. */
export const FINALE_TOP_ZOOM_REF = 31.8;
/** Locked B0 architectural ghost brick opacity at polar = 0.02. */
export const FINALE_TOP_BRICK_OPACITY = 0.04;
/** Shared geometric center of the three 8x4x7 finale boards. */
export const FINALE_BOARD_CENTER_X = 3.5;
export const FINALE_BOARD_CENTER_Z = 3.0;
export const FINALE_TOWER_CENTER_Y = 4.6;
export const FINALE_TOP_CENTER_Y = 4.6;

export interface FinaleCameraPose {
  azimuth: number;
  polar: number;
  zoom: number;
  centerX: number;
  centerY: number;
  centerZ: number;
}

export interface FinaleCameraController {
  setPose: (pose: FinaleCameraPose) => void;
  animateTo: (pose: FinaleCameraPose, durationSec: number) => void;
  setPolarBounds: (minPolar: number, maxPolar: number) => void;
  enableUserInput: (enabled: boolean) => void;
  restoreNormalLimits: () => void;
}

export function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

/**
 * Normalizes an arbitrary azimuth angle to the nearest cardinal quarter-turn (k * pi/2)
 * so the 90-degree kaleidoscope aligns symmetrically with the viewport axes.
 */
export function normalizeAzimuthToQuarterTurn(azimuth: number): number {
  const step = Math.PI / 2;
  return Math.round(azimuth / step) * step;
}

/**
 * Responsive top-down orthographic zoom locked to exact `31.8` at 390x844 portrait
 * while scaling cleanly without clipping on wider/landscape viewports.
 */
export function computeFinaleTopZoom(width: number, height: number): number {
  const safeW = Math.max(240, width);
  const safeH = Math.max(240, height);
  const scale = Math.min(safeW / 390, safeH / 520);
  return Number((FINALE_TOP_ZOOM_REF * scale).toFixed(3));
}

/**
 * Responsive oblique 35° zoom that frames the entire 3-tier merged pagoda with sky headroom.
 */
export function computeFinaleTowerZoom(width: number, height: number): number {
  const safeW = Math.max(240, width);
  const safeH = Math.max(240, height);
  const scale = Math.min(safeW / 390, safeH / 640);
  return Number((24.6 * scale).toFixed(3));
}

/**
 * Maps current polar angle to `[0, 1]` top-down morph factor:
 * - `0` for oblique pagoda viewing (`polar >= 0.72`)
 * - `1` at top-down lotus viewing (`polar <= 0.02`)
 */
export function computeTopFactorFromPolar(polar: number): number {
  return 1 - smoothstep(FINALE_TOP_POLAR, 0.72, polar);
}

/**
 * Maps current polar angle to brick opacity:
 * - `1.0` for solid pagoda bricks at oblique viewing (`polar >= 0.70`)
 * - `0.04` architectural ghost silhouette at `polar = 0.02` (locked B0 baseline)
 */
export function computeBrickOpacityFromPolar(polar: number): number {
  const topFactor = 1 - smoothstep(FINALE_TOP_POLAR, 0.7, polar);
  return 1 - topFactor * (1 - FINALE_TOP_BRICK_OPACITY);
}

/**
 * Maps current polar angle during free-drag showcase/hidden mode to the 4-fold
 * kaleidoscope unfold factor (`1` at 90° top-down, smoothly collapsing to `0` at 35°).
 */
export function computeShowcaseBloomFromPolar(polar: number): number {
  return 1 - smoothstep(0.06, 0.62, polar);
}

/**
 * One-way magnetic snap helper invoked ONLY on pointer release in showcase/hidden mode.
 * Returns `FINALE_TOP_POLAR` when released within `< 6°` (~0.105 rad), otherwise `null`.
 * Never resists downward drags away from 90°.
 */
export function computeOneWaySnapPolar(polar: number): number | null {
  return polar < FINALE_SNAP_POLAR_THRESHOLD ? FINALE_TOP_POLAR : null;
}

/**
 * Computes the deterministic freeze-frame camera pose for any FinalePhase.
 */
export function getFreezePoseForFinalePhase(
  phase: Exclude<FinalePhase, 'idle'>,
  width: number,
  height: number,
  referenceAzimuth = Math.PI / 4,
): FinaleCameraPose {
  if (phase === 'tower') {
    return {
      azimuth: Math.PI / 4,
      polar: FINALE_TOWER_POLAR,
      zoom: computeFinaleTowerZoom(width, height),
      centerX: FINALE_BOARD_CENTER_X,
      centerY: FINALE_TOWER_CENTER_Y,
      centerZ: FINALE_BOARD_CENTER_Z,
    };
  }
  const snappedAz = normalizeAzimuthToQuarterTurn(referenceAzimuth);
  return {
    azimuth: snappedAz,
    polar: FINALE_TOP_POLAR,
    zoom: computeFinaleTopZoom(width, height),
    centerX: FINALE_BOARD_CENTER_X,
    centerY: FINALE_TOP_CENTER_Y,
    centerZ: FINALE_BOARD_CENTER_Z,
  };
}

export interface FinaleDirectorState {
  phase: FinalePhase;
  phaseElapsed: number;
  startPose: FinaleCameraPose;
  snappedAzimuth: number;
}

export function createInitialFinaleDirectorState(): FinaleDirectorState {
  return {
    phase: 'idle',
    phaseElapsed: 0,
    startPose: {
      azimuth: Math.PI / 4,
      polar: FINALE_TOWER_POLAR,
      zoom: 24.6,
      centerX: FINALE_BOARD_CENTER_X,
      centerY: FINALE_TOWER_CENTER_Y,
      centerZ: FINALE_BOARD_CENTER_Z,
    },
    snappedAzimuth: 0,
  };
}

export interface FinaleStepResult {
  nextPhase?: FinalePhase;
  pose?: FinaleCameraPose;
  visual: FinaleVisualSnapshot;
}

/**
 * Pure per-frame director evaluation called strictly by `CameraRig`.
 * Computes exact camera pose for automated beats (`tower`, `rising`, `bloom`) and
 * continuous polar-driven visuals for interactive beats (`showcase`, `hidden`).
 */
export function evaluateFinaleDirectorStep(params: {
  director: FinaleDirectorState;
  phase: FinalePhase;
  deltaSec: number;
  width: number;
  height: number;
  currentPose: FinaleCameraPose;
  deterministicMode: boolean;
}): FinaleStepResult {
  const { director, phase, deltaSec, width, height, currentPose, deterministicMode } = params;

  if (phase === 'idle') {
    return {
      visual: {
        active: false,
        phase: 'idle',
        polar: currentPose.polar,
        azimuth: currentPose.azimuth,
        topFactor: 0,
        brickOpacity: 1,
        bloomProgress: 0,
        towerProgress: 0,
        dawnProgress: 0,
      },
    };
  }

  const towerZoom = computeFinaleTowerZoom(width, height);
  const topZoom = computeFinaleTopZoom(width, height);

  if (phase === 'tower') {
    if (deterministicMode) {
      const freezePose = getFreezePoseForFinalePhase('tower', width, height, currentPose.azimuth);
      return {
        pose: freezePose,
        visual: {
          active: true,
          phase: 'tower',
          polar: freezePose.polar,
          azimuth: freezePose.azimuth,
          topFactor: 0,
          brickOpacity: 1,
          bloomProgress: 0,
          towerProgress: 1,
          dawnProgress: 1,
        },
      };
    }

    director.phaseElapsed += deltaSec;
    const rawT = clamp01(director.phaseElapsed / FINALE_TOWER_DURATION_SEC);
    const e = easeInOutCubic(rawT);
    const targetAz = director.startPose.azimuth + 0.16;
    const pose: FinaleCameraPose = {
      azimuth: director.startPose.azimuth + (targetAz - director.startPose.azimuth) * e,
      polar: director.startPose.polar + (FINALE_TOWER_POLAR - director.startPose.polar) * e,
      zoom: director.startPose.zoom + (towerZoom - director.startPose.zoom) * e,
      centerX: director.startPose.centerX + (FINALE_BOARD_CENTER_X - director.startPose.centerX) * e,
      centerY: director.startPose.centerY + (FINALE_TOWER_CENTER_Y - director.startPose.centerY) * e,
      centerZ: director.startPose.centerZ + (FINALE_BOARD_CENTER_Z - director.startPose.centerZ) * e,
    };

    return {
      nextPhase: rawT >= 1 ? 'rising' : undefined,
      pose,
      visual: {
        active: true,
        phase: 'tower',
        polar: pose.polar,
        azimuth: pose.azimuth,
        topFactor: computeTopFactorFromPolar(pose.polar),
        brickOpacity: computeBrickOpacityFromPolar(pose.polar),
        bloomProgress: 0,
        towerProgress: easeOutCubic(rawT),
        dawnProgress: easeOutCubic(rawT),
      },
    };
  }

  if (phase === 'rising') {
    if (deterministicMode) {
      const freezePose = getFreezePoseForFinalePhase('rising', width, height, currentPose.azimuth);
      return {
        pose: freezePose,
        visual: {
          active: true,
          phase: 'rising',
          polar: freezePose.polar,
          azimuth: freezePose.azimuth,
          topFactor: 1,
          brickOpacity: FINALE_TOP_BRICK_OPACITY,
          bloomProgress: 0,
          towerProgress: 1,
          dawnProgress: 1,
        },
      };
    }

    director.phaseElapsed += deltaSec;
    const rawT = clamp01(director.phaseElapsed / FINALE_RISING_DURATION_SEC);
    const e = easeInOutCubic(rawT);
    const pose: FinaleCameraPose = {
      azimuth:
        director.startPose.azimuth + (director.snappedAzimuth - director.startPose.azimuth) * e,
      polar: director.startPose.polar + (FINALE_TOP_POLAR - director.startPose.polar) * e,
      zoom: director.startPose.zoom + (topZoom - director.startPose.zoom) * e,
      centerX: FINALE_BOARD_CENTER_X,
      centerY: FINALE_TOP_CENTER_Y,
      centerZ: FINALE_BOARD_CENTER_Z,
    };

    return {
      nextPhase: rawT >= 1 ? 'bloom' : undefined,
      pose,
      visual: {
        active: true,
        phase: 'rising',
        polar: pose.polar,
        azimuth: pose.azimuth,
        topFactor: computeTopFactorFromPolar(pose.polar),
        brickOpacity: computeBrickOpacityFromPolar(pose.polar),
        bloomProgress: 0,
        towerProgress: 1,
        dawnProgress: 1,
      },
    };
  }

  if (phase === 'bloom') {
    const fixedPose: FinaleCameraPose = {
      azimuth: director.snappedAzimuth,
      polar: FINALE_TOP_POLAR,
      zoom: topZoom,
      centerX: FINALE_BOARD_CENTER_X,
      centerY: FINALE_TOP_CENTER_Y,
      centerZ: FINALE_BOARD_CENTER_Z,
    };

    if (deterministicMode) {
      return {
        pose: fixedPose,
        visual: {
          active: true,
          phase: 'bloom',
          polar: FINALE_TOP_POLAR,
          azimuth: director.snappedAzimuth,
          topFactor: 1,
          brickOpacity: FINALE_TOP_BRICK_OPACITY,
          bloomProgress: 1,
          towerProgress: 1,
          dawnProgress: 1,
        },
      };
    }

    director.phaseElapsed += deltaSec;
    const rawT = clamp01(director.phaseElapsed / FINALE_BLOOM_DURATION_SEC);
    return {
      nextPhase: rawT >= 1 ? 'showcase' : undefined,
      pose: fixedPose,
      visual: {
        active: true,
        phase: 'bloom',
        polar: FINALE_TOP_POLAR,
        azimuth: director.snappedAzimuth,
        topFactor: 1,
        brickOpacity: FINALE_TOP_BRICK_OPACITY,
        bloomProgress: easeOutCubic(rawT),
        towerProgress: 1,
        dawnProgress: 1,
      },
    };
  }

  // 'showcase' or 'hidden': user drives camera polar/azimuth/zoom freely via CameraRig
  return {
    visual: {
      active: true,
      phase,
      polar: currentPose.polar,
      azimuth: currentPose.azimuth,
      topFactor: computeTopFactorFromPolar(currentPose.polar),
      brickOpacity: computeBrickOpacityFromPolar(currentPose.polar),
      bloomProgress: computeShowcaseBloomFromPolar(currentPose.polar),
      towerProgress: 1,
      dawnProgress: 1,
    },
  };
}
