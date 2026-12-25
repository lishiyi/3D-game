export type Dir = 'N' | 'E' | 'S' | 'W';

/** 0: NE, 1: ES, 2: SW, 3: WN */
export type PrismFacing = 0 | 1 | 2 | 3;

export type CameraPreset = 'iso-ne' | 'iso-se' | 'iso-sw' | 'iso-nw';

export type Coord3D = [number, number, number]; // [x, y, z]

export type TileType = 'solid' | 'lightBridge' | 'shadowBridge' | 'stair';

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

export interface BlockDef {
  id: string;
  pos: Coord3D;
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
  tiles: LevelTile[];
  emitters: EmitterDef[];
  prisms: PrismDef[];
  blocks: BlockDef[];
  playerStart: Coord3D;
  goal: Coord3D;
  decorations?: DecorationDef[];
}

export interface BlockState {
  id: string;
  pos: Coord3D;
}

export interface GameState {
  levelId: string;
  playerPos: Coord3D;
  prismFacings: Record<string, PrismFacing>;
  blocks: BlockState[];
  moves: number;
  isWon: boolean;
}

export interface BeamSegment {
  from: Coord3D;
  to: Coord3D;
  dir: Dir;
  cells: Coord3D[];
  terminatedBy: 'block' | 'prism' | 'bounds' | 'cycle';
}

export interface PrismRuntime {
  id: string;
  pos: Coord3D;
  facing: PrismFacing;
}

export interface DerivedWorld {
  tileMap: Map<string, LevelTile>;
  emitterMap: Map<string, EmitterDef>;
  prismMap: Map<string, PrismRuntime>;
  blockMap: Map<string, BlockState>;
  litCoords: Set<string>;
  /** Keys of lightBridge/shadowBridge tiles that are currently solid (real) */
  activeBridges: Set<string>;
  beams: BeamSegment[];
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
