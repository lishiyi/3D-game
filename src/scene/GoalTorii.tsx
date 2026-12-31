import { useEffect, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { Coord3D } from '../core/types';
import { useGameStore } from '../store/useGameStore';
import { ContactShadow } from './ContactShadow';
import { adjustCanvasInteractiveHover } from './interactionFeedback';
import {
  getContactShadowTexture,
  getSharedBrassMaterial,
  SHARED_UNIT_PLANE_GEOM,
} from './proceduralMaterials';
import { NOOP_RAYCAST, pointerGesture } from './sceneUtils';
import {
  getChamferedCylinderGeometry,
  getRoundedBoxGeometry,
} from './roundedGeometries';
import type { SceneTheme } from './themes';

const TORII_DAIS_GEOM = getChamferedCylinderGeometry(0.35, 0.41, 0.075, 16, 0.016);
const TORII_PLINTH_GEOM = getChamferedCylinderGeometry(0.068, 0.084, 0.12, 12, 0.015);
const TORII_WEDGE_GEOM = getRoundedBoxGeometry(0.11, 0.072, 0.082, 0.016, 1);
const TORII_WING_LINTEL_GEOM = getRoundedBoxGeometry(0.165, 0.048, 0.094, 0.014, 1);
const TORII_WING_CAP_GEOM = getRoundedBoxGeometry(0.182, 0.032, 0.118, 0.011, 1);
const TORII_NUKI_GEOM = getRoundedBoxGeometry(0.84, 0.055, 0.068, 0.018, 1);
const TORII_SHIMAKI_GEOM = getRoundedBoxGeometry(0.78, 0.056, 0.095, 0.018, 1);
const TORII_KASAGI_GEOM = getRoundedBoxGeometry(0.8, 0.034, 0.118, 0.012, 1);
const TORII_PLAQUE_OUTER_GEOM = getRoundedBoxGeometry(0.132, 0.148, 0.084, 0.016, 1);
const TORII_PLAQUE_INNER_GEOM = getRoundedBoxGeometry(0.104, 0.12, 0.092, 0.012, 1);
const TORII_PLAQUE_GLYPH_GEOM = getRoundedBoxGeometry(0.024, 0.072, 0.098, 0.008, 1);

const VERMILION_MAT = new THREE.MeshStandardMaterial({ color: '#DC5038', roughness: 0.44, metalness: 0.08 });
const LINTEL_MAT = new THREE.MeshStandardMaterial({ color: '#C8432D', roughness: 0.42, metalness: 0.1 });
const DARK_CAP_MAT = new THREE.MeshStandardMaterial({ color: '#1B1D23', roughness: 0.3, metalness: 0.22 });
const PLINTH_MAT = new THREE.MeshStandardMaterial({ color: '#343840', roughness: 0.86, metalness: 0.12 });
const SEAL_CORE_MAT = new THREE.MeshStandardMaterial({
  color: '#FFF0B8',
  emissive: '#FFBE44',
  emissiveIntensity: 1.35,
  roughness: 0.2,
  metalness: 0.25,
});

const SIDES = [-1, 1] as const;

/**
 * Miniature Vermilion Torii Goal Shrine with stone plinths, twin tapered pillars,
 * nuki tie-beam, glossy black-lacquer kasagi cap with upturned wing tips,
 * black-and-gold framed plaque, and rotating warm-gold Zen Seal.
 * All decorative meshes use NOOP_RAYCAST; picking is handled solely by the hit box & dais.
 */
export function GoalTorii({
  pos,
  theme,
  onSelectGoal,
}: {
  pos: Coord3D;
  theme: SceneTheme;
  onSelectGoal: (target: Coord3D) => void;
}) {
  const deterministicMode = useGameStore((s) => s.deterministicMode);
  const [hovered, setHovered] = useState(false);
  const haloRef = useRef<THREE.Mesh>(null);
  const sealGroupRef = useRef<THREE.Group>(null);
  const lotusMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const brassMat = getSharedBrassMaterial('#E5B95C');
  const glowTex = getContactShadowTexture();

  useEffect(() => {
    if (!hovered) return;
    adjustCanvasInteractiveHover(1);
    return () => adjustCanvasInteractiveHover(-1);
  }, [hovered]);

  useFrame(({ clock }) => {
    const t = deterministicMode ? 0 : clock.getElapsedTime();
    const pulse = deterministicMode ? 0 : Math.sin(t * 2.2);
    const hoverBoost = hovered && !deterministicMode ? 0.12 : 0;
    if (haloRef.current) {
      const s = 1 + pulse * 0.08 + hoverBoost;
      haloRef.current.scale.set(s, s, 1);
    }
    if (lotusMatRef.current) {
      lotusMatRef.current.emissiveIntensity = 0.85 + pulse * 0.25 + (hovered ? 0.35 : 0);
    }
    if (sealGroupRef.current) {
      sealGroupRef.current.rotation.y = deterministicMode ? Math.PI / 6 : t * 0.95;
      sealGroupRef.current.position.y = deterministicMode ? 0.43 : 0.43 + Math.sin(t * 2.1) * 0.032;
    }
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!pointerGesture.isCleanTap(e)) return;
    onSelectGoal(pos);
  };

  return (
    <group
      position={[pos[0], pos[1], pos[2]]}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
      onClick={handleClick}
    >
      <ContactShadow theme={theme} size={1.1} opacityScale={0.88} />

      {/* Full-volume transparent hit target covering Torii archway and lotus dais */}
      <mesh position={[0, 0.48, 0]}>
        <boxGeometry args={[0.84, 0.96, 0.84]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* Glowing sacred lotus dais & breathing aura ring */}
      <mesh geometry={TORII_DAIS_GEOM} position={[0, 0.04, 0]} receiveShadow>
        <meshStandardMaterial ref={lotusMatRef} color="#FFE49E" emissive="#FFBE55" emissiveIntensity={0.85} roughness={0.35} />
      </mesh>
      <mesh ref={haloRef} position={[0, 0.024, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
        <ringGeometry args={[0.38, 0.48, 24]} />
        <meshBasicMaterial color="#FFE49E" transparent opacity={0.62} depthWrite={false} />
      </mesh>

      {/* Symmetric stone plinths, tapered vermilion pillars, wedges & upturned wing tips */}
      {SIDES.map((s) => (
        <group key={s}>
          <mesh
            geometry={TORII_PLINTH_GEOM}
            position={[s * 0.31, 0.075, 0]}
            castShadow
            receiveShadow
            raycast={NOOP_RAYCAST}
            material={PLINTH_MAT}
          />
          <mesh position={[s * 0.31, 0.49, 0]} castShadow raycast={NOOP_RAYCAST} material={VERMILION_MAT}>
            <cylinderGeometry args={[0.042, 0.052, 0.82, 14]} />
          </mesh>
          <mesh geometry={TORII_WEDGE_GEOM} position={[s * 0.31, 0.72, 0]} raycast={NOOP_RAYCAST} material={DARK_CAP_MAT} />
          <group position={[s * 0.435, 0.908, 0]} rotation={[0, 0, s * 0.29]}>
            <mesh geometry={TORII_WING_LINTEL_GEOM} castShadow raycast={NOOP_RAYCAST} material={LINTEL_MAT} />
            <mesh
              geometry={TORII_WING_CAP_GEOM}
              position={[s * 0.008, 0.032, 0]}
              castShadow
              raycast={NOOP_RAYCAST}
              material={DARK_CAP_MAT}
            />
          </group>
        </group>
      ))}

      {/* Lower crossbeam (nuki), upper lintel (shimaki + glossy black-lacquer kasagi) */}
      <mesh geometry={TORII_NUKI_GEOM} position={[0, 0.72, 0]} castShadow raycast={NOOP_RAYCAST} material={VERMILION_MAT} />
      <mesh geometry={TORII_SHIMAKI_GEOM} position={[0, 0.885, 0]} castShadow raycast={NOOP_RAYCAST} material={LINTEL_MAT} />
      <mesh geometry={TORII_KASAGI_GEOM} position={[0, 0.922, 0]} castShadow raycast={NOOP_RAYCAST} material={DARK_CAP_MAT} />

      {/* Black-ground gold-rimmed center plaque (compact height, zero rear occlusion) */}
      <mesh geometry={TORII_PLAQUE_OUTER_GEOM} position={[0, 0.805, 0]} raycast={NOOP_RAYCAST} material={brassMat} />
      <mesh geometry={TORII_PLAQUE_INNER_GEOM} position={[0, 0.805, 0]} raycast={NOOP_RAYCAST} material={DARK_CAP_MAT} />
      <mesh geometry={TORII_PLAQUE_GLYPH_GEOM} position={[0, 0.805, 0]} raycast={NOOP_RAYCAST} material={brassMat} />

      {/* Floating slowly rotating warm-gold Zen Seal beneath arch (frozen at t=0 in testMode) */}
      <group ref={sealGroupRef} position={[0, 0.43, 0]} rotation={[0, Math.PI / 6, 0]}>
        <mesh raycast={NOOP_RAYCAST} material={brassMat}>
          <ringGeometry args={[0.128, 0.156, 16]} />
        </mesh>
        <mesh rotation={[0, Math.PI, 0]} raycast={NOOP_RAYCAST} material={brassMat}>
          <ringGeometry args={[0.128, 0.156, 16]} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST} material={brassMat}>
          <cylinderGeometry args={[0.156, 0.156, 0.018, 16, 1, true]} />
        </mesh>
        <mesh raycast={NOOP_RAYCAST} material={SEAL_CORE_MAT}>
          <octahedronGeometry args={[0.078, 0]} />
        </mesh>
        <mesh geometry={SHARED_UNIT_PLANE_GEOM} scale={[0.42, 0.42, 1]} raycast={NOOP_RAYCAST}>
          <meshBasicMaterial
            color="#FFD97D"
            map={glowTex ?? undefined}
            transparent
            opacity={0.32}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>
    </group>
  );
}
