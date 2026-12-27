import * as THREE from 'three';
import { solveFromState } from '../core/solver';
import type { Coord3D, SolverResult } from '../core/types';
import { useGameStore, type DebugCameraPreset } from '../store/useGameStore';

export interface GameDebugStateSnapshot {
  levelId: string;
  moves: number;
  playerPos: [number, number, number];
  litCount: number;
  isWon: boolean;
  isIdle: boolean;
  solverStatus: 'solvable' | 'unsolvable' | 'unknown';
}

export interface GameDebugBridge {
  loadLevel: (levelId: string) => void;
  setCameraPreset: (preset: DebugCameraPreset) => void;
  setDeterministicMode: (enabled: boolean) => void;
  getState: () => GameDebugStateSnapshot;
  isIdle: () => boolean;
  waitForIdle: (timeoutMs?: number) => Promise<void>;
  solveCurrentLevel: () => SolverResult;
  applyDebugSolutionStep: () => boolean;
  projectWorldPoint: (pos: Coord3D) => { x: number; y: number } | null;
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

function createDebugBridge(): GameDebugBridge {
  return {
    loadLevel: (levelId: string) => {
      useGameStore.getState().loadLevel(levelId);
    },
    setCameraPreset: (preset: DebugCameraPreset) => {
      useGameStore.getState().setCameraPreset(preset);
    },
    setDeterministicMode: (enabled: boolean) => {
      useGameStore.getState().setDeterministicMode(enabled);
    },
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
        solverStatus: store.solverResult.status,
      };
    },
    isIdle: () => useGameStore.getState().isIdle,
    waitForIdle: (timeoutMs = 5000) => {
      if (useGameStore.getState().isIdle) {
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
      return useGameStore.getState().applyDebugSolutionStep();
    },
    projectWorldPoint,
  };
}

export function installDebugBridge(): () => void {
  if (typeof window === 'undefined' || !isDebugBridgeEnabled()) return () => {};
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
