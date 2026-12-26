import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { isAudioMuted, subscribeAudioMute, toggleAudioMuted } from '../audio/synth';
import { LEVELS } from '../levels';
import { useGameStore } from '../store/useGameStore';
import { WinModal } from './WinModal';
import { useAppUpdate } from './useAppUpdate';

const DIR_LABELS: Record<string, string> = {
  N: '北',
  E: '东',
  S: '南',
  W: '西',
};

const LEVEL_CHAPTERS: ReadonlyArray<{
  id: string;
  label: string;
  title: string;
  startIdx: number;
  endIdx: number;
}> = [
  { id: 'chapter-1', label: '第一章', title: '初窥光影', startIdx: 0, endIdx: 2 },
  { id: 'chapter-2', label: '第二章', title: '分流浮升', startIdx: 3, endIdx: 6 },
  { id: 'chapter-3', label: '第三章', title: '枯山纵深', startIdx: 7, endIdx: 9 },
];

function canShowDebug2DEntry(): boolean {
  if (import.meta.env.DEV) return true;
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('debug') === '1';
  } catch {
    return false;
  }
}

export interface HUDProps {
  showDebug2DEntry?: boolean;
}

export function HUD({ showDebug2DEntry = canShowDebug2DEntry() }: HUDProps) {
  const level = useGameStore((s) => s.level);
  const state = useGameStore((s) => s.state);
  const isIdle = useGameStore((s) => s.isIdle);
  const undoStack = useGameStore((s) => s.undoStack);
  const solverResult = useGameStore((s) => s.solverResult);
  const rejectToast = useGameStore((s) => s.rejectToast);
  const hintStep = useGameStore((s) => s.hintStep);
  const pendingPrismSelection = useGameStore((s) => s.pendingPrismSelection);
  const pendingSplitterSelection = useGameStore((s) => s.pendingSplitterSelection);
  const pendingBlockPush = useGameStore((s) => s.pendingBlockPush);
  const completedStars = useGameStore((s) => s.completedStars);

  const loadLevel = useGameStore((s) => s.loadLevel);
  const undo = useGameStore((s) => s.undo);
  const resetLevel = useGameStore((s) => s.resetLevel);
  const requestHint = useGameStore((s) => s.requestHint);
  const rotateCameraStep = useGameStore((s) => s.rotateCameraStep);
  const clearSelections = useGameStore((s) => s.clearSelections);
  const dismissToast = useGameStore((s) => s.dismissToast);

  const [levelDrawerOpen, setLevelDrawerOpen] = useState(false);
  const activeLevelBtnRef = useRef<HTMLButtonElement | null>(null);
  const isMuted = useSyncExternalStore(subscribeAudioMute, isAudioMuted, () => true);
  const { currentVersion, hasUpdate, manualStatus, checkNow, applyUpdate } =
    useAppUpdate();

  // Auto-scroll active level into view when opening the 10-level drawer
  useEffect(() => {
    if (!levelDrawerOpen) return;
    activeLevelBtnRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [levelDrawerOpen, level.id]);

  // Auto-dismiss reject toast after 1.8s
  useEffect(() => {
    if (!rejectToast) return;
    const timer = window.setTimeout(() => {
      dismissToast();
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [rejectToast, dismissToast]);

  // Desktop keyboard shortcuts: Z (Undo), R (Reset), Q / E (Rotate -/+ 90deg)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'z' && (!e.altKey && !e.shiftKey)) {
        e.preventDefault();
        undo();
      } else if (key === 'r' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        resetLevel();
      } else if (key === 'q' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        rotateCameraStep(-1);
      } else if (key === 'e' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        rotateCameraStep(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, resetLevel, rotateCameraStep]);

  const currentIdx = LEVELS.findIndex((l) => l.id === level.id);
  const hasNextLevel = currentIdx >= 0 && currentIdx < LEVELS.length - 1;
  const nextLevelId = hasNextLevel ? LEVELS[currentIdx + 1]!.id : null;
  const isUnsolvable = solverResult.status === 'unsolvable' && !state.isWon;
  const totalEarnedStars = LEVELS.reduce((sum, lvl) => sum + (completedStars[lvl.id] ?? 0), 0);
  const totalMaxStars = LEVELS.length * 3;

  const hintMessage = hintStep
    ? hintStep.type === 'rotatePrism'
      ? '提示：点击高亮的折光棱镜旋转'
      : hintStep.type === 'rotateSplitter'
        ? '提示：点击高亮的分光棱镜旋转'
        : hintStep.type === 'pushBlock'
          ? `提示：向${DIR_LABELS[hintStep.dir] ?? hintStep.dir}推动高亮的墨玉石`
          : '提示：前往发光的朱红终点神龛'
    : null;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between select-none">
      {/* Top Safe-Area Minimal Info Bar & Optional Update Capsule */}
      <div className="safe-top flex flex-col gap-2 px-4">
        <header className="flex items-start justify-between gap-2">
          <div className="pointer-events-auto rounded-2xl border border-[#D8CFC2]/90 bg-[#F8F5EE]/88 px-3.5 py-2 shadow-xs backdrop-blur-sm">
            <div className="flex items-baseline gap-2">
              <span className="text-[11px] font-semibold tracking-wider text-[#8C5A2B] uppercase">
                {level.id.replace('level', 'L')}
              </span>
              <h1 className="text-base font-semibold tracking-tight text-[#2B303A]">
                {level.name}
              </h1>
            </div>
            {level.subtitle && (
              <p className="text-[11px] text-[#6B645A]">{level.subtitle}</p>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <div className="pointer-events-auto flex items-center gap-2.5 rounded-2xl border border-[#D8CFC2]/90 bg-[#F8F5EE]/88 px-3 py-2 text-right shadow-xs backdrop-blur-sm">
              <div>
                <div className="text-[10px] text-[#6B645A]">步数</div>
                <div className="text-base leading-tight font-semibold text-[#2B303A]" data-testid="hud-moves">
                  {state.moves}
                </div>
              </div>
              <div className="h-6 w-px bg-[#D8CFC2]" />
              <div>
                <div className="text-[10px] text-[#8C5A2B]">三星目标</div>
                <div className="text-sm leading-tight font-semibold text-[#8C5A2B]">
                  ★ ≤ {level.parMoves}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => toggleAudioMuted()}
              data-testid="hud-mute-toggle"
              aria-pressed={isMuted}
              aria-label={isMuted ? '开启音效' : '静音'}
              title={isMuted ? '开启音效' : '静音'}
              className="pointer-events-auto flex h-10 w-10 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-2xl border border-[#D8CFC2]/90 bg-[#F8F5EE]/88 text-[#2B303A] shadow-xs backdrop-blur-sm transition active:scale-95"
            >
              {isMuted ? (
                <svg
                  viewBox="0 0 24 24"
                  className="h-4 w-4 text-[#8C8275]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M11 5 6 9H3v6h3l5 4V5Z" />
                  <path d="m22 9-6 6" />
                  <path d="m16 9 6 6" />
                </svg>
              ) : (
                <svg
                  viewBox="0 0 24 24"
                  className="h-4 w-4 text-[#8C5A2B]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M11 5 6 9H3v6h3l5 4V5Z" />
                  <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                  <path d="M18.8 5.8a9 9 0 0 1 0 12.4" />
                </svg>
              )}
            </button>
          </div>
        </header>

        {hasUpdate && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={applyUpdate}
              data-testid="update-available-banner"
              className="pointer-events-auto cursor-pointer touch-manipulation rounded-full border border-[#C86D51]/45 bg-[#F8F5EE]/95 px-3.5 py-1.5 text-xs font-medium text-[#8C5A2B] shadow-sm backdrop-blur-sm transition active:scale-95"
            >
              发现新版本 · <span className="font-semibold text-[#C86D51]">点击更新</span>
            </button>
          </div>
        )}
      </div>

      {/* Center-Bottom Contextual Banners & Floating Thumb Bar */}
      <div className="safe-bottom flex flex-col items-center gap-2 px-3">
        {/* Dead-end warning ONLY when solverStatus === 'unsolvable' */}
        {isUnsolvable && (
          <div
            role="status"
            className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#D95B43]/50 bg-[#FFF5F2]/95 px-4 py-1.5 text-xs font-medium text-[#A93C27] shadow-sm backdrop-blur-xs"
          >
            <span>当前局面已无法通关</span>
            {undoStack.length > 0 && (
              <button
                type="button"
                onClick={() => undo()}
                className="rounded-full bg-[#C86D51] px-2.5 py-0.5 text-[11px] font-medium text-white active:scale-95"
              >
                撤回一步
              </button>
            )}
          </div>
        )}

        {/* Disambiguation prompts */}
        {(pendingPrismSelection || pendingSplitterSelection) && (
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#189E8E]/40 bg-[#F3FBF9]/95 px-3.5 py-1.5 text-xs font-medium text-[#116E63] shadow-sm">
            <span>请点选地面绿环确定转镜站位</span>
            <button
              type="button"
              onClick={clearSelections}
              className="rounded-full bg-[#189E8E]/15 px-2 py-0.5 text-[11px] active:scale-95"
            >
              取消
            </button>
          </div>
        )}

        {pendingBlockPush && (
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#C86D51]/40 bg-[#FFF8F5]/95 px-3.5 py-1.5 text-xs font-medium text-[#9A4730] shadow-sm">
            <span>请点选石块旁箭标确定推动方向</span>
            <button
              type="button"
              onClick={clearSelections}
              className="rounded-full bg-[#C86D51]/15 px-2 py-0.5 text-[11px] active:scale-95"
            >
              取消
            </button>
          </div>
        )}

        {/* Solver hint capsule */}
        {hintMessage && !isUnsolvable && (
          <div className="pointer-events-auto rounded-full border border-[#E6A938]/55 bg-[#FFFBEF]/95 px-3.5 py-1.5 text-xs font-medium text-[#8C5A2B] shadow-sm">
            {hintMessage}
          </div>
        )}

        {/* 1.8s short rollback reason capsule */}
        {rejectToast && (
          <div
            role="alert"
            className="pointer-events-auto rounded-full bg-[#2B303A]/90 px-4 py-1.5 text-xs font-medium text-[#FFF9EC] shadow-md backdrop-blur-xs"
          >
            {rejectToast.message}
          </div>
        )}

        {/* iOS One-Hand Bottom Thumb Toolbar */}
        <nav
          aria-label="操作栏"
          className="pointer-events-auto flex w-full max-w-md items-center justify-between gap-1.5 rounded-2xl border border-[#D8CFC2]/90 bg-[#F8F5EE]/92 p-1.5 shadow-md backdrop-blur-md"
        >
          <button
            type="button"
            onClick={() => undo()}
            disabled={undoStack.length === 0}
            aria-label="撤回 (Z)"
            className="flex flex-1 flex-col items-center justify-center rounded-xl py-2 text-xs font-medium text-[#2B303A] transition active:scale-95 disabled:opacity-35"
          >
            <span className="text-base leading-none">↶</span>
            <span className="mt-0.5 text-[10px]">撤回</span>
          </button>

          <button
            type="button"
            onClick={() => resetLevel()}
            aria-label="重置 (R)"
            className="flex flex-1 flex-col items-center justify-center rounded-xl py-2 text-xs font-medium text-[#2B303A] transition active:scale-95"
          >
            <span className="text-base leading-none">↺</span>
            <span className="mt-0.5 text-[10px]">重置</span>
          </button>

          <button
            type="button"
            onClick={() => requestHint()}
            aria-label="提示"
            className={`flex flex-1 flex-col items-center justify-center rounded-xl py-2 text-xs font-medium transition active:scale-95 ${
              isUnsolvable
                ? 'bg-[#D95B43]/15 text-[#A93C27]'
                : 'text-[#8C5A2B]'
            }`}
          >
            <span className="text-base leading-none">{isUnsolvable ? '!' : '✦'}</span>
            <span className="mt-0.5 text-[10px]">{isUnsolvable ? '死局' : '提示'}</span>
          </button>

          <div className="h-7 w-px bg-[#D8CFC2]" />

          <button
            type="button"
            onClick={() => rotateCameraStep(-1)}
            aria-label="向左旋转 90° (Q)"
            className="flex flex-1 flex-col items-center justify-center rounded-xl py-2 text-xs font-medium text-[#2B303A] transition active:scale-95"
          >
            <span className="text-base leading-none">⟲</span>
            <span className="mt-0.5 text-[10px]">左转</span>
          </button>

          <button
            type="button"
            onClick={() => rotateCameraStep(1)}
            aria-label="向右旋转 90° (E)"
            className="flex flex-1 flex-col items-center justify-center rounded-xl py-2 text-xs font-medium text-[#2B303A] transition active:scale-95"
          >
            <span className="text-base leading-none">⟳</span>
            <span className="mt-0.5 text-[10px]">右转</span>
          </button>

          <button
            type="button"
            onClick={() => setLevelDrawerOpen((v) => !v)}
            aria-label="选关"
            className="flex flex-1 flex-col items-center justify-center rounded-xl bg-[#EDE8DF] py-2 text-xs font-medium text-[#2B303A] transition active:scale-95"
          >
            <span className="text-base leading-none">☷</span>
            <span className="mt-0.5 text-[10px]">选关</span>
          </button>
        </nav>
      </div>

      {/* Compact 10-Level Chapter Picker Modal Sheet */}
      {levelDrawerOpen && (
        <div
          className="pointer-events-auto fixed inset-0 z-50 flex items-end justify-center bg-[#2B303A]/45 p-3 backdrop-blur-xs sm:items-center"
          onClick={() => setLevelDrawerOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="选择关卡"
        >
          <div
            className="safe-bottom flex max-h-[85dvh] w-full max-w-sm flex-col rounded-2xl border border-[#D8CFC2] bg-[#F8F5EE] p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-[#2B303A]">棱镜枯山水 · 选关</h2>
                <span
                  data-testid="drawer-total-stars"
                  className="rounded-full bg-[#EDE8DF] px-2 py-0.5 text-xs font-semibold text-[#8C5A2B]"
                >
                  ★ {totalEarnedStars} / {totalMaxStars}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLevelDrawerOpen(false)}
                className="rounded-lg px-2 py-1 text-xs text-[#6B645A] active:scale-95"
              >
                关闭
              </button>
            </div>

            <div className="min-h-0 max-h-[60dvh] flex-1 space-y-3 overflow-y-auto overscroll-contain pr-0.5">
              {LEVEL_CHAPTERS.map((chapter) => {
                const chapterLevels = LEVELS.slice(chapter.startIdx, chapter.endIdx + 1);
                if (chapterLevels.length === 0) return null;
                return (
                  <section key={chapter.id} aria-label={`${chapter.label} ${chapter.title}`}>
                    <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-semibold tracking-wide text-[#8C5A2B]">
                      <span>{chapter.label}</span>
                      <span className="text-[#C7BEB0]">·</span>
                      <span className="text-[#6B645A]">{chapter.title}</span>
                    </div>
                    <div className="space-y-1.5">
                      {chapterLevels.map((lvl, localIdx) => {
                        const globalIdx = chapter.startIdx + localIdx;
                        const levelNum = String(globalIdx + 1).padStart(2, '0');
                        const earned = completedStars[lvl.id] ?? 0;
                        const active = lvl.id === level.id;
                        return (
                          <button
                            key={lvl.id}
                            ref={active ? activeLevelBtnRef : undefined}
                            type="button"
                            data-testid={`level-option-${lvl.id}`}
                            onClick={() => {
                              loadLevel(lvl.id);
                              setLevelDrawerOpen(false);
                            }}
                            className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition active:scale-[0.98] ${
                              active
                                ? 'border-[#C86D51] bg-[#FFF8F5]'
                                : 'border-[#D8CFC2] bg-white'
                            }`}
                          >
                            <div>
                              <div className="text-sm font-semibold text-[#2B303A]">
                                {levelNum} · {lvl.name}
                              </div>
                              <div className="text-[11px] text-[#6B645A]">
                                {lvl.subtitle ?? lvl.id} · 三星 ≤ {lvl.parMoves} 步
                              </div>
                            </div>
                            <div className="flex gap-0.5 text-base">
                              {[1, 2, 3].map((s) => (
                                <span
                                  key={s}
                                  className={s <= earned ? 'text-[#E6A938]' : 'text-[#D8CFC2]'}
                                >
                                  ★
                                </span>
                              ))}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>

            <div className="mt-3 shrink-0 space-y-2 border-t border-[#E3DDD1] pt-2.5 text-[11px] text-[#6B645A]">
              <div className="flex items-center justify-between">
                <span>单指拖动旋转 · 双指缩放 · 轻点交互</span>
                {showDebug2DEntry && (
                  <a
                    href="?debug=1"
                    className="font-medium text-[#8C5A2B] underline underline-offset-2"
                  >
                    2D 调试
                  </a>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[10px] text-[#8C8275]">
                  v{currentVersion}
                </span>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {hasUpdate && (
                    <button
                      type="button"
                      onClick={applyUpdate}
                      className="cursor-pointer touch-manipulation rounded-lg border border-[#C86D51]/50 bg-[#FFF8F5] px-2.5 py-1 text-[11px] font-medium text-[#C86D51] transition active:scale-95"
                    >
                      点击更新
                    </button>
                  )}
                  {manualStatus === 'up-to-date' && (
                    <span role="status" className="text-[11px] font-medium text-[#189E8E]">
                      已是最新版本
                    </span>
                  )}
                  {manualStatus === 'offline' && (
                    <span
                      role="status"
                      data-testid="update-offline-status"
                      className="text-[11px] font-medium text-[#8C5A2B]"
                    >
                      当前离线，已启用本地缓存游玩
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => void checkNow()}
                    disabled={manualStatus === 'checking'}
                    className="cursor-pointer touch-manipulation rounded-lg border border-[#D8CFC2] bg-white px-2.5 py-1 text-[11px] font-medium text-[#2B303A] transition active:scale-95 disabled:opacity-50"
                  >
                    {manualStatus === 'checking' ? '检查中…' : '检查更新'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Directly bundled WinModal (never lazy-loaded) */}
      {state.isWon && isIdle && (
        <WinModal
          level={level}
          moves={state.moves}
          hasNextLevel={hasNextLevel}
          onReplay={() => resetLevel()}
          onNextLevel={() => {
            if (nextLevelId) loadLevel(nextLevelId);
          }}
          onOpenLevelSelect={() => setLevelDrawerOpen(true)}
        />
      )}
    </div>
  );
}
