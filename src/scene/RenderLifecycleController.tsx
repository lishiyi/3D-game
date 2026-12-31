import { useEffect, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGameStore } from '../store/useGameStore';
import {
  IDLE_BOOST_DURATION_MS,
  IDLE_FRAME_INTERVAL_MS,
  recordRenderedFrame,
  requestRenderWake,
  subscribeRenderWake,
  updateRenderDiagnostics,
} from './renderScheduler';
import { pointerGesture } from './pointerGesture';

/**
 * Drives frameloop="demand" with:
 * - On-demand shadowMap updates (gl.shadowMap.autoUpdate = false)
 * - 60fps during interaction/camera motion/animations/cover orbit/finale cinematic beats
 * - 22-24fps calm idle throttle after 1.8s stillness
 * - Complete pause when document.hidden === true (visibilitychange)
 * - Immediate deterministic invalidation in ?testMode=1
 */
export function RenderLifecycleController({
  cameraActiveRef,
  preserveDrawingBuffer,
}: {
  cameraActiveRef: MutableRefObject<boolean>;
  preserveDrawingBuffer: boolean;
}) {
  const { gl, invalidate } = useThree();
  const shadowFramesLeftRef = useRef(3);
  const highFpsUntilRef = useRef(0);

  // Configure on-demand shadow map updates once WebGLRenderer is ready
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    shadowFramesLeftRef.current = 3;
    updateRenderDiagnostics({
      frameloop: 'demand',
      preserveDrawingBuffer,
      shadowAutoUpdate: gl.shadowMap.autoUpdate,
    });
    invalidate();
  }, [gl, invalidate, preserveDrawingBuffer]);

  // Execute on-demand shadow map updates only while dirty or animating
  useFrame(() => {
    const store = useGameStore.getState();
    const needsShadow =
      !store.isIdle || store.activeAnimation !== null || shadowFramesLeftRef.current > 0;
    if (needsShadow) {
      gl.shadowMap.needsUpdate = true;
      if (shadowFramesLeftRef.current > 0) {
        shadowFramesLeftRef.current -= 1;
      }
    } else {
      gl.shadowMap.needsUpdate = false;
    }
    updateRenderDiagnostics({ pendingShadowFrames: shadowFramesLeftRef.current });
    recordRenderedFrame(needsShadow);
  });

  // Wire Zustand store changes, external wake signals, visibilitychange pause, and adaptive FPS driver
  useEffect(() => {
    let disposed = false;
    let rafId: number | null = null;
    let timerId: number | null = null;
    highFpsUntilRef.current = performance.now() + IDLE_BOOST_DURATION_MS;

    const cancelScheduled = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleNext = () => {
      if (disposed) return;
      cancelScheduled();

      if (typeof document !== 'undefined' && document.hidden) {
        updateRenderDiagnostics({ mode: 'paused', targetFps: 0 });
        return;
      }

      const store = useGameStore.getState();
      if (store.deterministicMode) {
        updateRenderDiagnostics({ mode: 'deterministic', targetFps: 0 });
        if (!store.isIdle || store.activeAnimation !== null || shadowFramesLeftRef.current > 0) {
          rafId = window.requestAnimationFrame(() => {
            rafId = null;
            if (disposed || document.hidden) return;
            invalidate();
            scheduleNext();
          });
        }
        return;
      }

      const finaleCinematic =
        store.finalePhase === 'tower' ||
        store.finalePhase === 'rising' ||
        store.finalePhase === 'bloom';
      const now = performance.now();
      const isActive =
        now < highFpsUntilRef.current ||
        !store.isIdle ||
        store.activeAnimation !== null ||
        store.showCover ||
        store.beamPreview !== null ||
        finaleCinematic ||
        cameraActiveRef.current ||
        pointerGesture.getActivePointerCount() > 0;

      if (isActive) {
        updateRenderDiagnostics({ mode: 'active', targetFps: 60 });
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          if (disposed || document.hidden) return;
          invalidate();
          scheduleNext();
        });
      } else {
        updateRenderDiagnostics({
          mode: 'idle-throttled',
          targetFps: Math.round(1000 / IDLE_FRAME_INTERVAL_MS),
        });
        timerId = window.setTimeout(() => {
          timerId = null;
          if (disposed || document.hidden) return;
          invalidate();
          scheduleNext();
        }, IDLE_FRAME_INTERVAL_MS);
      }
    };

    const wake = (opts: { shadow?: boolean; shadowFrames?: number; boostMs?: number } = {}) => {
      if (disposed) return;
      if (opts.shadow) {
        shadowFramesLeftRef.current = Math.max(
          shadowFramesLeftRef.current,
          opts.shadowFrames ?? 2,
        );
        updateRenderDiagnostics({ pendingShadowFrames: shadowFramesLeftRef.current });
      }
      const boost = opts.boostMs ?? IDLE_BOOST_DURATION_MS;
      if (boost > 0) {
        highFpsUntilRef.current = Math.max(highFpsUntilRef.current, performance.now() + boost);
      }
      if (typeof document === 'undefined' || !document.hidden) {
        invalidate();
        scheduleNext();
      }
    };

    const unsubWake = subscribeRenderWake(wake);

    const unsubStore = useGameStore.subscribe((next, prev) => {
      const shadowRelevant =
        next.level !== prev.level ||
        next.state !== prev.state ||
        next.world !== prev.world ||
        next.theme !== prev.theme ||
        next.isIdle !== prev.isIdle ||
        next.activeAnimation !== prev.activeAnimation ||
        next.visualPhase !== prev.visualPhase ||
        next.deterministicMode !== prev.deterministicMode ||
        next.finalePhase !== prev.finalePhase;

      const visualRelevant =
        shadowRelevant ||
        next.showCover !== prev.showCover ||
        next.beamPreview !== prev.beamPreview ||
        next.hintStep !== prev.hintStep ||
        next.hintTier !== prev.hintTier ||
        next.pendingPrismSelection !== prev.pendingPrismSelection ||
        next.pendingSplitterSelection !== prev.pendingSplitterSelection ||
        next.pendingVerticalPrismSelection !== prev.pendingVerticalPrismSelection ||
        next.pendingBlockPush !== prev.pendingBlockPush ||
        next.rejectShake !== prev.rejectShake ||
        next.cameraCommandSeq !== prev.cameraCommandSeq ||
        next.firstPushAnchor !== prev.firstPushAnchor ||
        next.levelDrawerOpen !== prev.levelDrawerOpen ||
        next.seenTips !== prev.seenTips ||
        next.dismissedOnboarding !== prev.dismissedOnboarding;

      if (visualRelevant) {
        wake({ shadow: shadowRelevant, shadowFrames: shadowRelevant ? 2 : 0 });
      }
    });

    const onVisibilityChange = () => {
      if (document.hidden) {
        cancelScheduled();
        updateRenderDiagnostics({ mode: 'paused', targetFps: 0 });
      } else {
        wake({ shadow: true, shadowFrames: 1, boostMs: 600 });
      }
    };

    const onResize = () => {
      wake({ shadow: false, boostMs: 600 });
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('resize', onResize);

    // Kick initial render scheduling immediately
    wake({ shadow: true, shadowFrames: 2, boostMs: IDLE_BOOST_DURATION_MS });

    return () => {
      disposed = true;
      cancelScheduled();
      unsubWake();
      unsubStore();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('resize', onResize);
    };
  }, [invalidate, cameraActiveRef]);

  return null;
}

export function ShadowSync() {
  useEffect(() => {
    requestRenderWake({ shadow: true, shadowFrames: 2, boostMs: 400 });
  }, []);
  return null;
}
