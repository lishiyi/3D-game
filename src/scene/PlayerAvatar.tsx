import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { playStep } from '../audio/client';
import { animationClock, useGameStore } from '../store/useGameStore';
import { easeLift, getPlayerFootY, NOOP_RAYCAST } from './sceneUtils';
import { getContactShadowTexture, SHARED_UNIT_PLANE_GEOM } from './proceduralMaterials';
import { getSceneTheme } from './themes';

const IVORY_MAT = new THREE.MeshStandardMaterial({ color: '#FFF9EC', roughness: 0.72, metalness: 0.04, flatShading: true });
const CREAM_MAT = new THREE.MeshStandardMaterial({ color: '#F2E7D3', roughness: 0.78, metalness: 0.04, flatShading: true });
const RIM_MAT = new THREE.MeshStandardMaterial({ color: '#E7DBC4', roughness: 0.8, metalness: 0.04, flatShading: true });
const OBI_MAT = new THREE.MeshStandardMaterial({ color: '#C86048', roughness: 0.6, metalness: 0.05, flatShading: true });
const WICK_MAT = new THREE.MeshStandardMaterial({
  color: '#FFD575',
  emissive: '#FFAE33',
  emissiveIntensity: 1.25,
  roughness: 0.22,
  metalness: 0.12,
});
const SKIRT_PANELS: Array<{ pos: [number, number, number]; rot: [number, number, number]; front: boolean }> = [
  { pos: [0, 0.19, -0.155], rot: [-0.24, 0, 0], front: false },
  { pos: [-0.155, 0.19, 0.01], rot: [0, 0, -0.24], front: false },
  { pos: [0.155, 0.19, 0.01], rot: [0, 0, 0.24], front: false },
  { pos: [0, 0.17, 0.145], rot: [0.28, 0, 0], front: true },
];

/**
 * Origami Lantern Spirit avatar with folded conical kasa hat, layered Japanese haori
 * skirt panels, warm-gold rotating diamond wick core, soft warm aura glow,
 * subtle forward walking lean & elastic step landing bounce (strictly frozen at t=0 in testMode).
 */
export function PlayerAvatar() {
  const level = useGameStore((s) => s.level);
  const playerPos = useGameStore((s) => s.state.playerPos);
  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const rejectShake = useGameStore((s) => s.rejectShake);
  const themeId = useGameStore((s) => s.theme);
  const theme = getSceneTheme(themeId);
  const shadowTex = getContactShadowTexture();

  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const coreRef = useRef<THREE.Mesh>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const shadowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const facingAngleRef = useRef(0);
  const shakeStartRef = useRef<{ id: number; time: number }>({ id: 0, time: 0 });
  const lastStepRef = useRef<{ animId: number; segIdx: number }>({ animId: 0, segIdx: -1 });

  useFrame(({ clock }) => {
    const root = rootRef.current;
    const body = bodyRef.current;
    if (!root || !body) return;

    const now = clock.getElapsedTime();

    let worldX = playerPos[0];
    let worldY = getPlayerFootY(level, playerPos);
    let worldZ = playerPos[2];
    let hopOffset = 0;
    let forwardLean = 0;
    let scaleY = 1;
    let scaleXZ = 1;

    if (activeAnimation && animationClock.animId === activeAnimation.id) {
      if (
        activeAnimation.playerPath.length > 1 &&
        activeAnimation.walkDurationSec > 0 &&
        animationClock.elapsed < activeAnimation.walkDurationSec
      ) {
        const path = activeAnimation.playerPath;
        const walkProgress = THREE.MathUtils.clamp(
          animationClock.elapsed / activeAnimation.walkDurationSec,
          0,
          1,
        );
        const segments = path.length - 1;
        const scaled = walkProgress * segments;
        const segIdx = Math.min(segments - 1, Math.floor(scaled));
        const localT = scaled - segIdx;
        const from = path[segIdx]!;
        const to = path[segIdx + 1]!;

        if (lastStepRef.current.animId !== activeAnimation.id) {
          lastStepRef.current = { animId: activeAnimation.id, segIdx: -1 };
        }
        if (segIdx > lastStepRef.current.segIdx) {
          lastStepRef.current.segIdx = segIdx;
          playStep(segIdx);
        }

        const fromY = getPlayerFootY(level, from);
        const toY = getPlayerFootY(level, to);

        worldX = THREE.MathUtils.lerp(from[0], to[0], localT);
        worldY = THREE.MathUtils.lerp(fromY, toY, localT);
        worldZ = THREE.MathUtils.lerp(from[2], to[2], localT);

        const arc = Math.sin(localT * Math.PI);
        hopOffset = arc * 0.095;

        if (!deterministicMode) {
          forwardLean = 0.14 * (0.35 + 0.65 * arc);
          const landingSquash = localT > 0.78 ? Math.sin(((localT - 0.78) / 0.22) * Math.PI) : 0;
          const liftStretch = arc * 0.045;
          scaleY = 1 + liftStretch - landingSquash * 0.075;
          scaleXZ = 1 - liftStretch * 0.45 + landingSquash * 0.055;
        }

        const dx = to[0] - from[0];
        const dz = to[2] - from[2];
        if (Math.abs(dx) > 0.001 || Math.abs(dz) > 0.001) {
          facingAngleRef.current = Math.atan2(dx, dz);
        }
      } else if (activeAnimation.playerLiftAnim && activeAnimation.actionDurationSec > 0) {
        const actionElapsed = Math.max(0, animationClock.elapsed - activeAnimation.walkDurationSec);
        const t = THREE.MathUtils.clamp(actionElapsed / activeAnimation.actionDurationSec, 0, 1);
        const eased = easeLift(t);
        const { from, to } = activeAnimation.playerLiftAnim;
        worldX = THREE.MathUtils.lerp(from[0], to[0], eased);
        worldY = THREE.MathUtils.lerp(getPlayerFootY(level, from), getPlayerFootY(level, to), eased);
        worldZ = THREE.MathUtils.lerp(from[2], to[2], eased);
      }
    }

    let shakeX = 0;
    if (rejectShake && rejectShake.targetType === 'player') {
      if (shakeStartRef.current.id !== rejectShake.id) {
        shakeStartRef.current = { id: rejectShake.id, time: now };
      }
      const dt = now - shakeStartRef.current.time;
      if (dt < 0.28 && !deterministicMode) {
        shakeX = Math.sin(dt * 48) * 0.075 * (1 - dt / 0.28);
      }
    }

    const bob = deterministicMode ? 0 : Math.sin(now * 2.2) * 0.038;
    const liftHeight = hopOffset + bob;

    root.position.set(worldX + shakeX, worldY, worldZ);
    body.position.set(0, 0.04 + liftHeight, 0);
    body.rotation.set(deterministicMode ? 0 : forwardLean, facingAngleRef.current, 0);
    body.scale.set(
      deterministicMode ? 1 : scaleXZ,
      deterministicMode ? 1 : scaleY,
      deterministicMode ? 1 : scaleXZ,
    );

    if (shadowRef.current && shadowMatRef.current) {
      const s = THREE.MathUtils.clamp(0.76 * (1 - liftHeight * 0.85), 0.56, 0.84);
      shadowRef.current.scale.set(s, s, 1);
      shadowMatRef.current.opacity = THREE.MathUtils.clamp(
        theme.contactShadowOpacity * 1.05 * (1 - liftHeight * 1.45),
        0.12,
        0.42,
      );
    }

    if (coreRef.current) {
      coreRef.current.rotation.y = deterministicMode ? Math.PI / 4 : now * 1.35;
    }
  });

  return (
    <group
      ref={rootRef}
      name="player-avatar"
      position={[playerPos[0], getPlayerFootY(level, playerPos), playerPos[2]]}
    >
      <mesh
        ref={shadowRef}
        geometry={SHARED_UNIT_PLANE_GEOM}
        position={[0, 0.004, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[0.76, 0.76, 1]}
        raycast={NOOP_RAYCAST}
        renderOrder={1}
      >
        <meshBasicMaterial
          ref={shadowMatRef}
          color={theme.contactShadowColor}
          map={shadowTex ?? undefined}
          transparent
          opacity={theme.contactShadowOpacity * 1.05}
          depthWrite={false}
        />
      </mesh>

      <group ref={bodyRef}>
        <mesh position={[0, 0.28, 0]} castShadow raycast={NOOP_RAYCAST} material={CREAM_MAT}>
          <cylinderGeometry args={[0.13, 0.22, 0.42, 6]} />
        </mesh>
        <mesh position={[0, 0.43, 0]} castShadow raycast={NOOP_RAYCAST} material={IVORY_MAT}>
          <cylinderGeometry args={[0.125, 0.205, 0.19, 6]} />
        </mesh>
        {SKIRT_PANELS.map((p, idx) => (
          <mesh key={idx} position={p.pos} rotation={p.rot} castShadow raycast={NOOP_RAYCAST} material={p.front ? CREAM_MAT : IVORY_MAT}>
            <boxGeometry args={idx === 0 || idx === 3 ? [0.22, 0.26, 0.032] : [0.032, 0.26, 0.22]} />
          </mesh>
        ))}
        <mesh position={[0, 0.335, 0]} raycast={NOOP_RAYCAST} material={OBI_MAT}>
          <cylinderGeometry args={[0.175, 0.185, 0.055, 6]} />
        </mesh>
        <mesh position={[0, 0.575, 0]} castShadow raycast={NOOP_RAYCAST} material={RIM_MAT}>
          <cylinderGeometry args={[0.29, 0.33, 0.032, 8]} />
        </mesh>
        <mesh position={[0, 0.655, 0]} castShadow raycast={NOOP_RAYCAST} material={IVORY_MAT}>
          <coneGeometry args={[0.31, 0.155, 8]} />
        </mesh>
        <mesh position={[0, 0.745, 0]} raycast={NOOP_RAYCAST} material={OBI_MAT}>
          <octahedronGeometry args={[0.052, 0]} />
        </mesh>
        <mesh ref={coreRef} position={[0, 0.36, 0.17]} raycast={NOOP_RAYCAST} material={WICK_MAT}>
          <octahedronGeometry args={[0.095, 0]} />
        </mesh>
        <mesh geometry={SHARED_UNIT_PLANE_GEOM} position={[0, 0.36, 0.17]} scale={[0.42, 0.42, 1]} raycast={NOOP_RAYCAST}>
          <meshBasicMaterial
            color="#FFD97D"
            map={shadowTex ?? undefined}
            transparent
            opacity={0.28}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>
    </group>
  );
}
