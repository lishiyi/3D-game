import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { playStep } from '../audio/client';
import { animationClock, useGameStore } from '../store/useGameStore';
import { avatarLivePos } from './interactionFeedback';
import { easeLift, getPlayerFootY, NOOP_RAYCAST } from './sceneUtils';
import { getContactShadowTexture, SHARED_UNIT_PLANE_GEOM } from './proceduralMaterials';
import { getSceneTheme } from './themes';

const AVATAR_BASE_SCALE = 1.12;
const IVORY_MAT = new THREE.MeshStandardMaterial({ color: '#FFF9EC', roughness: 0.72, metalness: 0.04, flatShading: true });
const CREAM_MAT = new THREE.MeshStandardMaterial({ color: '#F2E7D3', roughness: 0.78, metalness: 0.04, flatShading: true });
const RIM_MAT = new THREE.MeshStandardMaterial({ color: '#E4D6BC', roughness: 0.78, metalness: 0.04, flatShading: true });
const HAT_SHADOW_MAT = new THREE.MeshStandardMaterial({ color: '#46372D', roughness: 0.92, metalness: 0.02, flatShading: true });
const OBI_MAT = new THREE.MeshStandardMaterial({ color: '#C23B24', roughness: 0.5, metalness: 0.08, flatShading: true });
const GILT_TRIM_MAT = new THREE.MeshStandardMaterial({ color: '#EBC050', roughness: 0.36, metalness: 0.62 });
const WICK_MAT = new THREE.MeshStandardMaterial({
  color: '#FFD575',
  emissive: '#FFAE33',
  emissiveIntensity: 1.35,
  roughness: 0.22,
  metalness: 0.12,
});
const SKIRT_PANELS: Array<{ pos: [number, number, number]; rot: [number, number, number]; front: boolean }> = [
  { pos: [0, 0.19, -0.155], rot: [-0.24, 0, 0], front: false },
  { pos: [-0.155, 0.19, 0.01], rot: [0, 0, -0.24], front: false },
  { pos: [0.155, 0.19, 0.01], rot: [0, 0, 0.24], front: false },
  { pos: [0, 0.17, 0.145], rot: [0.28, 0, 0], front: true },
];

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const diff = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + diff * (1 - Math.exp(-lambda * dt));
}

/**
 * Origami Lantern Spirit avatar with folded conical kasa hat (deepened vermilion-gold piping & shaded underside),
 * layered Japanese haori skirt panels with vermilion hem trim, warm-gold rotating diamond wick core,
 * crisp circular dual underfoot locator rings (above lit floor decals), and elastic step bounce.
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
  const floorGlowRef = useRef<THREE.Mesh>(null);
  const floorGlowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const locatorGroupRef = useRef<THREE.Group>(null);
  const facingAngleRef = useRef(0);
  const targetFacingRef = useRef(0);
  const shakeStartRef = useRef<{ id: number; time: number }>({ id: 0, time: 0 });
  const lastStepRef = useRef<{ animId: number; segIdx: number }>({ animId: 0, segIdx: -1 });
  const blendOriginRef = useRef<{ animId: number; x: number; y: number; z: number } | null>(null);

  useFrame(({ clock }, delta) => {
    const root = rootRef.current;
    const body = bodyRef.current;
    if (!root || !body) return;

    const now = clock.getElapsedTime();
    const dt = Math.min(delta, 0.05);

    let worldX = playerPos[0];
    let worldY = getPlayerFootY(level, playerPos);
    let worldZ = playerPos[2];
    let hopOffset = 0;
    let forwardLean = 0;
    let lungeX = 0;
    let lungeZ = 0;
    let scaleY = 1;
    let scaleXZ = 1;

    if (activeAnimation && animationClock.animId === activeAnimation.id) {
      if (
        activeAnimation.playerPath.length > 1 &&
        activeAnimation.walkDurationSec > 0 &&
        animationClock.elapsed < activeAnimation.walkDurationSec
      ) {
        const path = activeAnimation.playerPath;
        if (
          !deterministicMode &&
          blendOriginRef.current?.animId !== activeAnimation.id
        ) {
          const startPos = path[0]!;
          const startY = getPlayerFootY(level, startPos);
          if (
            avatarLivePos.valid &&
            avatarLivePos.levelId === level.id &&
            Math.hypot(avatarLivePos.x - startPos[0], avatarLivePos.z - startPos[2]) > 0.06
          ) {
            blendOriginRef.current = {
              animId: activeAnimation.id,
              x: avatarLivePos.x,
              y: avatarLivePos.y,
              z: avatarLivePos.z,
            };
          } else {
            blendOriginRef.current = {
              animId: activeAnimation.id,
              x: startPos[0],
              y: startY,
              z: startPos[2],
            };
          }
        }

        const rawProgress = THREE.MathUtils.clamp(
          animationClock.elapsed / activeAnimation.walkDurationSec,
          0,
          1,
        );
        // Subtle 22% smoothstep blend for clean start/stop acceleration without sluggishness
        const smooth = rawProgress * rawProgress * (3 - 2 * rawProgress);
        const walkProgress = deterministicMode ? rawProgress : rawProgress * 0.78 + smooth * 0.22;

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

        // Smoothly blend out any interrupted-walk offset during the first 80ms
        if (!deterministicMode && blendOriginRef.current?.animId === activeAnimation.id) {
          const blendT = THREE.MathUtils.clamp(animationClock.elapsed / 0.08, 0, 1);
          if (blendT < 1) {
            const k = 1 - Math.pow(1 - blendT, 2);
            worldX = THREE.MathUtils.lerp(blendOriginRef.current.x, worldX, k);
            worldY = THREE.MathUtils.lerp(blendOriginRef.current.y, worldY, k);
            worldZ = THREE.MathUtils.lerp(blendOriginRef.current.z, worldZ, k);
          }
        }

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
          targetFacingRef.current = Math.atan2(dx, dz);
        }
      } else if (activeAnimation.actionDurationSec > 0) {
        const actionElapsed = Math.max(0, animationClock.elapsed - activeAnimation.walkDurationSec);
        const t = THREE.MathUtils.clamp(actionElapsed / activeAnimation.actionDurationSec, 0, 1);

        if (activeAnimation.playerLiftAnim) {
          const eased = easeLift(t);
          const { from, to } = activeAnimation.playerLiftAnim;
          worldX = THREE.MathUtils.lerp(from[0], to[0], eased);
          worldY = THREE.MathUtils.lerp(getPlayerFootY(level, from), getPlayerFootY(level, to), eased);
          worldZ = THREE.MathUtils.lerp(from[2], to[2], eased);
        }

        // Tactile forward lunge / reach during pushBlock and rotate* action phase
        if (!deterministicMode && activeAnimation.actionTargetPos) {
          const [tx, , tz] = activeAnimation.actionTargetPos;
          const adx = tx - worldX;
          const adz = tz - worldZ;
          const dist = Math.hypot(adx, adz);
          if (dist > 0.01) {
            targetFacingRef.current = Math.atan2(adx, adz);
            const nx = adx / dist;
            const nz = adz / dist;
            const pulse = Math.sin(Math.pow(t, 0.72) * Math.PI);
            if (activeAnimation.kind === 'pushBlock') {
              lungeX = nx * pulse * 0.14;
              lungeZ = nz * pulse * 0.14;
              forwardLean = pulse * 0.28;
              scaleY = 1 - pulse * 0.06;
              scaleXZ = 1 + pulse * 0.045;
            } else {
              lungeX = nx * pulse * 0.055;
              lungeZ = nz * pulse * 0.055;
              forwardLean = pulse * 0.13;
              hopOffset = pulse * 0.036;
            }
          }
        }
      }
    }

    if (deterministicMode) {
      facingAngleRef.current = targetFacingRef.current;
    } else {
      facingAngleRef.current = dampAngle(facingAngleRef.current, targetFacingRef.current, 19, dt);
    }

    let shakeX = 0;
    if (rejectShake && rejectShake.targetType === 'player') {
      if (shakeStartRef.current.id !== rejectShake.id) {
        shakeStartRef.current = { id: rejectShake.id, time: now };
      }
      const dtShake = now - shakeStartRef.current.time;
      if (dtShake < 0.28 && !deterministicMode) {
        shakeX = Math.sin(dtShake * 48) * 0.075 * (1 - dtShake / 0.28);
      }
    }

    const bob = deterministicMode ? 0 : Math.sin(now * 2.2) * 0.038;
    const liftHeight = hopOffset + bob;

    avatarLivePos.valid = true;
    avatarLivePos.levelId = level.id;
    avatarLivePos.x = worldX;
    avatarLivePos.y = worldY;
    avatarLivePos.z = worldZ;

    root.position.set(worldX + lungeX + shakeX, worldY, worldZ + lungeZ);
    body.position.set(0, 0.042 + liftHeight, 0);
    body.rotation.set(deterministicMode ? 0 : forwardLean, facingAngleRef.current, 0);
    body.scale.set(
      (deterministicMode ? 1 : scaleXZ) * AVATAR_BASE_SCALE,
      (deterministicMode ? 1 : scaleY) * AVATAR_BASE_SCALE,
      (deterministicMode ? 1 : scaleXZ) * AVATAR_BASE_SCALE,
    );

    if (shadowRef.current && shadowMatRef.current) {
      const s = THREE.MathUtils.clamp(0.84 * (1 - liftHeight * 0.85), 0.62, 0.92);
      shadowRef.current.scale.set(s, s, 1);
      shadowMatRef.current.opacity = THREE.MathUtils.clamp(
        theme.contactShadowOpacity * 1.15 * (1 - liftHeight * 1.45),
        0.14,
        0.46,
      );
    }

    if (floorGlowRef.current && floorGlowMatRef.current) {
      const pulse = deterministicMode ? 0 : Math.sin(now * 2.4) * 0.04;
      const gs = 0.92 + pulse - liftHeight * 0.35;
      floorGlowRef.current.scale.set(gs, gs, 1);
      const baseOp = theme.isDark ? 0.52 : 0.42;
      floorGlowMatRef.current.opacity = THREE.MathUtils.clamp(
        baseOp * (1 - liftHeight * 0.9),
        0.18,
        0.62,
      );
    }

    if (locatorGroupRef.current) {
      const ringPulse = deterministicMode ? 1 : 1 + Math.sin(now * 2.4) * 0.035;
      locatorGroupRef.current.scale.set(ringPulse, 1, ringPulse);
    }

    if (coreRef.current) {
      coreRef.current.rotation.y = deterministicMode ? Math.PI / 4 : now * 1.35;
    }
  });

  const outerRingColor = theme.isDark ? '#FF7552' : '#C23B24';
  const innerRingColor = theme.isDark ? '#FFE28A' : '#F0B63A';

  return (
    <group
      ref={rootRef}
      name="player-avatar"
      position={[playerPos[0], getPlayerFootY(level, playerPos), playerPos[2]]}
    >
      {/* Contact AO shadow (y=0.004, renderOrder=1) */}
      <mesh
        ref={shadowRef}
        geometry={SHARED_UNIT_PLANE_GEOM}
        position={[0, 0.004, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[0.84, 0.84, 1]}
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

      {/* Soft warm amber floor-lamp glow beneath feet (y=0.008, renderOrder=2, zero z-fighting) */}
      <mesh
        ref={floorGlowRef}
        geometry={SHARED_UNIT_PLANE_GEOM}
        position={[0, 0.008, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[0.92, 0.92, 1]}
        raycast={NOOP_RAYCAST}
        renderOrder={2}
      >
        <meshBasicMaterial
          ref={floorGlowMatRef}
          color={theme.isDark ? '#FFC85E' : '#F6AD3C'}
          map={shadowTex ?? undefined}
          transparent
          opacity={theme.isDark ? 0.52 : 0.42}
          blending={theme.isDark ? THREE.AdditiveBlending : THREE.NormalBlending}
          depthWrite={false}
        />
      </mesh>

      {/* Crisp dual circular underfoot locator rings sitting above LitFloorDecal (y=0.026/0.028) */}
      <group ref={locatorGroupRef}>
        <mesh
          position={[0, 0.026, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          raycast={NOOP_RAYCAST}
          renderOrder={4}
        >
          <ringGeometry args={[0.365, 0.425, 32]} />
          <meshBasicMaterial
            color={outerRingColor}
            transparent
            opacity={theme.isDark ? 0.92 : 0.95}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
        <mesh
          position={[0, 0.028, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          raycast={NOOP_RAYCAST}
          renderOrder={4}
        >
          <ringGeometry args={[0.295, 0.332, 32]} />
          <meshBasicMaterial
            color={innerRingColor}
            transparent
            opacity={theme.isDark ? 0.94 : 0.96}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      </group>

      <group ref={bodyRef} scale={[AVATAR_BASE_SCALE, AVATAR_BASE_SCALE, AVATAR_BASE_SCALE]}>
        <mesh position={[0, 0.28, 0]} castShadow raycast={NOOP_RAYCAST} material={CREAM_MAT}>
          <cylinderGeometry args={[0.13, 0.22, 0.42, 6]} />
        </mesh>
        <mesh position={[0, 0.43, 0]} castShadow raycast={NOOP_RAYCAST} material={IVORY_MAT}>
          <cylinderGeometry args={[0.125, 0.205, 0.19, 6]} />
        </mesh>
        {SKIRT_PANELS.map((p, idx) => {
          const isNS = idx === 0 || idx === 3;
          return (
            <group key={idx} position={p.pos} rotation={p.rot}>
              <mesh castShadow raycast={NOOP_RAYCAST} material={p.front ? CREAM_MAT : IVORY_MAT}>
                <boxGeometry args={isNS ? [0.22, 0.26, 0.032] : [0.032, 0.26, 0.22]} />
              </mesh>
              {/* Vermilion & gilt haori hem piping for instant figure-ground pop */}
              <mesh position={[0, -0.125, 0]} raycast={NOOP_RAYCAST} material={OBI_MAT}>
                <boxGeometry args={isNS ? [0.226, 0.024, 0.038] : [0.038, 0.024, 0.226]} />
              </mesh>
              <mesh position={[0, -0.107, 0]} raycast={NOOP_RAYCAST} material={GILT_TRIM_MAT}>
                <boxGeometry args={isNS ? [0.224, 0.009, 0.036] : [0.036, 0.009, 0.224]} />
              </mesh>
            </group>
          );
        })}
        <mesh position={[0, 0.335, 0]} raycast={NOOP_RAYCAST} material={OBI_MAT}>
          <cylinderGeometry args={[0.175, 0.185, 0.058, 6]} />
        </mesh>
        {/* Deepened shadowed kasa underside disc sharpening hat-to-body silhouette */}
        <mesh position={[0, 0.556, 0]} raycast={NOOP_RAYCAST} material={HAT_SHADOW_MAT}>
          <cylinderGeometry args={[0.318, 0.296, 0.02, 8]} />
        </mesh>
        {/* Kasa hat brim with bold vermilion outer piping & gilt accent ring */}
        <mesh position={[0, 0.576, 0]} castShadow raycast={NOOP_RAYCAST} material={RIM_MAT}>
          <cylinderGeometry args={[0.29, 0.332, 0.034, 8]} />
        </mesh>
        <mesh position={[0, 0.567, 0]} raycast={NOOP_RAYCAST} material={OBI_MAT}>
          <cylinderGeometry args={[0.325, 0.34, 0.022, 8, 1, true]} />
        </mesh>
        <mesh position={[0, 0.588, 0]} raycast={NOOP_RAYCAST} material={GILT_TRIM_MAT}>
          <cylinderGeometry args={[0.302, 0.317, 0.012, 8, 1, true]} />
        </mesh>
        <mesh position={[0, 0.656, 0]} castShadow raycast={NOOP_RAYCAST} material={IVORY_MAT}>
          <coneGeometry args={[0.31, 0.158, 8]} />
        </mesh>
        <mesh position={[0, 0.748, 0]} raycast={NOOP_RAYCAST} material={OBI_MAT}>
          <octahedronGeometry args={[0.056, 0]} />
        </mesh>
        <mesh ref={coreRef} position={[0, 0.36, 0.17]} raycast={NOOP_RAYCAST} material={WICK_MAT}>
          <octahedronGeometry args={[0.098, 0]} />
        </mesh>
        <mesh geometry={SHARED_UNIT_PLANE_GEOM} position={[0, 0.36, 0.17]} scale={[0.44, 0.44, 1]} raycast={NOOP_RAYCAST}>
          <meshBasicMaterial
            color="#FFD97D"
            map={shadowTex ?? undefined}
            transparent
            opacity={0.3}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>
    </group>
  );
}
