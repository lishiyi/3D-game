import {
  buildTileMap,
  canPlayerStandAt,
  cloneCoord,
  cloneGameState,
  coordEquals,
  coordKey,
  inBounds,
  isActiveSupportAt,
  isBlockSupportedAt,
  isBridgeType,
  stepCoord,
} from './grid';
import {
  MAX_FIXED_POINT_ROUNDS,
  type BeamSegment,
  type Coord3D,
  type DerivedWorld,
  type Dir,
  type EmitterDef,
  type GameState,
  type LevelDefinition,
  type PrismFacing,
  type PrismRuntime,
  type RejectReason,
} from './types';

/**
 * 4-facing L-shaped prism reflection table (§3.3).
 * `inDir` is the incoming beam's travel direction vector.
 * Returns outgoing travel direction, or null if hitting the brass backplate.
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

export function reflectPrism(facing: PrismFacing, inDir: Dir): Dir | null {
  return PRISM_REFLECTION_TABLE[facing][inDir] ?? null;
}

export function rotatePrismFacing(facing: PrismFacing): PrismFacing {
  return ((facing + 1) % 4) as PrismFacing;
}

function buildEntityMaps(
  level: LevelDefinition,
  state: GameState,
): {
  emitterMap: Map<string, EmitterDef>;
  prismMap: Map<string, PrismRuntime>;
  blockMap: Map<string, { id: string; pos: Coord3D }>;
} {
  const emitterMap = new Map<string, EmitterDef>();
  for (const emitter of level.emitters) {
    emitterMap.set(coordKey(emitter.pos), emitter);
  }

  const prismMap = new Map<string, PrismRuntime>();
  for (const prism of level.prisms) {
    const facing = state.prismFacings[prism.id] ?? prism.facing;
    prismMap.set(coordKey(prism.pos), {
      id: prism.id,
      pos: prism.pos,
      facing,
    });
  }

  const blockMap = new Map<string, { id: string; pos: Coord3D }>();
  for (const block of state.blocks) {
    blockMap.set(coordKey(block.pos), block);
  }

  return { emitterMap, prismMap, blockMap };
}

/**
 * Computes beams, litCoords, and activeBridges for a given GameState.
 * Notice bridge solidity depends on litCoords (lightBridge real iff (x,y+1,z) lit;
 * shadowBridge real iff (x,y+1,z) NOT lit). Because a beam on layer `y` might pass
 * through a bridge tile located AT layer `y`, we resolve light <-> bridge solidity
 * to a local optical fixed point (or pass activeBridges from prior evaluation).
 */
export function computeOpticsWorld(
  level: LevelDefinition,
  state: GameState,
  prevActiveBridges?: Set<string>,
): DerivedWorld {
  const tileMap = buildTileMap(level.tiles);
  const { emitterMap, prismMap, blockMap } = buildEntityMaps(level, state);

  // Initialize active bridges from previous state if provided; otherwise shadowBridges default real
  const activeBridges = new Set<string>();
  if (prevActiveBridges) {
    for (const key of prevActiveBridges) {
      activeBridges.add(key);
    }
  } else {
    for (const tile of level.tiles) {
      if (tile.type === 'shadowBridge') {
        activeBridges.add(coordKey(tile.pos));
      }
    }
  }

  const litCoords = new Set<string>();
  const beams: BeamSegment[] = [];
  const visitedBeamStates = new Set<string>();

  interface RayStart {
    origin: Coord3D;
    dir: Dir;
  }

  const queue: RayStart[] = level.emitters.map((e) => ({
    origin: e.pos,
    dir: e.dir,
  }));

  while (queue.length > 0) {
    const ray = queue.shift()!;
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

      // Rule §3.3.1: Light FIRST, then check blocking/reflection
      litCoords.add(cKey);
      cells.push(cloneCoord(current));
      lastPos = current;

      // 1. Prism: light then reflect or backplate-block
      const prism = prismMap.get(cKey);
      if (prism) {
        terminatedBy = 'prism';
        const outDir = reflectPrism(prism.facing, ray.dir);
        if (outDir) {
          queue.push({ origin: cloneCoord(current), dir: outDir });
        }
        break;
      }

      // 2. Emitter or Block: light then block
      if (emitterMap.has(cKey) || blockMap.has(cKey)) {
        terminatedBy = 'block';
        break;
      }

      // 3. Static tiles at this same layer y
      const tile = tileMap.get(cKey);
      if (tile) {
        if (tile.type === 'solid' || tile.type === 'stair') {
          terminatedBy = 'block';
          break;
        }
        if (isBridgeType(tile.type) && activeBridges.has(cKey)) {
          // Real (solid) bridge blocks same-layer beam after being lit
          terminatedBy = 'block';
          break;
        }
        // Virtual bridge is transparent
      }

      // 4. Player and Goal are transparent (do not block)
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
  for (const tile of level.tiles) {
    if (!isBridgeType(tile.type)) continue;
    const aboveKey = coordKey([tile.pos[0], tile.pos[1] + 1, tile.pos[2]]);
    const isLitAbove = litCoords.has(aboveKey);
    if (tile.type === 'lightBridge' && isLitAbove) {
      nextActiveBridges.add(coordKey(tile.pos));
    } else if (tile.type === 'shadowBridge' && !isLitAbove) {
      nextActiveBridges.add(coordKey(tile.pos));
    }
  }

  return {
    tileMap,
    emitterMap,
    prismMap,
    blockMap,
    litCoords,
    activeBridges: nextActiveBridges,
    beams,
  };
}

function serializeSet(set: Set<string>): string {
  return [...set].sort().join('|');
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
 *   1. Recompute beams, litCoords, and activeBridges
 *   2. Sort blocks bottom-up (ascending y) and drop unsupported blocks along -y
 *   3. Exit when no block moved and bridge states did not change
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
  let activeHint = prevActiveBridges;

  for (let round = 0; round < maxRounds; round++) {
    const world = computeOpticsWorld(level, working, activeHint);
    const bridgeSigAfterOptics = serializeSet(world.activeBridges);
    const bridgeChangedFromHint =
      activeHint !== undefined && bridgeSigAfterOptics !== serializeSet(activeHint);

    // Sort blocks bottom-up (ascending y, deterministic tie-breaker by id)
    const sortedBlocks = [...working.blocks].sort((a, b) => {
      if (a.pos[1] !== b.pos[1]) return a.pos[1] - b.pos[1];
      return a.id.localeCompare(b.id);
    });

    let anyBlockMoved = false;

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

        // 1. Supported landing surface (solid or active bridge)
        if (isActiveSupportAt(belowPos, world)) {
          // Block wants to rest at [bx, curY, bz].
          // Forbidden if resting inside a virtual bridge's reserved volume (§3.2 footnote 1).
          const restTile = world.tileMap.get(coordKey([bx, curY, bz]));
          if (restTile && isBridgeType(restTile.type)) {
            return { ok: false, reason: 'COLLISION_OR_OCCUPIED' };
          }
          break;
        }

        // 2. Non-supporting / non-enterable obstacles: stair, emitter, prism, another block, goal, player
        const belowTile = world.tileMap.get(belowKey);
        const belowIsVirtualBridge =
          belowTile !== undefined && isBridgeType(belowTile.type) && !world.activeBridges.has(belowKey);

        if (
          (belowTile && !belowIsVirtualBridge) ||
          world.emitterMap.has(belowKey) ||
          world.prismMap.has(belowKey) ||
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
        anyBlockMoved = true;
      }
    }

    // Check if optics/bridges settle with current block positions
    const settledWorld = computeOpticsWorld(level, working, world.activeBridges);
    const settledSig = serializeSet(settledWorld.activeBridges);

    if (!anyBlockMoved && settledSig === bridgeSigAfterOptics && !bridgeChangedFromHint) {
      // Final invariant verification after convergence:
      // 1. Player must remain supported
      if (!canPlayerStandAt(level, settledWorld, working.playerPos)) {
        return { ok: false, reason: 'PLAYER_UNSUPPORTED' };
      }

      // 2. Every block must be in bounds, supported, and not occupying a reserved bridge cell
      for (const b of working.blocks) {
        if (!inBounds(b.pos, level.gridSize)) {
          return { ok: false, reason: 'OUT_OF_BOUNDS' };
        }
        const bTile = settledWorld.tileMap.get(coordKey(b.pos));
        if (bTile) {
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
