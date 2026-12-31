import * as THREE from 'three';
import { solveFromState } from '../core/solver';
import type { Coord3D, SolverResult } from '../core/types';
import { useGameStore, type DebugCameraPreset, type FinalePhase } from '../store/useGameStore';
import { finaleVisualState, type FinaleVisualSnapshot } from './finaleCamera';
import {
  getRenderDiagnostics,
  requestRenderWake,
  type RenderDiagnostics,
} from './renderScheduler';
import { collectInteractiveBoundSamples } from './sceneUtils';

export interface GameDebugStateSnapshot {
  levelId: string;
  moves: number;
  playerPos: [number, number, number];
  litCount: number;
  isWon: boolean;
  isIdle: boolean;
  finalePhase: FinalePhase;
  solverStatus: 'solvable' | 'unsolvable' | 'unknown';
}

export interface InteractiveScreenBounds {
  levelId: string;
  viewport: { width: number; height: number };
  zoom: number;
  unitTilePx: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  sampleCount: number;
  goalTopY: number | null;
}

export interface GameDebugBridge {
  loadLevel: (levelId: string) => void;
  setCameraPreset: (preset: DebugCameraPreset) => void;
  setDeterministicMode: (enabled: boolean) => void;
  setFinalePhase: (phase: FinalePhase) => void;
  getFinaleVisualState: () => FinaleVisualSnapshot;
  getState: () => GameDebugStateSnapshot;
  isIdle: () => boolean;
  waitForIdle: (timeoutMs?: number) => Promise<void>;
  solveCurrentLevel: () => SolverResult;
  applyDebugSolutionStep: () => boolean;
  projectWorldPoint: (pos: Coord3D) => { x: number; y: number } | null;
  getInteractiveScreenBounds: () => InteractiveScreenBounds | null;
  getRenderDiagnostics: () => RenderDiagnostics;
}

declare global {
  interface Window {
    __GAME_DEBUG__?: GameDebugBridge;
  }
}

interface ViewportProjectionContext {
  camera: THREE.Camera;
  domElement: HTMLCanvasElement;
}

let projectionCtx: ViewportProjectionContext | null = null;

export function isDebugBridgeEnabled(): boolean {
  if (import.meta.env.DEV) return true;
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('debug') === '1' || params.get('testMode') === '1';
  } catch {
    return false;
  }
}

export function registerProjectionContext(ctx: ViewportProjectionContext | null): void {
  if (ctx !== null && !isDebugBridgeEnabled()) return;
  projectionCtx = ctx;
}

function projectWorldPoint(pos: Coord3D): { x: number; y: number } | null {
  if (!projectionCtx) return null;
  const { camera, domElement } = projectionCtx;
  camera.updateMatrixWorld();
  const rect = domElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;

  const projected = new THREE.Vector3(pos[0], pos[1], pos[2]).project(camera);
  return {
    x: rect.left + ((projected.x + 1) / 2) * rect.width,
    y: rect.top + ((-projected.y + 1) / 2) * rect.height,
  };
}

function getInteractiveScreenBounds(): InteractiveScreenBounds | null {
  if (!projectionCtx) return null;
  const { camera, domElement } = projectionCtx;
  camera.updateMatrixWorld();
  const rect = domElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;

  const level = useGameStore.getState().level;
  const samples = collectInteractiveBoundSamples(level);
  const v = new THREE.Vector3();

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let goalTopY: number | null = null;

  for (const sample of samples) {
    v.set(sample.point[0], sample.point[1], sample.point[2]).project(camera);
    const sx = rect.left + ((v.x + 1) / 2) * rect.width;
    const sy = rect.top + ((-v.y + 1) / 2) * rect.height;
    if (sx < minX) minX = sx;
    if (sx > maxX) maxX = sx;
    if (sy < minY) minY = sy;
    if (sy > maxY) maxY = sy;
    if (sample.kind === 'goal') {
      goalTopY = goalTopY === null ? sy : Math.min(goalTopY, sy);
    }
  }

  const zoom = (camera as THREE.OrthographicCamera).zoom ?? 1;
  return {
    levelId: level.id,
    viewport: { width: rect.width, height: rect.height },
    zoom,
    unitTilePx: zoom,
    minX,
    maxX,
    minY,
    maxY,
    sampleCount: samples.length,
    goalTopY,
  };
}

function createDebugBridge(): GameDebugBridge {
  return {
    loadLevel: (levelId: string) => {
      useGameStore.getState().loadLevel(levelId);
      requestRenderWake({ shadow: true, shadowFrames: 2 });
    },
    setCameraPreset: (preset: DebugCameraPreset) => {
      useGameStore.getState().setCameraPreset(preset);
      requestRenderWake({ shadow: false });
    },
    setDeterministicMode: (enabled: boolean) => {
      useGameStore.getState().setDeterministicMode(enabled);
      requestRenderWake({ shadow: true, shadowFrames: 2 });
    },
    setFinalePhase: (phase: FinalePhase) => {
      if (phase !== 'idle') {
        void import('./FinaleLotusScene');
      }
      useGameStore.getState().setFinalePhase(phase);
      requestRenderWake({ shadow: true, shadowFrames: 2 });
    },
    getFinaleVisualState: () => ({ ...finaleVisualState }),
    getState: () => {
      const store = useGameStore.getState();
      return {
        levelId: store.level.id,
        moves: store.state.moves,
        playerPos: [
          store.state.playerPos[0],
          store.state.playerPos[1],
          store.state.playerPos[2],
        ],
        litCount: store.world.litCoords.size,
        isWon: store.state.isWon,
        isIdle: store.isIdle,
        finalePhase: store.finalePhase,
        solverStatus: store.solverResult.status,
      };
    },
    isIdle: () => useGameStore.getState().isIdle,
    waitForIdle: (timeoutMs = 5000) => {
      if (useGameStore.getState().isIdle) {
        requestRenderWake({ shadow: false, boostMs: 0 });
        return new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        });
      }
      return new Promise<void>((resolve, reject) => {
        let settled = false;
        const timer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          unsub();
          reject(new Error(`waitForIdle timed out after ${timeoutMs}ms`));
        }, timeoutMs);

        const unsub = useGameStore.subscribe((state) => {
          if (!settled && state.isIdle) {
            settled = true;
            window.clearTimeout(timer);
            unsub();
            requestRenderWake({ shadow: true, shadowFrames: 1, boostMs: 0 });
            // Wait two animation frames so R3F renders the settled visual state
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          }
        });
      });
    },
    solveCurrentLevel: () => {
      const store = useGameStore.getState();
      return solveFromState(store.level, store.state);
    },
    applyDebugSolutionStep: () => {
      const ok = useGameStore.getState().applyDebugSolutionStep();
      if (ok) {
        requestRenderWake({ shadow: true, shadowFrames: 2 });
      }
      return ok;
    },
    projectWorldPoint,
    getInteractiveScreenBounds,
    getRenderDiagnostics,
  };
}

export function installDebugBridge(): () => void {
  if (typeof window === 'undefined' || !isDebugBridgeEnabled()) return () => {};
  void import('./CameraRig');
  void import('./InteractiveLayer');
  void import('./BeamRenderer');
  void import('./GoalTorii');
  void import('./PlayerAvatar');
  void import('./HintGuideOverlay');
  void import('./Phase2Mechanisms');
  void import('./VerticalPrismMesh');
  void import('./InkstoneBlock');
  void import('./AtmosphereParticles');
  void import('./BonsaiDecorations');
  const bridge = createDebugBridge();
  window.__GAME_DEBUG__ = bridge;
  return () => {
    if (window.__GAME_DEBUG__ === bridge) {
      delete window.__GAME_DEBUG__;
    }
  };
}
