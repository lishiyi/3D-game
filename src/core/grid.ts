import type {
  BeamDir,
  BlockKind,
  Coord3D,
  DerivedWorld,
  Dir,
  GameState,
  LevelDefinition,
  LevelTile,
  PrismFacing,
  TileType,
  VerticalDir,
} from './types';

export const ALL_DIRS: readonly Dir[] = ['N', 'E', 'S', 'W'] as const;

export const ALL_BEAM_DIRS: readonly BeamDir[] = ['N', 'E', 'S', 'W', 'U', 'D'] as const;

export const DIR_VECTORS: Record<Dir, readonly [number, number, number]> = {
  N: [0, 0, -1],
  E: [1, 0, 0],
  S: [0, 0, 1],
  W: [-1, 0, 0],
};

export const BEAM_DIR_VECTORS: Record<BeamDir, readonly [number, number, number]> = {
  N: [0, 0, -1],
  E: [1, 0, 0],
  S: [0, 0, 1],
  W: [-1, 0, 0],
  U: [0, 1, 0],
  D: [0, -1, 0],
};

export const OPPOSITE_DIR: Record<Dir, Dir> = {
  N: 'S',
  E: 'W',
  S: 'N',
  W: 'E',
};

export const OPPOSITE_BEAM_DIR: Record<BeamDir, BeamDir> = {
  N: 'S',
  E: 'W',
  S: 'N',
  W: 'E',
  U: 'D',
  D: 'U',
};

export const FACING_TO_DIR: Record<PrismFacing, Dir> = {
  0: 'N',
  1: 'E',
  2: 'S',
  3: 'W',
};

export function isVerticalDir(dir: BeamDir): dir is VerticalDir {
  return dir === 'U' || dir === 'D';
}

export function coordKey(pos: Coord3D): string {
  return `${pos[0]},${pos[1]},${pos[2]}`;
}

export function parseCoordKey(key: string): Coord3D {
  const parts = key.split(',');
  return [Number(parts[0]), Number(parts[1]), Number(parts[2])];
}

export function coordEquals(a: Coord3D, b: Coord3D): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

export function cloneCoord(pos: Coord3D): Coord3D {
  return [pos[0], pos[1], pos[2]];
}

export function stepCoord(pos: Coord3D, dir: BeamDir, steps = 1): Coord3D {
  const [dx, dy, dz] = BEAM_DIR_VECTORS[dir];
  return [pos[0] + dx * steps, pos[1] + dy * steps, pos[2] + dz * steps];
}

export function inBounds(pos: Coord3D, gridSize: [number, number, number]): boolean {
  return (
    pos[0] >= 0 &&
    pos[0] < gridSize[0] &&
    pos[1] >= 0 &&
    pos[1] < gridSize[1] &&
    pos[2] >= 0 &&
    pos[2] < gridSize[2]
  );
}

export function compareCoords(a: Coord3D, b: Coord3D): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

export function isBridgeType(type: TileType): boolean {
  return type === 'lightBridge' || type === 'shadowBridge';
}

export function isPotentialSupportType(type: TileType): boolean {
  return (
    type === 'solid' ||
    type === 'lightBridge' ||
    type === 'shadowBridge' ||
    type === 'lightLift'
  );
}

/**
 * Whether `pos = (x, y, z)` is occupied by a raised lightLift pillar
 * whose base tile is at `(x, y - 1, z)` with `activeLifts.has(coordKey(base))`.
 */
export function isRaisedLiftPillarAt(
  pos: Coord3D,
  world: Pick<DerivedWorld, 'tileMap' | 'activeLifts'>,
): boolean {
  if (pos[1] <= 0) return false;
  const baseKey = coordKey([pos[0], pos[1] - 1, pos[2]]);
  const baseTile = world.tileMap.get(baseKey);
  return baseTile?.type === 'lightLift' && world.activeLifts.has(baseKey);
}

export function isActiveSupportAt(
  pos: Coord3D,
  world: Pick<DerivedWorld, 'tileMap' | 'activeBridges' | 'activeLifts'>,
): boolean {
  const key = coordKey(pos);
  const tile = world.tileMap.get(key);
  if (tile) {
    if (tile.type === 'solid') return true;
    if (isBridgeType(tile.type)) return world.activeBridges.has(key);
    if (tile.type === 'lightLift') return !world.activeLifts.has(key);
    return false;
  }
  return isRaisedLiftPillarAt(pos, world);
}

/**
 * Stair endpoints for a stair tile located at `pos` with `climbDir`:
 * - lowEntry: (x - dx, y, z - dz)
 * - highEntry: (x + dx, y + 1, z + dz)
 */
export function getStairEndpoints(pos: Coord3D, climbDir: Dir): {
  lowEntry: Coord3D;
  highEntry: Coord3D;
} {
  const [dx, , dz] = DIR_VECTORS[climbDir];
  return {
    lowEntry: [pos[0] - dx, pos[1], pos[2] - dz],
    highEntry: [pos[0] + dx, pos[1] + 1, pos[2] + dz],
  };
}

/**
 * Whether a player can legally occupy and stand stably at `pos`.
 * - Stairs provide self-support at the same cell (and never support y+1).
 * - Solid tiles, bridges (real and virtual), lightLift bases, and raised lift pillars cannot be entered.
 * - Emitters, prisms, splitters, and blocks cannot be entered.
 * - Goal cells are enterable when supported below.
 */
export function canPlayerStandAt(
  level: LevelDefinition,
  world: DerivedWorld,
  pos: Coord3D,
): boolean {
  if (!inBounds(pos, level.gridSize)) return false;
  const key = coordKey(pos);

  if (
    world.emitterMap.has(key) ||
    world.prismMap.has(key) ||
    world.splitterMap.has(key) ||
    world.verticalPrismMap.has(key) ||
    world.blockMap.has(key) ||
    isRaisedLiftPillarAt(pos, world)
  ) {
    return false;
  }

  const tile = world.tileMap.get(key);
  if (tile) {
    // Player may occupy a stair cell (self-supported); cannot enter solid, bridge, or lightLift base
    return tile.type === 'stair';
  }

  // Non-stair cell requires active support directly below at (x, y - 1, z)
  if (pos[1] <= 0) return false;
  const below: Coord3D = [pos[0], pos[1] - 1, pos[2]];
  return isActiveSupportAt(below, world);
}

/**
 * Whether a block currently at `pos` has valid support directly beneath it.
 * Blocks cannot be supported by stairs, other blocks, prisms, splitters, verticalPrisms, emitters, goal, or player.
 */
export function isBlockSupportedAt(
  world: Pick<DerivedWorld, 'tileMap' | 'activeBridges' | 'activeLifts'>,
  pos: Coord3D,
): boolean {
  if (pos[1] <= 0) return false;
  const below: Coord3D = [pos[0], pos[1] - 1, pos[2]];
  return isActiveSupportAt(below, world);
}

/**
 * Whether a block can be horizontally pushed into `target`.
 * Per §3.2:
 * - Out of bounds -> OUT_OF_BOUNDS
 * - Solid, real/virtual bridge (reserved volume), lightLift base/raised pillar, stair,
 *   emitter, prism, splitter, verticalPrism, block, goal, player -> COLLISION_OR_OCCUPIED
 */
export function checkBlockHorizontalEntry(
  level: LevelDefinition,
  state: GameState,
  world: DerivedWorld,
  target: Coord3D,
): 'ok' | 'OUT_OF_BOUNDS' | 'COLLISION_OR_OCCUPIED' {
  if (!inBounds(target, level.gridSize)) {
    return 'OUT_OF_BOUNDS';
  }
  const key = coordKey(target);
  if (world.tileMap.has(key) || isRaisedLiftPillarAt(target, world)) {
    // Any tile (solid, lightBridge, shadowBridge [real or virtual], stair, lightLift) or raised pillar blocks entry
    return 'COLLISION_OR_OCCUPIED';
  }
  if (
    world.emitterMap.has(key) ||
    world.prismMap.has(key) ||
    world.splitterMap.has(key) ||
    world.verticalPrismMap.has(key) ||
    world.blockMap.has(key) ||
    coordEquals(target, level.goal) ||
    coordEquals(target, state.playerPos)
  ) {
    return 'COLLISION_OR_OCCUPIED';
  }
  return 'ok';
}

export function buildTileMap(tiles: readonly LevelTile[]): Map<string, LevelTile> {
  const map = new Map<string, LevelTile>();
  for (const tile of tiles) {
    map.set(coordKey(tile.pos), tile);
  }
  return map;
}

/**
 * Enumerates valid movement neighbors from `pos` for the player,
 * respecting stair ±climbDir directional connectivity and no side-entry.
 */
export function getPlayerNeighbors(
  level: LevelDefinition,
  world: DerivedWorld,
  pos: Coord3D,
): Coord3D[] {
  const neighbors: Coord3D[] = [];
  const key = coordKey(pos);
  const currentTile = world.tileMap.get(key);

  // If currently standing on a stair, movement is strictly limited to its low and high endpoints
  if (currentTile && currentTile.type === 'stair' && currentTile.climbDir) {
    const { lowEntry, highEntry } = getStairEndpoints(pos, currentTile.climbDir);
    if (canPlayerStandAt(level, world, lowEntry)) {
      neighbors.push(lowEntry);
    }
    if (canPlayerStandAt(level, world, highEntry)) {
      neighbors.push(highEntry);
    }
    return neighbors;
  }

  for (const dir of ALL_DIRS) {
    // 1. Same-level horizontal step
    const sameLevel = stepCoord(pos, dir);
    if (inBounds(sameLevel, level.gridSize)) {
      const targetTile = world.tileMap.get(coordKey(sameLevel));
      if (targetTile && targetTile.type === 'stair') {
        // Entering a stair from its low end requires moving along climbDir
        if (targetTile.climbDir === dir && canPlayerStandAt(level, world, sameLevel)) {
          neighbors.push(sameLevel);
        }
      } else if (canPlayerStandAt(level, world, sameLevel)) {
        neighbors.push(sameLevel);
      }
    }

    // 2. Descending onto a stair below (entering from its high end requires moving along -climbDir)
    if (pos[1] > 0) {
      const lowerStep: Coord3D = [sameLevel[0], sameLevel[1] - 1, sameLevel[2]];
      if (inBounds(lowerStep, level.gridSize)) {
        const lowerTile = world.tileMap.get(coordKey(lowerStep));
        if (
          lowerTile &&
          lowerTile.type === 'stair' &&
          lowerTile.climbDir === OPPOSITE_DIR[dir] &&
          canPlayerStandAt(level, world, lowerStep)
        ) {
          neighbors.push(lowerStep);
        }
      }
    }
  }

  return neighbors;
}

export function getBlockKind(block: { kind?: BlockKind }): BlockKind {
  return block.kind ?? 'inkstone';
}

export function isMirrorBlockKind(kind?: BlockKind): kind is 'mirrorSlash' | 'mirrorBackslash' {
  return kind === 'mirrorSlash' || kind === 'mirrorBackslash';
}

export function cloneGameState(state: GameState): GameState {
  return {
    levelId: state.levelId,
    playerPos: cloneCoord(state.playerPos),
    prismFacings: { ...state.prismFacings },
    splitterFacings: { ...state.splitterFacings },
    verticalPrismFacings: { ...state.verticalPrismFacings },
    liftStates: { ...state.liftStates },
    blocks: state.blocks.map((b) =>
      b.kind !== undefined
        ? { id: b.id, pos: cloneCoord(b.pos), kind: b.kind }
        : { id: b.id, pos: cloneCoord(b.pos) },
    ),
    moves: state.moves,
    isWon: state.isWon,
  };
}
