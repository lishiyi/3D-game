import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { playStep } from '../audio/synth';
import { animationClock, useGameStore } from '../store/useGameStore';
import { easeLift, getPlayerFootY, NOOP_RAYCAST } from './sceneUtils';
import { getContactShadowTexture, SHARED_UNIT_PLANE_GEOM } from './proceduralMaterials';
import { getSceneTheme } from './themes';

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

        hopOffset = Math.sin(localT * Math.PI) * 0.085;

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

    // Subtle reject shake if player movement was rejected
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

    // Gentle floating bob (strictly frozen at t = 0 in deterministicMode)
    const bob = deterministicMode ? 0 : Math.sin(now * 2.4) * 0.04;
    const liftHeight = hopOffset + bob;

    root.position.set(worldX + shakeX, worldY, worldZ);
    body.position.set(0, 0.04 + liftHeight, 0);
    body.rotation.y = facingAngleRef.current;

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
      coreRef.current.rotation.y = deterministicMode ? Math.PI / 4 : now * 1.4;
    }
  });

  return (
    <group
      ref={rootRef}
      name="player-avatar"
      position={[playerPos[0], getPlayerFootY(level, playerPos), playerPos[2]]}
    >
      {/* Soft radial contact shadow responding subtly to walking hop & floating bob */}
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
        {/* Origami ivory cloak (faceted cone) */}
        <mesh position={[0, 0.39, 0]} castShadow raycast={NOOP_RAYCAST}>
          <coneGeometry args={[0.27, 0.68, 6]} />
          <meshStandardMaterial
            color="#FFF9EC"
            roughness={0.72}
            metalness={0.04}
            flatShading
          />
        </mesh>

        {/* Origami folded collar / hem ring */}
        <mesh position={[0, 0.08, 0]} raycast={NOOP_RAYCAST}>
          <cylinderGeometry args={[0.25, 0.28, 0.06, 6]} />
          <meshStandardMaterial
            color="#E8DEC8"
            roughness={0.82}
            metalness={0.05}
            flatShading
          />
        </mesh>

        {/* Warm-gold floating diamond lantern wick core */}
        <mesh ref={coreRef} position={[0, 0.34, 0.14]} raycast={NOOP_RAYCAST}>
          <octahedronGeometry args={[0.105, 0]} />
          <meshStandardMaterial
            color="#FFBE55"
            emissive="#FFAE33"
            emissiveIntensity={1.15}
            roughness={0.25}
            metalness={0.1}
          />
        </mesh>

        {/* Origami crown tip accent */}
        <mesh position={[0, 0.74, 0]} raycast={NOOP_RAYCAST}>
          <octahedronGeometry args={[0.065, 0]} />
          <meshStandardMaterial
            color="#C86D51"
            roughness={0.6}
            metalness={0.05}
            flatShading
          />
        </mesh>
      </group>
    </group>
  );
}
