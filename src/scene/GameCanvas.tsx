import { lazy, Suspense, useEffect, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { isGrandFinale } from '../core/types';
import { isTestModeUrl } from '../store/persistence';
import { animationClock, useGameStore } from '../store/useGameStore';
import { registerCanvasCursorTarget } from './interactionFeedback';
import { RenderLifecycleController, ShadowSync } from './RenderLifecycleController';
import { requestRenderWake } from './renderScheduler';
import { pointerGesture } from './pointerGesture';
import { getSceneTheme } from './themes';

const LazyCameraRig = lazy(() =>
  import('./CameraRig').then((m) => ({ default: m.CameraRig })),
);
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
const LazyFinaleLotusScene = lazy(() =>
  import('./FinaleLotusScene').then((m) => ({ default: m.FinaleLotusScene })),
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

    const hasBuffered = useGameStore.getState().hasBufferedInput;
    const speedBoost = hasBuffered ? 1.55 : 1;
    const clampedDelta = Math.min(delta, 0.05) * speedBoost;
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

export function GameCanvas() {
  const containerRef = useRef<HTMLDivElement>(null);
  const cameraAzimuthRef = useRef(Math.PI / 4);
  const cameraActiveRef = useRef(false);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const themeId = useGameStore((s) => s.theme);
  const isFinaleAct = useGameStore((s) => Boolean(s.level.isFinale));
  const isGrandFinaleLevel = useGameStore((s) => isGrandFinale(s.level));
  const isWon = useGameStore((s) => s.state.isWon);
  const finalePhase = useGameStore((s) => s.finalePhase);
  const setSceneMounted = useGameStore((s) => s.setSceneMounted);
  const clearSelections = useGameStore((s) => s.clearSelections);
  const theme = getSceneTheme(themeId);
  const preserveDrawingBuffer = isTestModeUrl();
  const finaleShowcaseActive = finalePhase !== 'idle';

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

  // Background idle chunk prewarming when entering grand finale levelEc (zero first-load JS impact)
  useEffect(() => {
    if (!isGrandFinaleLevel) return;
    let cancelled = false;
    const prewarm = () => {
      if (!cancelled) {
        void import('./FinaleLotusScene');
      }
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(prewarm, { timeout: 1500 });
      return () => {
        cancelled = true;
        w.cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(prewarm, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isGrandFinaleLevel]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    registerCanvasCursorTarget(el);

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
      registerCanvasCursorTarget(null);
      el.removeEventListener('pointerdown', onDown, opts);
      el.removeEventListener('pointermove', onMove, opts);
      el.removeEventListener('pointerup', onUp, opts);
      el.removeEventListener('pointercancel', onCancel, opts);
    };
  }, []);

  const fogNear = finaleShowcaseActive ? 36 : theme.fogNear;
  const fogFar = finaleShowcaseActive ? 104 : theme.fogFar;
  const shadowExtent = finaleShowcaseActive ? 16 : 11;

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
        camera={{ position: [12, 14, 12], zoom: 54, near: -40, far: 95 }}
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
        <fog attach="fog" args={[theme.fogColor, fogNear, fogFar]} />
        <Suspense fallback={null}>
          <LazyWashiSkyBackdrop
            theme={theme}
            cameraAzimuthRef={cameraAzimuthRef}
            deterministicMode={deterministicMode}
            isFinale={isGrandFinaleLevel}
            isWon={isWon}
            finaleShowcaseActive={finaleShowcaseActive}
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
          shadow-camera-far={finaleShowcaseActive ? 68 : 48}
          shadow-camera-left={-shadowExtent}
          shadow-camera-right={shadowExtent}
          shadow-camera-top={finaleShowcaseActive ? 18 : shadowExtent}
          shadow-camera-bottom={finaleShowcaseActive ? -14 : -shadowExtent}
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
        <Suspense fallback={null}>
          <LazyCameraRig cameraAzimuthRef={cameraAzimuthRef} cameraActiveRef={cameraActiveRef} />
        </Suspense>
        <AnimationTick />

        <Suspense fallback={null}>
          {finaleShowcaseActive ? (
            <LazyFinaleLotusScene />
          ) : (
            <>
              <LazyDioramaBoard />
              <LazyInteractiveLayer />
              <LazyBeamRenderer />
              {isFinaleAct && !isGrandFinaleLevel && <LazyFinaleBeamPillar />}
              <LazyPlayerAvatar />
            </>
          )}
          <LazyAtmosphereParticles />
          <ShadowSync />
        </Suspense>
      </Canvas>
    </div>
  );
}
