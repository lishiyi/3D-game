import { beforeEach, describe, expect, it, vi } from 'vitest';
import { solveLevel } from '../../src/core/solver';
import { isGrandFinale } from '../../src/core/types';
import { LEVELS } from '../../src/levels';
import {
  FINALE_WIN_DRAWER_DELAY_MS,
  getFinaleActClearBanner,
  getWinDrawerDelayMs,
  getWinModalNextCtaLabel,
  WIN_DRAWER_DELAY_MS,
} from '../../src/ui/WinModal';

const { mockPlayWin, mockPlayFinaleWin } = vi.hoisted(() => ({
  mockPlayWin: vi.fn(),
  mockPlayFinaleWin: vi.fn(),
}));

vi.mock('../../src/audio/client', async () => {
  const actual = await vi.importActual<typeof import('../../src/audio/client')>(
    '../../src/audio/client',
  );
  return {
    ...actual,
    playWin: mockPlayWin,
    playFinaleWin: mockPlayFinaleWin,
  };
});

import { useGameStore } from '../../src/store/useGameStore';

function solveActiveLevelInStore(levelId: string) {
  const store = useGameStore.getState();
  store.setSceneMounted(false);
  store.setDeterministicMode(true);
  store.loadLevel(levelId);

  const lvl = useGameStore.getState().level;
  const solved = solveLevel(lvl);
  expect(solved.status).toBe('solvable');

  for (const step of solved.steps!) {
    const s = useGameStore.getState();
    if (step.type === 'rotatePrism') {
      expect(s.interactPrism(step.prismId, step.standPos)).toBe(true);
    } else if (step.type === 'rotateSplitter') {
      expect(s.interactSplitter(step.splitterId, step.standPos)).toBe(true);
    } else if (step.type === 'rotateVerticalPrism') {
      expect(s.interactVerticalPrism(step.verticalPrismId, step.standPos)).toBe(true);
    } else if (step.type === 'pushBlock') {
      expect(s.interactBlock(step.blockId, step.dir)).toBe(true);
    } else if (step.type === 'moveToGoal') {
      expect(s.moveTo(step.target)).toBe(true);
    }
  }
  expect(useGameStore.getState().state.isWon).toBe(true);
}

describe('Finale Trilogy: isFinale vs isGrandFinale split', () => {
  beforeEach(() => {
    mockPlayWin.mockClear();
    mockPlayFinaleWin.mockClear();
  });

  it('distinguishes Grand Finale (Act 3 & legacy isFinale) from Acts 1 & 2 and normal levels', () => {
    expect(isGrandFinale({})).toBe(false);
    expect(isGrandFinale({ isFinale: false })).toBe(false);
    expect(isGrandFinale({ isFinale: true })).toBe(true);
    expect(isGrandFinale({ isFinale: true, finaleAct: 1 })).toBe(false);
    expect(isGrandFinale({ isFinale: true, finaleAct: 2 })).toBe(false);
    expect(isGrandFinale({ isFinale: true, finaleAct: 3 })).toBe(true);
    expect(isGrandFinale({ finaleAct: 3 })).toBe(true);

    const l37 = LEVELS.find((l) => l.id === 'level37')!;
    const lEa = LEVELS.find((l) => l.id === 'levelEa')!;
    const lEb = LEVELS.find((l) => l.id === 'levelEb')!;
    const lEc = LEVELS.find((l) => l.id === 'levelEc')!;

    expect(Boolean(l37.isFinale)).toBe(false);
    expect(lEa.isFinale).toBe(true);
    expect(lEb.isFinale).toBe(true);
    expect(lEc.isFinale).toBe(true);
    expect(isGrandFinale(lEa)).toBe(false);
    expect(isGrandFinale(lEb)).toBe(false);
    expect(isGrandFinale(lEc)).toBe(true);
  });

  it('computes WinModal delay, pagoda clear banners, and transition CTA labels cleanly per act', () => {
    const l36 = LEVELS.find((l) => l.id === 'level36')!;
    const l37 = LEVELS.find((l) => l.id === 'level37')!;
    const lEa = LEVELS.find((l) => l.id === 'levelEa')!;
    const lEb = LEVELS.find((l) => l.id === 'levelEb')!;
    const lEc = LEVELS.find((l) => l.id === 'levelEc')!;

    expect(getWinDrawerDelayMs(l37)).toBe(WIN_DRAWER_DELAY_MS);
    expect(getWinDrawerDelayMs(lEa)).toBe(WIN_DRAWER_DELAY_MS);
    expect(getWinDrawerDelayMs(lEb)).toBe(WIN_DRAWER_DELAY_MS);
    expect(getWinDrawerDelayMs(lEc)).toBe(FINALE_WIN_DRAWER_DELAY_MS);

    expect(getFinaleActClearBanner(l37)).toBeNull();
    expect(getFinaleActClearBanner(lEa)).toContain('禅塔底层已点亮');
    expect(getFinaleActClearBanner(lEb)).toContain('禅塔中层已点亮');
    expect(getFinaleActClearBanner(lEc)).toBeNull();

    expect(getWinModalNextCtaLabel(l36, l37)).toBe('下一关');
    expect(getWinModalNextCtaLabel(l37, lEa)).toBe('开启终章 · 破镜开基');
    expect(getWinModalNextCtaLabel(lEa, lEb)).toBe('步入终章·二 · 垂光接霄');
    expect(getWinModalNextCtaLabel(lEb, lEc)).toBe('登顶终章·三 · 万象归禅');
  });

  it('triggers standard playWin() on Finale Acts 1 & 2 and bronze-bowl playFinaleWin() strictly on Act 3', () => {
    solveActiveLevelInStore('levelEa');
    expect(mockPlayWin).toHaveBeenCalledTimes(1);
    expect(mockPlayFinaleWin).not.toHaveBeenCalled();
    expect(useGameStore.getState().finalePhase).toBe('idle');

    mockPlayWin.mockClear();
    mockPlayFinaleWin.mockClear();

    solveActiveLevelInStore('levelEb');
    expect(mockPlayWin).toHaveBeenCalledTimes(1);
    expect(mockPlayFinaleWin).not.toHaveBeenCalled();
    expect(useGameStore.getState().finalePhase).toBe('idle');

    mockPlayWin.mockClear();
    mockPlayFinaleWin.mockClear();

    solveActiveLevelInStore('levelEc');
    expect(mockPlayFinaleWin).toHaveBeenCalledTimes(1);
    expect(mockPlayWin).not.toHaveBeenCalled();
    // Deterministic mode skips 5.3s cinematic directly to showcase freeze frame
    expect(useGameStore.getState().finalePhase).toBe('showcase');
  });

  it('manages FinalePhase FSM transitions (tower -> skip -> showcase <-> hidden -> exit/reset)', () => {
    const store = useGameStore.getState();
    store.setSceneMounted(false);
    store.setDeterministicMode(false);
    store.loadLevel('level01');
    expect(useGameStore.getState().finalePhase).toBe('idle');

    // Replay showcase from another level starts at 'tower' (when reduced motion is off)
    store.enterFinaleShowcase({ replay: true, targetPhase: 'tower' });
    expect(useGameStore.getState().finalePhase).toBe('tower');
    expect(useGameStore.getState().finaleReplayMode).toBe(true);

    // Skip jumps straight to 'showcase'
    useGameStore.getState().skipFinaleSequence();
    expect(useGameStore.getState().finalePhase).toBe('showcase');

    // Toggle hide UI switches showcase <-> hidden cleanly
    useGameStore.getState().toggleFinaleUiHidden();
    expect(useGameStore.getState().finalePhase).toBe('hidden');
    useGameStore.getState().toggleFinaleUiHidden();
    expect(useGameStore.getState().finalePhase).toBe('showcase');

    // Exit restores idle & clears replay flag
    useGameStore.getState().exitFinaleSequence();
    expect(useGameStore.getState().finalePhase).toBe('idle');
    expect(useGameStore.getState().finaleReplayMode).toBe(false);

    // Loading a level or resetting always returns to idle
    useGameStore.getState().setFinalePhase('showcase');
    expect(useGameStore.getState().finalePhase).toBe('showcase');
    useGameStore.getState().resetLevel();
    expect(useGameStore.getState().finalePhase).toBe('idle');
  });
});
