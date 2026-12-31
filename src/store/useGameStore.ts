import { create } from 'zustand';
import { applyAction, calcStars, deriveWorld, initState } from '../core/engine';
import {
  cloneCoord,
  cloneGameState,
  coordEquals,
  coordKey,
  DIR_VECTORS,
  isMirrorBlockKind,
  stepCoord,
} from '../core/grid';
import { previewNextRotation } from '../core/optics';
import {
  computeReachable,
  getReachableBlockPushDirs,
  getReachablePrismStandPositions,
} from '../core/pathfinding';
import { canonicalStateKey, computeStateHash, solveFromState } from '../core/solver';
import {
  isGrandFinale,
  REJECT_MESSAGES,
  type CameraPreset,
  type Coord3D,
  type DerivedWorld,
  type Dir,
  type GameState,
  type LevelDefinition,
  type PrismFacing,
  type RejectReason,
  type RotationPreviewResult,
  type RotationPreviewTarget,
  type SolutionStep,
  type SolverResult,
  type StarRating,
} from '../core/types';
import {
  cycleAudioMode as cycleClientAudioMode,
  isBgmEnabled as isClientBgmEnabled,
  isSfxEnabled as isClientSfxEnabled,
  playBridgeChange,
  playFinaleWin,
  playLiftMove,
  playPushBlock,
  playReject,
  playRotatePrism,
  playRotateSplitter,
  playUndo,
  playWin,
  setAudioTestMode,
  setBgmEnabled as setClientBgmEnabled,
  setSfxEnabled as setClientSfxEnabled,
  subscribeAudioState,
  syncBgmContext,
  syncBgmTheme,
  unlockAudio,
  type AudioMode,
} from '../audio/client';
import { getLevelById, GRAND_FINALE_LEVEL_ID } from '../levels';
import {
  prefersReducedMotion,
  resetFinaleVisualState,
  type FinalePhase,
} from '../scene/finaleVisualState';
import { emitTapRipple, triggerHaptic } from '../scene/interactionFeedback';
import { applyThemeToDocument, getNextThemeId, type ThemeId } from '../scene/themes';
import { invalidateSolverRequests, scheduleSolverCheck } from '../workers/solverClient';
import {
  CURRENT_LEVEL_STORAGE_KEY,
  evaluateBestMovesRecord,
  evaluateEarnedStars,
  isTestModeUrl,
  readStoredBestMoves,
  readStoredLevelId,
  readStoredSeenTips,
  readStoredStars,
  readStoredTheme,
  resolveInitialLevel,
  resolveInitialShowCover,
  writeStoredBestMoves,
  writeStoredLevelId,
  writeStoredSeenTips,
  writeStoredStars,
  writeStoredTheme,
} from './persistence';

export { CURRENT_LEVEL_STORAGE_KEY, readStoredLevelId, writeStoredLevelId, resolveInitialLevel };
export type { FinalePhase };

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
  targetType: 'prism' | 'splitter' | 'verticalPrism' | 'block' | 'player';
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

export interface PendingSplitterSelection {
  splitterId: string;
  standPositions: Coord3D[];
}

export interface PendingVerticalPrismSelection {
  verticalPrismId: string;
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

export interface SplitterAnim {
  splitterId: string;
  fromFacing: PrismFacing;
  toFacing: PrismFacing;
}

export interface VerticalPrismAnim {
  verticalPrismId: string;
  fromFacing: PrismFacing;
  toFacing: PrismFacing;
}

export interface LiftAnim {
  liftKey: string;
  pos: Coord3D;
  fromRaised: boolean;
  toRaised: boolean;
}

export interface PlayerLiftAnim {
  from: Coord3D;
  to: Coord3D;
}

export interface BlockAnim {
  blockId: string;
  from: Coord3D;
  mid?: Coord3D;
  to: Coord3D;
  isLiftCarry?: boolean;
  isMirror?: boolean;
}

export interface ActiveAnimation {
  id: number;
  kind: 'move' | 'rotatePrism' | 'rotateSplitter' | 'rotateVerticalPrism' | 'pushBlock';
  playerPath: Coord3D[];
  preWorld: DerivedWorld;
  walkDurationSec: number;
  actionDurationSec: number;
  actionTargetPos?: Coord3D;
  prismAnim?: PrismAnim;
  splitterAnim?: SplitterAnim;
  verticalPrismAnim?: VerticalPrismAnim;
  liftAnims: LiftAnim[];
  playerLiftAnim?: PlayerLiftAnim;
  blockAnims: BlockAnim[];
  pendingWinSfx?: boolean;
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

export interface BeamPreviewState {
  kind: 'prism' | 'splitter' | 'verticalPrism';
  id: string;
  preview: RotationPreviewResult;
}

export type HintTier = 0 | 1 | 2;

export interface WinRecordSummary {
  levelId: string;
  moves: number;
  bestMoves: number;
  isNewBestMoves: boolean;
  isOptimal: boolean;
  earnedStars: StarRating;
  usedExplicitHint: boolean;
}

interface GameStore {
  level: LevelDefinition;
  isCustomLevel: boolean;
  state: GameState;
  world: DerivedWorld;
  undoStack: GameState[];
  isIdle: boolean;
  hasBufferedInput: boolean;
  resetRecoverableSeq: number;
  sceneMounted: boolean;
  deterministicMode: boolean;
  theme: ThemeId;
  bgmEnabled: boolean;
  sfxEnabled: boolean;
  showCover: boolean;
  levelDrawerOpen: boolean;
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
  solverPending: boolean;
  hintStep: SolutionStep | null;
  hintTier: HintTier;
  usedExplicitHint: boolean;
  seenTips: Record<string, true>;
  dismissedOnboarding: Record<string, true>;
  beamPreview: BeamPreviewState | null;
  pendingPrismSelection: PendingPrismSelection | null;
  pendingSplitterSelection: PendingSplitterSelection | null;
  pendingVerticalPrismSelection: PendingVerticalPrismSelection | null;
  pendingBlockPush: PendingBlockPush | null;
  completedStars: Record<string, StarRating>;
  bestMoves: Record<string, number>;
  lastWinSummary: WinRecordSummary | null;
  finalePhase: FinalePhase;
  finaleReplayMode: boolean;
  finaleEnteredAtMs: number;

  setSceneMounted: (mounted: boolean) => void;
  setDeterministicMode: (enabled: boolean) => void;
  setTheme: (theme: ThemeId) => void;
  cycleTheme: () => ThemeId;
  setBgmEnabled: (enabled: boolean) => void;
  setSfxEnabled: (enabled: boolean) => void;
  cycleAudioMode: () => AudioMode;
  setShowCover: (show: boolean) => void;
  enterFromCover: (openLevelDrawer?: boolean) => void;
  setLevelDrawerOpen: (open: boolean) => void;
  setFinalePhase: (phase: FinalePhase) => void;
  enterFinaleShowcase: (opts?: {
    replay?: boolean;
    targetPhase?: Exclude<FinalePhase, 'idle'>;
  }) => void;
  skipFinaleSequence: () => void;
  toggleFinaleUiHidden: () => void;
  exitFinaleSequence: () => void;
  markTipSeen: (tipId: string) => void;
  dismissOnboarding: (levelId: string) => void;
  setBeamPreview: (target: RotationPreviewTarget) => void;
  clearBeamPreview: () => void;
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
  interactSplitter: (splitterId: string, explicitStandPos?: Coord3D) => boolean;
  interactVerticalPrism: (verticalPrismId: string, explicitStandPos?: Coord3D) => boolean;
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
let resetRecoverSeq = 0;
let lastActionSfxAnimId = 0;
let bufferedInput: (() => void) | null = null;
let resetRecoveryMeta: {
  stackIndex: number;
  prevUndoStack: GameState[];
  prevUsedExplicitHint: boolean;
  prevHasPushedInLevel: boolean;
} | null = null;

function clearBufferedInput(set?: (partial: Partial<GameStore>) => void): void {
  bufferedInput = null;
  set?.({ hasBufferedInput: false });
}

function getRipplePos(level: LevelDefinition, coord: Coord3D): [number, number, number] {
  const isStair = level.tiles.some((t) => t.type === 'stair' && coordEquals(t.pos, coord));
  return [coord[0], isStair ? coord[1] + 0.5 : coord[1], coord[2]];
}

function computeWinRecords(params: {
  level: LevelDefinition;
  nextState: GameState;
  prevWon: boolean;
  isCustomLevel: boolean;
  usedExplicitHint: boolean;
  completedStars: Record<string, StarRating>;
  bestMoves: Record<string, number>;
  prevSummary: WinRecordSummary | null;
}): {
  completedStars: Record<string, StarRating>;
  bestMoves: Record<string, number>;
  lastWinSummary: WinRecordSummary | null;
} {
  const {
    level,
    nextState,
    prevWon,
    isCustomLevel,
    usedExplicitHint,
    completedStars,
    bestMoves,
    prevSummary,
  } = params;
  if (!nextState.isWon) {
    return { completedStars, bestMoves, lastWinSummary: prevSummary };
  }
  const rawStars = calcStars(nextState.moves, level.parMoves);
  const earned = evaluateEarnedStars(rawStars, usedExplicitHint);
  if (isCustomLevel) {
    return {
      completedStars,
      bestMoves,
      lastWinSummary: {
        levelId: level.id,
        moves: nextState.moves,
        bestMoves: nextState.moves,
        isNewBestMoves: false,
        isOptimal: nextState.moves <= level.parMoves,
        earnedStars: earned,
        usedExplicitHint,
      },
    };
  }
  if (prevWon && prevSummary && prevSummary.levelId === level.id) {
    return { completedStars, bestMoves, lastWinSummary: prevSummary };
  }

  let nextStars = completedStars;
  const prevStars = completedStars[level.id] ?? 0;
  if (earned > prevStars) {
    nextStars = { ...completedStars, [level.id]: earned };
    writeStoredStars(nextStars);
  }

  let nextBestMoves = bestMoves;
  const evalBest = evaluateBestMovesRecord(bestMoves[level.id], nextState.moves, level.parMoves);
  if (evalBest.isNewBestMoves) {
    nextBestMoves = { ...bestMoves, [level.id]: evalBest.bestMoves };
    writeStoredBestMoves(nextBestMoves);
  }

  return {
    completedStars: nextStars,
    bestMoves: nextBestMoves,
    lastWinSummary: {
      levelId: level.id,
      moves: nextState.moves,
      bestMoves: evalBest.bestMoves,
      isNewBestMoves: evalBest.isNewBestMoves,
      isOptimal: evalBest.isOptimal,
      earnedStars: earned,
      usedExplicitHint,
    },
  };
}

function triggerActionSfx(
  level: LevelDefinition,
  preWorld: DerivedWorld,
  postWorld: DerivedWorld,
  kind: ActiveAnimation['kind'],
  liftAnims: LiftAnim[],
  blockAnims: BlockAnim[],
  deterministicMode = false,
): void {
  if (kind === 'rotatePrism' || kind === 'rotateVerticalPrism') {
    playRotatePrism();
    triggerHaptic('rotate', deterministicMode);
  } else if (kind === 'rotateSplitter') {
    playRotateSplitter();
    triggerHaptic('rotate', deterministicMode);
  } else if (kind === 'pushBlock') {
    const hasDrop = blockAnims.some(
      (b) => b.mid !== undefined || (!b.isLiftCarry && b.to[1] < b.from[1]),
    );
    const hasMirror = blockAnims.some((b) => Boolean(b.isMirror));
    playPushBlock(hasDrop, hasMirror);
    triggerHaptic(hasDrop ? 'drop' : 'push', deterministicMode);
  }

  let lightOn = false;
  let lightOff = false;
  let shadowOn = false;
  let shadowOff = false;
  for (const tile of level.tiles) {
    if (tile.type !== 'lightBridge' && tile.type !== 'shadowBridge') continue;
    const key = coordKey(tile.pos);
    const wasReal = preWorld.activeBridges.has(key);
    const isReal = postWorld.activeBridges.has(key);
    if (wasReal === isReal) continue;
    if (tile.type === 'lightBridge') {
      if (isReal) lightOn = true;
      else lightOff = true;
    } else {
      if (isReal) shadowOn = true;
      else shadowOff = true;
    }
  }
  if (lightOn) playBridgeChange('light', true);
  if (lightOff) playBridgeChange('light', false);
  if (shadowOn) playBridgeChange('shadow', true);
  if (shadowOff) playBridgeChange('shadow', false);

  const anyLiftRaised = liftAnims.some((l) => l.toRaised);
  const anyLiftLowered = liftAnims.some((l) => !l.toRaised);
  if (anyLiftRaised) playLiftMove(true);
  if (anyLiftLowered) playLiftMove(false);
}

function flushInterruptedAnimationSfx(store: GameStore): void {
  const anim = store.activeAnimation;
  if (!anim || anim.actionDurationSec <= 0 || lastActionSfxAnimId === anim.id) return;
  lastActionSfxAnimId = anim.id;
  triggerActionSfx(
    store.level,
    anim.preWorld,
    store.world,
    anim.kind,
    anim.liftAnims,
    anim.blockAnims,
    store.deterministicMode,
  );
}

function makeLevelBundle(level: LevelDefinition) {
  const state = initState(level);
  const world = deriveWorld(level, state);
  const solverResult = solveFromState(level, state);
  return { state, world, solverResult };
}

function buildLiftAnims(
  level: LevelDefinition,
  prevState: GameState,
  nextState: GameState,
): LiftAnim[] {
  const anims: LiftAnim[] = [];
  for (const tile of level.tiles) {
    if (tile.type !== 'lightLift') continue;
    const liftKey = coordKey(tile.pos);
    const fromRaised = Boolean(prevState.liftStates[liftKey]);
    const toRaised = Boolean(nextState.liftStates[liftKey]);
    if (fromRaised !== toRaised) {
      anims.push({
        liftKey,
        pos: cloneCoord(tile.pos),
        fromRaised,
        toRaised,
      });
    }
  }
  return anims;
}

function buildPlayerLiftAnim(path: Coord3D[], nextPlayerPos: Coord3D): PlayerLiftAnim | undefined {
  const standPos = path.length > 0 ? path[path.length - 1]! : undefined;
  if (!standPos || coordEquals(standPos, nextPlayerPos)) return undefined;
  return {
    from: cloneCoord(standPos),
    to: cloneCoord(nextPlayerPos),
  };
}

function buildBlockAnims(
  prevState: GameState,
  nextState: GameState,
  liftAnims: LiftAnim[],
  pushed?: { blockId: string; dir: Dir },
): BlockAnim[] {
  const liftKeySet = new Set(liftAnims.map((l) => l.liftKey));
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
    const isVerticalSingleCell =
      !mid &&
      prevB.pos[0] === nextB.pos[0] &&
      prevB.pos[2] === nextB.pos[2] &&
      Math.abs(prevB.pos[1] - nextB.pos[1]) === 1;
    const baseLiftKey = coordKey([
      prevB.pos[0],
      Math.min(prevB.pos[1], nextB.pos[1]) - 1,
      prevB.pos[2],
    ]);
    const isLiftCarry = isVerticalSingleCell && liftKeySet.has(baseLiftKey);
    anims.push({
      blockId: nextB.id,
      from: cloneCoord(prevB.pos),
      mid,
      to: cloneCoord(nextB.pos),
      isLiftCarry,
      isMirror: isMirrorBlockKind(nextB.kind),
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
  opts: {
    actionTargetPos?: Coord3D;
    prismAnim?: PrismAnim;
    splitterAnim?: SplitterAnim;
    verticalPrismAnim?: VerticalPrismAnim;
    liftAnims?: LiftAnim[];
    playerLiftAnim?: PlayerLiftAnim;
    blockAnims?: BlockAnim[];
    pendingWinSfx?: boolean;
  } = {},
): { activeAnimation: ActiveAnimation | null; visualPhase: 'idle' | 'walk' | 'action'; isIdle: boolean } {
  if (!sceneMounted) {
    return { activeAnimation: null, visualPhase: 'idle', isIdle: true };
  }

  const liftAnims = opts.liftAnims ?? [];
  const blockAnims = opts.blockAnims ?? [];
  const steps = Math.max(0, playerPath.length - 1);
  const speedScale = deterministicMode ? 0.35 : 1;
  const walkDurationSec = steps > 0 ? Math.min(0.9, Math.max(0.11, steps * 0.115)) * speedScale : 0;

  let actionDurationSec = 0;
  if (kind === 'rotatePrism' || kind === 'rotateSplitter' || kind === 'rotateVerticalPrism') {
    const hasVertical = blockAnims.length > 0 || liftAnims.length > 0;
    actionDurationSec = (hasVertical ? 0.34 : 0.22) * speedScale;
  } else if (kind === 'pushBlock') {
    const hasVertical =
      liftAnims.length > 0 || blockAnims.some((b) => b.mid !== undefined || b.from[1] !== b.to[1]);
    actionDurationSec = (hasVertical ? 0.36 : 0.22) * speedScale;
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
      actionTargetPos: opts.actionTargetPos,
      prismAnim: opts.prismAnim,
      splitterAnim: opts.splitterAnim,
      verticalPrismAnim: opts.verticalPrismAnim,
      liftAnims,
      playerLiftAnim: opts.playerLiftAnim,
      blockAnims,
      pendingWinSfx: opts.pendingWinSfx,
    },
    visualPhase: walkDurationSec > 0 ? 'walk' : 'action',
    isIdle: false,
  };
}

type RotatableKind = 'prism' | 'splitter' | 'verticalPrism';

function runRotatableInteraction(
  get: () => GameStore,
  set: (partial: Partial<GameStore>) => void,
  kind: RotatableKind,
  targetId: string,
  explicitStandPos?: Coord3D,
): boolean {
  const cur = get();
  const {
    level,
    state,
    world,
    undoStack,
    completedStars,
    bestMoves,
    lastWinSummary,
    usedExplicitHint,
    isCustomLevel,
    sceneMounted,
    deterministicMode,
    isIdle,
    visualPhase,
    activeAnimation,
  } = cur;

  // Buffer rapid follow-up taps during a short spin/push action so chains finish crisply
  if (!isIdle && sceneMounted && !deterministicMode && visualPhase === 'action' && activeAnimation && !state.isWon) {
    bufferedInput = () => {
      if (kind === 'prism') get().interactPrism(targetId, explicitStandPos);
      else if (kind === 'splitter') get().interactSplitter(targetId, explicitStandPos);
      else get().interactVerticalPrism(targetId, explicitStandPos);
    };
    set({ hasBufferedInput: true });
    return true;
  }

  if (!isIdle) {
    clearBufferedInput();
    flushInterruptedAnimationSfx(cur);
    set({ activeAnimation: null, visualPhase: 'idle', isIdle: true, hasBufferedInput: false });
  }

  const target =
    kind === 'prism'
      ? level.prisms.find((p) => p.id === targetId)
      : kind === 'splitter'
        ? (level.splitters ?? []).find((s) => s.id === targetId)
        : (level.verticalPrisms ?? []).find((v) => v.id === targetId);
  if (!target) return false;

  const makeAction = (standPos?: Coord3D) =>
    kind === 'prism'
      ? ({ type: 'rotatePrism', prismId: targetId, standPos } as const)
      : kind === 'splitter'
        ? ({ type: 'rotateSplitter', splitterId: targetId, standPos } as const)
        : ({ type: 'rotateVerticalPrism', verticalPrismId: targetId, standPos } as const);

  const rejectWith = (reason: RejectReason) => {
    playReject();
    triggerHaptic('reject', deterministicMode);
    set({
      beamPreview: null,
      pendingPrismSelection: null,
      pendingSplitterSelection: null,
      pendingVerticalPrismSelection: null,
      pendingBlockPush: null,
      rejectToast: { id: ++toastSeq, reason, message: REJECT_MESSAGES[reason] },
      rejectShake: { id: ++shakeSeq, targetType: kind, targetId },
    });
  };

  let chosenStandPos = explicitStandPos;
  if (!chosenStandPos) {
    const bfs = computeReachable(level, world, state.playerPos);
    const standPositions = getReachablePrismStandPositions(bfs, target.pos);
    if (standPositions.length === 0) {
      rejectWith('UNREACHABLE');
      return false;
    }

    if (standPositions.length > 1) {
      const seenKeys = new Set<string>();
      const succeedingAll: Coord3D[] = [];
      let distinctCount = 0;

      for (const pos of standPositions) {
        const trial = applyAction(level, state, makeAction(pos));
        if (!trial.ok) continue;
        succeedingAll.push(pos);
        const trialBfs = computeReachable(level, trial.world, trial.state.playerPos);
        const cKey = canonicalStateKey(level, trial.state, trialBfs.reachable);
        if (!seenKeys.has(cKey)) {
          seenKeys.add(cKey);
          distinctCount += 1;
        }
      }

      if (distinctCount > 1) {
        triggerHaptic('tap', deterministicMode);
        set({
          beamPreview: null,
          pendingPrismSelection:
            kind === 'prism' ? { prismId: targetId, standPositions: succeedingAll } : null,
          pendingSplitterSelection:
            kind === 'splitter' ? { splitterId: targetId, standPositions: succeedingAll } : null,
          pendingVerticalPrismSelection:
            kind === 'verticalPrism'
              ? { verticalPrismId: targetId, standPositions: succeedingAll }
              : null,
          pendingBlockPush: null,
          hintStep: null,
          hintTier: 0,
        });
        return false;
      }
      chosenStandPos = succeedingAll[0] ?? standPositions[0];
    } else {
      chosenStandPos = standPositions[0];
    }
  }

  const preSnapshot = cloneGameState(state);
  const readFacing = (s: GameState) =>
    kind === 'prism'
      ? (s.prismFacings[targetId] ?? target.facing)
      : kind === 'splitter'
        ? (s.splitterFacings[targetId] ?? target.facing)
        : (s.verticalPrismFacings[targetId] ?? target.facing);

  const fromFacing = readFacing(state);
  const res = applyAction(level, state, makeAction(chosenStandPos));
  if (!res.ok) {
    rejectWith(res.reason);
    return false;
  }

  const scheduled = scheduleSolverCheck(level, res.state, deterministicMode, (result, hash) => {
    const current = get();
    if (computeStateHash(current.level, current.state) !== hash) return;
    set({ solverResult: result, solverPending: false });
  });

  const winRecords = computeWinRecords({
    level,
    nextState: res.state,
    prevWon: state.isWon,
    isCustomLevel,
    usedExplicitHint,
    completedStars,
    bestMoves,
    prevSummary: lastWinSummary,
  });

  const newlyWon = !state.isWon && res.state.isWon;
  const toFacing = readFacing(res.state);
  const path = res.path ?? [];
  const liftAnims = buildLiftAnims(level, state, res.state);
  const playerLiftAnim = buildPlayerLiftAnim(path, res.state.playerPos);
  const blockAnims = buildBlockAnims(state, res.state, liftAnims);
  const animKind =
    kind === 'prism'
      ? 'rotatePrism'
      : kind === 'splitter'
        ? 'rotateSplitter'
        : 'rotateVerticalPrism';
  const anim = createAnimationPayload(sceneMounted, deterministicMode, animKind, path, world, {
    actionTargetPos: cloneCoord(target.pos),
    prismAnim: kind === 'prism' ? { prismId: targetId, fromFacing, toFacing } : undefined,
    splitterAnim: kind === 'splitter' ? { splitterId: targetId, fromFacing, toFacing } : undefined,
    verticalPrismAnim:
      kind === 'verticalPrism' ? { verticalPrismId: targetId, fromFacing, toFacing } : undefined,
    liftAnims,
    playerLiftAnim,
    blockAnims,
    pendingWinSfx: newlyWon,
  });

  if (!anim.activeAnimation || anim.visualPhase === 'action') {
    if (anim.activeAnimation) lastActionSfxAnimId = anim.activeAnimation.id;
    triggerActionSfx(level, world, res.world, animKind, liftAnims, blockAnims, deterministicMode);
  }
  const enterGrandFinaleNow = newlyWon && !anim.activeAnimation && isGrandFinale(level);
  if (newlyWon && !anim.activeAnimation) {
    triggerHaptic('win', deterministicMode);
    if (isGrandFinale(level)) playFinaleWin();
    else playWin();
  }

  set({
    state: res.state,
    world: res.world,
    undoStack: [...undoStack, preSnapshot],
    lastPath: path,
    activeAnimation: anim.activeAnimation,
    visualPhase: anim.visualPhase,
    isIdle: anim.isIdle,
    hasBufferedInput: false,
    solverResult: scheduled.syncResult ?? { status: 'unknown', visitedStates: 0 },
    solverPending: scheduled.syncResult === null,
    hintStep: null,
    hintTier: 0,
    beamPreview: null,
    pendingPrismSelection: null,
    pendingSplitterSelection: null,
    pendingVerticalPrismSelection: null,
    pendingBlockPush: null,
    rejectToast: null,
    completedStars: winRecords.completedStars,
    bestMoves: winRecords.bestMoves,
    lastWinSummary: winRecords.lastWinSummary,
    ...(enterGrandFinaleNow
      ? {
          finalePhase: resolveGrandFinaleEntryPhase(deterministicMode),
          finaleReplayMode: false,
          finaleEnteredAtMs: Date.now(),
        }
      : {}),
  });
  return true;
}

function resolveGrandFinaleEntryPhase(deterministicMode: boolean): FinalePhase {
  return deterministicMode || prefersReducedMotion() ? 'showcase' : 'tower';
}

const initialLevel = resolveInitialLevel();
const initialBundle = makeLevelBundle(initialLevel);
const initialTheme = readStoredTheme();
applyThemeToDocument(initialTheme);
syncBgmContext(initialLevel.id, initialTheme);

export const useGameStore = create<GameStore>((set, get) => ({
  level: initialLevel,
  isCustomLevel: false,
  state: initialBundle.state,
  world: initialBundle.world,
  undoStack: [],
  isIdle: true,
  hasBufferedInput: false,
  resetRecoverableSeq: 0,
  sceneMounted: false,
  deterministicMode: isTestModeUrl(),
  theme: initialTheme,
  bgmEnabled: isClientBgmEnabled(),
  sfxEnabled: isClientSfxEnabled(),
  showCover: resolveInitialShowCover(),
  levelDrawerOpen: false,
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
  solverPending: false,
  hintStep: null,
  hintTier: 0,
  usedExplicitHint: false,
  seenTips: readStoredSeenTips(),
  dismissedOnboarding: {},
  beamPreview: null,
  pendingPrismSelection: null,
  pendingSplitterSelection: null,
  pendingVerticalPrismSelection: null,
  pendingBlockPush: null,
  completedStars: readStoredStars(),
  bestMoves: readStoredBestMoves(),
  lastWinSummary: null,
  finalePhase: 'idle',
  finaleReplayMode: false,
  finaleEnteredAtMs: 0,

  setSceneMounted: (mounted) => {
    set((prev) => ({
      sceneMounted: mounted,
      ...(mounted
        ? {}
        : { activeAnimation: null, visualPhase: 'idle', isIdle: true, beamPreview: null }),
      ...(mounted && prev.activeAnimation === null ? { isIdle: true } : {}),
    }));
  },

  setDeterministicMode: (enabled) => {
    setAudioTestMode(enabled ? true : null);
    if (enabled) {
      applyThemeToDocument('day');
      syncBgmTheme('day');
      set({
        deterministicMode: true,
        theme: 'day',
        bgmEnabled: isClientBgmEnabled(),
        sfxEnabled: isClientSfxEnabled(),
        showCover: false,
        beamPreview: null,
      });
    } else {
      set({
        deterministicMode: false,
        bgmEnabled: isClientBgmEnabled(),
        sfxEnabled: isClientSfxEnabled(),
      });
    }
  },

  setTheme: (theme) => {
    if (get().deterministicMode || isTestModeUrl()) {
      applyThemeToDocument('day');
      syncBgmTheme('day');
      set({ theme: 'day' });
      return;
    }
    writeStoredTheme(theme);
    applyThemeToDocument(theme);
    syncBgmTheme(theme);
    set({ theme });
  },

  cycleTheme: () => {
    if (get().deterministicMode || isTestModeUrl()) {
      applyThemeToDocument('day');
      syncBgmTheme('day');
      set({ theme: 'day' });
      return 'day';
    }
    const next = getNextThemeId(get().theme);
    writeStoredTheme(next);
    applyThemeToDocument(next);
    syncBgmTheme(next);
    set({ theme: next });
    return next;
  },

  setBgmEnabled: (enabled) => {
    setClientBgmEnabled(enabled);
    set({
      bgmEnabled: isClientBgmEnabled(),
      sfxEnabled: isClientSfxEnabled(),
    });
  },

  setSfxEnabled: (enabled) => {
    setClientSfxEnabled(enabled);
    set({
      bgmEnabled: isClientBgmEnabled(),
      sfxEnabled: isClientSfxEnabled(),
    });
  },

  cycleAudioMode: () => {
    const mode = cycleClientAudioMode();
    set({
      bgmEnabled: isClientBgmEnabled(),
      sfxEnabled: isClientSfxEnabled(),
    });
    return mode;
  },

  setShowCover: (show) => {
    set({
      showCover: show,
      ...(show ? { beamPreview: null } : {}),
    });
  },

  enterFromCover: (openLevelDrawer = false) => {
    const { level, theme } = get();
    syncBgmContext(level.id, theme);
    unlockAudio();
    const preset: DebugCameraPreset = level.initialCameraPreset ?? 'iso-se';
    set({
      showCover: false,
      levelDrawerOpen: openLevelDrawer,
      beamPreview: null,
      cameraPreset: preset,
      cameraCommandSeq: ++cameraSeq,
      cameraCommand: { type: 'preset', preset },
    });
  },

  setLevelDrawerOpen: (open) => {
    set({
      levelDrawerOpen: open,
      ...(open ? { beamPreview: null } : {}),
    });
  },

  setFinalePhase: (phase) => {
    if (phase === 'idle') {
      resetFinaleVisualState();
      set({ finalePhase: 'idle', finaleReplayMode: false, finaleEnteredAtMs: 0 });
      return;
    }
    set((prev) => ({
      finalePhase: phase,
      finaleEnteredAtMs: phase === 'tower' ? Date.now() : prev.finaleEnteredAtMs || Date.now(),
      showCover: false,
      levelDrawerOpen: false,
      beamPreview: null,
    }));
  },

  enterFinaleShowcase: (opts) => {
    const { deterministicMode, theme } = get();
    const replay = Boolean(opts?.replay);
    const nextPhase: FinalePhase =
      opts?.targetPhase ?? resolveGrandFinaleEntryPhase(deterministicMode);
    syncBgmContext(GRAND_FINALE_LEVEL_ID, theme);
    set({
      finalePhase: nextPhase,
      finaleReplayMode: replay,
      finaleEnteredAtMs: Date.now(),
      showCover: false,
      levelDrawerOpen: false,
      beamPreview: null,
      pendingPrismSelection: null,
      pendingSplitterSelection: null,
      pendingVerticalPrismSelection: null,
      pendingBlockPush: null,
      rejectToast: null,
    });
  },

  skipFinaleSequence: () => {
    const { finalePhase } = get();
    if (finalePhase === 'tower' || finalePhase === 'rising' || finalePhase === 'bloom') {
      set({ finalePhase: 'showcase' });
    }
  },

  toggleFinaleUiHidden: () => {
    const { finalePhase } = get();
    if (finalePhase === 'showcase') {
      set({ finalePhase: 'hidden' });
    } else if (finalePhase === 'hidden') {
      set({ finalePhase: 'showcase' });
    }
  },

  exitFinaleSequence: () => {
    const { level, theme } = get();
    resetFinaleVisualState();
    syncBgmContext(level.id, theme);
    const preset: DebugCameraPreset = level.initialCameraPreset ?? 'iso-se';
    set({
      finalePhase: 'idle',
      finaleReplayMode: false,
      finaleEnteredAtMs: 0,
      cameraPreset: preset,
      cameraCommandSeq: ++cameraSeq,
      cameraCommand: { type: 'preset', preset },
    });
  },

  markTipSeen: (tipId) => {
    const { seenTips, deterministicMode } = get();
    if (seenTips[tipId]) return;
    const next: Record<string, true> = { ...seenTips, [tipId]: true };
    if (!deterministicMode && !isTestModeUrl()) {
      writeStoredSeenTips(next);
    }
    set({ seenTips: next });
  },

  dismissOnboarding: (levelId) => {
    const { dismissedOnboarding, seenTips, deterministicMode } = get();
    const tipKey = `guide:${levelId}`;
    const nextDismissed: Record<string, true> = dismissedOnboarding[levelId]
      ? dismissedOnboarding
      : { ...dismissedOnboarding, [levelId]: true };
    const nextSeen: Record<string, true> = seenTips[tipKey]
      ? seenTips
      : { ...seenTips, [tipKey]: true };
    if (!deterministicMode && !isTestModeUrl() && !seenTips[tipKey]) {
      writeStoredSeenTips(nextSeen);
    }
    set({ dismissedOnboarding: nextDismissed, seenTips: nextSeen });
  },

  setBeamPreview: (target) => {
    const { level, state, isIdle, showCover } = get();
    if (!isIdle || state.isWon || showCover) return;
    const preview = previewNextRotation(level, state, target);
    set({
      beamPreview: {
        kind: target.kind,
        id: target.id,
        preview,
      },
    });
  },

  clearBeamPreview: () => {
    if (get().beamPreview !== null) {
      set({ beamPreview: null });
    }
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
    const { activeAnimation, visualPhase, level, world, deterministicMode } = get();
    if (!activeAnimation || activeAnimation.id !== animId || visualPhase === phase) return;
    if (phase === 'action' && lastActionSfxAnimId !== animId) {
      lastActionSfxAnimId = animId;
      triggerActionSfx(
        level,
        activeAnimation.preWorld,
        world,
        activeAnimation.kind,
        activeAnimation.liftAnims,
        activeAnimation.blockAnims,
        deterministicMode,
      );
    }
    set({ visualPhase: phase });
  },

  completeAnimation: (animId) => {
    const { activeAnimation, level, deterministicMode } = get();
    if (!activeAnimation || activeAnimation.id !== animId) return;
    const enterGrandFinaleNow = Boolean(activeAnimation.pendingWinSfx && isGrandFinale(level));
    if (activeAnimation.pendingWinSfx) {
      triggerHaptic('win', deterministicMode);
      if (isGrandFinale(level)) playFinaleWin();
      else playWin();
    }
    const pendingFn = activeAnimation.pendingWinSfx ? null : bufferedInput;
    bufferedInput = null;
    set({
      activeAnimation: null,
      visualPhase: 'idle',
      isIdle: true,
      hasBufferedInput: false,
      ...(enterGrandFinaleNow
        ? {
            finalePhase: resolveGrandFinaleEntryPhase(deterministicMode),
            finaleReplayMode: false,
            finaleEnteredAtMs: Date.now(),
          }
        : {}),
    });
    if (pendingFn && !get().state.isWon && get().finalePhase === 'idle') {
      pendingFn();
    }
  },

  snapAnimationToIdle: () => {
    const { activeAnimation } = get();
    if (!activeAnimation) return;
    clearBufferedInput();
    set({ activeAnimation: null, visualPhase: 'idle', isIdle: true, hasBufferedInput: false });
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
    clearBufferedInput();
    resetRecoveryMeta = null;
    resetFinaleVisualState();
    writeStoredLevelId(found.id);
    syncBgmContext(found.id, get().theme);
    const bundle = makeLevelBundle(found);
    invalidateSolverRequests(found, bundle.state);
    const preset: DebugCameraPreset = found.initialCameraPreset ?? 'iso-se';
    set({
      level: found,
      isCustomLevel: false,
      state: bundle.state,
      world: bundle.world,
      undoStack: [],
      isIdle: true,
      hasBufferedInput: false,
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
      solverPending: false,
      hintStep: null,
      hintTier: 0,
      usedExplicitHint: false,
      beamPreview: null,
      pendingPrismSelection: null,
      pendingSplitterSelection: null,
      pendingVerticalPrismSelection: null,
      pendingBlockPush: null,
      lastWinSummary: null,
      finalePhase: 'idle',
      finaleReplayMode: false,
      finaleEnteredAtMs: 0,
    });
  },

  loadCustomLevel: (level) => {
    clearBufferedInput();
    resetRecoveryMeta = null;
    resetFinaleVisualState();
    syncBgmContext(level.id, get().theme);
    const bundle = makeLevelBundle(level);
    invalidateSolverRequests(level, bundle.state);
    const preset: DebugCameraPreset = level.initialCameraPreset ?? 'iso-se';
    set({
      level,
      isCustomLevel: true,
      state: bundle.state,
      world: bundle.world,
      undoStack: [],
      isIdle: true,
      hasBufferedInput: false,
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
      solverPending: false,
      hintStep: null,
      hintTier: 0,
      usedExplicitHint: false,
      beamPreview: null,
      pendingPrismSelection: null,
      pendingSplitterSelection: null,
      pendingVerticalPrismSelection: null,
      pendingBlockPush: null,
      lastWinSummary: null,
      finalePhase: 'idle',
      finaleReplayMode: false,
      finaleEnteredAtMs: 0,
    });
  },

  moveTo: (target) => {
    const cur = get();
    const {
      level,
      state,
      world,
      pendingBlockPush,
      completedStars,
      bestMoves,
      lastWinSummary,
      usedExplicitHint,
      isCustomLevel,
      sceneMounted,
      deterministicMode,
      isIdle,
      visualPhase,
      activeAnimation,
    } = cur;

    if (
      !isIdle &&
      !pendingBlockPush &&
      sceneMounted &&
      !deterministicMode &&
      visualPhase === 'action' &&
      activeAnimation &&
      !state.isWon
    ) {
      const queuedTarget = cloneCoord(target);
      bufferedInput = () => {
        get().moveTo(queuedTarget);
      };
      set({ hasBufferedInput: true });
      return true;
    }

    if (!isIdle) {
      clearBufferedInput();
      flushInterruptedAnimationSfx(cur);
      set({ activeAnimation: null, visualPhase: 'idle', isIdle: true, hasBufferedInput: false });
    }

    if (pendingBlockPush) {
      const pendingBlock = state.blocks.find((b) => b.id === pendingBlockPush.blockId);
      if (pendingBlock) {
        const matchedDir = pendingBlockPush.dirs.find((dir) => {
          const [dx, , dz] = DIR_VECTORS[dir];
          return (
            target[0] === pendingBlock.pos[0] + dx &&
            target[2] === pendingBlock.pos[2] + dz &&
            target[1] <= pendingBlock.pos[1]
          );
        });
        if (matchedDir) {
          return get().interactBlock(pendingBlockPush.blockId, matchedDir);
        }
      }
      // While choosing a push direction, tapping a non-target cell cancels selection
      // rather than accidentally walking the player across the board.
      set({
        beamPreview: null,
        pendingPrismSelection: null,
        pendingSplitterSelection: null,
        pendingVerticalPrismSelection: null,
        pendingBlockPush: null,
      });
      return false;
    }

    if (coordEquals(state.playerPos, target)) {
      emitTapRipple(getRipplePos(level, target), 'move', deterministicMode);
      set({
        beamPreview: null,
        pendingPrismSelection: null,
        pendingSplitterSelection: null,
        pendingVerticalPrismSelection: null,
        pendingBlockPush: null,
      });
      return true;
    }

    const res = applyAction(level, state, { type: 'move', target });
    if (!res.ok) {
      playReject();
      triggerHaptic('reject', deterministicMode);
      emitTapRipple(getRipplePos(level, target), 'reject', deterministicMode);
      set({
        beamPreview: null,
        pendingPrismSelection: null,
        pendingSplitterSelection: null,
        pendingVerticalPrismSelection: null,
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

    emitTapRipple(getRipplePos(level, target), 'move', deterministicMode);
    triggerHaptic('tap', deterministicMode);

    const winRecords = computeWinRecords({
      level,
      nextState: res.state,
      prevWon: state.isWon,
      isCustomLevel,
      usedExplicitHint,
      completedStars,
      bestMoves,
      prevSummary: lastWinSummary,
    });

    const newlyWon = !state.isWon && res.state.isWon;
    const path = res.path ?? [];
    const anim = createAnimationPayload(sceneMounted, deterministicMode, 'move', path, world, {
      pendingWinSfx: newlyWon,
    });
    const enterGrandFinaleNow = newlyWon && !anim.activeAnimation && isGrandFinale(level);
    if (newlyWon && !anim.activeAnimation) {
      triggerHaptic('win', deterministicMode);
      if (isGrandFinale(level)) playFinaleWin();
      else playWin();
    }

    // Plain move: 0 move cost, NOT pushed onto undoStack
    set({
      state: res.state,
      world: res.world,
      lastPath: path,
      activeAnimation: anim.activeAnimation,
      visualPhase: anim.visualPhase,
      isIdle: anim.isIdle,
      hasBufferedInput: false,
      hintStep: null,
      hintTier: 0,
      beamPreview: null,
      pendingPrismSelection: null,
      pendingSplitterSelection: null,
      pendingVerticalPrismSelection: null,
      pendingBlockPush: null,
      rejectToast: null,
      completedStars: winRecords.completedStars,
      bestMoves: winRecords.bestMoves,
      lastWinSummary: winRecords.lastWinSummary,
      ...(enterGrandFinaleNow
        ? {
            finalePhase: resolveGrandFinaleEntryPhase(deterministicMode),
            finaleReplayMode: false,
            finaleEnteredAtMs: Date.now(),
          }
        : {}),
    });
    return true;
  },

  interactPrism: (prismId, explicitStandPos) => {
    return runRotatableInteraction(get, set, 'prism', prismId, explicitStandPos);
  },

  interactSplitter: (splitterId, explicitStandPos) => {
    return runRotatableInteraction(get, set, 'splitter', splitterId, explicitStandPos);
  },

  interactVerticalPrism: (verticalPrismId, explicitStandPos) => {
    return runRotatableInteraction(get, set, 'verticalPrism', verticalPrismId, explicitStandPos);
  },

  interactBlock: (blockId, explicitDir) => {
    const cur = get();
    const {
      level,
      state,
      world,
      undoStack,
      completedStars,
      bestMoves,
      lastWinSummary,
      usedExplicitHint,
      isCustomLevel,
      sceneMounted,
      deterministicMode,
      hasPushedInLevel,
      isIdle,
      visualPhase,
      activeAnimation,
    } = cur;

    if (!isIdle && sceneMounted && !deterministicMode && visualPhase === 'action' && activeAnimation && !state.isWon) {
      bufferedInput = () => {
        get().interactBlock(blockId, explicitDir);
      };
      set({ hasBufferedInput: true });
      return true;
    }

    if (!isIdle) {
      clearBufferedInput();
      flushInterruptedAnimationSfx(cur);
      set({ activeAnimation: null, visualPhase: 'idle', isIdle: true, hasBufferedInput: false });
    }

    const block = state.blocks.find((b) => b.id === blockId);
    if (!block) return false;

    let chosenDir = explicitDir;

    if (!chosenDir) {
      const bfs = computeReachable(level, world, state.playerPos);
      const reachableDirs = getReachableBlockPushDirs(bfs, block.pos);
      if (reachableDirs.length === 0) {
        playReject();
        triggerHaptic('reject', deterministicMode);
        set({
          beamPreview: null,
          pendingPrismSelection: null,
          pendingSplitterSelection: null,
          pendingVerticalPrismSelection: null,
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
          triggerHaptic('tap', deterministicMode);
          set({
            beamPreview: null,
            pendingBlockPush: { blockId, dirs: validDirs },
            pendingPrismSelection: null,
            pendingSplitterSelection: null,
            pendingVerticalPrismSelection: null,
            hintStep: null,
            hintTier: 0,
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
      playReject();
      triggerHaptic('reject', deterministicMode);
      set({
        beamPreview: null,
        pendingPrismSelection: null,
        pendingSplitterSelection: null,
        pendingVerticalPrismSelection: null,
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

    const scheduled = scheduleSolverCheck(level, res.state, deterministicMode, (result, hash) => {
      const current = get();
      if (computeStateHash(current.level, current.state) !== hash) return;
      set({ solverResult: result, solverPending: false });
    });

    const winRecords = computeWinRecords({
      level,
      nextState: res.state,
      prevWon: state.isWon,
      isCustomLevel,
      usedExplicitHint,
      completedStars,
      bestMoves,
      prevSummary: lastWinSummary,
    });

    const newlyWon = !state.isWon && res.state.isWon;
    const path = res.path ?? [];
    const liftAnims = buildLiftAnims(level, state, res.state);
    const playerLiftAnim = buildPlayerLiftAnim(path, res.state.playerPos);
    const blockAnims = buildBlockAnims(state, res.state, liftAnims, { blockId, dir: chosenDir! });
    const anim = createAnimationPayload(sceneMounted, deterministicMode, 'pushBlock', path, world, {
      actionTargetPos: cloneCoord(block.pos),
      liftAnims,
      playerLiftAnim,
      blockAnims,
      pendingWinSfx: newlyWon,
    });

    if (!anim.activeAnimation || anim.visualPhase === 'action') {
      if (anim.activeAnimation) lastActionSfxAnimId = anim.activeAnimation.id;
      triggerActionSfx(level, world, res.world, 'pushBlock', liftAnims, blockAnims, deterministicMode);
    }
    const enterGrandFinaleNow = newlyWon && !anim.activeAnimation && isGrandFinale(level);
    if (newlyWon && !anim.activeAnimation) {
      triggerHaptic('win', deterministicMode);
      if (isGrandFinale(level)) playFinaleWin();
      else playWin();
    }

    set({
      state: res.state,
      world: res.world,
      undoStack: [...undoStack, preSnapshot],
      lastPath: path,
      activeAnimation: anim.activeAnimation,
      visualPhase: anim.visualPhase,
      isIdle: anim.isIdle,
      hasBufferedInput: false,
      hasPushedInLevel: true,
      firstPushAnchor: hasPushedInLevel
        ? null
        : { id: ++anchorSeq, pos: cloneCoord(res.state.playerPos) },
      solverResult: scheduled.syncResult ?? { status: 'unknown', visitedStates: 0 },
      solverPending: scheduled.syncResult === null,
      hintStep: null,
      hintTier: 0,
      beamPreview: null,
      pendingPrismSelection: null,
      pendingSplitterSelection: null,
      pendingVerticalPrismSelection: null,
      pendingBlockPush: null,
      rejectToast: null,
      completedStars: winRecords.completedStars,
      bestMoves: winRecords.bestMoves,
      lastWinSummary: winRecords.lastWinSummary,
      ...(enterGrandFinaleNow
        ? {
            finalePhase: resolveGrandFinaleEntryPhase(deterministicMode),
            finaleReplayMode: false,
            finaleEnteredAtMs: Date.now(),
          }
        : {}),
    });
    return true;
  },

  applyDebugSolutionStep: () => {
    const {
      level,
      solverResult,
      solverPending,
      state,
      interactPrism,
      interactSplitter,
      interactVerticalPrism,
      interactBlock,
      moveTo,
    } = get();
    if (state.isWon) return false;
    const effectiveSolver = solverPending ? solveFromState(level, state) : solverResult;
    if (
      effectiveSolver.status !== 'solvable' ||
      !effectiveSolver.steps ||
      effectiveSolver.steps.length === 0
    ) {
      return false;
    }
    const step = effectiveSolver.steps[0]!;
    if (step.type === 'rotatePrism') {
      return interactPrism(step.prismId, step.standPos);
    }
    if (step.type === 'rotateSplitter') {
      return interactSplitter(step.splitterId, step.standPos);
    }
    if (step.type === 'rotateVerticalPrism') {
      return interactVerticalPrism(step.verticalPrismId, step.standPos);
    }
    if (step.type === 'pushBlock') {
      return interactBlock(step.blockId, step.dir);
    }
    return moveTo(step.target);
  },

  undo: () => {
    const { level, undoStack, usedExplicitHint, deterministicMode } = get();
    if (undoStack.length === 0) return false;
    clearBufferedInput();
    resetFinaleVisualState();
    const poppedIndex = undoStack.length - 1;
    const prev = undoStack[poppedIndex]!;
    const recoveredReset =
      resetRecoveryMeta && resetRecoveryMeta.stackIndex === poppedIndex
        ? resetRecoveryMeta
        : null;
    if (recoveredReset) {
      resetRecoveryMeta = null;
    }
    const nextStack = recoveredReset ? recoveredReset.prevUndoStack : undoStack.slice(0, -1);
    const restored = cloneGameState(prev);
    const world = deriveWorld(level, restored);
    invalidateSolverRequests(level, restored);
    const solverResult = solveFromState(level, restored);
    playUndo();
    triggerHaptic('undo', deterministicMode);

    // Note: Undo intentionally preserves `usedExplicitHint` (including across an undone Reset)
    // to prevent viewing a tier-2 answer, undoing, and reclaiming a 3-star rating.
    set({
      state: restored,
      world,
      undoStack: nextStack,
      isIdle: true,
      hasBufferedInput: false,
      activeAnimation: null,
      visualPhase: 'idle',
      lastPath: [],
      solverResult,
      solverPending: false,
      hintStep: null,
      hintTier: 0,
      ...(recoveredReset
        ? {
            usedExplicitHint: usedExplicitHint || recoveredReset.prevUsedExplicitHint,
            hasPushedInLevel: recoveredReset.prevHasPushedInLevel,
          }
        : {}),
      beamPreview: null,
      pendingPrismSelection: null,
      pendingSplitterSelection: null,
      pendingVerticalPrismSelection: null,
      pendingBlockPush: null,
      rejectToast: null,
      rejectShake: null,
      firstPushAnchor: null,
      lastWinSummary: null,
      finalePhase: 'idle',
      finaleReplayMode: false,
      finaleEnteredAtMs: 0,
    });
    return true;
  },

  resetLevel: () => {
    const { level, state, undoStack, usedExplicitHint, hasPushedInLevel, deterministicMode } = get();
    clearBufferedInput();
    resetFinaleVisualState();
    const canRecover = !state.isWon && (state.moves > 0 || undoStack.length > 0);
    if (canRecover) {
      resetRecoveryMeta = {
        stackIndex: 0,
        prevUndoStack: undoStack.map(cloneGameState),
        prevUsedExplicitHint: usedExplicitHint,
        prevHasPushedInLevel: hasPushedInLevel,
      };
      playUndo();
      triggerHaptic('undo', deterministicMode);
    } else {
      resetRecoveryMeta = null;
    }
    const bundle = makeLevelBundle(level);
    invalidateSolverRequests(level, bundle.state);
    const preset: DebugCameraPreset = level.initialCameraPreset ?? 'iso-se';
    set({
      state: bundle.state,
      world: bundle.world,
      undoStack: canRecover ? [cloneGameState(state)] : [],
      ...(canRecover ? { resetRecoverableSeq: ++resetRecoverSeq } : {}),
      isIdle: true,
      hasBufferedInput: false,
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
      solverPending: false,
      hintStep: null,
      hintTier: 0,
      usedExplicitHint: false,
      beamPreview: null,
      pendingPrismSelection: null,
      pendingSplitterSelection: null,
      pendingVerticalPrismSelection: null,
      pendingBlockPush: null,
      lastWinSummary: null,
      finalePhase: 'idle',
      finaleReplayMode: false,
      finaleEnteredAtMs: 0,
    });
  },

  requestHint: () => {
    const { level, state, solverResult, solverPending, hintTier, hintStep } = get();
    if (state.isWon) return;
    const effective = solverPending ? solveFromState(level, state) : solverResult;
    if (solverPending) {
      set({ solverResult: effective, solverPending: false });
    }
    if (effective.status !== 'solvable' || !effective.steps || effective.steps.length === 0) {
      set({
        hintStep: null,
        hintTier: 0,
        beamPreview: null,
        pendingPrismSelection: null,
        pendingSplitterSelection: null,
        pendingVerticalPrismSelection: null,
        pendingBlockPush: null,
      });
      return;
    }

    const nextStep = effective.steps[0]!;
    if (hintTier === 0 || !hintStep) {
      // Tier 1 (free): directional target highlight only, no star penalty
      set({
        hintStep: nextStep,
        hintTier: 1,
        beamPreview: null,
        pendingPrismSelection: null,
        pendingSplitterSelection: null,
        pendingVerticalPrismSelection: null,
        pendingBlockPush: null,
      });
      return;
    }

    // Tier 2 (explicit): full instruction + direction/stand marker, caps earned stars at 2
    set({
      hintStep: nextStep,
      hintTier: 2,
      usedExplicitHint: true,
      beamPreview: null,
      pendingPrismSelection: null,
      pendingSplitterSelection: null,
      pendingVerticalPrismSelection: null,
      pendingBlockPush: null,
    });
  },

  clearSelections: () => {
    clearBufferedInput();
    set({
      hasBufferedInput: false,
      beamPreview: null,
      pendingPrismSelection: null,
      pendingSplitterSelection: null,
      pendingVerticalPrismSelection: null,
      pendingBlockPush: null,
    });
  },

  dismissToast: () => {
    set({ rejectToast: null });
  },
}));

subscribeAudioState(() => {
  const nextBgm = isClientBgmEnabled();
  const nextSfx = isClientSfxEnabled();
  const cur = useGameStore.getState();
  if (cur.bgmEnabled !== nextBgm || cur.sfxEnabled !== nextSfx) {
    useGameStore.setState({ bgmEnabled: nextBgm, sfxEnabled: nextSfx });
  }
});
