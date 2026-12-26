import { calcStars } from '../core/engine';
import type { LevelDefinition } from '../core/types';
import { LEVELS } from '../levels';
import { getSceneTheme, type ThemeId } from '../scene/themes';

interface WinModalProps {
  level: LevelDefinition;
  moves: number;
  bestMoves?: number;
  isNewBestMoves?: boolean;
  isOptimal?: boolean;
  themeId?: ThemeId;
  hasNextLevel: boolean;
  onReplay: () => void;
  onNextLevel: () => void;
  onOpenLevelSelect?: () => void;
}

export function WinModal({
  level,
  moves,
  bestMoves = moves,
  isNewBestMoves = false,
  isOptimal = moves <= level.parMoves,
  themeId = 'day',
  hasNextLevel,
  onReplay,
  onNextLevel,
  onOpenLevelSelect,
}: WinModalProps) {
  const stars = calcStars(moves, level.parMoves);
  const theme = getSceneTheme(themeId);

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex touch-none items-center justify-center bg-[#181C24]/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="通关结算"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      <div
        className={`w-full max-w-xs rounded-2xl border p-6 text-center shadow-xl ${theme.ui.surfaceSolid}`}
      >
        <p className={`text-xs tracking-[0.2em] uppercase ${theme.ui.accent}`}>
          {level.subtitle ?? level.id}
        </p>
        <h2 className={`mt-1 text-2xl font-semibold ${theme.ui.textPrimary}`}>
          {level.name} · 通关
        </h2>
        {!hasNextLevel && (
          <p className={`mt-1.5 text-xs font-medium ${theme.ui.accent}`}>
            全 {LEVELS.length} 关已通关 · 光影圆满
          </p>
        )}

        <div className="mt-4 mb-2.5 flex items-center justify-center gap-2" aria-label={`获得 ${stars} 星`}>
          {[1, 2, 3].map((idx) => (
            <span
              key={idx}
              className={`text-3xl leading-none ${
                idx <= stars ? 'text-[#E6A938]' : theme.isDark ? 'text-white/20' : 'text-[#D8CFC2]'
              }`}
            >
              ★
            </span>
          ))}
        </div>

        {(isNewBestMoves || isOptimal) && (
          <div className="mb-3 flex items-center justify-center gap-1.5">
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
          </div>
        )}

        <div className={`mb-5 rounded-xl px-4 py-3 text-sm ${theme.ui.surfaceMuted}`}>
          <div
            data-testid="win-moves-summary"
            className={`text-sm font-semibold ${theme.ui.textPrimary}`}
          >
            本次 {moves} 步 · 最佳 {bestMoves} 步
          </div>
          <div className={`mt-1 text-xs ${theme.ui.textSecondary}`}>
            三星目标 ≤ {level.parMoves} 步
          </div>
        </div>

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onReplay}
            className={`flex-1 cursor-pointer touch-manipulation rounded-xl border px-4 py-2.5 text-sm font-medium active:scale-95 ${theme.ui.cardIdle} ${theme.ui.textPrimary}`}
          >
            重玩本关
          </button>
          {hasNextLevel ? (
            <button
              type="button"
              onClick={onNextLevel}
              className={`flex-1 cursor-pointer touch-manipulation rounded-xl px-4 py-2.5 text-sm font-medium shadow-xs active:scale-95 ${theme.ui.primaryBtn}`}
            >
              下一关
            </button>
          ) : (
            onOpenLevelSelect && (
              <button
                type="button"
                onClick={onOpenLevelSelect}
                className={`flex-1 cursor-pointer touch-manipulation rounded-xl px-4 py-2.5 text-sm font-medium shadow-xs active:scale-95 ${theme.ui.primaryBtn}`}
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
