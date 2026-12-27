/**
 * Mobile power-saving render & shadow-map scheduler for R3F frameloop="demand".
 * - Full 60fps during active interaction, camera inertia, cover/victory orbit, and gameplay animations.
 * - Smoothly downshifts to ~22-24fps after 1.8s of idle calm to keep ambient micro-motion while
 *   reducing mobile GPU heat & battery drain.
 * - Pauses rendering completely while document.hidden === true (visibilitychange).
 * - Updates shadow maps strictly on demand (autoUpdate = false) with zero idle shadow redraws.
 */

export const IDLE_BOOST_DURATION_MS = 1800;
export const IDLE_FRAME_INTERVAL_MS = 44; // ~22.7 fps in calm idle state (within 20-24 fps budget)

export type RenderScheduleMode = 'paused' | 'deterministic' | 'active' | 'idle-throttled';

export interface RenderDiagnostics {
  frameloop: 'demand';
  preserveDrawingBuffer: boolean;
  shadowAutoUpdate: boolean;
  mode: RenderScheduleMode;
  targetFps: number;
  shadowUpdates: number;
  pendingShadowFrames: number;
  totalFrames: number;
}

export interface RenderWakeOptions {
  shadow?: boolean;
  shadowFrames?: number;
  boostMs?: number;
}

type WakeListener = (opts: RenderWakeOptions) => void;

const listeners = new Set<WakeListener>();

let diagnostics: RenderDiagnostics = {
  frameloop: 'demand',
  preserveDrawingBuffer: false,
  shadowAutoUpdate: false,
  mode: 'active',
  targetFps: 60,
  shadowUpdates: 0,
  pendingShadowFrames: 0,
  totalFrames: 0,
};

export function subscribeRenderWake(listener: WakeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function requestRenderWake(opts: RenderWakeOptions = {}): void {
  for (const listener of listeners) {
    listener(opts);
  }
}

export function requestShadowUpdate(frames = 2): void {
  requestRenderWake({ shadow: true, shadowFrames: frames, boostMs: 400 });
}

export function updateRenderDiagnostics(partial: Partial<RenderDiagnostics>): void {
  diagnostics = { ...diagnostics, ...partial };
}

export function recordRenderedFrame(shadowUpdated: boolean): void {
  diagnostics.totalFrames += 1;
  if (shadowUpdated) {
    diagnostics.shadowUpdates += 1;
  }
}

export function getRenderDiagnostics(): RenderDiagnostics {
  return { ...diagnostics };
}
