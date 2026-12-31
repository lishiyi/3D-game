import { useEffect, useState } from 'react';
import { calcStars } from '../core/engine';
import { isGrandFinale, type LevelDefinition, type StarRating } from '../core/types';
import { LEVELS } from '../levels';
import { getSceneTheme, type ThemeId } from '../scene/themes';
import { evaluateEarnedStars } from '../store/persistence';

export const WIN_DRAWER_DELAY_MS = 1200;
export const FINALE_WIN_DRAWER_DELAY_MS = 1800;

export function getWinDrawerDelayMs(level: Pick<LevelDefinition, 'isFinale' | 'finaleAct'>): number {
  return isGrandFinale(level) ? FINALE_WIN_DRAWER_DELAY_MS : WIN_DRAWER_DELAY_MS;
}

export function getFinaleActClearBanner(
  level: Pick<LevelDefinition, 'isFinale' | 'finaleAct'>,
): string | null {
  if (!level.isFinale || isGrandFinale(level)) return null;
  if (level.finaleAct === 1) return '禅塔底层已点亮 · 进度已自动存档';
  if (level.finaleAct === 2) return '禅塔中层已点亮 · 进度已自动存档';
  return null;
}

export function getWinModalNextCtaLabel(
  level: Pick<LevelDefinition, 'isFinale' | 'finaleAct'>,
  nextLevel?: Pick<LevelDefinition, 'name' | 'isFinale' | 'finaleAct'> | null,
  nextLevelIsFinale = false,
): string {
  const isNextFinale = Boolean(nextLevel?.isFinale ?? nextLevelIsFinale);
  if (!isNextFinale) return '下一关';
  if (level.finaleAct === 1) {
    return `步入终章·二 · ${nextLevel?.name ?? '垂光接霄'}`;
  }
  if (level.finaleAct === 2) {
    return `登顶终章·三 · ${nextLevel?.name ?? '万象归禅'}`;
  }
  return `开启终章 · ${nextLevel?.name ?? '破镜开基'}`;
}

interface WinModalProps {
  level: LevelDefinition;
  moves: number;
  bestMoves?: number;
  earnedStars?: StarRating;
  usedExplicitHint?: boolean;
  isNewBestMoves?: boolean;
  isOptimal?: boolean;
  themeId?: ThemeId;
  hasNextLevel: boolean;
  nextLevel?: LevelDefinition | null;
  nextLevelIsFinale?: boolean;
  totalEarnedStars?: number;
  clearedCount?: number;
  instant?: boolean;
  onReplay: () => void;
  onNextLevel: () => void;
  onOpenLevelSelect?: () => void;
}

export function WinModal({
  level,
  moves,
  bestMoves = moves,
  earnedStars,
  usedExplicitHint = false,
  isNewBestMoves = false,
  isOptimal = moves <= level.parMoves,
  themeId = 'day',
  hasNextLevel,
  nextLevel = null,
  nextLevelIsFinale = false,
  totalEarnedStars,
  clearedCount,
  instant = false,
  onReplay,
  onNextLevel,
  onOpenLevelSelect,
}: WinModalProps) {
  const isGrandFinaleLevel = isGrandFinale(level);
  const isFinaleActBanner = getFinaleActClearBanner(level);
  const isFinaleStyled = isGrandFinaleLevel || Boolean(isFinaleActBanner);
  const [visible, setVisible] = useState(instant);
  const [entered, setEntered] = useState(instant);

  useEffect(() => {
    if (instant) {
      setVisible(true);
      setEntered(true);
      return;
    }

    setVisible(false);
    setEntered(false);
    let rafId: number | null = null;
    const delayMs = getWinDrawerDelayMs(level);
    const timer = window.setTimeout(() => {
      setVisible(true);
      rafId = window.requestAnimationFrame(() => {
        setEntered(true);
      });
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [instant, level]);

  if (!visible) return null;

  const stars =
    earnedStars ?? evaluateEarnedStars(calcStars(moves, level.parMoves), usedExplicitHint);
  const theme = getSceneTheme(themeId);
  const totalMaxStars = LEVELS.length * 3;
  const resolvedClearedCount = clearedCount ?? LEVELS.length;
  const resolvedTotalStars = totalEarnedStars ?? stars;
  const highlightNextBtn = Boolean(nextLevel?.isFinale ?? nextLevelIsFinale);
  const nextCtaLabel = getWinModalNextCtaLabel(level, nextLevel, nextLevelIsFinale);
  const eyebrowText = isGrandFinaleLevel
    ? '终章收官 · FINALE'
    : level.finaleAct === 1
      ? `终章·一 · ${level.subtitle ?? level.id}`
      : level.finaleAct === 2
        ? `终章·二 · ${level.subtitle ?? level.id}`
        : (level.subtitle ?? level.id);

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex items-end justify-center">
      <div
        role="dialog"
        aria-modal="false"
        aria-label="通关结算"
        data-testid="win-drawer"
        data-finale={isGrandFinaleLevel ? 'true' : undefined}
        data-finale-act={level.finaleAct ? String(level.finaleAct) : undefined}
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        className={`pointer-events-auto safe-bottom w-full max-w-md touch-none rounded-t-3xl border-x border-t px-5 pt-2.5 shadow-2xl backdrop-blur-md transition-all duration-300 ease-out ${
          isFinaleStyled
            ? `${theme.ui.surfaceSolid} border-[#D9A74A]/70 ring-1 ring-[#E6B85C]/35`
            : theme.ui.surfaceSolid
        } ${entered ? 'translate-y-0 opacity-100' : 'translate-y-10 opacity-0'}`}
      >
        {/* Subtle drawer grip pill */}
        <div
          aria-hidden="true"
          className={`mx-auto mb-2.5 h-1 w-9 rounded-full ${
            isFinaleStyled ? 'bg-[#D9A74A]/75' : theme.isDark ? 'bg-white/20' : 'bg-[#C9BEB0]'
          }`}
        />

        {/* Compact Header + Star Rating */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 text-left">
            <p
              className={`text-[10px] tracking-[0.2em] uppercase ${
                isFinaleStyled ? 'font-semibold text-[#C9912E]' : theme.ui.accent
              }`}
            >
              {eyebrowText}
            </p>
            <h2 className={`mt-0.5 text-xl leading-tight font-semibold ${theme.ui.textPrimary}`}>
              {level.name} · {isGrandFinaleLevel ? '圆满' : '通关'}
            </h2>
            {!hasNextLevel && (
              <p className={`mt-0.5 text-[11px] font-medium ${theme.ui.accent}`}>
                全 {LEVELS.length} 关已通关 · 光影圆满
              </p>
            )}
          </div>

          <div
            className="flex shrink-0 items-center gap-1 pt-1"
            aria-label={`获得 ${stars} 星`}
          >
            {[1, 2, 3].map((idx) => (
              <span
                key={idx}
                className={`text-2xl leading-none ${
                  idx <= stars ? 'text-[#E6A938]' : theme.isDark ? 'text-white/20' : 'text-[#D8CFC2]'
                }`}
              >
                ★
              </span>
            ))}
          </div>
        </div>

        {/* Status & Achievement Badges */}
        {(isNewBestMoves || isOptimal || usedExplicitHint) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {isNewBestMoves && (
              <span
                data-testid="win-new-best-badge"
                className="rounded-full bg-[#C86D51]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#C86D51]"
              >
                新纪录
              </span>
            )}
            {isOptimal && (
              <span
                data-testid="win-optimal-badge"
                className="rounded-full bg-[#E6A938]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#B87A28]"
              >
                最优解
              </span>
            )}
            {usedExplicitHint && (
              <span
                data-testid="win-hint-cap-badge"
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${theme.ui.surfaceMuted} ${theme.ui.textSecondary}`}
              >
                已用明细提示 · 最高 2 星
              </span>
            )}
          </div>
        )}

        {/* Finale Act 1 & Act 2 Pagoda Tier Lit Feedback */}
        {isFinaleActBanner && (
          <div
            data-testid="win-finale-act-banner"
            className="mt-2.5 flex items-center gap-2 rounded-xl border border-[#D9A74A]/40 bg-[#E6A938]/12 px-3.5 py-2 text-left text-xs font-medium text-[#B87D1E]"
          >
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full bg-[#E6A938] shadow-[0_0_6px_#E6A938]"
            />
            <span>{isFinaleActBanner}</span>
          </div>
        )}

        {/* Dedicated Grand Finale (Act 3) Closing Summary & Zen Epilogue */}
        {isGrandFinaleLevel && (
          <div
            data-testid="win-finale-epilogue"
            className="mt-2.5 rounded-xl border border-[#D9A74A]/35 bg-[#E6A938]/10 px-3.5 py-2.5 text-left"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-semibold">
              <span className={theme.ui.textPrimary}>
                全作已通 {resolvedClearedCount} / {LEVELS.length}
              </span>
              <span className="text-[#C9912E]">
                累计星数 ★ {resolvedTotalStars} / {totalMaxStars}
              </span>
            </div>
            <p className={`mt-1 text-[11px] leading-relaxed ${theme.ui.textSecondary}`}>
              光入千镜，万象归心。感谢相伴这一方枯山水庭院。
            </p>
          </div>
        )}

        {/* Compact Moves Summary Bar */}
        <div
          className={`mt-3 mb-3.5 flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs ${theme.ui.surfaceMuted}`}
        >
          <span
            data-testid="win-moves-summary"
            className={`font-semibold ${theme.ui.textPrimary}`}
          >
            本次 {moves} 步 · 最佳 {bestMoves} 步
          </span>
          <span className={theme.ui.textSecondary}>三星目标 ≤ {level.parMoves} 步</span>
        </div>

        {/* Action Row */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onReplay}
            className={`flex-1 cursor-pointer touch-manipulation rounded-xl border px-3.5 py-2.5 text-sm font-medium transition active:scale-95 ${theme.ui.cardIdle} ${theme.ui.textPrimary}`}
          >
            重玩
          </button>

          {hasNextLevel && onOpenLevelSelect && (
            <button
              type="button"
              onClick={onOpenLevelSelect}
              className={`flex-1 cursor-pointer touch-manipulation rounded-xl border px-3.5 py-2.5 text-sm font-medium transition active:scale-95 ${theme.ui.cardIdle} ${theme.ui.textPrimary}`}
            >
              选关
            </button>
          )}

          {hasNextLevel ? (
            <button
              type="button"
              onClick={onNextLevel}
              className={`${
                highlightNextBtn ? 'flex-[1.8]' : 'flex-[1.35]'
              } cursor-pointer touch-manipulation rounded-xl px-4 py-2.5 text-sm font-semibold shadow-xs transition active:scale-95 ${
                highlightNextBtn
                  ? 'bg-gradient-to-r from-[#C8842B] to-[#D9A74A] text-[#FFFDF8]'
                  : theme.ui.primaryBtn
              }`}
            >
              {nextCtaLabel}
            </button>
          ) : (
            onOpenLevelSelect && (
              <button
                type="button"
                onClick={onOpenLevelSelect}
                className={`flex-[1.35] cursor-pointer touch-manipulation rounded-xl px-4 py-2.5 text-sm font-semibold shadow-xs transition active:scale-95 ${theme.ui.primaryBtn}`}
              >
                返回选关
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
}
