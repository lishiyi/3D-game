import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { getMicroTintedColor, hash2D, hash3D, hashInt } from '../../src/scene/proceduralMaterials';
import { SCENE_THEMES } from '../../src/scene/themes';

describe('proceduralMaterials determinism & micro-tint bounds', () => {
  it('produces identical hash values across repeated calls without Math.random', () => {
    const spy = vi.spyOn(Math, 'random');
    expect(hashInt(42)).toBe(hashInt(42));
    expect(hash2D(3, 7, 11)).toBe(hash2D(3, 7, 11));
    expect(hash3D(2, 1, 5, 211)).toBe(hash3D(2, 1, 5, 211));
    expect(hashInt(42)).toBeGreaterThanOrEqual(0);
    expect(hashInt(42)).toBeLessThan(1);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('applies bounded +-2.5% deterministic micro-tint compatible with day/dusk/night themes', () => {
    const spy = vi.spyOn(Math, 'random');
    for (const theme of Object.values(SCENE_THEMES)) {
      const base = new THREE.Color(theme.solidMainA);
      const distinct = new Set<string>();
      for (let x = 0; x < 5; x += 1) {
        for (let z = 0; z < 5; z += 1) {
          const hex = getMicroTintedColor(theme.solidMainA, [x, 0, z], 0.025);
          expect(hex).toBe(getMicroTintedColor(theme.solidMainA, [x, 0, z], 0.025));
          distinct.add(hex);
          const tinted = new THREE.Color(hex);
          // Stay tightly around theme base color (<= 4.5% channel delta after sRGB rounding)
          expect(Math.abs(tinted.r - base.r)).toBeLessThanOrEqual(0.05);
          expect(Math.abs(tinted.g - base.g)).toBeLessThanOrEqual(0.05);
          expect(Math.abs(tinted.b - base.b)).toBeLessThanOrEqual(0.05);
        }
      }
      expect(distinct.size).toBeGreaterThan(6);
    }
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
