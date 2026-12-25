import { applyAction, deriveWorld, initState } from './engine';
import {
  ALL_DIRS,
  canPlayerStandAt,
  cloneCoord,
  compareCoords,
  coordKey,
  OPPOSITE_DIR,
  parseCoordKey,
  stepCoord,
} from './grid';
import { computeReachable, reconstructPath, type ReachableResult } from './pathfinding';
import {
  DEFAULT_MAX_VISITED_STATES,
  type DerivedWorld,
  type GameState,
  type LevelDefinition,
  type SolutionStep,
  type SolverResult,
} from './types';

/**
 * Deterministic state hash used to reject stale async solver worker responses.
 */
export function computeStateHash(level: LevelDefinition, state: GameState): string {
  const prismPart = [...level.prisms]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((p) => String(state.prismFacings[p.id] ?? p.facing))
    .join(',');

  const splitterPart = [...(level.splitters ?? [])]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((s) => String(state.splitterFacings[s.id] ?? s.facing))
    .join(',');

  const liftPart = level.tiles
    .filter((t) => t.type === 'lightLift')
    .sort((a, b) => compareCoords(a.pos, b.pos))
    .map((t) => (state.liftStates[coordKey(t.pos)] ? '1' : '0'))
    .join('');

  const blockPart = [...state.blocks]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((b) => `${b.id}:${coordKey(b.pos)}`)
    .join(';');

  return `${state.levelId}|${state.moves}|${coordKey(state.playerPos)}|${prismPart}|${splitterPart}|${liftPart}|${blockPart}`;
}

/**
 * Connected-component canonical state key (§5.2):
 * `minCoord(R) | prismFacings | splitterFacings | liftStates | sortedBlockCoords`
 */
export function canonicalStateKey(
  level: LevelDefinition,
  state: GameState,
  reachable: Set<string>,
): string {
  let minCoord = parseCoordKey(coordKey(state.playerPos));
  let first = true;
  for (const key of reachable) {
    const coord = parseCoordKey(key);
    if (first || compareCoords(coord, minCoord) < 0) {
      minCoord = coord;
      first = false;
    }
  }

  const prismPart = [...level.prisms]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((p) => String(state.prismFacings[p.id] ?? p.facing))
    .join(',');

  const splitterPart = [...(level.splitters ?? [])]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((s) => String(state.splitterFacings[s.id] ?? s.facing))
    .join(',');

  const liftPart = level.tiles
    .filter((t) => t.type === 'lightLift')
    .sort((a, b) => compareCoords(a.pos, b.pos))
    .map((t) => (state.liftStates[coordKey(t.pos)] ? '1' : '0'))
    .join('');

  const blockPart = [...state.blocks]
    .map((b) => b.pos)
    .sort(compareCoords)
    .map(coordKey)
    .join(';');

  return `${coordKey(minCoord)}|${prismPart}|${splitterPart}|${liftPart}|${blockPart}`;
}

interface SearchNode {
  state: GameState;
  world: DerivedWorld;
  bfs: ReachableResult;
  steps: SolutionStep[];
}

/**
 * Complete three-state macro-action BFS solver (§5.2):
 * - Deduplicates via connected-component canonical key (including splitters and lifts)
 * - Expands prism & splitter rotations from EVERY reachable same-y adjacent cell (prevents cut-bridge & lift-stand misses)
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
    canonicalStateKey(level, initialState, initialBfs.reachable),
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

  while (head < queue.length) {
    const node = queue[head++]!;

    // 1. Expand L-prism rotations from EVERY reachable same-y adjacent cell
    for (const prism of level.prisms) {
      for (const dir of ALL_DIRS) {
        const standPos = stepCoord(prism.pos, dir);
        if (!node.bfs.reachable.has(coordKey(standPos))) continue;

        const res = applyAction(level, node.state, {
          type: 'rotatePrism',
          prismId: prism.id,
          standPos,
        });
        if (!res.ok) continue;

        const nextBfs = computeReachable(level, res.world, res.state.playerPos);
        const step: SolutionStep = {
          type: 'rotatePrism',
          prismId: prism.id,
          standPos: cloneCoord(standPos),
          path: res.path ?? [],
        };

        if (nextBfs.reachable.has(goalKey)) {
          const goalPath = reconstructPath(nextBfs, level.goal) ?? [cloneCoord(level.goal)];
          const steps: SolutionStep[] = [
            ...node.steps,
            step,
            {
              type: 'moveToGoal',
              target: cloneCoord(level.goal),
              path: goalPath,
            },
          ];
          return {
            status: 'solvable',
            minInteractions: node.steps.length + 1,
            steps,
            visitedStates: visitedStates + 1,
          };
        }

        const key = canonicalStateKey(level, res.state, nextBfs.reachable);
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
      }
    }

    // 2. Expand T-splitter rotations from EVERY reachable same-y adjacent cell
    for (const splitter of level.splitters ?? []) {
      for (const dir of ALL_DIRS) {
        const standPos = stepCoord(splitter.pos, dir);
        if (!node.bfs.reachable.has(coordKey(standPos))) continue;

        const res = applyAction(level, node.state, {
          type: 'rotateSplitter',
          splitterId: splitter.id,
          standPos,
        });
        if (!res.ok) continue;

        const nextBfs = computeReachable(level, res.world, res.state.playerPos);
        const step: SolutionStep = {
          type: 'rotateSplitter',
          splitterId: splitter.id,
          standPos: cloneCoord(standPos),
          path: res.path ?? [],
        };

        if (nextBfs.reachable.has(goalKey)) {
          const goalPath = reconstructPath(nextBfs, level.goal) ?? [cloneCoord(level.goal)];
          const steps: SolutionStep[] = [
            ...node.steps,
            step,
            {
              type: 'moveToGoal',
              target: cloneCoord(level.goal),
              path: goalPath,
            },
          ];
          return {
            status: 'solvable',
            minInteractions: node.steps.length + 1,
            steps,
            visitedStates: visitedStates + 1,
          };
        }

        const key = canonicalStateKey(level, res.state, nextBfs.reachable);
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
      }
    }

    // 3. Expand block pushes across all blocks and all 4 directions
    for (const block of node.state.blocks) {
      for (const dir of ALL_DIRS) {
        const standPos = stepCoord(block.pos, OPPOSITE_DIR[dir]);
        if (!node.bfs.reachable.has(coordKey(standPos))) continue;

        const res = applyAction(level, node.state, {
          type: 'pushBlock',
          blockId: block.id,
          dir,
        });
        if (!res.ok) continue;

        const nextBfs = computeReachable(level, res.world, res.state.playerPos);
        const step: SolutionStep = {
          type: 'pushBlock',
          blockId: block.id,
          dir,
          standPos: cloneCoord(standPos),
          path: res.path ?? [],
        };

        if (nextBfs.reachable.has(goalKey)) {
          const goalPath = reconstructPath(nextBfs, level.goal) ?? [cloneCoord(level.goal)];
          const steps: SolutionStep[] = [
            ...node.steps,
            step,
            {
              type: 'moveToGoal',
              target: cloneCoord(level.goal),
              path: goalPath,
            },
          ];
          return {
            status: 'solvable',
            minInteractions: node.steps.length + 1,
            steps,
            visitedStates: visitedStates + 1,
          };
        }

        const key = canonicalStateKey(level, res.state, nextBfs.reachable);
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
