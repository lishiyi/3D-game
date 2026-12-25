import {
  ALL_DIRS,
  cloneCoord,
  coordKey,
  getPlayerNeighbors,
  OPPOSITE_DIR,
  stepCoord,
} from './grid';
import type { Coord3D, DerivedWorld, Dir, LevelDefinition } from './types';

export interface ReachableResult {
  reachable: Set<string>;
  parents: Map<string, string | null>;
  coords: Map<string, Coord3D>;
  distances: Map<string, number>;
}

/**
 * Local BFS computing all cells reachable by the player from `startPos`
 * without triggering any macro interactions.
 */
export function computeReachable(
  level: LevelDefinition,
  world: DerivedWorld,
  startPos: Coord3D,
): ReachableResult {
  const startKey = coordKey(startPos);
  const reachable = new Set<string>([startKey]);
  const parents = new Map<string, string | null>([[startKey, null]]);
  const coords = new Map<string, Coord3D>([[startKey, cloneCoord(startPos)]]);
  const distances = new Map<string, number>([[startKey, 0]]);

  const queue: Coord3D[] = [cloneCoord(startPos)];
  let head = 0;

  while (head < queue.length) {
    const cur = queue[head++]!;
    const curKey = coordKey(cur);
    const curDist = distances.get(curKey)!;

    const neighbors = getPlayerNeighbors(level, world, cur);
    for (const next of neighbors) {
      const nextKey = coordKey(next);
      if (reachable.has(nextKey)) continue;
      reachable.add(nextKey);
      parents.set(nextKey, curKey);
      coords.set(nextKey, cloneCoord(next));
      distances.set(nextKey, curDist + 1);
      queue.push(next);
    }
  }

  return { reachable, parents, coords, distances };
}

export function reconstructPath(
  bfs: ReachableResult,
  targetPos: Coord3D,
): Coord3D[] | null {
  const targetKey = coordKey(targetPos);
  if (!bfs.reachable.has(targetKey)) return null;

  const path: Coord3D[] = [];
  let curKey: string | null = targetKey;
  while (curKey !== null) {
    const coord = bfs.coords.get(curKey);
    if (!coord) break;
    path.push(cloneCoord(coord));
    curKey = bfs.parents.get(curKey) ?? null;
  }
  path.reverse();
  return path;
}

export function findPath(
  level: LevelDefinition,
  world: DerivedWorld,
  startPos: Coord3D,
  targetPos: Coord3D,
): Coord3D[] | null {
  const bfs = computeReachable(level, world, startPos);
  return reconstructPath(bfs, targetPos);
}

/**
 * Returns all reachable same-y orthogonal neighbor cells around a prism,
 * sorted by shortest BFS distance from the player.
 */
export function getReachablePrismStandPositions(
  bfs: ReachableResult,
  prismPos: Coord3D,
): Coord3D[] {
  const candidates: Array<{ pos: Coord3D; dist: number; dirIdx: number }> = [];
  ALL_DIRS.forEach((dir, dirIdx) => {
    const stand = stepCoord(prismPos, dir);
    const key = coordKey(stand);
    if (bfs.reachable.has(key)) {
      candidates.push({
        pos: stand,
        dist: bfs.distances.get(key) ?? Infinity,
        dirIdx,
      });
    }
  });
  candidates.sort((a, b) => a.dist - b.dist || a.dirIdx - b.dirIdx);
  return candidates.map((c) => c.pos);
}

/**
 * Returns all directions `dir` from which the player can currently reach the
 * opposite push cell `blockPos - dir`.
 */
export function getReachableBlockPushDirs(
  bfs: ReachableResult,
  blockPos: Coord3D,
): Dir[] {
  const dirs: Dir[] = [];
  for (const dir of ALL_DIRS) {
    const standPos = stepCoord(blockPos, OPPOSITE_DIR[dir]);
    if (bfs.reachable.has(coordKey(standPos))) {
      dirs.push(dir);
    }
  }
  return dirs;
}
