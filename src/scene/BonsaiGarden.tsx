import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  getPebbleBedTexture,
  getSharedBrassMaterial,
  getWoodTextureSet,
  hash2D,
  SHARED_HEX_BASALT_GEOM,
} from './proceduralMaterials';
import { NOOP_RAYCAST } from './sceneUtils';
import type { SceneTheme } from './themes';

interface BasaltColumnSpec {
  x: number;
  z: number;
  radius: number;
  height: number;
  rotY: number;
  shadeMix: number;
}

type Vec3 = [number, number, number];

/**
 * Japanese walnut/ebony lacquer tray with mortise-and-tenon protruding corners,
 * dual-layer celadon perimeter moat, raked white sand bed, and single-draw-call
 * InstancedMesh columnar basalt floating-island underside.
 */
export function FloatingBasaltPedestal({
  gx,
  gz,
  sandTexture,
  waterTexture,
  deterministicMode,
  theme,
}: {
  gx: number;
  gz: number;
  sandTexture: THREE.CanvasTexture | null;
  waterTexture: THREE.CanvasTexture | null;
  deterministicMode: boolean;
  theme: SceneTheme;
}) {
  const centerX = (gx - 1) / 2;
  const centerZ = (gz - 1) / 2;
  const woodTex = getWoodTextureSet();
  const pebbleTex = getPebbleBedTexture();
  const brassMat = getSharedBrassMaterial('#C5A059');

  const pondMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const basaltInstRef = useRef<THREE.InstancedMesh>(null);

  const woodMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: theme.woodFrame,
        map: woodTex?.map ?? null,
        bumpMap: woodTex?.bumpMap ?? null,
        bumpScale: 0.01,
        roughnessMap: woodTex?.roughnessMap ?? null,
        roughness: 0.62,
        metalness: 0.14,
      }),
    [theme.woodFrame, woodTex],
  );

  const basaltColumns = useMemo<BasaltColumnSpec[]>(() => {
    const specs: BasaltColumnSpec[] = [];
    const rx = gx / 2 + 0.36;
    const rz = gz / 2 + 0.36;
    const stepX = 0.66;
    const stepZ = 0.58;
    const cols = Math.ceil((rx * 2) / stepX) + 1;
    const rows = Math.ceil((rz * 2) / stepZ) + 1;

    for (let r = 0; r < rows; r += 1) {
      const zBase = -rz + (r / Math.max(1, rows - 1)) * (rz * 2);
      const stagger = (r % 2) * (stepX * 0.5);
      for (let c = 0; c < cols; c += 1) {
        const px = -rx + (c / Math.max(1, cols - 1)) * (rx * 2) + stagger - stepX * 0.25 + (hash2D(c, r, 401) - 0.5) * 0.14;
        const pz = zBase + (hash2D(c, r, 409) - 0.5) * 0.14;
        const normDist = Math.hypot(px / (rx + 0.12), pz / (rz + 0.12));
        if (normDist > 1.12) continue;
        const cw = Math.max(0, 1 - normDist * 0.86);
        const stepQuant = Math.floor(hash2D(c, r, 419) * 4) / 3;
        specs.push({
          x: px,
          z: pz,
          height: 0.24 + cw * 0.52 + stepQuant * (0.14 + cw * 0.12),
          radius: 0.25 + hash2D(c, r, 431) * 0.14,
          rotY: (Math.floor(hash2D(c, r, 439) * 6) * Math.PI) / 3,
          shadeMix: hash2D(c, r, 443),
        });
      }
    }
    return specs;
  }, [gx, gz]);

  useLayoutEffect(() => {
    const inst = basaltInstRef.current;
    if (!inst) return;
    const dummy = new THREE.Object3D();
    const upper = new THREE.Color(theme.basaltUpper);
    const lower = new THREE.Color(theme.basaltLower);
    const color = new THREE.Color();
    basaltColumns.forEach((col, i) => {
      dummy.position.set(col.x, -0.18 - col.height * 0.5, col.z);
      dummy.rotation.set(0, col.rotY, 0);
      dummy.scale.set(col.radius, col.height, col.radius);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      color.copy(lower).lerp(upper, 0.25 + col.shadeMix * 0.7);
      inst.setColorAt(i, color);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }, [basaltColumns, theme.basaltUpper, theme.basaltLower]);

  useFrame(({ clock }) => {
    const t = deterministicMode ? 0 : clock.getElapsedTime();
    if (waterTexture) {
      if (deterministicMode) waterTexture.offset.set(0, 0);
      else waterTexture.offset.set(t * 0.018, Math.sin(t * 0.45) * 0.016);
    }
    if (pondMatRef.current) {
      pondMatRef.current.emissiveIntensity = deterministicMode
        ? theme.pondEmissiveBase
        : theme.pondEmissiveBase + Math.sin(t * 1.35) * 0.04;
    }
  });

  const moatW = gx + 0.94;
  const moatD = gz + 0.94;
  const railW = 0.11;
  const railH = 0.22;
  const railY = -0.07;
  const nsLen = moatW + railW * 2 + 0.15;
  const ewLen = moatD + railW * 2 + 0.15;
  const rzOff = moatD / 2 + railW * 0.45;
  const rxOff = moatW / 2 + railW * 0.45;
  const rails: Array<{ pos: Vec3; args: Vec3 }> = [
    { pos: [0, railY, -rzOff], args: [nsLen, railH, railW] },
    { pos: [0, railY, rzOff], args: [nsLen, railH, railW] },
    { pos: [-rxOff, railY, 0], args: [railW, railH, ewLen] },
    { pos: [rxOff, railY, 0], args: [railW, railH, ewLen] },
  ];
  const pins: Array<[number, number]> = [
    [-rxOff, -rzOff],
    [rxOff, -rzOff],
    [rxOff, rzOff],
    [-rxOff, rzOff],
  ];

  return (
    <group position={[centerX, 0, centerZ]}>
      <instancedMesh
        ref={basaltInstRef}
        args={[SHARED_HEX_BASALT_GEOM, undefined, basaltColumns.length]}
        frustumCulled={false}
        raycast={NOOP_RAYCAST}
      >
        <meshStandardMaterial color="#FFFFFF" roughness={0.92} metalness={0.07} flatShading />
      </instancedMesh>

      <mesh position={[0, -0.155, 0]} receiveShadow raycast={NOOP_RAYCAST}>
        <boxGeometry args={[gx + 0.98, 0.19, gz + 0.98]} />
        <meshStandardMaterial color={theme.basaltUpper} roughness={0.86} metalness={0.1} />
      </mesh>

      {rails.map((r, idx) => (
        <mesh key={idx} position={r.pos} receiveShadow raycast={NOOP_RAYCAST} material={woodMat}>
          <boxGeometry args={r.args} />
        </mesh>
      ))}
      {pins.map(([cx, cz], idx) => (
        <mesh key={idx} position={[cx, 0.044, cz]} raycast={NOOP_RAYCAST} material={brassMat}>
          <boxGeometry args={[0.04, 0.012, 0.04]} />
        </mesh>
      ))}

      <mesh position={[0, -0.04, 0]} receiveShadow raycast={NOOP_RAYCAST}>
        <boxGeometry args={[moatW, 0.03, moatD]} />
        <meshStandardMaterial color={theme.pondBed} map={pebbleTex ?? undefined} roughness={0.88} metalness={0.06} />
      </mesh>
      <mesh position={[0, -0.008, 0]} receiveShadow raycast={NOOP_RAYCAST}>
        <boxGeometry args={[moatW - 0.01, 0.018, moatD - 0.01]} />
        <meshStandardMaterial
          ref={pondMatRef}
          color={theme.pondColor}
          map={waterTexture ?? undefined}
          emissive={theme.pondEmissive}
          emissiveIntensity={theme.pondEmissiveBase}
          roughness={0.15}
          metalness={0.18}
          transparent
          opacity={0.72}
        />
      </mesh>

      <mesh position={[0, 0.006, 0]} receiveShadow raycast={NOOP_RAYCAST}>
        <boxGeometry args={[gx + 0.69, 0.014, gz + 0.69]} />
        <meshStandardMaterial color={theme.wetSand} roughness={0.86} metalness={0.03} />
      </mesh>
      <mesh position={[0, 0.015, 0]} receiveShadow raycast={NOOP_RAYCAST}>
        <boxGeometry args={[gx + 0.62, 0.03, gz + 0.62]} />
        <meshStandardMaterial color={theme.sandTint} map={sandTexture ?? undefined} roughness={0.95} metalness={0.02} />
      </mesh>
    </group>
  );
}
