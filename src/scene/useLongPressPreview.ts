import { useCallback, useEffect, useRef } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import { playPreview } from '../audio/client';
import { useGameStore } from '../store/useGameStore';
import { pointerGesture } from './sceneUtils';

const LONG_PRESS_MS = 300;
const MOVE_CANCEL_PX = 8;

/**
 * Unified 3-state pointer gesture hook for L-prisms, T-splitters, and vertical prisms:
 * - Quick tap (< 300ms, < 8px): normal click rotation
 * - Drag (>= 8px) or multi-touch pinch: cancels timer & preview so orbit/zoom never blocks
 * - Stationary single-pointer hold (>= 300ms, < 8px): triggers optical preview + soft SFX,
 *   clears preview on release, and suppresses the trailing click rotation.
 */
export function useLongPressPreview(kind: 'prism' | 'splitter' | 'verticalPrism', id: string) {
  const suppressClickRef = useRef(false);
  const suppressResetTimerRef = useRef<number | null>(null);
  const cleanupActiveRef = useRef<(() => void) | null>(null);

  const clearSuppressResetTimer = useCallback(() => {
    if (suppressResetTimerRef.current !== null) {
      window.clearTimeout(suppressResetTimerRef.current);
      suppressResetTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupActiveRef.current?.();
      cleanupActiveRef.current = null;
      clearSuppressResetTimer();
    };
  }, [clearSuppressResetTimer]);

  const handlePointerDown = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      const store = useGameStore.getState();
      if (!store.isIdle || store.state.isWon || store.showCover) return;

      const ne = e.nativeEvent;
      if (ne.pointerType === 'mouse' && ne.button !== 0) return;
      if (!ne.isPrimary || pointerGesture.getActivePointerCount() > 1) return;

      cleanupActiveRef.current?.();
      cleanupActiveRef.current = null;
      clearSuppressResetTimer();
      suppressClickRef.current = false;
      void import('./PreviewBeamOverlay');

      const pointerId = ne.pointerId;
      const startX = ne.clientX;
      const startY = ne.clientY;
      let triggered = false;
      let timerId: number | null = null;
      let finished = false;

      const teardown = () => {
        if (finished) return;
        finished = true;
        if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
        window.removeEventListener('pointerdown', onWindowPointerDown, true);
        window.removeEventListener('pointermove', onWindowPointerMove, true);
        window.removeEventListener('pointerup', onWindowPointerEnd, true);
        window.removeEventListener('pointercancel', onWindowPointerCancel, true);
        window.removeEventListener('blur', onWindowBlur);
        if (cleanupActiveRef.current === teardown) {
          cleanupActiveRef.current = null;
        }
      };

      const cancelPreview = () => {
        teardown();
        if (triggered) {
          useGameStore.getState().clearBeamPreview();
          suppressClickRef.current = true;
          clearSuppressResetTimer();
          suppressResetTimerRef.current = window.setTimeout(() => {
            suppressClickRef.current = false;
            suppressResetTimerRef.current = null;
          }, 120);
        }
      };

      const onWindowPointerDown = (ev: PointerEvent) => {
        // Any second finger cancels long-press immediately for unobstructed pinch-zoom
        if (ev.pointerId !== pointerId) {
          cancelPreview();
        }
      };

      const onWindowPointerMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
        if (dist >= MOVE_CANCEL_PX) {
          cancelPreview();
        }
      };

      const onWindowPointerEnd = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        cancelPreview();
      };

      const onWindowPointerCancel = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        cancelPreview();
      };

      const onWindowBlur = () => {
        cancelPreview();
      };

      cleanupActiveRef.current = () => {
        teardown();
        if (triggered) {
          useGameStore.getState().clearBeamPreview();
        }
      };

      window.addEventListener('pointerdown', onWindowPointerDown, true);
      window.addEventListener('pointermove', onWindowPointerMove, true);
      window.addEventListener('pointerup', onWindowPointerEnd, true);
      window.addEventListener('pointercancel', onWindowPointerCancel, true);
      window.addEventListener('blur', onWindowBlur);

      timerId = window.setTimeout(() => {
        timerId = null;
        if (finished) return;
        const cur = useGameStore.getState();
        if (
          !cur.isIdle ||
          cur.state.isWon ||
          cur.showCover ||
          pointerGesture.getActivePointerCount() > 1
        ) {
          teardown();
          return;
        }
        triggered = true;
        suppressClickRef.current = true;
        cur.setBeamPreview({ kind, id });
        playPreview();
      }, LONG_PRESS_MS);
    },
    [kind, id, clearSuppressResetTimer],
  );

  const consumeSuppressedClick = useCallback((): boolean => {
    if (!suppressClickRef.current) return false;
    suppressClickRef.current = false;
    clearSuppressResetTimer();
    return true;
  }, [clearSuppressResetTimer]);

  return {
    handlePointerDown,
    consumeSuppressedClick,
  };
}
