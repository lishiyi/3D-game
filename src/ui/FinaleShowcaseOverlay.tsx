import { useEffect, useState } from 'react';
import { LEVELS } from '../levels';
import { FINALE_SKIP_SHOW_DELAY_MS, type FinalePhase } from '../scene/finaleCamera';
import { useGameStore } from '../store/useGameStore';

interface FinaleShowcaseOverlayProps {
  finalePhase: Exclude<FinalePhase, 'idle'>;
  totalEarnedStars: number;
  clearedCount: number;
  onOpenLevelSelect: () => void;
}

/**
 * Dedicated Grand Finale overlay strictly mutually exclusive with regular HUD & WinModal:
 * - `tower` / `rising` / `bloom`: unobstructed canvas + restrained top-right "跳过" after 1s
 * - `showcase`: unobstructed Japanese-style bottom bar with X/40, Y/120, tilt hint, hide-UI & actions
 * - `hidden`: clean wallpaper mode with ~20% opacity corner restore button (+ short tap anywhere restores)
 */
export function FinaleShowcaseOverlay({
  finalePhase,
  totalEarnedStars,
  clearedCount,
  onOpenLevelSelect,
}: FinaleShowcaseOverlayProps) {
  const finaleEnteredAtMs = useGameStore((s) => s.finaleEnteredAtMs);
  const finaleReplayMode = useGameStore((s) => s.finaleReplayMode);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const skipFinaleSequence = useGameStore((s) => s.skipFinaleSequence);
  const toggleFinaleUiHidden = useGameStore((s) => s.toggleFinaleUiHidden);
  const enterFinaleShowcase = useGameStore((s) => s.enterFinaleShowcase);
  const exitFinaleSequence = useGameStore((s) => s.exitFinaleSequence);
  const resetLevel = useGameStore((s) => s.resetLevel);

  const isCinematicBeat =
    finalePhase === 'tower' || finalePhase === 'rising' || finalePhase === 'bloom';
  const [skipVisible, setSkipVisible] = useState(false);

  useEffect(() => {
    if (!isCinematicBeat) {
      setSkipVisible(false);
      return;
    }
    if (deterministicMode) {
      setSkipVisible(true);
      return;
    }
    const elapsed = Math.max(0, Date.now() - finaleEnteredAtMs);
    const remaining = Math.max(0, FINALE_SKIP_SHOW_DELAY_MS - elapsed);
    if (remaining === 0) {
      setSkipVisible(true);
      return;
    }
    setSkipVisible(false);
    const timer = window.setTimeout(() => {
      setSkipVisible(true);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [isCinematicBeat, finaleEnteredAtMs, deterministicMode]);

  const totalMaxStars = LEVELS.length * 3;

  if (isCinematicBeat) {
    return (
      <div
        data-testid="finale-cinematic-overlay"
        data-finale-phase={finalePhase}
        className="pointer-events-none fixed inset-0 z-30 flex items-start justify-end p-4"
      >
        {skipVisible && (
          <button
            type="button"
            data-testid="finale-skip-btn"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => skipFinaleSequence()}
            className="safe-top pointer-events-auto cursor-pointer touch-manipulation rounded-full border border-[#F5D68E]/40 bg-[#10182C]/65 px-3.5 py-1.5 text-xs font-medium tracking-wider text-[#FFF3D4] shadow-sm transition hover:bg-[#10182C]/80 active:scale-95"
          >
            跳过
          </button>
        )}
      </div>
    );
  }

  if (finalePhase === 'hidden') {
    return (
      <div
        data-testid="finale-hidden-overlay"
        data-finale-phase="hidden"
        className="pointer-events-none fixed inset-0 z-30 flex items-end justify-end p-4"
      >
        <button
          type="button"
          data-testid="finale-restore-ui-btn"
          aria-label="显示界面"
          title="显示界面"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            toggleFinaleUiHidden();
          }}
          className="safe-bottom pointer-events-auto flex h-10 w-10 cursor-pointer touch-manipulation items-center justify-center rounded-full border border-[#F5D68E]/45 bg-[#10182C]/70 text-sm text-[#FFF3D4] opacity-25 shadow-sm transition hover:opacity-85 active:scale-95"
        >
          <span aria-hidden="true">◉</span>
        </button>
      </div>
    );
  }

  // `showcase` phase: unobstructed Japanese-style bottom bar (no full-screen blur)
  return (
    <div
      data-testid="finale-showcase-overlay"
      data-finale-phase="showcase"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-3 pb-3"
    >
      <div
        role="region"
        aria-label="终章莲华收官栏"
        data-testid="finale-showcase-bar"
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        className="safe-bottom pointer-events-auto w-full max-w-md rounded-2xl border border-[#D9A74A]/50 bg-[#10182B]/84 px-4 py-3 text-[#FAF5E8] shadow-xl"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 text-left">
            <p className="text-[10px] font-semibold tracking-[0.22em] text-[#E6B85C] uppercase">
              万象归禅 · 合塔显莲华
            </p>
            <p className="mt-0.5 text-[11px] text-[#D8D0C0]">
              上下拖拽俯仰 · 立体禅塔 ↔ 90° 莲华
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-0.5 text-right text-[11px]">
            <span data-testid="finale-cleared-summary" className="font-semibold text-[#FFF7E2]">
              已通 {clearedCount} / {LEVELS.length}
            </span>
            <span data-testid="finale-stars-summary" className="font-semibold text-[#F4C458]">
              ★ {totalEarnedStars} / {totalMaxStars}
            </span>
          </div>
        </div>

        <div className="mt-2.5 flex items-center gap-1.5">
          <button
            type="button"
            data-testid="finale-hide-ui-btn"
            onClick={() => toggleFinaleUiHidden()}
            className="flex-1 cursor-pointer touch-manipulation rounded-xl border border-[#F5D68E]/35 bg-white/8 px-2.5 py-2 text-xs font-medium text-[#FFF3D4] transition hover:bg-white/14 active:scale-95"
          >
            藏界面留影
          </button>

          <button
            type="button"
            data-testid="finale-replay-seq-btn"
            onClick={() => enterFinaleShowcase({ replay: true, targetPhase: 'tower' })}
            className="cursor-pointer touch-manipulation rounded-xl border border-[#F5D68E]/30 bg-white/6 px-3 py-2 text-xs font-medium text-[#EBDDC0] transition hover:bg-white/12 active:scale-95"
          >
            重映
          </button>

          <button
            type="button"
            data-testid="finale-open-drawer-btn"
            onClick={onOpenLevelSelect}
            className="cursor-pointer touch-manipulation rounded-xl border border-[#F5D68E]/30 bg-white/6 px-3 py-2 text-xs font-medium text-[#EBDDC0] transition hover:bg-white/12 active:scale-95"
          >
            选关
          </button>

          <button
            type="button"
            data-testid="finale-exit-btn"
            onClick={() => {
              if (finaleReplayMode) {
                exitFinaleSequence();
              } else {
                resetLevel();
              }
            }}
            className="cursor-pointer touch-manipulation rounded-xl bg-gradient-to-r from-[#C8842B] to-[#D9A74A] px-3.5 py-2 text-xs font-semibold text-[#FFFDF8] shadow-xs transition active:scale-95"
          >
            {finaleReplayMode ? '返回' : '重玩'}
          </button>
        </div>
      </div>
    </div>
  );
}
