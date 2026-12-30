import {
  buildTileMap,
  canPlayerStandAt,
  cloneCoord,
  cloneGameState,
  compareCoords,
  coordEquals,
  coordKey,
  FACING_TO_DIR,
  getBlockKind,
  inBounds,
  isActiveSupportAt,
  isBlockSupportedAt,
  isBridgeType,
  isRaisedLiftPillarAt,
  isVerticalDir,
  OPPOSITE_DIR,
  stepCoord,
} from './grid';
import {
  MAX_FIXED_POINT_ROUNDS,
  type BeamDir,
  type BeamSegment,
  type BlockKind,
  type BlockState,
  type BridgePreviewChange,
  type Coord3D,
  type DerivedWorld,
  type Dir,
  type EmitterDef,
  type GameState,
  type LevelDefinition,
  type LevelTile,
  type LiftPreviewChange,
  type PrismFacing,
  type PrismRuntime,
  type RejectReason,
  type RotationPreviewResult,
  type RotationPreviewTarget,
  type SplitterRuntime,
  type VerticalPrismRuntime,
  type VerticalPrismTilt,
} from './types';

/**
 * 4-facing L-shaped prism reflection table (§3.3.3).
 * `inDir` is the incoming beam's travel direction vector.
 * Returns outgoing travel direction, or null if hitting the brass backplate (or vertical ray).
 *
 * - 0 (NE): S -> E, W -> N
 * - 1 (ES): W -> S, N -> E
 * - 2 (SW): N -> W, E -> S
 * - 3 (WN): E -> N, S -> W
 */
const PRISM_REFLECTION_TABLE: Record<PrismFacing, Partial<Record<Dir, Dir>>> = {
  0: { S: 'E', W: 'N' },
  1: { W: 'S', N: 'E' },
  2: { N: 'W', E: 'S' },
  3: { E: 'N', S: 'W' },
};

export function reflectPrism(facing: PrismFacing, inDir: BeamDir): Dir | null {
  if (isVerticalDir(inDir)) return null;
  return PRISM_REFLECTION_TABLE[facing][inDir] ?? null;
}

/**
 * 4-facing T-shaped beam splitter reflection table (§3.3.4).
 * `facing` is the main central opening direction (0: N, 1: E, 2: S, 3: W).
 * `inDir` is the incoming beam's travel direction vector.
 * Vertical beams are blocked after lighting the splitter.
 */
const SPLITTER_REFLECTION_TABLE: Record<PrismFacing, Record<Dir, readonly Dir[]>> = {
  0: { S: ['E', 'W'], W: ['N'], E: ['N'], N: [] },
  1: { W: ['N', 'S'], N: ['E'], S: ['E'], E: [] },
  2: { N: ['E', 'W'], E: ['S'], W: ['S'], S: [] },
  3: { E: ['N', 'S'], S: ['W'], N: ['W'], W: [] },
};

export function reflectSplitter(facing: PrismFacing, inDir: BeamDir): readonly Dir[] {
  if (isVerticalDir(inDir)) return [];
  return SPLITTER_REFLECTION_TABLE[facing][inDir];
}

/**
 * 4-facing Vertical Prism reflection table (v1.2A).
 * `facing` is the horizontal open aperture direction (0: N, 1: E, 2: S, 3: W).
 * - tilt === 'up': horizontal beam with `inDir === opposite(facing)` -> 'U'; vertical 'D' -> facing; else blocked.
 * - tilt === 'down': horizontal beam with `inDir === opposite(facing)` -> 'D'; vertical 'U' -> facing; else blocked.
 */
export function reflectVerticalPrism(
  facing: PrismFacing,
  tilt: VerticalPrismTilt,
  inDir: BeamDir,
): BeamDir | null {
  const apertureDir = FACING_TO_DIR[facing];
  const expectedHorizIn = OPPOSITE_DIR[apertureDir];
  if (tilt === 'up') {
    if (inDir === expectedHorizIn) return 'U';
    if (inDir === 'D') return apertureDir;
    return null;
  }
  if (inDir === expectedHorizIn) return 'D';
  if (inDir === 'U') return apertureDir;
  return null;
}

/**
 * Fixed double-sided 45-degree Mirror Block reflection table (v1.4A).
 * Top-down coordinate axes: N (0,0,-1), E (+1,0,0), S (0,0,+1), W (-1,0,0).
 * - mirrorSlash ('/', SW-NE ridge): E -> N, S -> W, W -> S, N -> E
 * - mirrorBackslash ('\\', NW-SE ridge): E -> S, N -> W, W -> N, S -> E
 * Vertical beams ('U' | 'D') and inkstone blocks do not reflect (return null -> light then block).
 */
const MIRROR_BLOCK_REFLECTION_TABLE: Record<'mirrorSlash' | 'mirrorBackslash', Record<Dir, Dir>> = {
  mirrorSlash: { E: 'N', S: 'W', W: 'S', N: 'E' },
  mirrorBackslash: { E: 'S', N: 'W', W: 'N', S: 'E' },
};

export function reflectMirrorBlock(kind: BlockKind, inDir: BeamDir): Dir | null {
  if (isVerticalDir(inDir) || kind === 'inkstone') return null;
  return MIRROR_BLOCK_REFLECTION_TABLE[kind][inDir];
}

export function rotatePrismFacing(facing: PrismFacing): PrismFacing {
  return ((facing + 1) % 4) as PrismFacing;
}

interface StaticOpticsData {
  tilesRef: readonly LevelTile[];
  tilesLen: number;
  emittersRef: readonly EmitterDef[];
  emittersLen: number;
  tileMap: Map<string, LevelTile>;
  emitterMap: Map<string, EmitterDef>;
  bridgeTiles: Array<{ tile: LevelTile; key: string; aboveKey: string }>;
  defaultShadowBridges: string[];
  sortedLightLifts: Array<{ tile: LevelTile; key: string; lowKey: string }>;
}

const staticOpticsCache = new WeakMap<LevelDefinition, StaticOpticsData>();

function getStaticOpticsData(level: LevelDefinition): StaticOpticsData {
  const cached = staticOpticsCache.get(level);
  if (
    cached &&
    cached.tilesRef === level.tiles &&
    cached.tilesLen === level.tiles.length &&
    cached.emittersRef === level.emitters &&
    cached.emittersLen === level.emitters.length
  ) {
    return cached;
  }

  const tileMap = buildTileMap(level.tiles);
  const emitterMap = new Map<string, EmitterDef>();
  for (const emitter of level.emitters) {
    emitterMap.set(coordKey(emitter.pos), emitter);
  }

  const bridgeTiles: StaticOpticsData['bridgeTiles'] = [];
  const defaultShadowBridges: string[] = [];
  const lifts: LevelTile[] = [];
  for (const tile of level.tiles) {
    if (isBridgeType(tile.type)) {
      const key = coordKey(tile.pos);
      const aboveKey = coordKey([tile.pos[0], tile.pos[1] + 1, tile.pos[2]]);
      bridgeTiles.push({ tile, key, aboveKey });
      if (tile.type === 'shadowBridge') {
        defaultShadowBridges.push(key);
      }
    } else if (tile.type === 'lightLift') {
      lifts.push(tile);
    }
  }
  lifts.sort((a, b) => compareCoords(a.pos, b.pos));
  const sortedLightLifts = lifts.map((tile) => ({
    tile,
    key: coordKey(tile.pos),
    lowKey: coordKey([tile.pos[0], tile.pos[1] + 1, tile.pos[2]]),
  }));

  const data: StaticOpticsData = {
    tilesRef: level.tiles,
    tilesLen: level.tiles.length,
    emittersRef: level.emitters,
    emittersLen: level.emitters.length,
    tileMap,
    emitterMap,
    bridgeTiles,
    defaultShadowBridges,
    sortedLightLifts,
  };
  staticOpticsCache.set(level, data);
  return data;
}

function buildDynamicEntityMaps(
  level: LevelDefinition,
  state: GameState,
): {
  prismMap: Map<string, PrismRuntime>;
  splitterMap: Map<string, SplitterRuntime>;
  verticalPrismMap: Map<string, VerticalPrismRuntime>;
  blockMap: Map<string, BlockState>;
} {
  const prismMap = new Map<string, PrismRuntime>();
  for (const prism of level.prisms) {
    const facing = state.prismFacings[prism.id] ?? prism.facing;
    prismMap.set(coordKey(prism.pos), {
      id: prism.id,
      pos: prism.pos,
      facing,
    });
  }

  const splitterMap = new Map<string, SplitterRuntime>();
  for (const splitter of level.splitters ?? []) {
    const facing = state.splitterFacings[splitter.id] ?? splitter.facing;
    splitterMap.set(coordKey(splitter.pos), {
      id: splitter.id,
      pos: splitter.pos,
      facing,
    });
  }

  const verticalPrismMap = new Map<string, VerticalPrismRuntime>();
  for (const vp of level.verticalPrisms ?? []) {
    const facing = state.verticalPrismFacings[vp.id] ?? vp.facing;
    verticalPrismMap.set(coordKey(vp.pos), {
      id: vp.id,
      pos: vp.pos,
      facing,
      tilt: vp.tilt,
    });
  }

  const blockMap = new Map<string, BlockState>();
  for (const block of state.blocks) {
    blockMap.set(coordKey(block.pos), block);
  }

  return { prismMap, splitterMap, verticalPrismMap, blockMap };
}

function buildActiveLiftsSet(staticData: StaticOpticsData, state: GameState): Set<string> {
  const activeLifts = new Set<string>();
  for (const lift of staticData.sortedLightLifts) {
    if (state.liftStates[lift.key]) {
      activeLifts.add(lift.key);
    }
  }
  return activeLifts;
}

/**
 * Computes 6-way beams, litCoords, activeBridges, and activeLifts for a given GameState.
 * - Raised lightLift pillars at `(x, y + 1, z)` light first (maintaining raised state) and block beams behind them.
 * - Vertical beams ('U' | 'D') pass through lightBridge/shadowBridge unconditionally,
 *   block immediately WITHOUT lighting solid/stair/lightLift bases,
 *   light-then-block raised lift pillars/blocks/emitters/horizontal prisms/splitters,
 *   and refract at verticalPrisms.
 */
export function computeOpticsWorld(
  level: LevelDefinition,
  state: GameState,
  prevActiveBridges?: Set<string>,
): DerivedWorld {
  const staticData = getStaticOpticsData(level);
  const { tileMap, emitterMap } = staticData;
  const { prismMap, splitterMap, verticalPrismMap, blockMap } = buildDynamicEntityMaps(
    level,
    state,
  );
  const activeLifts = buildActiveLiftsSet(staticData, state);

  // Initialize active bridges from previous state if provided; otherwise shadowBridges default real
  const activeBridges = new Set<string>();
  if (prevActiveBridges) {
    for (const key of prevActiveBridges) {
      activeBridges.add(key);
    }
  } else {
    for (const key of staticData.defaultShadowBridges) {
      activeBridges.add(key);
    }
  }

  const litCoords = new Set<string>();
  const beams: BeamSegment[] = [];
  const visitedBeamStates = new Set<string>();

  interface RayStart {
    origin: Coord3D;
    dir: BeamDir;
  }

  const queue: RayStart[] = level.emitters.map((e) => ({
    origin: e.pos,
    dir: e.dir,
  }));

  while (queue.length > 0) {
    const ray = queue.shift()!;
    const vertical = isVerticalDir(ray.dir);
    const cells: Coord3D[] = [];
    let current = stepCoord(ray.origin, ray.dir);
    let lastPos = ray.origin;
    let terminatedBy: BeamSegment['terminatedBy'] = 'bounds';

    while (inBounds(current, level.gridSize)) {
      const cKey = coordKey(current);
      const stateKey = `${cKey}:${ray.dir}`;
      if (visitedBeamStates.has(stateKey)) {
        terminatedBy = 'cycle';
        break;
      }
      visitedBeamStates.add(stateKey);

      const tile = tileMap.get(cKey);
      // Vertical beams hitting solid, stair, or lightLift base block immediately WITHOUT lighting that base cell
      if (
        vertical &&
        tile &&
        (tile.type === 'solid' || tile.type === 'stair' || tile.type === 'lightLift')
      ) {
        lastPos = current;
        terminatedBy = 'block';
        break;
      }

      // Rule §3.3.1: Light FIRST, then check blocking/reflection/splitting
      litCoords.add(cKey);
      cells.push(cloneCoord(current));
      lastPos = current;

      // 1. L-Prism: light then reflect (horizontal) or backplate-block
      const prism = prismMap.get(cKey);
      if (prism) {
        terminatedBy = 'prism';
        const outDir = reflectPrism(prism.facing, ray.dir);
        if (outDir) {
          queue.push({ origin: cloneCoord(current), dir: outDir });
        }
        break;
      }

      // 2. T-Splitter: light then split/merge (horizontal) or backplate-block
      const splitter = splitterMap.get(cKey);
      if (splitter) {
        terminatedBy = 'splitter';
        const outDirs = reflectSplitter(splitter.facing, ray.dir);
        for (const outDir of outDirs) {
          queue.push({ origin: cloneCoord(current), dir: outDir });
        }
        break;
      }

      // 2b. Vertical Prism: light then refract between horizontal aperture and vertical axis
      const vPrism = verticalPrismMap.get(cKey);
      if (vPrism) {
        terminatedBy = 'verticalPrism';
        const outDir = reflectVerticalPrism(vPrism.facing, vPrism.tilt, ray.dir);
        if (outDir) {
          queue.push({ origin: cloneCoord(current), dir: outDir });
        }
        break;
      }

      // 3. Block: light first; mirror blocks reflect horizontal beams (double-sided 45 deg),
      //    while inkstone blocks and vertical beams ('U' | 'D') terminate immediately
      const block = blockMap.get(cKey);
      if (block) {
        const outDir = reflectMirrorBlock(getBlockKind(block), ray.dir);
        if (outDir) {
          terminatedBy = 'mirrorBlock';
          queue.push({ origin: cloneCoord(current), dir: outDir });
        } else {
          terminatedBy = 'block';
        }
        break;
      }

      // 4. Emitter or Raised LightLift Pillar: light then block
      if (emitterMap.has(cKey) || isRaisedLiftPillarAt(current, { tileMap, activeLifts })) {
        terminatedBy = 'block';
        break;
      }

      // 4. Static tiles
      if (tile) {
        if (tile.type === 'solid' || tile.type === 'stair' || tile.type === 'lightLift') {
          terminatedBy = 'block';
          break;
        }
        if (!vertical && isBridgeType(tile.type) && activeBridges.has(cKey)) {
          // Real (solid) bridge blocks same-layer horizontal beam after being lit;
          // vertical beams pass through lightBridge/shadowBridge unconditionally
          terminatedBy = 'block';
          break;
        }
        // Virtual bridge (or any bridge along vertical axis) is transparent
      }

      // 5. Player and Goal are transparent (do not block)
      current = stepCoord(current, ray.dir);
    }

    if (cells.length > 0) {
      beams.push({
        from: cloneCoord(ray.origin),
        to: cloneCoord(lastPos),
        dir: ray.dir,
        cells,
        terminatedBy,
      });
    }
  }

  // Recompute activeBridges from newly lit coordinates:
  // lightBridge at (x, y, z): solid iff (x, y + 1, z) in litCoords
  // shadowBridge at (x, y, z): solid iff (x, y + 1, z) NOT in litCoords
  const nextActiveBridges = new Set<string>();
  for (const { tile, key, aboveKey } of staticData.bridgeTiles) {
    const isLitAbove = litCoords.has(aboveKey);
    if (tile.type === 'lightBridge' && isLitAbove) {
      nextActiveBridges.add(key);
    } else if (tile.type === 'shadowBridge' && !isLitAbove) {
      nextActiveBridges.add(key);
    }
  }

  return {
    tileMap,
    emitterMap,
    prismMap,
    splitterMap,
    verticalPrismMap,
    blockMap,
    litCoords,
    activeBridges: nextActiveBridges,
    activeLifts,
    beams,
  };
}

function serializeSet(set: Set<string>): string {
  return [...set].sort().join('|');
}

function getSortedLightLifts(level: LevelDefinition): LevelTile[] {
  return getStaticOpticsData(level).sortedLightLifts.map((entry) => entry.tile);
}

function hasLiftCellConflict(
  level: LevelDefinition,
  working: GameState,
  world: DerivedWorld,
  targetPos: Coord3D,
  movingKind: 'player' | 'block',
  movingBlockId?: string,
): boolean {
  if (!inBounds(targetPos, level.gridSize)) return true;
  const targetKey = coordKey(targetPos);
  if (
    world.tileMap.has(targetKey) ||
    world.emitterMap.has(targetKey) ||
    world.prismMap.has(targetKey) ||
    world.splitterMap.has(targetKey) ||
    world.verticalPrismMap.has(targetKey)
  ) {
    return true;
  }
  const existingBlock = world.blockMap.get(targetKey);
  if (existingBlock && existingBlock.id !== movingBlockId) {
    return true;
  }
  if (movingKind === 'block') {
    if (coordEquals(targetPos, working.playerPos) || coordEquals(targetPos, level.goal)) {
      return true;
    }
  }
  return false;
}

function hasPendingLiftTransition(
  lifts: readonly LevelTile[],
  working: GameState,
  world: DerivedWorld,
): boolean {
  for (const lift of lifts) {
    const liftKey = coordKey(lift.pos);
    const sensorKey = coordKey([lift.pos[0], lift.pos[1] + 1, lift.pos[2]]);
    const wasRaised = Boolean(working.liftStates[liftKey]);
    const nextRaised = world.litCoords.has(sensorKey);
    if (wasRaised !== nextRaised) return true;
  }
  return false;
}

export interface ResolveSuccess {
  ok: true;
  state: GameState;
  world: DerivedWorld;
}

export interface ResolveFailure {
  ok: false;
  reason: RejectReason;
}

export type ResolveResult = ResolveSuccess | ResolveFailure;

/**
 * Unified fixed-point resolution loop (§3.4.2 & §3.4.3).
 * Accepts a full draft GameState (never mutating the caller's state), runs up to
 * MAX_FIXED_POINT_ROUNDS (16) iterations of:
 *   1. Recompute beams, litCoords, and activeBridges (respecting raised lift pillars)
 *   2. Settle lightLifts (vertical carry of player/block + collision rollback)
 *   3. Sort blocks bottom-up (ascending y) and drop unsupported blocks along -y
 *   4. Exit when no entity moved and bridge/lift states stabilized
 *
 * Returns exact RejectReason on any illegal condition so callers can atomically roll back.
 */
export function resolveFixedPoint(
  level: LevelDefinition,
  draftState: GameState,
  prevActiveBridges?: Set<string>,
  maxRounds = MAX_FIXED_POINT_ROUNDS,
): ResolveResult {
  const working = cloneGameState(draftState);
  const lifts = getSortedLightLifts(level);
  for (const lift of lifts) {
    const key = coordKey(lift.pos);
    if (working.liftStates[key] === undefined) {
      working.liftStates[key] = false;
    }
  }

  let activeHint = prevActiveBridges;

  for (let round = 0; round < maxRounds; round++) {
    const world = computeOpticsWorld(level, working, activeHint);
    const bridgeSigAfterOptics = serializeSet(world.activeBridges);
    const bridgeChangedFromHint =
      activeHint !== undefined && bridgeSigAfterOptics !== serializeSet(activeHint);

    let anyEntityMoved = false;
    let anyLiftChanged = false;

    // Step 2: Settle each lightLift(x, y, z) using litCoords at (x, y + 1, z)
    for (const lift of lifts) {
      const [lx, ly, lz] = lift.pos;
      const liftKey = coordKey(lift.pos);
      const lowPos: Coord3D = [lx, ly + 1, lz];
      const highPos: Coord3D = [lx, ly + 2, lz];
      const lowKey = coordKey(lowPos);
      const highKey = coordKey(highPos);

      const wasRaised = Boolean(working.liftStates[liftKey]);
      const nextRaised = world.litCoords.has(lowKey);

      if (!wasRaised && nextRaised) {
        // Rising: false -> true
        const playerOnLow = coordEquals(working.playerPos, lowPos);
        const blockOnLow = world.blockMap.get(lowKey);

        if (playerOnLow) {
          if (hasLiftCellConflict(level, working, world, highPos, 'player')) {
            return { ok: false, reason: 'COLLISION_OR_OCCUPIED' };
          }
          working.playerPos = cloneCoord(highPos);
          anyEntityMoved = true;
        } else if (blockOnLow) {
          if (hasLiftCellConflict(level, working, world, highPos, 'block', blockOnLow.id)) {
            return { ok: false, reason: 'COLLISION_OR_OCCUPIED' };
          }
          world.blockMap.delete(lowKey);
          blockOnLow.pos = cloneCoord(highPos);
          world.blockMap.set(highKey, blockOnLow);
          anyEntityMoved = true;
        }

        working.liftStates[liftKey] = true;
        world.activeLifts.add(liftKey);
        anyLiftChanged = true;
      } else if (wasRaised && !nextRaised) {
        // Lowering: true -> false
        working.liftStates[liftKey] = false;
        world.activeLifts.delete(liftKey);
        anyLiftChanged = true;

        const playerOnHigh = coordEquals(working.playerPos, highPos);
        const blockOnHigh = world.blockMap.get(highKey);

        if (playerOnHigh) {
          if (hasLiftCellConflict(level, working, world, lowPos, 'player')) {
            return { ok: false, reason: 'COLLISION_OR_OCCUPIED' };
          }
          working.playerPos = cloneCoord(lowPos);
          anyEntityMoved = true;
        } else if (blockOnHigh) {
          if (hasLiftCellConflict(level, working, world, lowPos, 'block', blockOnHigh.id)) {
            return { ok: false, reason: 'COLLISION_OR_OCCUPIED' };
          }
          world.blockMap.delete(highKey);
          blockOnHigh.pos = cloneCoord(lowPos);
          world.blockMap.set(lowKey, blockOnHigh);
          anyEntityMoved = true;
        }
      }
    }

    // Step 3: Sort blocks bottom-up (ascending y, deterministic tie-breaker by id) and apply gravity
    const sortedBlocks =
      working.blocks.length > 1
        ? [...working.blocks].sort((a, b) =>
            a.pos[1] !== b.pos[1] ? a.pos[1] - b.pos[1] : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
          )
        : working.blocks;

    for (const block of sortedBlocks) {
      if (isBlockSupportedAt(world, block.pos)) {
        continue;
      }

      const [bx, startY, bz] = block.pos;
      let curY = startY;

      while (true) {
        const nextY = curY - 1;
        if (nextY < 0) {
          return { ok: false, reason: 'OUT_OF_BOUNDS' };
        }

        const belowPos: Coord3D = [bx, nextY, bz];
        const belowKey = coordKey(belowPos);

        // 1. Supported landing surface (solid, active bridge, low lightLift base, or raised lightLift pillar)
        if (isActiveSupportAt(belowPos, world)) {
          // Block wants to rest at [bx, curY, bz].
          // Forbidden if resting inside a virtual bridge's reserved volume (§3.2 footnote 1).
          const restTile = world.tileMap.get(coordKey([bx, curY, bz]));
          if (restTile && isBridgeType(restTile.type)) {
            return { ok: false, reason: 'COLLISION_OR_OCCUPIED' };
          }
          break;
        }

        // 2. Non-supporting / non-enterable obstacles: stair, emitter, prism, splitter, verticalPrism, another block, goal, player
        const belowTile = world.tileMap.get(belowKey);
        const belowIsVirtualBridge =
          belowTile !== undefined && isBridgeType(belowTile.type) && !world.activeBridges.has(belowKey);

        if (
          (belowTile && !belowIsVirtualBridge) ||
          world.emitterMap.has(belowKey) ||
          world.prismMap.has(belowKey) ||
          world.splitterMap.has(belowKey) ||
          world.verticalPrismMap.has(belowKey) ||
          (world.blockMap.has(belowKey) && world.blockMap.get(belowKey)!.id !== block.id) ||
          coordEquals(belowPos, level.goal) ||
          coordEquals(belowPos, working.playerPos)
        ) {
          return { ok: false, reason: 'COLLISION_OR_OCCUPIED' };
        }

        // 3. Empty air or suspended virtual bridge: pass through
        curY = nextY;
      }

      if (curY !== startY) {
        world.blockMap.delete(coordKey(block.pos));
        block.pos = [bx, curY, bz];
        world.blockMap.set(coordKey(block.pos), block);
        anyEntityMoved = true;
      }
    }

    // Step 4: Check if optics, bridges, and lifts settle with current positions
    const settledWorld = computeOpticsWorld(level, working, world.activeBridges);
    const settledSig = serializeSet(settledWorld.activeBridges);
    const pendingLift = hasPendingLiftTransition(lifts, working, settledWorld);

    if (
      !anyEntityMoved &&
      !anyLiftChanged &&
      !pendingLift &&
      settledSig === bridgeSigAfterOptics &&
      !bridgeChangedFromHint
    ) {
      // Final invariant verification after convergence:
      // 1. Player must remain supported
      if (!canPlayerStandAt(level, settledWorld, working.playerPos)) {
        return { ok: false, reason: 'PLAYER_UNSUPPORTED' };
      }

      // 2. Every block must be in bounds, supported, and not occupying a tile or raised lift pillar
      for (const b of working.blocks) {
        if (!inBounds(b.pos, level.gridSize)) {
          return { ok: false, reason: 'OUT_OF_BOUNDS' };
        }
        const bTile = settledWorld.tileMap.get(coordKey(b.pos));
        if (bTile || isRaisedLiftPillarAt(b.pos, settledWorld)) {
          return { ok: false, reason: 'COLLISION_OR_OCCUPIED' };
        }
        if (!isBlockSupportedAt(settledWorld, b.pos)) {
          return { ok: false, reason: 'OUT_OF_BOUNDS' };
        }
      }

      working.isWon = coordEquals(working.playerPos, level.goal);
      return { ok: true, state: working, world: settledWorld };
    }

    activeHint = settledWorld.activeBridges;
  }

  return { ok: false, reason: 'OSCILLATION_LIMIT' };
}

/**
 * Pure side-effect-free preview of rotating a target prism, splitter, or verticalPrism clockwise by 90 degrees.
 * Never mutates `state`; returns predicted 6-way beams, lit coordinates, bridge flips, and lift changes.
 */
export function previewNextRotation(
  level: LevelDefinition,
  state: GameState,
  target: RotationPreviewTarget,
): RotationPreviewResult {
  const currentWorld = computeOpticsWorld(level, state);
  const draft = cloneGameState(state);

  if (target.kind === 'prism') {
    const prism = level.prisms.find((p) => p.id === target.id);
    if (!prism) {
      return {
        beams: currentWorld.beams,
        litCoords: new Set(currentWorld.litCoords),
        changedBridges: [],
        changedLifts: [],
      };
    }
    const curFacing = draft.prismFacings[prism.id] ?? prism.facing;
    draft.prismFacings[prism.id] = rotatePrismFacing(curFacing);
  } else if (target.kind === 'splitter') {
    const splitter = (level.splitters ?? []).find((s) => s.id === target.id);
    if (!splitter) {
      return {
        beams: currentWorld.beams,
        litCoords: new Set(currentWorld.litCoords),
        changedBridges: [],
        changedLifts: [],
      };
    }
    const curFacing = draft.splitterFacings[splitter.id] ?? splitter.facing;
    draft.splitterFacings[splitter.id] = rotatePrismFacing(curFacing);
  } else {
    const vPrism = (level.verticalPrisms ?? []).find((v) => v.id === target.id);
    if (!vPrism) {
      return {
        beams: currentWorld.beams,
        litCoords: new Set(currentWorld.litCoords),
        changedBridges: [],
        changedLifts: [],
      };
    }
    const curFacing = draft.verticalPrismFacings[vPrism.id] ?? vPrism.facing;
    draft.verticalPrismFacings[vPrism.id] = rotatePrismFacing(curFacing);
  }

  let nextWorld: DerivedWorld;
  let nextLiftStates: Record<string, boolean>;

  const resolved = resolveFixedPoint(level, draft, currentWorld.activeBridges);
  if (resolved.ok) {
    nextWorld = resolved.world;
    nextLiftStates = resolved.state.liftStates;
  } else {
    // Fallback to pure optical propagation when rotation would fail physical constraints
    // (e.g. player currently standing on a bridge that would dissolve) so preview still shows beam changes
    const simState = cloneGameState(draft);
    const lifts = getSortedLightLifts(level);
    let simWorld = computeOpticsWorld(level, simState, currentWorld.activeBridges);

    for (let round = 0; round < 4; round += 1) {
      let anyLiftChanged = false;
      for (const lift of lifts) {
        const liftKey = coordKey(lift.pos);
        const sensorKey = coordKey([lift.pos[0], lift.pos[1] + 1, lift.pos[2]]);
        const nextRaised = simWorld.litCoords.has(sensorKey);
        if (Boolean(simState.liftStates[liftKey]) !== nextRaised) {
          simState.liftStates[liftKey] = nextRaised;
          anyLiftChanged = true;
        }
      }
      const nextSimWorld = computeOpticsWorld(level, simState, simWorld.activeBridges);
      const bridgesStable =
        serializeSet(nextSimWorld.activeBridges) === serializeSet(simWorld.activeBridges);
      simWorld = nextSimWorld;
      if (!anyLiftChanged && bridgesStable) break;
    }

    nextWorld = simWorld;
    nextLiftStates = simState.liftStates;
  }

  const changedBridges: BridgePreviewChange[] = [];
  for (const tile of level.tiles) {
    if (tile.type !== 'lightBridge' && tile.type !== 'shadowBridge') continue;
    const key = coordKey(tile.pos);
    const wasActive = currentWorld.activeBridges.has(key);
    const nextActive = nextWorld.activeBridges.has(key);
    if (wasActive !== nextActive) {
      changedBridges.push({
        key,
        pos: cloneCoord(tile.pos),
        kind: tile.type === 'lightBridge' ? 'light' : 'shadow',
        nextActive,
      });
    }
  }

  const changedLifts: LiftPreviewChange[] = [];
  for (const tile of level.tiles) {
    if (tile.type !== 'lightLift') continue;
    const key = coordKey(tile.pos);
    const wasRaised = Boolean(state.liftStates[key]);
    const nextRaised = Boolean(nextLiftStates[key]);
    if (wasRaised !== nextRaised) {
      changedLifts.push({
        key,
        pos: cloneCoord(tile.pos),
        nextRaised,
      });
    }
  }

  return {
    beams: nextWorld.beams,
    litCoords: nextWorld.litCoords,
    changedBridges,
    changedLifts,
  };
}
