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
import { isGrandFinale } from '../../src/core/types';
import { LEVELS } from '../../src/levels';

describe('levels & solver gate', () => {
  for (const level of LEVELS) {
    it(`[${level.id}] ${level.name}: passes validateLevel, solver gate, and solution replay`, () => {
      const validation = validateLevel(level);
      expect(validation.errors).toEqual([]);
      expect(validation.valid).toBe(true);

      const t0 = performance.now();
      const solved = solveLevel(level);
      const elapsedMs = performance.now() - t0;
      expect(elapsedMs).toBeLessThan(200);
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

  describe('L05 Rising Dais stand-position divergence (standing on lift vs ground)', () => {
    const l05 = LEVELS.find((l) => l.id === 'level08')!;

    it('lifts player to y=2 when rotating p1 from dais (3,1,2) vs keeps player on ground from (2,1,3)', () => {
      const s0 = initState(l05);
      // Step 1: Rotate p1 once (SW 2 -> WN 3), lift stays low
      const step1 = applyAction(l05, s0, { type: 'rotatePrism', prismId: 'p1' });
      expect(step1.ok).toBe(true);
      if (!step1.ok) return;
      expect(step1.state.liftStates[coordKey([3, 0, 2])]).toBe(false);

      // Branch A (ground): rotate p1 from ground (2,1,3) -> lift rises empty, player stays at y=1, still solvable by cycling prism
      const fromGround = applyAction(l05, step1.state, {
        type: 'rotatePrism',
        prismId: 'p1',
        standPos: [2, 1, 3],
      });
      expect(fromGround.ok).toBe(true);
      if (!fromGround.ok) return;
      expect(fromGround.state.liftStates[coordKey([3, 0, 2])]).toBe(true);
      expect(fromGround.state.playerPos).toEqual([2, 1, 3]);
      expect(applyAction(l05, fromGround.state, { type: 'move', target: l05.goal }).ok).toBe(false);
      expect(solveFromState(l05, fromGround.state).status).toBe('solvable');

      // Branch B (on dais): rotate p1 from dais (3,1,2) -> player rides lift up to (3,2,2) and walks straight to goal (5,2,2)
      const fromDais = applyAction(l05, step1.state, {
        type: 'rotatePrism',
        prismId: 'p1',
        standPos: [3, 1, 2],
      });
      expect(fromDais.ok).toBe(true);
      if (!fromDais.ok) return;
      expect(fromDais.state.liftStates[coordKey([3, 0, 2])]).toBe(true);
      expect(fromDais.state.playerPos).toEqual([3, 2, 2]);
      expect(fromDais.state.moves).toBe(2);

      const winRes = applyAction(l05, fromDais.state, { type: 'move', target: l05.goal });
      expect(winRes.ok).toBe(true);
      if (winRes.ok) {
        expect(winRes.state.isWon).toBe(true);
        expect(calcStars(winRes.state.moves, l05.parMoves)).toBe(3);
      }
    });
  });

  describe('L06 Shadow on Light (block sustains lightBridge, blocks downstream shadowBridge, dead-end corner)', () => {
    const l06 = LEVELS.find((l) => l.id === 'level09')!;

    it('keeps lightBridge(3,0,2) active under block b1 while condensing shadowBridge(6,0,2)', () => {
      let state = initState(l06);

      // 1. Rotate p1 -> NE(0) to light lightBridge(3,0,2) and dissolve shadowBridge(6,0,2)
      let res = applyAction(l06, state, { type: 'rotatePrism', prismId: 'p1' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.state;
      expect(res.world.activeBridges.has(coordKey([3, 0, 2]))).toBe(true);
      expect(res.world.activeBridges.has(coordKey([6, 0, 2]))).toBe(false);

      // 2-4. Push b1 W, W, N onto active lightBridge(3,0,2)
      for (const dir of ['W', 'W', 'N'] as const) {
        res = applyAction(l06, state, { type: 'pushBlock', blockId: 'b1', dir });
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        state = res.state;
      }

      expect(state.blocks[0]?.pos).toEqual([3, 1, 2]);
      const world = deriveWorld(l06, state);
      // Light-first keeps (3,1,2) lit so lightBridge stays solid, while blocking downstream (6,1,2)
      expect(world.litCoords.has(coordKey([3, 1, 2]))).toBe(true);
      expect(world.litCoords.has(coordKey([6, 1, 2]))).toBe(false);
      expect(world.activeBridges.has(coordKey([3, 0, 2]))).toBe(true);
      expect(world.activeBridges.has(coordKey([6, 0, 2]))).toBe(true);

      const win = applyAction(l06, state, { type: 'move', target: l06.goal });
      expect(win.ok).toBe(true);
      if (win.ok) {
        expect(win.state.isWon).toBe(true);
        expect(win.state.moves).toBe(4);
        expect(calcStars(win.state.moves, l06.parMoves)).toBe(3);
      }
    });

    it('detects east-corner dead-end push in L06 as status "unsolvable"', () => {
      const rot = applyAction(l06, initState(l06), { type: 'rotatePrism', prismId: 'p1' });
      expect(rot.ok).toBe(true);
      if (!rot.ok) return;

      // Push b1 East to (6,1,3) — trapped against eastern drop and virtual shadowBridge
      const deadEast = applyAction(l06, rot.state, {
        type: 'pushBlock',
        blockId: 'b1',
        dir: 'E',
      });
      expect(deadEast.ok).toBe(true);
      if (!deadEast.ok) return;
      expect(deadEast.state.blocks[0]?.pos).toEqual([6, 1, 3]);
      expect(solveFromState(l06, deadEast.state).status).toBe('unsolvable');
    });
  });

  describe('L07 Forked Garden (T-splitter fork & mandatory block interception)', () => {
    const l07 = LEVELS.find((l) => l.id === 'level11')!;

    it('requires crossing lightBridge(3,0,4) and blocking p1 branch at (5,1,0) to condense shadowBridge(6,0,0)', () => {
      let state = initState(l07);

      // Initially lightBridge(3,0,4) is dark so goal is unreachable
      expect(applyAction(l07, state, { type: 'move', target: l07.goal }).ok).toBe(false);

      // 1. Rotate p0 -> feeds unreachable island splitter s1 -> lights L1(3,0,4) AND dissolves S1(6,0,0)
      let res = applyAction(l07, state, { type: 'rotatePrism', prismId: 'p0' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.state;
      expect(res.world.activeBridges.has(coordKey([3, 0, 4]))).toBe(true);
      expect(res.world.activeBridges.has(coordKey([6, 0, 0]))).toBe(false);

      // Dead-end check: pushing b1 South onto rim (6,1,4) makes level unsolvable
      const deadSouth = applyAction(l07, state, { type: 'pushBlock', blockId: 'b1', dir: 'S' });
      expect(deadSouth.ok).toBe(true);
      if (deadSouth.ok) {
        expect(solveFromState(l07, deadSouth.state).status).toBe('unsolvable');
      }

      // 2-5. Push b1 W, N, N, N to (5,1,0)
      for (const dir of ['W', 'N', 'N', 'N'] as const) {
        res = applyAction(l07, state, { type: 'pushBlock', blockId: 'b1', dir });
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        state = res.state;
      }
      expect(state.blocks[0]?.pos).toEqual([5, 1, 0]);
      const world = deriveWorld(l07, state);
      expect(world.activeBridges.has(coordKey([3, 0, 4]))).toBe(true);
      expect(world.activeBridges.has(coordKey([6, 0, 0]))).toBe(true);

      const win = applyAction(l07, state, { type: 'move', target: l07.goal });
      expect(win.ok).toBe(true);
      if (win.ok) {
        expect(win.state.isWon).toBe(true);
        expect(win.state.moves).toBe(5);
      }
    });
  });

  describe('L08 Stone Elevator & L09 Pillar of Shadow (lightLift vertical carry + pillar occlusion)', () => {
    const l08 = LEVELS.find((l) => l.id === 'level13')!;
    const l09 = LEVELS.find((l) => l.id === 'level15')!;

    it('L08 elevates b1 on lightLift(2,0,2) to y=2 to block upper emitter e2 and condense upper shadowBridge(4,1,4)', () => {
      let state = initState(l08);
      // Push b1 North onto low lift (2,1,2)
      let res = applyAction(l08, state, { type: 'pushBlock', blockId: 'b1', dir: 'N' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.state;
      expect(state.blocks[0]?.pos).toEqual([2, 1, 2]);

      // Rotate p1 -> lift rises carrying b1 to (2,2,2)
      res = applyAction(l08, state, { type: 'rotatePrism', prismId: 'p1' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.state;
      expect(state.liftStates[coordKey([2, 0, 2])]).toBe(true);
      expect(state.blocks[0]?.pos).toEqual([2, 2, 2]);

      // Climb stair and push b1 East twice into y=2 beam at (4,2,2)
      for (const dir of ['E', 'E'] as const) {
        res = applyAction(l08, state, { type: 'pushBlock', blockId: 'b1', dir });
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        state = res.state;
      }
      expect(state.blocks[0]?.pos).toEqual([4, 2, 2]);
      expect(deriveWorld(l08, state).activeBridges.has(coordKey([4, 1, 4]))).toBe(true);

      const win = applyAction(l08, state, { type: 'move', target: l08.goal });
      expect(win.ok).toBe(true);
      if (win.ok) {
        expect(win.state.isWon).toBe(true);
        expect(win.state.moves).toBe(4);
      }
    });

    it('L09 uses raised lightLift(3,0,2) both to lift b1 to y=2 and to shield lower shadowBridge(7,0,2) via its pillar', () => {
      let state = initState(l09);

      // Push b1 N, W onto low lift (3,1,2)
      for (const dir of ['N', 'W'] as const) {
        const res = applyAction(l09, state, { type: 'pushBlock', blockId: 'b1', dir });
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        state = res.state;
      }
      expect(state.blocks[0]?.pos).toEqual([3, 1, 2]);

      // Rotate p1 -> lift rises to y=2 carrying b1, and its pillar at (3,1,2) blocks y=1 beam to protect shadowBridge(7,0,2)
      let res = applyAction(l09, state, { type: 'rotatePrism', prismId: 'p1' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.state;
      expect(state.liftStates[coordKey([3, 0, 2])]).toBe(true);
      expect(state.blocks[0]?.pos).toEqual([3, 2, 2]);
      expect(res.world.litCoords.has(coordKey([3, 1, 2]))).toBe(true);
      expect(res.world.litCoords.has(coordKey([7, 1, 2]))).toBe(false);
      expect(res.world.activeBridges.has(coordKey([7, 0, 2]))).toBe(true);
      expect(res.world.activeBridges.has(coordKey([5, 1, 0]))).toBe(false);

      // Push b1 North twice at y=2 to (3,2,0) to condense upper shadowBridge(5,1,0)
      for (const dir of ['N', 'N'] as const) {
        res = applyAction(l09, state, { type: 'pushBlock', blockId: 'b1', dir });
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        state = res.state;
      }
      expect(state.blocks[0]?.pos).toEqual([3, 2, 0]);
      const world = deriveWorld(l09, state);
      // Both upper and lower shadow bridges are active simultaneously
      expect(world.activeBridges.has(coordKey([5, 1, 0]))).toBe(true);
      expect(world.activeBridges.has(coordKey([7, 0, 2]))).toBe(true);

      const win = applyAction(l09, state, { type: 'move', target: l09.goal });
      expect(win.ok).toBe(true);
      if (win.ok) {
        expect(win.state.isWon).toBe(true);
        expect(win.state.moves).toBe(5);
      }
    });
  });

  describe('L10 Helio-Sanctuary (all-mechanism finale verification)', () => {
    const l10 = LEVELS.find((l) => l.id === 'level17')!;

    it('unites splitter, prism, block, lightLift, lightBridge, shadowBridge, and stair in 7 optimal moves', () => {
      const solved = solveLevel(l10);
      expect(solved.status).toBe('solvable');
      expect(solved.minInteractions).toBe(7);
      const steps = solved.steps!;

      // Optimal solution must use splitter rotation, prism rotation, and block pushes
      expect(steps.some((s) => s.type === 'rotateSplitter' && s.splitterId === 's1')).toBe(true);
      expect(steps.some((s) => s.type === 'rotatePrism' && s.prismId === 'p1')).toBe(true);
      expect(steps.filter((s) => s.type === 'pushBlock').length).toBeGreaterThanOrEqual(5);

      const replay = replaySolution(l10, initState(l10), steps);
      expect(replay.ok).toBe(true);
      if (!replay.ok) return;
      expect(replay.finalState.isWon).toBe(true);
      expect(replay.finalState.moves).toBe(7);
      expect(replay.finalState.liftStates[coordKey([5, 0, 1])]).toBe(true);
      expect(replay.finalState.blocks[0]?.pos).toEqual([4, 2, 0]);
      const finalWorld = deriveWorld(l10, replay.finalState);
      expect(finalWorld.activeBridges.has(coordKey([2, 0, 5]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([1, 1, 0]))).toBe(true);
      expect(calcStars(replay.finalState.moves, l10.parMoves)).toBe(3);
    });
  });

  describe('L11 Vertical Dawn (1F up -> 2F down vertical shaft, side shadowBridge consequence)', () => {
    const l11 = LEVELS.find((l) => l.id === 'level19')!;

    it('sends +Y vertical beam from vp1 to vp2, dissolves side shadowBridge on wrong facing 0, and solves in 3 moves', () => {
      let state = initState(l11);
      // Initially vp1 faces S (2), so vertical shaft is dark and 2F lightBridges are virtual
      const w0 = deriveWorld(l11, state);
      expect(w0.beams.some((b) => b.dir === 'U')).toBe(false);
      expect(w0.activeBridges.has(coordKey([3, 1, 2]))).toBe(true);
      expect(w0.activeBridges.has(coordKey([4, 1, 4]))).toBe(false);

      // 1. Rotate 1F vp1 (up): 2 -> 3 (W aperture catches E beam -> shoots 'U' into 2F vp2)
      let res = applyAction(l11, state, { type: 'rotateVerticalPrism', verticalPrismId: 'vp1' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.state;
      expect(res.world.beams.some((b) => b.dir === 'U' && b.terminatedBy === 'verticalPrism')).toBe(
        true,
      );
      // vp2 initially faces W (3), harmlessly firing West; shadowBridge(3,1,2) remains solid so player can climb
      expect(res.world.activeBridges.has(coordKey([3, 1, 2]))).toBe(true);

      // 2. Climb stair and rotate 2F vp2 (down): 3 -> 0 (N) -> dissolves side shadowBridge(3,1,2)!
      res = applyAction(l11, state, { type: 'rotateVerticalPrism', verticalPrismId: 'vp2' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.state;
      expect(res.world.activeBridges.has(coordKey([3, 1, 2]))).toBe(false);
      expect(res.world.activeBridges.has(coordKey([4, 1, 4]))).toBe(false);

      // 3. Rotate 2F vp2 again: 0 -> 1 (E) -> restores shadowBridge & solidifies both 2F lightBridges to Goal!
      res = applyAction(l11, state, { type: 'rotateVerticalPrism', verticalPrismId: 'vp2' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.state;
      expect(res.world.activeBridges.has(coordKey([3, 1, 2]))).toBe(true);
      expect(res.world.activeBridges.has(coordKey([4, 1, 4]))).toBe(true);
      expect(res.world.activeBridges.has(coordKey([5, 1, 4]))).toBe(true);

      const win = applyAction(l11, state, { type: 'move', target: l11.goal });
      expect(win.ok).toBe(true);
      if (win.ok) {
        expect(win.state.isWon).toBe(true);
        expect(win.state.moves).toBe(3);
        expect(calcStars(win.state.moves, l11.parMoves)).toBe(3);
      }
    });
  });

  describe('L12 Skyward Well (dual -Y downward light wells: reversible 1F refraction + direct bridge strike)', () => {
    const l12 = LEVELS.find((l) => l.id === 'level20')!;

    it('splits 2F beam into two -Y wells, reversibly refracting Well 1 via 1F vpUp1 and directly lighting Bridge B via Well 2 in 4 moves', () => {
      const solved = solveLevel(l12);
      expect(solved.status).toBe('solvable');
      expect(solved.minInteractions).toBe(4);
      const steps = solved.steps!;

      expect(steps.some((s) => s.type === 'rotateSplitter' && s.splitterId === 's1')).toBe(true);
      expect(
        steps.filter((s) => s.type === 'rotateVerticalPrism').length,
      ).toBe(3);

      const replay = replaySolution(l12, initState(l12), steps);
      expect(replay.ok).toBe(true);
      if (!replay.ok) return;
      expect(replay.finalState.isWon).toBe(true);
      expect(replay.finalState.moves).toBe(4);

      const finalWorld = deriveWorld(l12, replay.finalState);
      // Both downward '-Y' vertical beams must be active simultaneously
      const downBeams = finalWorld.beams.filter((b) => b.dir === 'D');
      expect(downBeams.length).toBe(2);
      // Well 1 hits 1F vpUp1 and refracts South horizontally across Bridge A (1,0,4)
      expect(
        finalWorld.beams.some(
          (b) => b.dir === 'S' && b.from[0] === 1 && b.from[1] === 1 && b.from[2] === 2,
        ),
      ).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([1, 0, 4]))).toBe(true);
      // Well 2 strikes (5,1,2) directly from above and passes through Bridge B (5,0,2)
      expect(finalWorld.litCoords.has(coordKey([5, 1, 2]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([5, 0, 2]))).toBe(true);
      expect(calcStars(replay.finalState.moves, l12.parMoves)).toBe(3);
    });
  });

  describe('L13 Split Across Floors (cross-floor T-splitter dual-split -> 2F block -> side-wing single output)', () => {
    const l13 = LEVELS.find((l) => l.id === 'level21')!;

    it('uses 1F T-splitter split + 2F vertical shaft + 2F block + side-wing single output in 5 optimal moves', () => {
      const solved = solveLevel(l13);
      expect(solved.status).toBe('solvable');
      expect(solved.minInteractions).toBe(5);
      const steps = solved.steps!;

      // Optimal path must rotate s1 twice (1-to-2 split, then side-wing single output W), push b1 on 2F, and rotate both 2F down prisms
      expect(steps.filter((s) => s.type === 'rotateSplitter' && s.splitterId === 's1').length).toBe(
        2,
      );
      expect(steps.some((s) => s.type === 'pushBlock' && s.blockId === 'b1')).toBe(true);
      expect(steps.filter((s) => s.type === 'rotateVerticalPrism').length).toBe(2);

      // Step-by-step check: initial 1F shadowBridge(5,0,3) is dissolved while s1 fires E
      const w0 = deriveWorld(l13, initState(l13));
      expect(w0.activeBridges.has(coordKey([3, 0, 3]))).toBe(true);
      expect(w0.activeBridges.has(coordKey([5, 0, 3]))).toBe(false);
      expect(w0.beams.some((b) => b.dir === 'U')).toBe(false);

      const replay = replaySolution(l13, initState(l13), steps);
      expect(replay.ok).toBe(true);
      if (!replay.ok) return;
      expect(replay.finalState.isWon).toBe(true);
      expect(replay.finalState.moves).toBe(5);
      // s1 ends at facing 3 (W single output), b1 rests at [4,2,0]
      expect(replay.finalState.splitterFacings['s1']).toBe(3);
      expect(replay.finalState.blocks[0]?.pos).toEqual([4, 2, 0]);

      const finalWorld = deriveWorld(l13, replay.finalState);
      // Upward shaft (0,1,3)->(0,2,3) and downward well (7,2,3)->(7,0,3) both active simultaneously
      expect(finalWorld.beams.some((b) => b.dir === 'U')).toBe(true);
      expect(finalWorld.beams.some((b) => b.dir === 'D')).toBe(true);
      // Both 1F shadowBridge(5,0,3) and downward-lit lightBridge(7,0,3) are active
      expect(finalWorld.activeBridges.has(coordKey([5, 0, 3]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([7, 0, 3]))).toBe(true);
      expect(calcStars(replay.finalState.moves, l13.parMoves)).toBe(3);
    });
  });

  describe('L14 Elevated Interception (lightLift raises block to intercept isolated 2F beam & extinguish downward well)', () => {
    const l14 = LEVELS.find((l) => l.id === 'level23')!;

    it('raises b1 on lightLift(3,0,1) to y=2 to block eHigh, condenses 1F shadowBridge(6,0,1), and solves in 6 optimal moves', () => {
      const s0 = initState(l14);
      const w0 = deriveWorld(l14, s0);
      // Initially isolated 2F eHigh feeds isolated vpDown1(6,2,1), dissolving 1F shadowBridge(6,0,1)
      expect(w0.beams.some((b) => b.dir === 'D' && b.from[0] === 6 && b.from[1] === 2)).toBe(true);
      expect(w0.activeBridges.has(coordKey([6, 0, 1]))).toBe(false);

      const solved = solveLevel(l14);
      expect(solved.status).toBe('solvable');
      expect(solved.minInteractions).toBe(6);
      const steps = solved.steps!;

      expect(steps.some((s) => s.type === 'rotateSplitter' && s.splitterId === 's1')).toBe(true);
      expect(steps.filter((s) => s.type === 'pushBlock' && s.blockId === 'b1').length).toBe(3);
      expect(steps.filter((s) => s.type === 'rotateVerticalPrism').length).toBe(2);

      const replay = replaySolution(l14, s0, steps);
      expect(replay.ok).toBe(true);
      if (!replay.ok) return;
      expect(replay.finalState.isWon).toBe(true);
      expect(replay.finalState.moves).toBe(6);
      // Block is elevated to [3,2,1] on raised lightLift(3,0,1)
      expect(replay.finalState.liftStates[coordKey([3, 0, 1])]).toBe(true);
      expect(replay.finalState.blocks[0]?.pos).toEqual([3, 2, 1]);

      const finalWorld = deriveWorld(l14, replay.finalState);
      // Downward well from vpDown1(6,2,1) is extinguished, condensing 1F shadowBridge(6,0,1)
      expect(finalWorld.beams.some((b) => b.dir === 'D')).toBe(false);
      expect(finalWorld.activeBridges.has(coordKey([6, 0, 1]))).toBe(true);
      // East vertical shaft lights 2F lightBridge(5,1,5) leading to 2F goal
      expect(finalWorld.beams.some((b) => b.dir === 'U')).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([5, 1, 5]))).toBe(true);
      expect(calcStars(replay.finalState.moves, l14.parMoves)).toBe(3);
    });

    it('detects mis-pushing b1 East to rim (5,1,3) as dead-end status "unsolvable"', () => {
      const deadEast = applyAction(l14, initState(l14), {
        type: 'pushBlock',
        blockId: 'b1',
        dir: 'E',
      });
      expect(deadEast.ok).toBe(true);
      if (!deadEast.ok) return;
      expect(deadEast.state.blocks[0]?.pos).toEqual([5, 1, 3]);
      expect(solveFromState(l14, deadEast.state).status).toBe('unsolvable');
    });
  });

  describe('L15 Celestial Pagoda (3-story y=1/y=2/y=3 all-mechanism vertical finale)', () => {
    const l15 = LEVELS.find((l) => l.id === 'level24')!;

    it('chains all mechanisms across 3 floors to ascend to the y=3 Torii summit in 7 optimal moves', () => {
      expect(l15.goal[1]).toBe(3);

      const solved = solveLevel(l15);
      expect(solved.status).toBe('solvable');
      expect(solved.minInteractions).toBe(7);
      const steps = solved.steps!;

      expect(steps.some((s) => s.type === 'rotateSplitter' && s.splitterId === 's1')).toBe(true);
      expect(steps.filter((s) => s.type === 'rotatePrism').length).toBe(2);
      expect(steps.filter((s) => s.type === 'rotateVerticalPrism').length).toBe(2);
      expect(steps.filter((s) => s.type === 'pushBlock' && s.blockId === 'b1').length).toBe(2);

      const replay = replaySolution(l15, initState(l15), steps);
      expect(replay.ok).toBe(true);
      if (!replay.ok) return;
      expect(replay.finalState.isWon).toBe(true);
      expect(replay.finalState.moves).toBe(7);
      expect(replay.finalState.playerPos).toEqual([7, 3, 0]);
      // Lift raised on 1F, block pushed on 2F to [4,2,2]
      expect(replay.finalState.liftStates[coordKey([4, 0, 3])]).toBe(true);
      expect(replay.finalState.blocks[0]?.pos).toEqual([4, 2, 2]);

      const finalWorld = deriveWorld(l15, replay.finalState);
      // Both upward shafts (1F->2F and 2F->3F) are active simultaneously
      const upBeams = finalWorld.beams.filter((b) => b.dir === 'U');
      expect(upBeams.length).toBe(2);
      // Bridges across all three tiers (1F, 2F, and 3F cloud bridge) are active simultaneously
      expect(finalWorld.activeBridges.has(coordKey([2, 0, 3]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([4, 0, 6]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([6, 1, 3]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([5, 1, 2]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([6, 2, 0]))).toBe(true);
      expect(calcStars(replay.finalState.moves, l15.parMoves)).toBe(3);
    });
  });

  describe('L16 Descending Stone (raised lightLift lowers block to y=1 + decoy dead-end pit)', () => {
    const l16 = LEVELS.find((l) => l.id === 'level25')!;

    it('pushes b1 onto raised lightLift(3,0,2), lowers it to y=1 via p1, and solves in 6 optimal moves', () => {
      const s0 = initState(l16);
      expect(s0.liftStates[coordKey([3, 0, 2])]).toBe(true);

      // 1-2. Push b1 East twice from (1,2,2) onto raised lift top (3,2,2)
      let state = s0;
      for (let i = 0; i < 2; i++) {
        const res = applyAction(l16, state, { type: 'pushBlock', blockId: 'b1', dir: 'E' });
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        state = res.state;
      }
      expect(state.blocks[0]?.pos).toEqual([3, 2, 2]);

      // 3. Cut p1 from North side -> lift lowers b1 cleanly from (3,2,2) to (3,1,2)
      const cutRes = applyAction(l16, state, {
        type: 'rotatePrism',
        prismId: 'p1',
        standPos: [4, 1, 0],
      });
      expect(cutRes.ok).toBe(true);
      if (!cutRes.ok) return;
      state = cutRes.state;
      expect(state.liftStates[coordKey([3, 0, 2])]).toBe(false);
      expect(state.blocks[0]?.pos).toEqual([3, 1, 2]);

      // 4-6. Push b1 South 3 times into y=1 beam (3,1,5) -> condenses shadowBridge(5,0,5)
      for (let i = 0; i < 3; i++) {
        const res = applyAction(l16, state, { type: 'pushBlock', blockId: 'b1', dir: 'S' });
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        state = res.state;
      }
      expect(state.blocks[0]?.pos).toEqual([3, 1, 5]);
      expect(deriveWorld(l16, state).activeBridges.has(coordKey([5, 0, 5]))).toBe(true);

      const win = applyAction(l16, state, { type: 'move', target: l16.goal });
      expect(win.ok).toBe(true);
      if (win.ok) {
        expect(win.state.isWon).toBe(true);
        expect(win.state.moves).toBe(6);
        expect(calcStars(win.state.moves, l16.parMoves)).toBe(3);
      }
    });

    it('detects pushing b1 North into decoy dead-end pit (1,1,0) as status "unsolvable"', () => {
      const n1 = applyAction(l16, initState(l16), { type: 'pushBlock', blockId: 'b1', dir: 'N' });
      expect(n1.ok).toBe(true);
      if (!n1.ok) return;
      const n2 = applyAction(l16, n1.state, { type: 'pushBlock', blockId: 'b1', dir: 'N' });
      expect(n2.ok).toBe(true);
      if (!n2.ok) return;
      expect(n2.state.blocks[0]?.pos).toEqual([1, 1, 0]);
      expect(solveFromState(l16, n2.state).status).toBe('unsolvable');
    });
  });

  describe('L17 Trapdoor Drop (y=3 block falls through extinguished y=2 lightBridge into sealed y=1 corridor)', () => {
    const l17 = LEVELS.find((l) => l.id === 'level26')!;

    it('lights y=2 bridge, moves b1 onto (3,3,2), then extinguishes bridge to drop b1 into (3,1,2) in 5 moves', () => {
      let state = initState(l17);
      // 1-2. Align p1 & vpUp to materialize y=2 lightBridges (3,2,1) & (3,2,2)
      let res = applyAction(l17, state, { type: 'rotatePrism', prismId: 'p1' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.state;
      res = applyAction(l17, state, { type: 'rotateVerticalPrism', verticalPrismId: 'vpUp' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.state;
      expect(res.world.activeBridges.has(coordKey([3, 2, 2]))).toBe(true);

      // 3-4. Climb to y=3 and push b1 onto active y=2 trapdoor at (3,3,2)
      for (const dir of ['E', 'S'] as const) {
        res = applyAction(l17, state, { type: 'pushBlock', blockId: 'b1', dir });
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        state = res.state;
      }
      expect(state.blocks[0]?.pos).toEqual([3, 3, 2]);

      // 5. Return downstairs and rotate p1 -> extinguishes (3,2,2) -> b1 drops through y=2 to sealed corridor (3,1,2)
      res = applyAction(l17, state, { type: 'rotatePrism', prismId: 'p1' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.state;
      expect(state.blocks[0]?.pos).toEqual([3, 1, 2]);
      expect(res.world.activeBridges.has(coordKey([3, 2, 2]))).toBe(false);
      expect(res.world.activeBridges.has(coordKey([5, 0, 2]))).toBe(true);

      const win = applyAction(l17, state, { type: 'move', target: l17.goal });
      expect(win.ok).toBe(true);
      if (win.ok) {
        expect(win.state.isWon).toBe(true);
        expect(win.state.moves).toBe(5);
        expect(calcStars(win.state.moves, l17.parMoves)).toBe(3);
      }
    });
  });

  describe('L18 Converging Rays (T-splitter 1-to-2 split transitioning to side-wing single output)', () => {
    const l18 = LEVELS.find((l) => l.id === 'level27')!;

    it('transitions s1 from facing 0 (1-to-2 split from eA) to facing 2 (side-wing single output from eB) in 5 moves', () => {
      const s0 = initState(l18);
      const w0 = deriveWorld(l18, s0);
      // Initially s1 faces 0 (N): 1-to-2 split lights both West & East lightBridges while dissolving shadowBridge(5,0,2)
      expect(s0.splitterFacings['s1']).toBe(0);
      expect(w0.activeBridges.has(coordKey([2, 0, 2]))).toBe(true);
      expect(w0.activeBridges.has(coordKey([6, 0, 2]))).toBe(true);
      expect(w0.activeBridges.has(coordKey([5, 0, 2]))).toBe(false);

      const solved = solveLevel(l18);
      expect(solved.status).toBe('solvable');
      expect(solved.minInteractions).toBe(5);
      const steps = solved.steps!;
      expect(steps.filter((s) => s.type === 'rotateSplitter' && s.splitterId === 's1').length).toBe(
        2,
      );

      const replay = replaySolution(l18, s0, steps);
      expect(replay.ok).toBe(true);
      if (!replay.ok) return;
      // Final s1 facing 2 (S): blocks eA, catches eB via West wing -> single S output into vertical shaft
      expect(replay.finalState.splitterFacings['s1']).toBe(2);
      const finalWorld = deriveWorld(l18, replay.finalState);
      expect(finalWorld.activeBridges.has(coordKey([5, 0, 2]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([6, 1, 0]))).toBe(true);
      expect(finalWorld.beams.some((b) => b.dir === 'U')).toBe(true);
      expect(calcStars(replay.finalState.moves, l18.parMoves)).toBe(3);
    });
  });

  describe('L19 Twin Dais Relay (mutually exclusive West horizontal lift & East -Y vertical lift)', () => {
    const l19 = LEVELS.find((l) => l.id === 'level29')!;

    it('rides transparent player up East -Y vertical lift(5,0,4) to y=2 in 6 optimal moves', () => {
      const solved = solveLevel(l19);
      expect(solved.status).toBe('solvable');
      expect(solved.minInteractions).toBe(6);

      const replay = replaySolution(l19, initState(l19), solved.steps!);
      expect(replay.ok).toBe(true);
      if (!replay.ok) return;
      expect(replay.finalState.isWon).toBe(true);
      expect(replay.finalState.moves).toBe(6);
      expect(replay.finalState.liftStates[coordKey([2, 0, 3])]).toBe(false);
      expect(replay.finalState.liftStates[coordKey([5, 0, 4])]).toBe(true);
      expect(replay.finalState.blocks[0]?.pos).toEqual([2, 2, 2]);
      const finalWorld = deriveWorld(l19, replay.finalState);
      expect(finalWorld.beams.some((b) => b.dir === 'D')).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([6, 1, 5]))).toBe(true);
      expect(calcStars(replay.finalState.moves, l19.parMoves)).toBe(3);
    });

    it('rolls back with OSCILLATION_LIMIT when attempting to raise b1 on East -Y vertical lift(5,0,4)', () => {
      let state = initState(l19);
      // Push b1 from (3,1,5) -> E(4,1,5) -> N(4,1,4) -> E(5,1,4) onto low East -Y lift
      for (const dir of ['E', 'N', 'E'] as const) {
        const res = applyAction(l19, state, { type: 'pushBlock', blockId: 'b1', dir });
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        state = res.state;
      }
      expect(state.blocks[0]?.pos).toEqual([5, 1, 4]);

      // Rotate p1: 2 -> 3 (West lift) succeeds; 3 -> 0 (East -Y lift with b1 aboard) -> OSCILLATION_LIMIT rollback
      const rot1 = applyAction(l19, state, {
        type: 'rotatePrism',
        prismId: 'p1',
        standPos: [4, 1, 3],
      });
      expect(rot1.ok).toBe(true);
      if (!rot1.ok) return;

      const osc = applyAction(l19, rot1.state, {
        type: 'rotatePrism',
        prismId: 'p1',
        standPos: [4, 1, 3],
      });
      expect(osc.ok).toBe(false);
      if (!osc.ok) {
        expect(osc.reason).toBe('OSCILLATION_LIMIT');
        expect(osc.state.blocks[0]?.pos).toEqual([5, 1, 4]);
      }
    });
  });

  describe('L20 Twin Inkstones Pagoda (dual-block 3-story finale under 200ms BFS)', () => {
    const l20 = LEVELS.find((l) => l.id === 'level30')!;

    it('uses both inkstones across y=1/y=2/y=3 to reach y=3 Torii summit in 8 moves under 200ms', () => {
      expect(l20.blocks.length).toBe(2);
      expect(l20.goal[1]).toBe(3);

      const t0 = performance.now();
      const solved = solveLevel(l20);
      const elapsedMs = performance.now() - t0;
      expect(elapsedMs).toBeLessThan(200);
      expect(solved.status).toBe('solvable');
      expect(solved.minInteractions).toBe(8);

      const steps = solved.steps!;
      expect(steps.some((s) => s.type === 'pushBlock' && s.blockId === 'b1')).toBe(true);
      expect(steps.some((s) => s.type === 'pushBlock' && s.blockId === 'b2')).toBe(true);
      expect(steps.some((s) => s.type === 'rotateSplitter' && s.splitterId === 's1')).toBe(true);
      expect(steps.some((s) => s.type === 'rotatePrism' && s.prismId === 'p1')).toBe(true);

      const replay = replaySolution(l20, initState(l20), steps);
      expect(replay.ok).toBe(true);
      if (!replay.ok) return;
      expect(replay.finalState.isWon).toBe(true);
      expect(replay.finalState.moves).toBe(8);
      expect(replay.finalState.playerPos).toEqual([7, 3, 0]);
      const finalWorld = deriveWorld(l20, replay.finalState);
      expect(finalWorld.activeBridges.has(coordKey([5, 0, 2]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([3, 0, 1]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([2, 2, 0]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([7, 2, 1]))).toBe(true);
      expect(calcStars(replay.finalState.moves, l20.parMoves)).toBe(3);
    });
  });

  describe('L21 Sliding Mirror (sequential mirrorSlash beam-sweep + decoy dead-ends)', () => {
    const l21 = LEVELS.find((l) => l.id === 'level31')!;

    it('slides mirrorSlash m1 West to light bridge 1, crosses, then sweeps East to light Goal bridge in 4 moves', () => {
      const s0 = initState(l21);
      const w0 = deriveWorld(l21, s0);
      expect(s0.blocks[0]?.kind).toBe('mirrorSlash');
      expect(w0.activeBridges.has(coordKey([2, 0, 2]))).toBe(false);
      expect(w0.activeBridges.has(coordKey([5, 0, 1]))).toBe(false);

      // 1. Push m1 West: (3,1,4) -> (2,1,4) lights prerequisite lightBridge(2,0,2)
      let res = applyAction(l21, s0, { type: 'pushBlock', blockId: 'm1', dir: 'W' });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      let state = res.state;
      expect(state.blocks[0]?.pos).toEqual([2, 1, 4]);
      expect(res.world.activeBridges.has(coordKey([2, 0, 2]))).toBe(true);
      expect(res.world.activeBridges.has(coordKey([5, 0, 1]))).toBe(false);

      // 2-4. Cross lightBridge(2,0,2) to West bank and push m1 East 3 times -> (5,1,4) lights Goal bridge(5,0,1)
      for (let i = 0; i < 3; i += 1) {
        res = applyAction(l21, state, { type: 'pushBlock', blockId: 'm1', dir: 'E' });
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        state = res.state;
      }
      expect(state.blocks[0]?.pos).toEqual([5, 1, 4]);
      expect(state.blocks[0]?.kind).toBe('mirrorSlash');
      expect(deriveWorld(l21, state).activeBridges.has(coordKey([5, 0, 1]))).toBe(true);

      const win = applyAction(l21, state, { type: 'move', target: l21.goal });
      expect(win.ok).toBe(true);
      if (win.ok) {
        expect(win.state.isWon).toBe(true);
        expect(win.state.moves).toBe(4);
        expect(calcStars(win.state.moves, l21.parMoves)).toBe(3);
      }
    });

    it('detects overshooting m1 West to (1,1,4) or East to (6,1,4) as unsolvable decoys', () => {
      const s0 = initState(l21);
      // West overshoot: push W twice to (1,1,4) against emitter e1(0,1,4)
      const w1 = applyAction(l21, s0, { type: 'pushBlock', blockId: 'm1', dir: 'W' });
      expect(w1.ok).toBe(true);
      if (!w1.ok) return;
      const w2 = applyAction(l21, w1.state, { type: 'pushBlock', blockId: 'm1', dir: 'W' });
      expect(w2.ok).toBe(true);
      if (!w2.ok) return;
      expect(w2.state.blocks[0]?.pos).toEqual([1, 1, 4]);
      expect(solveFromState(l21, w2.state).status).toBe('unsolvable');

      // East overshoot: solve up to (5,1,4), then push one tile too far East to (6,1,4)
      let st = w1.state;
      for (let i = 0; i < 4; i += 1) {
        const next = applyAction(l21, st, { type: 'pushBlock', blockId: 'm1', dir: 'E' });
        expect(next.ok).toBe(true);
        if (!next.ok) return;
        st = next.state;
      }
      expect(st.blocks[0]?.pos).toEqual([6, 1, 4]);
      expect(solveFromState(l21, st).status).toBe('unsolvable');
    });
  });

  describe('L22 Double-Faced Jade (simultaneous dual-face reflection lighting bridge + lift)', () => {
    const l22 = LEVELS.find((l) => l.id === 'level32')!;

    it('pushes mirrorBackslash m1 into (3,1,2) to reflect both faces simultaneously and win in 5 moves', () => {
      const solved = solveLevel(l22);
      expect(solved.status).toBe('solvable');
      expect(solved.minInteractions).toBe(5);
      const steps = solved.steps!;

      expect(steps.some((s) => s.type === 'rotatePrism' && s.prismId === 'p1')).toBe(true);
      expect(steps.filter((s) => s.type === 'pushBlock' && s.blockId === 'm1').length).toBe(4);

      const replay = replaySolution(l22, initState(l22), steps);
      expect(replay.ok).toBe(true);
      if (!replay.ok) return;
      expect(replay.finalState.isWon).toBe(true);
      expect(replay.finalState.moves).toBe(5);
      expect(replay.finalState.blocks[0]?.pos).toEqual([3, 1, 2]);
      expect(replay.finalState.blocks[0]?.kind).toBe('mirrorBackslash');

      const finalWorld = deriveWorld(l22, replay.finalState);
      // Both faces reflect simultaneously: SW face (N->W) lights lightBridge(1,0,2), NE face (S->E) raises lightLift(5,0,2)
      expect(finalWorld.activeBridges.has(coordKey([1, 0, 2]))).toBe(true);
      expect(finalWorld.activeLifts.has(coordKey([5, 0, 2]))).toBe(true);
      expect(
        finalWorld.beams.some(
          (b) => b.from[0] === 3 && b.from[1] === 1 && b.from[2] === 2 && b.dir === 'W',
        ),
      ).toBe(true);
      expect(
        finalWorld.beams.some(
          (b) => b.from[0] === 3 && b.from[1] === 1 && b.from[2] === 2 && b.dir === 'E',
        ),
      ).toBe(true);
      expect(calcStars(replay.finalState.moves, l22.parMoves)).toBe(3);
    });

    it('detects pushing m1 East onto decoy trap (3,1,4) in front of p1 as unsolvable', () => {
      let state = initState(l22);
      for (let i = 0; i < 2; i += 1) {
        const res = applyAction(l22, state, { type: 'pushBlock', blockId: 'm1', dir: 'E' });
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        state = res.state;
      }
      expect(state.blocks[0]?.pos).toEqual([3, 1, 4]);
      expect(solveFromState(l22, state).status).toBe('unsolvable');
    });
  });

  describe('L23 Cornerstone Bridge (Mirror Block on active lightBridge achieves 3 simultaneous effects)', () => {
    const l23 = LEVELS.find((l) => l.id === 'level34')!;

    it('parks mirrorSlash m1 on active lightBridge(3,0,2) to sustain it, condense shadowBridge(5,0,2), and light vpUp shaft in 5 moves', () => {
      const solved = solveLevel(l23);
      expect(solved.status).toBe('solvable');
      expect(solved.minInteractions).toBe(5);

      const replay = replaySolution(l23, initState(l23), solved.steps!);
      expect(replay.ok).toBe(true);
      if (!replay.ok) return;
      expect(replay.finalState.isWon).toBe(true);
      expect(replay.finalState.moves).toBe(5);
      expect(replay.finalState.blocks[0]?.pos).toEqual([3, 1, 2]);
      expect(replay.finalState.blocks[0]?.kind).toBe('mirrorSlash');

      const finalWorld = deriveWorld(l23, replay.finalState);
      // 1. Light-first keeps lightBridge(3,0,2) solid beneath m1
      expect(finalWorld.litCoords.has(coordKey([3, 1, 2]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([3, 0, 2]))).toBe(true);
      // 2. Occlusion behind m1 condenses shadowBridge(5,0,2)
      expect(finalWorld.activeBridges.has(coordKey([5, 0, 2]))).toBe(true);
      // 3. 90-degree reflection lights vpUp(3,1,0) -> vpDown(3,2,0) -> 2F lightBridge(5,1,0)
      expect(finalWorld.beams.some((b) => b.dir === 'U' && b.from[0] === 3 && b.from[2] === 0)).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([5, 1, 0]))).toBe(true);
      expect(calcStars(replay.finalState.moves, l23.parMoves)).toBe(3);
    });

    it('rejects bypassing lightBridge(3,0,2) by pushing m1 onto solid(4,0,2) (misses vpUp shaft)', () => {
      let state = initState(l23);
      const r1 = applyAction(l23, state, { type: 'rotatePrism', prismId: 'p1' });
      expect(r1.ok).toBe(true);
      if (!r1.ok) return;
      state = r1.state;
      for (const dir of ['N', 'N'] as const) {
        const res = applyAction(l23, state, { type: 'pushBlock', blockId: 'm1', dir });
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        state = res.state;
      }
      expect(state.blocks[0]?.pos).toEqual([4, 1, 2]);
      const world = deriveWorld(l23, state);
      expect(world.activeBridges.has(coordKey([5, 0, 2]))).toBe(true);
      expect(world.activeBridges.has(coordKey([5, 1, 0]))).toBe(false);
    });
  });

  describe('L24 Skyward Mirror (lightLift elevates Mirror Block to y=2 to intercept isolated high beam)', () => {
    const l24 = LEVELS.find((l) => l.id === 'level35')!;

    it('elevates mirrorBackslash m1 via lightLift(2,0,1) to intercept y=2 eHigh with zero fixed upper prisms in 7 moves', () => {
      // Verify zero fixed prisms/splitters/verticalPrisms exist at y >= 2
      expect(l24.prisms.every((p) => p.pos[1] < 2)).toBe(true);
      expect((l24.splitters ?? []).length).toBe(0);
      expect((l24.verticalPrisms ?? []).length).toBe(0);

      const solved = solveLevel(l24);
      expect(solved.status).toBe('solvable');
      expect(solved.minInteractions).toBe(7);

      const replay = replaySolution(l24, initState(l24), solved.steps!);
      expect(replay.ok).toBe(true);
      if (!replay.ok) return;
      expect(replay.finalState.isWon).toBe(true);
      expect(replay.finalState.moves).toBe(7);
      expect(replay.finalState.liftStates[coordKey([2, 0, 1])]).toBe(true);
      expect(replay.finalState.blocks[0]?.pos).toEqual([4, 2, 1]);
      expect(replay.finalState.playerPos).toEqual([1, 3, 5]);

      const finalWorld = deriveWorld(l24, replay.finalState);
      expect(finalWorld.activeBridges.has(coordKey([6, 1, 1]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([4, 1, 5]))).toBe(true);
      expect(
        finalWorld.beams.some(
          (b) => b.from[0] === 4 && b.from[1] === 2 && b.from[2] === 1 && b.dir === 'S',
        ),
      ).toBe(true);
      expect(calcStars(replay.finalState.moves, l24.parMoves)).toBe(3);
    });
  });

  describe('L25 Jade & Inkstone (heterogeneous inkstone + mirrorSlash synergy under 200ms BFS)', () => {
    const l25 = LEVELS.find((l) => l.id === 'level37')!;

    it('uses inkstone b1 to absorb e1 safely and mirrorSlash m1 to reflect into vpUp shaft in 8 moves under 200ms', () => {
      expect(l25.blocks.length).toBe(2);
      expect(l25.blocks.some((b) => b.kind === 'inkstone')).toBe(true);
      expect(l25.blocks.some((b) => b.kind === 'mirrorSlash')).toBe(true);

      const t0 = performance.now();
      const solved = solveLevel(l25);
      expect(performance.now() - t0).toBeLessThan(200);
      expect(solved.status).toBe('solvable');
      expect(solved.minInteractions).toBe(8);

      const replay = replaySolution(l25, initState(l25), solved.steps!);
      expect(replay.ok).toBe(true);
      if (!replay.ok) return;
      expect(replay.finalState.isWon).toBe(true);
      expect(replay.finalState.moves).toBe(8);
      expect(replay.finalState.blocks.find((b) => b.id === 'b1')?.pos).toEqual([2, 1, 2]);
      expect(replay.finalState.blocks.find((b) => b.id === 'm1')?.pos).toEqual([5, 1, 5]);

      const finalWorld = deriveWorld(l25, replay.finalState);
      // Inkstone b1 keeps both shadowBridge(2,0,0) and shadowBridge(4,0,2) condensed (zero side reflection)
      expect(finalWorld.activeBridges.has(coordKey([2, 0, 0]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([4, 0, 2]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([6, 0, 2]))).toBe(true);
      // Mirror block m1 stands on lightBridge(5,0,5) and powers vpUp(5,1,1) -> 2F lightBridge(6,1,1)
      expect(finalWorld.activeBridges.has(coordKey([5, 0, 5]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([6, 1, 1]))).toBe(true);

      // Verify contrast: replacing inkstone b1 with mirrorSlash at (2,1,2) would reflect E->N and dissolve shadowBridge(2,0,0)
      const swappedWorld = deriveWorld(l25, {
        ...replay.finalState,
        blocks: replay.finalState.blocks.map((b) =>
          b.id === 'b1' ? { ...b, kind: 'mirrorSlash' } : b,
        ),
      });
      expect(swappedWorld.activeBridges.has(coordKey([2, 0, 0]))).toBe(false);
      expect(calcStars(replay.finalState.moves, l25.parMoves)).toBe(3);
    });
  });

  describe('L26a Foundation of Light (Finale Act 1: octagonal lotus pedestal, 6 moves, <200ms BFS)', () => {
    const l26a = LEVELS.find((l) => l.id === 'levelEa')!;

    it('chains T-splitter, 4 L-prisms, isolated inkstone corridor, lightBridges, and shadowBridge in 6 optimal moves', () => {
      expect(LEVELS.length).toBe(40);
      expect(l26a.isFinale).toBe(true);
      expect(l26a.finaleAct).toBe(1);
      expect(isGrandFinale(l26a)).toBe(false);
      expect(l26a.gridSize).toEqual([8, 4, 7]);

      const t0 = performance.now();
      const solved = solveLevel(l26a);
      const elapsedMs = performance.now() - t0;
      expect(elapsedMs).toBeLessThan(200);
      expect(solved.status).toBe('solvable');
      expect(solved.minInteractions).toBe(6);

      const steps = solved.steps!;
      expect(steps.some((s) => s.type === 'rotateSplitter' && s.splitterId === 's1')).toBe(true);
      expect(steps.some((s) => s.type === 'rotatePrism' && s.prismId === 'pW')).toBe(true);
      expect(steps.some((s) => s.type === 'rotatePrism' && s.prismId === 'pNW')).toBe(true);
      expect(steps.some((s) => s.type === 'rotatePrism' && s.prismId === 'pE')).toBe(true);
      expect(steps.some((s) => s.type === 'rotatePrism' && s.prismId === 'pE2')).toBe(true);
      expect(steps.some((s) => s.type === 'pushBlock' && s.blockId === 'b1')).toBe(true);

      const replay = replaySolution(l26a, initState(l26a), steps);
      expect(replay.ok).toBe(true);
      if (!replay.ok) return;
      expect(replay.finalState.isWon).toBe(true);
      expect(replay.finalState.moves).toBe(6);
      expect(replay.finalState.blocks.find((b) => b.id === 'b1')?.pos).toEqual([4, 1, 1]);

      const finalWorld = deriveWorld(l26a, replay.finalState);
      expect(finalWorld.activeBridges.has(coordKey([0, 0, 3]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([2, 0, 1]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([5, 0, 5]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([5, 0, 3]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([6, 0, 1]))).toBe(true);
      expect(calcStars(replay.finalState.moves, l26a.parMoves)).toBe(3);
    });

    it('keeps shadowBridge(6,0,1) dissolved when pNW lights z=1 without pushing inkstone b1 to [4,1,1]', () => {
      let state = initState(l26a);
      const r1 = applyAction(l26a, state, { type: 'rotatePrism', prismId: 'pW' });
      expect(r1.ok).toBe(true);
      if (!r1.ok) return;
      state = r1.state;

      const r2 = applyAction(l26a, state, { type: 'rotatePrism', prismId: 'pNW' });
      expect(r2.ok).toBe(true);
      if (!r2.ok) return;
      state = r2.state;

      // Without b1 shielding [4,1,1], z=1 light dissolves shadowBridge(6,0,1) and blocks direct entry to Goal
      expect(r2.world.activeBridges.has(coordKey([2, 0, 1]))).toBe(true);
      expect(r2.world.activeBridges.has(coordKey([6, 0, 1]))).toBe(false);
      const tryGoal = applyAction(l26a, state, { type: 'move', target: l26a.goal });
      expect(tryGoal.ok).toBe(false);
    });
  });

  describe('L26b Pillars to the Sky (Finale Act 2: inset 3-tier vertical courtyard, 7 moves, <200ms BFS)', () => {
    const l26b = LEVELS.find((l) => l.id === 'levelEb')!;

    it('chains dual lightLifts, twin vertical prism shafts, and cross-tier lightBridges in 7 optimal moves', () => {
      expect(l26b.isFinale).toBe(true);
      expect(l26b.finaleAct).toBe(2);
      expect(isGrandFinale(l26b)).toBe(false);
      expect(l26b.gridSize).toEqual([8, 4, 7]);
      expect(l26b.goal).toEqual([6, 3, 0]);

      const t0 = performance.now();
      const solved = solveLevel(l26b);
      const elapsedMs = performance.now() - t0;
      expect(elapsedMs).toBeLessThan(200);
      expect(solved.status).toBe('solvable');
      expect(solved.minInteractions).toBe(7);

      const steps = solved.steps!;
      expect(steps.some((s) => s.type === 'rotateSplitter' && s.splitterId === 's1')).toBe(true);
      expect(steps.some((s) => s.type === 'rotatePrism' && s.prismId === 'pW1')).toBe(true);
      expect(steps.some((s) => s.type === 'rotateVerticalPrism' && s.verticalPrismId === 'vpDownE')).toBe(true);
      expect(steps.some((s) => s.type === 'rotatePrism' && s.prismId === 'pNE2')).toBe(true);
      expect(steps.some((s) => s.type === 'rotateVerticalPrism' && s.verticalPrismId === 'vpUpNW')).toBe(true);
      expect(steps.some((s) => s.type === 'rotateSplitter' && s.splitterId === 's2')).toBe(true);
      expect(steps.some((s) => s.type === 'rotateVerticalPrism' && s.verticalPrismId === 'vpDownNW')).toBe(true);

      const replay = replaySolution(l26b, initState(l26b), steps);
      expect(replay.ok).toBe(true);
      if (!replay.ok) return;
      expect(replay.finalState.isWon).toBe(true);
      expect(replay.finalState.moves).toBe(7);
      expect(replay.finalState.liftStates[coordKey([1, 0, 4])]).toBe(true);
      expect(replay.finalState.liftStates[coordKey([2, 1, 3])]).toBe(true);

      const finalWorld = deriveWorld(l26b, replay.finalState);
      expect(finalWorld.beams.filter((b) => b.dir === 'U').length).toBe(2);
      expect(finalWorld.activeBridges.has(coordKey([6, 1, 3]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([5, 1, 2]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([4, 2, 0]))).toBe(true);
      expect(calcStars(replay.finalState.moves, l26b.parMoves)).toBe(3);
    });
  });

  describe('L26 Myriad Lights, One Zen (grand finale Act 3, 3-tier symmetric pagoda, >=10 moves, <200ms BFS)', () => {
    const l26 = LEVELS.find((l) => l.id === 'levelEc')!;

    it('unites all core mechanisms across y=1/y=2/y=3 to reach y=3 axial Torii summit in 10 optimal moves under 200ms', () => {
      expect(l26.isFinale).toBe(true);
      expect(l26.finaleAct).toBe(3);
      expect(isGrandFinale(l26)).toBe(true);
      expect(l26.goal).toEqual([3, 3, 0]);
      expect(l26.goal[1]).toBe(3);
      expect(l26.gridSize[0]).toBeLessThanOrEqual(8);
      expect(l26.gridSize[1]).toBeLessThanOrEqual(4);
      expect(l26.gridSize[2]).toBeLessThanOrEqual(7);

      const t0 = performance.now();
      const solved = solveLevel(l26);
      const elapsedMs = performance.now() - t0;
      expect(elapsedMs).toBeLessThan(200);
      expect(solved.status).toBe('solvable');
      expect(solved.minInteractions).toBeGreaterThanOrEqual(10);
      expect(solved.minInteractions).toBe(10);

      const steps = solved.steps!;
      expect(steps.some((s) => s.type === 'rotateSplitter' && s.splitterId === 's1')).toBe(true);
      expect(steps.some((s) => s.type === 'rotatePrism' && s.prismId === 'p1')).toBe(true);
      expect(steps.some((s) => s.type === 'rotatePrism' && s.prismId === 'p2')).toBe(true);
      expect(steps.some((s) => s.type === 'rotatePrism' && s.prismId === 'pR1')).toBe(true);
      expect(steps.some((s) => s.type === 'pushBlock' && s.blockId === 'b1')).toBe(true);
      expect(steps.some((s) => s.type === 'pushBlock' && s.blockId === 'm1')).toBe(true);

      const replay = replaySolution(l26, initState(l26), steps);
      expect(replay.ok).toBe(true);
      if (!replay.ok) return;
      expect(replay.finalState.isWon).toBe(true);
      expect(replay.finalState.moves).toBe(10);
      expect(replay.finalState.playerPos).toEqual([3, 3, 0]);
      expect(replay.finalState.liftStates[coordKey([1, 0, 3])]).toBe(true);
      expect(replay.finalState.blocks.find((b) => b.id === 'b1')?.pos).toEqual([2, 2, 2]);
      expect(replay.finalState.blocks.find((b) => b.id === 'm1')?.pos).toEqual([3, 2, 4]);

      const finalWorld = deriveWorld(l26, replay.finalState);
      // All 3 vertical upward shafts (1F->2F East + dual 2F->3F West & East) are active simultaneously
      const upBeams = finalWorld.beams.filter((b) => b.dir === 'U');
      expect(upBeams.length).toBe(3);
      expect(finalWorld.beams.length).toBeGreaterThanOrEqual(18);
      // Bridges across all three tiers (1F, 2F shadow+light, 3F cloud bridges) are active simultaneously
      expect(finalWorld.activeBridges.has(coordKey([1, 0, 5]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([4, 1, 2]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([5, 1, 4]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([4, 2, 0]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([5, 2, 0]))).toBe(true);
      expect(finalWorld.activeBridges.has(coordKey([6, 2, 0]))).toBe(true);
      expect(calcStars(replay.finalState.moves, l26.parMoves)).toBe(3);
    });
  });

  describe('Expansion 12 new levels (Chapters 1–6 pacing & mechanics gate, <200ms BFS)', () => {
    const EXPANSION_SPECS: ReadonlyArray<{
      id: string;
      expectedMin: number;
      requiredActionTypes: ReadonlyArray<string>;
    }> = [
      { id: 'level04', expectedMin: 4, requiredActionTypes: ['rotatePrism'] },
      { id: 'level05', expectedMin: 4, requiredActionTypes: ['pushBlock', 'rotatePrism'] },
      { id: 'level06', expectedMin: 5, requiredActionTypes: ['rotatePrism', 'pushBlock'] },
      { id: 'level10', expectedMin: 4, requiredActionTypes: ['rotatePrism', 'rotateSplitter'] },
      { id: 'level12', expectedMin: 5, requiredActionTypes: ['rotatePrism', 'rotateSplitter', 'pushBlock'] },
      { id: 'level14', expectedMin: 5, requiredActionTypes: ['pushBlock', 'rotatePrism'] },
      { id: 'level16', expectedMin: 5, requiredActionTypes: ['rotatePrism', 'pushBlock'] },
      { id: 'level18', expectedMin: 6, requiredActionTypes: ['pushBlock', 'rotateSplitter', 'rotatePrism'] },
      { id: 'level22', expectedMin: 5, requiredActionTypes: ['rotatePrism', 'rotateVerticalPrism', 'pushBlock'] },
      { id: 'level28', expectedMin: 7, requiredActionTypes: ['pushBlock', 'rotatePrism', 'rotateVerticalPrism'] },
      { id: 'level33', expectedMin: 7, requiredActionTypes: ['pushBlock', 'rotatePrism', 'rotateSplitter'] },
      { id: 'level36', expectedMin: 7, requiredActionTypes: ['pushBlock', 'rotateVerticalPrism'] },
    ];

    for (const spec of EXPANSION_SPECS) {
      it(`${spec.id} solves optimally in ${spec.expectedMin} moves under 200ms using all intended mechanics`, () => {
        const lvl = LEVELS.find((l) => l.id === spec.id)!;
        expect(lvl).toBeDefined();
        expect(lvl.gridSize[0]).toBeLessThanOrEqual(8);
        expect(lvl.gridSize[1]).toBeLessThanOrEqual(4);
        expect(lvl.gridSize[2]).toBeLessThanOrEqual(7);

        const t0 = performance.now();
        const solved = solveLevel(lvl);
        const elapsedMs = performance.now() - t0;
        expect(elapsedMs).toBeLessThan(200);
        expect(solved.status).toBe('solvable');
        expect(solved.minInteractions).toBe(spec.expectedMin);
        expect(lvl.parMoves).toBe(spec.expectedMin);

        const steps = solved.steps!;
        for (const reqType of spec.requiredActionTypes) {
          expect(steps.some((s) => s.type === reqType)).toBe(true);
        }

        const replay = replaySolution(lvl, initState(lvl), steps);
        expect(replay.ok).toBe(true);
        if (!replay.ok) return;
        expect(replay.finalState.isWon).toBe(true);
        expect(replay.finalState.moves).toBe(spec.expectedMin);
        expect(calcStars(replay.finalState.moves, lvl.parMoves)).toBe(3);
      });
    }
  });
});
