import { describe, expect, it } from 'vitest';
import { applyAction, deriveWorld, initState } from '../../src/core/engine';
import { ALL_BEAM_DIRS, coordKey, FACING_TO_DIR, OPPOSITE_DIR } from '../../src/core/grid';
import {
  previewNextRotation,
  reflectMirrorBlock,
  reflectPrism,
  reflectSplitter,
  reflectVerticalPrism,
  resolveFixedPoint,
} from '../../src/core/optics';
import { canonicalStateKey } from '../../src/core/solver';
import {
  MAX_FIXED_POINT_ROUNDS,
  type BeamDir,
  type Dir,
  type LevelDefinition,
  type PrismFacing,
} from '../../src/core/types';

function makeFlatFloor(width: number, depth: number, y = 0) {
  const tiles = [];
  for (let x = 0; x < width; x++) {
    for (let z = 0; z < depth; z++) {
      tiles.push({ pos: [x, y, z] as [number, number, number], type: 'solid' as const });
    }
  }
  return tiles;
}

describe('optics: reflection table, transparency, cycle guard, and resolution', () => {
  it('enforces the exact 4-facing L-prism reflection table (inDir -> outDir)', () => {
    const expected: Record<PrismFacing, Record<Dir, Dir | null>> = {
      0: { N: null, E: null, S: 'E', W: 'N' }, // NE
      1: { N: 'E', E: null, S: null, W: 'S' }, // ES
      2: { N: 'W', E: 'S', S: null, W: null }, // SW
      3: { N: null, E: 'N', S: 'W', W: null }, // WN
    };

    for (const facing of [0, 1, 2, 3] as PrismFacing[]) {
      for (const inDir of ['N', 'E', 'S', 'W'] as Dir[]) {
        expect(reflectPrism(facing, inDir)).toBe(expected[facing][inDir]);
      }
    }
  });

  it('keeps the player transparent to beams', () => {
    const level: LevelDefinition = {
      id: 'test-player-transparent',
      name: 'Player Transparent',
      gridSize: [5, 2, 1],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [0, 0, 0], type: 'solid' },
        { pos: [1, 0, 0], type: 'solid' },
        { pos: [2, 0, 0], type: 'solid' },
        { pos: [3, 0, 0], type: 'lightBridge' },
        { pos: [4, 0, 0], type: 'solid' },
      ],
      emitters: [{ id: 'e1', pos: [0, 1, 0], dir: 'E' }],
      prisms: [],
      blocks: [],
      playerStart: [2, 1, 0],
      goal: [4, 1, 0],
    };

    const world = deriveWorld(level, initState(level));
    expect(world.litCoords.has(coordKey([1, 1, 0]))).toBe(true);
    expect(world.litCoords.has(coordKey([2, 1, 0]))).toBe(true);
    expect(world.litCoords.has(coordKey([3, 1, 0]))).toBe(true);
    expect(world.litCoords.has(coordKey([4, 1, 0]))).toBe(true);
    expect(world.activeBridges.has(coordKey([3, 0, 0]))).toBe(true);
  });

  it('terminates closed 4-prism rings and guards duplicate (x, y, z, dir) states', () => {
    // 1. Closed 4-prism ring with emitter inside at (2,1,1) firing E:
    // (2,1,1) -> (3,1,1) SW[E->S] -> (3,1,3) WN[S->W] -> (1,1,3) NE[W->N] -> (1,1,1) ES[N->E] -> back to emitter (2,1,1)
    const ringLevel: LevelDefinition = {
      id: 'test-ring',
      name: 'Prism Ring',
      gridSize: [5, 2, 5],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: makeFlatFloor(5, 5),
      emitters: [{ id: 'e1', pos: [2, 1, 1], dir: 'E' }],
      prisms: [
        { id: 'p1', pos: [3, 1, 1], facing: 2 },
        { id: 'p2', pos: [3, 1, 3], facing: 3 },
        { id: 'p3', pos: [1, 1, 3], facing: 0 },
        { id: 'p4', pos: [1, 1, 1], facing: 1 },
      ],
      blocks: [],
      playerStart: [0, 1, 0],
      goal: [4, 1, 4],
    };

    const ringWorld = deriveWorld(ringLevel, initState(ringLevel));
    expect(ringWorld.litCoords.has(coordKey([3, 1, 1]))).toBe(true);
    expect(ringWorld.litCoords.has(coordKey([3, 1, 3]))).toBe(true);
    expect(ringWorld.litCoords.has(coordKey([1, 1, 3]))).toBe(true);
    expect(ringWorld.litCoords.has(coordKey([1, 1, 1]))).toBe(true);
    expect(ringWorld.litCoords.has(coordKey([2, 1, 1]))).toBe(true);

    // 2. Direct (x, y, z, dir) duplicate-ray cycle guard check
    const dupRayLevel: LevelDefinition = {
      ...ringLevel,
      id: 'test-cycle-guard',
      emitters: [
        { id: 'e1', pos: [2, 1, 1], dir: 'E' },
        { id: 'e2', pos: [2, 1, 1], dir: 'E' },
      ],
    };
    const dupWorld = deriveWorld(dupRayLevel, initState(dupRayLevel));
    expect(dupWorld.beams.length).toBeGreaterThan(0);
    // Second identical emitter immediately hits visited (3,1,1):E and produces zero duplicate segments
    expect(dupWorld.beams.length).toBe(ringWorld.beams.length);
  });

  it('lights block cell first and blocks light behind it (light-first-then-block)', () => {
    const level: LevelDefinition = {
      id: 'test-block-light',
      name: 'Block Light',
      gridSize: [5, 2, 1],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [0, 0, 0], type: 'solid' },
        { pos: [1, 0, 0], type: 'solid' },
        { pos: [2, 0, 0], type: 'lightBridge' },
        { pos: [3, 0, 0], type: 'shadowBridge' },
        { pos: [4, 0, 0], type: 'solid' },
      ],
      emitters: [{ id: 'e1', pos: [0, 1, 0], dir: 'E' }],
      prisms: [],
      blocks: [{ id: 'b1', pos: [2, 1, 0] }],
      playerStart: [1, 1, 0],
      goal: [4, 1, 0],
    };

    const world = deriveWorld(level, initState(level));
    expect(world.litCoords.has(coordKey([2, 1, 0]))).toBe(true);
    expect(world.litCoords.has(coordKey([3, 1, 0]))).toBe(false);
    // LightBridge under block stays solid; ShadowBridge behind block becomes solid
    expect(world.activeBridges.has(coordKey([2, 0, 0]))).toBe(true);
    expect(world.activeBridges.has(coordKey([3, 0, 0]))).toBe(true);
  });

  it('resolves falling blocks bottom-up and rejects landing inside a virtual bridge cell', () => {
    // Case 1: Block passes cleanly through suspended virtual bridge at y=2 and lands on solid at y=0 (rests at y=1)
    const passThroughLevel: LevelDefinition = {
      id: 'test-pass-virtual',
      name: 'Pass Through Virtual',
      gridSize: [4, 4, 1],
      expectedMinMoves: 1,
      parMoves: 1,
      tiles: [
        { pos: [0, 2, 0], type: 'solid' },
        { pos: [1, 2, 0], type: 'solid' },
        { pos: [2, 2, 0], type: 'lightBridge' }, // virtual (unlit)
        { pos: [2, 0, 0], type: 'solid' },
        { pos: [3, 0, 0], type: 'solid' },
      ],
      emitters: [],
      prisms: [],
      blocks: [{ id: 'b1', pos: [1, 3, 0] }],
      playerStart: [0, 3, 0],
      goal: [3, 1, 0],
    };

    const resPass = applyAction(passThroughLevel, initState(passThroughLevel), {
      type: 'pushBlock',
      blockId: 'b1',
      dir: 'E',
    });
    expect(resPass.ok).toBe(true);
    if (resPass.ok) {
      expect(resPass.state.blocks[0]?.pos).toEqual([2, 1, 0]);
    }

    // Case 2: Virtual bridge sits directly on top of solid (y=1 virtual bridge, y=0 solid) -> block would rest inside virtual bridge -> COLLISION_OR_OCCUPIED
    const landInsideVirtualLevel: LevelDefinition = {
      ...passThroughLevel,
      id: 'test-land-inside-virtual',
      tiles: [
        { pos: [0, 2, 0], type: 'solid' },
        { pos: [1, 2, 0], type: 'solid' },
        { pos: [2, 1, 0], type: 'lightBridge' }, // virtual right above solid
        { pos: [2, 0, 0], type: 'solid' },
        { pos: [3, 0, 0], type: 'solid' },
      ],
    };

    const resReject = applyAction(landInsideVirtualLevel, initState(landInsideVirtualLevel), {
      type: 'pushBlock',
      blockId: 'b1',
      dir: 'E',
    });
    expect(resReject.ok).toBe(false);
    if (!resReject.ok) {
      expect(resReject.reason).toBe('COLLISION_OR_OCCUPIED');
    }
  });

  it('atomically rolls back when block falls out of bounds or player loses support', () => {
    const oobLevel: LevelDefinition = {
      id: 'test-oob',
      name: 'OOB',
      gridSize: [4, 2, 1],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [0, 0, 0], type: 'solid' },
        { pos: [1, 0, 0], type: 'solid' },
        // (2,0,0) is void
        { pos: [3, 0, 0], type: 'solid' },
      ],
      emitters: [],
      prisms: [],
      blocks: [{ id: 'b1', pos: [1, 1, 0] }],
      playerStart: [0, 1, 0],
      goal: [3, 1, 0],
    };

    const s0 = initState(oobLevel);
    const resOob = applyAction(oobLevel, s0, { type: 'pushBlock', blockId: 'b1', dir: 'E' });
    expect(resOob.ok).toBe(false);
    if (!resOob.ok) {
      expect(resOob.reason).toBe('OUT_OF_BOUNDS');
      expect(resOob.state.blocks[0]?.pos).toEqual([1, 1, 0]);
      expect(resOob.state.moves).toBe(0);
    }

    // Player standing on a lightBridge rotates prism turning off the bridge beneath them -> PLAYER_UNSUPPORTED
    const unsupLevel: LevelDefinition = {
      id: 'test-player-unsupported',
      name: 'Player Unsupported',
      gridSize: [4, 2, 3],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [1, 0, 0], type: 'solid' },
        { pos: [1, 0, 1], type: 'solid' },
        { pos: [1, 0, 2], type: 'solid' },
        { pos: [2, 0, 2], type: 'lightBridge' },
        { pos: [3, 0, 2], type: 'solid' },
      ],
      emitters: [{ id: 'e1', pos: [1, 1, 0], dir: 'S' }],
      prisms: [{ id: 'p1', pos: [1, 1, 2], facing: 0 }], // NE: S -> E lights (2,1,2) -> bridge (2,0,2) solid
      blocks: [],
      playerStart: [2, 1, 2],
      goal: [3, 1, 2],
    };

    const s1 = initState(unsupLevel);
    const resUnsup = applyAction(unsupLevel, s1, {
      type: 'rotatePrism',
      prismId: 'p1',
      standPos: [2, 1, 2],
    });
    expect(resUnsup.ok).toBe(false);
    if (!resUnsup.ok) {
      expect(resUnsup.reason).toBe('PLAYER_UNSUPPORTED');
      expect(resUnsup.state.prismFacings['p1']).toBe(0);
      expect(resUnsup.state.moves).toBe(0);
    }
  });

  it('rolls back with OSCILLATION_LIMIT when resolution exceeds MAX_FIXED_POINT_ROUNDS', () => {
    // Build a real cascading chain of (MAX_FIXED_POINT_ROUNDS + 1) falling blocks,
    // each blocking the beam that holds up the next block's lightBridge (1 block falls per round).
    const chainLen = MAX_FIXED_POINT_ROUNDS + 1;
    const tiles: LevelDefinition['tiles'] = [];
    const emitters: LevelDefinition['emitters'] = [];
    const blocks: LevelDefinition['blocks'] = [];

    // Row z = 0..chainLen-1:
    // Emitter at (0, 1, z) fires E.
    // Landing floor solid at (1, 0, z) for fallen block to intercept beam at (1, 1, z).
    // Bridge at (2, 1, z) is a lightBridge lit by beam on row z-1? Even simpler:
    // Emitter at (0, 1, z) fires E across (1, 1, z) -> (2, 1, z) which lights lightBridge at (2, 0, z)? No,
    // To hold block (z+1) at (1, 2, z+1), we place lightBridge at (1, 1, z+1) lit by emitter at (0, 2, z+1)... wait:
    // LightBridge at (x, y, z) checks (x, y+1, z).
    // Let's place each stage i at z = i:
    //   Stage i beam at y = 2: emitter at (0, 2, i) dir E -> passes (1, 2, i) -> hits prism at (2, 2, i) facing ES(1) [W->S]
    //   Wait: beam travels E (inDir = E), so prism facing SW(2) reflects E -> S to (2, 2, i+1)!
    //   Then (2, 2, i+1) lights lightBridge at (2, 1, i+1)!
    //   Block i+1 sits at (2, 2, i+1) on lightBridge (2, 1, i+1), wait - if it sits at (2, 2, i+1) it's lit itself!
    //   So put prism at (3, 2, i) facing SW(2): E -> S -> passes (3, 2, i+1) [lights lightBridge at (3, 1, i+1)]!
    //   Block i+1 sits at (3, 2, i+1)? No, still lights itself. We want block i falling into (1, 2, i) to cut beam i!
    //   Wait: block i sits at (1, 3, i) on lightBridge at (1, 2, i)? No, lightBridge at (1, 2, i) needs (1, 3, i) lit.
    //   Put stage i beam at y = 1: emitter (0, 1, i) dir E -> (1, 1, i) [where block i falls to] -> (2, 1, i) prism SW(2) [E->S] -> (2, 1, i+1) [lights lightBridge at (2, 0, i+1)] -> wait block i+1 needs to fall INTO beam i+1 at (1, 1, i+1)!
    //   Even simpler: shift x by 1 per stage!
    //   Stage i (at z = i):
    //   - Emitter at (0, 1, i) dir E
    //   - Block i starts at (1, 2, i) on lightBridge (1, 1, i) (for i >= 1), supported when (1, 2, i) is lit!
    //   - Wait: if block i is at (1, 2, i), beam at y=2 lights (1, 2, i) via emitter at (0, 2, i)?
    //   - If block i-1 falls from y=3 to y=2 at (1, 2, i-1) -> blocks emitter (0, 2, i-1) -> stops lighting (2, 2, i-1) -> prism SW(2) at (2, 2, i-1) stops lighting (2, 2, i) -> wait, we can just reflect into (1, 2, i)!
    //   Let's trace:
    //   Each stage i (0 .. chainLen-1) at z = i:
    //   - Solid floor at (x, 0, i) for x = 0..4
    //   - Emitter i at (0, 2, i) dir E (sits on solid (0, 1, i))
    //   - Prism i at (2, 2, i) facing SW(2) [E -> S] (sits on solid (2, 1, i)), aiming S into (2, 2, i+1)? Wait, if prism i is at (2, 2, i) and prism i+1 is at (2, 2, i+1), they block each other unless staggered!
    //   Stagger x by 2 per stage:
    //   Stage i at z = i:
    //   - Beam i at y = 2: Emitter at (0, 2, i) dir E -> passes (1, 2, i) [block i falls here from y=3!] -> hits prism at (3, 2, i) facing SW(2) [E->S] -> lights (3, 2, i+1)? No, put block i+1 at (3, 2, i+1) on lightBridge (3, 1, i+1)?
    //   Wait: if block i+1 is at (3, 2, i+1) and falls to (3, 1, i+1)? No, virtual bridge rejects landing in (3, 1, i+1)! Put solid at (3, 0, i+1), empty at (3, 1, i+1), lightBridge at (3, 2, i+1) [lit by y=3 beam!], block i+1 starts at (3, 3, i+1)!
    //   When block i drops from y=3 to y=1 at (x_i, 1, i), it crosses y=2? No, it lands at y=1! So put Emitter i at y=1!
    //   LET'S TRACE THIS! It's super clean:
    //   Stage i uses column x = i, rows z = 0..2:
    //   - Emitter i at (i, 1, 0) dir S (on solid (i, 0, 0)):
    //     travels S: (i, 1, 1) [empty landing zone above solid (i, 0, 1)] -> (i, 1, 2) [prism ES(1) S->? No, NE(0) S->E!]
    //     Wait: at (i, 1, 2) prism NE(0) reflects S -> E to (i+1, 1, 2)? No, (i+1, 1, 2) has prism i+1!
    //   Just test resolveFixedPoint directly with a 2-stage real cascade and maxRounds = 1, AND also test a real 17-round cascade!
    //   Wait: how do we build a clean 17-stage cascade with zero prism overlap?
    //   Use z = 2*i for each stage!
    //   - Stage i:
    //     - Emitter at (0, 1, 2*i) dir E -> passes (1, 1, 2*i) [block i lands here!] -> hits prismA at (2, 1, 2*i) facing SW(2) [E->S]
    //     - Travels S to (2, 1, 2*i + 1) -> hits prismB at (2, 1, 2*i + 1) facing WN(3) [S->W]
    //     - Travels W to (1, 1, 2*i + 1)? No, we want (1, 2, 2*i + 2) lit so lightBridge at (1, 1, 2*i + 2) holds block i+1 at (1, 2, 2*i + 2)!
    //     - LightBridge at (1, 2, 2*i+2) checks (1, 3, 2*i+2), wait lightBridge at (x, y, z) checks (x, y+1, z) — ALWAYS 1 layer ABOVE the bridge.
    //     - So if beam is at y = 3, lightBridge is at y = 2, block sits at y = 3 -> block blocks y=3 beam? NO! Light-first-then-block means block at (x, 3, z) DOES NOT turn off lightBridge at (x, 2, z) if beam hits block from emitter!
    //     - Wait: beam i is at y = 3:
    //       Emitter at (0, 3, 2*i) dir E -> (1, 3, 2*i) [block i falls from y=4 to y=3 here!] -> (2, 3, 2*i) prism SW(2) [E->S] -> (2, 3, 2*i + 1) -> (2, 3, 2*i + 2) [block i+1 sits at (2, 4, 2*i+2) on... wait]
    //     - Put lightBridge i+1 at (1, 2, 2*(i+1)) [needs (1, 3, 2*(i+1)) lit], block i+1 starts at (1, 3, 2*(i+1))!
    //     - Wait: if block i+1 is at (1, 3, 2*(i+1)), it sits ON lightBridge (1, 2, 2*(i+1)), and when lightBridge (1, 2, 2*(i+1)) turns off, block i+1 falls through (1, 2) to land at (1, 1, 2*(i+1))!
    //     - Then beam i+1 is at y = 1! Next stage needs y = 1? No, just keep ALL emitters at y = 1 and let block i+1 fall from y=3 to y=1!
    //       Wait: if lightBridge is at (1, 2, z), it requires light at y = 3. A falling block drops from y = 3 -> y = 1, passing through y = 2, NOT staying at y = 3!
    //       So block i+1 only blocks y = 1 beam after falling, NOT y = 3 beam!
    //       Wait: how does y = 1 beam turn off a lightBridge at y = 2? It can't, because y = 1 beam only lights y = 1 (which controls y = 0 bridges)!
    //       Aha!! A block resting on a y = 0 bridge sits at y = 1. When y = 0 bridge turns off, the block at y = 1 falls to y = 0 -> OUT_OF_BOUNDS unless there's a layer below!
    //       So put the floor at y = 0, and put lightBridge at y = 2, lit by y = 3 beam? No, put EVERY stage at y = 1 (bridge at y=1, block at y=2, floor at y=0, beam at y=2? No, block falls to y=1 so beam must be at y=1, bridge at y=0? Then bridge at y=0 has nothing below y=0!).
    //       Shift everything up by +1 in y!
    //       - Solid floor at y = 0
    //       - Beam i at y = 1 (controls lightBridge at y = 0? No, beam i at y = 2 controls lightBridge at y = 1, block lands at y = 1? No, y = 1 has virtual bridge!)
    //       - Solid floor at y = 0, empty at y = 1, lightBridge at y = 2 (controlled by y = 3 beam), block starts at y = 3, falls through y = 2 to land at y = 1!
    //       - Now we want a block landing at y = 1 to stop a y = 3 beam? In Phase 1 beams are horizontal, so a block at y = 1 can only cut a y = 1 beam!
    //       - Therefore, in a single stage: block drops from y = k to y = k - 2, cutting a y = k - 2 beam, which turns off a y = k - 3 lightBridge, dropping the next block from y = k - 2 to y = k - 4...
    //       - That works cleanly for any number of stages `N` with grid height `Y = 2 * N + 3`!

    const height = 2 * chainLen + 3;
    tiles.push({ pos: [0, 0, 0], type: 'solid' });
    tiles.push({ pos: [3, 0, 0], type: 'solid' });

    for (let i = 0; i < chainLen; i++) {
      const landY = 2 * (chainLen - i) - 1; // descends by 2 per stage: ..., 5, 3, 1
      const bridgeY = landY + 1;
      const startY = landY + 2;
      const z = i;

      // Solid floor under landing cell (1, landY - 1, z)
      tiles.push({ pos: [1, landY - 1, z], type: 'solid' });
      // Emitter at (0, landY, z) firing E toward (1, landY, z) -> (2, landY, z) prism SW(2) -> (2, landY, z+1) -> prism WN(3) -> (1, landY, z+1)
      // Wait: (1, landY, z+1) is the exact startY of stage i+1 because startY(i+1) = landY(i+1) + 2 = (landY - 2) + 2 = landY!
      tiles.push({ pos: [0, landY - 1, z], type: 'solid' });
      emitters.push({ id: `e${i}`, pos: [0, landY, z], dir: 'E' });

      if (i < chainLen - 1) {
        tiles.push({ pos: [2, landY - 1, z], type: 'solid' });
        tiles.push({ pos: [2, landY - 1, z + 1], type: 'solid' });
      }

      if (i > 0) {
        // LightBridge at (1, bridgeY, z), controlled by (1, startY, z) === (1, landY_prev, z)
        tiles.push({ pos: [1, bridgeY, z], type: 'lightBridge' });
      }

      blocks.push({ id: `b${i}`, pos: [1, startY, z] });
    }

    const prisms: LevelDefinition['prisms'] = [];
    for (let i = 0; i < chainLen - 1; i++) {
      const landY = 2 * (chainLen - i) - 1;
      prisms.push({ id: `pa${i}`, pos: [2, landY, i], facing: 2 }); // SW: E -> S
      prisms.push({ id: `pb${i}`, pos: [2, landY, i + 1], facing: 3 }); // WN: S -> W into (1, landY, i+1)
    }

    const cascadeLevel: LevelDefinition = {
      id: 'test-oscillation-limit',
      name: 'Oscillation Limit',
      gridSize: [4, height, chainLen],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles,
      emitters,
      prisms,
      blocks,
      playerStart: [0, 1, 0],
      goal: [3, 1, 0],
    };

    // Block 0 is unsupported (no bridge at i=0), triggering a 17-round cascade (> MAX_FIXED_POINT_ROUNDS = 16)
    const res = resolveFixedPoint(cascadeLevel, initState(cascadeLevel));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe('OSCILLATION_LIMIT');
    }
  });

  it('enforces all 16 inputs of the 4-facing T-splitter reflection table (§3.3.4)', () => {
    const expected: Record<PrismFacing, Record<Dir, readonly Dir[]>> = {
      0: { S: ['E', 'W'], W: ['N'], E: ['N'], N: [] }, // N
      1: { W: ['N', 'S'], N: ['E'], S: ['E'], E: [] }, // E
      2: { N: ['E', 'W'], E: ['S'], W: ['S'], S: [] }, // S
      3: { E: ['N', 'S'], S: ['W'], N: ['W'], W: [] }, // W
    };

    for (const facing of [0, 1, 2, 3] as PrismFacing[]) {
      for (const inDir of ['N', 'E', 'S', 'W'] as Dir[]) {
        expect(reflectSplitter(facing, inDir)).toEqual(expected[facing][inDir]);
      }
    }
  });

  it('guards infinite beam cycles across multiple T-splitters', () => {
    // Two facing T-splitters bounce split beams into L-prisms and back into their wings
    const loopLevel: LevelDefinition = {
      id: 'test-splitter-cycle',
      name: 'Splitter Cycle',
      gridSize: [5, 2, 5],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: makeFlatFloor(5, 5),
      emitters: [{ id: 'e1', pos: [2, 1, 0], dir: 'S' }],
      prisms: [
        { id: 'p1', pos: [1, 1, 2], facing: 1 }, // ES: W -> S
        { id: 'p2', pos: [3, 1, 2], facing: 2 }, // SW: E -> S
        { id: 'p3', pos: [1, 1, 3], facing: 0 }, // NE: S -> E
        { id: 'p4', pos: [3, 1, 3], facing: 3 }, // WN: S -> W
      ],
      splitters: [
        { id: 's1', pos: [2, 1, 2], facing: 0 }, // N: S -> [E, W]
        { id: 's2', pos: [2, 1, 3], facing: 0 }, // N: E/W -> N back into s1 backplate
      ],
      blocks: [],
      playerStart: [0, 1, 0],
      goal: [4, 1, 4],
    };

    const world = deriveWorld(loopLevel, initState(loopLevel));
    expect(world.litCoords.has(coordKey([1, 1, 2]))).toBe(true);
    expect(world.litCoords.has(coordKey([3, 1, 2]))).toBe(true);
    expect(world.litCoords.has(coordKey([2, 1, 3]))).toBe(true);
    expect(world.beams.length).toBeGreaterThan(0);
  });

  it('maintains self-stable raised lightLift and blocks same-layer beams behind its pillar', () => {
    const level: LevelDefinition = {
      id: 'test-lift-shadow',
      name: 'Lift Shadow',
      gridSize: [6, 3, 2],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [0, 0, 0], type: 'solid' },
        { pos: [1, 0, 0], type: 'solid' },
        { pos: [2, 0, 0], type: 'lightLift' },
        { pos: [3, 0, 0], type: 'shadowBridge' },
        { pos: [4, 0, 0], type: 'solid' },
        { pos: [5, 0, 0], type: 'solid' },
      ],
      emitters: [{ id: 'e1', pos: [0, 1, 0], dir: 'E' }],
      prisms: [],
      blocks: [],
      playerStart: [1, 1, 0],
      goal: [5, 1, 0],
    };

    // initState settles the lit lightLift at (2,0,0) to raised=true; its pillar at (2,1,0)
    // stays lit (self-stable) AND blocks the beam from reaching (3,1,0), solidifying shadowBridge (3,0,0)!
    const state = initState(level);
    const world = deriveWorld(level, state);
    expect(state.liftStates[coordKey([2, 0, 0])]).toBe(true);
    expect(world.activeLifts.has(coordKey([2, 0, 0]))).toBe(true);
    expect(world.litCoords.has(coordKey([2, 1, 0]))).toBe(true);
    expect(world.litCoords.has(coordKey([3, 1, 0]))).toBe(false);
    expect(world.activeBridges.has(coordKey([3, 0, 0]))).toBe(true);
  });

  it('carries player and block up and down smoothly on lightLift transitions', () => {
    const level: LevelDefinition = {
      id: 'test-lift-carry',
      name: 'Lift Carry',
      gridSize: [6, 3, 4],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [1, 0, 0], type: 'solid' },
        { pos: [0, 0, 2], type: 'solid' },
        { pos: [1, 0, 2], type: 'solid' },
        { pos: [2, 0, 2], type: 'lightLift' },
        { pos: [1, 0, 3], type: 'solid' },
        { pos: [2, 0, 3], type: 'solid' },
        { pos: [3, 0, 2], type: 'solid' },
        { pos: [3, 1, 2], type: 'solid' },
      ],
      emitters: [{ id: 'e1', pos: [1, 1, 0], dir: 'S' }],
      prisms: [{ id: 'p1', pos: [1, 1, 2], facing: 3 }], // WN: S -> W (lift unlit)
      blocks: [{ id: 'b1', pos: [2, 1, 2] }], // block starts on low lightLift
      playerStart: [1, 1, 3],
      goal: [3, 2, 2],
    };

    const s0 = initState(level);
    expect(s0.liftStates[coordKey([2, 0, 2])]).toBe(false);
    expect(s0.blocks[0]?.pos).toEqual([2, 1, 2]);

    // Rotate p1: WN(3) -> NE(0) [S -> E] lights lift -> raises block b1 from (2,1,2) to (2,2,2)
    const r1 = applyAction(level, s0, { type: 'rotatePrism', prismId: 'p1', standPos: [1, 1, 3] });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.state.liftStates[coordKey([2, 0, 2])]).toBe(true);
    expect(r1.state.blocks[0]?.pos).toEqual([2, 2, 2]);

    // Rotate p1 again: NE(0) -> ES(1) [S blocked] turns lift off -> lowers block b1 back to (2,1,2)
    const r2 = applyAction(level, r1.state, {
      type: 'rotatePrism',
      prismId: 'p1',
      standPos: [1, 1, 3],
    });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.state.liftStates[coordKey([2, 0, 2])]).toBe(false);
    expect(r2.state.blocks[0]?.pos).toEqual([2, 1, 2]);
  });

  it('rolls back with COLLISION_OR_OCCUPIED when a rising lightLift would crush an occupied y+2 cell', () => {
    const level: LevelDefinition = {
      id: 'test-lift-crush',
      name: 'Lift Crush',
      gridSize: [5, 3, 3],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [1, 0, 0], type: 'solid' },
        { pos: [1, 0, 1], type: 'solid' },
        { pos: [1, 0, 2], type: 'solid' },
        { pos: [2, 0, 2], type: 'lightLift' },
        { pos: [2, 2, 2], type: 'solid' }, // artificial static roof to trigger crush on rise
        { pos: [3, 0, 2], type: 'solid' },
      ],
      emitters: [{ id: 'e1', pos: [1, 1, 0], dir: 'S' }],
      prisms: [{ id: 'p1', pos: [1, 1, 2], facing: 3 }], // WN: S -> W
      blocks: [{ id: 'b1', pos: [2, 1, 2] }],
      playerStart: [1, 1, 1],
      goal: [3, 1, 2],
    };

    const s0 = initState(level);
    const res = applyAction(level, s0, { type: 'rotatePrism', prismId: 'p1', standPos: [1, 1, 1] });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe('COLLISION_OR_OCCUPIED');
      expect(res.state.liftStates[coordKey([2, 0, 2])]).toBe(false);
      expect(res.state.blocks[0]?.pos).toEqual([2, 1, 2]);
      expect(res.state.moves).toBe(0);
    }
  });

  it('rolls back with OSCILLATION_LIMIT on self-excited lightLift oscillation', () => {
    // Top beam (y=2): E_top(0,2,0) -> E through (2,2,0) onto (3,2,0) [controls shadowBridge(3,1,0)]
    // Mid beam (y=1): E_mid(4,1,0) -> W through shadowBridge(3,1,0) onto lightLift(2,0,0) sensor (2,1,0)
    // Block b1 sits on lightLift(2,0,0):
    //   Lift LOW -> b1 at (2,1,0) -> E_top lights (3,2,0) -> shadowBridge(3,1,0) virtual -> E_mid lights (2,1,0) -> Lift RISES!
    //   Lift HIGH -> b1 at (2,2,0) blocks E_top -> (3,2,0) dark -> shadowBridge(3,1,0) real -> blocks E_mid -> (2,1,0) dark -> Lift LOWERS!
    const oscLevel: LevelDefinition = {
      id: 'test-lift-oscillation',
      name: 'Lift Oscillation',
      gridSize: [5, 3, 2],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [0, 0, 0], type: 'solid' },
        { pos: [0, 1, 0], type: 'solid' },
        { pos: [1, 0, 0], type: 'solid' },
        { pos: [2, 0, 0], type: 'lightLift' },
        { pos: [3, 1, 0], type: 'shadowBridge' },
        { pos: [4, 0, 0], type: 'solid' },
        { pos: [1, 0, 1], type: 'solid' },
      ],
      emitters: [
        { id: 'eTop', pos: [0, 2, 0], dir: 'E' },
        { id: 'eMid', pos: [4, 1, 0], dir: 'W' },
      ],
      prisms: [],
      blocks: [{ id: 'b1', pos: [2, 1, 0] }],
      playerStart: [1, 1, 1],
      goal: [1, 1, 0],
    };

    const res = resolveFixedPoint(oscLevel, initState(oscLevel));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe('OSCILLATION_LIMIT');
    }
  });

  it('previewNextRotation predicts L-prism beam, bridge flips, and lift rise/lower without mutating state', () => {
    const level: LevelDefinition = {
      id: 'test-preview-prism',
      name: 'Preview Prism',
      gridSize: [6, 3, 4],
      expectedMinMoves: 1,
      parMoves: 1,
      tiles: [
        { pos: [1, 0, 0], type: 'solid' },
        { pos: [0, 0, 2], type: 'solid' },
        { pos: [1, 0, 2], type: 'solid' },
        { pos: [2, 0, 2], type: 'lightBridge' },
        { pos: [3, 0, 2], type: 'shadowBridge' },
        { pos: [4, 0, 2], type: 'lightLift' },
        { pos: [1, 0, 3], type: 'solid' },
        { pos: [5, 0, 2], type: 'solid' },
      ],
      emitters: [{ id: 'e1', pos: [1, 1, 0], dir: 'S' }],
      // WN (3): S -> W (so E corridor is dark; next clockwise facing 0 (NE): S -> E lights (2,1,2), (3,1,2), (4,1,2))
      prisms: [{ id: 'p1', pos: [1, 1, 2], facing: 3 }],
      blocks: [],
      playerStart: [1, 1, 3],
      goal: [5, 1, 2],
    };

    const state = initState(level);
    const snapshotBefore = JSON.stringify(state);

    const preview = previewNextRotation(level, state, { kind: 'prism', id: 'p1' });

    // Strictly side-effect-free
    expect(JSON.stringify(state)).toBe(snapshotBefore);
    expect(state.prismFacings['p1']).toBe(3);

    // Predicted beams include S -> E reflection from p1
    expect(preview.beams.some((b) => b.dir === 'E' && b.from[0] === 1 && b.from[2] === 2)).toBe(true);
    expect(preview.litCoords.has(coordKey([2, 1, 2]))).toBe(true);
    expect(preview.litCoords.has(coordKey([3, 1, 2]))).toBe(true);
    expect(preview.litCoords.has(coordKey([4, 1, 2]))).toBe(true);

    // LightBridge turns real, ShadowBridge dissolves, LightLift rises
    expect(preview.changedBridges).toEqual(
      expect.arrayContaining([
        { key: coordKey([2, 0, 2]), pos: [2, 0, 2], kind: 'light', nextActive: true },
        { key: coordKey([3, 0, 2]), pos: [3, 0, 2], kind: 'shadow', nextActive: false },
      ]),
    );
    expect(preview.changedLifts).toEqual([
      { key: coordKey([4, 0, 2]), pos: [4, 0, 2], nextRaised: true },
    ]);

    // After actually rotating to facing 0, previewing next rotation (0 -> 1, blocked backplate) predicts reversal
    const rotated = applyAction(level, state, {
      type: 'rotatePrism',
      prismId: 'p1',
      standPos: [1, 1, 3],
    });
    expect(rotated.ok).toBe(true);
    if (!rotated.ok) return;

    const snap2 = JSON.stringify(rotated.state);
    const previewOff = previewNextRotation(level, rotated.state, { kind: 'prism', id: 'p1' });
    expect(JSON.stringify(rotated.state)).toBe(snap2);
    expect(previewOff.changedBridges).toEqual(
      expect.arrayContaining([
        { key: coordKey([2, 0, 2]), pos: [2, 0, 2], kind: 'light', nextActive: false },
        { key: coordKey([3, 0, 2]), pos: [3, 0, 2], kind: 'shadow', nextActive: true },
      ]),
    );
    expect(previewOff.changedLifts).toEqual([
      { key: coordKey([4, 0, 2]), pos: [4, 0, 2], nextRaised: false },
    ]);
  });

  it('previewNextRotation predicts T-splitter split beams and bridge/lift flips without mutating state', () => {
    const level: LevelDefinition = {
      id: 'test-preview-splitter',
      name: 'Preview Splitter',
      gridSize: [5, 3, 4],
      expectedMinMoves: 1,
      parMoves: 1,
      tiles: [
        { pos: [2, 0, 0], type: 'solid' },
        { pos: [0, 0, 2], type: 'lightBridge' },
        { pos: [1, 0, 2], type: 'solid' },
        { pos: [2, 0, 2], type: 'solid' },
        { pos: [3, 0, 2], type: 'lightLift' },
        { pos: [2, 0, 3], type: 'solid' },
      ],
      emitters: [{ id: 'e1', pos: [2, 1, 0], dir: 'S' }],
      prisms: [],
      // Facing 3 (W): S -> [W] only; next clockwise facing 0 (N): S -> [E, W] splits both ways!
      splitters: [{ id: 's1', pos: [2, 1, 2], facing: 3 }],
      blocks: [],
      playerStart: [2, 1, 3],
      goal: [1, 1, 2],
    };

    const state = initState(level);
    const before = JSON.stringify(state);
    const preview = previewNextRotation(level, state, { kind: 'splitter', id: 's1' });

    expect(JSON.stringify(state)).toBe(before);
    expect(state.splitterFacings['s1']).toBe(3);

    // Split goes both E and W; W was already lit, E newly raises lightLift at (3,0,2)
    expect(preview.beams.some((b) => b.dir === 'E')).toBe(true);
    expect(preview.beams.some((b) => b.dir === 'W')).toBe(true);
    expect(preview.litCoords.has(coordKey([0, 1, 2]))).toBe(true);
    expect(preview.litCoords.has(coordKey([3, 1, 2]))).toBe(true);
    expect(preview.changedBridges).toEqual([]);
    expect(preview.changedLifts).toEqual([
      { key: coordKey([3, 0, 2]), pos: [3, 0, 2], nextRaised: true },
    ]);
  });

  it('previewNextRotation still reports optical bridge changes even if player stands on a dissolving bridge', () => {
    const level: LevelDefinition = {
      id: 'test-preview-player-on-bridge',
      name: 'Preview Unsupported Fallback',
      gridSize: [4, 2, 3],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [1, 0, 0], type: 'solid' },
        { pos: [1, 0, 1], type: 'solid' },
        { pos: [1, 0, 2], type: 'solid' },
        { pos: [2, 0, 2], type: 'lightBridge' },
        { pos: [3, 0, 2], type: 'solid' },
      ],
      emitters: [{ id: 'e1', pos: [1, 1, 0], dir: 'S' }],
      prisms: [{ id: 'p1', pos: [1, 1, 2], facing: 0 }], // NE: S -> E keeps (2,0,2) real
      blocks: [],
      playerStart: [2, 1, 2], // Standing directly on lightBridge
      goal: [3, 1, 2],
    };

    const state = initState(level);
    const before = JSON.stringify(state);
    const preview = previewNextRotation(level, state, { kind: 'prism', id: 'p1' });

    expect(JSON.stringify(state)).toBe(before);
    expect(preview.litCoords.has(coordKey([2, 1, 2]))).toBe(false);
    expect(preview.changedBridges).toEqual([
      { key: coordKey([2, 0, 2]), pos: [2, 0, 2], kind: 'light', nextActive: false },
    ]);
  });

  it('verifies complete 4-facing x 6-direction reflection & blocking matrix for up and down verticalPrisms', () => {
    const facings: PrismFacing[] = [0, 1, 2, 3];
    for (const facing of facings) {
      const apertureDir = FACING_TO_DIR[facing];
      const expectedHorizIn = OPPOSITE_DIR[apertureDir];

      for (const inDir of ALL_BEAM_DIRS) {
        const upOut = reflectVerticalPrism(facing, 'up', inDir);
        const expectedUp: BeamDir | null =
          inDir === expectedHorizIn ? 'U' : inDir === 'D' ? apertureDir : null;
        expect(upOut).toBe(expectedUp);

        const downOut = reflectVerticalPrism(facing, 'down', inDir);
        const expectedDown: BeamDir | null =
          inDir === expectedHorizIn ? 'D' : inDir === 'U' ? apertureDir : null;
        expect(downOut).toBe(expectedDown);
      }

      // Horizontal L-prism and T-splitter block vertical rays cleanly
      expect(reflectPrism(facing, 'U')).toBeNull();
      expect(reflectPrism(facing, 'D')).toBeNull();
      expect(reflectSplitter(facing, 'U')).toEqual([]);
      expect(reflectSplitter(facing, 'D')).toEqual([]);
    }
  });

  it('passes vertical beams unconditionally through lightBridge & shadowBridge without oscillation and blocks solid/stair/lightLift bases without lighting them', () => {
    const level: LevelDefinition = {
      id: 'test-vert-bridge-pass',
      name: 'Vertical Bridge Pass',
      gridSize: [5, 5, 3],
      expectedMinMoves: 0,
      parMoves: 0,
      tiles: [
        { pos: [0, 0, 1], type: 'solid' },
        { pos: [0, 1, 1], type: 'solid' },
        { pos: [0, 2, 1], type: 'solid' },
        // Column x=2: stacked lightBridge at y=1 & shadowBridge at y=0 directly below down verticalPrism at y=3
        { pos: [2, 1, 1], type: 'lightBridge' },
        { pos: [2, 0, 1], type: 'shadowBridge' },
        // Column x=4: solid at y=0 below down verticalPrism at y=3 to test unlit base block
        { pos: [4, 0, 1], type: 'solid' },
        { pos: [1, 0, 1], type: 'solid' },
      ],
      emitters: [{ id: 'e1', pos: [0, 3, 1], dir: 'E' }],
      prisms: [],
      verticalPrisms: [{ id: 'vpDown', pos: [2, 3, 1], facing: 3, tilt: 'down' }],
      blocks: [],
      playerStart: [1, 1, 1],
      goal: [4, 1, 1],
    };

    const state = initState(level);
    const resolved = resolveFixedPoint(level, state);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;

    const { world } = resolved;
    // Vertical 'D' beam passes through (2,2,1), (2,1,1) lightBridge, and (2,0,1) shadowBridge without hysteresis
    expect(world.litCoords.has(coordKey([2, 2, 1]))).toBe(true);
    expect(world.litCoords.has(coordKey([2, 1, 1]))).toBe(true);
    expect(world.litCoords.has(coordKey([2, 0, 1]))).toBe(true);
    expect(world.activeBridges.has(coordKey([2, 1, 1]))).toBe(true);
    expect(world.activeBridges.has(coordKey([2, 0, 1]))).toBe(false);

    // Also verify vertical 'D' beam hitting a solid base does NOT light the solid base cell
    const solidBaseLevel: LevelDefinition = {
      ...level,
      id: 'test-vert-solid-base',
      tiles: [
        { pos: [0, 0, 1], type: 'solid' },
        { pos: [0, 1, 1], type: 'solid' },
        { pos: [0, 2, 1], type: 'solid' },
        { pos: [1, 0, 1], type: 'solid' },
        { pos: [2, 0, 1], type: 'solid' },
        { pos: [4, 0, 1], type: 'solid' },
      ],
    };
    const wSolid = deriveWorld(solidBaseLevel, initState(solidBaseLevel));
    expect(wSolid.litCoords.has(coordKey([2, 2, 1]))).toBe(true);
    expect(wSolid.litCoords.has(coordKey([2, 1, 1]))).toBe(true);
    expect(wSolid.litCoords.has(coordKey([2, 0, 1]))).toBe(false);
  });

  it('drives lightLift via -Y vertical beam: self-stable when carrying player, OSCILLATION_LIMIT rollback when carrying block', () => {
    const baseLevel: LevelDefinition = {
      id: 'test-vert-lift',
      name: 'Vertical Lift Test',
      gridSize: [5, 5, 3],
      expectedMinMoves: 1,
      parMoves: 1,
      tiles: [
        { pos: [0, 0, 1], type: 'solid' },
        { pos: [0, 1, 1], type: 'solid' },
        { pos: [0, 2, 1], type: 'solid' },
        { pos: [1, 0, 1], type: 'solid' },
        { pos: [1, 1, 1], type: 'solid' },
        { pos: [1, 2, 1], type: 'solid' },
        { pos: [2, 0, 1], type: 'lightLift' },
        { pos: [3, 0, 1], type: 'solid' },
        { pos: [4, 0, 1], type: 'solid' },
      ],
      emitters: [{ id: 'e1', pos: [0, 3, 1], dir: 'E' }],
      prisms: [],
      // Initially facing 2 (S) so vertical well is off; rotating 2 -> 3 (W) directs E beam down ('D') onto lightLift(2,0,1)
      verticalPrisms: [{ id: 'vpDown', pos: [2, 3, 1], facing: 2, tilt: 'down' }],
      blocks: [],
      playerStart: [2, 1, 1],
      goal: [4, 1, 1],
    };

    // Case A: Player stands on lift(2,1,1) and another actor/direct rotation turns vpDown to 3 (W):
    // Player is transparent so -Y beam passes through player at (2,2,1) and hits raised lift pillar at (2,1,1) -> self-stable!
    const playerLiftDraft = initState(baseLevel);
    playerLiftDraft.verticalPrismFacings['vpDown'] = 3;
    const playerResolved = resolveFixedPoint(baseLevel, playerLiftDraft);
    expect(playerResolved.ok).toBe(true);
    if (playerResolved.ok) {
      expect(playerResolved.state.liftStates[coordKey([2, 0, 1])]).toBe(true);
      expect(playerResolved.state.playerPos).toEqual([2, 2, 1]);
      expect(playerResolved.world.litCoords.has(coordKey([2, 1, 1]))).toBe(true);
      expect(playerResolved.world.litCoords.has(coordKey([2, 0, 1]))).toBe(false);
    }

    // Case B: Block sits on lift(2,1,1), player rotates vpDown from (1,3,1) -> lift rises carrying block to (2,2,1),
    // block shadows (2,1,1) from -Y beam -> lift lowers -> block unshadows -> OSCILLATION_LIMIT atomic rollback!
    const blockLiftLevel: LevelDefinition = {
      ...baseLevel,
      id: 'test-vert-lift-block-osc',
      blocks: [{ id: 'b1', pos: [2, 1, 1] }],
      playerStart: [1, 3, 1],
    };
    const s0 = initState(blockLiftLevel);
    const oscRes = applyAction(blockLiftLevel, s0, {
      type: 'rotateVerticalPrism',
      verticalPrismId: 'vpDown',
      standPos: [1, 3, 1],
    });
    expect(oscRes.ok).toBe(false);
    if (!oscRes.ok) {
      expect(oscRes.reason).toBe('OSCILLATION_LIMIT');
      // Atomic rollback preserved initial facing, moves, and block position
      expect(oscRes.state.verticalPrismFacings['vpDown']).toBe(2);
      expect(oscRes.state.moves).toBe(0);
      expect(oscRes.state.blocks[0]?.pos).toEqual([2, 1, 1]);
    }
  });

  it('previewNextRotation supports verticalPrism without mutating state and predicts 6-way beams & bridge/lift flips', () => {
    const level: LevelDefinition = {
      id: 'test-preview-vprism',
      name: 'Preview VerticalPrism',
      gridSize: [5, 4, 3],
      expectedMinMoves: 1,
      parMoves: 1,
      tiles: [
        { pos: [0, 0, 1], type: 'solid' },
        { pos: [0, 1, 1], type: 'solid' },
        { pos: [1, 0, 1], type: 'solid' },
        { pos: [2, 0, 1], type: 'lightBridge' },
        { pos: [3, 0, 1], type: 'solid' },
        { pos: [1, 1, 1], type: 'solid' },
      ],
      emitters: [{ id: 'e1', pos: [0, 2, 1], dir: 'E' }],
      prisms: [],
      // Facing 2 (S) blocks E beam; next clockwise facing 3 (W) reflects E -> D onto lightBridge(2,0,1)
      verticalPrisms: [{ id: 'vpDown', pos: [2, 2, 1], facing: 2, tilt: 'down' }],
      blocks: [],
      playerStart: [1, 2, 1],
      goal: [3, 1, 1],
    };

    const state = initState(level);
    const before = JSON.stringify(state);
    const preview = previewNextRotation(level, state, { kind: 'verticalPrism', id: 'vpDown' });

    expect(JSON.stringify(state)).toBe(before);
    expect(state.verticalPrismFacings['vpDown']).toBe(2);
    expect(preview.beams.some((b) => b.dir === 'D')).toBe(true);
    expect(preview.litCoords.has(coordKey([2, 1, 1]))).toBe(true);
    expect(preview.changedBridges).toEqual([
      { key: coordKey([2, 0, 1]), pos: [2, 0, 1], kind: 'light', nextActive: true },
    ]);
  });

  it('drops a destabilized y=3 block vertically through an extinguished y=2 lightBridge onto y=1 solid floor', () => {
    // Block b1 rests at (2,3,1) on active y=2 lightBridge(2,2,1), sustained by y=3 beam from eTop -> pTop(1,3,1).
    // Rotating pTop cuts the y=3 beam, turning (2,2,1) virtual: b1 must pass through (2,2,1) and land at (2,1,1),
    // intercepting y=1 beam eBot (firing S along x=2) -> condensing shadowBridge(2,0,2).
    const trapdoorLevel: LevelDefinition = {
      id: 'test-trapdoor-drop',
      name: 'Trapdoor Drop',
      gridSize: [5, 4, 4],
      expectedMinMoves: 1,
      parMoves: 1,
      tiles: [
        { pos: [2, 0, 0], type: 'solid' },
        { pos: [2, 0, 1], type: 'solid' },
        { pos: [2, 0, 2], type: 'shadowBridge' },
        { pos: [2, 0, 3], type: 'solid' },
        { pos: [1, 0, 0], type: 'solid' },
        { pos: [1, 1, 0], type: 'solid' },
        { pos: [1, 2, 0], type: 'solid' },
        { pos: [1, 0, 1], type: 'solid' },
        { pos: [1, 1, 1], type: 'solid' },
        { pos: [1, 2, 1], type: 'solid' },
        { pos: [1, 0, 2], type: 'solid' },
        { pos: [1, 1, 2], type: 'solid' },
        { pos: [1, 2, 2], type: 'solid' },
        { pos: [2, 2, 1], type: 'lightBridge' },
      ],
      emitters: [
        { id: 'eTop', pos: [1, 3, 0], dir: 'S' },
        { id: 'eBot', pos: [2, 1, 0], dir: 'S' },
      ],
      prisms: [{ id: 'pTop', pos: [1, 3, 1], facing: 0 }], // NE: S -> E lights (2,3,1)
      blocks: [{ id: 'b1', pos: [2, 3, 1] }],
      playerStart: [1, 3, 2],
      goal: [2, 1, 3],
    };

    const s0 = initState(trapdoorLevel);
    const w0 = deriveWorld(trapdoorLevel, s0);
    expect(s0.blocks[0]?.pos).toEqual([2, 3, 1]);
    expect(w0.activeBridges.has(coordKey([2, 2, 1]))).toBe(true);
    expect(w0.activeBridges.has(coordKey([2, 0, 2]))).toBe(false);

    // Rotate pTop: NE(0) -> ES(1) blocks S beam -> y=2 lightBridge extinguishes -> b1 falls through y=2 to (2,1,1)
    const res = applyAction(trapdoorLevel, s0, {
      type: 'rotatePrism',
      prismId: 'pTop',
      standPos: [1, 3, 2],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.blocks[0]?.pos).toEqual([2, 1, 1]);
    expect(res.world.activeBridges.has(coordKey([2, 2, 1]))).toBe(false);
    expect(res.world.litCoords.has(coordKey([2, 1, 2]))).toBe(false);
    expect(res.world.activeBridges.has(coordKey([2, 0, 2]))).toBe(true);
  });

  it('rolls back with COLLISION_OR_OCCUPIED when extinguishing a y=2 lightBridge would rest a block inside the virtual bridge cell', () => {
    const blockedTrapdoorLevel: LevelDefinition = {
      id: 'test-trapdoor-blocked',
      name: 'Trapdoor Blocked',
      gridSize: [5, 4, 3],
      expectedMinMoves: 1,
      parMoves: 1,
      tiles: [
        { pos: [1, 0, 0], type: 'solid' },
        { pos: [1, 1, 0], type: 'solid' },
        { pos: [1, 2, 0], type: 'solid' },
        { pos: [1, 0, 1], type: 'solid' },
        { pos: [1, 1, 1], type: 'solid' },
        { pos: [1, 2, 1], type: 'solid' },
        { pos: [1, 0, 2], type: 'solid' },
        { pos: [1, 1, 2], type: 'solid' },
        { pos: [1, 2, 2], type: 'solid' },
        { pos: [2, 1, 1], type: 'solid' }, // solid directly beneath y=2 lightBridge -> would force rest inside (2,2,1)
        { pos: [2, 2, 1], type: 'lightBridge' },
        { pos: [4, 0, 1], type: 'solid' },
      ],
      emitters: [{ id: 'eTop', pos: [1, 3, 0], dir: 'S' }],
      prisms: [{ id: 'pTop', pos: [1, 3, 1], facing: 0 }],
      blocks: [{ id: 'b1', pos: [2, 3, 1] }],
      playerStart: [1, 3, 2],
      goal: [4, 1, 1],
    };

    const s0 = initState(blockedTrapdoorLevel);
    const res = applyAction(blockedTrapdoorLevel, s0, {
      type: 'rotatePrism',
      prismId: 'pTop',
      standPos: [1, 3, 2],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe('COLLISION_OR_OCCUPIED');
      expect(res.state.blocks[0]?.pos).toEqual([2, 3, 1]);
      expect(res.state.prismFacings['pTop']).toBe(0);
      expect(res.state.moves).toBe(0);
    }
  });

  it('handles dual inkstone independent pushing/falling, anti-stacking rollback, and canonicalStateKey deduplication', () => {
    const dualLevel: LevelDefinition = {
      id: 'test-dual-inkstones',
      name: 'Dual Inkstones',
      gridSize: [6, 3, 3],
      expectedMinMoves: 1,
      parMoves: 1,
      tiles: [
        // y=0 floor everywhere
        ...makeFlatFloor(6, 3, 0),
        // Raised y=1 ledge at x=1..2, z=1 so upper block can drop onto x=3, y=1, z=1
        { pos: [1, 1, 1], type: 'solid' },
        { pos: [2, 1, 1], type: 'solid' },
      ],
      emitters: [],
      prisms: [],
      blocks: [
        { id: 'b1', pos: [2, 2, 1] }, // upper block on ledge
        { id: 'b2', pos: [3, 1, 1] }, // lower block directly beneath drop cell (3,2,1)
      ],
      playerStart: [1, 2, 1],
      goal: [5, 1, 2],
    };

    const s0 = initState(dualLevel);

    // 1. Pushing upper b1 East off ledge onto occupied (3,1,1) where b2 sits -> COLLISION_OR_OCCUPIED rollback
    const dropOnBlock = applyAction(dualLevel, s0, {
      type: 'pushBlock',
      blockId: 'b1',
      dir: 'E',
    });
    expect(dropOnBlock.ok).toBe(false);
    if (!dropOnBlock.ok) {
      expect(dropOnBlock.reason).toBe('COLLISION_OR_OCCUPIED');
      expect(dropOnBlock.state.blocks.find((b) => b.id === 'b1')?.pos).toEqual([2, 2, 1]);
      expect(dropOnBlock.state.blocks.find((b) => b.id === 'b2')?.pos).toEqual([3, 1, 1]);
    }

    // 2. Move b2 aside South first, verify independent drop and horizontal anti-overlap collision
    const twinFlatLevel: LevelDefinition = {
      ...dualLevel,
      id: 'test-dual-flat',
      gridSize: [6, 3, 4],
      tiles: [
        ...makeFlatFloor(6, 4, 0),
        { pos: [1, 1, 1], type: 'solid' },
        { pos: [2, 1, 1], type: 'solid' },
        { pos: [1, 1, 2], type: 'stair', climbDir: 'N' },
      ],
      playerStart: [3, 1, 0],
    };
    const tf0 = initState(twinFlatLevel);
    // Push b2 South from (3,1,1) to (3,1,2)
    const pushB2 = applyAction(twinFlatLevel, tf0, {
      type: 'pushBlock',
      blockId: 'b2',
      dir: 'S',
    });
    expect(pushB2.ok).toBe(true);
    if (!pushB2.ok) return;
    expect(pushB2.state.blocks.find((b) => b.id === 'b2')?.pos).toEqual([3, 1, 2]);

    // Climb stair and push b1 East off ledge -> drops cleanly to (3,1,1) beside b2 at (3,1,2)
    const dropB1 = applyAction(twinFlatLevel, pushB2.state, {
      type: 'pushBlock',
      blockId: 'b1',
      dir: 'E',
    });
    expect(dropB1.ok).toBe(true);
    if (!dropB1.ok) return;
    expect(dropB1.state.blocks.find((b) => b.id === 'b1')?.pos).toEqual([3, 1, 1]);
    expect(dropB1.state.blocks.find((b) => b.id === 'b2')?.pos).toEqual([3, 1, 2]);

    // Attempting to push b1 South into b2 at (3,1,2) must reject with COLLISION_OR_OCCUPIED
    const collideHoriz = applyAction(twinFlatLevel, dropB1.state, {
      type: 'pushBlock',
      blockId: 'b1',
      dir: 'S',
    });
    expect(collideHoriz.ok).toBe(false);
    if (!collideHoriz.ok) {
      expect(collideHoriz.reason).toBe('COLLISION_OR_OCCUPIED');
    }

    // 3. canonicalStateKey must sort block coordinates identically when b1 & b2 positions are swapped
    const reachable = new Set<string>([coordKey([0, 1, 0])]);
    const swappedState = {
      ...dropB1.state,
      blocks: [
        { id: 'b1', pos: [3, 1, 2] as [number, number, number] },
        { id: 'b2', pos: [3, 1, 1] as [number, number, number] },
      ],
    };
    expect(canonicalStateKey(twinFlatLevel, dropB1.state, reachable)).toBe(
      canonicalStateKey(twinFlatLevel, swappedState, reachable),
    );
  });

  describe('Mirror Block (mirrorSlash & mirrorBackslash) double-sided 45-deg optics', () => {
    it('matches all 8 horizontal reflections and blocks vertical / inkstone rays in reflectMirrorBlock', () => {
      // mirrorSlash ('/', SW-NE): E->N, S->W, W->S, N->E
      expect(reflectMirrorBlock('mirrorSlash', 'E')).toBe('N');
      expect(reflectMirrorBlock('mirrorSlash', 'S')).toBe('W');
      expect(reflectMirrorBlock('mirrorSlash', 'W')).toBe('S');
      expect(reflectMirrorBlock('mirrorSlash', 'N')).toBe('E');
      expect(reflectMirrorBlock('mirrorSlash', 'U')).toBeNull();
      expect(reflectMirrorBlock('mirrorSlash', 'D')).toBeNull();

      // mirrorBackslash ('\\', NW-SE): E->S, N->W, W->N, S->E
      expect(reflectMirrorBlock('mirrorBackslash', 'E')).toBe('S');
      expect(reflectMirrorBlock('mirrorBackslash', 'N')).toBe('W');
      expect(reflectMirrorBlock('mirrorBackslash', 'W')).toBe('N');
      expect(reflectMirrorBlock('mirrorBackslash', 'S')).toBe('E');
      expect(reflectMirrorBlock('mirrorBackslash', 'U')).toBeNull();
      expect(reflectMirrorBlock('mirrorBackslash', 'D')).toBeNull();

      // inkstone never reflects
      for (const dir of ALL_BEAM_DIRS) {
        expect(reflectMirrorBlock('inkstone', dir)).toBeNull();
      }
    });

    it('casts shadow behind mirror block, stands stably on lightBridge, and reflects two opposite beams simultaneously', () => {
      const level: LevelDefinition = {
        id: 'mirror-dual-and-shadow',
        name: 'Mirror Dual',
        gridSize: [7, 3, 5],
        expectedMinMoves: 0,
        parMoves: 0,
        tiles: [
          ...makeFlatFloor(7, 5, 0).filter(
            (t) =>
              !(t.pos[0] === 3 && t.pos[2] === 2) &&
              !(t.pos[0] === 3 && t.pos[2] === 0) &&
              !(t.pos[0] === 3 && t.pos[2] === 4) &&
              !(t.pos[0] === 5 && t.pos[2] === 2),
          ),
          // Mirror block stands directly on a lightBridge at (3,0,2)
          { pos: [3, 0, 2], type: 'lightBridge' },
          // North & South lightBridges lit simultaneously by dual faces
          { pos: [3, 0, 0], type: 'lightBridge' },
          { pos: [3, 0, 4], type: 'lightBridge' },
          // Shadow bridge behind mirror block when single emitter fires
          { pos: [5, 0, 2], type: 'shadowBridge' },
        ],
        emitters: [
          { id: 'eW', pos: [0, 1, 2], dir: 'E' },
          { id: 'eE', pos: [6, 1, 2], dir: 'W' },
        ],
        prisms: [],
        blocks: [{ id: 'm1', pos: [3, 1, 2], kind: 'mirrorBackslash' }],
        playerStart: [0, 1, 0],
        goal: [6, 1, 0],
      };

      const state = initState(level);
      const world = deriveWorld(level, state);
      // Mirror block cell (3,1,2) is lit first -> lightBridge(3,0,2) stays solid beneath it
      expect(world.litCoords.has(coordKey([3, 1, 2]))).toBe(true);
      expect(world.activeBridges.has(coordKey([3, 0, 2]))).toBe(true);
      // Dual faces reflect simultaneously: E -> S (3,1,4) and W -> N (3,1,0)
      expect(world.activeBridges.has(coordKey([3, 0, 4]))).toBe(true);
      expect(world.activeBridges.has(coordKey([3, 0, 0]))).toBe(true);

      // With only eW active, cells behind (3,1,2) at (5,1,2) stay in shadow -> shadowBridge(5,0,2) solid
      const singleEmitterLevel: LevelDefinition = {
        ...level,
        emitters: [{ id: 'eW', pos: [0, 1, 2], dir: 'E' }],
      };
      const singleWorld = deriveWorld(singleEmitterLevel, initState(singleEmitterLevel));
      expect(singleWorld.litCoords.has(coordKey([3, 1, 2]))).toBe(true);
      expect(singleWorld.litCoords.has(coordKey([5, 1, 2]))).toBe(false);
      expect(singleWorld.activeBridges.has(coordKey([3, 0, 2]))).toBe(true);
      expect(singleWorld.activeBridges.has(coordKey([3, 0, 4]))).toBe(true);
      expect(singleWorld.activeBridges.has(coordKey([5, 0, 2]))).toBe(true);
    });

    it('blocks vertical beams after lighting cell and triggers OSCILLATION_LIMIT for -Y beam onto lift carrying mirror block', () => {
      const level: LevelDefinition = {
        id: 'mirror-vertical-osc',
        name: 'Mirror Vertical Osc',
        gridSize: [5, 4, 3],
        expectedMinMoves: 1,
        parMoves: 1,
        tiles: [
          ...makeFlatFloor(5, 3, 0).filter((t) => !(t.pos[0] === 2 && t.pos[2] === 1)),
          { pos: [2, 0, 1], type: 'lightLift' },
          { pos: [0, 1, 1], type: 'solid' },
          { pos: [1, 1, 1], type: 'solid' },
        ],
        emitters: [{ id: 'eTop', pos: [0, 2, 1], dir: 'E' }],
        prisms: [],
        verticalPrisms: [{ id: 'vpDown', pos: [2, 3, 1], facing: 2, tilt: 'down' }],
        blocks: [{ id: 'm1', pos: [2, 1, 1], kind: 'mirrorSlash' }],
        playerStart: [0, 1, 0],
        goal: [4, 1, 0],
      };

      // First verify vertical beam directly hitting a mirror block lights it and terminates as 'block' without refracting
      const staticVertLevel: LevelDefinition = {
        id: 'mirror-vertical-block',
        name: 'Mirror Vertical Block',
        gridSize: [4, 4, 3],
        expectedMinMoves: 0,
        parMoves: 0,
        tiles: [
          ...makeFlatFloor(4, 3, 0),
          { pos: [0, 1, 1], type: 'solid' },
          { pos: [0, 2, 1], type: 'solid' },
        ],
        emitters: [{ id: 'eTop', pos: [0, 3, 1], dir: 'E' }],
        prisms: [],
        verticalPrisms: [{ id: 'vpDown', pos: [2, 3, 1], facing: 3, tilt: 'down' }],
        blocks: [{ id: 'm1', pos: [2, 1, 1], kind: 'mirrorSlash' }],
        playerStart: [0, 1, 0],
        goal: [3, 1, 0],
      };
      const vWorld = deriveWorld(staticVertLevel, initState(staticVertLevel));
      expect(vWorld.litCoords.has(coordKey([2, 1, 1]))).toBe(true);
      expect(vWorld.litCoords.has(coordKey([2, 0, 1]))).toBe(false);
      // No horizontal ray emitted from mirror block when hit vertically
      expect(vWorld.beams.some((b) => b.from[0] === 2 && b.from[1] === 1 && b.from[2] === 1)).toBe(false);
      expect(vWorld.beams.some((b) => b.dir === 'D' && b.terminatedBy === 'block')).toBe(true);

      // -Y beam directly onto lift carrying mirror block: lift rises m1 to y=2 -> m1 blocks -Y sensor -> OSCILLATION_LIMIT
      const oscLevel: LevelDefinition = {
        ...level,
        tiles: [
          ...makeFlatFloor(5, 3, 0).filter((t) => !(t.pos[0] === 2 && t.pos[2] === 1)),
          { pos: [2, 0, 1], type: 'lightLift' },
          { pos: [0, 1, 1], type: 'solid' },
          { pos: [0, 2, 1], type: 'solid' },
        ],
        emitters: [{ id: 'eTop', pos: [0, 3, 1], dir: 'E' }],
        verticalPrisms: [{ id: 'vpDown', pos: [2, 3, 1], facing: 3, tilt: 'down' }],
      };
      const raw = {
        levelId: oscLevel.id,
        playerPos: oscLevel.playerStart,
        prismFacings: {},
        splitterFacings: {},
        verticalPrismFacings: { vpDown: 3 as PrismFacing },
        liftStates: { [coordKey([2, 0, 1])]: false },
        blocks: [{ id: 'm1', pos: [2, 1, 1] as [number, number, number], kind: 'mirrorSlash' as const }],
        moves: 0,
        isWon: false,
      };
      const res = resolveFixedPoint(oscLevel, raw, undefined, MAX_FIXED_POINT_ROUNDS);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.reason).toBe('OSCILLATION_LIMIT');
      }
    });

    it('traces secondary mirror-block reflections in previewNextRotation and terminates 4-mirror optical cycles safely', () => {
      const previewLevel: LevelDefinition = {
        id: 'mirror-preview',
        name: 'Mirror Preview',
        gridSize: [6, 3, 5],
        expectedMinMoves: 1,
        parMoves: 1,
        tiles: [
          ...makeFlatFloor(6, 5, 0).filter((t) => !(t.pos[0] === 4 && t.pos[2] === 1)),
          { pos: [4, 0, 1], type: 'lightBridge' },
        ],
        emitters: [{ id: 'e1', pos: [1, 1, 0], dir: 'S' }],
        // p1 facing 3 (WN) blocks S initially; next rotation -> 0 (NE: S -> E) -> hits m1('/') at (4,1,3) -> reflects N to lightBridge(4,0,1)!
        prisms: [{ id: 'p1', pos: [1, 1, 3], facing: 3 }],
        blocks: [{ id: 'm1', pos: [4, 1, 3], kind: 'mirrorSlash' }],
        playerStart: [0, 1, 3],
        goal: [5, 1, 1],
      };

      const st = initState(previewLevel);
      const preview = previewNextRotation(previewLevel, st, { kind: 'prism', id: 'p1' });
      expect(preview.litCoords.has(coordKey([4, 1, 1]))).toBe(true);
      expect(preview.changedBridges).toEqual([
        { key: coordKey([4, 0, 1]), pos: [4, 0, 1], kind: 'light', nextActive: true },
      ]);
      expect(
        preview.beams.some(
          (b) => b.from[0] === 4 && b.from[1] === 1 && b.from[2] === 3 && b.dir === 'N',
        ),
      ).toBe(true);

      // 4-corner closed optical cycle via T-splitter + 3 Mirror Blocks:
      // e1(1,1,0)->S into s1(1,1,1) facing 1(E): S->E -> mNE(3,1,1) '\' -> S -> mSE(3,1,3) '/' -> W -> mSW(1,1,3) '\' -> N -> s1(1,1,1) N->E (cycle!)
      const cycleLevel: LevelDefinition = {
        id: 'mirror-cycle',
        name: 'Mirror Cycle',
        gridSize: [5, 3, 5],
        expectedMinMoves: 0,
        parMoves: 0,
        tiles: makeFlatFloor(5, 5, 0),
        emitters: [{ id: 'e1', pos: [1, 1, 0], dir: 'S' }],
        prisms: [],
        splitters: [{ id: 's1', pos: [1, 1, 1], facing: 1 }],
        blocks: [
          { id: 'mNE', pos: [3, 1, 1], kind: 'mirrorBackslash' },
          { id: 'mSE', pos: [3, 1, 3], kind: 'mirrorSlash' },
          { id: 'mSW', pos: [1, 1, 3], kind: 'mirrorBackslash' },
        ],
        playerStart: [0, 1, 0],
        goal: [4, 1, 4],
      };
      const cWorld = deriveWorld(cycleLevel, initState(cycleLevel));
      // Terminates finitely with all 4 sides of the mirror loop illuminated
      expect(cWorld.beams.length).toBeLessThan(12);
      expect(cWorld.litCoords.has(coordKey([2, 1, 1]))).toBe(true);
      expect(cWorld.litCoords.has(coordKey([3, 1, 2]))).toBe(true);
      expect(cWorld.litCoords.has(coordKey([2, 1, 3]))).toBe(true);
      expect(cWorld.litCoords.has(coordKey([1, 1, 2]))).toBe(true);
    });
  });
});
