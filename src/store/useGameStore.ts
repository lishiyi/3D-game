import { create } from 'zustand';
import { applyAction, calcStars, deriveWorld, initState } from '../core/engine';
import { cloneGameState, coordEquals } from '../core/grid';
import {
  computeReachable,
  getReachableBlockPushDirs,
  getReachablePrismStandPositions,
} from '../core/pathfinding';
import { canonicalStateKey, solveFromState } from '../core/solver';
import {
  REJECT_MESSAGES,
  type Coord3D,
  type DerivedWorld,
  type Dir,
  type GameState,
  type LevelDefinition,
  type RejectReason,
  type SolutionStep,
  type SolverResult,
  type StarRating,
} from '../core/types';
import { getLevelById, LEVELS } from '../levels';

const STORAGE_KEY = 'helio-terrarium-stars-v1';

function readStoredStars(): Record<string, StarRating> {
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
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stars));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export interface RejectToast {
  id: number;
  reason: RejectReason;
  message: string;
}

export interface PendingPrismSelection {
  prismId: string;
  standPositions: Coord3D[];
}

export interface PendingBlockPush {
  blockId: string;
  dirs: Dir[];
}

interface GameStore {
  level: LevelDefinition;
  isCustomLevel: boolean;
  state: GameState;
  world: DerivedWorld;
  undoStack: GameState[];
  isIdle: boolean;
  lastPath: Coord3D[];
  rejectToast: RejectToast | null;
  solverResult: SolverResult;
  hintStep: SolutionStep | null;
  pendingPrismSelection: PendingPrismSelection | null;
  pendingBlockPush: PendingBlockPush | null;
  completedStars: Record<string, StarRating>;

  loadLevel: (levelId: string) => void;
  loadCustomLevel: (level: LevelDefinition) => void;
  moveTo: (target: Coord3D) => boolean;
  interactPrism: (prismId: string, explicitStandPos?: Coord3D) => boolean;
  interactBlock: (blockId: string, explicitDir?: Dir) => boolean;
  undo: () => boolean;
  resetLevel: () => void;
  requestHint: () => void;
  clearSelections: () => void;
  dismissToast: () => void;
}

let toastSeq = 0;

function makeLevelBundle(level: LevelDefinition) {
  const state = initState(level);
  const world = deriveWorld(level, state);
  const solverResult = solveFromState(level, state);
  return { state, world, solverResult };
}

const initialLevel = LEVELS[0]!;
const initialBundle = makeLevelBundle(initialLevel);

export const useGameStore = create<GameStore>((set, get) => ({
  level: initialLevel,
  isCustomLevel: false,
  state: initialBundle.state,
  world: initialBundle.world,
  undoStack: [],
  isIdle: true,
  lastPath: [],
  rejectToast: null,
  solverResult: initialBundle.solverResult,
  hintStep: null,
  pendingPrismSelection: null,
  pendingBlockPush: null,
  completedStars: readStoredStars(),

  loadLevel: (levelId) => {
    const found = getLevelById(levelId);
    if (!found) return;
    const bundle = makeLevelBundle(found);
    set({
      level: found,
      isCustomLevel: false,
      state: bundle.state,
      world: bundle.world,
      undoStack: [],
      lastPath: [],
      rejectToast: null,
      solverResult: bundle.solverResult,
      hintStep: null,
      pendingPrismSelection: null,
      pendingBlockPush: null,
    });
  },

  loadCustomLevel: (level) => {
    const bundle = makeLevelBundle(level);
    set({
      level,
      isCustomLevel: true,
      state: bundle.state,
      world: bundle.world,
      undoStack: [],
      lastPath: [],
      rejectToast: null,
      solverResult: bundle.solverResult,
      hintStep: null,
      pendingPrismSelection: null,
      pendingBlockPush: null,
    });
  },

  moveTo: (target) => {
    const { level, state, completedStars, isCustomLevel } = get();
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

    // Plain move: 0 move cost, NOT pushed onto undoStack
    set({
      state: res.state,
      world: res.world,
      lastPath: res.path ?? [],
      hintStep: null,
      pendingPrismSelection: null,
      pendingBlockPush: null,
      completedStars: nextStars,
    });
    return true;
  },

  interactPrism: (prismId, explicitStandPos) => {
    const { level, state, world, undoStack, completedStars, isCustomLevel } = get();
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

    set({
      state: res.state,
      world: res.world,
      undoStack: [...undoStack, preSnapshot],
      lastPath: res.path ?? [],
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
    const { level, state, world, undoStack, completedStars, isCustomLevel } = get();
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
        });
        return false;
      }

      if (reachableDirs.length > 1) {
        // Filter to valid directions first; if multiple are valid, prompt user to pick direction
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
          // All reachable directions roll back: show direction picker so player sees or trigger first rollback reason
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

    set({
      state: res.state,
      world: res.world,
      undoStack: [...undoStack, preSnapshot],
      lastPath: res.path ?? [],
      solverResult,
      hintStep: null,
      pendingPrismSelection: null,
      pendingBlockPush: null,
      rejectToast: null,
      completedStars: nextStars,
    });
    return true;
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
      lastPath: [],
      solverResult,
      hintStep: null,
      pendingPrismSelection: null,
      pendingBlockPush: null,
      rejectToast: null,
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
      lastPath: [],
      rejectToast: null,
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
