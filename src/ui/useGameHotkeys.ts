import { useEffect } from 'react';
import { useGameStore } from '../store/useGameStore';

/**
 * Desktop keyboard shortcuts for Helio-Terrarium:
 * - Z / Backspace: Undo
 * - R: Reset level
 * - Q / E: Rotate camera -/+ 90deg (snapped to canonical isometric angles)
 * - H: Request hint
 * - Escape: Close drawer / clear active selection / restore hidden finale UI
 * - Enter / Space: Advance to next level when WinModal is visible
 */
export function useGameHotkeys(nextLevelId: string | null): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const store = useGameStore.getState();
      if (store.showCover) return;
      if (store.finalePhase !== 'idle') {
        if (e.key === 'Escape' && store.finalePhase === 'hidden') {
          store.toggleFinaleUiHidden();
        }
        return;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === 'Escape') {
        if (store.levelDrawerOpen) {
          e.preventDefault();
          store.setLevelDrawerOpen(false);
        } else {
          store.clearSelections();
        }
        return;
      }
      if (store.levelDrawerOpen) return;
      if (
        (e.key === 'Enter' || e.key === ' ') &&
        store.state.isWon &&
        store.isIdle &&
        nextLevelId &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        e.preventDefault();
        store.loadLevel(nextLevelId);
        return;
      }
      const key = e.key.toLowerCase();
      if ((key === 'z' || e.key === 'Backspace') && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        store.undo();
      } else if (key === 'r' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        store.resetLevel();
      } else if (key === 'q' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        store.rotateCameraStep(-1);
      } else if (key === 'e' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        store.rotateCameraStep(1);
      } else if (key === 'h' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        store.requestHint();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [nextLevelId]);
}
