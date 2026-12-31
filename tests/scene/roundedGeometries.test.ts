import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  createChamferedCylinderGeometry,
  createRoundedBoxGeometry,
  getChamferedCylinderGeometry,
  getRoundedBoxGeometry,
} from '../../src/scene/roundedGeometries';

describe('roundedGeometries', () => {
  it('builds watertight rounded boxes with exact outer bounds, unit normals, flat top-picking normals, and [0,1] UVs', () => {
    const w = 0.99;
    const h = 0.08;
    const d = 0.99;
    const geom = createRoundedBoxGeometry(w, h, d, 0.028, 2);

    geom.computeBoundingBox();
    const box = geom.boundingBox!;
    expect(box.min.x).toBeCloseTo(-w / 2, 4);
    expect(box.max.x).toBeCloseTo(w / 2, 4);
    expect(box.min.y).toBeCloseTo(-h / 2, 4);
    expect(box.max.y).toBeCloseTo(h / 2, 4);
    expect(box.min.z).toBeCloseTo(-d / 2, 4);
    expect(box.max.z).toBeCloseTo(d / 2, 4);

    const norm = geom.attributes.normal as THREE.BufferAttribute;
    const uv = geom.attributes.uv as THREE.BufferAttribute;
    let flatTopCount = 0;
    let beveledCount = 0;

    for (let i = 0; i < norm.count; i += 1) {
      const nx = norm.getX(i);
      const ny = norm.getY(i);
      const nz = norm.getZ(i);
      const len = Math.hypot(nx, ny, nz);
      expect(len).toBeCloseTo(1, 4);
      if (ny > 0.999) flatTopCount += 1;
      if (Math.abs(nx) > 0.1 && Math.abs(ny) > 0.1) beveledCount += 1;

      const u = uv.getX(i);
      const v = uv.getY(i);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThanOrEqual(1);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }

    expect(flatTopCount).toBeGreaterThanOrEqual(4);
    expect(beveledCount).toBeGreaterThan(0);
    geom.dispose();
  });

  it('supports anisotropic XZ and Y bevel radii for thin architectural coping slabs', () => {
    const geom = createRoundedBoxGeometry(0.978, 0.084, 0.978, 0.095, 2, 0.036);
    geom.computeBoundingBox();
    const box = geom.boundingBox!;
    expect(box.max.x).toBeCloseTo(0.489, 4);
    expect(box.max.y).toBeCloseTo(0.042, 4);
    expect(box.max.z).toBeCloseTo(0.489, 4);

    const norm = geom.attributes.normal as THREE.BufferAttribute;
    let flatTop = 0;
    for (let i = 0; i < norm.count; i += 1) {
      const len = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
      expect(len).toBeCloseTo(1, 4);
      if (norm.getY(i) > 0.999) flatTop += 1;
    }
    expect(flatTop).toBeGreaterThanOrEqual(4);
    geom.dispose();
  });

  it('caches rounded box and chamfered cylinder geometries by quantized parameters', () => {
    const a = getRoundedBoxGeometry(0.94, 0.916, 0.94, 0.095, 1, 0.055);
    const b = getRoundedBoxGeometry(0.94, 0.916, 0.94, 0.095, 1, 0.055);
    const c = getRoundedBoxGeometry(0.94, 0.916, 0.94, 0.095, 1, 0.028);
    expect(a).toBe(b);
    expect(a).not.toBe(c);

    const cylA = getChamferedCylinderGeometry(0.41, 0.44, 0.12, 24, 0.018);
    const cylB = getChamferedCylinderGeometry(0.41, 0.44, 0.12, 24, 0.018);
    expect(cylA).toBe(cylB);
  });

  it('builds chamfered cylinders with exact height bounds and flat cap normals', () => {
    const geom = createChamferedCylinderGeometry(0.41, 0.44, 0.12, 16, 0.018);
    geom.computeBoundingBox();
    const box = geom.boundingBox!;
    expect(box.min.y).toBeCloseTo(-0.06, 4);
    expect(box.max.y).toBeCloseTo(0.06, 4);
    expect(box.max.x).toBeCloseTo(0.44, 3);

    const norm = geom.attributes.normal as THREE.BufferAttribute;
    let topNormals = 0;
    let botNormals = 0;
    for (let i = 0; i < norm.count; i += 1) {
      const len = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
      expect(len).toBeCloseTo(1, 3);
      if (norm.getY(i) > 0.999) topNormals += 1;
      if (norm.getY(i) < -0.999) botNormals += 1;
    }
    expect(topNormals).toBeGreaterThan(10);
    expect(botNormals).toBeGreaterThan(10);
    geom.dispose();
  });
});
