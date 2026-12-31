import { useEffect, useRef } from 'react';
import { GRAND_FINALE_LEVEL_ID, LEVELS } from '../levels';
import { getSceneTheme, SCENE_THEMES, THEME_ORDER } from '../scene/themes';
import { useGameStore } from '../store/useGameStore';
import { ThemeIcon } from './ThemeIcon';
import type { ManualCheckStatus } from './useAppUpdate';

const LEVEL_CHAPTERS: ReadonlyArray<{
  id: string;
  label: string;
  title: string;
  startIdx: number;
  endIdx: number;
  isFinaleChapter?: boolean;
}> = [
  { id: 'chapter-1', label: '第一章', title: '初窥光影', startIdx: 0, endIdx: 5 },
  { id: 'chapter-2', label: '第二章', title: '分流浮升', startIdx: 6, endIdx: 11 },
  { id: 'chapter-3', label: '第三章', title: '枯山纵深', startIdx: 12, endIdx: 17 },
  { id: 'chapter-4', label: '第四章', title: '垂光秘境', startIdx: 18, endIdx: 23 },
  { id: 'chapter-5', label: '第五章', title: '玄机巧构', startIdx: 24, endIdx: 29 },
  { id: 'chapter-6', label: '第六章', title: '游镜禅庭', startIdx: 30, endIdx: 36 },
  {
    id: 'chapter-finale',
    label: '终章',
    title: '万象归禅',
    startIdx: 37,
    endIdx: Number.POSITIVE_INFINITY,
    isFinaleChapter: true,
  },
];

export interface LevelDrawerModalProps {
  showDebug2DEntry: boolean;
  currentVersion: string;
  hasUpdate: boolean;
  manualStatus: ManualCheckStatus;
  checkNow: () => Promise<void>;
  applyUpdate: () => void;
  onClose: () => void;
}

export function LevelDrawerModal({
  showDebug2DEntry,
  currentVersion,
  hasUpdate,
  manualStatus,
  checkNow,
  applyUpdate,
  onClose,
}: LevelDrawerModalProps) {
  const level = useGameStore((s) => s.level);
  const themeId = useGameStore((s) => s.theme);
  const bgmEnabled = useGameStore((s) => s.bgmEnabled);
  const sfxEnabled = useGameStore((s) => s.sfxEnabled);
  const completedStars = useGameStore((s) => s.completedStars);
  const bestMoves = useGameStore((s) => s.bestMoves);
  const loadLevel = useGameStore((s) => s.loadLevel);
  const enterFinaleShowcase = useGameStore((s) => s.enterFinaleShowcase);
  const setTheme = useGameStore((s) => s.setTheme);
  const setBgmEnabled = useGameStore((s) => s.setBgmEnabled);
  const setSfxEnabled = useGameStore((s) => s.setSfxEnabled);

  const activeLevelBtnRef = useRef<HTMLButtonElement | null>(null);
  const theme = getSceneTheme(themeId);

  const totalEarnedStars = LEVELS.reduce((sum, lvl) => sum + (completedStars[lvl.id] ?? 0), 0);
  const totalMaxStars = LEVELS.length * 3;
  const clearedCount = LEVELS.filter(
    (lvl) => (completedStars[lvl.id] ?? 0) > 0 || bestMoves[lvl.id] !== undefined,
  ).length;
  const canRewatchLotus =
    (completedStars[GRAND_FINALE_LEVEL_ID] ?? 0) > 0 ||
    bestMoves[GRAND_FINALE_LEVEL_ID] !== undefined;

  useEffect(() => {
    activeLevelBtnRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [level.id]);

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-50 flex items-end justify-center bg-[#181C24]/50 p-3 backdrop-blur-xs sm:items-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="选择关卡"
    >
      <div
        className={`safe-bottom flex max-h-[85dvh] w-full max-w-sm flex-col rounded-2xl border p-4 shadow-xl ${theme.ui.surfaceSolid}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className={`text-base font-semibold ${theme.ui.textPrimary}`}>
              棱镜枯山水 · 选关
            </h2>
            <span
              data-testid="drawer-total-stars"
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${theme.ui.surfaceMuted} ${theme.ui.accent}`}
            >
              ★ {totalEarnedStars} / {totalMaxStars}
            </span>
            <span
              data-testid="drawer-cleared-count"
              className={`rounded-full px-2 py-0.5 text-xs font-medium ${theme.ui.surfaceMuted} ${theme.ui.textSecondary}`}
            >
              已通 {clearedCount} / {LEVELS.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`rounded-lg px-2 py-1 text-xs active:scale-95 ${theme.ui.textSecondary}`}
          >
            关闭
          </button>
        </div>

        <div className="min-h-0 max-h-[54dvh] flex-1 space-y-3 overflow-y-auto overscroll-contain pr-0.5">
          {LEVEL_CHAPTERS.map((chapter) => {
            const chapterLevels = LEVELS.slice(chapter.startIdx, chapter.endIdx + 1);
            if (chapterLevels.length === 0) return null;
            return (
              <section key={chapter.id} aria-label={`${chapter.label} ${chapter.title}`}>
                <div
                  className={`mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-semibold tracking-wide ${
                    chapter.isFinaleChapter ? 'text-[#C9912E]' : theme.ui.accent
                  }`}
                >
                  <span>{chapter.label}</span>
                  <span className="opacity-45">·</span>
                  <span className={chapter.isFinaleChapter ? 'text-[#C9912E]' : theme.ui.textSecondary}>
                    {chapter.title}
                  </span>
                  {chapter.isFinaleChapter && (
                    <div
                      data-testid="finale-pagoda-lanterns"
                      aria-label="终章三层禅塔点亮进度"
                      className="ml-auto flex items-center gap-1.5"
                    >
                      {chapterLevels.map((fLvl, fIdx) => {
                        const tierName = fIdx === 0 ? '底' : fIdx === 1 ? '中' : '顶';
                        const lit =
                          (completedStars[fLvl.id] ?? 0) > 0 || bestMoves[fLvl.id] !== undefined;
                        return (
                          <span
                            key={fLvl.id}
                            data-testid={`finale-lantern-${fLvl.id}`}
                            data-lit={lit ? 'true' : 'false'}
                            title={`终章·${fIdx === 0 ? '一' : fIdx === 1 ? '二' : '三'}（${tierName}层）${lit ? '已点亮' : '待点亮'}`}
                            className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${
                              lit
                                ? 'border-[#D9A74A]/80 bg-[#E6A938]/25 text-[#B87D1E]'
                                : 'border-[#D9A74A]/35 bg-[#E6A938]/8 text-[#C9912E]/65'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 rounded-full ${
                                lit ? 'bg-[#E6A938] shadow-[0_0_5px_#E6A938]' : 'bg-[#C9912E]/35'
                              }`}
                            />
                            <span>{tierName}</span>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="space-y-1.5">
                  {chapterLevels.map((lvl, localIdx) => {
                    const globalIdx = chapter.startIdx + localIdx;
                    const levelNum =
                      lvl.finaleAct === 1
                        ? '终章·一'
                        : lvl.finaleAct === 2
                          ? '终章·二'
                          : lvl.finaleAct === 3
                            ? '终章·三'
                            : String(globalIdx + 1).padStart(2, '0');
                    const finaleBadgeText =
                      lvl.finaleAct === 1
                        ? '✦ 底层'
                        : lvl.finaleAct === 2
                          ? '✦ 中层'
                          : lvl.finaleAct === 3
                            ? '✦ 顶层'
                            : '✦ 终章';
                    const earned = completedStars[lvl.id] ?? 0;
                    const lvlBest = bestMoves[lvl.id];
                    const active = lvl.id === level.id;
                    const isFinale = Boolean(lvl.isFinale);
                    return (
                      <button
                        key={lvl.id}
                        ref={active ? activeLevelBtnRef : undefined}
                        type="button"
                        data-testid={`level-option-${lvl.id}`}
                        onClick={() => {
                          loadLevel(lvl.id);
                          onClose();
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition active:scale-[0.98] ${
                          isFinale
                            ? active
                              ? 'border-[#D9A74A] bg-[#E6A938]/18 ring-1 ring-[#E6B85C]/45'
                              : 'border-[#D9A74A]/65 bg-[#E6A938]/10 hover:bg-[#E6A938]/15'
                            : active
                              ? theme.ui.cardActive
                              : theme.ui.cardIdle
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className={`text-sm font-semibold ${theme.ui.textPrimary}`}>
                              {levelNum} · {lvl.name}
                            </span>
                            {isFinale && (
                              <span
                                data-testid="drawer-finale-badge"
                                className="rounded-full bg-[#D9A74A]/22 px-1.5 py-0.5 text-[10px] font-semibold text-[#B87D1E]"
                              >
                                {finaleBadgeText}
                              </span>
                            )}
                          </div>
                          <div className={`text-[11px] ${theme.ui.textSecondary}`}>
                            {lvl.subtitle ?? lvl.id} · 三星 ≤ {lvl.parMoves} 步
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-0.5">
                          <div className="flex gap-0.5 text-base leading-none">
                            {[1, 2, 3].map((s) => (
                              <span
                                key={s}
                                className={
                                  s <= earned
                                    ? 'text-[#E6A938]'
                                    : theme.isDark
                                      ? 'text-white/20'
                                      : 'text-[#D8CFC2]'
                                }
                              >
                                ★
                              </span>
                            ))}
                          </div>
                          {lvlBest !== undefined && (
                            <span
                              data-testid={`level-best-${lvl.id}`}
                              className={`text-[10px] font-medium ${theme.ui.textSecondary}`}
                            >
                              最佳 {lvlBest} 步
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                  {chapter.isFinaleChapter && canRewatchLotus && (
                    <button
                      type="button"
                      data-testid="drawer-rewatch-lotus-btn"
                      onClick={() => {
                        enterFinaleShowcase({ replay: true });
                        onClose();
                      }}
                      className="flex w-full cursor-pointer touch-manipulation items-center justify-between gap-2 rounded-xl border border-[#D9A74A]/80 bg-gradient-to-r from-[#C8842B]/20 via-[#E6A938]/25 to-[#C8842B]/20 px-3.5 py-2.5 text-left transition hover:from-[#C8842B]/30 hover:to-[#C8842B]/30 active:scale-[0.98]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-[#C9912E]">
                          <span>✦ 重赏莲华</span>
                        </div>
                        <div className={`text-[11px] ${theme.ui.textSecondary}`}>
                          重温三层合塔 · 90° 三色光路万花筒莲华
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-[#D9A74A]/25 px-2.5 py-1 text-[11px] font-semibold text-[#B87D1E]">
                        启幕
                      </span>
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>

        <div
          className={`mt-3 shrink-0 space-y-2.5 border-t pt-2.5 text-[11px] ${theme.ui.border} ${theme.ui.textSecondary}`}
        >
          {/* Three-segment Japanese-style Day / Dusk / Night skin selector */}
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">光影皮肤</span>
            <div
              role="radiogroup"
              aria-label="选择光影皮肤"
              className={`inline-flex rounded-xl p-0.5 ${theme.ui.surfaceMuted}`}
            >
              {THEME_ORDER.map((id) => {
                const t = SCENE_THEMES[id];
                const selected = id === themeId;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    data-testid={`drawer-theme-${id}`}
                    onClick={() => setTheme(id)}
                    className={`flex cursor-pointer touch-manipulation items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition active:scale-95 ${
                      selected ? `${theme.ui.primaryBtn} shadow-xs` : `${theme.ui.textSecondary}`
                    }`}
                  >
                    <ThemeIcon themeId={id} className="h-3 w-3" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Independent BGM & SFX Japanese-style toggle capsules */}
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">庭院声景</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                role="switch"
                aria-checked={bgmEnabled}
                aria-label="背景音乐"
                data-testid="drawer-bgm-toggle"
                onClick={() => setBgmEnabled(!bgmEnabled)}
                className={`flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-medium transition active:scale-95 ${
                  bgmEnabled
                    ? `${theme.ui.primaryBtn} border-transparent shadow-xs`
                    : `${theme.ui.cardIdle} ${theme.ui.textSecondary}`
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    bgmEnabled ? 'bg-white' : 'bg-current opacity-40'
                  }`}
                />
                <span>背景音乐</span>
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={sfxEnabled}
                aria-label="交互音效"
                data-testid="drawer-sfx-toggle"
                onClick={() => setSfxEnabled(!sfxEnabled)}
                className={`flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-medium transition active:scale-95 ${
                  sfxEnabled
                    ? `${theme.ui.primaryBtn} border-transparent shadow-xs`
                    : `${theme.ui.cardIdle} ${theme.ui.textSecondary}`
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    sfxEnabled ? 'bg-white' : 'bg-current opacity-40'
                  }`}
                />
                <span>交互音效</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span>单指拖动旋转 · 长按棱镜预演 · 轻点交互</span>
            {showDebug2DEntry && (
              <a
                href="?debug=1"
                className={`font-medium underline underline-offset-2 ${theme.ui.accent}`}
              >
                2D 调试
              </a>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] opacity-80">v{currentVersion}</span>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {hasUpdate && (
                <button
                  type="button"
                  onClick={applyUpdate}
                  className="cursor-pointer touch-manipulation rounded-lg border border-[#C86D51]/50 bg-[#C86D51]/12 px-2.5 py-1 text-[11px] font-medium text-[#C86D51] transition active:scale-95"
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
                  className={`text-[11px] font-medium ${theme.ui.accent}`}
                >
                  当前离线，已启用本地缓存游玩
                </span>
              )}
              <button
                type="button"
                onClick={() => void checkNow()}
                disabled={manualStatus === 'checking'}
                className={`cursor-pointer touch-manipulation rounded-lg border px-2.5 py-1 text-[11px] font-medium transition active:scale-95 disabled:opacity-50 ${theme.ui.cardIdle} ${theme.ui.textPrimary}`}
              >
                {manualStatus === 'checking' ? '检查中…' : '检查更新'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
