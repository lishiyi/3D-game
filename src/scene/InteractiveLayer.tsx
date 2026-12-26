import { useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { coordKey, DIR_VECTORS } from '../core/grid';
import type { BlockState, Coord3D, Dir, EmitterDef, LevelTile, PrismDef, PrismFacing } from '../core/types';
import { animationClock, useGameStore } from '../store/useGameStore';
import {
  createDashedBridgeGeometry,
  dirToRotationY,
  easeLift,
  NOOP_RAYCAST,
  pointerGesture,
} from './sceneUtils';
import { LightLiftMesh, SplitterMesh } from './Phase2Mechanisms';
import { ContactShadow } from './ContactShadow';
import {
  getContactShadowTexture,
  getInkstoneTextureSet,
  getSharedBrassMaterial,
  SHARED_UNIT_PLANE_GEOM,
} from './proceduralMaterials';
import { getSceneTheme, type SceneTheme } from './themes';
import { useLongPressPreview } from './useLongPressPreview';

const BRIDGE_DASHED_GEOM = createDashedBridgeGeometry(0.92, 0.24, 0.92);

function BridgeTile({
  tile,
  isReal,
  theme,
  onSelectTop,
}: {
  tile: LevelTile;
  isReal: boolean;
  theme: SceneTheme;
  onSelectTop: (target: Coord3D) => void;
}) {
  const [x, y, z] = tile.pos;
  const isLight = tile.type === 'lightBridge';
  const deterministicMode = useGameStore((s) => s.deterministicMode);

  const solidDeckRef = useRef<THREE.Group>(null);
  const rippleMeshRef = useRef<THREE.Mesh>(null);
  const rippleMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const dissolveGhostRef = useRef<THREE.Mesh>(null);
  const dissolveMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const prevRealRef = useRef(isReal);
  const transitionRef = useRef<{ mode: 'none' | 'materialize' | 'dissolve'; startTime: number }>({
    mode: 'none',
    startTime: -1,
  });

  if (prevRealRef.current !== isReal) {
    prevRealRef.current = isReal;
    transitionRef.current = deterministicMode
      ? { mode: 'none', startTime: -1 }
      : { mode: isReal ? 'materialize' : 'dissolve', startTime: -1 };
  }

  useFrame(({ clock }) => {
    const tr = transitionRef.current;

    if (deterministicMode || tr.mode === 'none') {
      if (solidDeckRef.current) {
        solidDeckRef.current.scale.set(1, 1, 1);
        solidDeckRef.current.position.set(0, 0, 0);
      }
      if (rippleMeshRef.current) rippleMeshRef.current.visible = false;
      if (dissolveGhostRef.current) dissolveGhostRef.current.visible = false;
      return;
    }

    const now = clock.getElapsedTime();
    if (tr.startTime < 0) {
      tr.startTime = now;
    }
    const elapsed = Math.max(0, now - tr.startTime);

    if (tr.mode === 'materialize') {
      const duration = 0.38;
      const p = Math.min(1, elapsed / duration);
      // Damped spring overshoot emergence
      const spring =
        p >= 1 ? 1 : 1 - Math.exp(-8.8 * p) * Math.cos(p * Math.PI * 2.5) * 0.36;

      if (solidDeckRef.current) {
        const xz = 0.86 + 0.14 * spring;
        solidDeckRef.current.scale.set(xz, Math.max(0.2, spring), xz);
        solidDeckRef.current.position.y = (1 - spring) * -0.055;
      }

      if (rippleMeshRef.current && rippleMatRef.current) {
        rippleMeshRef.current.visible = p < 1;
        const rScale = 0.65 + (1 - Math.pow(1 - p, 3)) * 0.86;
        rippleMeshRef.current.scale.set(rScale, rScale, 1);
        rippleMatRef.current.opacity = (1 - p) * (1 - p) * 0.78;
      }
      if (dissolveGhostRef.current) dissolveGhostRef.current.visible = false;

      if (p >= 1) {
        tr.mode = 'none';
      }
      return;
    }

    // Dissolve transition: gentle contraction & soft halo fade-out
    const duration = 0.24;
    const p = Math.min(1, elapsed / duration);
    if (dissolveGhostRef.current && dissolveMatRef.current) {
      dissolveGhostRef.current.visible = p < 1;
      const shrink = 1 - p * 0.28;
      dissolveGhostRef.current.scale.set(shrink, Math.max(0.15, 1 - p * 0.72), shrink);
      dissolveMatRef.current.opacity = (1 - p) * 0.5;
    }
    if (rippleMeshRef.current && rippleMatRef.current) {
      rippleMeshRef.current.visible = p < 1;
      const rScale = 1.08 - p * 0.45;
      rippleMeshRef.current.scale.set(rScale, rScale, 1);
      rippleMatRef.current.opacity = (1 - p) * 0.42;
    }
    if (p >= 1) {
      tr.mode = 'none';
    }
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (!isReal) return;
    e.stopPropagation();
    if (!pointerGesture.isCleanTap(e)) return;
    if (!e.face || e.face.normal.y <= 0.9) return;
    onSelectTop([x, y + 1, z]);
  };

  const cornerOffsets: Array<[number, number]> = [
    [-0.41, -0.41],
    [0.41, -0.41],
    [0.41, 0.41],
    [-0.41, 0.41],
  ];

  const slabColor = isLight ? theme.lightBridgeSlab : theme.shadowBridgeSlab;
  const emissiveColor = isLight ? theme.lightBridgeEmissive : theme.shadowBridgeEmissive;
  const emissiveInt = isLight ? theme.lightBridgeEmissiveInt : theme.shadowBridgeEmissiveInt;
  const frameColor = isLight ? theme.lightBridgeFrame : theme.shadowBridgeFrame;
  const rippleColor = isLight ? '#FFE49E' : '#8FA2DB';
  const dashColor = isLight ? theme.lightBridgeDash : theme.shadowBridgeDash;
  const fillOpacity = isLight ? theme.lightBridgeFillOpacity : theme.shadowBridgeFillOpacity;

  return (
    <group position={[x, y, z]}>
      {isReal ? (
        <group ref={solidDeckRef}>
          {/* Main opaque solid bridge deck (top face at y + 1.0) */}
          <mesh position={[0, 0.87, 0]} castShadow receiveShadow onClick={handleClick}>
            <boxGeometry args={[0.92, 0.26, 0.92]} />
            <meshStandardMaterial
              color={slabColor}
              emissive={emissiveColor}
              emissiveIntensity={emissiveInt}
              roughness={0.55}
              metalness={0.12}
            />
          </mesh>
          {/* Outer subtle frame */}
          <mesh position={[0, 0.72, 0]} raycast={NOOP_RAYCAST}>
            <boxGeometry args={[0.96, 0.05, 0.96]} />
            <meshStandardMaterial color={frameColor} roughness={0.65} metalness={0.25} />
          </mesh>
          {/* Four corner pedestals */}
          {cornerOffsets.map(([cx, cz], idx) => (
            <mesh key={idx} position={[cx, 0.44, cz]} raycast={NOOP_RAYCAST}>
              <boxGeometry args={[0.1, 0.88, 0.1]} />
              <meshStandardMaterial color={frameColor} roughness={0.65} metalness={0.28} />
            </mesh>
          ))}
        </group>
      ) : (
        <>
          {/* Dashed outline frame */}
          <lineSegments
            geometry={BRIDGE_DASHED_GEOM}
            position={[0, 0.87, 0]}
            raycast={NOOP_RAYCAST}
          >
            <lineDashedMaterial
              color={dashColor}
              dashSize={0.13}
              gapSize={0.07}
              linewidth={1}
            />
          </lineSegments>

          {/* Translucent floor hint plane */}
          <mesh position={[0, 0.94, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
            <planeGeometry args={[0.84, 0.84]} />
            <meshBasicMaterial
              color={slabColor}
              transparent
              opacity={fillOpacity}
              depthWrite={false}
              side={THREE.DoubleSide}
            />
          </mesh>

          {/* Soft contracting ghost slab during real -> virtual dissolve */}
          <mesh
            ref={dissolveGhostRef}
            visible={false}
            position={[0, 0.87, 0]}
            raycast={NOOP_RAYCAST}
            renderOrder={4}
          >
            <boxGeometry args={[0.9, 0.22, 0.9]} />
            <meshBasicMaterial
              ref={dissolveMatRef}
              color={slabColor}
              transparent
              opacity={0}
              depthWrite={false}
            />
          </mesh>

          {/* Shadow bridge scorched shimmer rim when dissolved by light */}
          {!isLight && (
            <mesh position={[0, 0.955, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
              <ringGeometry args={[0.26, 0.34, 4]} />
              <meshBasicMaterial
                color="#F6C667"
                transparent
                opacity={0.28}
                depthWrite={false}
                side={THREE.DoubleSide}
              />
            </mesh>
          )}

          {/* Four corner anchor pedestals / rivets */}
          {cornerOffsets.map(([cx, cz], idx) => (
            <group key={idx} position={[cx, 0, cz]}>
              <mesh position={[0, 0.44, 0]} raycast={NOOP_RAYCAST}>
                <boxGeometry args={[0.08, 0.88, 0.08]} />
                <meshStandardMaterial color={dashColor} roughness={0.75} metalness={0.2} />
              </mesh>
              <mesh position={[0, 0.94, 0]} raycast={NOOP_RAYCAST}>
                <cylinderGeometry args={[0.065, 0.065, 0.08, 8]} />
                <meshStandardMaterial color={isLight ? '#C5A059' : '#2C3A63'} roughness={0.5} metalness={0.35} />
              </mesh>
            </group>
          ))}
        </>
      )}

      {/* Expanding / contracting phase-transition halo ring */}
      <mesh
        ref={rippleMeshRef}
        visible={false}
        position={[0, 0.99, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={NOOP_RAYCAST}
        renderOrder={6}
      >
        <ringGeometry args={[0.38, 0.49, 24]} />
        <meshBasicMaterial
          ref={rippleMatRef}
          color={rippleColor}
          transparent
          opacity={0}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

function EmitterMesh({ emitter, theme }: { emitter: EmitterDef; theme: SceneTheme }) {
  const [x, y, z] = emitter.pos;
  const rotY = dirToRotationY(emitter.dir);
  const brassMat = getSharedBrassMaterial('#C5A059');

  return (
    <group
      position={[x, y, z]}
      rotation={[0, rotY, 0]}
      onClick={(e) => {
        e.stopPropagation();
      }}
    >
      <ContactShadow theme={theme} size={1.02} />
      {/* Stone & bronze base */}
      <mesh position={[0, 0.14, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.36, 0.42, 0.28, 8]} />
        <meshStandardMaterial color="#4A4238" roughness={0.75} metalness={0.25} />
      </mesh>
      {/* Emitter lantern housing */}
      <mesh position={[0, 0.48, 0]} castShadow>
        <boxGeometry args={[0.56, 0.48, 0.56]} />
        <meshStandardMaterial color="#3E3831" roughness={0.68} metalness={0.32} />
      </mesh>
      {/* Brass roof cap */}
      <mesh position={[0, 0.77, 0]} castShadow material={brassMat}>
        <cylinderGeometry args={[0.24, 0.38, 0.14, 4]} />
      </mesh>
      {/* Glowing emission lens pointing along +X (rotated by rotY) */}
      <mesh position={[0.29, 0.5, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.16, 0.18, 0.08, 16]} />
        <meshStandardMaterial
          color="#FFF3C4"
          emissive="#FFBE55"
          emissiveIntensity={1.6}
          roughness={0.2}
        />
      </mesh>
    </group>
  );
}

function PrismMesh({
  prism,
  facing,
  isSelected,
  theme,
  onInteract,
}: {
  prism: PrismDef;
  facing: PrismFacing;
  isSelected: boolean;
  theme: SceneTheme;
  onInteract: (id: string) => void;
}) {
  const [x, y, z] = prism.pos;
  const [hovered, setHovered] = useState(false);

  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const visualPhase = useGameStore((s) => s.visualPhase);
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const rejectShake = useGameStore((s) => s.rejectShake);
  const { handlePointerDown, consumeSuppressedClick } = useLongPressPreview('prism', prism.id);
  const brassMat = getSharedBrassMaterial('#C5A059');

  const rotorRef = useRef<THREE.Group>(null);
  const rootRef = useRef<THREE.Group>(null);
  const shakeStartRef = useRef<{ id: number; time: number }>({ id: 0, time: 0 });

  useFrame(({ clock }) => {
    const rotor = rotorRef.current;
    const root = rootRef.current;
    if (!rotor || !root) return;

    let targetRotY = -facing * (Math.PI / 2);

    if (
      activeAnimation &&
      activeAnimation.prismAnim &&
      activeAnimation.prismAnim.prismId === prism.id &&
      animationClock.animId === activeAnimation.id
    ) {
      const fromAngle = -activeAnimation.prismAnim.fromFacing * (Math.PI / 2);
      if (visualPhase === 'walk') {
        targetRotY = fromAngle;
      } else if (activeAnimation.actionDurationSec > 0) {
        const actionElapsed = Math.max(0, animationClock.elapsed - activeAnimation.walkDurationSec);
        const t = THREE.MathUtils.clamp(actionElapsed / activeAnimation.actionDurationSec, 0, 1);
        // Elastic ease-out clockwise rotation (-pi/2)
        const c4 = (2 * Math.PI) / 3;
        const eased =
          t === 0 || t === 1
            ? t
            : Math.pow(2, -9 * t) * Math.sin((t * 8 - 0.75) * c4) * 0.25 + 1;
        targetRotY = fromAngle - (Math.PI / 2) * eased;
      }
    }

    rotor.rotation.y = targetRotY;

    let shakeX = 0;
    if (rejectShake && rejectShake.targetType === 'prism' && rejectShake.targetId === prism.id) {
      const now = clock.getElapsedTime();
      if (shakeStartRef.current.id !== rejectShake.id) {
        shakeStartRef.current = { id: rejectShake.id, time: now };
      }
      const dt = now - shakeStartRef.current.time;
      if (dt < 0.28 && !deterministicMode) {
        shakeX = Math.sin(dt * 48) * 0.07 * (1 - dt / 0.28);
      }
    }
    root.position.set(x + shakeX, y, z);
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (consumeSuppressedClick()) return;
    if (!pointerGesture.isCleanTap(e)) return;
    onInteract(prism.id);
  };

  const showArcHint = hovered || isSelected;

  return (
    <group
      ref={rootRef}
      position={[x, y, z]}
      onPointerDown={handlePointerDown}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
      onClick={handleClick}
    >
      <ContactShadow theme={theme} size={1.06} />

      {/* Brass circular turntable base (#C5A059) */}
      <mesh position={[0, 0.06, 0]} castShadow receiveShadow material={brassMat}>
        <cylinderGeometry args={[0.41, 0.44, 0.12, 24]} />
      </mesh>
      <mesh position={[0, 0.13, 0]} raycast={NOOP_RAYCAST}>
        <cylinderGeometry args={[0.34, 0.37, 0.04, 24]} />
        <meshStandardMaterial color="#8E6E35" roughness={0.58} metalness={0.4} />
      </mesh>

      {/* Rotating L-prism mirror & dark backplate assembly */}
      <group ref={rotorRef} rotation={[0, -facing * (Math.PI / 2), 0]}>
        {/* Local -Z inside this -45deg group points NE (open), +Z points SW (blocked backplate) */}
        <group rotation={[0, -Math.PI / 4, 0]}>
          {/* Solid dark backplate (#4A4238) blocking non-reflective side */}
          <mesh position={[0, 0.46, 0.1]} castShadow receiveShadow>
            <boxGeometry args={[0.76, 0.64, 0.14]} />
            <meshStandardMaterial color="#4A4238" roughness={0.75} metalness={0.28} />
          </mesh>
          {/* Brass spine & top trim on backplate */}
          <mesh position={[0, 0.79, 0.1]} raycast={NOOP_RAYCAST} material={brassMat}>
            <boxGeometry args={[0.78, 0.06, 0.16]} />
          </mesh>
          <mesh position={[0, 0.46, 0.18]} raycast={NOOP_RAYCAST} material={brassMat}>
            <boxGeometry args={[0.12, 0.56, 0.04]} />
          </mesh>

          {/* Translucent cyan glass mirror slab (#7FE7DC) facing NE */}
          <mesh position={[0, 0.46, -0.04]} castShadow>
            <boxGeometry args={[0.72, 0.6, 0.12]} />
            <meshStandardMaterial
              color="#7FE7DC"
              emissive="#3CC7BA"
              emissiveIntensity={0.42}
              roughness={0.14}
              metalness={0.18}
              transparent
              opacity={0.86}
            />
          </mesh>
          {/* Faceted crystal center core gleaming toward open side */}
          <mesh position={[0, 0.46, -0.14]} rotation={[0, Math.PI / 4, 0]}>
            <cylinderGeometry args={[0.14, 0.2, 0.54, 4]} />
            <meshStandardMaterial
              color="#A6F5EC"
              emissive="#64DDD1"
              emissiveIntensity={0.55}
              roughness={0.1}
              metalness={0.22}
              transparent
              opacity={0.88}
              flatShading
            />
          </mesh>
        </group>

        {/* Subtle open-aperture brass pointer ticks on N (-Z) and E (+X) */}
        <mesh position={[0, 0.16, -0.35]} raycast={NOOP_RAYCAST}>
          <boxGeometry args={[0.12, 0.04, 0.08]} />
          <meshStandardMaterial color="#7FE7DC" emissive="#42C8BC" emissiveIntensity={0.5} />
        </mesh>
        <mesh position={[0.35, 0.16, 0]} raycast={NOOP_RAYCAST}>
          <boxGeometry args={[0.08, 0.04, 0.12]} />
          <meshStandardMaterial color="#7FE7DC" emissive="#42C8BC" emissiveIntensity={0.5} />
        </mesh>
      </group>

      {/* Hover / selected clockwise +90° arc cue around turntable base */}
      {showArcHint && (
        <group position={[0, 0.04, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
            <ringGeometry args={[0.48, 0.55, 24, 1, 0, Math.PI * 1.35]} />
            <meshBasicMaterial color="#C86D51" transparent opacity={0.92} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0.515, 0.01, 0.06]} rotation={[Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
            <coneGeometry args={[0.075, 0.15, 8]} />
            <meshBasicMaterial color="#C86D51" />
          </mesh>
        </group>
      )}
    </group>
  );
}

function InkstoneBlockMesh({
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
            const dropEase = p * p; // gravity acceleration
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
      {/* Ground-locked contact shadow that fades out smoothly during mid-air drops */}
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
      {/* Subtle top bevel crown */}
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

      {/* Four-sided carved push-grip grooves */}
      <mesh position={[0, 0.42, 0.425]} raycast={NOOP_RAYCAST}>
        <boxGeometry args={[0.42, 0.14, 0.03]} />
        <meshStandardMaterial color={theme.inkstoneGroove} roughness={0.95} />
      </mesh>
      <mesh position={[0, 0.42, -0.425]} raycast={NOOP_RAYCAST}>
        <boxGeometry args={[0.42, 0.14, 0.03]} />
        <meshStandardMaterial color={theme.inkstoneGroove} roughness={0.95} />
      </mesh>
      <mesh position={[0.425, 0.42, 0]} raycast={NOOP_RAYCAST}>
        <boxGeometry args={[0.03, 0.14, 0.42]} />
        <meshStandardMaterial color={theme.inkstoneGroove} roughness={0.95} />
      </mesh>
      <mesh position={[-0.425, 0.42, 0]} raycast={NOOP_RAYCAST}>
        <boxGeometry args={[0.03, 0.14, 0.42]} />
        <meshStandardMaterial color={theme.inkstoneGroove} roughness={0.95} />
      </mesh>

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
              {/* Generous full-cell transparent hit target so angled taps never slip through to the floor behind */}
              <mesh position={[0, 0.44, 0]}>
                <boxGeometry args={[0.94, 0.88, 0.94]} />
                <meshBasicMaterial transparent opacity={0} depthWrite={false} />
              </mesh>
              {/* Target-cell floor highlight pad & square frame */}
              <mesh position={[0, 0.035, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
                <planeGeometry args={[0.78, 0.78]} />
                <meshBasicMaterial
                  color="#C86D51"
                  transparent
                  opacity={0.22}
                  depthWrite={false}
                  side={THREE.DoubleSide}
                />
              </mesh>
              <mesh
                position={[0, 0.04, 0]}
                rotation={[-Math.PI / 2, 0, Math.PI / 4]}
                raycast={NOOP_RAYCAST}
              >
                <ringGeometry args={[0.48, 0.56, 4]} />
                <meshBasicMaterial
                  color="#E87A56"
                  transparent
                  opacity={0.92}
                  depthWrite={false}
                  side={THREE.DoubleSide}
                />
              </mesh>
              {/* Floating directional arrow */}
              <group position={[-0.12, 0.48, 0]}>
                <mesh position={[0.08, 0, 0]} rotation={[0, 0, -Math.PI / 2]} raycast={NOOP_RAYCAST}>
                  <coneGeometry args={[0.2, 0.38, 8]} />
                  <meshStandardMaterial
                    color="#C86D51"
                    emissive="#D95B43"
                    emissiveIntensity={0.5}
                    roughness={0.38}
                  />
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

function GoalShrine({
  pos,
  theme,
  onSelectGoal,
}: {
  pos: Coord3D;
  theme: SceneTheme;
  onSelectGoal: (target: Coord3D) => void;
}) {
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const haloRef = useRef<THREE.Mesh>(null);
  const lotusMatRef = useRef<THREE.MeshStandardMaterial>(null);

  useFrame(({ clock }) => {
    const pulse = deterministicMode ? 0 : Math.sin(clock.getElapsedTime() * 2.2);
    if (haloRef.current) {
      const s = 1 + pulse * 0.08;
      haloRef.current.scale.set(s, s, 1);
    }
    if (lotusMatRef.current) {
      lotusMatRef.current.emissiveIntensity = 0.85 + pulse * 0.25;
    }
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!pointerGesture.isCleanTap(e)) return;
    onSelectGoal(pos);
  };

  return (
    <group position={[pos[0], pos[1], pos[2]]} onClick={handleClick}>
      <ContactShadow theme={theme} size={1.08} opacityScale={0.85} />
      {/* Full-volume transparent hit target covering Torii archway and lotus dais */}
      <mesh position={[0, 0.48, 0]}>
        <boxGeometry args={[0.84, 0.96, 0.84]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* Glowing sacred lotus dais */}
      <mesh position={[0, 0.04, 0]} receiveShadow>
        <cylinderGeometry args={[0.36, 0.42, 0.08, 8]} />
        <meshStandardMaterial
          ref={lotusMatRef}
          color="#FFE49E"
          emissive="#FFBE55"
          emissiveIntensity={0.85}
          roughness={0.35}
        />
      </mesh>

      {/* Breathing aura ring */}
      <mesh
        ref={haloRef}
        position={[0, 0.025, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={NOOP_RAYCAST}
      >
        <ringGeometry args={[0.38, 0.48, 24]} />
        <meshBasicMaterial color="#FFE49E" transparent opacity={0.62} depthWrite={false} />
      </mesh>

      {/* Miniature Vermilion Torii Gate (#D95B43) */}
      <mesh position={[-0.31, 0.48, 0]} castShadow>
        <cylinderGeometry args={[0.048, 0.056, 0.9, 8]} />
        <meshStandardMaterial color="#D95B43" roughness={0.58} metalness={0.08} />
      </mesh>
      <mesh position={[0.31, 0.48, 0]} castShadow>
        <cylinderGeometry args={[0.048, 0.056, 0.9, 8]} />
        <meshStandardMaterial color="#D95B43" roughness={0.58} metalness={0.08} />
      </mesh>
      {/* Lower crossbeam (nuki) */}
      <mesh position={[0, 0.76, 0]} castShadow>
        <boxGeometry args={[0.82, 0.07, 0.08]} />
        <meshStandardMaterial color="#D95B43" roughness={0.58} metalness={0.08} />
      </mesh>
      {/* Upper lintel (kasagi) */}
      <mesh position={[0, 0.94, 0]} castShadow>
        <boxGeometry args={[0.96, 0.09, 0.13]} />
        <meshStandardMaterial color="#C04832" roughness={0.55} metalness={0.1} />
      </mesh>
      {/* Center shrine tablet */}
      <mesh position={[0, 0.85, 0]} raycast={NOOP_RAYCAST}>
        <boxGeometry args={[0.12, 0.14, 0.1]} />
        <meshStandardMaterial color="#2B303A" roughness={0.7} />
      </mesh>
    </group>
  );
}

export function InteractiveLayer() {
  const level = useGameStore((s) => s.level);
  const state = useGameStore((s) => s.state);
  const world = useGameStore((s) => s.world);
  const activeAnimation = useGameStore((s) => s.activeAnimation);
  const visualPhase = useGameStore((s) => s.visualPhase);
  const themeId = useGameStore((s) => s.theme);
  const pendingPrismSelection = useGameStore((s) => s.pendingPrismSelection);
  const pendingSplitterSelection = useGameStore((s) => s.pendingSplitterSelection);
  const pendingBlockPush = useGameStore((s) => s.pendingBlockPush);

  const moveTo = useGameStore((s) => s.moveTo);
  const interactPrism = useGameStore((s) => s.interactPrism);
  const interactSplitter = useGameStore((s) => s.interactSplitter);
  const interactBlock = useGameStore((s) => s.interactBlock);
  const theme = getSceneTheme(themeId);

  const displayWorld = visualPhase === 'walk' && activeAnimation ? activeAnimation.preWorld : world;

  const bridgeTiles = useMemo(
    () => level.tiles.filter((t) => t.type === 'lightBridge' || t.type === 'shadowBridge'),
    [level.tiles],
  );
  const lightLiftTiles = useMemo(
    () => level.tiles.filter((t) => t.type === 'lightLift'),
    [level.tiles],
  );

  return (
    <group name="interactive-layer">
      {/* Light & Shadow Bridges */}
      {bridgeTiles.map((tile) => {
        const key = coordKey(tile.pos);
        const isReal = displayWorld.activeBridges.has(key);
        return (
          <BridgeTile
            key={`${level.id}-${key}`}
            tile={tile}
            isReal={isReal}
            theme={theme}
            onSelectTop={moveTo}
          />
        );
      })}

      {/* Light-Activated Lift Platforms */}
      {lightLiftTiles.map((tile) => {
        const key = coordKey(tile.pos);
        const isRaised = displayWorld.activeLifts.has(key);
        return (
          <LightLiftMesh
            key={key}
            tile={tile}
            isRaised={isRaised}
            onSelectTop={moveTo}
          />
        );
      })}

      {/* Emitters */}
      {level.emitters.map((emitter) => (
        <EmitterMesh key={emitter.id} emitter={emitter} theme={theme} />
      ))}

      {/* 4-Facing L-Prisms */}
      {level.prisms.map((prism) => {
        const facing = state.prismFacings[prism.id] ?? prism.facing;
        return (
          <PrismMesh
            key={prism.id}
            prism={prism}
            facing={facing}
            isSelected={pendingPrismSelection?.prismId === prism.id}
            theme={theme}
            onInteract={(id) => interactPrism(id)}
          />
        );
      })}

      {/* 4-Facing T-Splitters */}
      {(level.splitters ?? []).map((splitter) => {
        const facing = state.splitterFacings[splitter.id] ?? splitter.facing;
        return (
          <SplitterMesh
            key={splitter.id}
            splitter={splitter}
            facing={facing}
            isSelected={pendingSplitterSelection?.splitterId === splitter.id}
            theme={theme}
            onInteract={(id) => interactSplitter(id)}
          />
        );
      })}

      {/* Inkstone Pushable Blocks */}
      {state.blocks.map((block) => (
        <InkstoneBlockMesh
          key={block.id}
          block={block}
          theme={theme}
          pendingDirs={pendingBlockPush?.blockId === block.id ? pendingBlockPush.dirs : null}
          onInteract={(id) => interactBlock(id)}
          onPickDir={(id, dir) => interactBlock(id, dir)}
        />
      ))}

      {/* Goal Vermilion Torii Shrine */}
      <GoalShrine pos={level.goal} theme={theme} onSelectGoal={moveTo} />
    </group>
  );
}
