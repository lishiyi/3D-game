import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  isAudioMuted,
  subscribeAudioMute,
  toggleAudioMuted,
  unlockAudio,
} from '../audio/client';
import { LEVELS } from '../levels';
import { getSceneTheme } from '../scene/themes';
import { useGameStore } from '../store/useGameStore';
import { ThemeIcon } from './ThemeIcon';

const FADE_OUT_MS = 240;

export function ZenCover() {
  const showCover = useGameStore((s) => s.showCover);
  const level = useGameStore((s) => s.level);
  const themeId = useGameStore((s) => s.theme);
  const completedStars = useGameStore((s) => s.completedStars);
  const bestMoves = useGameStore((s) => s.bestMoves);
  const enterFromCover = useGameStore((s) => s.enterFromCover);
  const cycleTheme = useGameStore((s) => s.cycleTheme);

  const isMuted = useSyncExternalStore(subscribeAudioMute, isAudioMuted, () => true);
  const [rendered, setRendered] = useState(showCover);

  useEffect(() => {
    if (showCover) {
      setRendered(true);
      return;
    }
    if (!rendered) return;
    const timer = window.setTimeout(() => {
      setRendered(false);
    }, FADE_OUT_MS);
    return () => window.clearTimeout(timer);
  }, [showCover, rendered]);

  if (!rendered) return null;

  const theme = getSceneTheme(themeId);
  const currentIdx = LEVELS.findIndex((l) => l.id === level.id);
  const levelNum = String(Math.max(1, currentIdx + 1)).padStart(2, '0');
  const totalEarnedStars = LEVELS.reduce((sum, lvl) => sum + (completedStars[lvl.id] ?? 0), 0);
  const totalMaxStars = LEVELS.length * 3;
  const clearedCount = LEVELS.filter(
    (lvl) => (completedStars[lvl.id] ?? 0) > 0 || bestMoves[lvl.id] !== undefined,
  ).length;
  const hasProgress = clearedCount > 0 || level.id !== 'level01';

  const handleEnter = (openLevelSelect: boolean) => {
    unlockAudio();
    enterFromCover(openLevelSelect);
  };

  return (
    <div
      data-testid="zen-cover"
      role="region"
      aria-label="棱镜枯山水封面"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className={`fixed inset-0 z-30 flex items-center justify-center p-5 transition-all duration-200 select-none ${
        showCover
          ? 'pointer-events-auto opacity-100'
          : 'pointer-events-none scale-[0.985] opacity-0'
      }`}
    >
      {/* Subtle radial atmospheric veil keeping the orbiting 3D diorama visible */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 transition-colors duration-300 ${
          theme.isDark ? 'bg-black/26' : 'bg-[#2B303A]/12'
        }`}
      />

      <div
        className={`relative w-full max-w-[304px] rounded-3xl border px-6 py-7 text-center shadow-xl backdrop-blur-md transition-colors duration-300 ${theme.ui.surface}`}
      >
        <p className={`text-[11px] font-medium tracking-[0.26em] uppercase ${theme.ui.accent}`}>
          Helio-Terrarium
        </p>
        <h1 className={`mt-1.5 text-3xl font-semibold tracking-[0.12em] ${theme.ui.textPrimary}`}>
          棱镜枯山水
        </h1>
        <p className={`mt-2 text-xs tracking-[0.18em] ${theme.ui.textSecondary}`}>
          折光凝桥 · 借影渡庭
        </p>

        {hasProgress && (
          <div
            data-testid="cover-progress-badge"
            className={`mt-4 inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${theme.ui.surfaceMuted} ${theme.ui.accent}`}
          >
            <span>
              ★ {totalEarnedStars} / {totalMaxStars}
            </span>
            {clearedCount > 0 && (
              <>
                <span className="opacity-45">·</span>
                <span className={theme.ui.textSecondary}>
                  已通 {clearedCount} / {LEVELS.length}
                </span>
              </>
            )}
          </div>
        )}

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            data-testid="cover-enter-btn"
            onClick={() => handleEnter(false)}
            className={`w-full cursor-pointer touch-manipulation rounded-2xl px-5 py-3 text-sm font-semibold tracking-wider shadow-sm transition active:scale-[0.98] ${theme.ui.primaryBtn}`}
          >
            {hasProgress ? `继续 · ${levelNum} 关` : '入庭解谜'}
          </button>

          {hasProgress && (
            <button
              type="button"
              data-testid="cover-level-select-btn"
              onClick={() => handleEnter(true)}
              className={`w-full cursor-pointer touch-manipulation rounded-2xl border px-5 py-2.5 text-xs font-medium tracking-wider transition active:scale-[0.98] ${theme.ui.border} ${theme.ui.surfaceMuted} ${theme.ui.textPrimary}`}
            >
              选择关卡
            </button>
          )}
        </div>

        <div
          className={`mt-5 flex items-center justify-center gap-3 border-t pt-4 ${theme.ui.border}`}
        >
          <button
            type="button"
            data-testid="cover-theme-toggle"
            onClick={() => cycleTheme()}
            aria-label={`切换光影皮肤（当前：${theme.fullName}）`}
            className={`flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition active:scale-95 ${theme.ui.border} ${theme.ui.surfaceMuted} ${theme.ui.textPrimary}`}
          >
            <ThemeIcon themeId={themeId} className={`h-3.5 w-3.5 ${theme.ui.accent}`} />
            <span>{theme.label}</span>
          </button>

          <button
            type="button"
            data-testid="cover-mute-toggle"
            onClick={() => toggleAudioMuted()}
            aria-pressed={isMuted}
            aria-label={isMuted ? '开启音效' : '静音'}
            className={`flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition active:scale-95 ${theme.ui.border} ${theme.ui.surfaceMuted} ${theme.ui.textPrimary}`}
          >
            {isMuted ? (
              <svg
                viewBox="0 0 24 24"
                className={`h-3.5 w-3.5 ${theme.ui.textSecondary}`}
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
                className={`h-3.5 w-3.5 ${theme.ui.accent}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M11 5 6 9H3v6h3l5 4V5Z" />
                <path d="M15.5 8.5a5 5 0 0 1 0 7" />
              </svg>
            )}
            <span>{isMuted ? '静音' : '音效'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
