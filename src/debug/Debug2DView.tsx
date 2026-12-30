import { useEffect, useMemo, useState } from 'react';
import { coordEquals, coordKey } from '../core/grid';
import { computeReachable } from '../core/pathfinding';
import type { Coord3D, Dir } from '../core/types';
import { LEVELS } from '../levels';
import { useGameStore } from '../store/useGameStore';
import { WinModal } from '../ui/WinModal';
import { DebugWalkLayer } from './DebugWalkLayer';
import { LevelEditorPanel } from './LevelEditorPanel';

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
    pendingVerticalPrismSelection,
    pendingBlockPush,
    completedStars,
    loadLevel,
    loadCustomLevel,
    moveTo,
    interactPrism,
    interactSplitter,
    interactVerticalPrism,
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

    // 1. If waiting for cut-bridge/lift-stand prism, splitter, or verticalPrism stand position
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
    if (pendingVerticalPrismSelection) {
      const match = pendingVerticalPrismSelection.standPositions.find((p) => coordEquals(p, pos));
      if (match) {
        interactVerticalPrism(pendingVerticalPrismSelection.verticalPrismId, match);
        return;
      }
      clearSelections();
    }

    // 2. Clicking a prism, splitter, or verticalPrism rotates it (or prompts stand position on ambiguity)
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
    const vPrism = world.verticalPrismMap.get(key);
    if (vPrism) {
      interactVerticalPrism(vPrism.id);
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
            {(pendingPrismSelection ||
              pendingSplitterSelection ||
              pendingVerticalPrismSelection) && (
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
                {hintStep.type === 'rotateVerticalPrism' &&
                  `前往 (${hintStep.standPos.join(',')}) 旋转竖直折光镜 ${hintStep.verticalPrismId}`}
                {hintStep.type === 'pushBlock' &&
                  (() => {
                    const hinted = state.blocks.find((b) => b.id === hintStep.blockId);
                    const label =
                      hinted?.kind === 'mirrorSlash' || hinted?.kind === 'mirrorBackslash'
                        ? '游镜石'
                        : '墨玉石';
                    return `将${label} ${hintStep.blockId} ${DIR_LABELS[hintStep.dir]} 推动一格`;
                  })()}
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
              {visibleLayers.map((y) => (
                <DebugWalkLayer
                  key={y}
                  y={y}
                  level={level}
                  state={state}
                  world={world}
                  bfs={bfs}
                  hintStep={hintStep}
                  pendingPrismSelection={pendingPrismSelection}
                  pendingSplitterSelection={pendingSplitterSelection}
                  pendingVerticalPrismSelection={pendingVerticalPrismSelection}
                  pendingBlockPush={pendingBlockPush}
                  onCellClick={handleCellClick}
                />
              ))}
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
