import { lazy, Suspense, useEffect, useRef, type MutableRefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { isGrandFinale } from '../core/types';
import { isTestModeUrl } from '../store/persistence';
import {
  animationClock,
  useGameStore,
  type DebugCameraPreset,
} from '../store/useGameStore';
import {
  IDLE_BOOST_DURATION_MS,
  IDLE_FRAME_INTERVAL_MS,
  recordRenderedFrame,
  requestRenderWake,
  subscribeRenderWake,
  updateRenderDiagnostics,
} from './renderScheduler';
import {
  computeInteractiveAdaptiveZoom,
  getInteractiveBoardMetrics,
  pointerGesture,
} from './sceneUtils';
import { getSceneTheme } from './themes';

const LazyDioramaBoard = lazy(() =>
  import('./DioramaBoard').then((m) => ({ default: m.DioramaBoard })),
);
const LazyInteractiveLayer = lazy(() =>
  import('./InteractiveLayer').then((m) => ({ default: m.InteractiveLayer })),
);
const LazyBeamRenderer = lazy(() =>
  import('./BeamRenderer').then((m) => ({ default: m.BeamRenderer })),
);
const LazyPlayerAvatar = lazy(() =>
  import('./PlayerAvatar').then((m) => ({ default: m.PlayerAvatar })),
);
const LazyAtmosphereParticles = lazy(() =>
  import('./AtmosphereParticles').then((m) => ({ default: m.AtmosphereParticles })),
);
const LazyWashiSkyBackdrop = lazy(() =>
  import('./WashiSkyBackdrop').then((m) => ({ default: m.WashiSkyBackdrop })),
);
const LazyFinaleBeamPillar = lazy(() =>
  import('./FinaleBeamPillar').then((m) => ({ default: m.FinaleBeamPillar })),
);

function needsDebugBridge(): boolean {
  if (import.meta.env.DEV) return true;
  if (typeof window === 'undefined') return false;
  try {
    const p = new URLSearchParams(window.location.search);
    return p.get('debug') === '1' || p.get('testMode') === '1';
  } catch {
    return false;
  }
}

const ISO_POLAR_ANGLE = Math.atan(Math.SQRT2); // ~54.7356° from +Y (35.264° elevation)
const CAMERA_DISTANCE = 22;
const WIN_ORBIT_RAD_PER_SEC = 0.16;
const FINALE_WIN_ORBIT_RAD_PER_SEC = 0.11;
const FINALE_WIN_POLAR_ANGLE = 0.84;
const COVER_ORBIT_RAD_PER_SEC = 0.14;

function presetToSpherical(preset: DebugCameraPreset): { azimuth: number; polar: number } {
  switch (preset) {
    case 'iso-se':
      return { azimuth: Math.PI / 4, polar: ISO_POLAR_ANGLE };
    case 'iso-ne':
      return { azimuth: (Math.PI * 3) / 4, polar: ISO_POLAR_ANGLE };
    case 'iso-nw':
      return { azimuth: -(Math.PI * 3) / 4, polar: ISO_POLAR_ANGLE };
    case 'iso-sw':
      return { azimuth: -Math.PI / 4, polar: ISO_POLAR_ANGLE };
    case 'top':
      return { azimuth: 0, polar: 0.04 };
  }
}

function setCameraFromSpherical(
  camera: THREE.OrthographicCamera,
  target: THREE.Vector3,
  azimuth: number,
  polar: number,
) {
  const sinP = Math.sin(polar);
  const x = target.x + CAMERA_DISTANCE * sinP * Math.sin(azimuth);
  const y = target.y + CAMERA_DISTANCE * Math.cos(polar);
  const z = target.z + CAMERA_DISTANCE * sinP * Math.cos(azimuth);
  camera.position.set(x, y, z);
  camera.lookAt(target);
}

function CameraRig({
  cameraAzimuthRef,
  cameraActiveRef,
}: {
  cameraAzimuthRef: MutableRefObject<number>;
  cameraActiveRef: MutableRefObject<boolean>;
}) {
  const { camera, gl, size } = useThree();
  const level = useGameStore((s) => s.level);
  const isWon = useGameStore((s) => s.state.isWon);
  const isIdle = useGameStore((s) => s.isIdle);
  const showCover = useGameStore((s) => s.showCover);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const cameraCommandSeq = useGameStore((s) => s.cameraCommandSeq);
  const cameraCommand = useGameStore((s) => s.cameraCommand);

  const centerRef = useRef(new THREE.Vector3(2.5, 1.2, 2));
  const curAzimuthRef = useRef(Math.PI / 4);
  const curPolarRef = useRef(ISO_POLAR_ANGLE);
  const curZoomRef = useRef(54);
  const targetAzimuthRef = useRef(Math.PI / 4);
  const targetPolarRef = useRef(ISO_POLAR_ANGLE);
  const targetZoomRef = useRef(54);
  const zoomBoundsRef = useRef({ min: 24, max: 180 });
  const lastLevelIdRef = useRef('');
  const winOrbitActiveRef = useRef(false);
  const winOrbitCancelledRef = useRef(false);
  const coverOrbitActiveRef = useRef(false);

  // Sync ceremonial victory orbit state (strictly disabled in deterministicMode)
  useEffect(() => {
    if (!isWon) {
      winOrbitActiveRef.current = false;
      winOrbitCancelledRef.current = false;
      return;
    }
    if (isIdle && !deterministicMode && !winOrbitCancelledRef.current) {
      winOrbitActiveRef.current = true;
      requestRenderWake({ shadow: false });
    } else {
      winOrbitActiveRef.current = false;
    }
  }, [isWon, isIdle, deterministicMode, level.id]);

  // Sync gentle ZenCover orbit state (disabled in deterministicMode)
  useEffect(() => {
    coverOrbitActiveRef.current = showCover && !deterministicMode;
    if (coverOrbitActiveRef.current) {
      requestRenderWake({ shadow: false });
    }
  }, [showCover, deterministicMode]);

  // Wire projection context and lightweight pointer orbit + 2-finger pinch + wheel zoom
  useEffect(() => {
    const ortho = camera as THREE.OrthographicCamera;
    ortho.near = -40;
    ortho.far = 85;
    ortho.updateProjectionMatrix();

    const dom = gl.domElement;
    let disposed = false;
    let clearProjection: (() => void) | null = null;
    if (needsDebugBridge()) {
      void import('./debugBridge').then((mod) => {
        if (disposed) return;
        mod.registerProjectionContext({ camera: ortho, domElement: dom });
        clearProjection = () => mod.registerProjectionContext(null);
      });
    }

    const pointers = new Map<number, { x: number; y: number }>();
    let prevPinchDist: number | null = null;

    const cancelWinOrbit = () => {
      if (winOrbitActiveRef.current) {
        winOrbitActiveRef.current = false;
        winOrbitCancelledRef.current = true;
        targetAzimuthRef.current = curAzimuthRef.current;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (useGameStore.getState().showCover) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      cancelWinOrbit();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const pts = [...pointers.values()];
        prevPinchDist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
      }
      requestRenderWake({ shadow: false });
    };

    const onPointerMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const next = { x: e.clientX, y: e.clientY };
      pointers.set(e.pointerId, next);

      if (pointers.size === 1) {
        const dx = next.x - prev.x;
        const dy = next.y - prev.y;
        targetAzimuthRef.current -= dx * 0.0095;
        targetPolarRef.current = THREE.MathUtils.clamp(
          targetPolarRef.current - dy * 0.0055,
          0.72,
          1.12,
        );
      } else if (pointers.size === 2) {
        const pts = [...pointers.values()];
        const dist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
        if (prevPinchDist && prevPinchDist > 4) {
          const factor = dist / prevPinchDist;
          targetZoomRef.current = THREE.MathUtils.clamp(
            targetZoomRef.current * factor,
            zoomBoundsRef.current.min,
            zoomBoundsRef.current.max,
          );
        }
        prevPinchDist = dist;
      }
      cameraActiveRef.current = true;
      requestRenderWake({ shadow: false });
    };

    const onPointerEnd = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) {
        prevPinchDist = null;
      }
      requestRenderWake({ shadow: false });
    };

    const onWheel = (e: WheelEvent) => {
      if (useGameStore.getState().showCover) return;
      e.preventDefault();
      cancelWinOrbit();
      const factor = e.deltaY > 0 ? 0.92 : 1.08;
      targetZoomRef.current = THREE.MathUtils.clamp(
        targetZoomRef.current * factor,
        zoomBoundsRef.current.min,
        zoomBoundsRef.current.max,
      );
      cameraActiveRef.current = true;
      requestRenderWake({ shadow: false });
    };

    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
    dom.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      disposed = true;
      clearProjection?.();
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      dom.removeEventListener('wheel', onWheel);
    };
  }, [camera, gl, cameraActiveRef]);

  // Fit orthographic zoom & target tightly to interactive entities whenever level or viewport changes
  useEffect(() => {
    const ortho = camera as THREE.OrthographicCamera;
    const { center } = getInteractiveBoardMetrics(level);
    const fitZoom = computeInteractiveAdaptiveZoom(level, size.width, size.height);

    centerRef.current.copy(center);
    // Wider maxZoom (2.85x) lets players inspect dense multi-story levels (e.g. L15) comfortably
    zoomBoundsRef.current = { min: fitZoom * 0.6, max: fitZoom * 2.85 };
    curZoomRef.current = fitZoom;
    targetZoomRef.current = fitZoom;

    if (lastLevelIdRef.current !== level.id) {
      lastLevelIdRef.current = level.id;
      const preset: DebugCameraPreset = level.initialCameraPreset ?? 'iso-se';
      const { azimuth, polar } = presetToSpherical(preset);
      curAzimuthRef.current = azimuth;
      curPolarRef.current = polar;
      targetAzimuthRef.current = azimuth;
      targetPolarRef.current = polar;
      winOrbitActiveRef.current = false;
      winOrbitCancelledRef.current = false;
    }

    ortho.zoom = curZoomRef.current;
    cameraAzimuthRef.current = curAzimuthRef.current;
    setCameraFromSpherical(ortho, centerRef.current, curAzimuthRef.current, curPolarRef.current);
    ortho.updateProjectionMatrix();
    requestRenderWake({ shadow: true, shadowFrames: 2 });
  }, [camera, cameraAzimuthRef, level, size.width, size.height]);

  // Handle explicit camera presets and HUD +-90deg quick turns
  useEffect(() => {
    if (!cameraCommand) return;
    const ortho = camera as THREE.OrthographicCamera;

    if (useGameStore.getState().state.isWon) {
      winOrbitActiveRef.current = false;
      winOrbitCancelledRef.current = true;
    }

    if (cameraCommand.type === 'preset') {
      const { azimuth, polar } = presetToSpherical(cameraCommand.preset);
      if (deterministicMode) {
        curAzimuthRef.current = azimuth;
        curPolarRef.current = polar;
        targetAzimuthRef.current = azimuth;
        targetPolarRef.current = polar;
        cameraAzimuthRef.current = azimuth;
        setCameraFromSpherical(ortho, centerRef.current, azimuth, polar);
        ortho.updateProjectionMatrix();
        requestRenderWake({ shadow: false, boostMs: 0 });
      } else {
        const delta = Math.atan2(
          Math.sin(azimuth - curAzimuthRef.current),
          Math.cos(azimuth - curAzimuthRef.current),
        );
        targetAzimuthRef.current = curAzimuthRef.current + delta;
        targetPolarRef.current = polar;
        cameraActiveRef.current = true;
        requestRenderWake({ shadow: false });
      }
      return;
    }

    if (cameraCommand.type === 'rotateStep') {
      const nextAzimuth =
        targetAzimuthRef.current + cameraCommand.deltaQuarterTurns * (Math.PI / 2);
      targetAzimuthRef.current = nextAzimuth;
      targetPolarRef.current = ISO_POLAR_ANGLE;
      if (deterministicMode) {
        curAzimuthRef.current = nextAzimuth;
        curPolarRef.current = ISO_POLAR_ANGLE;
        cameraAzimuthRef.current = nextAzimuth;
        setCameraFromSpherical(ortho, centerRef.current, nextAzimuth, ISO_POLAR_ANGLE);
        ortho.updateProjectionMatrix();
        requestRenderWake({ shadow: false, boostMs: 0 });
      } else {
        cameraActiveRef.current = true;
        requestRenderWake({ shadow: false });
      }
    }
  }, [camera, cameraAzimuthRef, cameraActiveRef, cameraCommandSeq, cameraCommand, deterministicMode]);

  useFrame((_, delta) => {
    const ortho = camera as THREE.OrthographicCamera;
    const clampedDelta = Math.min(delta, 0.05);

    const orbiting = (coverOrbitActiveRef.current || winOrbitActiveRef.current) && !deterministicMode;
    if (coverOrbitActiveRef.current && !deterministicMode) {
      targetAzimuthRef.current += clampedDelta * COVER_ORBIT_RAD_PER_SEC;
    } else if (winOrbitActiveRef.current && !deterministicMode) {
      if (isGrandFinale(level)) {
        targetAzimuthRef.current += clampedDelta * FINALE_WIN_ORBIT_RAD_PER_SEC;
        targetPolarRef.current += (FINALE_WIN_POLAR_ANGLE - targetPolarRef.current) * Math.min(1, clampedDelta * 1.4);
      } else {
        targetAzimuthRef.current += clampedDelta * WIN_ORBIT_RAD_PER_SEC;
      }
    }

    const factor = deterministicMode ? 1 : 1 - Math.exp(-12 * clampedDelta);

    const dAz = targetAzimuthRef.current - curAzimuthRef.current;
    const dPol = targetPolarRef.current - curPolarRef.current;
    const dZoom = targetZoomRef.current - curZoomRef.current;

    const moving = Math.abs(dAz) > 1e-4 || Math.abs(dPol) > 1e-4 || Math.abs(dZoom) > 1e-3;
    cameraActiveRef.current = moving || orbiting;

    if (moving) {
      curAzimuthRef.current += dAz * factor;
      curPolarRef.current += dPol * factor;
      curZoomRef.current += dZoom * factor;
      cameraAzimuthRef.current = curAzimuthRef.current;

      ortho.zoom = curZoomRef.current;
      setCameraFromSpherical(ortho, centerRef.current, curAzimuthRef.current, curPolarRef.current);
      ortho.updateProjectionMatrix();
    }
  });

  return null;
}

function AnimationTick() {
  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const visualPhase = useGameStore((s) => s.visualPhase);
  const setAnimationPhase = useGameStore((s) => s.setAnimationPhase);
  const completeAnimation = useGameStore((s) => s.completeAnimation);

  useFrame((_, delta) => {
    if (!activeAnimation) return;
    if (animationClock.animId !== activeAnimation.id) {
      animationClock.animId = activeAnimation.id;
      animationClock.elapsed = 0;
    }

    const clampedDelta = Math.min(delta, 0.05);
    animationClock.elapsed += clampedDelta;

    if (visualPhase === 'walk' && animationClock.elapsed >= activeAnimation.walkDurationSec) {
      if (activeAnimation.actionDurationSec > 0) {
        setAnimationPhase(activeAnimation.id, 'action');
      } else {
        completeAnimation(activeAnimation.id);
        return;
      }
    }

    const total = activeAnimation.walkDurationSec + activeAnimation.actionDurationSec;
    if (animationClock.elapsed >= total) {
      completeAnimation(activeAnimation.id);
    }
  });

  return null;
}

/**
 * Drives frameloop="demand" with:
 * - On-demand shadowMap updates (gl.shadowMap.autoUpdate = false)
 * - 60fps during interaction/camera motion/animations/cover orbit
 * - 22-24fps calm idle throttle after 1.8s stillness
 * - Complete pause when document.hidden === true (visibilitychange)
 * - Immediate deterministic invalidation in ?testMode=1
 */
function RenderLifecycleController({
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

      const now = performance.now();
      const isActive =
        now < highFpsUntilRef.current ||
        !store.isIdle ||
        store.activeAnimation !== null ||
        store.showCover ||
        store.beamPreview !== null ||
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
        next.deterministicMode !== prev.deterministicMode;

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

function ShadowSync() {
  useEffect(() => {
    requestRenderWake({ shadow: true, shadowFrames: 2, boostMs: 400 });
  }, []);
  return null;
}

export function GameCanvas() {
  const containerRef = useRef<HTMLDivElement>(null);
  const cameraAzimuthRef = useRef(Math.PI / 4);
  const cameraActiveRef = useRef(false);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const themeId = useGameStore((s) => s.theme);
  const isFinaleAct = useGameStore((s) => Boolean(s.level.isFinale));
  const isGrandFinaleLevel = useGameStore((s) => isGrandFinale(s.level));
  const isWon = useGameStore((s) => s.state.isWon);
  const setSceneMounted = useGameStore((s) => s.setSceneMounted);
  const clearSelections = useGameStore((s) => s.clearSelections);
  const theme = getSceneTheme(themeId);
  // Enable preserveDrawingBuffer strictly in ?testMode=1 to save mobile GPU bandwidth & heat
  const preserveDrawingBuffer = isTestModeUrl();

  useEffect(() => {
    setSceneMounted(true);
    let disposed = false;
    let uninstall: (() => void) | null = null;
    if (needsDebugBridge()) {
      void import('./debugBridge').then((mod) => {
        if (disposed) return;
        uninstall = mod.installDebugBridge();
      });
    }
    return () => {
      disposed = true;
      uninstall?.();
      setSceneMounted(false);
    };
  }, [setSceneMounted]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const opts: AddEventListenerOptions = { passive: true, capture: true };
    const onDown = (e: PointerEvent) => {
      pointerGesture.handlePointerDown(e);
      requestRenderWake({ shadow: false });
    };
    const onMove = (e: PointerEvent) => {
      pointerGesture.handlePointerMove(e);
      if (pointerGesture.getActivePointerCount() > 0) {
        requestRenderWake({ shadow: false });
      }
    };
    const onUp = (e: PointerEvent) => {
      pointerGesture.handlePointerUp(e);
      requestRenderWake({ shadow: false });
    };
    const onCancel = (e: PointerEvent) => {
      pointerGesture.handlePointerCancel(e);
      requestRenderWake({ shadow: false });
    };

    el.addEventListener('pointerdown', onDown, opts);
    el.addEventListener('pointermove', onMove, opts);
    el.addEventListener('pointerup', onUp, opts);
    el.addEventListener('pointercancel', onCancel, opts);

    return () => {
      el.removeEventListener('pointerdown', onDown, opts);
      el.removeEventListener('pointermove', onMove, opts);
      el.removeEventListener('pointerup', onUp, opts);
      el.removeEventListener('pointercancel', onCancel, opts);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      style={{ backgroundColor: theme.bodyBg }}
      className="game-canvas-shell relative h-full w-full overflow-hidden transition-colors duration-300"
      onContextMenu={(e) => e.preventDefault()}
    >
      <Canvas
        frameloop="demand"
        orthographic
        shadows
        dpr={deterministicMode ? 1 : [1, 2]}
        camera={{ position: [12, 14, 12], zoom: 54, near: -40, far: 85 }}
        gl={{
          antialias: true,
          preserveDrawingBuffer,
          powerPreference: 'high-performance',
        }}
        onPointerMissed={() => {
          clearSelections();
          requestRenderWake({ shadow: false });
        }}
      >
        <color attach="background" args={[theme.bodyBg]} />
        <fog attach="fog" args={[theme.fogColor, theme.fogNear, theme.fogFar]} />
        <Suspense fallback={null}>
          <LazyWashiSkyBackdrop
            theme={theme}
            cameraAzimuthRef={cameraAzimuthRef}
            deterministicMode={deterministicMode}
            isFinale={isGrandFinaleLevel}
            isWon={isWon}
          />
          <ShadowSync />
        </Suspense>

        {/* Low-contrast soft ambient + directional lighting so env shadows never mimic logical shadow */}
        <hemisphereLight args={[theme.hemiSky, theme.hemiGround, theme.hemiIntensity]} />
        <directionalLight
          position={theme.keyPos}
          intensity={theme.keyIntensity}
          color={theme.keyColor}
          castShadow
          shadow-mapSize={[1024, 1024]}
          shadow-bias={-0.0005}
          shadow-normalBias={0.02}
          shadow-camera-near={1}
          shadow-camera-far={48}
          shadow-camera-left={-11}
          shadow-camera-right={11}
          shadow-camera-top={11}
          shadow-camera-bottom={-11}
        />
        <directionalLight
          position={theme.fillPos}
          intensity={theme.fillIntensity}
          color={theme.fillColor}
        />

        <RenderLifecycleController
          cameraActiveRef={cameraActiveRef}
          preserveDrawingBuffer={preserveDrawingBuffer}
        />
        <CameraRig cameraAzimuthRef={cameraAzimuthRef} cameraActiveRef={cameraActiveRef} />
        <AnimationTick />

        <Suspense fallback={null}>
          <LazyDioramaBoard />
          <LazyInteractiveLayer />
          <LazyBeamRenderer />
          {isFinaleAct && !isGrandFinaleLevel && <LazyFinaleBeamPillar />}
          <LazyAtmosphereParticles />
          <LazyPlayerAvatar />
          <ShadowSync />
        </Suspense>
      </Canvas>
    </div>
  );
}
