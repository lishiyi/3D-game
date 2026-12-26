import { useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { DIR_VECTORS } from '../core/grid';
import type { BlockState, Dir } from '../core/types';
import { animationClock, useGameStore } from '../store/useGameStore';
import {
  buildPbrTriple,
  getContactShadowTexture,
  getSharedBrassMaterial,
  hash2D,
  SHARED_UNIT_PLANE_GEOM,
  smoothstep,
  valueNoise2D,
  type PbrTextureSet,
} from './proceduralMaterials';
import { dirToRotationY, easeLift, NOOP_RAYCAST, pointerGesture } from './sceneUtils';
import type { SceneTheme } from './themes';

let cachedInkstoneTex: PbrTextureSet | null = null;

/** 256x256 matte inkstone with carved veins & subtle luminous chamfered edge rim. */
function getInkstoneTextureSet(): PbrTextureSet | null {
  if (cachedInkstoneTex) return cachedInkstoneTex;
  cachedInkstoneTex = buildPbrTriple(256, THREE.ClampToEdgeWrapping, (u, v, px, py) => {
    const edge = Math.min(u, 1 - u, v, 1 - v);
    const bevel = smoothstep(0.015, 0.042, edge) * (1 - smoothstep(0.048, 0.09, edge));
    const rim = 0.86 + 0.14 * smoothstep(0, 0.025, edge);
    const vein = Math.sin((u * 3.5 + v * 2.2) * Math.PI + valueNoise2D(u, v, 12, 109) * 3.2);
    const st = valueNoise2D(u, v, 32, 127) - 0.5;
    const gr = hash2D(px, py, 139) - 0.5;
    const base = (224 + st * 14 + gr * 8 + vein * 5 + bevel * 28) * rim;
    return [base - 2, base, base + 4, 128 + st * 24 + gr * 14 + bevel * 22, 212 - bevel * 64 + st * 16 + gr * 8];
  });
  return cachedInkstoneTex;
}

const CORNERS: Array<[number, number]> = [
  [-0.405, -0.405],
  [0.405, -0.405],
  [0.405, 0.405],
  [-0.405, 0.405],
];

const FACES: Array<{ pos: [number, number, number]; rot: [number, number, number] }> = [
  { pos: [0, 0.42, 0.424], rot: [0, 0, 0] },
  { pos: [0, 0.42, -0.424], rot: [0, Math.PI, 0] },
  { pos: [0.424, 0.42, 0], rot: [0, Math.PI / 2, 0] },
  { pos: [-0.424, 0.42, 0], rot: [0, -Math.PI / 2, 0] },
];

const FRAME_BARS: Array<{ pos: [number, number, number]; args: [number, number, number] }> = [
  { pos: [0, 0.22, 0], args: [0.56, 0.045, 0.024] },
  { pos: [0, -0.22, 0], args: [0.56, 0.045, 0.024] },
  { pos: [-0.26, 0, 0], args: [0.045, 0.48, 0.024] },
  { pos: [0.26, 0, 0], args: [0.045, 0.48, 0.024] },
];

/**
 * Heavy pushable inkstone light-blocking monolith with dark-bronze corner brackets,
 * four-sided recessed relief stone frames, central carved grip seal, and ground-locked contact shadow.
 */
export function InkstoneBlockMesh({
  block,
  theme,
  pendingDirs,
  onInteract,
  onPickDir,
}: {
  block: BlockState;
  theme: SceneTheme;
  pendingDirs: Dir[] | null;
  onInteract: (id: string) => void;
  onPickDir: (id: string, dir: Dir) => void;
}) {
  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const visualPhase = useGameStore((s) => s.visualPhase);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const rejectShake = useGameStore((s) => s.rejectShake);
  const inkTex = getInkstoneTextureSet();
  const shadowTex = getContactShadowTexture();
  const bronzeMat = getSharedBrassMaterial('#8C6F3E');
  const claspMat = getSharedBrassMaterial('#A5844A');

  const reliefCrownMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: theme.inkstoneCrown, roughness: 0.9, metalness: 0.14 }),
    [theme.inkstoneCrown],
  );
  const grooveMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: theme.inkstoneGroove, roughness: 0.96 }),
    [theme.inkstoneGroove],
  );

  const rootRef = useRef<THREE.Group>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const shadowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const shakeStartRef = useRef<{ id: number; time: number }>({ id: 0, time: 0 });

  useFrame(({ clock }) => {
    const root = rootRef.current;
    if (!root) return;

    let wx = block.pos[0];
    let wy = block.pos[1];
    let wz = block.pos[2];
    let groundY = wy;
    let altitude = 0;

    const animEntry =
      activeAnimation && animationClock.animId === activeAnimation.id
        ? activeAnimation.blockAnims.find((b) => b.blockId === block.id)
        : undefined;

    if (animEntry && activeAnimation) {
      if (visualPhase === 'walk') {
        [wx, wy, wz] = animEntry.from;
        groundY = wy;
      } else if (activeAnimation.actionDurationSec > 0) {
        const actionElapsed = Math.max(0, animationClock.elapsed - activeAnimation.walkDurationSec);
        const t = THREE.MathUtils.clamp(actionElapsed / activeAnimation.actionDurationSec, 0, 1);

        if (animEntry.mid) {
          if (t < 0.5) {
            const p = t / 0.5;
            const eased = 1 - Math.pow(1 - p, 2);
            wx = THREE.MathUtils.lerp(animEntry.from[0], animEntry.mid[0], eased);
            wy = THREE.MathUtils.lerp(animEntry.from[1], animEntry.mid[1], eased);
            wz = THREE.MathUtils.lerp(animEntry.from[2], animEntry.mid[2], eased);
            const dropDist = Math.max(0, animEntry.mid[1] - animEntry.to[1]);
            groundY = p > 0.65 && dropDist > 0 ? animEntry.to[1] : wy;
            altitude = dropDist > 0 ? Math.max(wy - groundY, p * 0.55) : 0;
          } else {
            const p = (t - 0.5) / 0.5;
            const dropEase = p * p;
            wx = THREE.MathUtils.lerp(animEntry.mid[0], animEntry.to[0], dropEase);
            wy = THREE.MathUtils.lerp(animEntry.mid[1], animEntry.to[1], dropEase);
            wz = THREE.MathUtils.lerp(animEntry.mid[2], animEntry.to[2], dropEase);
            groundY = animEntry.to[1];
            altitude = Math.max(0, wy - groundY);
          }
        } else {
          const isVerticalDrop = !animEntry.isLiftCarry && animEntry.from[1] !== animEntry.to[1];
          const eased = animEntry.isLiftCarry
            ? easeLift(t)
            : isVerticalDrop
              ? t * t
              : 1 - Math.pow(1 - t, 2);
          wx = THREE.MathUtils.lerp(animEntry.from[0], animEntry.to[0], eased);
          wy = THREE.MathUtils.lerp(animEntry.from[1], animEntry.to[1], eased);
          wz = THREE.MathUtils.lerp(animEntry.from[2], animEntry.to[2], eased);
          groundY = isVerticalDrop && animEntry.from[1] > animEntry.to[1] ? animEntry.to[1] : wy;
          altitude = Math.max(0, wy - groundY);
        }
      }
    }

    let shakeX = 0;
    if (rejectShake && rejectShake.targetType === 'block' && rejectShake.targetId === block.id) {
      const now = clock.getElapsedTime();
      if (shakeStartRef.current.id !== rejectShake.id) {
        shakeStartRef.current = { id: rejectShake.id, time: now };
      }
      const dt = now - shakeStartRef.current.time;
      if (dt < 0.28 && !deterministicMode) {
        shakeX = Math.sin(dt * 50) * 0.08 * (1 - dt / 0.28);
      }
    }

    root.position.set(wx + shakeX, wy, wz);

    if (shadowRef.current && shadowMatRef.current) {
      shadowRef.current.position.y = groundY - wy + 0.004;
      const s = 1.08 * (1 + Math.min(altitude, 2) * 0.16);
      shadowRef.current.scale.set(s, s, 1);
      const opacity = theme.contactShadowOpacity * 1.15 * Math.max(0, 1 - altitude * 0.78);
      shadowMatRef.current.opacity = opacity;
      shadowRef.current.visible = opacity > 0.01;
    }
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!pointerGesture.isCleanTap(e)) return;
    onInteract(block.id);
  };

  return (
    <group ref={rootRef} position={[block.pos[0], block.pos[1], block.pos[2]]}>
      <mesh
        ref={shadowRef}
        geometry={SHARED_UNIT_PLANE_GEOM}
        position={[0, 0.004, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[1.08, 1.08, 1]}
        raycast={NOOP_RAYCAST}
        renderOrder={1}
      >
        <meshBasicMaterial
          ref={shadowMatRef}
          color={theme.contactShadowColor}
          map={shadowTex ?? undefined}
          transparent
          opacity={theme.contactShadowOpacity * 1.15}
          depthWrite={false}
        />
      </mesh>

      {/* Matte heavy inkstone cube */}
      <mesh position={[0, 0.42, 0]} castShadow receiveShadow onClick={handleClick}>
        <boxGeometry args={[0.84, 0.84, 0.84]} />
        <meshStandardMaterial
          color={theme.inkstoneBody}
          map={inkTex?.map}
          bumpMap={inkTex?.bumpMap}
          bumpScale={0.014}
          roughnessMap={inkTex?.roughnessMap}
          emissive={theme.inkstoneEmissive}
          emissiveIntensity={theme.inkstoneEmissiveInt}
          roughness={0.96}
          metalness={0.12}
        />
      </mesh>

      {/* Top bevel crown + inlaid bronze cap */}
      <mesh position={[0, 0.86, 0]} castShadow receiveShadow onClick={handleClick}>
        <boxGeometry args={[0.72, 0.05, 0.72]} />
        <meshStandardMaterial
          color={theme.inkstoneCrown}
          map={inkTex?.map}
          bumpMap={inkTex?.bumpMap}
          bumpScale={0.012}
          roughnessMap={inkTex?.roughnessMap}
          emissive={theme.inkstoneEmissive}
          emissiveIntensity={theme.inkstoneEmissiveInt}
          roughness={0.9}
          metalness={0.14}
        />
      </mesh>
      <mesh position={[0, 0.888, 0]} raycast={NOOP_RAYCAST} material={bronzeMat}>
        <boxGeometry args={[0.32, 0.012, 0.32]} />
      </mesh>

      {/* Four dark-bronze vertical corner brackets & upper/lower clasps */}
      {CORNERS.map(([cx, cz], idx) => (
        <group key={idx} position={[cx, 0, cz]}>
          <mesh position={[0, 0.42, 0]} raycast={NOOP_RAYCAST} material={bronzeMat}>
            <boxGeometry args={[0.058, 0.85, 0.058]} />
          </mesh>
          <mesh position={[0, 0.815, 0]} raycast={NOOP_RAYCAST} material={claspMat}>
            <boxGeometry args={[0.075, 0.065, 0.075]} />
          </mesh>
          <mesh position={[0, 0.04, 0]} raycast={NOOP_RAYCAST} material={claspMat}>
            <boxGeometry args={[0.075, 0.065, 0.075]} />
          </mesh>
        </group>
      ))}

      {/* Four-sided recessed relief stone frames & central carved grip seals */}
      {FACES.map((face, idx) => (
        <group key={idx} position={face.pos} rotation={face.rot}>
          {FRAME_BARS.map((bar, bIdx) => (
            <mesh key={bIdx} position={bar.pos} raycast={NOOP_RAYCAST} material={reliefCrownMat}>
              <boxGeometry args={bar.args} />
            </mesh>
          ))}
          <mesh position={[0, 0, -0.002]} raycast={NOOP_RAYCAST} material={grooveMat}>
            <boxGeometry args={[0.46, 0.38, 0.014]} />
          </mesh>
          <mesh position={[0, 0, 0.008]} raycast={NOOP_RAYCAST} material={bronzeMat}>
            <boxGeometry args={[0.24, 0.06, 0.016]} />
          </mesh>
        </group>
      ))}

      {/* 3D push direction targets & arrows when multiple directions are reachable */}
      {pendingDirs &&
        pendingDirs.map((dir) => {
          const [dx, , dz] = DIR_VECTORS[dir];
          const rotY = dirToRotationY(dir);
          return (
            <group
              key={`push-${dir}`}
              position={[dx, 0, dz]}
              rotation={[0, rotY, 0]}
              onClick={(e) => {
                e.stopPropagation();
                if (!pointerGesture.isCleanTap(e)) return;
                onPickDir(block.id, dir);
              }}
            >
              <mesh position={[0, 0.44, 0]}>
                <boxGeometry args={[0.94, 0.88, 0.94]} />
                <meshBasicMaterial transparent opacity={0} depthWrite={false} />
              </mesh>
              <mesh position={[0, 0.035, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
                <planeGeometry args={[0.78, 0.78]} />
                <meshBasicMaterial color="#C86D51" transparent opacity={0.22} depthWrite={false} side={THREE.DoubleSide} />
              </mesh>
              <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 4]} raycast={NOOP_RAYCAST}>
                <ringGeometry args={[0.48, 0.56, 4]} />
                <meshBasicMaterial color="#E87A56" transparent opacity={0.92} depthWrite={false} side={THREE.DoubleSide} />
              </mesh>
              <group position={[-0.12, 0.48, 0]}>
                <mesh position={[0.08, 0, 0]} rotation={[0, 0, -Math.PI / 2]} raycast={NOOP_RAYCAST}>
                  <coneGeometry args={[0.2, 0.38, 8]} />
                  <meshStandardMaterial color="#C86D51" emissive="#D95B43" emissiveIntensity={0.5} roughness={0.38} />
                </mesh>
                <mesh position={[-0.16, 0, 0]} raycast={NOOP_RAYCAST}>
                  <boxGeometry args={[0.2, 0.12, 0.12]} />
                  <meshStandardMaterial color="#F6C667" emissive="#E6A938" emissiveIntensity={0.45} />
                </mesh>
              </group>
            </group>
          );
        })}
    </group>
  );
}
