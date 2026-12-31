import { deriveWorld, initState } from '../core/engine';
import { replaySolution } from '../core/solver';
import type {
  BeamSegment,
  Coord3D,
  DerivedWorld,
  GameState,
  LevelDefinition,
  SolutionStep,
} from '../core/types';
import { getLevelById } from '../levels';

export type FinaleTierId = 'level26a' | 'level26b' | 'level26';

export interface FinaleTierPalette {
  core: string;
  halo: string;
  rim: string;
  mainRadius: number;
}

export interface FinaleTierSpec {
  id: FinaleTierId;
  act: 1 | 2 | 3;
  label: string;
  /** Locked Phase B0 scale per tier: 1.12 / 1.01 / 0.84 */
  scale: number;
  /** Locked Phase B0 top-down rotation per tier: 0° / +45° / 0° */
  topRotationY: number;
  /** Vertical stacking elevation for the 3-tier merged pagoda */
  yBase: number;
  /** Only the bottom tier keeps the basalt inverted-cone pedestal */
  hasBasaltPedestal: boolean;
  /** Locked Phase B0 lacquer beam colors & radius (NormalBlending) */
  palette: FinaleTierPalette;
}

/**
 * Locked Phase B0 baseline visual configuration for the 3-tier pagoda & kaleidoscope lotus.
 */
export const FINALE_TIER_SPECS: readonly FinaleTierSpec[] = [
  {
    id: 'level26a',
    act: 1,
    label: '底层 · 琥珀金',
    scale: 1.12,
    topRotationY: 0,
    yBase: 0.0,
    hasBasaltPedestal: true,
    palette: {
      core: '#FFF1BD',
      halo: '#F5A320',
      rim: '#6E3404',
      mainRadius: 0.112,
    },
  },
  {
    id: 'level26b',
    act: 2,
    label: '中层 · 青瓷月白',
    scale: 1.01,
    topRotationY: Math.PI / 4, // +45°
    yBase: 3.6,
    hasBasaltPedestal: false,
    palette: {
      core: '#DCFFF9',
      halo: '#28D6C4',
      rim: '#074C54',
      mainRadius: 0.102,
    },
  },
  {
    id: 'level26',
    act: 3,
    label: '顶层 · 鸟居朱砂',
    scale: 0.84,
    topRotationY: 0,
    yBase: 7.2,
    hasBasaltPedestal: false,
    palette: {
      core: '#FFC2A3',
      halo: '#EA3E28',
      rim: '#6B0F08',
      mainRadius: 0.098,
    },
  },
] as const;

/** Locked Phase B0 primary vs echo & vertical well ring parameters. */
export const FINALE_LOTUS_PARAMS = {
  primaryOpacity: 1.0,
  primaryWidthMul: 1.0,
  echoOpacity: 0.42,
  echoWidthMul: 0.74,
  centerAttenRadius: 0.95,
  verticalRingPrimaryRadius: 0.96,
  verticalRingEchoRadius: 0.7,
  petalSharpness: 1.24,
} as const;

/**
 * Compact static optimal solutions for the 3 Finale acts (< 0.5 KB gzip).
 * Guarded against staleness by automated Vitest assertions in `tests/core/levels.solver.test.ts`
 * and `tests/scene/finaleLotus.test.ts`.
 */
export const FINALE_STATIC_SOLUTIONS: Readonly<Record<FinaleTierId, readonly SolutionStep[]>> = {
  level26a: [
    { type: 'rotatePrism', prismId: 'pW', standPos: [0, 1, 4], path: [] },
    { type: 'rotatePrism', prismId: 'pNW', standPos: [1, 1, 1], path: [] },
    { type: 'rotateSplitter', splitterId: 's1', standPos: [3, 1, 6], path: [] },
    { type: 'rotatePrism', prismId: 'pE', standPos: [6, 1, 5], path: [] },
    { type: 'rotatePrism', prismId: 'pE2', standPos: [6, 1, 3], path: [] },
    { type: 'pushBlock', blockId: 'b1', dir: 'N', standPos: [4, 1, 3], path: [] },
    { type: 'moveToGoal', target: [5, 1, 1], path: [] },
  ],
  level26b: [
    { type: 'rotateSplitter', splitterId: 's1', standPos: [3, 1, 5], path: [] },
    { type: 'rotatePrism', prismId: 'pW1', standPos: [1, 1, 4], path: [] },
    { type: 'rotateVerticalPrism', verticalPrismId: 'vpDownE', standPos: [6, 2, 4], path: [] },
    { type: 'rotatePrism', prismId: 'pNE2', standPos: [6, 2, 3], path: [] },
    { type: 'rotateVerticalPrism', verticalPrismId: 'vpUpNW', standPos: [3, 2, 1], path: [] },
    { type: 'rotateSplitter', splitterId: 's2', standPos: [2, 2, 3], path: [] },
    { type: 'rotateVerticalPrism', verticalPrismId: 'vpDownNW', standPos: [2, 3, 0], path: [] },
    { type: 'moveToGoal', target: [6, 3, 0], path: [] },
  ],
  level26: [
    { type: 'rotatePrism', prismId: 'p1', standPos: [2, 1, 6], path: [] },
    { type: 'rotatePrism', prismId: 'p1', standPos: [2, 1, 6], path: [] },
    { type: 'rotateSplitter', splitterId: 's1', standPos: [2, 1, 6], path: [] },
    { type: 'rotateSplitter', splitterId: 's1', standPos: [2, 1, 6], path: [] },
    { type: 'pushBlock', blockId: 'b1', dir: 'N', standPos: [1, 1, 5], path: [] },
    { type: 'pushBlock', blockId: 'b1', dir: 'E', standPos: [0, 2, 3], path: [] },
    { type: 'pushBlock', blockId: 'b1', dir: 'N', standPos: [2, 2, 4], path: [] },
    { type: 'rotatePrism', prismId: 'p2', standPos: [6, 2, 3], path: [] },
    { type: 'rotatePrism', prismId: 'pR1', standPos: [7, 3, 2], path: [] },
    { type: 'pushBlock', blockId: 'm1', dir: 'W', standPos: [5, 2, 4], path: [] },
    { type: 'moveToGoal', target: [3, 3, 0], path: [] },
  ],
};

export interface FinaleTierResolved {
  spec: FinaleTierSpec;
  level: LevelDefinition;
  finalState: GameState;
  world: DerivedWorld;
  beams: BeamSegment[];
  verticalBeams: BeamSegment[];
  solidBrickPositions: Coord3D[];
  accentBrickPositions: Coord3D[];
  beamSignature: string;
}

/**
 * Deterministic textual signature of a tier's final beam geometry used to guard
 * static solutions against level drift in Vitest.
 */
export function computeBeamSignature(beams: readonly BeamSegment[]): string {
  return beams
    .map(
      (b) =>
        `${b.from[0]},${b.from[1]},${b.from[2]}->${b.to[0]},${b.to[1]},${b.to[2]}:${b.dir}:${b.terminatedBy}`,
    )
    .sort()
    .join('|');
}

export function resolveFinaleTier(spec: FinaleTierSpec): FinaleTierResolved {
  const level = getLevelById(spec.id);
  if (!level) {
    throw new Error(`Missing finale level definition: ${spec.id}`);
  }
  const steps = FINALE_STATIC_SOLUTIONS[spec.id];
  const replay = replaySolution(level, initState(level), steps);
  if (!replay.ok) {
    throw new Error(
      `Static finale solution failed for ${spec.id} at step ${replay.failedStepIndex}: ${replay.reason}`,
    );
  }
  const finalState = replay.finalState;
  const world = deriveWorld(level, finalState);
  const verticalBeams = world.beams.filter((b) => b.dir === 'U' || b.dir === 'D');

  const solidBrickPositions: Coord3D[] = [];
  const accentBrickPositions: Coord3D[] = [];
  for (const tile of level.tiles) {
    if (tile.type === 'solid' || tile.type === 'stair') {
      solidBrickPositions.push([tile.pos[0], tile.pos[1], tile.pos[2]]);
    } else if (tile.type === 'lightLift') {
      const raised = world.activeLifts.has(`${tile.pos[0]},${tile.pos[1]},${tile.pos[2]}`);
      accentBrickPositions.push([tile.pos[0], tile.pos[1] + (raised ? 1 : 0), tile.pos[2]]);
    } else if (tile.type === 'lightBridge' || tile.type === 'shadowBridge') {
      const key = `${tile.pos[0]},${tile.pos[1]},${tile.pos[2]}`;
      if (world.activeBridges.has(key)) {
        accentBrickPositions.push([tile.pos[0], tile.pos[1], tile.pos[2]]);
      }
    }
  }
  for (const blk of finalState.blocks) {
    accentBrickPositions.push([blk.pos[0], blk.pos[1], blk.pos[2]]);
  }

  return {
    spec,
    level,
    finalState,
    world,
    beams: world.beams,
    verticalBeams,
    solidBrickPositions,
    accentBrickPositions,
    beamSignature: computeBeamSignature(world.beams),
  };
}

let cachedTrilogy: readonly FinaleTierResolved[] | null = null;

export function getResolvedFinaleTrilogy(): readonly FinaleTierResolved[] {
  if (!cachedTrilogy) {
    cachedTrilogy = FINALE_TIER_SPECS.map((spec) => resolveFinaleTier(spec));
  }
  return cachedTrilogy;
}
