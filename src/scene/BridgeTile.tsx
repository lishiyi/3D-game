import { useEffect, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { Coord3D, LevelTile } from '../core/types';
import { useGameStore } from '../store/useGameStore';
import { getSharedBrassMaterial } from './proceduralMaterials';
import { requestShadowUpdate } from './renderScheduler';
import {
  getChamferedCylinderGeometry,
  getRoundedBoxGeometry,
} from './roundedGeometries';
import { NOOP_RAYCAST, pointerGesture } from './sceneUtils';
import type { SceneTheme } from './themes';

const BRIDGE_DECK_GEOM = getRoundedBoxGeometry(0.92, 0.24, 0.92, 0.115, 2, 0.058);
const BRIDGE_COLLAR_GEOM = getRoundedBoxGeometry(0.955, 0.056, 0.955, 0.115, 1, 0.022);
const BRIDGE_GHOST_GEOM = getRoundedBoxGeometry(0.88, 0.2, 0.88, 0.1, 1, 0.05);
const BRIDGE_PILLAR_GEOM = getChamferedCylinderGeometry(0.044, 0.058, 0.88, 12, 0.01);
const BRIDGE_BASE_RING_GEOM = getChamferedCylinderGeometry(0.068, 0.08, 0.06, 12, 0.012);
const CORNER_ARM_X_GEOM = getRoundedBoxGeometry(0.28, 0.044, 0.046, 0.019, 1);
const CORNER_ARM_Z_GEOM = getRoundedBoxGeometry(0.046, 0.044, 0.28, 0.019, 1);
const VINE_BUD_GEOM = new THREE.SphereGeometry(0.056, 12, 10);
const SHADOW_FINIAL_GEOM = getChamferedCylinderGeometry(0.036, 0.056, 0.082, 8, 0.014);
const LEAF_TENDRIL_GEOM = new THREE.SphereGeometry(0.044, 10, 8);

const CORNER_SLOTS: Array<{ x: number; z: number; sx: number; sz: number; inwardRotY: number }> = [
  { x: -0.405, z: -0.405, sx: -1, sz: -1, inwardRotY: Math.PI / 4 },
  { x: 0.405, z: -0.405, sx: 1, sz: -1, inwardRotY: -Math.PI / 4 },
  { x: 0.405, z: 0.405, sx: 1, sz: 1, inwardRotY: (-3 * Math.PI) / 4 },
  { x: -0.405, z: 0.405, sx: -1, sz: 1, inwardRotY: (3 * Math.PI) / 4 },
];

const texCache: {
  lightDeck?: THREE.CanvasTexture;
  shadowDeck?: THREE.CanvasTexture;
  lightVeil?: THREE.CanvasTexture;
  shadowVeil?: THREE.CanvasTexture;
} = {};

function makeBridgeCanvas(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  return ctx ? { canvas, ctx } : null;
}

function finalizeTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function traceRoundedSquare(
  ctx: CanvasRenderingContext2D,
  inset: number,
  size: number,
  radius: number,
): void {
  const x = inset;
  const y = inset;
  const w = size - inset * 2;
  const h = size - inset * 2;
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/** Subtle woven golden-vine relief decal for solidified Lightvine Bridges. */
function getLightDeckTexture(): THREE.CanvasTexture | null {
  if (texCache.lightDeck) return texCache.lightDeck;
  const c = makeBridgeCanvas(192);
  if (!c) return null;
  const { ctx } = c;
  ctx.clearRect(0, 0, 192, 192);

  // Soft warm inner glow cushion
  const grad = ctx.createRadialGradient(96, 96, 12, 96, 96, 86);
  grad.addColorStop(0, 'rgba(255, 248, 214, 0.42)');
  grad.addColorStop(0.7, 'rgba(255, 224, 140, 0.18)');
  grad.addColorStop(1, 'rgba(217, 155, 41, 0)');
  ctx.fillStyle = grad;
  traceRoundedSquare(ctx, 14, 192, 28);
  ctx.fill();

  // Continuous double rounded botanical frame
  ctx.strokeStyle = 'rgba(255, 245, 200, 0.72)';
  ctx.lineWidth = 3.2;
  traceRoundedSquare(ctx, 18, 192, 26);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(176, 114, 34, 0.48)';
  ctx.lineWidth = 2;
  traceRoundedSquare(ctx, 30, 192, 20);
  ctx.stroke();

  // Delicate intertwined vine curves meeting at center lotus emblem
  ctx.strokeStyle = 'rgba(255, 244, 196, 0.56)';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  for (let i = 0; i < 4; i += 1) {
    ctx.save();
    ctx.translate(96, 96);
    ctx.rotate((i * Math.PI) / 2);
    ctx.beginPath();
    ctx.moveTo(-64, -64);
    ctx.bezierCurveTo(-34, -56, -24, -18, 0, -14);
    ctx.bezierCurveTo(24, -18, 34, -56, 64, -64);
    ctx.stroke();
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(96, 96, 13, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 249, 220, 0.78)';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  texCache.lightDeck = finalizeTexture(c.canvas);
  return texCache.lightDeck;
}

/** Calm moonlit slate-ripple inlay decal for solidified Shadow Bridges. */
function getShadowDeckTexture(): THREE.CanvasTexture | null {
  if (texCache.shadowDeck) return texCache.shadowDeck;
  const c = makeBridgeCanvas(192);
  if (!c) return null;
  const { ctx } = c;
  ctx.clearRect(0, 0, 192, 192);

  const grad = ctx.createRadialGradient(96, 96, 10, 96, 96, 86);
  grad.addColorStop(0, 'rgba(182, 202, 255, 0.34)');
  grad.addColorStop(0.68, 'rgba(110, 136, 204, 0.14)');
  grad.addColorStop(1, 'rgba(30, 42, 77, 0)');
  ctx.fillStyle = grad;
  traceRoundedSquare(ctx, 14, 192, 28);
  ctx.fill();

  ctx.strokeStyle = 'rgba(190, 210, 255, 0.56)';
  ctx.lineWidth = 2.8;
  traceRoundedSquare(ctx, 18, 192, 26);
  ctx.stroke();

  // Concentric tranquil moon-water rings
  for (const r of [24, 42, 58]) {
    ctx.beginPath();
    ctx.arc(96, 96, r, 0, Math.PI * 2);
    ctx.strokeStyle = r === 24 ? 'rgba(216, 228, 255, 0.52)' : 'rgba(164, 186, 242, 0.28)';
    ctx.lineWidth = r === 24 ? 2.4 : 1.8;
    ctx.stroke();
  }

  texCache.shadowDeck = finalizeTexture(c.canvas);
  return texCache.shadowDeck;
}

/**
 * Airy hollow-centered botanical vine-filigree veil for dormant (virtual) Lightvine Bridges.
 * Replaces 1px WebGL dashed lines with smooth continuous curved vines & corner glow buds.
 */
function getVirtualLightVineTexture(): THREE.CanvasTexture | null {
  if (texCache.lightVeil) return texCache.lightVeil;
  const c = makeBridgeCanvas(256);
  if (!c) return null;
  const { ctx } = c;
  ctx.clearRect(0, 0, 256, 256);

  // Soft golden edge aura + burnished-amber outer contour legible on both Day sand and Night sky
  ctx.save();
  traceRoundedSquare(ctx, 15, 256, 36);
  ctx.strokeStyle = 'rgba(232, 166, 52, 0.32)';
  ctx.lineWidth = 24;
  ctx.stroke();

  traceRoundedSquare(ctx, 16, 256, 34);
  ctx.strokeStyle = 'rgba(182, 118, 30, 0.86)';
  ctx.lineWidth = 6.2;
  ctx.stroke();

  traceRoundedSquare(ctx, 16, 256, 34);
  ctx.strokeStyle = 'rgba(255, 234, 162, 0.92)';
  ctx.lineWidth = 2.6;
  ctx.stroke();
  ctx.restore();

  // Graceful curling corner vine tendrils reaching inward toward the hollow center
  ctx.lineCap = 'round';
  for (let i = 0; i < 4; i += 1) {
    ctx.save();
    ctx.translate(128, 128);
    ctx.rotate((i * Math.PI) / 2);

    // Warm corner bud glow
    const cornerGlow = ctx.createRadialGradient(-94, -94, 2, -94, -94, 36);
    cornerGlow.addColorStop(0, 'rgba(255, 236, 166, 0.82)');
    cornerGlow.addColorStop(1, 'rgba(246, 198, 103, 0)');
    ctx.fillStyle = cornerGlow;
    ctx.beginPath();
    ctx.arc(-94, -94, 36, 0, Math.PI * 2);
    ctx.fill();

    // Primary curling vine stem (amber shadow edge + golden highlight)
    ctx.strokeStyle = 'rgba(176, 112, 26, 0.82)';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(-102, -102);
    ctx.bezierCurveTo(-76, -98, -68, -68, -48, -50);
    ctx.bezierCurveTo(-38, -40, -47, -28, -58, -36);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 234, 162, 0.94)';
    ctx.lineWidth = 3.2;
    ctx.stroke();

    // Side vine runners tapering softly along the rim
    ctx.strokeStyle = 'rgba(196, 134, 38, 0.72)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-100, -84);
    ctx.quadraticCurveTo(-84, -44, -96, -14);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-84, -100);
    ctx.quadraticCurveTo(-44, -84, -14, -96);
    ctx.stroke();

    // Small bud leaf droplet
    ctx.fillStyle = 'rgba(255, 240, 184, 0.92)';
    ctx.beginPath();
    ctx.ellipse(-66, -66, 10, 5, Math.PI / 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // Delicate faint circular halo ring in the open center hinting where light blooms
  ctx.beginPath();
  ctx.arc(128, 128, 34, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(198, 138, 42, 0.44)';
  ctx.lineWidth = 2.8;
  ctx.stroke();

  texCache.lightVeil = finalizeTexture(c.canvas);
  return texCache.lightVeil;
}

/**
 * Ethereal hollow-centered ink-mist & twilight crescent veil for dissolved (virtual) Shadow Bridges.
 * Replaces 1px WebGL dashed lines with soft misty arcs and a sun-dispersed hollow core.
 */
function getVirtualShadowMistTexture(): THREE.CanvasTexture | null {
  if (texCache.shadowVeil) return texCache.shadowVeil;
  const c = makeBridgeCanvas(256);
  if (!c) return null;
  const { ctx } = c;
  ctx.clearRect(0, 0, 256, 256);

  // Soft indigo twilight frame halo + deep slate outer contour (hollow center)
  traceRoundedSquare(ctx, 16, 256, 36);
  ctx.strokeStyle = 'rgba(72, 96, 164, 0.34)';
  ctx.lineWidth = 24;
  ctx.stroke();

  traceRoundedSquare(ctx, 16, 256, 34);
  ctx.strokeStyle = 'rgba(46, 62, 118, 0.88)';
  ctx.lineWidth = 6.2;
  ctx.stroke();

  traceRoundedSquare(ctx, 16, 256, 34);
  ctx.strokeStyle = 'rgba(168, 192, 252, 0.84)';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Four curved ink-mist corner wisps retreating from the lit center
  ctx.lineCap = 'round';
  for (let i = 0; i < 4; i += 1) {
    ctx.save();
    ctx.translate(128, 128);
    ctx.rotate((i * Math.PI) / 2);

    const mistGlow = ctx.createRadialGradient(-92, -92, 4, -92, -92, 44);
    mistGlow.addColorStop(0, 'rgba(92, 118, 194, 0.62)');
    mistGlow.addColorStop(1, 'rgba(75, 92, 143, 0)');
    ctx.fillStyle = mistGlow;
    ctx.beginPath();
    ctx.arc(-92, -92, 44, 0, Math.PI * 2);
    ctx.fill();

    // Sweeping twilight crescent arc in each corner
    ctx.strokeStyle = 'rgba(54, 72, 134, 0.78)';
    ctx.lineWidth = 5.4;
    ctx.beginPath();
    ctx.arc(-78, -78, 30, 0.14, Math.PI * 0.46);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(188, 208, 255, 0.86)';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(122, 148, 222, 0.56)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(-84, -84, 44, 0.18, Math.PI * 0.4);
    ctx.stroke();

    ctx.restore();
  }

  // Subtle warm sun-repelled shimmer ring showing why the shadow bridge is currently dispersed
  const sunRing = ctx.createRadialGradient(128, 128, 24, 128, 128, 56);
  sunRing.addColorStop(0, 'rgba(255, 222, 138, 0)');
  sunRing.addColorStop(0.55, 'rgba(246, 194, 92, 0.34)');
  sunRing.addColorStop(1, 'rgba(255, 214, 118, 0)');
  ctx.fillStyle = sunRing;
  ctx.beginPath();
  ctx.arc(128, 128, 56, 0, Math.PI * 2);
  ctx.fill();

  texCache.shadowVeil = finalizeTexture(c.canvas);
  return texCache.shadowVeil;
}

export function BridgeTile({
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
  const veilMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const prevRealRef = useRef(isReal);
  const transitionRef = useRef<{ mode: 'none' | 'materialize' | 'dissolve'; startTime: number }>({
    mode: 'none',
    startTime: -1,
  });

  const deckTex = isLight ? getLightDeckTexture() : getShadowDeckTexture();
  const veilTex = isLight ? getVirtualLightVineTexture() : getVirtualShadowMistTexture();
  const brassMat = getSharedBrassMaterial('#C5A059');

  useEffect(() => {
    if (prevRealRef.current === isReal) return;
    prevRealRef.current = isReal;
    if (deterministicMode) {
      transitionRef.current = { mode: 'none', startTime: -1 };
      return;
    }
    transitionRef.current = { mode: isReal ? 'materialize' : 'dissolve', startTime: -1 };
    requestShadowUpdate(14);
  }, [isReal, deterministicMode]);

  useFrame(({ clock }) => {
    const now = clock.getElapsedTime();

    // Gentle living breath on the dormant ethereal filigree veil
    if (!isReal && veilMatRef.current) {
      const baseOp = isLight
        ? theme.isDark
          ? 0.92
          : 0.88
        : theme.isDark
          ? 0.88
          : 0.84;
      veilMatRef.current.opacity = deterministicMode
        ? baseOp
        : baseOp * (0.9 + Math.sin(now * 2.1 + x * 0.7 + z * 0.9) * 0.1);
    }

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

    if (tr.startTime < 0) {
      tr.startTime = now;
    }
    const elapsed = Math.max(0, now - tr.startTime);

    if (tr.mode === 'materialize') {
      const duration = 0.38;
      const p = Math.min(1, elapsed / duration);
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

  const slabColor = isLight ? theme.lightBridgeSlab : theme.shadowBridgeSlab;
  const emissiveColor = isLight ? theme.lightBridgeEmissive : theme.shadowBridgeEmissive;
  const emissiveInt = isLight ? theme.lightBridgeEmissiveInt : theme.shadowBridgeEmissiveInt;
  const frameColor = isLight ? theme.lightBridgeFrame : theme.shadowBridgeFrame;
  const rippleColor = isLight ? '#FFE49E' : '#8FA2DB';
  const bracketColor = isLight ? theme.lightBridgeFrame : theme.shadowBridgeFrame;
  const pillarColor = isReal ? frameColor : theme.isDark ? frameColor : theme.lightBridgeDash;

  return (
    <group position={[x, y, z]}>
      {/* Four sculpted tapered corner anchor bollards (consistent anchor across solid & dormant states) */}
      {CORNER_SLOTS.map((slot, idx) => (
        <group key={idx} position={[slot.x, 0, slot.z]}>
          <mesh
            geometry={BRIDGE_PILLAR_GEOM}
            position={[0, 0.44, 0]}
            castShadow={isReal}
            receiveShadow
            raycast={NOOP_RAYCAST}
          >
            <meshStandardMaterial
              color={isLight ? (isReal ? frameColor : pillarColor) : frameColor}
              roughness={0.58}
              metalness={isLight ? 0.34 : 0.24}
            />
          </mesh>
          <mesh
            geometry={BRIDGE_BASE_RING_GEOM}
            position={[0, 0.03, 0]}
            receiveShadow
            raycast={NOOP_RAYCAST}
          >
            <meshStandardMaterial color={frameColor} roughness={0.68} metalness={0.28} />
          </mesh>
          {/* Decorative top finial: glowing golden vine-bud (Lightvine) or carved twilight cap (Shadow) */}
          {isLight ? (
            <mesh
              geometry={VINE_BUD_GEOM}
              position={[0, isReal ? 0.995 : 0.935, 0]}
              raycast={NOOP_RAYCAST}
            >
              <meshStandardMaterial
                color={isReal ? '#FFE9A8' : '#E8BA62'}
                emissive={isReal ? '#F2A832' : '#B87A24'}
                emissiveIntensity={isReal ? 0.72 : 0.36}
                roughness={0.32}
                metalness={0.28}
              />
            </mesh>
          ) : (
            <mesh
              geometry={SHADOW_FINIAL_GEOM}
              position={[0, isReal ? 0.985 : 0.93, 0]}
              raycast={NOOP_RAYCAST}
            >
              <meshStandardMaterial
                color={isReal ? '#7C93D1' : '#53679E'}
                emissive={isReal ? '#38529E' : '#243461'}
                emissiveIntensity={isReal ? 0.42 : 0.25}
                roughness={0.44}
                metalness={0.32}
              />
            </mesh>
          )}
        </group>
      ))}

      {isReal ? (
        <group ref={solidDeckRef}>
          {/* Main softly beveled opaque solid bridge deck (top flat surface flush at y + 1.0) */}
          <mesh
            geometry={BRIDGE_DECK_GEOM}
            position={[0, 0.88, 0]}
            castShadow
            receiveShadow
            onClick={handleClick}
          >
            <meshStandardMaterial
              color={slabColor}
              emissive={emissiveColor}
              emissiveIntensity={emissiveInt}
              roughness={isLight ? 0.48 : 0.56}
              metalness={isLight ? 0.14 : 0.16}
            />
          </mesh>
          {/* Flush sculpted botanical vine / moon-ripple top deck relief */}
          {deckTex && (
            <mesh
              position={[0, 1.003, 0]}
              rotation={[-Math.PI / 2, 0, 0]}
              raycast={NOOP_RAYCAST}
              renderOrder={2}
            >
              <planeGeometry args={[0.82, 0.82]} />
              <meshBasicMaterial
                map={deckTex}
                transparent
                opacity={isLight ? 0.92 : 0.85}
                depthWrite={false}
              />
            </mesh>
          )}
          {/* Softly beveled under-trim collar */}
          <mesh
            geometry={BRIDGE_COLLAR_GEOM}
            position={[0, 0.745, 0]}
            raycast={NOOP_RAYCAST}
            material={isLight ? brassMat : undefined}
          >
            {!isLight && (
              <meshStandardMaterial color={frameColor} roughness={0.6} metalness={0.28} />
            )}
          </mesh>
        </group>
      ) : (
        <>
          {/* Sculpted 3D corner cradle brackets & inward tendrils (replaces dashed wireframes) */}
          {CORNER_SLOTS.map((slot, idx) => (
            <group key={idx} position={[slot.x, 0.895, slot.z]}>
              {/* Rounded corner bracket arm along X */}
              <mesh
                geometry={CORNER_ARM_X_GEOM}
                position={[-slot.sx * 0.13, 0, 0]}
                raycast={NOOP_RAYCAST}
              >
                <meshStandardMaterial
                  color={bracketColor}
                  emissive={emissiveColor}
                  emissiveIntensity={isLight ? 0.25 : 0.22}
                  roughness={0.46}
                  metalness={0.34}
                />
              </mesh>
              {/* Rounded corner bracket arm along Z */}
              <mesh
                geometry={CORNER_ARM_Z_GEOM}
                position={[0, 0, -slot.sz * 0.13]}
                raycast={NOOP_RAYCAST}
              >
                <meshStandardMaterial
                  color={bracketColor}
                  emissive={emissiveColor}
                  emissiveIntensity={isLight ? 0.25 : 0.22}
                  roughness={0.46}
                  metalness={0.34}
                />
              </mesh>
              {/* Inward dormant vine-leaf sprout (Lightvine) or moon-mist bead (Shadow) */}
              <mesh
                geometry={LEAF_TENDRIL_GEOM}
                position={[-slot.sx * 0.115, 0.012, -slot.sz * 0.115]}
                rotation={[0, slot.inwardRotY, 0]}
                scale={isLight ? [1.35, 0.42, 0.72] : [0.85, 0.48, 0.85]}
                raycast={NOOP_RAYCAST}
              >
                <meshStandardMaterial
                  color={isLight ? '#F8D47C' : '#8BA4E8'}
                  emissive={isLight ? '#E5A230' : '#4E6BC4'}
                  emissiveIntensity={0.62}
                  roughness={0.35}
                />
              </mesh>
            </group>
          ))}

          {/* Hollow-centered ethereal filigree veil (unmistakably open/unwalkable, zero dashed lines) */}
          {veilTex && (
            <mesh
              position={[0, 0.915, 0]}
              rotation={[-Math.PI / 2, 0, 0]}
              raycast={NOOP_RAYCAST}
              renderOrder={3}
            >
              <planeGeometry args={[0.88, 0.88]} />
              <meshBasicMaterial
                ref={veilMatRef}
                map={veilTex}
                transparent
                opacity={isLight ? 0.88 : 0.84}
                depthWrite={false}
                side={THREE.DoubleSide}
              />
            </mesh>
          )}

          {/* Soft contracting beveled ghost slab during real -> virtual dissolve */}
          <mesh
            ref={dissolveGhostRef}
            geometry={BRIDGE_GHOST_GEOM}
            visible={false}
            position={[0, 0.88, 0]}
            raycast={NOOP_RAYCAST}
            renderOrder={4}
          >
            <meshBasicMaterial
              ref={dissolveMatRef}
              color={slabColor}
              transparent
              opacity={0}
              depthWrite={false}
            />
          </mesh>
        </>
      )}

      {/* Expanding / contracting phase-transition halo ring */}
      <mesh
        ref={rippleMeshRef}
        visible={false}
        position={[0, 0.995, 0]}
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
