import { applyAction, deriveWorld, initState } from './engine';
import {
  ALL_DIRS,
  canPlayerStandAt,
  cloneCoord,
  compareCoords,
  coordKey,
  getBlockKind,
  OPPOSITE_DIR,
  parseCoordKey,
  stepCoord,
} from './grid';
import { computeReachable, reconstructPath, type ReachableResult } from './pathfinding';
import {
  DEFAULT_MAX_VISITED_STATES,
  type Coord3D,
  type DerivedWorld,
  type GameState,
  type LevelDefinition,
  type SolutionStep,
  type SolverResult,
} from './types';

interface StaticLevelOrder {
  prismIds: string[];
  prismDefaults: Map<string, number>;
  splitterIds: string[];
  splitterDefaults: Map<string, number>;
  verticalPrismIds: string[];
  verticalPrismDefaults: Map<string, number>;
  liftKeys: string[];
}

const staticLevelOrderCache = new WeakMap<LevelDefinition, StaticLevelOrder>();

function getStaticLevelOrder(level: LevelDefinition): StaticLevelOrder {
  const cached = staticLevelOrderCache.get(level);
  if (cached) return cached;

  const sortedPrisms = [...level.prisms].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const sortedSplitters = [...(level.splitters ?? [])].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const sortedVerticalPrisms = [...(level.verticalPrisms ?? [])].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const liftKeys = level.tiles
    .filter((t) => t.type === 'lightLift')
    .sort((a, b) => compareCoords(a.pos, b.pos))
    .map((t) => coordKey(t.pos));

  const order: StaticLevelOrder = {
    prismIds: sortedPrisms.map((p) => p.id),
    prismDefaults: new Map(sortedPrisms.map((p) => [p.id, p.facing])),
    splitterIds: sortedSplitters.map((s) => s.id),
    splitterDefaults: new Map(sortedSplitters.map((s) => [s.id, s.facing])),
    verticalPrismIds: sortedVerticalPrisms.map((v) => v.id),
    verticalPrismDefaults: new Map(sortedVerticalPrisms.map((v) => [v.id, v.facing])),
    liftKeys,
  };
  staticLevelOrderCache.set(level, order);
  return order;
}

/**
 * Deterministic state hash used to reject stale async solver worker responses.
 */
export function computeStateHash(level: LevelDefinition, state: GameState): string {
  const order = getStaticLevelOrder(level);
  const prismPart = order.prismIds
    .map((id) => String(state.prismFacings[id] ?? order.prismDefaults.get(id)!))
    .join(',');
  const splitterPart = order.splitterIds
    .map((id) => String(state.splitterFacings[id] ?? order.splitterDefaults.get(id)!))
    .join(',');
  const verticalPrismPart = order.verticalPrismIds
    .map((id) => String(state.verticalPrismFacings[id] ?? order.verticalPrismDefaults.get(id)!))
    .join(',');
  const liftPart = order.liftKeys.map((k) => (state.liftStates[k] ? '1' : '0')).join('');

  const blockPart = [...state.blocks]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((b) => `${b.id}:${getBlockKind(b)}:${coordKey(b.pos)}`)
    .join(';');

  return `${state.levelId}|${state.moves}|${coordKey(state.playerPos)}|${prismPart}|${splitterPart}|${verticalPrismPart}|${liftPart}|${blockPart}`;
}

/**
 * Connected-component canonical state key (§5.2):
 * `minCoord(R) | prismFacings | splitterFacings | verticalPrismFacings | liftStates | sortedKindAndBlockCoords`
 */
export function canonicalStateKey(
  level: LevelDefinition,
  state: GameState,
  reachable: Set<string>,
  reachableCoords?: Map<string, Coord3D>,
): string {
  let minCoord = state.playerPos;
  let first = true;
  if (reachableCoords) {
    for (const coord of reachableCoords.values()) {
      if (first || compareCoords(coord, minCoord) < 0) {
        minCoord = coord;
        first = false;
      }
    }
  } else {
    for (const key of reachable) {
      const coord = parseCoordKey(key);
      if (first || compareCoords(coord, minCoord) < 0) {
        minCoord = coord;
        first = false;
      }
    }
  }

  const order = getStaticLevelOrder(level);
  const prismPart = order.prismIds
    .map((id) => String(state.prismFacings[id] ?? order.prismDefaults.get(id)!))
    .join(',');
  const splitterPart = order.splitterIds
    .map((id) => String(state.splitterFacings[id] ?? order.splitterDefaults.get(id)!))
    .join(',');
  const verticalPrismPart = order.verticalPrismIds
    .map((id) => String(state.verticalPrismFacings[id] ?? order.verticalPrismDefaults.get(id)!))
    .join(',');
  const liftPart = order.liftKeys.map((k) => (state.liftStates[k] ? '1' : '0')).join('');

  const blockPart = [...state.blocks]
    .sort((a, b) => {
      const ka = a.kind ?? 'inkstone';
      const kb = b.kind ?? 'inkstone';
      if (ka !== kb) return ka < kb ? -1 : 1;
      return compareCoords(a.pos, b.pos);
    })
    .map((b) => `${b.kind === 'mirrorSlash' ? '/' : b.kind === 'mirrorBackslash' ? '\\' : 'i'}:${coordKey(b.pos)}`)
    .join(';');

  return `${coordKey(minCoord)}|${prismPart}|${splitterPart}|${verticalPrismPart}|${liftPart}|${blockPart}`;
}

interface SearchNode {
  state: GameState;
  world: DerivedWorld;
  bfs: ReachableResult;
  steps: SolutionStep[];
}

/**
 * Complete three-state macro-action BFS solver (§5.2):
 * - Deduplicates via connected-component canonical key (including splitters, verticalPrisms, and lifts)
 * - Expands prism, splitter & verticalPrism rotations from EVERY reachable same-y adjacent cell
 * - Appends final `{ type: 'moveToGoal', target, path }` step upon reaching goal so replaying closes `isWon === true`
 * - Returns `'solvable' | 'unsolvable' | 'unknown'` (hitting `maxVisitedStates` returns `'unknown'`)
 */
export function solveFromState(
  level: LevelDefinition,
  initialState: GameState,
  maxVisitedStates = DEFAULT_MAX_VISITED_STATES,
): SolverResult {
  const initialWorld = deriveWorld(level, initialState);
  if (!canPlayerStandAt(level, initialWorld, initialState.playerPos)) {
    return { status: 'unsolvable', visitedStates: 0 };
  }

  const goalKey = coordKey(level.goal);
  const initialBfs = computeReachable(level, initialWorld, initialState.playerPos);
  let visitedStates = 1;

  if (initialBfs.reachable.has(goalKey)) {
    const goalPath = reconstructPath(initialBfs, level.goal) ?? [cloneCoord(level.goal)];
    return {
      status: 'solvable',
      minInteractions: 0,
      steps: [
        {
          type: 'moveToGoal',
          target: cloneCoord(level.goal),
          path: goalPath,
        },
      ],
      visitedStates,
    };
  }

  if (visitedStates >= maxVisitedStates) {
    return { status: 'unknown', visitedStates };
  }

  const visited = new Set<string>([
    canonicalStateKey(level, initialState, initialBfs.reachable, initialBfs.coords),
  ]);

  const queue: SearchNode[] = [
    {
      state: initialState,
      world: initialWorld,
      bfs: initialBfs,
      steps: [],
    },
  ];
  let head = 0;

  const tryTransition = (
    node: SearchNode,
    action: Parameters<typeof applyAction>[2],
    buildStep: (path: Coord3D[]) => SolutionStep,
  ): SolverResult | null => {
    const res = applyAction(level, node.state, action, { world: node.world, bfs: node.bfs });
    if (!res.ok) return null;

    const nextBfs = computeReachable(level, res.world, res.state.playerPos);
    const step = buildStep(res.path ?? []);

    if (nextBfs.reachable.has(goalKey)) {
      const goalPath = reconstructPath(nextBfs, level.goal) ?? [cloneCoord(level.goal)];
      return {
        status: 'solvable',
        minInteractions: node.steps.length + 1,
        steps: [
          ...node.steps,
          step,
          { type: 'moveToGoal', target: cloneCoord(level.goal), path: goalPath },
        ],
        visitedStates: visitedStates + 1,
      };
    }

    const key = canonicalStateKey(level, res.state, nextBfs.reachable, nextBfs.coords);
    if (!visited.has(key)) {
      visited.add(key);
      visitedStates += 1;
      if (visitedStates >= maxVisitedStates) {
        return { status: 'unknown', visitedStates };
      }
      queue.push({
        state: res.state,
        world: res.world,
        bfs: nextBfs,
        steps: [...node.steps, step],
      });
    }
    return null;
  };

  while (head < queue.length) {
    const node = queue[head++]!;

    // 1. Expand L-prism rotations from EVERY reachable same-y adjacent cell
    for (const prism of level.prisms) {
      for (const dir of ALL_DIRS) {
        const standPos = stepCoord(prism.pos, dir);
        if (!node.bfs.reachable.has(coordKey(standPos))) continue;
        const done = tryTransition(
          node,
          { type: 'rotatePrism', prismId: prism.id, standPos },
          (path) => ({ type: 'rotatePrism', prismId: prism.id, standPos: cloneCoord(standPos), path }),
        );
        if (done) return done;
      }
    }

    // 2. Expand T-splitter rotations from EVERY reachable same-y adjacent cell
    for (const splitter of level.splitters ?? []) {
      for (const dir of ALL_DIRS) {
        const standPos = stepCoord(splitter.pos, dir);
        if (!node.bfs.reachable.has(coordKey(standPos))) continue;
        const done = tryTransition(
          node,
          { type: 'rotateSplitter', splitterId: splitter.id, standPos },
          (path) => ({ type: 'rotateSplitter', splitterId: splitter.id, standPos: cloneCoord(standPos), path }),
        );
        if (done) return done;
      }
    }

    // 2b. Expand VerticalPrism rotations from EVERY reachable same-y adjacent cell
    for (const vPrism of level.verticalPrisms ?? []) {
      for (const dir of ALL_DIRS) {
        const standPos = stepCoord(vPrism.pos, dir);
        if (!node.bfs.reachable.has(coordKey(standPos))) continue;
        const done = tryTransition(
          node,
          { type: 'rotateVerticalPrism', verticalPrismId: vPrism.id, standPos },
          (path) => ({
            type: 'rotateVerticalPrism',
            verticalPrismId: vPrism.id,
            standPos: cloneCoord(standPos),
            path,
          }),
        );
        if (done) return done;
      }
    }

    // 3. Expand block pushes across all blocks and all 4 directions
    for (const block of node.state.blocks) {
      for (const dir of ALL_DIRS) {
        const standPos = stepCoord(block.pos, OPPOSITE_DIR[dir]);
        if (!node.bfs.reachable.has(coordKey(standPos))) continue;
        const done = tryTransition(
          node,
          { type: 'pushBlock', blockId: block.id, dir },
          (path) => ({
            type: 'pushBlock',
            blockId: block.id,
            dir,
            standPos: cloneCoord(standPos),
            path,
          }),
        );
        if (done) return done;
      }
    }
  }

  return { status: 'unsolvable', visitedStates };
}

export function solveLevel(
  level: LevelDefinition,
  maxVisitedStates = DEFAULT_MAX_VISITED_STATES,
): SolverResult {
  return solveFromState(level, initState(level), maxVisitedStates);
}

/**
 * Replays a sequence of SolutionSteps from an initial state and returns the final state.
 * Useful for test verification that a solution closes `isWon === true`.
 */
export function replaySolution(
  level: LevelDefinition,
  startState: GameState,
  steps: readonly SolutionStep[],
): { ok: true; finalState: GameState } | { ok: false; failedStepIndex: number; reason: string } {
  let state = startState;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    if (step.type === 'rotatePrism') {
      const res = applyAction(level, state, {
        type: 'rotatePrism',
        prismId: step.prismId,
        standPos: step.standPos,
      });
      if (!res.ok) return { ok: false, failedStepIndex: i, reason: res.reason };
      state = res.state;
    } else if (step.type === 'rotateSplitter') {
      const res = applyAction(level, state, {
        type: 'rotateSplitter',
        splitterId: step.splitterId,
        standPos: step.standPos,
      });
      if (!res.ok) return { ok: false, failedStepIndex: i, reason: res.reason };
      state = res.state;
    } else if (step.type === 'rotateVerticalPrism') {
      const res = applyAction(level, state, {
        type: 'rotateVerticalPrism',
        verticalPrismId: step.verticalPrismId,
        standPos: step.standPos,
      });
      if (!res.ok) return { ok: false, failedStepIndex: i, reason: res.reason };
      state = res.state;
    } else if (step.type === 'pushBlock') {
      const res = applyAction(level, state, {
        type: 'pushBlock',
        blockId: step.blockId,
        dir: step.dir,
      });
      if (!res.ok) return { ok: false, failedStepIndex: i, reason: res.reason };
      state = res.state;
    } else if (step.type === 'moveToGoal') {
      const res = applyAction(level, state, {
        type: 'move',
        target: step.target,
      });
      if (!res.ok) return { ok: false, failedStepIndex: i, reason: res.reason };
      state = res.state;
    }
  }
  return { ok: true, finalState: state };
}
