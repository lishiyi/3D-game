import { beforeEach, describe, expect, it } from 'vitest';
import { createPentatonicSynth } from '../../src/audio/synth';
import {
  computeNextQuarterTurnAzimuth,
  getDragDeadzoneForPointer,
  getTapSlopForPointer,
  MOUSE_DRAG_DEADZONE_PX,
  MOUSE_TAP_SLOP_PX,
  TOUCH_DRAG_DEADZONE_PX,
  TOUCH_TAP_SLOP_PX,
} from '../../src/scene/sceneUtils';
import { useGameStore } from '../../src/store/useGameStore';

describe('Game feel enhancements', () => {
  beforeEach(() => {
    useGameStore.getState().setDeterministicMode(false);
    useGameStore.getState().setSceneMounted(false);
    useGameStore.getState().loadLevel('level01');
  });

  it('allows undoing an accidental in-progress Reset while preserving prior undo history and hint penalty', () => {
    // Rotate prism twice so we have 2 moves and 2 undo snapshots
    expect(useGameStore.getState().interactPrism('p1')).toBe(true);
    expect(useGameStore.getState().interactPrism('p1')).toBe(true);
    const beforeReset = useGameStore.getState();
    expect(beforeReset.state.moves).toBe(2);
    expect(beforeReset.undoStack.length).toBe(2);

    // Escalate to tier-2 hint to verify Reset -> Undo cannot exploit 3-star cap
    useGameStore.getState().requestHint();
    useGameStore.getState().requestHint();
    expect(useGameStore.getState().usedExplicitHint).toBe(true);

    // Accidental Reset
    const prevSeq = useGameStore.getState().resetRecoverableSeq;
    useGameStore.getState().resetLevel();
    const afterReset = useGameStore.getState();
    expect(afterReset.state.moves).toBe(0);
    expect(afterReset.usedExplicitHint).toBe(false);
    expect(afterReset.undoStack.length).toBe(1);
    expect(afterReset.resetRecoverableSeq).toBe(prevSeq + 1);

    // Undo recovers full pre-reset state, full prior undo stack, and hint flag
    expect(useGameStore.getState().undo()).toBe(true);
    const recovered = useGameStore.getState();
    expect(recovered.state.moves).toBe(2);
    expect(recovered.state.prismFacings.p1).toBe(beforeReset.state.prismFacings.p1);
    expect(recovered.undoStack.length).toBe(2);
    expect(recovered.usedExplicitHint).toBe(true);

    // Subsequent normal undo continues stepping back cleanly
    expect(useGameStore.getState().undo()).toBe(true);
    expect(useGameStore.getState().state.moves).toBe(1);
    expect(useGameStore.getState().undoStack.length).toBe(1);
  });

  it('does not create recovery undo entry when resetting an already-fresh or won level', () => {
    useGameStore.getState().resetLevel();
    expect(useGameStore.getState().undoStack.length).toBe(0);

    // Solve level01 cleanly, then Reset (replay)
    for (let i = 0; i < 8 && !useGameStore.getState().state.isWon; i += 1) {
      expect(useGameStore.getState().applyDebugSolutionStep()).toBe(true);
    }
    expect(useGameStore.getState().state.isWon).toBe(true);

    useGameStore.getState().resetLevel();
    expect(useGameStore.getState().undoStack.length).toBe(0);
  });

  it('buffers rapid follow-up taps during short action animations and executes on completion', () => {
    useGameStore.getState().setSceneMounted(true);
    // Walk adjacent to p1 first and settle to idle
    expect(useGameStore.getState().interactPrism('p1')).toBe(true);
    const firstAnim = useGameStore.getState().activeAnimation;
    expect(firstAnim).not.toBeNull();
    useGameStore.getState().completeAnimation(firstAnim!.id);
    expect(useGameStore.getState().isIdle).toBe(true);

    const facingAfterFirst = useGameStore.getState().state.prismFacings.p1;
    // Second tap while already adjacent starts directly in 'action' phase (walkDurationSec === 0)
    expect(useGameStore.getState().interactPrism('p1')).toBe(true);
    const secondAnim = useGameStore.getState().activeAnimation;
    expect(secondAnim).not.toBeNull();
    expect(useGameStore.getState().visualPhase).toBe('action');
    expect(useGameStore.getState().state.moves).toBe(2);

    // Third rapid tap while in 'action' phase is buffered instead of hard-snapping
    expect(useGameStore.getState().interactPrism('p1')).toBe(true);
    expect(useGameStore.getState().hasBufferedInput).toBe(true);
    expect(useGameStore.getState().state.moves).toBe(2);

    // Completing the second animation immediately triggers the buffered third rotation
    useGameStore.getState().completeAnimation(secondAnim!.id);
    const afterChain = useGameStore.getState();
    expect(afterChain.hasBufferedInput).toBe(false);
    expect(afterChain.state.moves).toBe(3);
    expect(afterChain.state.prismFacings.p1).toBe(((facingAfterFirst ?? 0) + 2) % 4);
    expect(afterChain.activeAnimation?.actionTargetPos).toEqual(afterChain.level.prisms[0]!.pos);
  });

  it('snaps quarter-turn camera steps to canonical isometric angles', () => {
    const isoSE = Math.PI / 4;
    const isoNE = (Math.PI * 3) / 4;
    const isoSW = -Math.PI / 4;

    expect(computeNextQuarterTurnAzimuth(isoSE, 1)).toBeCloseTo(isoNE, 5);
    expect(computeNextQuarterTurnAzimuth(isoSE, -1)).toBeCloseTo(isoSW, 5);

    // Slightly dragged +10deg off iso-SE: stepping +1 snaps cleanly to iso-NE (not +90deg skewed)
    const slightlyOff = isoSE + (10 * Math.PI) / 180;
    expect(computeNextQuarterTurnAzimuth(slightlyOff, 1)).toBeCloseTo(isoNE, 5);
    // Stepping -1 when only 10deg past iso-SE steps back to iso-SW so the rotation feels decisive
    expect(computeNextQuarterTurnAzimuth(slightlyOff, -1)).toBeCloseTo(isoSW, 5);

    // Dragged 40deg past iso-SE: stepping -1 cleanly aligns back onto iso-SE
    const farOff = isoSE + (40 * Math.PI) / 180;
    expect(computeNextQuarterTurnAzimuth(farOff, -1)).toBeCloseTo(isoSE, 5);
  });

  it('distinguishes touch vs mouse tap slop and drag deadzone thresholds', () => {
    expect(getTapSlopForPointer('touch')).toBe(TOUCH_TAP_SLOP_PX);
    expect(getTapSlopForPointer('pen')).toBe(TOUCH_TAP_SLOP_PX);
    expect(getTapSlopForPointer('mouse')).toBe(MOUSE_TAP_SLOP_PX);
    expect(getDragDeadzoneForPointer('touch')).toBe(TOUCH_DRAG_DEADZONE_PX);
    expect(getDragDeadzoneForPointer('mouse')).toBe(MOUSE_DRAG_DEADZONE_PX);
    expect(TOUCH_TAP_SLOP_PX).toBeGreaterThan(MOUSE_TAP_SLOP_PX);
    expect(TOUCH_DRAG_DEADZONE_PX).toBeGreaterThan(MOUSE_DRAG_DEADZONE_PX);
  });

  it('keeps playUndo safe no-op in headless/testMode environments', () => {
    const synth = createPentatonicSynth({ isTestMode: () => true, persistMute: false });
    expect(() => synth.playUndo()).not.toThrow();
  });
});
