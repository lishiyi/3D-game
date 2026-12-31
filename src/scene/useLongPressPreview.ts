import { useCallback, useEffect, useRef } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import { playPreview } from '../audio/client';
import { useGameStore } from '../store/useGameStore';
import {
  clearLongPressCharge,
  startLongPressCharge,
  triggerHaptic,
} from './interactionFeedback';
import { requestRenderWake } from './renderScheduler';
import { getTapSlopForPointer, pointerGesture } from './sceneUtils';

const LONG_PRESS_MS = 300;

/**
 * Unified 3-state pointer gesture hook for L-prisms, T-splitters, and vertical prisms:
 * - Quick tap (< 300ms, < pointer slop): normal click rotation
 * - Drag (>= pointer slop) or multi-touch pinch: cancels timer & preview so orbit/zoom never blocks
 * - Stationary single-pointer hold (>= 300ms, < pointer slop): triggers optical preview + soft SFX,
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
      const moveCancelPx = getTapSlopForPointer(ne.pointerType);
      const startX = ne.clientX;
      const startY = ne.clientY;
      let triggered = false;
      let timerId: number | null = null;
      let chargeWakeTimerId: number | null = null;
      let finished = false;

      if (!store.deterministicMode) {
        startLongPressCharge(kind, id, LONG_PRESS_MS);
        chargeWakeTimerId = window.setTimeout(() => {
          chargeWakeTimerId = null;
          if (!finished) requestRenderWake({ shadow: false, boostMs: 420 });
        }, 90);
      }

      const teardown = () => {
        if (finished) return;
        finished = true;
        clearLongPressCharge(id);
        if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
        if (chargeWakeTimerId !== null) {
          window.clearTimeout(chargeWakeTimerId);
          chargeWakeTimerId = null;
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
        if (dist >= moveCancelPx) {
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
        clearLongPressCharge(id);
        suppressClickRef.current = true;
        cur.setBeamPreview({ kind, id });
        playPreview();
        triggerHaptic('tap', cur.deterministicMode);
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
