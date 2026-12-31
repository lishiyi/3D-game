import { isTestModeUrl } from '../store/persistence';
import { requestRenderWake } from './renderScheduler';

export type HapticKind = 'tap' | 'rotate' | 'push' | 'drop' | 'undo' | 'reject' | 'win';

const HAPTIC_PATTERNS: Readonly<Record<HapticKind, number | number[]>> = {
  tap: 6,
  rotate: 10,
  push: 14,
  drop: [10, 26, 18],
  undo: 8,
  reject: [12, 30, 12],
  win: [12, 38, 16, 38, 22],
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Lightweight tactile vibration helper (graceful no-op on iOS Safari, desktop,
 * reduced-motion, or ?testMode=1).
 */
export function triggerHaptic(kind: HapticKind, deterministicMode = false): void {
  if (deterministicMode || isTestModeUrl() || prefersReducedMotion()) return;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(HAPTIC_PATTERNS[kind]);
  } catch {
    // Ignore browser autoplay/permission blocks on vibrate
  }
}

export interface TapRippleState {
  id: number;
  pos: [number, number, number];
  kind: 'move' | 'reject';
  startPerfMs: number;
}

let rippleSeq = 0;

export const tapRippleState: TapRippleState = {
  id: 0,
  pos: [0, 0, 0],
  kind: 'move',
  startPerfMs: 0,
};

export function emitTapRipple(
  pos: [number, number, number],
  kind: 'move' | 'reject' = 'move',
  deterministicMode = false,
): void {
  if (deterministicMode) return;
  tapRippleState.id = ++rippleSeq;
  tapRippleState.pos = [pos[0], pos[1], pos[2]];
  tapRippleState.kind = kind;
  tapRippleState.startPerfMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  requestRenderWake({ shadow: false, boostMs: 520 });
}

export interface LongPressChargeState {
  active: boolean;
  kind: 'prism' | 'splitter' | 'verticalPrism' | null;
  id: string | null;
  startPerfMs: number;
  delayMs: number;
  durationMs: number;
}

export const longPressChargeState: LongPressChargeState = {
  active: false,
  kind: null,
  id: null,
  startPerfMs: 0,
  delayMs: 90,
  durationMs: 300,
};

export function startLongPressCharge(
  kind: 'prism' | 'splitter' | 'verticalPrism',
  id: string,
  durationMs: number,
): void {
  longPressChargeState.active = true;
  longPressChargeState.kind = kind;
  longPressChargeState.id = id;
  longPressChargeState.startPerfMs =
    typeof performance !== 'undefined' ? performance.now() : Date.now();
  longPressChargeState.durationMs = durationMs;
}

export function clearLongPressCharge(id?: string): void {
  if (id !== undefined && longPressChargeState.id !== id) return;
  longPressChargeState.active = false;
  longPressChargeState.kind = null;
  longPressChargeState.id = null;
}

export function getLongPressChargeProgress(
  kind: 'prism' | 'splitter' | 'verticalPrism',
  id: string,
  nowPerfMs: number,
): number {
  if (
    !longPressChargeState.active ||
    longPressChargeState.kind !== kind ||
    longPressChargeState.id !== id
  ) {
    return 0;
  }
  const elapsed = nowPerfMs - longPressChargeState.startPerfMs;
  if (elapsed < longPressChargeState.delayMs) return 0;
  const span = Math.max(1, longPressChargeState.durationMs - longPressChargeState.delayMs);
  return Math.min(1, (elapsed - longPressChargeState.delayMs) / span);
}

/**
 * Live visual world position of the player avatar for smooth blending when
 * a new command interrupts an in-progress walk animation.
 */
export const avatarLivePos = {
  valid: false,
  levelId: '',
  x: 0,
  y: 0,
  z: 0,
};

/**
 * Coordinates desktop mouse cursor feedback across the 3D canvas without React re-renders.
 */
let canvasElement: HTMLElement | null = null;
let interactiveHoverCount = 0;
let cameraDragging = false;

function syncCanvasCursor(): void {
  if (!canvasElement) return;
  if (cameraDragging) {
    canvasElement.style.cursor = 'grabbing';
  } else if (interactiveHoverCount > 0) {
    canvasElement.style.cursor = 'pointer';
  } else {
    canvasElement.style.cursor = 'grab';
  }
}

export function registerCanvasCursorTarget(el: HTMLElement | null): void {
  canvasElement = el;
  interactiveHoverCount = 0;
  cameraDragging = false;
  syncCanvasCursor();
}

export function setCanvasCameraDragging(dragging: boolean): void {
  if (cameraDragging === dragging) return;
  cameraDragging = dragging;
  syncCanvasCursor();
}

export function adjustCanvasInteractiveHover(delta: 1 | -1): void {
  interactiveHoverCount = Math.max(0, interactiveHoverCount + delta);
  syncCanvasCursor();
}
