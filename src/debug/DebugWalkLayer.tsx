import {
  coordEquals,
  coordKey,
  getStairEndpoints,
  isBridgeType,
  isMirrorBlockKind,
  isRaisedLiftPillarAt,
  isVerticalDir,
} from '../core/grid';
import type { ReachableResult } from '../core/pathfinding';
import type {
  Coord3D,
  DerivedWorld,
  Dir,
  GameState,
  LevelDefinition,
  SolutionStep,
} from '../core/types';
import type {
  PendingBlockPush,
  PendingPrismSelection,
  PendingSplitterSelection,
  PendingVerticalPrismSelection,
} from '../store/useGameStore';
import { MirrorBlockGlyph, PrismGlyph, SplitterGlyph, VerticalPrismGlyph } from './DebugGlyphs';

const DIR_ARROWS: Record<Dir, string> = { N: '↑', E: '→', S: '↓', W: '←' };

export interface DebugWalkLayerProps {
  y: number;
  level: LevelDefinition;
  state: GameState;
  world: DerivedWorld;
  bfs: ReachableResult;
  hintStep: SolutionStep | null;
  pendingPrismSelection: PendingPrismSelection | null;
  pendingSplitterSelection: PendingSplitterSelection | null;
  pendingVerticalPrismSelection: PendingVerticalPrismSelection | null;
  pendingBlockPush: PendingBlockPush | null;
  onCellClick: (x: number, y: number, z: number) => void;
}

export function DebugWalkLayer({
  y,
  level,
  state,
  world,
  bfs,
  hintStep,
  pendingPrismSelection,
  pendingSplitterSelection,
  pendingVerticalPrismSelection,
  pendingBlockPush,
  onCellClick,
}: DebugWalkLayerProps) {
  const [gx, , gz] = level.gridSize;
  const layerBeams = world.beams.filter((b) => !isVerticalDir(b.dir) && b.from[1] === y);

  // Track vertical beams passing through cells on this layer y
  const vertBeamDirByCell = new Map<string, 'U' | 'D'>();
  for (const seg of world.beams) {
    if (!isVerticalDir(seg.dir)) continue;
    for (const c of seg.cells) {
      if (c[1] === y) {
        vertBeamDirByCell.set(coordKey(c), seg.dir);
      }
    }
  }

  // Collect stair high-entry hints on this layer (stairs sitting at y - 1 whose highEntry is on y)
  const stairDownMarkers = new Map<string, Dir>();
  for (const tile of level.tiles) {
    if (tile.type === 'stair' && tile.climbDir && tile.pos[1] === y - 1) {
      const { highEntry } = getStairEndpoints(tile.pos, tile.climbDir);
      stairDownMarkers.set(coordKey(highEntry), tile.climbDir);
    }
  }

  return (
    <div className="flex flex-col items-center rounded-2xl border border-[#D8CFC2] bg-[#F8F5EE] p-3 shadow-2xs">
      <div className="mb-2 flex w-full items-center justify-between text-xs">
        <span className="font-semibold text-[#2B303A]">
          行走层 y = {y}
          <span className="ml-1.5 font-normal text-[#6B645A]">（底面 y = {y - 1}）</span>
        </span>
        {state.playerPos[1] === y && (
          <span className="rounded-full bg-[#FFBE55]/25 px-2 py-0.5 text-[11px] font-medium text-[#8C5A2B]">
            灯灵所在层
          </span>
        )}
      </div>

      <div className="touch-board relative overflow-x-auto rounded-xl border border-[#D3CBBF] bg-[#E3DDD1] p-2">
        <div className="relative" style={{ width: 'fit-content' }}>
          {/* Horizontal Beam SVG Overlay */}
          {layerBeams.length > 0 && (
            <svg
              className="pointer-events-none absolute inset-0 z-20 h-full w-full"
              viewBox={`0 0 ${gx * 48} ${gz * 48}`}
              preserveAspectRatio="none"
            >
              {layerBeams.map((seg, i) => {
                const x1 = seg.from[0] * 48 + 24;
                const z1 = seg.from[2] * 48 + 24;
                const x2 = seg.to[0] * 48 + 24;
                const z2 = seg.to[2] * 48 + 24;
                return (
                  <g key={i}>
                    <line
                      x1={x1}
                      y1={z1}
                      x2={x2}
                      y2={z2}
                      stroke="#F6C667"
                      strokeOpacity="0.45"
                      strokeWidth="12"
                      strokeLinecap="round"
                    />
                    <line
                      x1={x1}
                      y1={z1}
                      x2={x2}
                      y2={z2}
                      stroke="#FFF4CC"
                      strokeWidth="4"
                      strokeLinecap="round"
                    />
                  </g>
                );
              })}
            </svg>
          )}

          {/* 2D Grid */}
          <div
            className="grid"
            style={{
              gridTemplateColumns: `repeat(${gx}, 44px)`,
              gap: '4px',
            }}
          >
            {Array.from({ length: gz }, (_, z) =>
              Array.from({ length: gx }, (_, x) => {
                const pos: Coord3D = [x, y, z];
                const key = coordKey(pos);
                const belowPos: Coord3D = [x, y - 1, z];
                const belowKey = coordKey(belowPos);

                const tileHere = world.tileMap.get(key);
                const tileBelow = world.tileMap.get(belowKey);
                const emitter = world.emitterMap.get(key);
                const prism = world.prismMap.get(key);
                const splitter = world.splitterMap.get(key);
                const vPrism = world.verticalPrismMap.get(key);
                const block = world.blockMap.get(key);
                const vertBeamDir = vertBeamDirByCell.get(key);
                const isPlayer = coordEquals(state.playerPos, pos);
                const isGoal = coordEquals(level.goal, pos);
                const isLit = world.litCoords.has(key);
                const isReachable = bfs.reachable.has(key);
                const isBelowBridgeActive =
                  tileBelow !== undefined &&
                  isBridgeType(tileBelow.type) &&
                  world.activeBridges.has(belowKey);
                const isLiftPillarHere = isRaisedLiftPillarAt(pos, world);
                const isBelowRaisedLift = isRaisedLiftPillarAt(belowPos, world);
                const isBelowLowLift =
                  tileBelow?.type === 'lightLift' && !world.activeLifts.has(belowKey);

                const isPrismCandidate =
                  (pendingPrismSelection?.standPositions.some((p) => coordEquals(p, pos)) ??
                    false) ||
                  (pendingSplitterSelection?.standPositions.some((p) => coordEquals(p, pos)) ??
                    false) ||
                  (pendingVerticalPrismSelection?.standPositions.some((p) => coordEquals(p, pos)) ??
                    false);
                const isSelectedBlock =
                  block !== undefined && pendingBlockPush?.blockId === block.id;

                const isHintTarget =
                  (hintStep?.type === 'rotatePrism' && prism?.id === hintStep.prismId) ||
                  (hintStep?.type === 'rotateSplitter' && splitter?.id === hintStep.splitterId) ||
                  (hintStep?.type === 'rotateVerticalPrism' &&
                    vPrism?.id === hintStep.verticalPrismId) ||
                  (hintStep?.type === 'pushBlock' && block?.id === hintStep.blockId) ||
                  (hintStep?.type === 'moveToGoal' && isGoal);

                // Determine cell background styling
                let cellClass = 'bg-[#DED7C9]/65 border-[#CFC6B8]/70';
                let badge: string | null = null;

                if (tileHere?.type === 'solid') {
                  cellClass = 'bg-[#C4B9A8] border-[#968A79] shadow-inner';
                  badge = '高台';
                } else if (isLiftPillarHere) {
                  cellClass = 'bg-[#D8A84E] border-[#5E6B68] border-2 text-[#2B303A]';
                  badge = '浮柱';
                } else if (tileHere?.type === 'stair') {
                  cellClass = 'bg-[#C86D51] border-[#8E4630] text-white';
                  badge = `阶${DIR_ARROWS[tileHere.climbDir ?? 'E']}`;
                } else if (tileHere && isBridgeType(tileHere.type)) {
                  const activeHere = world.activeBridges.has(key);
                  cellClass = activeHere
                    ? 'bg-[#D8B465] border-[#8C5A2B]'
                    : 'bg-transparent border-dashed border-2 border-[#8C5A2B]/60';
                } else if (tileBelow?.type === 'solid') {
                  cellClass = 'bg-[#F4F1EA] border-[#C9BFB1]';
                } else if (isBelowLowLift) {
                  cellClass = 'bg-[#EFE8D8] border-[#5E6B68] border-2 text-[#465250]';
                  badge = '浮低';
                } else if (isBelowRaisedLift) {
                  cellClass = 'bg-[#FFF3CF] border-[#D8A84E] border-2 text-[#8C5A2B]';
                  badge = '浮高';
                } else if (tileBelow?.type === 'lightBridge') {
                  cellClass = isBelowBridgeActive
                    ? 'bg-[#F6C667] border-[#8C5A2B] border-2'
                    : 'bg-[#F6C667]/20 border-[#8C5A2B] border-2 border-dashed';
                  badge = isBelowBridgeActive ? '光实' : '光虚';
                } else if (tileBelow?.type === 'shadowBridge') {
                  cellClass = isBelowBridgeActive
                    ? 'bg-[#4B5C8F] border-[#2C3A63] border-2 text-white'
                    : 'bg-[#4B5C8F]/15 border-[#2C3A63] border-2 border-dashed';
                  badge = isBelowBridgeActive ? '影实' : '影虚';
                }

                const isClickable =
                  isReachable ||
                  Boolean(prism) ||
                  Boolean(splitter) ||
                  Boolean(vPrism) ||
                  Boolean(block) ||
                  isPrismCandidate;

                return (
                  <button
                    key={key}
                    type="button"
                    data-testid={`cell-${x}-${y}-${z}`}
                    onClick={() => onCellClick(x, y, z)}
                    disabled={!isClickable}
                    title={`(${x}, ${y}, ${z})`}
                    className={`relative flex h-[44px] w-[44px] items-center justify-center rounded-lg border text-xs transition ${cellClass} ${
                      isClickable ? 'cursor-pointer active:scale-95' : 'cursor-default'
                    } ${
                      isLit && !tileHere?.type?.includes('solid')
                        ? 'ring-2 ring-[#B87A28] ring-inset'
                        : ''
                    } ${isPrismCandidate ? 'z-30 ring-3 ring-emerald-500 animate-pulse' : ''} ${
                      isSelectedBlock ? 'z-30 ring-3 ring-[#C86D51]' : ''
                    } ${isHintTarget ? 'z-30 ring-3 ring-amber-500 animate-pulse' : ''}`}
                  >
                    {isLit && tileHere?.type !== 'solid' && (
                      <span
                        className="pointer-events-none absolute inset-0.5 rounded-md bg-[#F6C667]/25"
                        aria-hidden="true"
                      />
                    )}

                    {/* Vertical beam shaft marker */}
                    {vertBeamDir && !vPrism && (
                      <span
                        className="pointer-events-none absolute left-0.5 top-0.5 z-20 rounded-xs bg-[#8C5A2B]/85 px-0.5 text-[9px] font-bold leading-none text-[#FFF4CC]"
                        aria-hidden="true"
                      >
                        {vertBeamDir === 'U' ? '⇑' : '⇓'}
                      </span>
                    )}

                    {isReachable &&
                      !isPlayer &&
                      !isGoal &&
                      !prism &&
                      !splitter &&
                      !vPrism &&
                      !block &&
                      !emitter &&
                      tileHere?.type !== 'stair' && (
                        <span
                          className="pointer-events-none absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#5B7A5E]/70"
                          aria-hidden="true"
                        />
                      )}

                    {stairDownMarkers.has(key) && !isPlayer && !block && !isGoal && (
                      <span className="pointer-events-none absolute bottom-0.5 right-0.5 text-[9px] text-[#C86D51]">
                        ↓阶
                      </span>
                    )}

                    {badge &&
                      !emitter &&
                      !prism &&
                      !splitter &&
                      !vPrism &&
                      !block &&
                      !isPlayer &&
                      !isGoal && (
                        <span className="pointer-events-none z-10 text-[10px] font-semibold tracking-tight opacity-85">
                          {badge}
                        </span>
                      )}

                    {emitter && (
                      <span
                        className="z-20 flex h-8 w-8 items-center justify-center rounded-md bg-[#4A4238] text-xs font-bold text-[#FFBE55] shadow-xs"
                        aria-label={`光源 ${emitter.id}`}
                      >
                        ☀{DIR_ARROWS[emitter.dir]}
                      </span>
                    )}

                    {prism && (
                      <span
                        className="z-20 flex items-center justify-center"
                        aria-label={`棱镜 ${prism.id}`}
                      >
                        <PrismGlyph facing={prism.facing} />
                      </span>
                    )}

                    {splitter && (
                      <span
                        className="z-20 flex items-center justify-center"
                        aria-label={`分光镜 ${splitter.id}`}
                      >
                        <SplitterGlyph facing={splitter.facing} />
                      </span>
                    )}

                    {vPrism && (
                      <span
                        className="z-20 flex items-center justify-center"
                        aria-label={`竖直折光镜 ${vPrism.id} (${vPrism.tilt === 'up' ? '仰天' : '俯地'})`}
                      >
                        <VerticalPrismGlyph facing={vPrism.facing} tilt={vPrism.tilt} />
                      </span>
                    )}

                    {block &&
                      (isMirrorBlockKind(block.kind) ? (
                        <span
                          className="z-20 flex items-center justify-center"
                          aria-label={`游镜石 ${block.id} (${block.kind === 'mirrorSlash' ? '/' : '\\'})`}
                        >
                          <MirrorBlockGlyph kind={block.kind} />
                        </span>
                      ) : (
                        <span
                          className="z-20 flex h-8 w-8 items-center justify-center rounded-md border-2 border-[#4B5262] bg-[#2B303A] text-xs font-bold text-[#EDE8DF] shadow-sm"
                          aria-label={`遮光石 ${block.id}`}
                        >
                          石
                        </span>
                      ))}

                    {isGoal && !isPlayer && (
                      <span
                        className="z-20 flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#D95B43] bg-[#FFE49E] text-sm font-bold text-[#D95B43] shadow-xs"
                        aria-label="终点神龛"
                      >
                        ⛩
                      </span>
                    )}

                    {isPlayer && (
                      <span
                        className="z-30 flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#8C5A2B] bg-[#FFF9EC] text-sm font-bold text-[#D97706] shadow-md"
                        aria-label="折纸灯灵"
                      >
                        ◆
                      </span>
                    )}
                  </button>
                );
              }),
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
