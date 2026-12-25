import { describe, expect, it } from 'vitest';
import {
  applyAction,
  calcStars,
  deriveWorld,
  initState,
  validateLevel,
} from '../../src/core/engine';
import { coordKey } from '../../src/core/grid';
import { replaySolution, solveFromState, solveLevel } from '../../src/core/solver';
import { LEVELS } from '../../src/levels';

describe('levels & solver gate', () => {
  for (const level of LEVELS) {
    it(`[${level.id}] ${level.name}: passes validateLevel, solver gate, and solution replay`, () => {
      const validation = validateLevel(level);
      expect(validation.errors).toEqual([]);
      expect(validation.valid).toBe(true);

      const solved = solveLevel(level);
      expect(solved.status).toBe('solvable');
      expect(solved.minInteractions).toBeDefined();
      expect(solved.steps).toBeDefined();

      const minInteractions = solved.minInteractions!;
      expect(minInteractions).toBeGreaterThanOrEqual(level.expectedMinMoves);
      expect(level.parMoves).toBeGreaterThanOrEqual(minInteractions);

      const steps = solved.steps!;
      expect(steps[steps.length - 1]?.type).toBe('moveToGoal');

      const replay = replaySolution(level, initState(level), steps);
      expect(replay.ok).toBe(true);
      if (replay.ok) {
        expect(replay.finalState.isWon).toBe(true);
        expect(replay.finalState.moves).toBe(minInteractions);
        expect(calcStars(replay.finalState.moves, level.parMoves)).toBe(3);
      }
    });
  }

  describe('L03 multi-branch verification (optimal 3-step, lightBridge 4-step, and dead-end unsolvable)', () => {
    const l03 = LEVELS.find((l) => l.id === 'level03')!;

    it('Branch 1: solves L03 optimally in 3 interactions (3 stars)', () => {
      let state = initState(l03);

      // 1. Rotate prism p1: WN(3) -> NE(0)
      let res = applyAction(l03, state, { type: 'rotatePrism', prismId: 'p1' });
      expect(res.ok).toBe(true);
      state = res.state;

      // 2. Push b1 South: (4,2,1) -> (4,2,2)
      res = applyAction(l03, state, { type: 'pushBlock', blockId: 'b1', dir: 'S' });
      expect(res.ok).toBe(true);
      state = res.state;

      // 3. Push b1 South: (4,2,2) -> (4,2,3) -> falls to (4,1,3)
      res = applyAction(l03, state, { type: 'pushBlock', blockId: 'b1', dir: 'S' });
      expect(res.ok).toBe(true);
      state = res.state;
      expect(state.blocks[0]?.pos).toEqual([4, 1, 3]);

      // Move to goal (7,1,3)
      res = applyAction(l03, state, { type: 'move', target: l03.goal });
      expect(res.ok).toBe(true);
      state = res.state;

      expect(state.isWon).toBe(true);
      expect(state.moves).toBe(3);
      expect(calcStars(state.moves, l03.parMoves)).toBe(3);
    });

    it('Branch 2: solves L03 in 4 interactions by dropping block onto LightBridge (2 stars)', () => {
      let state = initState(l03);

      // 1. Rotate prism p1 -> NE(0)
      let res = applyAction(l03, state, { type: 'rotatePrism', prismId: 'p1' });
      expect(res.ok).toBe(true);
      state = res.state;

      // 2. Push b1 West: (4,2,1) -> (3,2,1)
      res = applyAction(l03, state, { type: 'pushBlock', blockId: 'b1', dir: 'W' });
      expect(res.ok).toBe(true);
      state = res.state;

      // 3. Push b1 South: (3,2,1) -> (3,2,2)
      res = applyAction(l03, state, { type: 'pushBlock', blockId: 'b1', dir: 'S' });
      expect(res.ok).toBe(true);
      state = res.state;

      // 4. Push b1 South: (3,2,2) -> (3,2,3) -> falls onto lightBridge at (3,1,3)!
      res = applyAction(l03, state, { type: 'pushBlock', blockId: 'b1', dir: 'S' });
      expect(res.ok).toBe(true);
      state = res.state;
      expect(state.blocks[0]?.pos).toEqual([3, 1, 3]);

      // Verify both lightBridge(3,0,3) and shadowBridge(6,0,3) are active
      const world = deriveWorld(l03, state);
      expect(world.activeBridges.has(coordKey([3, 0, 3]))).toBe(true);
      expect(world.activeBridges.has(coordKey([6, 0, 3]))).toBe(true);

      // Walk down stair to goal (7,1,3)
      res = applyAction(l03, state, { type: 'move', target: l03.goal });
      expect(res.ok).toBe(true);
      state = res.state;

      expect(state.isWon).toBe(true);
      expect(state.moves).toBe(4);
      expect(calcStars(state.moves, l03.parMoves)).toBe(2);
    });

    it('Branch 3: detects all three dead-end pushes in L03 as status "unsolvable"', () => {
      const afterRotate = applyAction(l03, initState(l03), {
        type: 'rotatePrism',
        prismId: 'p1',
      });
      expect(afterRotate.ok).toBe(true);
      const baseState = afterRotate.state;

      // Dead-end A: Push North to top edge (4,2,0)
      const deadNorth = applyAction(l03, baseState, {
        type: 'pushBlock',
        blockId: 'b1',
        dir: 'N',
      });
      expect(deadNorth.ok).toBe(true);
      expect(solveFromState(l03, deadNorth.state).status).toBe('unsolvable');

      // Dead-end B: Push East onto stair high exit (5,2,1)
      const deadEast = applyAction(l03, baseState, {
        type: 'pushBlock',
        blockId: 'b1',
        dir: 'E',
      });
      expect(deadEast.ok).toBe(true);
      expect(solveFromState(l03, deadEast.state).status).toBe('unsolvable');

      // Dead-end C: Push West twice dropping onto West bank (2,1,1)
      const west1 = applyAction(l03, baseState, {
        type: 'pushBlock',
        blockId: 'b1',
        dir: 'W',
      });
      expect(west1.ok).toBe(true);
      const west2 = applyAction(l03, west1.state, {
        type: 'pushBlock',
        blockId: 'b1',
        dir: 'W',
      });
      expect(west2.ok).toBe(true);
      expect(west2.state.blocks[0]?.pos).toEqual([2, 1, 1]);
      expect(solveFromState(l03, west2.state).status).toBe('unsolvable');
    });
  });
});
