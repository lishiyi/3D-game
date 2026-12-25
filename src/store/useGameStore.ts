import { create } from 'zustand';
import { applyAction, calcStars, deriveWorld, initState } from '../core/engine';
import { cloneCoord, cloneGameState, coordEquals, stepCoord } from '../core/grid';
import {
  computeReachable,
  getReachableBlockPushDirs,
  getReachablePrismStandPositions,
} from '../core/pathfinding';
import { canonicalStateKey, solveFromState } from '../core/solver';
import {
  REJECT_MESSAGES,
  type CameraPreset,
  type Coord3D,
  type DerivedWorld,
  type Dir,
  type GameState,
  type LevelDefinition,
  type PrismFacing,
  type RejectReason,
  type SolutionStep,
  type SolverResult,
  type StarRating,
} from '../core/types';
import { getLevelById, LEVELS } from '../levels';

const STORAGE_KEY = 'helio-terrarium-stars-v1';
export const CURRENT_LEVEL_STORAGE_KEY = 'helio-terrarium:current-level';

function isTestModeUrl(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('testMode') === '1';
  } catch {
    return false;
  }
}

function readStoredStars(): Record<string, StarRating> {
  if (isTestModeUrl()) return {};
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(STORAGE_KEY);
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

function writeStoredStars(stars: Record<string, StarRating>): void {
  if (isTestModeUrl()) return;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stars));
  } catch {
    // Ignore storage quota or private-mode errors
  }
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

export function resolveInitialLevel(): LevelDefinition {
  const storedId = readStoredLevelId();
  if (storedId) {
    const found = getLevelById(storedId);
    if (found) return found;
  }
  return LEVELS[0]!;
}

export type DebugCameraPreset = CameraPreset | 'top';

export type CameraCommand =
  | { type: 'preset'; preset: DebugCameraPreset }
  | { type: 'rotateStep'; deltaQuarterTurns: 1 | -1 };

export interface RejectToast {
  id: number;
  reason: RejectReason;
  message: string;
}

export interface RejectShake {
  id: number;
  targetType: 'prism' | 'block' | 'player';
  targetId?: string;
}

export interface FirstPushAnchor {
  id: number;
  pos: Coord3D;
}

export interface PendingPrismSelection {
  prismId: string;
  standPositions: Coord3D[];
}

export interface PendingBlockPush {
  blockId: string;
  dirs: Dir[];
}

export interface PrismAnim {
  prismId: string;
  fromFacing: PrismFacing;
  toFacing: PrismFacing;
}

export interface BlockAnim {
  blockId: string;
  from: Coord3D;
  mid?: Coord3D;
  to: Coord3D;
}

export interface ActiveAnimation {
  id: number;
  kind: 'move' | 'rotatePrism' | 'pushBlock';
  playerPath: Coord3D[];
  preWorld: DerivedWorld;
  walkDurationSec: number;
  actionDurationSec: number;
  prismAnim?: PrismAnim;
  blockAnims: BlockAnim[];
}

export interface AnimationClockState {
  animId: number;
  elapsed: number;
}

/**
 * Shared mutable clock updated inside R3F useFrame at 60fps without triggering React renders.
 */
export const animationClock: AnimationClockState = {
  animId: 0,
  elapsed: 0,
};

interface GameStore {
  level: LevelDefinition;
  isCustomLevel: boolean;
  state: GameState;
  world: DerivedWorld;
  undoStack: GameState[];
  isIdle: boolean;
  sceneMounted: boolean;
  deterministicMode: boolean;
  cameraPreset: DebugCameraPreset;
  cameraCommandSeq: number;
  cameraCommand: CameraCommand | null;
  activeAnimation: ActiveAnimation | null;
  visualPhase: 'idle' | 'walk' | 'action';
  lastPath: Coord3D[];
  rejectToast: RejectToast | null;
  rejectShake: RejectShake | null;
  hasPushedInLevel: boolean;
  firstPushAnchor: FirstPushAnchor | null;
  solverResult: SolverResult;
  hintStep: SolutionStep | null;
  pendingPrismSelection: PendingPrismSelection | null;
  pendingBlockPush: PendingBlockPush | null;
  completedStars: Record<string, StarRating>;

  setSceneMounted: (mounted: boolean) => void;
  setDeterministicMode: (enabled: boolean) => void;
  setCameraPreset: (preset: DebugCameraPreset) => void;
  rotateCameraStep: (deltaQuarterTurns: 1 | -1) => void;
  setAnimationPhase: (animId: number, phase: 'action') => void;
  completeAnimation: (animId: number) => void;
  snapAnimationToIdle: () => void;
  clearFirstPushAnchor: () => void;
  clearRejectShake: () => void;

  loadLevel: (levelId: string) => void;
  loadCustomLevel: (level: LevelDefinition) => void;
  moveTo: (target: Coord3D) => boolean;
  interactPrism: (prismId: string, explicitStandPos?: Coord3D) => boolean;
  interactBlock: (blockId: string, explicitDir?: Dir) => boolean;
  applyDebugSolutionStep: () => boolean;
  undo: () => boolean;
  resetLevel: () => void;
  requestHint: () => void;
  clearSelections: () => void;
  dismissToast: () => void;
}

let toastSeq = 0;
let animSeq = 0;
let shakeSeq = 0;
let anchorSeq = 0;
let cameraSeq = 0;

function makeLevelBundle(level: LevelDefinition) {
  const state = initState(level);
  const world = deriveWorld(level, state);
  const solverResult = solveFromState(level, state);
  return { state, world, solverResult };
}

function buildBlockAnims(
  prevState: GameState,
  nextState: GameState,
  pushed?: { blockId: string; dir: Dir },
): BlockAnim[] {
  const anims: BlockAnim[] = [];
  for (const nextB of nextState.blocks) {
    const prevB = prevState.blocks.find((b) => b.id === nextB.id);
    if (!prevB || coordEquals(prevB.pos, nextB.pos)) continue;
    let mid: Coord3D | undefined;
    if (pushed && pushed.blockId === nextB.id) {
      const pushedPos = stepCoord(prevB.pos, pushed.dir);
      if (!coordEquals(pushedPos, nextB.pos)) {
        mid = pushedPos;
      }
    }
    anims.push({
      blockId: nextB.id,
      from: cloneCoord(prevB.pos),
      mid,
      to: cloneCoord(nextB.pos),
    });
  }
  return anims;
}

function createAnimationPayload(
  sceneMounted: boolean,
  deterministicMode: boolean,
  kind: ActiveAnimation['kind'],
  playerPath: Coord3D[],
  preWorld: DerivedWorld,
  prismAnim?: PrismAnim,
  blockAnims: BlockAnim[] = [],
): { activeAnimation: ActiveAnimation | null; visualPhase: 'idle' | 'walk' | 'action'; isIdle: boolean } {
  if (!sceneMounted) {
    return { activeAnimation: null, visualPhase: 'idle', isIdle: true };
  }

  const steps = Math.max(0, playerPath.length - 1);
  const speedScale = deterministicMode ? 0.35 : 1;
  const walkDurationSec = steps > 0 ? Math.min(0.9, Math.max(0.11, steps * 0.115)) * speedScale : 0;

  let actionDurationSec = 0;
  if (kind === 'rotatePrism') {
    const hasDrop = blockAnims.length > 0;
    actionDurationSec = (hasDrop ? 0.34 : 0.22) * speedScale;
  } else if (kind === 'pushBlock') {
    const hasDrop = blockAnims.some((b) => b.mid !== undefined || b.from[1] !== b.to[1]);
    actionDurationSec = (hasDrop ? 0.36 : 0.22) * speedScale;
  }

  if (walkDurationSec <= 0 && actionDurationSec <= 0) {
    return { activeAnimation: null, visualPhase: 'idle', isIdle: true };
  }

  const id = ++animSeq;
  animationClock.animId = id;
  animationClock.elapsed = 0;

  return {
    activeAnimation: {
      id,
      kind,
      playerPath,
      preWorld,
      walkDurationSec,
      actionDurationSec,
      prismAnim,
      blockAnims,
    },
    visualPhase: walkDurationSec > 0 ? 'walk' : 'action',
    isIdle: false,
  };
}

const initialLevel = resolveInitialLevel();
const initialBundle = makeLevelBundle(initialLevel);

export const useGameStore = create<GameStore>((set, get) => ({
  level: initialLevel,
  isCustomLevel: false,
  state: initialBundle.state,
  world: initialBundle.world,
  undoStack: [],
  isIdle: true,
  sceneMounted: false,
  deterministicMode: isTestModeUrl(),
  cameraPreset: initialLevel.initialCameraPreset ?? 'iso-se',
  cameraCommandSeq: 0,
  cameraCommand: null,
  activeAnimation: null,
  visualPhase: 'idle',
  lastPath: [],
  rejectToast: null,
  rejectShake: null,
  hasPushedInLevel: false,
  firstPushAnchor: null,
  solverResult: initialBundle.solverResult,
  hintStep: null,
  pendingPrismSelection: null,
  pendingBlockPush: null,
  completedStars: readStoredStars(),

  setSceneMounted: (mounted) => {
    set((prev) => ({
      sceneMounted: mounted,
      ...(mounted ? {} : { activeAnimation: null, visualPhase: 'idle', isIdle: true }),
      ...(mounted && prev.activeAnimation === null ? { isIdle: true } : {}),
    }));
  },

  setDeterministicMode: (enabled) => {
    set({ deterministicMode: enabled });
  },

  setCameraPreset: (preset) => {
    set({
      cameraPreset: preset,
      cameraCommandSeq: ++cameraSeq,
      cameraCommand: { type: 'preset', preset },
    });
  },

  rotateCameraStep: (deltaQuarterTurns) => {
    set({
      cameraCommandSeq: ++cameraSeq,
      cameraCommand: { type: 'rotateStep', deltaQuarterTurns },
    });
  },

  setAnimationPhase: (animId, phase) => {
    const { activeAnimation, visualPhase } = get();
    if (!activeAnimation || activeAnimation.id !== animId || visualPhase === phase) return;
    set({ visualPhase: phase });
  },

  completeAnimation: (animId) => {
    const { activeAnimation } = get();
    if (!activeAnimation || activeAnimation.id !== animId) return;
    set({ activeAnimation: null, visualPhase: 'idle', isIdle: true });
  },

  snapAnimationToIdle: () => {
    const { activeAnimation } = get();
    if (!activeAnimation) return;
    set({ activeAnimation: null, visualPhase: 'idle', isIdle: true });
  },

  clearFirstPushAnchor: () => {
    set({ firstPushAnchor: null });
  },

  clearRejectShake: () => {
    set({ rejectShake: null });
  },

  loadLevel: (levelId) => {
    const found = getLevelById(levelId);
    if (!found) return;
    writeStoredLevelId(found.id);
    const bundle = makeLevelBundle(found);
    const preset: DebugCameraPreset = found.initialCameraPreset ?? 'iso-se';
    set({
      level: found,
      isCustomLevel: false,
      state: bundle.state,
      world: bundle.world,
      undoStack: [],
      isIdle: true,
      activeAnimation: null,
      visualPhase: 'idle',
      cameraPreset: preset,
      cameraCommandSeq: ++cameraSeq,
      cameraCommand: { type: 'preset', preset },
      lastPath: [],
      rejectToast: null,
      rejectShake: null,
      hasPushedInLevel: false,
      firstPushAnchor: null,
      solverResult: bundle.solverResult,
      hintStep: null,
      pendingPrismSelection: null,
      pendingBlockPush: null,
    });
  },

  loadCustomLevel: (level) => {
    const bundle = makeLevelBundle(level);
    const preset: DebugCameraPreset = level.initialCameraPreset ?? 'iso-se';
    set({
      level,
      isCustomLevel: true,
      state: bundle.state,
      world: bundle.world,
      undoStack: [],
      isIdle: true,
      activeAnimation: null,
      visualPhase: 'idle',
      cameraPreset: preset,
      cameraCommandSeq: ++cameraSeq,
      cameraCommand: { type: 'preset', preset },
      lastPath: [],
      rejectToast: null,
      rejectShake: null,
      hasPushedInLevel: false,
      firstPushAnchor: null,
      solverResult: bundle.solverResult,
      hintStep: null,
      pendingPrismSelection: null,
      pendingBlockPush: null,
    });
  },

  moveTo: (target) => {
    const { level, state, world, completedStars, isCustomLevel, sceneMounted, deterministicMode, isIdle } =
      get();
    if (!isIdle) {
      set({ activeAnimation: null, visualPhase: 'idle', isIdle: true });
    }

    if (coordEquals(state.playerPos, target)) {
      set({ pendingPrismSelection: null, pendingBlockPush: null });
      return true;
    }

    const res = applyAction(level, state, { type: 'move', target });
    if (!res.ok) {
      set({
        pendingPrismSelection: null,
        pendingBlockPush: null,
        rejectToast: {
          id: ++toastSeq,
          reason: res.reason,
          message: REJECT_MESSAGES[res.reason],
        },
        rejectShake: {
          id: ++shakeSeq,
          targetType: 'player',
        },
      });
      return false;
    }

    let nextStars = completedStars;
    if (res.state.isWon && !isCustomLevel) {
      const earned = calcStars(res.state.moves, level.parMoves);
      const prev = completedStars[level.id] ?? 0;
      if (earned > prev) {
        nextStars = { ...completedStars, [level.id]: earned };
        writeStoredStars(nextStars);
      }
    }

    const path = res.path ?? [];
    const anim = createAnimationPayload(sceneMounted, deterministicMode, 'move', path, world);

    // Plain move: 0 move cost, NOT pushed onto undoStack
    set({
      state: res.state,
      world: res.world,
      lastPath: path,
      activeAnimation: anim.activeAnimation,
      visualPhase: anim.visualPhase,
      isIdle: anim.isIdle,
      hintStep: null,
      pendingPrismSelection: null,
      pendingBlockPush: null,
      rejectToast: null,
      completedStars: nextStars,
    });
    return true;
  },

  interactPrism: (prismId, explicitStandPos) => {
    const {
      level,
      state,
      world,
      undoStack,
      completedStars,
      isCustomLevel,
      sceneMounted,
      deterministicMode,
      isIdle,
    } = get();
    if (!isIdle) {
      set({ activeAnimation: null, visualPhase: 'idle', isIdle: true });
    }

    const prism = level.prisms.find((p) => p.id === prismId);
    if (!prism) return false;

    let chosenStandPos = explicitStandPos;

    if (!chosenStandPos) {
      const bfs = computeReachable(level, world, state.playerPos);
      const standPositions = getReachablePrismStandPositions(bfs, prism.pos);
      if (standPositions.length === 0) {
        set({
          pendingPrismSelection: null,
          pendingBlockPush: null,
          rejectToast: {
            id: ++toastSeq,
            reason: 'UNREACHABLE',
            message: REJECT_MESSAGES.UNREACHABLE,
          },
          rejectShake: {
            id: ++shakeSeq,
            targetType: 'prism',
            targetId: prismId,
          },
        });
        return false;
      }

      if (standPositions.length > 1) {
        // Check if different reachable stand positions produce distinct post-rotation islands (cut-bridge)
        const distinctSucceeding: Array<{ pos: Coord3D; key: string }> = [];
        const seenKeys = new Set<string>();
        const succeedingAll: Coord3D[] = [];

        for (const pos of standPositions) {
          const trial = applyAction(level, state, {
            type: 'rotatePrism',
            prismId,
            standPos: pos,
          });
          if (!trial.ok) continue;
          succeedingAll.push(pos);
          const trialBfs = computeReachable(level, trial.world, trial.state.playerPos);
          const cKey = canonicalStateKey(level, trial.state, trialBfs.reachable);
          if (!seenKeys.has(cKey)) {
            seenKeys.add(cKey);
            distinctSucceeding.push({ pos, key: cKey });
          }
        }

        if (distinctSucceeding.length > 1) {
          set({
            pendingPrismSelection: { prismId, standPositions: succeedingAll },
            pendingBlockPush: null,
            hintStep: null,
          });
          return false;
        }

        chosenStandPos = succeedingAll[0] ?? standPositions[0];
      } else {
        chosenStandPos = standPositions[0];
      }
    }

    // Capture full GameState snapshot BEFORE auto-pathfinding begins (Undo semantics §3.4.4)
    const preSnapshot = cloneGameState(state);
    const fromFacing = state.prismFacings[prismId] ?? prism.facing;
    const res = applyAction(level, state, {
      type: 'rotatePrism',
      prismId,
      standPos: chosenStandPos,
    });

    if (!res.ok) {
      set({
        pendingPrismSelection: null,
        pendingBlockPush: null,
        rejectToast: {
          id: ++toastSeq,
          reason: res.reason,
          message: REJECT_MESSAGES[res.reason],
        },
        rejectShake: {
          id: ++shakeSeq,
          targetType: 'prism',
          targetId: prismId,
        },
      });
      return false;
    }

    const solverResult = solveFromState(level, res.state);
    let nextStars = completedStars;
    if (res.state.isWon && !isCustomLevel) {
      const earned = calcStars(res.state.moves, level.parMoves);
      const prev = completedStars[level.id] ?? 0;
      if (earned > prev) {
        nextStars = { ...completedStars, [level.id]: earned };
        writeStoredStars(nextStars);
      }
    }

    const toFacing = res.state.prismFacings[prismId] ?? prism.facing;
    const blockAnims = buildBlockAnims(state, res.state);
    const path = res.path ?? [];
    const anim = createAnimationPayload(
      sceneMounted,
      deterministicMode,
      'rotatePrism',
      path,
      world,
      { prismId, fromFacing, toFacing },
      blockAnims,
    );

    set({
      state: res.state,
      world: res.world,
      undoStack: [...undoStack, preSnapshot],
      lastPath: path,
      activeAnimation: anim.activeAnimation,
      visualPhase: anim.visualPhase,
      isIdle: anim.isIdle,
      solverResult,
      hintStep: null,
      pendingPrismSelection: null,
      pendingBlockPush: null,
      rejectToast: null,
      completedStars: nextStars,
    });
    return true;
  },

  interactBlock: (blockId, explicitDir) => {
    const {
      level,
      state,
      world,
      undoStack,
      completedStars,
      isCustomLevel,
      sceneMounted,
      deterministicMode,
      hasPushedInLevel,
      isIdle,
    } = get();
    if (!isIdle) {
      set({ activeAnimation: null, visualPhase: 'idle', isIdle: true });
    }

    const block = state.blocks.find((b) => b.id === blockId);
    if (!block) return false;

    let chosenDir = explicitDir;

    if (!chosenDir) {
      const bfs = computeReachable(level, world, state.playerPos);
      const reachableDirs = getReachableBlockPushDirs(bfs, block.pos);
      if (reachableDirs.length === 0) {
        set({
          pendingPrismSelection: null,
          pendingBlockPush: null,
          rejectToast: {
            id: ++toastSeq,
            reason: 'UNREACHABLE',
            message: REJECT_MESSAGES.UNREACHABLE,
          },
          rejectShake: {
            id: ++shakeSeq,
            targetType: 'block',
            targetId: blockId,
          },
        });
        return false;
      }

      if (reachableDirs.length > 1) {
        const validDirs = reachableDirs.filter(
          (dir) => applyAction(level, state, { type: 'pushBlock', blockId, dir }).ok,
        );
        if (validDirs.length > 1) {
          set({
            pendingBlockPush: { blockId, dirs: validDirs },
            pendingPrismSelection: null,
            hintStep: null,
          });
          return false;
        }
        if (validDirs.length === 1) {
          chosenDir = validDirs[0];
        } else {
          chosenDir = reachableDirs[0];
        }
      } else {
        chosenDir = reachableDirs[0];
      }
    }

    // Capture full GameState snapshot BEFORE auto-pathfinding begins (Undo semantics §3.4.4)
    const preSnapshot = cloneGameState(state);
    const res = applyAction(level, state, {
      type: 'pushBlock',
      blockId,
      dir: chosenDir!,
    });

    if (!res.ok) {
      set({
        pendingPrismSelection: null,
        pendingBlockPush: null,
        rejectToast: {
          id: ++toastSeq,
          reason: res.reason,
          message: REJECT_MESSAGES[res.reason],
        },
        rejectShake: {
          id: ++shakeSeq,
          targetType: 'block',
          targetId: blockId,
        },
      });
      return false;
    }

    const solverResult = solveFromState(level, res.state);
    let nextStars = completedStars;
    if (res.state.isWon && !isCustomLevel) {
      const earned = calcStars(res.state.moves, level.parMoves);
      const prev = completedStars[level.id] ?? 0;
      if (earned > prev) {
        nextStars = { ...completedStars, [level.id]: earned };
        writeStoredStars(nextStars);
      }
    }

    const blockAnims = buildBlockAnims(state, res.state, { blockId, dir: chosenDir! });
    const path = res.path ?? [];
    const anim = createAnimationPayload(
      sceneMounted,
      deterministicMode,
      'pushBlock',
      path,
      world,
      undefined,
      blockAnims,
    );

    set({
      state: res.state,
      world: res.world,
      undoStack: [...undoStack, preSnapshot],
      lastPath: path,
      activeAnimation: anim.activeAnimation,
      visualPhase: anim.visualPhase,
      isIdle: anim.isIdle,
      hasPushedInLevel: true,
      firstPushAnchor: hasPushedInLevel
        ? null
        : { id: ++anchorSeq, pos: cloneCoord(res.state.playerPos) },
      solverResult,
      hintStep: null,
      pendingPrismSelection: null,
      pendingBlockPush: null,
      rejectToast: null,
      completedStars: nextStars,
    });
    return true;
  },

  applyDebugSolutionStep: () => {
    const { solverResult, state, interactPrism, interactBlock, moveTo } = get();
    if (state.isWon) return false;
    if (solverResult.status !== 'solvable' || !solverResult.steps || solverResult.steps.length === 0) {
      return false;
    }
    const step = solverResult.steps[0]!;
    if (step.type === 'rotatePrism') {
      return interactPrism(step.prismId, step.standPos);
    }
    if (step.type === 'pushBlock') {
      return interactBlock(step.blockId, step.dir);
    }
    return moveTo(step.target);
  },

  undo: () => {
    const { level, undoStack } = get();
    if (undoStack.length === 0) return false;
    const prev = undoStack[undoStack.length - 1]!;
    const nextStack = undoStack.slice(0, -1);
    const restored = cloneGameState(prev);
    const world = deriveWorld(level, restored);
    const solverResult = solveFromState(level, restored);

    set({
      state: restored,
      world,
      undoStack: nextStack,
      isIdle: true,
      activeAnimation: null,
      visualPhase: 'idle',
      lastPath: [],
      solverResult,
      hintStep: null,
      pendingPrismSelection: null,
      pendingBlockPush: null,
      rejectToast: null,
      rejectShake: null,
      firstPushAnchor: null,
    });
    return true;
  },

  resetLevel: () => {
    const { level } = get();
    const bundle = makeLevelBundle(level);
    set({
      state: bundle.state,
      world: bundle.world,
      undoStack: [],
      isIdle: true,
      activeAnimation: null,
      visualPhase: 'idle',
      lastPath: [],
      rejectToast: null,
      rejectShake: null,
      hasPushedInLevel: false,
      firstPushAnchor: null,
      solverResult: bundle.solverResult,
      hintStep: null,
      pendingPrismSelection: null,
      pendingBlockPush: null,
    });
  },

  requestHint: () => {
    const { solverResult } = get();
    if (solverResult.status === 'solvable' && solverResult.steps && solverResult.steps.length > 0) {
      set({ hintStep: solverResult.steps[0]!, pendingPrismSelection: null, pendingBlockPush: null });
    }
  },

  clearSelections: () => {
    set({ pendingPrismSelection: null, pendingBlockPush: null });
  },

  dismissToast: () => {
    set({ rejectToast: null });
  },
}));
