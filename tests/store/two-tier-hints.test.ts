import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  evaluateEarnedStars,
  readStoredSeenTips,
  SEEN_TIPS_STORAGE_KEY,
  writeStoredSeenTips,
} from '../../src/store/persistence';
import { useGameStore } from '../../src/store/useGameStore';
import { getOnboardingGuide, isMechanicTipLevel } from '../../src/ui/onboarding';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: vi.fn((k: string) => map.get(k) ?? null),
    setItem: vi.fn((k: string, v: string) => {
      map.set(k, v);
    }),
  };
}

function solveLevel01Optimally() {
  const store = useGameStore.getState();
  expect(store.interactPrism('p1')).toBe(true);
  expect(useGameStore.getState().interactPrism('p1')).toBe(true);
  const goal = useGameStore.getState().level.goal;
  expect(useGameStore.getState().moveTo(goal)).toBe(true);
}

describe('two-tier hint system & anti-star-scumming rules', () => {
  beforeEach(() => {
    useGameStore.setState({
      completedStars: {},
      bestMoves: {},
      seenTips: {},
      dismissedOnboarding: {},
      deterministicMode: true,
      sceneMounted: false,
      showCover: false,
    });
    useGameStore.getState().loadLevel('level01');
  });

  it('keeps Tier 1 hint free and awards full 3 stars on optimal clear', () => {
    useGameStore.getState().requestHint();
    const afterTier1 = useGameStore.getState();
    expect(afterTier1.hintTier).toBe(1);
    expect(afterTier1.hintStep).not.toBeNull();
    expect(afterTier1.usedExplicitHint).toBe(false);

    // Valid step clears transient hintTier/hintStep
    expect(useGameStore.getState().interactPrism('p1')).toBe(true);
    expect(useGameStore.getState().hintTier).toBe(0);
    expect(useGameStore.getState().hintStep).toBeNull();

    // Another Tier 1 hint on next state is still free
    useGameStore.getState().requestHint();
    expect(useGameStore.getState().hintTier).toBe(1);
    expect(useGameStore.getState().usedExplicitHint).toBe(false);

    expect(useGameStore.getState().interactPrism('p1')).toBe(true);
    expect(useGameStore.getState().moveTo(useGameStore.getState().level.goal)).toBe(true);

    const final = useGameStore.getState();
    expect(final.state.isWon).toBe(true);
    expect(final.state.moves).toBeLessThanOrEqual(final.level.parMoves);
    expect(final.lastWinSummary?.earnedStars).toBe(3);
    expect(final.lastWinSummary?.usedExplicitHint).toBe(false);
    expect(final.completedStars.level01).toBe(3);
  });

  it('caps earned stars at 2 when Tier 2 explicit hint is triggered, even on optimal moves', () => {
    useGameStore.getState().requestHint();
    expect(useGameStore.getState().hintTier).toBe(1);
    expect(useGameStore.getState().usedExplicitHint).toBe(false);

    // Second click on same state escalates to Tier 2
    useGameStore.getState().requestHint();
    const afterTier2 = useGameStore.getState();
    expect(afterTier2.hintTier).toBe(2);
    expect(afterTier2.hintStep).not.toBeNull();
    expect(afterTier2.usedExplicitHint).toBe(true);

    solveLevel01Optimally();

    const final = useGameStore.getState();
    expect(final.state.isWon).toBe(true);
    expect(final.state.moves).toBe(final.level.parMoves);
    expect(final.lastWinSummary?.earnedStars).toBe(2);
    expect(final.lastWinSummary?.usedExplicitHint).toBe(true);
    expect(final.completedStars.level01).toBe(2);
  });

  it('preserves usedExplicitHint across Undo, but clears it on Reset', () => {
    expect(useGameStore.getState().interactPrism('p1')).toBe(true);
    expect(useGameStore.getState().undoStack.length).toBe(1);

    // Escalate to Tier 2
    useGameStore.getState().requestHint();
    useGameStore.getState().requestHint();
    expect(useGameStore.getState().usedExplicitHint).toBe(true);

    // Undo clears active hint display but MUST keep usedExplicitHint = true
    expect(useGameStore.getState().undo()).toBe(true);
    const afterUndo = useGameStore.getState();
    expect(afterUndo.hintTier).toBe(0);
    expect(afterUndo.hintStep).toBeNull();
    expect(afterUndo.usedExplicitHint).toBe(true);

    // Winning after undo is still capped at 2 stars
    solveLevel01Optimally();
    expect(useGameStore.getState().lastWinSummary?.earnedStars).toBe(2);
    expect(useGameStore.getState().completedStars.level01).toBe(2);

    // Reset clears usedExplicitHint so player can earn 3 stars cleanly
    useGameStore.getState().resetLevel();
    expect(useGameStore.getState().usedExplicitHint).toBe(false);
    expect(useGameStore.getState().hintTier).toBe(0);

    solveLevel01Optimally();
    expect(useGameStore.getState().lastWinSummary?.earnedStars).toBe(3);
    expect(useGameStore.getState().completedStars.level01).toBe(3);
  });

  it('never downgrades an existing 3-star record when re-clearing with Tier 2 hint', () => {
    // First earn 3 stars legitimately
    solveLevel01Optimally();
    expect(useGameStore.getState().completedStars.level01).toBe(3);

    // Replay using Tier 2 hint -> run summary shows 2 stars, stored record stays 3 stars
    useGameStore.getState().resetLevel();
    useGameStore.getState().requestHint();
    useGameStore.getState().requestHint();
    expect(useGameStore.getState().usedExplicitHint).toBe(true);

    solveLevel01Optimally();
    const final = useGameStore.getState();
    expect(final.lastWinSummary?.earnedStars).toBe(2);
    expect(final.lastWinSummary?.usedExplicitHint).toBe(true);
    expect(final.completedStars.level01).toBe(3);
  });

  it('does not trigger Tier 2 star penalty on an unsolvable state', () => {
    useGameStore.setState({
      solverResult: { status: 'unsolvable', visitedStates: 1 },
      solverPending: false,
    });
    useGameStore.getState().requestHint();
    useGameStore.getState().requestHint();

    const current = useGameStore.getState();
    expect(current.usedExplicitHint).toBe(false);
    expect(current.hintTier).toBe(0);
    expect(current.hintStep).toBeNull();
  });

  it('evaluates earned stars accurately with evaluateEarnedStars helper', () => {
    expect(evaluateEarnedStars(3, false)).toBe(3);
    expect(evaluateEarnedStars(2, false)).toBe(2);
    expect(evaluateEarnedStars(1, false)).toBe(1);
    expect(evaluateEarnedStars(3, true)).toBe(2);
    expect(evaluateEarnedStars(2, true)).toBe(2);
    expect(evaluateEarnedStars(1, true)).toBe(1);
  });
});

describe('seen-tips persistence and onboarding guide selector', () => {
  it('persists seen tips and isolates ?testMode=1 from localStorage reads/writes', () => {
    const storage = createMemoryStorage();
    expect(readStoredSeenTips(storage, '')).toEqual({});

    writeStoredSeenTips({ level04: true, level11: true }, storage, '');
    expect(storage.setItem).toHaveBeenCalledWith(
      SEEN_TIPS_STORAGE_KEY,
      JSON.stringify(['level04', 'level11']),
    );
    expect(readStoredSeenTips(storage, '')).toEqual({ level04: true, level11: true });

    storage.getItem.mockClear();
    storage.setItem.mockClear();
    expect(readStoredSeenTips(storage, '?testMode=1')).toEqual({});
    expect(storage.getItem).not.toHaveBeenCalled();

    writeStoredSeenTips({ level05: true }, storage, '?testMode=1');
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(readStoredSeenTips(storage, '')).toEqual({ level04: true, level11: true });
  });

  it('drives L01 two-stage onboarding, L02 pre-push onboarding, and hides in testMode or when cleared', () => {
    useGameStore.setState({
      completedStars: {},
      bestMoves: {},
      seenTips: {},
      dismissedOnboarding: {},
      deterministicMode: true,
      sceneMounted: false,
      showCover: false,
    });
    useGameStore.getState().loadLevel('level01');

    const s0 = useGameStore.getState();
    const g1 = getOnboardingGuide({
      level: s0.level,
      world: s0.world,
      isWon: false,
      showCover: false,
      isTestMode: false,
      deterministicMode: false,
      hasPushedInLevel: false,
      completedStars: {},
      bestMoves: {},
      seenTips: {},
      dismissedOnboarding: {},
    });
    expect(g1?.stageId).toBe('level01-prism');
    expect(g1?.highlightTarget).toEqual({ kind: 'prism', id: 'p1' });

    // Suppressed in ?testMode=1
    expect(
      getOnboardingGuide({
        level: s0.level,
        world: s0.world,
        isWon: false,
        showCover: false,
        isTestMode: true,
        deterministicMode: false,
        hasPushedInLevel: false,
        completedStars: {},
        bestMoves: {},
        seenTips: {},
        dismissedOnboarding: {},
      }),
    ).toBeNull();

    // Rotate p1 twice to materialize lightBridge -> Stage 2
    useGameStore.getState().interactPrism('p1');
    useGameStore.getState().interactPrism('p1');
    const s2 = useGameStore.getState();
    const g2 = getOnboardingGuide({
      level: s2.level,
      world: s2.world,
      isWon: false,
      showCover: false,
      isTestMode: false,
      deterministicMode: false,
      hasPushedInLevel: false,
      completedStars: {},
      bestMoves: {},
      seenTips: {},
      dismissedOnboarding: {},
    });
    expect(g2?.stageId).toBe('level01-goal');
    expect(g2?.highlightTarget).toEqual({ kind: 'goal', pos: s2.level.goal });

    // L02 shows before first push and disappears after push
    useGameStore.getState().loadLevel('level02');
    const l2 = useGameStore.getState();
    expect(
      getOnboardingGuide({
        level: l2.level,
        world: l2.world,
        isWon: false,
        showCover: false,
        isTestMode: false,
        deterministicMode: false,
        hasPushedInLevel: false,
        completedStars: {},
        bestMoves: {},
        seenTips: {},
        dismissedOnboarding: {},
      })?.stageId,
    ).toBe('level02-block');

    expect(
      getOnboardingGuide({
        level: l2.level,
        world: l2.world,
        isWon: false,
        showCover: false,
        isTestMode: false,
        deterministicMode: false,
        hasPushedInLevel: true,
        completedStars: {},
        bestMoves: {},
        seenTips: {},
        dismissedOnboarding: {},
      }),
    ).toBeNull();

    // Mechanic tips map precisely to L07, L08, L19, L31
    expect(isMechanicTipLevel('level07')).toBe(true);
    expect(isMechanicTipLevel('level08')).toBe(true);
    expect(isMechanicTipLevel('level19')).toBe(true);
    expect(isMechanicTipLevel('level31')).toBe(true);
    expect(isMechanicTipLevel('level32')).toBe(false);
    expect(isMechanicTipLevel('level04')).toBe(false);
    expect(isMechanicTipLevel('level01')).toBe(false);
  });
});
