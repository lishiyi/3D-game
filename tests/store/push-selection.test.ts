import { beforeEach, describe, expect, it } from 'vitest';
import type { LevelDefinition } from '../../src/core/types';
import { useGameStore } from '../../src/store/useGameStore';

function createOpenPushLevel(): LevelDefinition {
  const tiles: LevelDefinition['tiles'] = [];
  for (let x = 0; x < 5; x += 1) {
    for (let z = 0; z < 5; z += 1) {
      tiles.push({ pos: [x, 0, z], type: 'solid' });
    }
  }
  return {
    id: 'test-push-selection',
    name: 'Test Push Selection',
    gridSize: [5, 2, 5],
    expectedMinMoves: 1,
    parMoves: 1,
    tiles,
    emitters: [],
    prisms: [],
    blocks: [{ id: 'b1', pos: [2, 1, 2] }],
    playerStart: [0, 1, 2],
    goal: [4, 1, 4],
  };
}

describe('pendingBlockPush interaction via moveTo', () => {
  beforeEach(() => {
    const store = useGameStore.getState();
    store.setDeterministicMode(true);
    store.loadCustomLevel(createOpenPushLevel());
  });

  it('pushes the block when tapping a valid push target cell during pendingBlockPush', () => {
    const store = useGameStore.getState();
    expect(store.interactBlock('b1')).toBe(false);

    const pending = useGameStore.getState().pendingBlockPush;
    expect(pending?.blockId).toBe('b1');
    expect(pending?.dirs).toEqual(expect.arrayContaining(['N', 'E', 'S', 'W']));

    // Tapping the east target cell [3, 1, 2] pushes the block east instead of walking there
    const pushed = useGameStore.getState().moveTo([3, 1, 2]);
    expect(pushed).toBe(true);

    const next = useGameStore.getState();
    expect(next.pendingBlockPush).toBeNull();
    expect(next.state.moves).toBe(1);
    expect(next.state.blocks[0]?.pos).toEqual([3, 1, 2]);
    expect(next.state.playerPos).toEqual([1, 1, 2]);
  });

  it('cancels pendingBlockPush without walking when tapping a non-target cell', () => {
    const store = useGameStore.getState();
    store.interactBlock('b1');
    expect(useGameStore.getState().pendingBlockPush?.blockId).toBe('b1');

    // Mis-tapping a cell beyond the arrow [4, 1, 2] only clears selection; player stays put
    const moved = useGameStore.getState().moveTo([4, 1, 2]);
    expect(moved).toBe(false);

    const afterCancel = useGameStore.getState();
    expect(afterCancel.pendingBlockPush).toBeNull();
    expect(afterCancel.state.playerPos).toEqual([0, 1, 2]);
    expect(afterCancel.state.blocks[0]?.pos).toEqual([2, 1, 2]);
    expect(afterCancel.state.moves).toBe(0);

    // Subsequent tap walks normally
    expect(useGameStore.getState().moveTo([4, 1, 2])).toBe(true);
    expect(useGameStore.getState().state.playerPos).toEqual([4, 1, 2]);
  });
});
