import { describe, expect, it } from 'vitest';
import {
  applyAction,
  calcStars,
  deriveWorld,
  initState,
  validateLevel,
} from '../../src/core/engine';
import { coordKey } from '../../src/core/grid';
import { computeReachable } from '../../src/core/pathfinding';
import { canonicalStateKey, replaySolution, solveLevel } from '../../src/core/solver';
import { TWO_STAR_MARGIN, type LevelDefinition } from '../../src/core/types';
import { LEVELS } from '../../src/levels';
import { useGameStore } from '../../src/store/useGameStore';

describe('engine: stairs, virtual bridges, stay push, cut-bridge solver, validation & stars', () => {
  it('validates L01 stair low-entry over initially virtual lightBridge', () => {
    const l01 = LEVELS[0]!;
    const validation = validateLevel(l01);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);
  });

  it('rejects directly chained stairs and non-solid base under static organs in validateLevel', () => {
    const chainedStairs: LevelDefinition = {
      id: 'bad-chained-stairs',
      name: 'Bad Chained Stairs',
      gridSize: [5, 3, 1],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [0, 0, 0], type: 'solid' },
        { pos: [1, 0, 0], type: 'solid' },
        { pos: [2, 0, 0], type: 'solid' },
        { pos: [3, 0, 0], type: 'solid' },
        { pos: [1, 1, 0], type: 'stair', climbDir: 'E' },
        { pos: [2, 1, 0], type: 'solid' },
        { pos: [2, 2, 0], type: 'stair', climbDir: 'E' }, // directly connected to stair (1,1,0) high entry!
        { pos: [3, 1, 0], type: 'solid' },
      ],
      emitters: [],
      prisms: [],
      blocks: [],
      playerStart: [0, 1, 0],
      goal: [3, 2, 0],
    };

    const resChained = validateLevel(chainedStairs);
    expect(resChained.valid).toBe(false);
    expect(resChained.errors.some((e) => e.includes('directly connects to another stair'))).toBe(
      true,
    );

    const prismOnBridge: LevelDefinition = {
      id: 'bad-prism-base',
      name: 'Bad Prism Base',
      gridSize: [3, 2, 1],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [0, 0, 0], type: 'solid' },
        { pos: [1, 0, 0], type: 'shadowBridge' },
        { pos: [2, 0, 0], type: 'solid' },
      ],
      emitters: [],
      prisms: [{ id: 'p1', pos: [1, 1, 0], facing: 0 }],
      blocks: [],
      playerStart: [0, 1, 0],
      goal: [2, 1, 0],
    };
    const resPrism = validateLevel(prismOnBridge);
    expect(resPrism.valid).toBe(false);
    expect(resPrism.errors.some((e) => e.includes('permanent solid'))).toBe(true);
  });

  it('enforces stair ±climbDir movement only (no side-entry, no top-surface support)', () => {
    const stairLevel: LevelDefinition = {
      id: 'test-stair-side',
      name: 'Stair Side',
      gridSize: [4, 3, 3],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [0, 0, 1], type: 'solid' },
        { pos: [1, 0, 1], type: 'solid' },
        { pos: [2, 0, 1], type: 'solid' },
        { pos: [1, 0, 2], type: 'solid' }, // side platform south of stair
        { pos: [1, 1, 1], type: 'stair', climbDir: 'E' },
        { pos: [2, 1, 1], type: 'solid' },
      ],
      emitters: [],
      prisms: [],
      blocks: [],
      playerStart: [1, 1, 2], // adjacent to stair from the SOUTH (sideways!)
      goal: [2, 2, 1],
    };

    expect(validateLevel(stairLevel).valid).toBe(true);
    const state = initState(stairLevel);
    const world = deriveWorld(stairLevel, state);
    const bfs = computeReachable(stairLevel, world, state.playerPos);

    // Cannot enter stair (1,1,1) from its side (1,1,2)
    expect(bfs.reachable.has('1,1,1')).toBe(false);
    expect(bfs.reachable.has('2,2,1')).toBe(false);

    // From high end (2,2,1), can descend onto stair (1,1,1) and reach low end (0,1,1),
    // and CANNOT step onto top of stair (1,2,1)
    const fromTop = computeReachable(stairLevel, world, [2, 2, 1]);
    expect(fromTop.reachable.has('1,1,1')).toBe(true);
    expect(fromTop.reachable.has('0,1,1')).toBe(true);
    expect(fromTop.reachable.has('1,2,1')).toBe(false);
    expect(fromTop.reachable.has('1,1,2')).toBe(false);
  });

  it('forbids player entry onto virtual bridges and counts plain moves as 0 moves', () => {
    const l01 = LEVELS[0]!;
    const s0 = initState(l01);

    // L(3,0,2) is initially virtual; player cannot move to (3,1,2)
    const moveVirtual = applyAction(l01, s0, { type: 'move', target: [3, 1, 2] });
    expect(moveVirtual.ok).toBe(false);
    if (!moveVirtual.ok) {
      expect(moveVirtual.reason).toBe('UNREACHABLE');
    }

    // Moving to valid empty cell costs 0 moves
    const moveValid = applyAction(l01, s0, { type: 'move', target: [2, 1, 2] });
    expect(moveValid.ok).toBe(true);
    if (moveValid.ok) {
      expect(moveValid.state.playerPos).toEqual([2, 1, 2]);
      expect(moveValid.state.moves).toBe(0);
    }
  });

  it('enforces Stay push rule (player remains at blockPos - dir) and high-platform drop', () => {
    const l02 = LEVELS[1]!;
    const s0 = initState(l02);

    // Push b1 from (2,1,1) South to (2,1,2): player auto-walks to (2,1,0) and STAYS at (2,1,0)
    const res1 = applyAction(l02, s0, { type: 'pushBlock', blockId: 'b1', dir: 'S' });
    expect(res1.ok).toBe(true);
    if (res1.ok) {
      expect(res1.state.blocks[0]?.pos).toEqual([2, 1, 2]);
      expect(res1.state.playerPos).toEqual([2, 1, 0]);
      expect(res1.state.moves).toBe(1);
    }
  });

  it('expands all reachable prism stand positions so solver never misses cut-bridge solutions', () => {
    // Player can reach prism P(2,1,1) from West (1,1,1) or East (3,1,1).
    // Initially shadowBridge at (2,0,2) connects West side to East side.
    // Rotating P once shoots beam S over (2,1,2), turning shadowBridge (2,0,2) VIRTUAL (cutting West from East!)
    // AND lighting lightBridge at (4,0,1)? Even simpler:
    // Emitter E(2,1,0) fires S -> P(2,1,1) initially facing WN(3) [S->W].
    // Rotating P once -> NE(0) [S->E] lights lightBridge at (4,0,1) leading to Goal (5,1,1).
    // West island (1,1,1) connects to East island (3,1,1) ONLY through shadowBridge at (2,0,2) via (1,1,2)-(2,1,2)-(3,1,2)?
    // Make P facing ES(1) initially [S->blocked]; wait:
    // Emitter E(2,1,0) dir S -> P(2,1,1) facing SW(2) [S->blocked]; 1 rotate -> WN(3) [S->W]; 2 rotates -> NE(0) [S->E].
    // To make standPos matter in 1 rotation:
    // Put lightBridge connecting West (1,1,2) and East (3,1,2) at (2,0,2), initially LIT by P(2,1,1) facing SW(2) with emitter at (0,1,1) dir E -> P(2,1,1) [E->S] lights (2,1,2)!
    // Player starts at West (1,1,1) and CAN cross (2,1,2) to stand at East (3,1,1).
    // Rotating P once: SW(2) -> WN(3) [E->N] stops lighting (2,1,2) (bridge disappears, cutting West from East!)
    // AND lights (2,1,0)... wait put a lightBridge on the East side at (4,0,0) lit via a second fixed prism at (2,1,0) facing ES(1) [N->E] -> (3,1,0) -> (4,1,0) -> Goal(5,1,0)!
    // Wait: if player stood at West (1,1,1) when rotating P, they get trapped on West island!
    // If player walked across the bridge FIRST and stood at East (3,1,1) when rotating P, they are on East island and reach Goal(5,1,0)!
    const cutBridgeLevel: LevelDefinition = {
      id: 'test-cut-bridge',
      name: 'Cut Bridge',
      gridSize: [6, 2, 3],
      expectedMinMoves: 1,
      parMoves: 1,
      tiles: [
        // Row z=0
        { pos: [2, 0, 0], type: 'solid' },
        { pos: [3, 0, 0], type: 'solid' },
        { pos: [4, 0, 0], type: 'lightBridge' },
        { pos: [5, 0, 0], type: 'solid' },
        // Row z=1
        { pos: [0, 0, 1], type: 'solid' },
        { pos: [1, 0, 1], type: 'solid' },
        { pos: [2, 0, 1], type: 'solid' },
        { pos: [3, 0, 1], type: 'solid' },
        // Row z=2 (bridge connecting West to East)
        { pos: [1, 0, 2], type: 'solid' },
        { pos: [2, 0, 2], type: 'lightBridge' },
        { pos: [3, 0, 2], type: 'solid' },
      ],
      emitters: [{ id: 'e1', pos: [0, 1, 1], dir: 'E' }],
      prisms: [
        { id: 'p1', pos: [2, 1, 1], facing: 2 }, // SW: E -> S lights bridge (2,0,2)
        { id: 'p2', pos: [2, 1, 0], facing: 1 }, // ES: N -> E lights bridge (4,0,0) when p1 rotates to WN(3)
      ],
      blocks: [],
      playerStart: [1, 1, 1],
      goal: [5, 1, 0],
    };

    expect(validateLevel(cutBridgeLevel).valid).toBe(true);
    const solved = solveLevel(cutBridgeLevel);
    expect(solved.status).toBe('solvable');
    expect(solved.minInteractions).toBe(1);
    expect(solved.steps?.[0]).toMatchObject({
      type: 'rotatePrism',
      prismId: 'p1',
      standPos: [3, 1, 1], // Must choose East standPos, NOT nearest West standPos (1,1,1)!
    });

    const replay = replaySolution(cutBridgeLevel, initState(cutBridgeLevel), solved.steps!);
    expect(replay.ok).toBe(true);
    if (replay.ok) {
      expect(replay.finalState.isWon).toBe(true);
    }
  });

  it('returns status "unknown" when solver hits maxVisitedStates budget', () => {
    const l03 = LEVELS[2]!;
    const res = solveLevel(l03, 2);
    expect(res.status).toBe('unknown');
    expect(res.visitedStates).toBe(2);
  });

  it('computes 3/2/1 star ratings strictly per parMoves and TWO_STAR_MARGIN', () => {
    const par = 3;
    expect(calcStars(2, par)).toBe(3);
    expect(calcStars(par, par)).toBe(3);
    expect(calcStars(par + 1, par)).toBe(2);
    expect(calcStars(par + TWO_STAR_MARGIN, par)).toBe(2);
    expect(calcStars(par + TWO_STAR_MARGIN + 1, par)).toBe(1);
    expect(calcStars(99, par)).toBe(1);
  });

  it('restores player to pre-pathfinding stand position on Undo and excludes plain moves from Undo stack', () => {
    const store = useGameStore.getState();
    store.loadLevel('level01');

    // Initial player pos in L01 is (0,1,3); move to (0,1,1) -> 0 moves, undoStack stays empty
    expect(useGameStore.getState().moveTo([0, 1, 1])).toBe(true);
    expect(useGameStore.getState().state.playerPos).toEqual([0, 1, 1]);
    expect(useGameStore.getState().state.moves).toBe(0);
    expect(useGameStore.getState().undoStack.length).toBe(0);

    // Trigger macro interaction: rotate prism p1 at (1,1,2) -> player auto-walks to adjacent standPos
    expect(useGameStore.getState().interactPrism('p1')).toBe(true);
    expect(useGameStore.getState().state.moves).toBe(1);
    expect(useGameStore.getState().state.prismFacings['p1']).toBe(3);
    expect(useGameStore.getState().state.playerPos).not.toEqual([0, 1, 1]);
    expect(useGameStore.getState().undoStack.length).toBe(1);

    // Undo restores BOTH prism facing AND player position back to (0,1,1) before pathfinding!
    expect(useGameStore.getState().undo()).toBe(true);
    expect(useGameStore.getState().state.playerPos).toEqual([0, 1, 1]);
    expect(useGameStore.getState().state.prismFacings['p1']).toBe(2);
    expect(useGameStore.getState().state.moves).toBe(0);
    expect(useGameStore.getState().undoStack.length).toBe(0);
  });

  it('validates lightLift clearance, splitter solid support, and lightLift stair potential support', () => {
    // 1. lightLift y+2 out of bounds
    const lowCeilingLift: LevelDefinition = {
      id: 'bad-lift-ceiling',
      name: 'Low Ceiling Lift',
      gridSize: [3, 2, 1],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [0, 0, 0], type: 'solid' },
        { pos: [1, 0, 0], type: 'lightLift' },
        { pos: [2, 0, 0], type: 'solid' },
      ],
      emitters: [],
      prisms: [],
      blocks: [],
      playerStart: [0, 1, 0],
      goal: [2, 1, 0],
    };
    const resCeiling = validateLevel(lowCeilingLift);
    expect(resCeiling.valid).toBe(false);
    expect(resCeiling.errors.some((e) => e.includes('y + 2 < gridSize[1]'))).toBe(true);

    // 2. lightLift clearance cell occupied by static tile at y+2
    const blockedClearanceLift: LevelDefinition = {
      ...lowCeilingLift,
      id: 'bad-lift-clearance',
      gridSize: [3, 4, 1],
      tiles: [
        { pos: [0, 0, 0], type: 'solid' },
        { pos: [1, 0, 0], type: 'lightLift' },
        { pos: [1, 2, 0], type: 'solid' },
        { pos: [2, 0, 0], type: 'solid' },
      ],
    };
    const resClearance = validateLevel(blockedClearanceLift);
    expect(resClearance.valid).toBe(false);
    expect(resClearance.errors.some((e) => e.includes('clearance cell'))).toBe(true);

    // 3. splitter without permanent solid base
    const splitterOnBridge: LevelDefinition = {
      id: 'bad-splitter-base',
      name: 'Bad Splitter Base',
      gridSize: [3, 2, 1],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [0, 0, 0], type: 'solid' },
        { pos: [1, 0, 0], type: 'shadowBridge' },
        { pos: [2, 0, 0], type: 'solid' },
      ],
      emitters: [],
      prisms: [],
      splitters: [{ id: 's1', pos: [1, 1, 0], facing: 0 }],
      blocks: [],
      playerStart: [0, 1, 0],
      goal: [2, 1, 0],
    };
    const resSplitter = validateLevel(splitterOnBridge);
    expect(resSplitter.valid).toBe(false);
    expect(resSplitter.errors.some((e) => e.includes('permanent solid'))).toBe(true);

    // 4. stair low entry supported by lightLift is valid
    const stairOntoLift: LevelDefinition = {
      id: 'valid-stair-lift',
      name: 'Stair On Lift',
      gridSize: [4, 3, 1],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [0, 0, 0], type: 'solid' },
        { pos: [1, 0, 0], type: 'lightLift' },
        { pos: [2, 0, 0], type: 'solid' },
        { pos: [3, 0, 0], type: 'solid' },
        { pos: [2, 1, 0], type: 'stair', climbDir: 'E' },
        { pos: [3, 1, 0], type: 'solid' },
      ],
      emitters: [],
      prisms: [],
      blocks: [],
      playerStart: [1, 1, 0],
      goal: [3, 2, 0],
    };
    const resStairLift = validateLevel(stairOntoLift);
    expect(resStairLift.errors).toEqual([]);
    expect(resStairLift.valid).toBe(true);
  });

  it('restores player to pre-pathfinding stand position on Undo for rotateSplitter', () => {
    const store = useGameStore.getState();
    store.loadLevel('level07');

    // Move player to (2,1,3) -> 0 moves, undoStack empty
    expect(useGameStore.getState().moveTo([2, 1, 3])).toBe(true);
    expect(useGameStore.getState().state.playerPos).toEqual([2, 1, 3]);
    expect(useGameStore.getState().undoStack.length).toBe(0);

    // Rotate splitter s1 at (3,1,2) from initial facing 3 -> 0; player auto-walks to adjacent standPos
    expect(useGameStore.getState().interactSplitter('s1')).toBe(true);
    expect(useGameStore.getState().state.moves).toBe(1);
    expect(useGameStore.getState().state.splitterFacings['s1']).toBe(0);
    expect(useGameStore.getState().state.playerPos).not.toEqual([2, 1, 3]);
    expect(useGameStore.getState().undoStack.length).toBe(1);

    // Undo restores BOTH splitter facing AND pre-pathfinding playerPos (2,1,3)
    expect(useGameStore.getState().undo()).toBe(true);
    expect(useGameStore.getState().state.playerPos).toEqual([2, 1, 3]);
    expect(useGameStore.getState().state.splitterFacings['s1']).toBe(3);
    expect(useGameStore.getState().state.moves).toBe(0);
    expect(useGameStore.getState().undoStack.length).toBe(0);
  });

  it('validates verticalPrism support, downward well clearance, overlaps, and lightLift clearance', () => {
    const base: LevelDefinition = {
      id: 'vp-val-base',
      name: 'VP Validation',
      gridSize: [5, 4, 3],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [0, 0, 1], type: 'solid' },
        { pos: [1, 0, 1], type: 'solid' },
        { pos: [2, 0, 1], type: 'lightBridge' },
        { pos: [3, 0, 1], type: 'lightLift' },
        { pos: [4, 0, 1], type: 'solid' },
      ],
      emitters: [],
      prisms: [],
      verticalPrisms: [],
      blocks: [],
      playerStart: [0, 1, 1],
      goal: [4, 1, 1],
    };

    // 1. tilt === 'up' without permanent solid below (above lightBridge) -> invalid
    const upOnBridge: LevelDefinition = {
      ...base,
      verticalPrisms: [{ id: 'vp1', pos: [2, 1, 1], facing: 0, tilt: 'up' }],
    };
    const r1 = validateLevel(upOnBridge);
    expect(r1.valid).toBe(false);
    expect(r1.errors.some((e) => e.includes('permanent solid'))).toBe(true);

    // 2. tilt === 'down' at y < 2 -> invalid
    const downTooLow: LevelDefinition = {
      ...base,
      verticalPrisms: [{ id: 'vp1', pos: [2, 1, 1], facing: 0, tilt: 'down' }],
    };
    const r2 = validateLevel(downTooLow);
    expect(r2.valid).toBe(false);
    expect(r2.errors.some((e) => e.includes('requires y >= 2'))).toBe(true);

    // 3. tilt === 'down' directly above solid or stair -> invalid
    const downAboveSolid: LevelDefinition = {
      ...base,
      tiles: [...base.tiles, { pos: [1, 1, 1], type: 'solid' }],
      verticalPrisms: [{ id: 'vp1', pos: [1, 2, 1], facing: 0, tilt: 'down' }],
    };
    const r3 = validateLevel(downAboveSolid);
    expect(r3.valid).toBe(false);
    expect(r3.errors.some((e) => e.includes('cannot sit above solid'))).toBe(true);

    const downAboveStair: LevelDefinition = {
      ...base,
      tiles: [
        { pos: [0, 0, 1], type: 'solid' },
        { pos: [1, 0, 1], type: 'solid' },
        { pos: [2, 0, 1], type: 'solid' },
        { pos: [1, 1, 1], type: 'stair', climbDir: 'E' },
        { pos: [2, 1, 1], type: 'solid' },
        { pos: [4, 0, 1], type: 'solid' },
      ],
      verticalPrisms: [{ id: 'vp1', pos: [1, 2, 1], facing: 0, tilt: 'down' }],
    };
    const r3b = validateLevel(downAboveStair);
    expect(r3b.valid).toBe(false);
    expect(r3b.errors.some((e) => e.includes('cannot sit above stair'))).toBe(true);

    // 4. verticalPrism inside lightLift clearance (y+1 or y+2) -> invalid
    const vpInLiftClearance: LevelDefinition = {
      ...base,
      verticalPrisms: [{ id: 'vp1', pos: [3, 2, 1], facing: 0, tilt: 'down' }],
    };
    const r4 = validateLevel(vpInLiftClearance);
    expect(r4.valid).toBe(false);
    expect(r4.errors.some((e) => e.includes('clearance cell'))).toBe(true);

    // 5. verticalPrism overlapping decoration -> invalid
    const vpOnDec: LevelDefinition = {
      ...base,
      verticalPrisms: [{ id: 'vp1', pos: [1, 1, 1], facing: 0, tilt: 'up' }],
      decorations: [{ pos: [1, 1, 1], kind: 'lantern' }],
    };
    const r5 = validateLevel(vpOnDec);
    expect(r5.valid).toBe(false);
    expect(r5.errors.some((e) => e.includes('overlaps'))).toBe(true);

    // 6. Valid pair: up at (1,1,1) above solid + down at (1,2,1) above up
    const validPair: LevelDefinition = {
      ...base,
      verticalPrisms: [
        { id: 'vpUp', pos: [1, 1, 1], facing: 0, tilt: 'up' },
        { id: 'vpDown', pos: [1, 2, 1], facing: 1, tilt: 'down' },
      ],
    };
    const rValid = validateLevel(validPair);
    expect(rValid.errors).toEqual([]);
    expect(rValid.valid).toBe(true);
  });

  it('restores player to pre-pathfinding stand position on Undo for rotateVerticalPrism', () => {
    const store = useGameStore.getState();
    store.loadLevel('level19');

    // Move player to (0,1,3) -> 0 moves, undoStack empty
    expect(useGameStore.getState().moveTo([0, 1, 3])).toBe(true);
    expect(useGameStore.getState().state.playerPos).toEqual([0, 1, 3]);
    expect(useGameStore.getState().undoStack.length).toBe(0);

    // Rotate verticalPrism vp1 at (3,1,4) from initial facing 2 -> 3; player auto-walks adjacent
    expect(useGameStore.getState().interactVerticalPrism('vp1')).toBe(true);
    expect(useGameStore.getState().state.moves).toBe(1);
    expect(useGameStore.getState().state.verticalPrismFacings['vp1']).toBe(3);
    expect(useGameStore.getState().state.playerPos).not.toEqual([0, 1, 3]);
    expect(useGameStore.getState().undoStack.length).toBe(1);

    // Undo restores BOTH verticalPrism facing AND pre-pathfinding playerPos (0,1,3)
    expect(useGameStore.getState().undo()).toBe(true);
    expect(useGameStore.getState().state.playerPos).toEqual([0, 1, 3]);
    expect(useGameStore.getState().state.verticalPrismFacings['vp1']).toBe(2);
    expect(useGameStore.getState().state.moves).toBe(0);
    expect(useGameStore.getState().undoStack.length).toBe(0);
  });

  it('distinguishes heterogeneous blocks in canonicalStateKey while deduplicating identical kinds', () => {
    const level: LevelDefinition = {
      id: 'heterogeneous-canonical-key',
      name: 'Heterogeneous Key',
      gridSize: [5, 3, 4],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: Array.from({ length: 5 }, (_, x) =>
        Array.from({ length: 4 }, (_, z) => ({
          pos: [x, 0, z] as [number, number, number],
          type: 'solid' as const,
        })),
      ).flat(),
      emitters: [],
      prisms: [],
      blocks: [
        { id: 'b1', pos: [1, 1, 1] },
        { id: 'm1', pos: [2, 1, 1], kind: 'mirrorSlash' },
        { id: 'm2', pos: [3, 1, 1], kind: 'mirrorBackslash' },
      ],
      playerStart: [0, 1, 0],
      goal: [4, 1, 3],
    };

    const sBase = initState(level);
    const reachable = new Set<string>([coordKey([0, 1, 0])]);

    // Swapping inkstone b1 with mirrorSlash m1 MUST produce a distinct canonical key
    const swappedInkAndSlash = {
      ...sBase,
      blocks: [
        { id: 'b1', pos: [2, 1, 1] as [number, number, number] },
        { id: 'm1', pos: [1, 1, 1] as [number, number, number], kind: 'mirrorSlash' as const },
        { id: 'm2', pos: [3, 1, 1] as [number, number, number], kind: 'mirrorBackslash' as const },
      ],
    };
    expect(canonicalStateKey(level, sBase, reachable)).not.toBe(
      canonicalStateKey(level, swappedInkAndSlash, reachable),
    );

    // Swapping mirrorSlash m1 with mirrorBackslash m2 MUST also produce a distinct canonical key
    const swappedSlashAndBackslash = {
      ...sBase,
      blocks: [
        { id: 'b1', pos: [1, 1, 1] as [number, number, number] },
        { id: 'm1', pos: [3, 1, 1] as [number, number, number], kind: 'mirrorSlash' as const },
        { id: 'm2', pos: [2, 1, 1] as [number, number, number], kind: 'mirrorBackslash' as const },
      ],
    };
    expect(canonicalStateKey(level, sBase, reachable)).not.toBe(
      canonicalStateKey(level, swappedSlashAndBackslash, reachable),
    );

    // Two identical mirrorSlash blocks swapped MUST still deduplicate to the same canonical key
    const twinSlashStateA = {
      ...sBase,
      blocks: [
        { id: 'm1', pos: [1, 1, 1] as [number, number, number], kind: 'mirrorSlash' as const },
        { id: 'm2', pos: [2, 1, 1] as [number, number, number], kind: 'mirrorSlash' as const },
      ],
    };
    const twinSlashStateB = {
      ...sBase,
      blocks: [
        { id: 'm1', pos: [2, 1, 1] as [number, number, number], kind: 'mirrorSlash' as const },
        { id: 'm2', pos: [1, 1, 1] as [number, number, number], kind: 'mirrorSlash' as const },
      ],
    };
    expect(canonicalStateKey(level, twinSlashStateA, reachable)).toBe(
      canonicalStateKey(level, twinSlashStateB, reachable),
    );
  });

  it('supports Mirror Block gravity drop, lightLift carry, rollback, and pre-pathfinding Undo', () => {
    const physicsLevel: LevelDefinition = {
      id: 'mirror-physics',
      name: 'Mirror Physics',
      gridSize: [5, 4, 4],
      expectedMinMoves: 1,
      parMoves: 1,
      tiles: [
        // y=0 floor + lightLift at (2,0,2)
        { pos: [0, 0, 1], type: 'solid' },
        { pos: [1, 0, 1], type: 'solid' },
        { pos: [2, 0, 1], type: 'solid' },
        { pos: [2, 0, 2], type: 'lightLift' },
        { pos: [3, 0, 1], type: 'solid' },
        { pos: [4, 0, 1], type: 'solid' },
        // y=1 raised ledge for player & mirror block drop
        { pos: [0, 1, 1], type: 'solid' },
        { pos: [1, 1, 1], type: 'solid' },
        // y=0 emitter & prism row feeding lightLift(2,0,2) from East
        { pos: [4, 0, 2], type: 'solid' },
        { pos: [4, 0, 3], type: 'solid' },
        { pos: [3, 0, 2], type: 'solid' },
        { pos: [2, 0, 0], type: 'solid' },
      ],
      emitters: [{ id: 'e1', pos: [4, 1, 3], dir: 'N' }],
      // p1 at (4,1,2): facing 1 (ES) blocks N -> rotate -> 2 (SW: N->W) lights lift(2,0,2)
      prisms: [{ id: 'p1', pos: [4, 1, 2], facing: 1 }],
      blocks: [{ id: 'm1', pos: [1, 2, 1], kind: 'mirrorSlash' }],
      playerStart: [0, 2, 1],
      goal: [4, 1, 1],
    };

    expect(validateLevel(physicsLevel).valid).toBe(true);
    let st = initState(physicsLevel);
    // 1. Push m1 East off y=2 ledge -> drops to (2,1,1) preserving kind === 'mirrorSlash'
    const drop = applyAction(physicsLevel, st, { type: 'pushBlock', blockId: 'm1', dir: 'E' });
    expect(drop.ok).toBe(true);
    if (!drop.ok) return;
    st = drop.state;
    expect(st.blocks[0]?.pos).toEqual([2, 1, 1]);
    expect(st.blocks[0]?.kind).toBe('mirrorSlash');

    // 2. Pushing m1 West into solid wall (1,1,1) -> rolls back with COLLISION_OR_OCCUPIED preserving state
    const badPush = applyAction(physicsLevel, { ...st, playerPos: [3, 1, 1] }, {
      type: 'pushBlock',
      blockId: 'm1',
      dir: 'W',
    });
    expect(badPush.ok).toBe(false);
    if (!badPush.ok) {
      expect(badPush.reason).toBe('COLLISION_OR_OCCUPIED');
      expect(badPush.state.blocks[0]?.pos).toEqual([2, 1, 1]);
    }

    // 3. Push m1 South onto low lift (2,1,2) and rotate p1 -> lift raises m1 to (2,2,2) preserving kind
    const ontoLift = applyAction(physicsLevel, { ...st, playerPos: [2, 1, 0] }, {
      type: 'pushBlock',
      blockId: 'm1',
      dir: 'S',
    });
    expect(ontoLift.ok).toBe(true);
    if (!ontoLift.ok) return;
    expect(ontoLift.state.blocks[0]?.pos).toEqual([2, 1, 2]);

    const raised = applyAction(physicsLevel, { ...ontoLift.state, playerPos: [3, 1, 2] }, {
      type: 'rotatePrism',
      prismId: 'p1',
      standPos: [3, 1, 2],
    });
    expect(raised.ok).toBe(true);
    if (!raised.ok) return;
    expect(raised.state.liftStates[coordKey([2, 0, 2])]).toBe(true);
    expect(raised.state.blocks[0]?.pos).toEqual([2, 2, 2]);
    expect(raised.state.blocks[0]?.kind).toBe('mirrorSlash');

    // 4. Store Undo semantics on L31: move before push -> push m1 -> undo restores pre-pathfinding playerPos & m1 pos/kind
    const store = useGameStore.getState();
    store.loadLevel('level31');
    expect(useGameStore.getState().moveTo([5, 1, 2])).toBe(true);
    expect(useGameStore.getState().state.playerPos).toEqual([5, 1, 2]);
    expect(useGameStore.getState().interactBlock('m1', 'W')).toBe(true);
    expect(useGameStore.getState().state.blocks[0]?.pos).toEqual([2, 1, 4]);
    expect(useGameStore.getState().state.blocks[0]?.kind).toBe('mirrorSlash');
    expect(useGameStore.getState().undo()).toBe(true);
    expect(useGameStore.getState().state.playerPos).toEqual([5, 1, 2]);
    expect(useGameStore.getState().state.blocks[0]?.pos).toEqual([3, 1, 4]);
    expect(useGameStore.getState().state.blocks[0]?.kind).toBe('mirrorSlash');
  });
});
