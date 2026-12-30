import {
  ALL_DIRS,
  buildTileMap,
  canPlayerStandAt,
  checkBlockHorizontalEntry,
  cloneCoord,
  cloneGameState,
  coordEquals,
  coordKey,
  getStairEndpoints,
  inBounds,
  isBlockSupportedAt,
  isBridgeType,
  isPotentialSupportType,
  OPPOSITE_DIR,
  stepCoord,
} from './grid';
import { computeOpticsWorld, resolveFixedPoint, rotatePrismFacing } from './optics';
import {
  computeReachable,
  getReachablePrismStandPositions,
  reconstructPath,
} from './pathfinding';
import {
  TWO_STAR_MARGIN,
  type Action,
  type ApplyActionResult,
  type Coord3D,
  type DerivedWorld,
  type GameState,
  type LevelDefinition,
  type PrismFacing,
  type StarRating,
  type ValidationResult,
} from './types';

function buildRawInitialState(level: LevelDefinition): GameState {
  const prismFacings: Record<string, PrismFacing> = {};
  for (const prism of level.prisms) {
    prismFacings[prism.id] = prism.facing;
  }

  const splitterFacings: Record<string, PrismFacing> = {};
  for (const splitter of level.splitters ?? []) {
    splitterFacings[splitter.id] = splitter.facing;
  }

  const verticalPrismFacings: Record<string, PrismFacing> = {};
  for (const vp of level.verticalPrisms ?? []) {
    verticalPrismFacings[vp.id] = vp.facing;
  }

  const liftStates: Record<string, boolean> = {};
  for (const tile of level.tiles) {
    if (tile.type === 'lightLift') {
      liftStates[coordKey(tile.pos)] = false;
    }
  }

  return {
    levelId: level.id,
    playerPos: cloneCoord(level.playerStart),
    prismFacings,
    splitterFacings,
    verticalPrismFacings,
    liftStates,
    blocks: level.blocks.map((b) =>
      b.kind !== undefined
        ? { id: b.id, pos: cloneCoord(b.pos), kind: b.kind }
        : { id: b.id, pos: cloneCoord(b.pos) },
    ),
    moves: 0,
    isWon: coordEquals(level.playerStart, level.goal),
  };
}

export function initState(level: LevelDefinition): GameState {
  const raw = buildRawInitialState(level);
  const resolved = resolveFixedPoint(level, raw);
  return resolved.ok ? resolved.state : raw;
}

/**
 * Computes the settled DerivedWorld (beams, litCoords, activeBridges, activeLifts) for `state`.
 */
export function deriveWorld(level: LevelDefinition, state: GameState): DerivedWorld {
  let world = computeOpticsWorld(level, state);
  let prevSig = [...world.activeBridges].sort().join('|');

  for (let i = 0; i < 4; i++) {
    const next = computeOpticsWorld(level, state, world.activeBridges);
    const nextSig = [...next.activeBridges].sort().join('|');
    world = next;
    if (nextSig === prevSig) break;
    prevSig = nextSig;
  }

  return world;
}

/**
 * Applies a player action (move, rotatePrism, rotateSplitter, rotateVerticalPrism, or pushBlock) to `state`.
 * - Move costs 0 moves and does not alter optics.
 * - RotatePrism, RotateSplitter, RotateVerticalPrism, and PushBlock increment `moves` by 1 and execute the full
 *   16-round fixed-point resolution loop with atomic rollback on any failure.
 * - PushBlock enforces the Stay rule: player stays at `blockPos - dir`.
 */
export function applyAction(
  level: LevelDefinition,
  state: GameState,
  action: Action,
  precomputed?: { world: DerivedWorld; bfs?: ReturnType<typeof computeReachable> },
): ApplyActionResult {
  const currentWorld = precomputed?.world ?? deriveWorld(level, state);

  if (action.type === 'move') {
    const bfs = precomputed?.bfs ?? computeReachable(level, currentWorld, state.playerPos);
    const path = reconstructPath(bfs, action.target);
    if (!path) {
      return { ok: false, state, world: currentWorld, reason: 'UNREACHABLE' };
    }
    const nextState = cloneGameState(state);
    nextState.playerPos = cloneCoord(action.target);
    nextState.isWon = coordEquals(nextState.playerPos, level.goal);
    return { ok: true, state: nextState, world: currentWorld, path };
  }

  if (
    action.type === 'rotatePrism' ||
    action.type === 'rotateSplitter' ||
    action.type === 'rotateVerticalPrism'
  ) {
    const target =
      action.type === 'rotatePrism'
        ? level.prisms.find((p) => p.id === action.prismId)
        : action.type === 'rotateSplitter'
          ? (level.splitters ?? []).find((s) => s.id === action.splitterId)
          : (level.verticalPrisms ?? []).find((v) => v.id === action.verticalPrismId);
    if (!target) {
      return { ok: false, state, world: currentWorld, reason: 'INVALID_ACTION' };
    }

    const bfs = precomputed?.bfs ?? computeReachable(level, currentWorld, state.playerPos);
    let standPos: Coord3D | undefined = action.standPos;

    if (standPos) {
      const isAdjacentSameY = ALL_DIRS.some((dir) =>
        coordEquals(stepCoord(target.pos, dir), standPos!),
      );
      if (!isAdjacentSameY || !bfs.reachable.has(coordKey(standPos))) {
        return { ok: false, state, world: currentWorld, reason: 'UNREACHABLE' };
      }
    } else {
      const candidates = getReachablePrismStandPositions(bfs, target.pos);
      if (candidates.length === 0) {
        return { ok: false, state, world: currentWorld, reason: 'UNREACHABLE' };
      }
      standPos = candidates[0];
    }

    const path = reconstructPath(bfs, standPos!) ?? [cloneCoord(standPos!)];
    const draft = cloneGameState(state);
    draft.playerPos = cloneCoord(standPos!);
    const facings =
      action.type === 'rotatePrism'
        ? draft.prismFacings
        : action.type === 'rotateSplitter'
          ? draft.splitterFacings
          : draft.verticalPrismFacings;
    facings[target.id] = rotatePrismFacing(facings[target.id] ?? target.facing);
    draft.moves += 1;

    const resolved = resolveFixedPoint(level, draft, currentWorld.activeBridges);
    if (!resolved.ok) {
      return { ok: false, state, world: currentWorld, reason: resolved.reason };
    }

    return { ok: true, state: resolved.state, world: resolved.world, path };
  }

  if (action.type === 'pushBlock') {
    const blockIdx = state.blocks.findIndex((b) => b.id === action.blockId);
    if (blockIdx === -1) {
      return { ok: false, state, world: currentWorld, reason: 'INVALID_ACTION' };
    }

    const block = state.blocks[blockIdx]!;
    const standPos = stepCoord(block.pos, OPPOSITE_DIR[action.dir]);
    const bfs = precomputed?.bfs ?? computeReachable(level, currentWorld, state.playerPos);
    const path = reconstructPath(bfs, standPos);
    if (!path) {
      return { ok: false, state, world: currentWorld, reason: 'UNREACHABLE' };
    }

    const targetPos = stepCoord(block.pos, action.dir);
    const playerAtStandState: GameState = {
      ...state,
      playerPos: standPos,
    };
    const entryCheck = checkBlockHorizontalEntry(
      level,
      playerAtStandState,
      currentWorld,
      targetPos,
    );
    if (entryCheck !== 'ok') {
      return { ok: false, state, world: currentWorld, reason: entryCheck };
    }

    // Stay rule: player remains at `standPos`, block moves to `targetPos`
    const draft = cloneGameState(state);
    draft.playerPos = cloneCoord(standPos);
    draft.blocks[blockIdx] =
      block.kind !== undefined
        ? { id: block.id, pos: cloneCoord(targetPos), kind: block.kind }
        : { id: block.id, pos: cloneCoord(targetPos) };
    draft.moves += 1;

    const resolved = resolveFixedPoint(level, draft, currentWorld.activeBridges);
    if (!resolved.ok) {
      return { ok: false, state, world: currentWorld, reason: resolved.reason };
    }

    return { ok: true, state: resolved.state, world: resolved.world, path };
  }

  return { ok: false, state, world: currentWorld, reason: 'INVALID_ACTION' };
}

/**
 * Validates static level invariants strictly per plan.md §3.1, §3.2, and §4.1.
 */
export function validateLevel(level: LevelDefinition): ValidationResult {
  const errors: string[] = [];

  const [gx, gy, gz] = level.gridSize;
  if (
    !Number.isInteger(gx) ||
    !Number.isInteger(gy) ||
    !Number.isInteger(gz) ||
    gx <= 0 ||
    gy <= 0 ||
    gz <= 0
  ) {
    errors.push(`Invalid gridSize: [${level.gridSize.join(', ')}]`);
    return { valid: false, errors };
  }

  if (level.expectedMinMoves < 0) {
    errors.push('expectedMinMoves must be >= 0');
  }
  if (level.parMoves < level.expectedMinMoves) {
    errors.push(`parMoves (${level.parMoves}) must be >= expectedMinMoves (${level.expectedMinMoves})`);
  }

  const tileMap = buildTileMap([]);
  for (const tile of level.tiles) {
    if (!inBounds(tile.pos, level.gridSize)) {
      errors.push(`Tile ${tile.type} at (${tile.pos.join(',')}) is out of bounds`);
      continue;
    }
    const key = coordKey(tile.pos);
    if (tileMap.has(key)) {
      errors.push(`Duplicate tile at (${tile.pos.join(',')})`);
    } else {
      tileMap.set(key, tile);
    }
    if (tile.type === 'stair' && !tile.climbDir) {
      errors.push(`Stair at (${tile.pos.join(',')}) is missing climbDir`);
    }
  }

  const entityOccupancy = new Map<string, string>();
  const staticOrganOccupancy = new Map<string, string>();
  const registerEntity = (
    label: string,
    pos: Coord3D,
    allowStair = false,
    isStaticOrgan = true,
  ) => {
    if (!inBounds(pos, level.gridSize)) {
      errors.push(`${label} at (${pos.join(',')}) is out of bounds`);
      return;
    }
    const key = coordKey(pos);
    const tile = tileMap.get(key);
    if (tile) {
      if (tile.type === 'stair' && allowStair) {
        // Allowed for playerStart only
      } else {
        errors.push(`${label} at (${pos.join(',')}) overlaps tile ${tile.type}`);
      }
    }
    const existing = entityOccupancy.get(key);
    if (existing) {
      // Player and goal overlap is allowed only if intentionally starting at goal, otherwise reject entity overlap
      if (!(label === 'playerStart' && existing === 'goal') && !(label === 'goal' && existing === 'playerStart')) {
        errors.push(`${label} at (${pos.join(',')}) overlaps ${existing}`);
      }
    } else {
      entityOccupancy.set(key, label);
    }
    if (isStaticOrgan && !staticOrganOccupancy.has(key)) {
      staticOrganOccupancy.set(key, label);
    }
  };

  const requireSolidBelow = (label: string, pos: Coord3D) => {
    if (pos[1] <= 0) {
      errors.push(`${label} at (${pos.join(',')}) requires permanent solid support below`);
      return;
    }
    const belowTile = tileMap.get(coordKey([pos[0], pos[1] - 1, pos[2]]));
    if (!belowTile || belowTile.type !== 'solid') {
      errors.push(`${label} at (${pos.join(',')}) must sit directly above a permanent solid tile`);
    }
  };

  // Validate emitters
  const emitterIds = new Set<string>();
  for (const emitter of level.emitters) {
    if (emitterIds.has(emitter.id)) errors.push(`Duplicate emitter id "${emitter.id}"`);
    emitterIds.add(emitter.id);
    registerEntity(`emitter:${emitter.id}`, emitter.pos);
    requireSolidBelow(`emitter:${emitter.id}`, emitter.pos);
  }

  // Validate prisms
  const prismIds = new Set<string>();
  for (const prism of level.prisms) {
    if (prismIds.has(prism.id)) errors.push(`Duplicate prism id "${prism.id}"`);
    prismIds.add(prism.id);
    if (![0, 1, 2, 3].includes(prism.facing)) {
      errors.push(`Prism "${prism.id}" has invalid facing ${String(prism.facing)}`);
    }
    registerEntity(`prism:${prism.id}`, prism.pos);
    requireSolidBelow(`prism:${prism.id}`, prism.pos);
  }

  // Validate splitters
  const splitterIds = new Set<string>();
  for (const splitter of level.splitters ?? []) {
    if (splitterIds.has(splitter.id)) errors.push(`Duplicate splitter id "${splitter.id}"`);
    splitterIds.add(splitter.id);
    if (![0, 1, 2, 3].includes(splitter.facing)) {
      errors.push(`Splitter "${splitter.id}" has invalid facing ${String(splitter.facing)}`);
    }
    registerEntity(`splitter:${splitter.id}`, splitter.pos);
    requireSolidBelow(`splitter:${splitter.id}`, splitter.pos);
  }

  // Validate verticalPrisms
  const verticalPrismIds = new Set<string>();
  for (const vp of level.verticalPrisms ?? []) {
    if (verticalPrismIds.has(vp.id)) errors.push(`Duplicate verticalPrism id "${vp.id}"`);
    verticalPrismIds.add(vp.id);
    if (![0, 1, 2, 3].includes(vp.facing)) {
      errors.push(`VerticalPrism "${vp.id}" has invalid facing ${String(vp.facing)}`);
    }
    if (vp.tilt !== 'up' && vp.tilt !== 'down') {
      errors.push(`VerticalPrism "${vp.id}" has invalid tilt "${String(vp.tilt)}"`);
    }
    registerEntity(`verticalPrism:${vp.id}`, vp.pos);
    if (vp.tilt === 'up') {
      requireSolidBelow(`verticalPrism:${vp.id}`, vp.pos);
    } else if (vp.tilt === 'down') {
      if (vp.pos[1] < 2) {
        errors.push(`VerticalPrism "${vp.id}" (down) at (${vp.pos.join(',')}) requires y >= 2`);
      } else {
        const belowTile = tileMap.get(coordKey([vp.pos[0], vp.pos[1] - 1, vp.pos[2]]));
        if (belowTile && (belowTile.type === 'solid' || belowTile.type === 'stair')) {
          errors.push(
            `VerticalPrism "${vp.id}" (down) at (${vp.pos.join(',')}) cannot sit above ${belowTile.type}`,
          );
        }
      }
    }
  }

  // Validate blocks
  const blockIds = new Set<string>();
  for (const block of level.blocks) {
    if (blockIds.has(block.id)) errors.push(`Duplicate block id "${block.id}"`);
    blockIds.add(block.id);
    if (
      block.kind !== undefined &&
      block.kind !== 'inkstone' &&
      block.kind !== 'mirrorSlash' &&
      block.kind !== 'mirrorBackslash'
    ) {
      errors.push(`Block "${block.id}" has invalid kind "${String(block.kind)}"`);
    }
    registerEntity(`block:${block.id}`, block.pos, false, false);
  }

  // Validate goal & playerStart
  registerEntity('goal', level.goal, false, true);
  requireSolidBelow('goal', level.goal);
  registerEntity('playerStart', level.playerStart, true, false);

  // Track decorations by coord for overlap and lightLift clearance checks
  const decorationMap = new Map<string, string>();
  if (level.decorations) {
    for (const dec of level.decorations) {
      if (!inBounds(dec.pos, level.gridSize)) {
        errors.push(`Decoration ${dec.kind} at (${dec.pos.join(',')}) is out of bounds`);
        continue;
      }
      const key = coordKey(dec.pos);
      if (tileMap.has(key)) {
        errors.push(`Decoration ${dec.kind} at (${dec.pos.join(',')}) overlaps tile`);
      }
      if (entityOccupancy.has(key)) {
        errors.push(`Decoration ${dec.kind} at (${dec.pos.join(',')}) overlaps ${entityOccupancy.get(key)}`);
      }
      decorationMap.set(key, `decoration:${dec.kind}`);
    }
  }

  // Validate lightLift clearance (§3.2 footnote 3):
  // - y + 2 < gridSize[1]
  // - (x, y + 1, z) and (x, y + 2, z) must NOT contain static tiles, emitter, prism, splitter, goal, or decorations
  //   (initial playerStart / block allowed at (x, y + 1, z))
  for (const tile of level.tiles) {
    if (tile.type !== 'lightLift') continue;
    const [lx, ly, lz] = tile.pos;
    if (ly + 2 >= gy) {
      errors.push(
        `lightLift at (${tile.pos.join(',')}) requires y + 2 < gridSize[1] (${gy})`,
      );
      continue;
    }

    for (const offsetY of [1, 2] as const) {
      const abovePos: Coord3D = [lx, ly + offsetY, lz];
      const aboveKey = coordKey(abovePos);
      const aboveTile = tileMap.get(aboveKey);
      if (aboveTile) {
        errors.push(
          `lightLift at (${tile.pos.join(',')}) clearance cell (${abovePos.join(',')}) cannot contain tile ${aboveTile.type}`,
        );
      }
      const staticOrgan = staticOrganOccupancy.get(aboveKey);
      if (staticOrgan) {
        errors.push(
          `lightLift at (${tile.pos.join(',')}) clearance cell (${abovePos.join(',')}) cannot contain ${staticOrgan}`,
        );
      }
      const decLabel = decorationMap.get(aboveKey);
      if (decLabel) {
        errors.push(
          `lightLift at (${tile.pos.join(',')}) clearance cell (${abovePos.join(',')}) cannot contain ${decLabel}`,
        );
      }
    }
  }

  // Validate stairs (§3.1):
  // - Base below stair must be permanent solid
  // - Low and high entries must be in bounds, must NOT be stairs (no direct chaining),
  //   must NOT contain solid/bridge/lightLift tiles, and must sit directly above a potential support
  //   tile (solid / lightBridge / shadowBridge / lightLift).
  for (const tile of level.tiles) {
    if (tile.type !== 'stair' || !tile.climbDir) continue;
    requireSolidBelow(`stair(${tile.pos.join(',')})`, tile.pos);

    const { lowEntry, highEntry } = getStairEndpoints(tile.pos, tile.climbDir);

    const validateEndpoint = (kind: 'low' | 'high', entryPos: Coord3D) => {
      if (!inBounds(entryPos, level.gridSize)) {
        errors.push(`Stair at (${tile.pos.join(',')}) ${kind} entry (${entryPos.join(',')}) is out of bounds`);
        return;
      }
      const entryTile = tileMap.get(coordKey(entryPos));
      if (entryTile) {
        if (entryTile.type === 'stair') {
          errors.push(
            `Stair at (${tile.pos.join(',')}) directly connects to another stair at (${entryPos.join(',')})`,
          );
        } else {
          errors.push(
            `Stair at (${tile.pos.join(',')}) ${kind} entry (${entryPos.join(',')}) is blocked by tile ${entryTile.type}`,
          );
        }
      }
      if (entryPos[1] <= 0) {
        errors.push(`Stair at (${tile.pos.join(',')}) ${kind} entry (${entryPos.join(',')}) has no terrain below`);
        return;
      }
      const belowEntryPos: Coord3D = [entryPos[0], entryPos[1] - 1, entryPos[2]];
      const belowEntryTile = tileMap.get(coordKey(belowEntryPos));
      const below2EntryTile =
        entryPos[1] >= 2
          ? tileMap.get(coordKey([entryPos[0], entryPos[1] - 2, entryPos[2]]))
          : undefined;
      const hasPotentialSupport =
        (belowEntryTile !== undefined && isPotentialSupportType(belowEntryTile.type)) ||
        below2EntryTile?.type === 'lightLift';
      if (!hasPotentialSupport) {
        errors.push(
          `Stair at (${tile.pos.join(',')}) ${kind} entry (${entryPos.join(',')}) requires solid/lightBridge/shadowBridge/lightLift below at (${belowEntryPos.join(',')})`,
        );
      }
    };

    validateEndpoint('low', lowEntry);
    validateEndpoint('high', highEntry);
  }

  // Validate initial runtime settlement & support for playerStart and blocks
  if (errors.length === 0) {
    const rawInitial = buildRawInitialState(level);
    const resolved = resolveFixedPoint(level, rawInitial);
    if (!resolved.ok) {
      errors.push(`Initial state failed to settle: ${resolved.reason}`);
    } else {
      const { state: initial, world } = resolved;
      if (!canPlayerStandAt(level, world, initial.playerPos)) {
        errors.push(`playerStart at (${initial.playerPos.join(',')}) has no active support in initial state`);
      }

      for (const block of initial.blocks) {
        const tileAtBlock = world.tileMap.get(coordKey(block.pos));
        if (tileAtBlock && isBridgeType(tileAtBlock.type)) {
          errors.push(`Block "${block.id}" cannot start inside bridge cell (${block.pos.join(',')})`);
        } else if (!isBlockSupportedAt(world, block.pos)) {
          errors.push(`Block "${block.id}" at (${block.pos.join(',')}) has no active support in initial state`);
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Star rating rule (§3.4.4):
 * - 3 stars: moves <= parMoves
 * - 2 stars: moves <= parMoves + 2
 * - 1 star:  moves > parMoves + 2 (minimum 1 star upon completion)
 */
export function calcStars(moves: number, parMoves: number): StarRating {
  if (moves <= parMoves) return 3;
  if (moves <= parMoves + TWO_STAR_MARGIN) return 2;
  return 1;
}
