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

  const titleShadowStyle = theme.isDark
    ? { textShadow: '0 2px 14px rgba(10, 12, 20, 0.72)' }
    : { textShadow: '0 1px 12px rgba(248, 245, 238, 0.92)' };

  return (
    <div
      data-testid="zen-cover"
      role="region"
      aria-label="棱镜枯山水封面"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className={`fixed inset-0 z-30 flex flex-col justify-between transition-opacity duration-200 select-none ${
        showCover ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      {/* Top Floating Title Zone (soft top gradient only; center diorama stays 100% unobstructed) */}
      <header
        data-testid="cover-top-band"
        className="safe-top pointer-events-none relative px-6 pt-4 pb-10 text-center"
        style={{
          background: `linear-gradient(to bottom, ${theme.bodyBg}D8 0%, ${theme.bodyBg}55 62%, transparent 100%)`,
        }}
      >
        <p
          style={titleShadowStyle}
          className={`text-[11px] font-medium tracking-[0.28em] uppercase ${theme.ui.accent}`}
        >
          Helio-Terrarium
        </p>
        <h1
          style={titleShadowStyle}
          className={`mt-1.5 text-[32px] leading-tight font-semibold tracking-[0.16em] ${theme.ui.textPrimary}`}
        >
          棱镜枯山水
        </h1>
        <p
          style={titleShadowStyle}
          className={`mt-1.5 text-xs tracking-[0.22em] ${theme.ui.textSecondary}`}
        >
          折光凝桥 · 借影渡庭
        </p>
      </header>

      {/* Open Middle Viewport (~55%-60% height) revealing the slowly orbiting 3D bonsai island */}
      <div aria-hidden="true" className="pointer-events-none min-h-[48vh] flex-1" />

      {/* Bottom Floating Action Zone */}
      <footer
        data-testid="cover-bottom-band"
        className="safe-bottom relative px-5 pt-9"
        style={{
          background: `linear-gradient(to top, ${theme.bodyBg}E0 0%, ${theme.bodyBg}66 58%, transparent 100%)`,
        }}
      >
        <div className="mx-auto flex w-full max-w-[312px] flex-col items-center gap-2.5">
          {hasProgress && (
            <div
              data-testid="cover-progress-badge"
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-medium shadow-xs backdrop-blur-md ${theme.ui.surface} ${theme.ui.accent}`}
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

          <button
            type="button"
            data-testid="cover-enter-btn"
            onClick={() => handleEnter(false)}
            className={`w-full cursor-pointer touch-manipulation rounded-2xl px-6 py-3 text-sm font-semibold tracking-[0.12em] shadow-md transition active:scale-[0.98] ${theme.ui.primaryBtn}`}
          >
            {hasProgress ? `继续 · ${levelNum} 关` : '入庭解谜'}
          </button>

          <div className="flex w-full items-center justify-center gap-2">
            <button
              type="button"
              data-testid="cover-level-select-btn"
              onClick={() => handleEnter(true)}
              className={`flex-1 cursor-pointer touch-manipulation rounded-2xl border px-4 py-2 text-xs font-medium tracking-wider shadow-xs backdrop-blur-md transition active:scale-[0.98] ${theme.ui.surface} ${theme.ui.textPrimary}`}
            >
              选择关卡
            </button>

            <button
              type="button"
              data-testid="cover-theme-toggle"
              onClick={() => cycleTheme()}
              aria-label={`切换光影皮肤（当前：${theme.fullName}）`}
              className={`flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-2xl border px-3 py-2 text-xs font-medium shadow-xs backdrop-blur-md transition active:scale-95 ${theme.ui.surface} ${theme.ui.textPrimary}`}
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
              className={`flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-2xl border px-3 py-2 text-xs font-medium shadow-xs backdrop-blur-md transition active:scale-95 ${theme.ui.surface} ${theme.ui.textPrimary}`}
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
      </footer>
    </div>
  );
}
