import { useEffect, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { isGrandFinale } from '../core/types';
import {
  useGameStore,
  type DebugCameraPreset,
  type FinalePhase,
} from '../store/useGameStore';
import {
  computeFinaleTopZoom,
  computeFinaleTowerZoom,
  computeOneWaySnapPolar,
  createInitialFinaleDirectorState,
  evaluateFinaleDirectorStep,
  FINALE_SHOWCASE_MAX_POLAR,
  FINALE_SHOWCASE_MIN_POLAR,
  finaleVisualState,
  getFreezePoseForFinalePhase,
  NORMAL_MAX_POLAR,
  NORMAL_MIN_POLAR,
  normalizeAzimuthToQuarterTurn,
  resetFinaleVisualState,
  type FinaleCameraController,
  type FinaleCameraPose,
} from './finaleCamera';
import { setCanvasCameraDragging } from './interactionFeedback';
import { requestRenderWake } from './renderScheduler';
import {
  computeInteractiveAdaptiveZoom,
  computeNextQuarterTurnAzimuth,
  getDragDeadzoneForPointer,
  getInteractiveBoardMetrics,
  getTapSlopForPointer,
} from './sceneUtils';

const ISO_POLAR_ANGLE = Math.atan(Math.SQRT2); // ~54.7356° from +Y (35.264° elevation)
const CAMERA_DISTANCE = 22;
const WIN_ORBIT_RAD_PER_SEC = 0.16;
const COVER_ORBIT_RAD_PER_SEC = 0.14;
const MAX_INERTIA_AZ_RAD_PER_SEC = 3.2;
const MAX_INERTIA_POL_RAD_PER_SEC = 1.1;
const INERTIA_DECAY_RATE = 8.5;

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

/**
 * Sole camera writer (Single Writer architecture invariant).
 * Owns normal orbit/pinch/presets AND FinaleCameraController + FinalePhase four-beat choreography.
 */
export function CameraRig({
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
  const finalePhase = useGameStore((s) => s.finalePhase);
  const cameraCommandSeq = useGameStore((s) => s.cameraCommandSeq);
  const cameraCommand = useGameStore((s) => s.cameraCommand);

  const centerRef = useRef(new THREE.Vector3(2.5, 1.2, 2));
  const curAzimuthRef = useRef(Math.PI / 4);
  const curPolarRef = useRef(ISO_POLAR_ANGLE);
  const curZoomRef = useRef(54);
  const targetAzimuthRef = useRef(Math.PI / 4);
  const targetPolarRef = useRef(ISO_POLAR_ANGLE);
  const targetZoomRef = useRef(54);
  const velAzRef = useRef(0);
  const velPolRef = useRef(0);
  const zoomBoundsRef = useRef({ min: 24, max: 180 });
  const polarBoundsRef = useRef({ min: NORMAL_MIN_POLAR, max: NORMAL_MAX_POLAR });
  const userInputEnabledRef = useRef(true);
  const lastLevelIdRef = useRef('');
  const prevFinalePhaseRef = useRef<FinalePhase>('idle');
  const winOrbitActiveRef = useRef(false);
  const winOrbitCancelledRef = useRef(false);
  const coverOrbitActiveRef = useRef(false);
  const directorRef = useRef(createInitialFinaleDirectorState());
  const tweenRef = useRef<{
    from: FinaleCameraPose;
    to: FinaleCameraPose;
    elapsed: number;
    duration: number;
  } | null>(null);

  const controllerRef = useRef<FinaleCameraController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = {
      setPose: (pose) => {
        const ortho = camera as THREE.OrthographicCamera;
        tweenRef.current = null;
        velAzRef.current = 0;
        velPolRef.current = 0;
        centerRef.current.set(pose.centerX, pose.centerY, pose.centerZ);
        curAzimuthRef.current = pose.azimuth;
        curPolarRef.current = pose.polar;
        curZoomRef.current = pose.zoom;
        targetAzimuthRef.current = pose.azimuth;
        targetPolarRef.current = pose.polar;
        targetZoomRef.current = pose.zoom;
        cameraAzimuthRef.current = pose.azimuth;
        ortho.zoom = pose.zoom;
        setCameraFromSpherical(ortho, centerRef.current, pose.azimuth, pose.polar);
        ortho.updateProjectionMatrix();
      },
      animateTo: (pose, durationSec) => {
        if (durationSec <= 0) {
          controllerRef.current!.setPose(pose);
          return;
        }
        velAzRef.current = 0;
        velPolRef.current = 0;
        tweenRef.current = {
          from: {
            azimuth: curAzimuthRef.current,
            polar: curPolarRef.current,
            zoom: curZoomRef.current,
            centerX: centerRef.current.x,
            centerY: centerRef.current.y,
            centerZ: centerRef.current.z,
          },
          to: pose,
          elapsed: 0,
          duration: durationSec,
        };
      },
      setPolarBounds: (minPolar, maxPolar) => {
        polarBoundsRef.current = { min: minPolar, max: maxPolar };
      },
      enableUserInput: (enabled) => {
        userInputEnabledRef.current = enabled;
      },
      restoreNormalLimits: () => {
        polarBoundsRef.current = { min: NORMAL_MIN_POLAR, max: NORMAL_MAX_POLAR };
        userInputEnabledRef.current = true;
        tweenRef.current = null;
        velAzRef.current = 0;
        velPolRef.current = 0;
      },
    };
  }

  // Ceremonial victory orbit strictly for non-Grand-Finale levels; mutually exclusive with FinalePhase
  useEffect(() => {
    if (!isWon || finalePhase !== 'idle' || isGrandFinale(level)) {
      winOrbitActiveRef.current = false;
      if (!isWon) winOrbitCancelledRef.current = false;
      return;
    }
    if (isIdle && !deterministicMode && !winOrbitCancelledRef.current) {
      winOrbitActiveRef.current = true;
      requestRenderWake({ shadow: false });
    } else {
      winOrbitActiveRef.current = false;
    }
  }, [isWon, isIdle, deterministicMode, level, finalePhase]);

  // Sync gentle ZenCover orbit state (disabled in deterministicMode or finale)
  useEffect(() => {
    coverOrbitActiveRef.current = showCover && !deterministicMode && finalePhase === 'idle';
    if (coverOrbitActiveRef.current) {
      requestRenderWake({ shadow: false });
    }
  }, [showCover, deterministicMode, finalePhase]);

  // Synchronize FinalePhase transitions through the single FinaleCameraController
  useEffect(() => {
    const ctrl = controllerRef.current!;
    const prev = prevFinalePhaseRef.current;
    prevFinalePhaseRef.current = finalePhase;

    if (finalePhase === 'idle') {
      ctrl.restoreNormalLimits();
      resetFinaleVisualState();
      if (prev !== 'idle') {
        const { center } = getInteractiveBoardMetrics(level);
        const fitZoom = computeInteractiveAdaptiveZoom(level, size.width, size.height);
        const preset: DebugCameraPreset = level.initialCameraPreset ?? 'iso-se';
        const { azimuth, polar } = presetToSpherical(preset);
        zoomBoundsRef.current = { min: fitZoom * 0.6, max: fitZoom * 2.85 };
        ctrl.setPose({
          azimuth,
          polar,
          zoom: fitZoom,
          centerX: center.x,
          centerY: center.y,
          centerZ: center.z,
        });
        requestRenderWake({ shadow: true, shadowFrames: 2 });
      }
      return;
    }

    // Active FinalePhase: strictly disable legacy win orbit & expand zoom bounds for pagoda/lotus
    winOrbitActiveRef.current = false;
    winOrbitCancelledRef.current = true;
    velAzRef.current = 0;
    velPolRef.current = 0;
    const towerZoom = computeFinaleTowerZoom(size.width, size.height);
    const topZoom = computeFinaleTopZoom(size.width, size.height);
    zoomBoundsRef.current = {
      min: Math.min(towerZoom, topZoom) * 0.7,
      max: Math.max(towerZoom, topZoom) * 1.9,
    };

    const dir = directorRef.current;
    dir.phase = finalePhase;
    dir.phaseElapsed = 0;

    if (finalePhase === 'tower' || finalePhase === 'rising' || finalePhase === 'bloom') {
      ctrl.enableUserInput(false);
      ctrl.setPolarBounds(FINALE_SHOWCASE_MIN_POLAR, FINALE_SHOWCASE_MAX_POLAR);
      dir.startPose = {
        azimuth: curAzimuthRef.current,
        polar: curPolarRef.current,
        zoom: curZoomRef.current,
        centerX: centerRef.current.x,
        centerY: centerRef.current.y,
        centerZ: centerRef.current.z,
      };
      if (finalePhase === 'rising' || finalePhase === 'bloom') {
        dir.snappedAzimuth = normalizeAzimuthToQuarterTurn(curAzimuthRef.current);
      }

      if (deterministicMode) {
        const step = evaluateFinaleDirectorStep({
          director: dir,
          phase: finalePhase,
          deltaSec: 0,
          width: size.width,
          height: size.height,
          currentPose: dir.startPose,
          deterministicMode: true,
        });
        if (step.pose) ctrl.setPose(step.pose);
        Object.assign(finaleVisualState, step.visual);
      }
      requestRenderWake({ shadow: true, shadowFrames: 2 });
      return;
    }

    // 'showcase' or 'hidden': unlock free tilt/orbit across [0.02, 1.12]
    ctrl.enableUserInput(true);
    ctrl.setPolarBounds(FINALE_SHOWCASE_MIN_POLAR, FINALE_SHOWCASE_MAX_POLAR);

    const preserveUserAngle =
      (prev === 'showcase' && finalePhase === 'hidden') ||
      (prev === 'hidden' && finalePhase === 'showcase');

    if (!preserveUserAngle) {
      const targetPose = getFreezePoseForFinalePhase(
        finalePhase,
        size.width,
        size.height,
        curAzimuthRef.current,
      );
      if (deterministicMode || prev === 'idle' || prev === 'tower' || prev === 'rising') {
        ctrl.setPose(targetPose);
      } else {
        targetAzimuthRef.current = targetPose.azimuth;
        targetPolarRef.current = targetPose.polar;
        targetZoomRef.current = targetPose.zoom;
        centerRef.current.set(targetPose.centerX, targetPose.centerY, targetPose.centerZ);
      }
    }

    const synced = evaluateFinaleDirectorStep({
      director: dir,
      phase: finalePhase,
      deltaSec: 0,
      width: size.width,
      height: size.height,
      currentPose: {
        azimuth: curAzimuthRef.current,
        polar: curPolarRef.current,
        zoom: curZoomRef.current,
        centerX: centerRef.current.x,
        centerY: centerRef.current.y,
        centerZ: centerRef.current.z,
      },
      deterministicMode,
    });
    Object.assign(finaleVisualState, synced.visual);
    requestRenderWake({ shadow: true, shadowFrames: 2 });
  }, [finalePhase, deterministicMode, level, size.width, size.height]);

  // Wire projection context and lightweight pointer orbit + 2-finger pinch + wheel zoom
  useEffect(() => {
    const ortho = camera as THREE.OrthographicCamera;
    ortho.near = -40;
    ortho.far = 95;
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
    let singleDownPos: { x: number; y: number } | null = null;
    let singlePointerType = 'mouse';
    let dragUnlocked = false;
    let singleMaxDrag = 0;
    let gestureMaxPointers = 0;
    let lastMoveMs = 0;
    let smoothedVelAz = 0;
    let smoothedVelPol = 0;

    const cancelWinOrbit = () => {
      if (winOrbitActiveRef.current) {
        winOrbitActiveRef.current = false;
        winOrbitCancelledRef.current = true;
        targetAzimuthRef.current = curAzimuthRef.current;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (useGameStore.getState().showCover || !userInputEnabledRef.current) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      cancelWinOrbit();
      tweenRef.current = null;
      velAzRef.current = 0;
      velPolRef.current = 0;
      smoothedVelAz = 0;
      smoothedVelPol = 0;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      gestureMaxPointers = Math.max(gestureMaxPointers, pointers.size);
      if (pointers.size === 1) {
        singleDownPos = { x: e.clientX, y: e.clientY };
        singlePointerType = e.pointerType || 'mouse';
        dragUnlocked = false;
        singleMaxDrag = 0;
        lastMoveMs = performance.now();
      } else if (pointers.size === 2) {
        dragUnlocked = false;
        setCanvasCameraDragging(false);
        const pts = [...pointers.values()];
        prevPinchDist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
      }
      requestRenderWake({ shadow: false });
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!userInputEnabledRef.current) return;
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const next = { x: e.clientX, y: e.clientY };
      pointers.set(e.pointerId, next);

      if (pointers.size === 1) {
        if (singleDownPos) {
          const distFromDown = Math.hypot(next.x - singleDownPos.x, next.y - singleDownPos.y);
          singleMaxDrag = Math.max(singleMaxDrag, distFromDown);
          if (!dragUnlocked) {
            const deadzone = getDragDeadzoneForPointer(singlePointerType);
            if (distFromDown < deadzone) {
              return;
            }
            dragUnlocked = true;
            lastMoveMs = performance.now();
            setCanvasCameraDragging(true);
            return;
          }
        }
        const dx = next.x - prev.x;
        const dy = next.y - prev.y;
        const dAz = -dx * 0.0095;
        const dPol = -dy * 0.0055;
        targetAzimuthRef.current += dAz;
        targetPolarRef.current = THREE.MathUtils.clamp(
          targetPolarRef.current + dPol,
          polarBoundsRef.current.min,
          polarBoundsRef.current.max,
        );

        const nowMs = performance.now();
        const dtSec = Math.max(0.006, Math.min(0.08, (nowMs - lastMoveMs) / 1000));
        lastMoveMs = nowMs;
        const instAz = THREE.MathUtils.clamp(
          dAz / dtSec,
          -MAX_INERTIA_AZ_RAD_PER_SEC,
          MAX_INERTIA_AZ_RAD_PER_SEC,
        );
        const instPol = THREE.MathUtils.clamp(
          dPol / dtSec,
          -MAX_INERTIA_POL_RAD_PER_SEC,
          MAX_INERTIA_POL_RAD_PER_SEC,
        );
        smoothedVelAz = smoothedVelAz * 0.45 + instAz * 0.55;
        smoothedVelPol = smoothedVelPol * 0.45 + instPol * 0.55;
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
      const hadPointer = pointers.delete(e.pointerId);
      if (pointers.size < 2) {
        prevPinchDist = null;
      }
      if (hadPointer && pointers.size === 0) {
        setCanvasCameraDragging(false);
        const store = useGameStore.getState();
        const tapSlop = getTapSlopForPointer(singlePointerType);
        const isCleanTap = gestureMaxPointers === 1 && singleMaxDrag < tapSlop;
        if (store.finalePhase === 'hidden' && isCleanTap) {
          store.toggleFinaleUiHidden();
        } else if (
          (store.finalePhase === 'showcase' || store.finalePhase === 'hidden') &&
          !isCleanTap
        ) {
          // One-way release magnetic snap: gently seats to polar=0.02 only when released < 6°
          const snapPolar = computeOneWaySnapPolar(targetPolarRef.current);
          if (snapPolar !== null) {
            targetPolarRef.current = snapPolar;
            smoothedVelPol = 0;
            cameraActiveRef.current = true;
          }
        }

        const recentMove = performance.now() - lastMoveMs < 75;
        if (dragUnlocked && !isCleanTap && recentMove && !store.deterministicMode) {
          velAzRef.current = Math.abs(smoothedVelAz) > 0.12 ? smoothedVelAz * 0.65 : 0;
          velPolRef.current = Math.abs(smoothedVelPol) > 0.08 ? smoothedVelPol * 0.45 : 0;
          if (velAzRef.current !== 0 || velPolRef.current !== 0) {
            cameraActiveRef.current = true;
          }
        } else {
          velAzRef.current = 0;
          velPolRef.current = 0;
        }

        singleDownPos = null;
        dragUnlocked = false;
        singleMaxDrag = 0;
        gestureMaxPointers = 0;
        smoothedVelAz = 0;
        smoothedVelPol = 0;
      }
      requestRenderWake({ shadow: false });
    };

    const onWheel = (e: WheelEvent) => {
      if (useGameStore.getState().showCover || !userInputEnabledRef.current) return;
      e.preventDefault();
      cancelWinOrbit();
      velAzRef.current = 0;
      velPolRef.current = 0;
      // Normalize pixel/line wheel deltas so trackpads feel smooth and mouse wheels stay crisp
      const rawDelta =
        e.deltaMode === 1 ? e.deltaY * 28 : e.deltaMode === 2 ? e.deltaY * 120 : e.deltaY;
      const clampedDelta = THREE.MathUtils.clamp(rawDelta, -120, 120);
      const factor = Math.exp(-clampedDelta * 0.0016);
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
      setCanvasCameraDragging(false);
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
    if (useGameStore.getState().finalePhase !== 'idle') return;
    const ortho = camera as THREE.OrthographicCamera;
    const { center } = getInteractiveBoardMetrics(level);
    const fitZoom = computeInteractiveAdaptiveZoom(level, size.width, size.height);

    centerRef.current.copy(center);
    zoomBoundsRef.current = { min: fitZoom * 0.6, max: fitZoom * 2.85 };
    curZoomRef.current = fitZoom;
    targetZoomRef.current = fitZoom;
    velAzRef.current = 0;
    velPolRef.current = 0;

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
    if (!cameraCommand || useGameStore.getState().finalePhase !== 'idle') return;
    const ortho = camera as THREE.OrthographicCamera;
    velAzRef.current = 0;
    velPolRef.current = 0;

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
      const nextAzimuth = computeNextQuarterTurnAzimuth(
        targetAzimuthRef.current,
        cameraCommand.deltaQuarterTurns,
      );
      targetAzimuthRef.current = nextAzimuth;
      // Gently preserve comfortable user pitch; only restore ISO pitch if tilted near bounds
      if (
        targetPolarRef.current < NORMAL_MIN_POLAR + 0.08 ||
        targetPolarRef.current > NORMAL_MAX_POLAR - 0.08
      ) {
        targetPolarRef.current = ISO_POLAR_ANGLE;
      }
      if (deterministicMode) {
        curAzimuthRef.current = nextAzimuth;
        curPolarRef.current = ISO_POLAR_ANGLE;
        targetPolarRef.current = ISO_POLAR_ANGLE;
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
    const store = useGameStore.getState();
    const activeFinalePhase = store.finalePhase;

    const applyInertia = () => {
      if (deterministicMode) return false;
      const hasVel = Math.abs(velAzRef.current) > 0.008 || Math.abs(velPolRef.current) > 0.008;
      if (!hasVel) {
        velAzRef.current = 0;
        velPolRef.current = 0;
        return false;
      }
      targetAzimuthRef.current += velAzRef.current * clampedDelta;
      const nextPol = targetPolarRef.current + velPolRef.current * clampedDelta;
      const clampedPol = THREE.MathUtils.clamp(
        nextPol,
        polarBoundsRef.current.min,
        polarBoundsRef.current.max,
      );
      targetPolarRef.current = clampedPol;
      if (clampedPol !== nextPol) {
        velPolRef.current = 0;
      }
      const decay = Math.exp(-INERTIA_DECAY_RATE * clampedDelta);
      velAzRef.current *= decay;
      velPolRef.current *= decay;
      return true;
    };

    if (activeFinalePhase !== 'idle') {
      const step = evaluateFinaleDirectorStep({
        director: directorRef.current,
        phase: activeFinalePhase,
        deltaSec: clampedDelta,
        width: size.width,
        height: size.height,
        currentPose: {
          azimuth: curAzimuthRef.current,
          polar: curPolarRef.current,
          zoom: curZoomRef.current,
          centerX: centerRef.current.x,
          centerY: centerRef.current.y,
          centerZ: centerRef.current.z,
        },
        deterministicMode,
      });

      if (step.pose) {
        controllerRef.current!.setPose(step.pose);
        cameraActiveRef.current = !deterministicMode;
      } else {
        const coasting = applyInertia();
        const factor = deterministicMode ? 1 : 1 - Math.exp(-12 * clampedDelta);
        const dAz = targetAzimuthRef.current - curAzimuthRef.current;
        const dPol = targetPolarRef.current - curPolarRef.current;
        const dZoom = targetZoomRef.current - curZoomRef.current;
        const moving =
          coasting || Math.abs(dAz) > 1e-4 || Math.abs(dPol) > 1e-4 || Math.abs(dZoom) > 1e-3;
        cameraActiveRef.current = moving;
        if (moving) {
          curAzimuthRef.current += dAz * factor;
          curPolarRef.current += dPol * factor;
          curZoomRef.current += dZoom * factor;
          cameraAzimuthRef.current = curAzimuthRef.current;
          ortho.zoom = curZoomRef.current;
          setCameraFromSpherical(ortho, centerRef.current, curAzimuthRef.current, curPolarRef.current);
          ortho.updateProjectionMatrix();
        }
      }

      Object.assign(finaleVisualState, step.visual);
      if (step.nextPhase && step.nextPhase !== activeFinalePhase) {
        store.setFinalePhase(step.nextPhase);
      }
      return;
    }

    const coasting = applyInertia();
    const orbiting = (coverOrbitActiveRef.current || winOrbitActiveRef.current) && !deterministicMode;
    if (coverOrbitActiveRef.current && !deterministicMode) {
      targetAzimuthRef.current += clampedDelta * COVER_ORBIT_RAD_PER_SEC;
    } else if (winOrbitActiveRef.current && !deterministicMode) {
      targetAzimuthRef.current += clampedDelta * WIN_ORBIT_RAD_PER_SEC;
    }

    const factor = deterministicMode ? 1 : 1 - Math.exp(-12 * clampedDelta);
    const dAz = targetAzimuthRef.current - curAzimuthRef.current;
    const dPol = targetPolarRef.current - curPolarRef.current;
    const dZoom = targetZoomRef.current - curZoomRef.current;
    const moving =
      coasting || Math.abs(dAz) > 1e-4 || Math.abs(dPol) > 1e-4 || Math.abs(dZoom) > 1e-3;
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
