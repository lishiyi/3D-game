import { useEffect, useMemo, useState } from 'react';
import {
  coordEquals,
  coordKey,
  getStairEndpoints,
  isBridgeType,
  isRaisedLiftPillarAt,
} from '../core/grid';
import { computeReachable } from '../core/pathfinding';
import type { Coord3D, Dir } from '../core/types';
import { LEVELS } from '../levels';
import { useGameStore } from '../store/useGameStore';
import { WinModal } from '../ui/WinModal';
import { PrismGlyph, SplitterGlyph } from './DebugGlyphs';
import { LevelEditorPanel } from './LevelEditorPanel';

const DIR_ARROWS: Record<Dir, string> = { N: '↑', E: '→', S: '↓', W: '←' };
const DIR_LABELS: Record<Dir, string> = { N: '向北 ↑', E: '向东 →', S: '向南 ↓', W: '向西 ←' };

export function Debug2DView() {
  const {
    level,
    isCustomLevel,
    state,
    world,
    undoStack,
    rejectToast,
    solverResult,
    hintStep,
    pendingPrismSelection,
    pendingSplitterSelection,
    pendingBlockPush,
    completedStars,
    loadLevel,
    loadCustomLevel,
    moveTo,
    interactPrism,
    interactSplitter,
    interactBlock,
    undo,
    resetLevel,
    requestHint,
    clearSelections,
    dismissToast,
  } = useGameStore();

  const [mode, setMode] = useState<'play' | 'edit'>('play');
  const [layerFilter, setLayerFilter] = useState<'all' | number>('all');

  // Auto-dismiss rejection toast after 1.8s (§4.3)
  useEffect(() => {
    if (!rejectToast) return;
    const timer = window.setTimeout(() => dismissToast(), 1800);
    return () => window.clearTimeout(timer);
  }, [rejectToast, dismissToast]);

  // Desktop keyboard shortcuts (Z: undo, R: reset, H: hint)
  useEffect(() => {
    if (mode !== 'play') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const key = e.key.toLowerCase();
      if (key === 'z') undo();
      else if (key === 'r') resetLevel();
      else if (key === 'h') requestHint();
      else if (key === 'escape') clearSelections();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, undo, resetLevel, requestHint, clearSelections]);

  const bfs = useMemo(
    () => computeReachable(level, world, state.playerPos),
    [level, world, state.playerPos],
  );

  // Walk layers are y = 1 .. Y - 1 (each shows terrain at y - 1 underneath entities & beams at y)
  const walkLayers = useMemo(() => {
    const layers: number[] = [];
    for (let y = 1; y < level.gridSize[1]; y++) {
      layers.push(y);
    }
    return layers;
  }, [level.gridSize]);

  // Keep layerFilter valid when switching levels
  const visibleLayers =
    layerFilter === 'all'
      ? walkLayers
      : walkLayers.includes(layerFilter)
        ? [layerFilter]
        : walkLayers;

  const currentLevelIdx = LEVELS.findIndex((l) => l.id === level.id);
  const hasNextLevel = !isCustomLevel && currentLevelIdx >= 0 && currentLevelIdx < LEVELS.length - 1;

  const handleCellClick = (x: number, y: number, z: number) => {
    const pos: Coord3D = [x, y, z];
    const key = coordKey(pos);

    // 1. If waiting for cut-bridge/lift-stand prism or splitter stand position
    if (pendingPrismSelection) {
      const match = pendingPrismSelection.standPositions.find((p) => coordEquals(p, pos));
      if (match) {
        interactPrism(pendingPrismSelection.prismId, match);
        return;
      }
      clearSelections();
    }
    if (pendingSplitterSelection) {
      const match = pendingSplitterSelection.standPositions.find((p) => coordEquals(p, pos));
      if (match) {
        interactSplitter(pendingSplitterSelection.splitterId, match);
        return;
      }
      clearSelections();
    }

    // 2. Clicking a prism or splitter rotates it (or prompts stand position on ambiguity)
    const prism = world.prismMap.get(key);
    if (prism) {
      interactPrism(prism.id);
      return;
    }
    const splitter = world.splitterMap.get(key);
    if (splitter) {
      interactSplitter(splitter.id);
      return;
    }

    // 3. Clicking a block pushes it (or opens direction picker if multiple directions valid)
    const block = world.blockMap.get(key);
    if (block) {
      interactBlock(block.id);
      return;
    }

    // 4. Otherwise walk to cell (empty ground / stair / goal)
    if (bfs.reachable.has(key)) {
      moveTo(pos);
    } else if (pendingBlockPush) {
      clearSelections();
    }
  };

  const renderWalkLayer = (y: number) => {
    const [gx, , gz] = level.gridSize;
    const layerBeams = world.beams.filter((b) => b.from[1] === y);

    // Collect stair high-entry hints on this layer (stairs sitting at y - 1 whose highEntry is on y)
    const stairDownMarkers = new Map<string, Dir>();
    for (const tile of level.tiles) {
      if (tile.type === 'stair' && tile.climbDir && tile.pos[1] === y - 1) {
        const { highEntry } = getStairEndpoints(tile.pos, tile.climbDir);
        stairDownMarkers.set(coordKey(highEntry), tile.climbDir);
      }
    }

    return (
      <div
        key={y}
        className="flex flex-col items-center rounded-2xl border border-[#D8CFC2] bg-[#F8F5EE] p-3 shadow-2xs"
      >
        <div className="mb-2 flex w-full items-center justify-between text-xs">
          <span className="font-semibold text-[#2B303A]">
            行走层 y = {y}
            <span className="ml-1.5 font-normal text-[#6B645A]">
              （底面 y = {y - 1}）
            </span>
          </span>
          {state.playerPos[1] === y && (
            <span className="rounded-full bg-[#FFBE55]/25 px-2 py-0.5 text-[11px] font-medium text-[#8C5A2B]">
              灯灵所在层
            </span>
          )}
        </div>

        <div className="touch-board relative overflow-x-auto rounded-xl border border-[#D3CBBF] bg-[#E3DDD1] p-2">
          <div className="relative" style={{ width: 'fit-content' }}>
            {/* Beam SVG Overlay */}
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
                  const block = world.blockMap.get(key);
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
                      false);
                  const isSelectedBlock =
                    block !== undefined && pendingBlockPush?.blockId === block.id;

                  const isHintTarget =
                    (hintStep?.type === 'rotatePrism' && prism?.id === hintStep.prismId) ||
                    (hintStep?.type === 'rotateSplitter' && splitter?.id === hintStep.splitterId) ||
                    (hintStep?.type === 'pushBlock' && block?.id === hintStep.blockId) ||
                    (hintStep?.type === 'moveToGoal' && isGoal);

                  // Determine cell background styling
                  let cellClass = 'bg-[#DED7C9]/65 border-[#CFC6B8]/70'; // Void/Sand
                  let badge: string | null = null;

                  if (tileHere?.type === 'solid') {
                    // Elevated solid platform occupying this layer y (wall from y's perspective)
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
                    Boolean(block) ||
                    isPrismCandidate;

                  return (
                    <button
                      key={key}
                      type="button"
                      data-testid={`cell-${x}-${y}-${z}`}
                      onClick={() => handleCellClick(x, y, z)}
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
                      {/* Lit floor golden decal wash */}
                      {isLit && tileHere?.type !== 'solid' && (
                        <span
                          className="pointer-events-none absolute inset-0.5 rounded-md bg-[#F6C667]/25"
                          aria-hidden="true"
                        />
                      )}

                      {/* Reachable indicator dot on empty walkable tiles */}
                      {isReachable &&
                        !isPlayer &&
                        !isGoal &&
                        !prism &&
                        !splitter &&
                        !block &&
                        !emitter &&
                        tileHere?.type !== 'stair' && (
                          <span
                            className="pointer-events-none absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#5B7A5E]/70"
                            aria-hidden="true"
                          />
                        )}

                      {/* Down-stair indicator when standing at high entry */}
                      {stairDownMarkers.has(key) && !isPlayer && !block && !isGoal && (
                        <span className="pointer-events-none absolute bottom-0.5 right-0.5 text-[9px] text-[#C86D51]">
                          ↓阶
                        </span>
                      )}

                      {/* Subtle terrain badge */}
                      {badge && !emitter && !prism && !splitter && !block && !isPlayer && !isGoal && (
                        <span className="pointer-events-none z-10 text-[10px] font-semibold tracking-tight opacity-85">
                          {badge}
                        </span>
                      )}

                      {/* Emitter */}
                      {emitter && (
                        <span
                          className="z-20 flex h-8 w-8 items-center justify-center rounded-md bg-[#4A4238] text-xs font-bold text-[#FFBE55] shadow-xs"
                          aria-label={`光源 ${emitter.id}`}
                        >
                          ☀{DIR_ARROWS[emitter.dir]}
                        </span>
                      )}

                      {/* Prism */}
                      {prism && (
                        <span
                          className="z-20 flex items-center justify-center"
                          aria-label={`棱镜 ${prism.id}`}
                        >
                          <PrismGlyph facing={prism.facing} />
                        </span>
                      )}

                      {/* Splitter */}
                      {splitter && (
                        <span
                          className="z-20 flex items-center justify-center"
                          aria-label={`分光镜 ${splitter.id}`}
                        >
                          <SplitterGlyph facing={splitter.facing} />
                        </span>
                      )}

                      {/* Block */}
                      {block && (
                        <span
                          className="z-20 flex h-8 w-8 items-center justify-center rounded-md border-2 border-[#4B5262] bg-[#2B303A] text-xs font-bold text-[#EDE8DF] shadow-sm"
                          aria-label={`遮光石 ${block.id}`}
                        >
                          石
                        </span>
                      )}

                      {/* Goal Shrine */}
                      {isGoal && !isPlayer && (
                        <span
                          className="z-20 flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#D95B43] bg-[#FFE49E] text-sm font-bold text-[#D95B43] shadow-xs"
                          aria-label="终点神龛"
                        >
                          ⛩
                        </span>
                      )}

                      {/* Player Avatar (Origami Lantern Spirit) */}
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
  };

  return (
    <div className="flex min-h-full flex-col bg-[#EDE8DF] text-[#2B303A]">
      {/* Top Safe-Area Header */}
      <header className="safe-top sticky top-0 z-30 border-b border-[#D8CFC2] bg-[#EDE8DF]/95 px-3 pb-2.5 backdrop-blur-xs">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold tracking-wide text-[#2B303A]">
              棱镜枯山水
            </h1>
            <span className="rounded-md bg-[#E3DDD1] px-1.5 py-0.5 text-[10px] font-medium text-[#6B645A]">
              Phase 1A · 2D
            </span>
          </div>

          <div className="flex rounded-xl border border-[#D8CFC2] bg-[#E3DDD1] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode('play')}
              className={`rounded-lg px-3 py-1 font-medium transition ${
                mode === 'play' ? 'bg-[#F8F5EE] text-[#2B303A] shadow-2xs' : 'text-[#6B645A]'
              }`}
            >
              试玩模式
            </button>
            <button
              type="button"
              onClick={() => setMode('edit')}
              className={`rounded-lg px-3 py-1 font-medium transition ${
                mode === 'edit' ? 'bg-[#F8F5EE] text-[#2B303A] shadow-2xs' : 'text-[#6B645A]'
              }`}
            >
              关卡编辑
            </button>
          </div>
        </div>

        {/* Level Selector + Stats (Play mode) */}
        {mode === 'play' && (
          <div className="mx-auto mt-2 flex max-w-3xl flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {LEVELS.map((lv, idx) => {
                const active = !isCustomLevel && lv.id === level.id;
                const stars = completedStars[lv.id] ?? 0;
                return (
                  <button
                    key={lv.id}
                    type="button"
                    onClick={() => {
                      loadLevel(lv.id);
                      setLayerFilter('all');
                    }}
                    className={`rounded-lg px-2.5 py-1 font-medium transition ${
                      active
                        ? 'bg-[#2B303A] text-[#FFF9EC]'
                        : 'border border-[#D8CFC2] bg-[#F8F5EE] text-[#2B303A]'
                    }`}
                  >
                    L0{idx + 1} {lv.name}
                    {stars > 0 && (
                      <span className="ml-1 text-[#F6C667]">{'★'.repeat(stars)}</span>
                    )}
                  </button>
                );
              })}
              {isCustomLevel && (
                <span className="rounded-lg bg-[#C86D51] px-2.5 py-1 font-medium text-white">
                  自定义: {level.name}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-[#F8F5EE] px-2.5 py-1 font-medium">
                步数 <strong className="text-[#C86D51]">{state.moves}</strong> / 三星 ≤{' '}
                {level.parMoves}
              </span>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3 px-3 py-3">
        {mode === 'edit' ? (
          <LevelEditorPanel
            initialLevel={level}
            onPlaytest={(custom) => {
              loadCustomLevel(custom);
              setLayerFilter('all');
              setMode('play');
            }}
          />
        ) : (
          <>
            {/* Layer Switcher & Compact Legend */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setLayerFilter('all')}
                  className={`rounded-lg px-2.5 py-1 font-medium ${
                    layerFilter === 'all'
                      ? 'bg-[#4A4238] text-[#FFF9EC]'
                      : 'border border-[#D8CFC2] bg-[#F8F5EE] text-[#2B303A]'
                  }`}
                >
                  全层同屏
                </button>
                {walkLayers.map((y) => (
                  <button
                    key={y}
                    type="button"
                    onClick={() => setLayerFilter(y)}
                    className={`rounded-lg px-2.5 py-1 font-mono font-medium ${
                      layerFilter === y
                        ? 'bg-[#4A4238] text-[#FFF9EC]'
                        : 'border border-[#D8CFC2] bg-[#F8F5EE] text-[#2B303A]'
                    }`}
                  >
                    y={y}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#6B645A]">
                <span>◆ 灯灵(透光)</span>
                <span>☀ 光源</span>
                <span className="text-[#8C5A2B]">■ 光藤实/虚</span>
                <span className="text-[#4B5C8F]">■ 幽影实/虚</span>
                <span className="text-[#C86D51]">■ 阶梯</span>
              </div>
            </div>

            {/* Context Interactive Prompts: Cut-Bridge Stand Picker / Multi-Dir Push Picker / Hint */}
            {(pendingPrismSelection || pendingSplitterSelection) && (
              <div className="flex items-center justify-between rounded-xl border border-emerald-400 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                <span>不同站位将改变连通岛屿，请点击绿色高亮站位执行转镜</span>
                <button
                  type="button"
                  onClick={clearSelections}
                  className="rounded-md bg-white px-2 py-0.5 font-medium text-emerald-900"
                >
                  取消
                </button>
              </div>
            )}

            {pendingBlockPush && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C86D51] bg-[#FFF5F0] px-3 py-2 text-xs"
                role="group"
                aria-label="选择推石方向"
              >
                <span className="font-medium text-[#8E4630]">选择推动方向（原地发力）：</span>
                <div className="flex flex-wrap gap-1.5">
                  {pendingBlockPush.dirs.map((dir) => (
                    <button
                      key={dir}
                      type="button"
                      data-testid={`push-dir-${dir}`}
                      onClick={() => interactBlock(pendingBlockPush.blockId, dir)}
                      className="rounded-lg bg-[#C86D51] px-2.5 py-1 font-medium text-white active:scale-95"
                    >
                      {DIR_LABELS[dir]}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={clearSelections}
                    className="rounded-lg border border-[#D8CFC2] bg-white px-2 py-1 text-[#6B645A]"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            {hintStep && (
              <div className="rounded-xl border border-amber-400 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                <strong>提示：</strong>
                {hintStep.type === 'rotatePrism' &&
                  `前往 (${hintStep.standPos.join(',')}) 旋转棱镜 ${hintStep.prismId}`}
                {hintStep.type === 'rotateSplitter' &&
                  `前往 (${hintStep.standPos.join(',')}) 旋转分光镜 ${hintStep.splitterId}`}
                {hintStep.type === 'pushBlock' &&
                  `将遮光石 ${hintStep.blockId} ${DIR_LABELS[hintStep.dir]} 推动一格`}
                {hintStep.type === 'moveToGoal' && `点击终点神龛 (${hintStep.target.join(',')}) 即可通关`}
              </div>
            )}

            {/* Dead-end banner ONLY when solverResult.status === 'unsolvable' */}
            {!state.isWon && solverResult.status === 'unsolvable' && (
              <div
                role="status"
                className="flex items-center justify-between gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900"
              >
                <span>此局已无解，点撤回再试</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={undo}
                    disabled={undoStack.length === 0}
                    className="rounded-lg bg-rose-600 px-2.5 py-1 font-medium text-white disabled:opacity-40"
                  >
                    撤回
                  </button>
                  <button
                    type="button"
                    onClick={resetLevel}
                    className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 font-medium text-rose-800"
                  >
                    重置
                  </button>
                </div>
              </div>
            )}

            {/* Layered 2D Boards */}
            <div className="flex flex-wrap items-start justify-center gap-3">
              {visibleLayers.map((y) => renderWalkLayer(y))}
            </div>
          </>
        )}
      </main>

      {/* Reject Reason Toast Capsule (1.8s) */}
      {rejectToast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center px-4">
          <div
            role="status"
            className="rounded-full bg-[#2B303A]/92 px-4 py-2 text-xs font-medium text-[#FFF9EC] shadow-lg"
          >
            {rejectToast.message}
          </div>
        </div>
      )}

      {/* Bottom Safe-Area Thumb Control Bar (Play mode) */}
      {mode === 'play' && (
        <footer className="safe-bottom sticky bottom-0 z-30 border-t border-[#D8CFC2] bg-[#F8F5EE]/95 px-3 pt-2 backdrop-blur-xs">
          <div className="mx-auto flex max-w-md items-center justify-around gap-2">
            <button
              type="button"
              onClick={undo}
              disabled={undoStack.length === 0}
              className="flex-1 rounded-xl border border-[#C7BEB0] bg-white py-2.5 text-xs font-medium text-[#2B303A] disabled:opacity-40 active:scale-95"
            >
              撤回 ({undoStack.length})
            </button>
            <button
              type="button"
              onClick={resetLevel}
              className="flex-1 rounded-xl border border-[#C7BEB0] bg-white py-2.5 text-xs font-medium text-[#2B303A] active:scale-95"
            >
              重置
            </button>
            <button
              type="button"
              onClick={requestHint}
              disabled={state.isWon || solverResult.status !== 'solvable'}
              className="flex-1 rounded-xl bg-[#4A4238] py-2.5 text-xs font-medium text-[#FFF9EC] disabled:opacity-40 active:scale-95"
            >
              提示
            </button>
          </div>
        </footer>
      )}

      {/* Win Modal (directly bundled, never lazy-loaded) */}
      {mode === 'play' && state.isWon && (
        <WinModal
          level={level}
          moves={state.moves}
          hasNextLevel={hasNextLevel}
          onReplay={resetLevel}
          onNextLevel={() => {
            if (hasNextLevel) {
              loadLevel(LEVELS[currentLevelIdx + 1]!.id);
              setLayerFilter('all');
            }
          }}
        />
      )}
    </div>
  );
}
