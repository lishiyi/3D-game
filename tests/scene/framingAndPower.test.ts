import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { LEVELS } from '../../src/levels';
import {
  collectInteractiveBoundSamples,
  computeAdaptiveZoom,
  computeInteractiveAdaptiveZoom,
  getInteractiveBoardMetrics,
} from '../../src/scene/sceneUtils';
import {
  getRenderDiagnostics,
  IDLE_FRAME_INTERVAL_MS,
  recordRenderedFrame,
  requestRenderWake,
  subscribeRenderWake,
  updateRenderDiagnostics,
} from '../../src/scene/renderScheduler';

const ISO_POLAR_ANGLE = Math.atan(Math.SQRT2);
const PRESET_AZIMUTHS = [
  Math.PI / 4,
  (Math.PI * 3) / 4,
  -(Math.PI * 3) / 4,
  -Math.PI / 4,
];

function projectAllInteractiveBounds(
  levelIndex: number,
  azimuth: number,
  width: number,
  height: number,
) {
  const level = LEVELS[levelIndex]!;
  const { center } = getInteractiveBoardMetrics(level);
  const zoom = computeInteractiveAdaptiveZoom(level, width, height);
  const cam = new THREE.OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, -40, 85);
  cam.zoom = zoom;
  const dist = 22;
  const sinP = Math.sin(ISO_POLAR_ANGLE);
  cam.position.set(
    center.x + dist * sinP * Math.sin(azimuth),
    center.y + dist * Math.cos(ISO_POLAR_ANGLE),
    center.z + dist * sinP * Math.cos(azimuth),
  );
  cam.lookAt(center);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const v = new THREE.Vector3();
  for (const s of collectInteractiveBoundSamples(level)) {
    v.set(s.point[0], s.point[1], s.point[2]).project(cam);
    const sx = ((v.x + 1) / 2) * width;
    const sy = ((-v.y + 1) / 2) * height;
    if (sx < minX) minX = sx;
    if (sx > maxX) maxX = sx;
    if (sy < minY) minY = sy;
    if (sy > maxY) maxY = sy;
  }
  return { zoom, minX, maxX, minY, maxY };
}

describe('Interactive-only camera framing & L24 enlargement', () => {
  it('excludes perimeter decorations and enlarges L24 (枯山通天塔) on 390x844 by ~12%-18%', () => {
    const level24 = LEVELS.find((l) => l.id === 'level24')!;
    const legacyZoom = computeAdaptiveZoom(level24.gridSize, 390, 844);
    const tightZoom = computeInteractiveAdaptiveZoom(level24, 390, 844);
    const ratio = tightZoom / legacyZoom;

    expect(ratio).toBeGreaterThanOrEqual(1.12);
    expect(ratio).toBeLessThanOrEqual(1.19);
  });

  it('keeps all 40 levels inside 390x844 and 1024x768 safe bounds across all 4 isometric views', () => {
    for (let i = 0; i < LEVELS.length; i += 1) {
      for (const az of PRESET_AZIMUTHS) {
        const portrait = projectAllInteractiveBounds(i, az, 390, 844);
        expect(portrait.minX).toBeGreaterThanOrEqual(10);
        expect(portrait.maxX).toBeLessThanOrEqual(380);
        expect(portrait.minY).toBeGreaterThanOrEqual(92);
        expect(portrait.maxY).toBeLessThanOrEqual(752);

        const landscape = projectAllInteractiveBounds(i, az, 1024, 768);
        expect(landscape.minX).toBeGreaterThanOrEqual(20);
        expect(landscape.maxX).toBeLessThanOrEqual(1004);
        expect(landscape.minY).toBeGreaterThanOrEqual(68);
        expect(landscape.maxY).toBeLessThanOrEqual(700);
      }
    }
  });
});

describe('renderScheduler wake & idle throttle configuration', () => {
  it('targets 20-24fps in idle mode and dispatches wake/shadow events cleanly', () => {
    const idleFps = 1000 / IDLE_FRAME_INTERVAL_MS;
    expect(idleFps).toBeGreaterThanOrEqual(20);
    expect(idleFps).toBeLessThanOrEqual(24);

    const spy = vi.fn();
    const unsub = subscribeRenderWake(spy);
    requestRenderWake({ shadow: true, shadowFrames: 2 });
    expect(spy).toHaveBeenCalledWith({ shadow: true, shadowFrames: 2 });
    unsub();

    const before = getRenderDiagnostics();
    updateRenderDiagnostics({ mode: 'idle-throttled', targetFps: 23 });
    recordRenderedFrame(false);
    const after = getRenderDiagnostics();
    expect(after.totalFrames).toBe(before.totalFrames + 1);
    expect(after.shadowUpdates).toBe(before.shadowUpdates);
    expect(after.mode).toBe('idle-throttled');
  });
});
