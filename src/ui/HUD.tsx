import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { AUDIO_MODE_META, getAudioMode, type AudioMode } from '../audio/client';
import { LEVELS } from '../levels';
import { getSceneTheme, type ThemeId } from '../scene/themes';
import { isDebugModeUrl, isTestModeUrl } from '../store/persistence';
import { useGameStore } from '../store/useGameStore';
import { AudioIcon } from './AudioIcon';
import { getOnboardingGuide, isMechanicTipLevel } from './onboarding';
import { ThemeIcon } from './ThemeIcon';
import { WinModal } from './WinModal';
import { useAppUpdate } from './useAppUpdate';
import { useGameHotkeys } from './useGameHotkeys';

const LazyLevelDrawerModal = lazy(() =>
  import('./LevelDrawerModal').then((mod) => ({ default: mod.LevelDrawerModal })),
);
const LazyMechanicTipCard = lazy(() =>
  import('./MechanicTipCard').then((mod) => ({ default: mod.MechanicTipCard })),
);
const LazyOnboardingGuideBubble = lazy(() =>
  import('./MechanicTipCard').then((mod) => ({ default: mod.OnboardingGuideBubble })),
);
const LazyFinaleShowcaseOverlay = lazy(() =>
  import('./FinaleShowcaseOverlay').then((mod) => ({ default: mod.FinaleShowcaseOverlay })),
);

const DIR_LABELS: Record<string, string> = {
  N: '北',
  E: '东',
  S: '南',
  W: '西',
};

function canShowDebug2DEntry(): boolean {
  if (import.meta.env.DEV) return true;
  return isDebugModeUrl();
}

export interface HUDProps {
  showDebug2DEntry?: boolean;
}

export function HUD({ showDebug2DEntry = canShowDebug2DEntry() }: HUDProps) {
  const level = useGameStore((s) => s.level);
  const state = useGameStore((s) => s.state);
  const world = useGameStore((s) => s.world);
  const isIdle = useGameStore((s) => s.isIdle);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const showCover = useGameStore((s) => s.showCover);
  const finalePhase = useGameStore((s) => s.finalePhase);
  const themeId = useGameStore((s) => s.theme);
  const bgmEnabled = useGameStore((s) => s.bgmEnabled);
  const sfxEnabled = useGameStore((s) => s.sfxEnabled);
  const levelDrawerOpen = useGameStore((s) => s.levelDrawerOpen);
  const undoStack = useGameStore((s) => s.undoStack);
  const resetRecoverableSeq = useGameStore((s) => s.resetRecoverableSeq);
  const solverResult = useGameStore((s) => s.solverResult);
  const rejectToast = useGameStore((s) => s.rejectToast);
  const hasPushedInLevel = useGameStore((s) => s.hasPushedInLevel);
  const hintStep = useGameStore((s) => s.hintStep);
  const hintTier = useGameStore((s) => s.hintTier);
  const usedExplicitHint = useGameStore((s) => s.usedExplicitHint);
  const seenTips = useGameStore((s) => s.seenTips);
  const dismissedOnboarding = useGameStore((s) => s.dismissedOnboarding);
  const beamPreview = useGameStore((s) => s.beamPreview);
  const pendingPrismSelection = useGameStore((s) => s.pendingPrismSelection);
  const pendingSplitterSelection = useGameStore((s) => s.pendingSplitterSelection);
  const pendingVerticalPrismSelection = useGameStore((s) => s.pendingVerticalPrismSelection);
  const pendingBlockPush = useGameStore((s) => s.pendingBlockPush);
  const completedStars = useGameStore((s) => s.completedStars);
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
  const cycleAudioMode = useGameStore((s) => s.cycleAudioMode);
  const markTipSeen = useGameStore((s) => s.markTipSeen);
  const dismissOnboarding = useGameStore((s) => s.dismissOnboarding);

  const [themeToast, setThemeToast] = useState<string | null>(null);
  const [audioToast, setAudioToast] = useState<string | null>(null);
  const [resetToastVisible, setResetToastVisible] = useState(false);
  const themeToastTimerRef = useRef<number | null>(null);
  const audioToastTimerRef = useRef<number | null>(null);
  const resetToastTimerRef = useRef<number | null>(null);
  const lastSeenResetSeqRef = useRef(resetRecoverableSeq);
  const audioMode = getAudioMode(bgmEnabled, sfxEnabled);
  const audioMeta = AUDIO_MODE_META[audioMode];
  const { currentVersion, hasUpdate, manualStatus, checkNow, applyUpdate } = useAppUpdate();

  const theme = getSceneTheme(themeId);
  const isTestMode = isTestModeUrl();
  const isDebugMode = isDebugModeUrl();

  const currentIdx = LEVELS.findIndex((l) => l.id === level.id);
  const hasNextLevel = currentIdx >= 0 && currentIdx < LEVELS.length - 1;
  const nextLevel = hasNextLevel ? LEVELS[currentIdx + 1]! : null;
  const nextLevelId = nextLevel?.id ?? null;

  const showThemeFeedback = (nextId: ThemeId) => {
    setAudioToast(null);
    setThemeToast(getSceneTheme(nextId).fullName);
    if (themeToastTimerRef.current !== null) {
      window.clearTimeout(themeToastTimerRef.current);
    }
    themeToastTimerRef.current = window.setTimeout(() => {
      setThemeToast(null);
      themeToastTimerRef.current = null;
    }, 1400);
  };

  const showAudioFeedback = (nextMode: AudioMode) => {
    if (isTestMode || deterministicMode) return;
    setThemeToast(null);
    setAudioToast(AUDIO_MODE_META[nextMode].toastText);
    if (audioToastTimerRef.current !== null) {
      window.clearTimeout(audioToastTimerRef.current);
    }
    audioToastTimerRef.current = window.setTimeout(() => {
      setAudioToast(null);
      audioToastTimerRef.current = null;
    }, 1400);
  };

  useEffect(() => {
    if (resetRecoverableSeq === lastSeenResetSeqRef.current) return;
    lastSeenResetSeqRef.current = resetRecoverableSeq;
    if (isTestMode || deterministicMode) return;
    setResetToastVisible(true);
    if (resetToastTimerRef.current !== null) {
      window.clearTimeout(resetToastTimerRef.current);
    }
    resetToastTimerRef.current = window.setTimeout(() => {
      setResetToastVisible(false);
      resetToastTimerRef.current = null;
    }, 2400);
  }, [resetRecoverableSeq, isTestMode, deterministicMode]);

  useEffect(() => {
    if (state.moves > 0 || undoStack.length === 0) {
      setResetToastVisible(false);
    }
  }, [state.moves, undoStack.length]);

  useEffect(() => {
    return () => {
      if (themeToastTimerRef.current !== null) {
        window.clearTimeout(themeToastTimerRef.current);
      }
      if (audioToastTimerRef.current !== null) {
        window.clearTimeout(audioToastTimerRef.current);
      }
      if (resetToastTimerRef.current !== null) {
        window.clearTimeout(resetToastTimerRef.current);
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

  // Desktop keyboard shortcuts (Z/Backspace, R, Q/E, H, Esc, Enter/Space)
  useGameHotkeys(nextLevelId);

  const totalEarnedStars = LEVELS.reduce((sum, lvl) => sum + (completedStars[lvl.id] ?? 0), 0);
  const clearedCount = LEVELS.filter(
    (lvl) => (completedStars[lvl.id] ?? 0) > 0 || bestMoves[lvl.id] !== undefined,
  ).length;
  const isUnsolvable = solverResult.status === 'unsolvable' && !state.isWon;

  const onboardingGuide = getOnboardingGuide({
    level,
    world,
    isWon: state.isWon,
    showCover,
    isTestMode,
    deterministicMode,
    hasPushedInLevel,
    completedStars,
    bestMoves,
    seenTips,
    dismissedOnboarding,
  });

  const mechanicTipLevelId =
    !showCover &&
    !isTestMode &&
    !deterministicMode &&
    !isDebugMode &&
    !state.isWon &&
    !seenTips[level.id] &&
    isMechanicTipLevel(level.id)
      ? level.id
      : null;

  const canMountOnboarding =
    !showCover &&
    !isTestMode &&
    !deterministicMode &&
    (level.id === 'level01' || level.id === 'level02');

  const hintedBlock =
    hintStep?.type === 'pushBlock'
      ? state.blocks.find((b) => b.id === hintStep.blockId)
      : undefined;
  const hintedBlockLabel = hintedBlock?.kind === 'mirrorSlash' || hintedBlock?.kind === 'mirrorBackslash'
    ? '游镜石'
    : '墨玉石';

  const hintMessage =
    hintStep && hintTier === 1
      ? hintStep.type === 'pushBlock'
        ? `提示 1/2（免费）：试着推动高亮的${hintedBlockLabel} · 再点看具体步法（封顶 2 星）`
        : hintStep.type === 'moveToGoal'
          ? '提示 1/2（免费）：通路已通，试着前往高亮目标 · 再点看具体步法（封顶 2 星）'
          : '提示 1/2（免费）：试着操作高亮的机关 · 再点看具体步法（封顶 2 星）'
      : hintStep && hintTier === 2
        ? hintStep.type === 'rotatePrism'
          ? '提示 2/2：站至绿环并旋转高亮折光棱镜 · 本局最高 2 星'
          : hintStep.type === 'rotateSplitter'
            ? '提示 2/2：站至绿环并旋转高亮分光棱镜 · 本局最高 2 星'
            : hintStep.type === 'rotateVerticalPrism'
              ? '提示 2/2：站至绿环并旋转高亮竖直折光镜 · 本局最高 2 星'
              : hintStep.type === 'pushBlock'
                ? `提示 2/2：将高亮${hintedBlockLabel}向${DIR_LABELS[hintStep.dir] ?? hintStep.dir}方向推动 1 格 · 本局最高 2 星`
                : '提示 2/2：前往发光的朱红鸟居终点即可通关 · 本局最高 2 星'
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
  const winEarnedStars =
    lastWinSummary && lastWinSummary.levelId === level.id ? lastWinSummary.earnedStars : undefined;
  const winUsedExplicitHint =
    lastWinSummary && lastWinSummary.levelId === level.id
      ? lastWinSummary.usedExplicitHint
      : usedExplicitHint;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between select-none">
      {/* Top Safe-Area Minimal Info Bar & Contextual Capsules */}
      {!showCover && finalePhase === 'idle' && (
        <div className="safe-top flex flex-col gap-2 px-3.5">
          <header className="flex items-start justify-between gap-1.5">
            <div
              className={`pointer-events-auto rounded-2xl border px-3 py-1.5 shadow-xs backdrop-blur-sm transition-colors duration-300 ${theme.ui.surface}`}
            >
              <div className="flex items-baseline gap-1.5">
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${theme.ui.accent}`}>
                  {level.finaleAct === 1
                    ? '终章·一'
                    : level.finaleAct === 2
                      ? '终章·二'
                      : level.finaleAct === 3
                        ? '终章·三'
                        : level.id.replace('level', 'L')}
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
                  <div className={`text-[10px] ${theme.ui.accent}`}>
                    {usedExplicitHint ? '封顶★★' : '三星'}
                  </div>
                  <div
                    data-testid={usedExplicitHint ? 'hud-hint-cap-badge' : undefined}
                    className={`text-xs leading-tight font-semibold ${theme.ui.accent}`}
                  >
                    {usedExplicitHint ? '★★ 封顶' : `★ ≤ ${level.parMoves}`}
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
                onClick={() => {
                  const nextMode = cycleAudioMode();
                  showAudioFeedback(nextMode);
                }}
                data-testid="hud-mute-toggle"
                data-audio-mode={audioMode}
                aria-pressed={audioMode === 'muted'}
                aria-label={audioMeta.ariaLabel}
                title={audioMeta.title}
                className={`pointer-events-auto flex h-9 w-9 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-2xl border shadow-xs backdrop-blur-sm transition active:scale-95 ${theme.ui.surface} ${theme.ui.textPrimary}`}
              >
                <AudioIcon
                  mode={audioMode}
                  className={`h-4 w-4 ${
                    audioMode === 'muted'
                      ? theme.ui.textSecondary
                      : audioMode === 'sfx-only'
                        ? theme.ui.textPrimary
                        : theme.ui.accent
                  }`}
                />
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

          {audioToast && !themeToast && !beamPreview && (
            <div className="flex justify-center">
              <div
                role="status"
                data-testid="audio-toast"
                className={`pointer-events-none rounded-full border px-3 py-1 text-xs font-medium shadow-xs backdrop-blur-sm ${theme.ui.surface} ${theme.ui.textPrimary}`}
              >
                {audioToast}
              </div>
            </div>
          )}

          {!beamPreview && !themeToast && !audioToast && canMountOnboarding && (
            <Suspense fallback={null}>
              <LazyOnboardingGuideBubble
                guide={onboardingGuide}
                theme={theme}
                onDismiss={dismissOnboarding}
              />
            </Suspense>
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

      {/* Center-Bottom Contextual Banners & Floating Thumb Bar (hidden once won so celebration & drawer breathe) */}
      {!showCover && !state.isWon && finalePhase === 'idle' && (
        <div className="safe-bottom flex flex-col items-center gap-2 px-3">
          {/* Dead-end warning ONLY when solverStatus === 'unsolvable' */}
          {isUnsolvable && (
            <div
              role="status"
              data-testid="hud-unsolvable-banner"
              onPointerDown={(e) => e.stopPropagation()}
              className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#D95B43]/50 bg-[#FFF5F2]/95 px-4 py-1.5 text-xs font-medium text-[#A93C27] shadow-sm backdrop-blur-xs"
            >
              <span>当前已无解，建议撤回或重置</span>
              {undoStack.length > 0 && (
                <button
                  type="button"
                  onClick={() => undo()}
                  className="cursor-pointer touch-manipulation rounded-full bg-[#C86D51] px-2.5 py-0.5 text-[11px] font-medium text-white active:scale-95"
                >
                  撤回一步
                </button>
              )}
            </div>
          )}

          {/* Disambiguation prompts */}
          {(pendingPrismSelection || pendingSplitterSelection || pendingVerticalPrismSelection) && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#189E8E]/40 bg-[#F3FBF9]/95 px-3.5 py-1.5 text-xs font-medium text-[#116E63] shadow-sm"
            >
              <span>请点选地面绿环确定转镜站位</span>
              <button
                type="button"
                onClick={clearSelections}
                className="cursor-pointer touch-manipulation rounded-full bg-[#189E8E]/15 px-2 py-0.5 text-[11px] active:scale-95"
              >
                取消
              </button>
            </div>
          )}

          {pendingBlockPush && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#C86D51]/40 bg-[#FFF8F5]/95 px-3.5 py-1.5 text-xs font-medium text-[#9A4730] shadow-sm"
            >
              <span>请点选箭标或目标格推动石块</span>
              <button
                type="button"
                onClick={clearSelections}
                className="cursor-pointer touch-manipulation rounded-full bg-[#C86D51]/15 px-2 py-0.5 text-[11px] active:scale-95"
              >
                取消
              </button>
            </div>
          )}

          {/* Two-tier solver hint capsule */}
          {hintMessage && !isUnsolvable && (
            <div
              role="status"
              data-testid="hud-hint-capsule"
              data-hint-tier={hintTier}
              className="pointer-events-none max-w-md rounded-2xl border border-[#E6A938]/55 bg-[#FFFBEF]/95 px-3.5 py-1.5 text-center text-xs font-medium text-[#8C5A2B] shadow-sm backdrop-blur-xs"
            >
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

          {/* Undoable reset recovery hint */}
          {resetToastVisible && !rejectToast && undoStack.length > 0 && (
            <div
              role="status"
              data-testid="hud-reset-recovery-toast"
              onPointerDown={(e) => e.stopPropagation()}
              className={`pointer-events-auto flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium shadow-sm backdrop-blur-xs ${theme.ui.surface} ${theme.ui.textPrimary}`}
            >
              <span>已重置本关</span>
              <button
                type="button"
                onClick={() => undo()}
                className="cursor-pointer touch-manipulation rounded-full bg-[#C86D51] px-2.5 py-0.5 text-[11px] font-medium text-white active:scale-95"
              >
                撤回恢复
              </button>
            </div>
          )}

          {/* First-appearance new mechanic tip card (L04 / L05 / L11, lazy-loaded) */}
          {mechanicTipLevelId && (
            <Suspense fallback={null}>
              <LazyMechanicTipCard
                levelId={mechanicTipLevelId}
                theme={theme}
                onAcknowledge={() => markTipSeen(mechanicTipLevelId)}
              />
            </Suspense>
          )}

          {/* iOS One-Hand Bottom Thumb Toolbar */}
          <nav
            aria-label="操作栏"
            onPointerDown={(e) => e.stopPropagation()}
            className={`pointer-events-auto flex w-full max-w-md items-center justify-between gap-1.5 rounded-2xl border p-1.5 shadow-md backdrop-blur-md transition-colors duration-300 ${theme.ui.surface}`}
          >
            <button
              type="button"
              onClick={() => undo()}
              disabled={undoStack.length === 0}
              aria-label="撤回 (Z)"
              className={`flex flex-1 cursor-pointer touch-manipulation flex-col items-center justify-center rounded-xl py-2 text-xs font-medium transition active:scale-95 disabled:cursor-default disabled:opacity-35 ${theme.ui.textPrimary}`}
            >
              <span className="text-base leading-none">↶</span>
              <span className="mt-0.5 text-[10px]">撤回</span>
            </button>

            <button
              type="button"
              onClick={() => resetLevel()}
              aria-label="重置 (R)"
              className={`flex flex-1 cursor-pointer touch-manipulation flex-col items-center justify-center rounded-xl py-2 text-xs font-medium transition active:scale-95 ${theme.ui.textPrimary}`}
            >
              <span className="text-base leading-none">↺</span>
              <span className="mt-0.5 text-[10px]">重置</span>
            </button>

            <button
              type="button"
              data-testid="hud-hint-btn"
              onClick={() => requestHint()}
              aria-label={
                isUnsolvable
                  ? '当前已无解'
                  : hintTier === 1
                    ? '查看明细提示（封顶 2 星）'
                    : '提示 (H)'
              }
              className={`flex flex-1 cursor-pointer touch-manipulation flex-col items-center justify-center rounded-xl py-2 text-xs font-medium transition active:scale-95 ${
                isUnsolvable
                  ? 'bg-[#D95B43]/15 text-[#E87158]'
                  : hintTier === 1
                    ? 'bg-[#E6A938]/15 text-[#C07D20]'
                    : theme.ui.accent
              }`}
            >
              <span className="text-base leading-none">
                {isUnsolvable ? '!' : hintTier === 1 ? '✦✦' : '✦'}
              </span>
              <span className="mt-0.5 text-[10px]">
                {isUnsolvable ? '死局' : hintTier === 1 ? '明细提示' : '提示'}
              </span>
            </button>

            <div className={`h-7 w-px ${theme.isDark ? 'bg-white/15' : 'bg-[#D8CFC2]'}`} />

            <button
              type="button"
              onClick={() => rotateCameraStep(-1)}
              aria-label="向左旋转 90° (Q)"
              className={`flex flex-1 cursor-pointer touch-manipulation flex-col items-center justify-center rounded-xl py-2 text-xs font-medium transition active:scale-95 ${theme.ui.textPrimary}`}
            >
              <span className="text-base leading-none">⟲</span>
              <span className="mt-0.5 text-[10px]">左转</span>
            </button>

            <button
              type="button"
              onClick={() => rotateCameraStep(1)}
              aria-label="向右旋转 90° (E)"
              className={`flex flex-1 cursor-pointer touch-manipulation flex-col items-center justify-center rounded-xl py-2 text-xs font-medium transition active:scale-95 ${theme.ui.textPrimary}`}
            >
              <span className="text-base leading-none">⟳</span>
              <span className="mt-0.5 text-[10px]">右转</span>
            </button>

            <button
              type="button"
              onClick={() => setLevelDrawerOpen(!levelDrawerOpen)}
              aria-label="选关"
              className={`flex flex-1 cursor-pointer touch-manipulation flex-col items-center justify-center rounded-xl py-2 text-xs font-medium transition active:scale-95 ${theme.ui.surfaceMuted} ${theme.ui.textPrimary}`}
            >
              <span className="text-base leading-none">☷</span>
              <span className="mt-0.5 text-[10px]">选关</span>
            </button>
          </nav>
        </div>
      )}

      {/* Lazy-loaded 20-Level Chapter Picker Modal Sheet */}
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

      {/* Grand Finale 4-beat skip / unobstructed showcase bar / hidden wallpaper overlay */}
      {!showCover && finalePhase !== 'idle' && (
        <Suspense fallback={null}>
          <LazyFinaleShowcaseOverlay
            finalePhase={finalePhase}
            totalEarnedStars={totalEarnedStars}
            clearedCount={clearedCount}
            onOpenLevelSelect={() => setLevelDrawerOpen(true)}
          />
        </Suspense>
      )}

      {/* Directly bundled delayed bottom-drawer WinModal (strictly mutually exclusive with FinalePhase) */}
      {!showCover && state.isWon && isIdle && finalePhase === 'idle' && (
        <WinModal
          level={level}
          moves={state.moves}
          bestMoves={winBestMoves}
          earnedStars={winEarnedStars}
          usedExplicitHint={winUsedExplicitHint}
          isNewBestMoves={winIsNewBest}
          isOptimal={winIsOptimal}
          themeId={themeId}
          hasNextLevel={hasNextLevel}
          nextLevel={nextLevel}
          nextLevelIsFinale={Boolean(nextLevel?.isFinale)}
          totalEarnedStars={totalEarnedStars}
          clearedCount={clearedCount}
          instant={isTestMode || deterministicMode}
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
