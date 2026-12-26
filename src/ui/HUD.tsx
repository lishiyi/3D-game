import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { isAudioMuted, subscribeAudioMute, toggleAudioMuted } from '../audio/client';
import { LEVELS } from '../levels';
import { getSceneTheme, type ThemeId } from '../scene/themes';
import { useGameStore } from '../store/useGameStore';
import { ThemeIcon } from './ThemeIcon';
import { WinModal } from './WinModal';
import { useAppUpdate } from './useAppUpdate';

const LazyLevelDrawerModal = lazy(() =>
  import('./LevelDrawerModal').then((mod) => ({ default: mod.LevelDrawerModal })),
);

const DIR_LABELS: Record<string, string> = {
  N: '北',
  E: '东',
  S: '南',
  W: '西',
};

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
  const showCover = useGameStore((s) => s.showCover);
  const themeId = useGameStore((s) => s.theme);
  const levelDrawerOpen = useGameStore((s) => s.levelDrawerOpen);
  const undoStack = useGameStore((s) => s.undoStack);
  const solverResult = useGameStore((s) => s.solverResult);
  const rejectToast = useGameStore((s) => s.rejectToast);
  const hintStep = useGameStore((s) => s.hintStep);
  const beamPreview = useGameStore((s) => s.beamPreview);
  const pendingPrismSelection = useGameStore((s) => s.pendingPrismSelection);
  const pendingSplitterSelection = useGameStore((s) => s.pendingSplitterSelection);
  const pendingVerticalPrismSelection = useGameStore((s) => s.pendingVerticalPrismSelection);
  const pendingBlockPush = useGameStore((s) => s.pendingBlockPush);
  const bestMoves = useGameStore((s) => s.bestMoves);
  const lastWinSummary = useGameStore((s) => s.lastWinSummary);

  const loadLevel = useGameStore((s) => s.loadLevel);
  const undo = useGameStore((s) => s.undo);
  const resetLevel = useGameStore((s) => s.resetLevel);
  const requestHint = useGameStore((s) => s.requestHint);
  const rotateCameraStep = useGameStore((s) => s.rotateCameraStep);
  const clearSelections = useGameStore((s) => s.clearSelections);
  const dismissToast = useGameStore((s) => s.dismissToast);
  const setLevelDrawerOpen = useGameStore((s) => s.setLevelDrawerOpen);
  const cycleTheme = useGameStore((s) => s.cycleTheme);

  const [themeToast, setThemeToast] = useState<string | null>(null);
  const themeToastTimerRef = useRef<number | null>(null);
  const isMuted = useSyncExternalStore(subscribeAudioMute, isAudioMuted, () => true);
  const { currentVersion, hasUpdate, manualStatus, checkNow, applyUpdate } = useAppUpdate();

  const theme = getSceneTheme(themeId);

  const showThemeFeedback = (nextId: ThemeId) => {
    setThemeToast(getSceneTheme(nextId).fullName);
    if (themeToastTimerRef.current !== null) {
      window.clearTimeout(themeToastTimerRef.current);
    }
    themeToastTimerRef.current = window.setTimeout(() => {
      setThemeToast(null);
      themeToastTimerRef.current = null;
    }, 1400);
  };

  useEffect(() => {
    return () => {
      if (themeToastTimerRef.current !== null) {
        window.clearTimeout(themeToastTimerRef.current);
      }
    };
  }, []);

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
      if (showCover) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.altKey && !e.shiftKey) {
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
  }, [showCover, undo, resetLevel, rotateCameraStep]);

  const currentIdx = LEVELS.findIndex((l) => l.id === level.id);
  const hasNextLevel = currentIdx >= 0 && currentIdx < LEVELS.length - 1;
  const nextLevelId = hasNextLevel ? LEVELS[currentIdx + 1]!.id : null;
  const isUnsolvable = solverResult.status === 'unsolvable' && !state.isWon;

  const hintMessage = hintStep
    ? hintStep.type === 'rotatePrism'
      ? '提示：点击高亮的折光棱镜旋转'
      : hintStep.type === 'rotateSplitter'
        ? '提示：点击高亮的分光棱镜旋转'
        : hintStep.type === 'rotateVerticalPrism'
          ? '提示：点击高亮的竖直折光镜旋转'
          : hintStep.type === 'pushBlock'
            ? `提示：向${DIR_LABELS[hintStep.dir] ?? hintStep.dir}推动高亮的墨玉石`
            : '提示：前往发光的朱红终点神龛'
    : null;

  const winBestMoves =
    lastWinSummary && lastWinSummary.levelId === level.id
      ? lastWinSummary.bestMoves
      : Math.min(state.moves, bestMoves[level.id] ?? state.moves);
  const winIsNewBest =
    lastWinSummary && lastWinSummary.levelId === level.id ? lastWinSummary.isNewBestMoves : false;
  const winIsOptimal =
    lastWinSummary && lastWinSummary.levelId === level.id
      ? lastWinSummary.isOptimal
      : state.moves <= level.parMoves;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between select-none">
      {/* Top Safe-Area Minimal Info Bar & Contextual Capsules */}
      {!showCover && (
        <div className="safe-top flex flex-col gap-2 px-3.5">
          <header className="flex items-start justify-between gap-1.5">
            <div
              className={`pointer-events-auto rounded-2xl border px-3 py-1.5 shadow-xs backdrop-blur-sm transition-colors duration-300 ${theme.ui.surface}`}
            >
              <div className="flex items-baseline gap-1.5">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${theme.ui.accent}`}>
                  {level.id.replace('level', 'L')}
                </span>
                <h1 className={`text-[15px] font-semibold tracking-tight ${theme.ui.textPrimary}`}>
                  {level.name}
                </h1>
              </div>
              {level.subtitle && (
                <p className={`text-[11px] ${theme.ui.textSecondary}`}>{level.subtitle}</p>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <div
                className={`pointer-events-auto flex items-center gap-2 rounded-2xl border px-2.5 py-1.5 text-right shadow-xs backdrop-blur-sm transition-colors duration-300 ${theme.ui.surface}`}
              >
                <div>
                  <div className={`text-[10px] ${theme.ui.textSecondary}`}>步数</div>
                  <div
                    className={`text-sm leading-tight font-semibold ${theme.ui.textPrimary}`}
                    data-testid="hud-moves"
                  >
                    {state.moves}
                  </div>
                </div>
                <div className={`h-5 w-px ${theme.isDark ? 'bg-white/15' : 'bg-[#D8CFC2]'}`} />
                <div>
                  <div className={`text-[10px] ${theme.ui.accent}`}>三星</div>
                  <div className={`text-xs leading-tight font-semibold ${theme.ui.accent}`}>
                    ★ ≤ {level.parMoves}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  const next = cycleTheme();
                  showThemeFeedback(next);
                }}
                data-testid="hud-theme-toggle"
                data-theme={themeId}
                aria-label={`切换光影皮肤（当前：${theme.fullName}）`}
                title={`光影皮肤：${theme.fullName}`}
                className={`pointer-events-auto flex h-9 w-9 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-2xl border shadow-xs backdrop-blur-sm transition active:scale-95 ${theme.ui.surface} ${theme.ui.accent}`}
              >
                <ThemeIcon themeId={themeId} className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => toggleAudioMuted()}
                data-testid="hud-mute-toggle"
                aria-pressed={isMuted}
                aria-label={isMuted ? '开启音效' : '静音'}
                title={isMuted ? '开启音效' : '静音'}
                className={`pointer-events-auto flex h-9 w-9 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-2xl border shadow-xs backdrop-blur-sm transition active:scale-95 ${theme.ui.surface} ${theme.ui.textPrimary}`}
              >
                {isMuted ? (
                  <svg
                    viewBox="0 0 24 24"
                    className={`h-4 w-4 ${theme.ui.textSecondary}`}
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
                    className={`h-4 w-4 ${theme.ui.accent}`}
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

          {beamPreview && (
            <div className="flex justify-center">
              <div
                role="status"
                data-testid="beam-preview-capsule"
                className="pointer-events-none rounded-full border border-[#5CE1E6]/60 bg-[#1B2A38]/88 px-3.5 py-1 text-xs font-medium text-[#E7FDFF] shadow-sm backdrop-blur-sm"
              >
                预演下一转光路 · 松手取消
              </div>
            </div>
          )}

          {themeToast && !beamPreview && (
            <div className="flex justify-center">
              <div
                role="status"
                data-testid="theme-toast"
                className={`pointer-events-none rounded-full border px-3 py-1 text-xs font-medium shadow-xs backdrop-blur-sm ${theme.ui.surface} ${theme.ui.textPrimary}`}
              >
                {themeToast}
              </div>
            </div>
          )}

          {hasUpdate && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={applyUpdate}
                data-testid="update-available-banner"
                className={`pointer-events-auto cursor-pointer touch-manipulation rounded-full border border-[#C86D51]/55 px-3.5 py-1.5 text-xs font-medium shadow-sm backdrop-blur-sm transition active:scale-95 ${theme.ui.surface} ${theme.ui.accent}`}
              >
                发现新版本 · <span className="font-semibold text-[#C86D51]">点击更新</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Center-Bottom Contextual Banners & Floating Thumb Bar */}
      {!showCover && (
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
          {(pendingPrismSelection || pendingSplitterSelection || pendingVerticalPrismSelection) && (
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
              <span>请点选箭标或目标格推动石块</span>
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
            className={`pointer-events-auto flex w-full max-w-md items-center justify-between gap-1.5 rounded-2xl border p-1.5 shadow-md backdrop-blur-md transition-colors duration-300 ${theme.ui.surface}`}
          >
            <button
              type="button"
              onClick={() => undo()}
              disabled={undoStack.length === 0}
              aria-label="撤回 (Z)"
              className={`flex flex-1 flex-col items-center justify-center rounded-xl py-2 text-xs font-medium transition active:scale-95 disabled:opacity-35 ${theme.ui.textPrimary}`}
            >
              <span className="text-base leading-none">↶</span>
              <span className="mt-0.5 text-[10px]">撤回</span>
            </button>

            <button
              type="button"
              onClick={() => resetLevel()}
              aria-label="重置 (R)"
              className={`flex flex-1 flex-col items-center justify-center rounded-xl py-2 text-xs font-medium transition active:scale-95 ${theme.ui.textPrimary}`}
            >
              <span className="text-base leading-none">↺</span>
              <span className="mt-0.5 text-[10px]">重置</span>
            </button>

            <button
              type="button"
              onClick={() => requestHint()}
              aria-label="提示"
              className={`flex flex-1 flex-col items-center justify-center rounded-xl py-2 text-xs font-medium transition active:scale-95 ${
                isUnsolvable ? 'bg-[#D95B43]/15 text-[#E87158]' : theme.ui.accent
              }`}
            >
              <span className="text-base leading-none">{isUnsolvable ? '!' : '✦'}</span>
              <span className="mt-0.5 text-[10px]">{isUnsolvable ? '死局' : '提示'}</span>
            </button>

            <div className={`h-7 w-px ${theme.isDark ? 'bg-white/15' : 'bg-[#D8CFC2]'}`} />

            <button
              type="button"
              onClick={() => rotateCameraStep(-1)}
              aria-label="向左旋转 90° (Q)"
              className={`flex flex-1 flex-col items-center justify-center rounded-xl py-2 text-xs font-medium transition active:scale-95 ${theme.ui.textPrimary}`}
            >
              <span className="text-base leading-none">⟲</span>
              <span className="mt-0.5 text-[10px]">左转</span>
            </button>

            <button
              type="button"
              onClick={() => rotateCameraStep(1)}
              aria-label="向右旋转 90° (E)"
              className={`flex flex-1 flex-col items-center justify-center rounded-xl py-2 text-xs font-medium transition active:scale-95 ${theme.ui.textPrimary}`}
            >
              <span className="text-base leading-none">⟳</span>
              <span className="mt-0.5 text-[10px]">右转</span>
            </button>

            <button
              type="button"
              onClick={() => setLevelDrawerOpen(!levelDrawerOpen)}
              aria-label="选关"
              className={`flex flex-1 flex-col items-center justify-center rounded-xl py-2 text-xs font-medium transition active:scale-95 ${theme.ui.surfaceMuted} ${theme.ui.textPrimary}`}
            >
              <span className="text-base leading-none">☷</span>
              <span className="mt-0.5 text-[10px]">选关</span>
            </button>
          </nav>
        </div>
      )}

      {/* Lazy-loaded 10-Level Chapter Picker Modal Sheet */}
      {levelDrawerOpen && (
        <Suspense fallback={null}>
          <LazyLevelDrawerModal
            showDebug2DEntry={showDebug2DEntry}
            currentVersion={currentVersion}
            hasUpdate={hasUpdate}
            manualStatus={manualStatus}
            checkNow={checkNow}
            applyUpdate={applyUpdate}
            onClose={() => setLevelDrawerOpen(false)}
          />
        </Suspense>
      )}

      {/* Directly bundled WinModal (never lazy-loaded) */}
      {!showCover && state.isWon && isIdle && (
        <WinModal
          level={level}
          moves={state.moves}
          bestMoves={winBestMoves}
          isNewBestMoves={winIsNewBest}
          isOptimal={winIsOptimal}
          themeId={themeId}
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
