export type Dir = 'N' | 'E' | 'S' | 'W';

export type VerticalDir = 'U' | 'D';

export type BeamDir = Dir | VerticalDir;

/** L-prism: 0: NE, 1: ES, 2: SW, 3: WN | Splitter & VerticalPrism: 0: N, 1: E, 2: S, 3: W */
export type PrismFacing = 0 | 1 | 2 | 3;

export type VerticalPrismTilt = 'up' | 'down';

export type CameraPreset = 'iso-ne' | 'iso-se' | 'iso-sw' | 'iso-nw';

export type Coord3D = [number, number, number]; // [x, y, z]

export type TileType = 'solid' | 'lightBridge' | 'shadowBridge' | 'stair' | 'lightLift';

export interface LevelTile {
  pos: Coord3D;
  type: TileType;
  /** Required only when type === 'stair' */
  climbDir?: Dir;
}

export interface EmitterDef {
  id: string;
  pos: Coord3D;
  dir: Dir;
}

export interface PrismDef {
  id: string;
  pos: Coord3D;
  facing: PrismFacing;
}

export interface SplitterDef {
  id: string;
  pos: Coord3D;
  facing: PrismFacing;
}

export interface VerticalPrismDef {
  id: string;
  pos: Coord3D;
  facing: PrismFacing;
  tilt: VerticalPrismTilt;
}

export type BlockKind = 'inkstone' | 'mirrorSlash' | 'mirrorBackslash';

export interface BlockDef {
  id: string;
  pos: Coord3D;
  /** Optional block archetype; defaults to 'inkstone' for backward compatibility. */
  kind?: BlockKind;
}

export interface DecorationDef {
  pos: Coord3D;
  kind: 'pine' | 'lantern' | 'water';
}

export interface LevelDefinition {
  id: string;
  name: string;
  subtitle?: string;
  gridSize: [number, number, number]; // [X, Y, Z]
  expectedMinMoves: number;
  parMoves: number;
  initialCameraPreset?: CameraPreset;
  /** Optional finale chapter membership flag (strictly ignored by pure core rules). */
  isFinale?: boolean;
  /** Optional finale trilogy act number: 1 (底层), 2 (中层), 3 (顶层 / grand finale). */
  finaleAct?: 1 | 2 | 3;
  tiles: LevelTile[];
  emitters: EmitterDef[];
  prisms: PrismDef[];
  splitters?: SplitterDef[];
  verticalPrisms?: VerticalPrismDef[];
  blocks: BlockDef[];
  playerStart: Coord3D;
  goal: Coord3D;
  decorations?: DecorationDef[];
}

/**
 * Pure helper distinguishing the grand finale summit (Act 3, or legacy isFinale without finaleAct)
 * from Finale Acts 1 & 2, so bronze-bowl SFX, eclipse-to-dawn backdrop, celebration gold dust,
 * and closing epilogue fire strictly on Act 3.
 */
export function isGrandFinale(level: Pick<LevelDefinition, 'isFinale' | 'finaleAct'>): boolean {
  return level.finaleAct === 3 || Boolean(level.isFinale && level.finaleAct === undefined);
}

export interface BlockState {
  id: string;
  pos: Coord3D;
  /** Optional block archetype; defaults to 'inkstone' for backward compatibility. */
  kind?: BlockKind;
}

export interface GameState {
  levelId: string;
  playerPos: Coord3D;
  prismFacings: Record<string, PrismFacing>;
  splitterFacings: Record<string, PrismFacing>;
  verticalPrismFacings: Record<string, PrismFacing>;
  /** Keys are coordKey(pos) of lightLift tiles; true = raised (y+2 support), false = low (y+1 support) */
  liftStates: Record<string, boolean>;
  blocks: BlockState[];
  moves: number;
  isWon: boolean;
}

export interface BeamSegment {
  from: Coord3D;
  to: Coord3D;
  dir: BeamDir;
  cells: Coord3D[];
  terminatedBy: 'block' | 'mirrorBlock' | 'prism' | 'splitter' | 'verticalPrism' | 'bounds' | 'cycle';
}

export interface PrismRuntime {
  id: string;
  pos: Coord3D;
  facing: PrismFacing;
}

export interface SplitterRuntime {
  id: string;
  pos: Coord3D;
  facing: PrismFacing;
}

export interface VerticalPrismRuntime {
  id: string;
  pos: Coord3D;
  facing: PrismFacing;
  tilt: VerticalPrismTilt;
}

export interface DerivedWorld {
  tileMap: Map<string, LevelTile>;
  emitterMap: Map<string, EmitterDef>;
  prismMap: Map<string, PrismRuntime>;
  splitterMap: Map<string, SplitterRuntime>;
  verticalPrismMap: Map<string, VerticalPrismRuntime>;
  blockMap: Map<string, BlockState>;
  litCoords: Set<string>;
  /** Keys of lightBridge/shadowBridge tiles that are currently solid (real) */
  activeBridges: Set<string>;
  /** Keys of lightLift tiles that are currently raised */
  activeLifts: Set<string>;
  beams: BeamSegment[];
}

export interface RotationPreviewTarget {
  kind: 'prism' | 'splitter' | 'verticalPrism';
  id: string;
}

export interface BridgePreviewChange {
  key: string;
  pos: Coord3D;
  kind: 'light' | 'shadow';
  nextActive: boolean;
}

export interface LiftPreviewChange {
  key: string;
  pos: Coord3D;
  nextRaised: boolean;
}

export interface RotationPreviewResult {
  beams: BeamSegment[];
  litCoords: Set<string>;
  changedBridges: BridgePreviewChange[];
  changedLifts: LiftPreviewChange[];
}

export type RejectReason =
  | 'OUT_OF_BOUNDS'
  | 'PLAYER_UNSUPPORTED'
  | 'COLLISION_OR_OCCUPIED'
  | 'OSCILLATION_LIMIT'
  | 'UNREACHABLE'
  | 'INVALID_ACTION';

export const REJECT_MESSAGES: Record<RejectReason, string> = {
  OUT_OF_BOUNDS: '石块将坠出箱庭',
  PLAYER_UNSUPPORTED: '脚下桥体将消散',
  COLLISION_OR_OCCUPIED: '前方受阻',
  OSCILLATION_LIMIT: '机关循环冲突，无法触发',
  UNREACHABLE: '无法抵达目标位置',
  INVALID_ACTION: '当前无法执行此操作',
};

export type Action =
  | { type: 'move'; target: Coord3D }
  | { type: 'rotatePrism'; prismId: string; standPos?: Coord3D }
  | { type: 'rotateSplitter'; splitterId: string; standPos?: Coord3D }
  | { type: 'rotateVerticalPrism'; verticalPrismId: string; standPos?: Coord3D }
  | { type: 'pushBlock'; blockId: string; dir: Dir };

export type ApplyActionResult =
  | {
      ok: true;
      state: GameState;
      world: DerivedWorld;
      path?: Coord3D[];
    }
  | {
      ok: false;
      state: GameState;
      world: DerivedWorld;
      reason: RejectReason;
    };

export type SolverStatus = 'solvable' | 'unsolvable' | 'unknown';

export type SolutionStep =
  | {
      type: 'rotatePrism';
      prismId: string;
      standPos: Coord3D;
      path: Coord3D[];
    }
  | {
      type: 'rotateSplitter';
      splitterId: string;
      standPos: Coord3D;
      path: Coord3D[];
    }
  | {
      type: 'rotateVerticalPrism';
      verticalPrismId: string;
      standPos: Coord3D;
      path: Coord3D[];
    }
  | {
      type: 'pushBlock';
      blockId: string;
      dir: Dir;
      standPos: Coord3D;
      path: Coord3D[];
    }
  | {
      type: 'moveToGoal';
      target: Coord3D;
      path: Coord3D[];
    };

export interface SolverResult {
  status: SolverStatus;
  minInteractions?: number;
  steps?: SolutionStep[];
  visitedStates: number;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export type StarRating = 1 | 2 | 3;

export const MAX_FIXED_POINT_ROUNDS = 16;
export const DEFAULT_MAX_VISITED_STATES = 50_000;
export const TWO_STAR_MARGIN = 2;
