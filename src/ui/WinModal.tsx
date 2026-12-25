import { calcStars } from '../core/engine';
import type { LevelDefinition } from '../core/types';

interface WinModalProps {
  level: LevelDefinition;
  moves: number;
  hasNextLevel: boolean;
  onReplay: () => void;
  onNextLevel: () => void;
  onOpenLevelSelect?: () => void;
}

export function WinModal({
  level,
  moves,
  hasNextLevel,
  onReplay,
  onNextLevel,
  onOpenLevelSelect,
}: WinModalProps) {
  const stars = calcStars(moves, level.parMoves);

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex touch-none items-center justify-center bg-[#2B303A]/32 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="通关结算"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      <div className="w-full max-w-xs rounded-2xl border border-[#D8CFC2] bg-[#F8F5EE] p-6 text-center shadow-xl">
        <p className="text-xs tracking-[0.2em] text-[#8C5A2B] uppercase">
          {level.subtitle ?? level.id}
        </p>
        <h2 className="mt-1 text-2xl font-semibold text-[#2B303A]">{level.name} · 通关</h2>
        {!hasNextLevel && (
          <p className="mt-1.5 text-xs font-medium text-[#8C5A2B]">
            全十关已通关 · 光影圆满
          </p>
        )}

        <div className="my-4 flex items-center justify-center gap-2" aria-label={`获得 ${stars} 星`}>
          {[1, 2, 3].map((idx) => (
            <span
              key={idx}
              className={`text-3xl leading-none ${
                idx <= stars ? 'text-[#E6A938]' : 'text-[#D8CFC2]'
              }`}
            >
              ★
            </span>
          ))}
        </div>

        <div className="mb-5 flex justify-center gap-6 rounded-xl bg-[#EDE8DF] py-3 text-sm">
          <div>
            <div className="text-xs text-[#6B645A]">交互步数</div>
            <div className="text-lg font-semibold text-[#2B303A]">{moves}</div>
          </div>
          <div className="w-px bg-[#D8CFC2]" />
          <div>
            <div className="text-xs text-[#6B645A]">三星目标</div>
            <div className="text-lg font-semibold text-[#8C5A2B]">≤ {level.parMoves}</div>
          </div>
        </div>

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onReplay}
            className="flex-1 cursor-pointer touch-manipulation rounded-xl border border-[#C7BEB0] bg-white px-4 py-2.5 text-sm font-medium text-[#2B303A] active:scale-95"
          >
            重玩本关
          </button>
          {hasNextLevel ? (
            <button
              type="button"
              onClick={onNextLevel}
              className="flex-1 cursor-pointer touch-manipulation rounded-xl bg-[#C86D51] px-4 py-2.5 text-sm font-medium text-white shadow-xs active:scale-95"
            >
              下一关
            </button>
          ) : (
            onOpenLevelSelect && (
              <button
                type="button"
                onClick={onOpenLevelSelect}
                className="flex-1 cursor-pointer touch-manipulation rounded-xl bg-[#C86D51] px-4 py-2.5 text-sm font-medium text-white shadow-xs active:scale-95"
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
