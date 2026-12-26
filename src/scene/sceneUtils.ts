import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import type { BeamSegment, Coord3D, Dir, LevelDefinition } from '../core/types';
import { BEAM_DIR_VECTORS, coordKey } from '../core/grid';
import { hashInt } from './proceduralMaterials';

/**
 * Explicit no-op raycast handler for non-interactive visuals
 * (beams, virtual bridges, lit floor decals, player avatar, perimeter decorations).
 */
export const NOOP_RAYCAST = () => null;

/**
 * Tracks touch/mouse pointer gestures on the 3D canvas container to cleanly
 * separate single-finger taps (< 8px) from orbit drags (>= 8px) and pinch-zoom.
 */
class PointerGestureTracker {
  private activePointers = new Map<number, { x: number; y: number }>();
  private downPos: { x: number; y: number } | null = null;
  private maxDragDist = 0;
  private maxPointers = 0;
  private lastReleaseWasCleanTap = true;

  handlePointerDown = (e: PointerEvent) => {
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size === 1) {
      this.downPos = { x: e.clientX, y: e.clientY };
      this.maxDragDist = 0;
      this.maxPointers = 1;
      this.lastReleaseWasCleanTap = true;
    } else {
      this.maxPointers = Math.max(this.maxPointers, this.activePointers.size);
      this.lastReleaseWasCleanTap = false;
    }
  };

  handlePointerMove = (e: PointerEvent) => {
    if (!this.activePointers.has(e.pointerId)) return;
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size > 1) {
      this.maxPointers = Math.max(this.maxPointers, this.activePointers.size);
      this.lastReleaseWasCleanTap = false;
      return;
    }
    if (this.downPos) {
      const dist = Math.hypot(e.clientX - this.downPos.x, e.clientY - this.downPos.y);
      if (dist > this.maxDragDist) {
        this.maxDragDist = dist;
      }
      if (this.maxDragDist >= 8) {
        this.lastReleaseWasCleanTap = false;
      }
    }
  };

  handlePointerUp = (e: PointerEvent) => {
    if (this.downPos && this.activePointers.size === 1) {
      const dist = Math.hypot(e.clientX - this.downPos.x, e.clientY - this.downPos.y);
      const totalDist = Math.max(this.maxDragDist, dist);
      this.lastReleaseWasCleanTap = this.maxPointers === 1 && totalDist < 8;
    } else if (this.maxPointers > 1) {
      this.lastReleaseWasCleanTap = false;
    }
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size === 0) {
      this.downPos = null;
    }
  };

  handlePointerCancel = (e: PointerEvent) => {
    this.activePointers.delete(e.pointerId);
    this.lastReleaseWasCleanTap = false;
    if (this.activePointers.size === 0) {
      this.downPos = null;
    }
  };

  isCleanTap(event: ThreeEvent<MouseEvent>): boolean {
    return event.delta < 8 && this.lastReleaseWasCleanTap;
  }

  getActivePointerCount(): number {
    return this.activePointers.size;
  }
}

export const pointerGesture = new PointerGestureTracker();

export function dirToRotationY(dir: Dir): number {
  switch (dir) {
    case 'E':
      return 0;
    case 'S':
      return -Math.PI / 2;
    case 'W':
      return Math.PI;
    case 'N':
      return Math.PI / 2;
  }
}

const ISO_POLAR_COS = 1 / Math.sqrt(3);
const ISO_POLAR_SIN = Math.sqrt(2 / 3);

export function getBoardMetrics(gridSize: [number, number, number]): {
  center: THREE.Vector3;
  radius: number;
  maxHorizHalf: number;
  maxVertHalf: number;
} {
  const [gx, gy, gz] = gridSize;
  const center = new THREE.Vector3((gx - 1) / 2, Math.max(0.5, gy * 0.42), (gz - 1) / 2);
  // Horizontal half-extents match the outer basalt bezel (gx + 1.15, gz + 1.15) with small margin
  const hx = gx / 2 + 0.6;
  const hy = gy / 2 + 0.65;
  const hz = gz / 2 + 0.6;
  // Worst-case projected half-width across any 360-degree azimuth rotation (camera right has Y=0)
  const maxHorizHalf = Math.hypot(hx, hz);
  // Worst-case projected half-height at isometric elevation across any azimuth
  const maxVertHalf = ISO_POLAR_COS * maxHorizHalf + ISO_POLAR_SIN * hy;
  const radius = Math.sqrt(hx * hx + hy * hy + hz * hz);
  return { center, radius, maxHorizHalf, maxVertHalf };
}

export function computeAdaptiveZoom(
  gridSize: [number, number, number],
  width: number,
  height: number,
): number {
  const { maxHorizHalf, maxVertHalf } = getBoardMetrics(gridSize);
  const safeW = Math.max(240, width);
  const safeH = Math.max(240, height);
  const isPortrait = safeW < safeH;

  // In narrow portrait viewports (e.g. 390x844), fill ~87-89% width across 360deg rotation
  // while reserving top HUD + bottom thumb-bar safe vertical clearance
  const horizFill = isPortrait ? 0.89 : 0.84;
  const usableVert = isPortrait
    ? Math.min(safeH * 0.72, Math.max(180, safeH - 220))
    : Math.min(safeH * 0.78, Math.max(180, safeH - 160));

  const zoomByWidth = (safeW * horizFill) / (2 * maxHorizHalf);
  const zoomByHeight = usableVert / (2 * maxVertHalf);
  return Math.min(zoomByWidth, zoomByHeight);
}

export function isStairAt(level: LevelDefinition, pos: Coord3D): boolean {
  const key = coordKey(pos);
  for (const tile of level.tiles) {
    if (tile.type === 'stair' && coordKey(tile.pos) === key) {
      return true;
    }
  }
  return false;
}

export function getPlayerFootY(level: LevelDefinition, pos: Coord3D): number {
  return isStairAt(level, pos) ? pos[1] + 0.5 : pos[1];
}

/**
 * Shared cubic ease-out curve for LightLift vertical motion and carried entities
 * so player feet and inkstone blocks stay locked to the rising/lowering dais.
 */
export function easeLift(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

let cachedSandTexture: THREE.CanvasTexture | null = null;
let cachedWaterTexture: THREE.CanvasTexture | null = null;

/**
 * Deterministic procedural raked karesansui (dry-garden) sand texture.
 * Uses pure math (no Math.random) so deterministic screenshots remain pixel-identical.
 */
export function getSandTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedSandTexture) return cachedSandTexture;

  const size = 512;
  const half = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Base white sand #E3DDD1
  ctx.fillStyle = '#E3DDD1';
  ctx.fillRect(0, 0, size, size);

  // Subtle deterministic mineral speckles for tactile dry-garden sand grain
  for (let i = 0; i < 900; i += 1) {
    const px = hashInt(i * 3 + 1) * size;
    const py = hashInt(i * 3 + 2) * size;
    const tone = hashInt(i * 3 + 3);
    ctx.fillStyle =
      tone > 0.5 ? 'rgba(247, 243, 234, 0.38)' : 'rgba(166, 155, 138, 0.24)';
    ctx.fillRect(px, py, 1.5, 1.5);
  }

  // Fine parallel raked sand grooves with paired ridge highlight & groove shadow
  const spacing = 14;
  for (let y = 7; y < size; y += spacing) {
    // Soft sun-catching ridge highlight
    ctx.strokeStyle = 'rgba(246, 242, 234, 0.52)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 8) {
      const wave =
        Math.sin((x / size) * Math.PI * 2) * 3.0 +
        Math.sin((x / size) * Math.PI * 4 + y * 0.03) * 1.1;
      if (x === 0) ctx.moveTo(x, y - 2 + wave);
      else ctx.lineTo(x, y - 2 + wave);
    }
    ctx.stroke();

    // Recessed rake furrow shadow
    ctx.strokeStyle = 'rgba(173, 161, 142, 0.48)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 8) {
      const wave =
        Math.sin((x / size) * Math.PI * 2) * 3.0 +
        Math.sin((x / size) * Math.PI * 4 + y * 0.03) * 1.1;
      if (x === 0) ctx.moveTo(x, y + 1.2 + wave);
      else ctx.lineTo(x, y + 1.2 + wave);
    }
    ctx.stroke();
  }

  // Softly blend center medallion before drawing zen concentric stone ripples
  const centerGrad = ctx.createRadialGradient(half, half, 18, half, half, 152);
  centerGrad.addColorStop(0, 'rgba(227, 221, 209, 0.92)');
  centerGrad.addColorStop(0.76, 'rgba(227, 221, 209, 0.84)');
  centerGrad.addColorStop(1, 'rgba(227, 221, 209, 0)');
  ctx.fillStyle = centerGrad;
  ctx.beginPath();
  ctx.arc(half, half, 152, 0, Math.PI * 2);
  ctx.fill();

  // Layered concentric zen ripples with paired highlight/shadow rings
  for (let r = 24; r <= 142; r += 13) {
    const fade = 1 - Math.max(0, (r - 104) / 48);
    ctx.strokeStyle = `rgba(247, 243, 235, ${(0.5 * fade).toFixed(3)})`;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.arc(half, half, r - 1.5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(165, 152, 132, ${(0.44 * fade).toFixed(3)})`;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(half, half, r + 1.2, 0, Math.PI * 2);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  cachedSandTexture = texture;
  return texture;
}

/**
 * Deterministic procedural celadon pond shimmer texture for subtle water wave highlights.
 */
export function getWaterTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedWaterTexture) return cachedWaterTexture;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#7BA7A3';
  ctx.fillRect(0, 0, size, size);

  // Soft layered celadon ripple sheen bands (strictly seamless & deterministic)
  for (let y = 6; y < size; y += 16) {
    ctx.strokeStyle = 'rgba(196, 228, 224, 0.28)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 4) {
      const wave =
        Math.sin((x / size) * Math.PI * 2 + y * 0.12) * 2.5 +
        Math.cos((x / size) * Math.PI * 4) * 1.1;
      if (x === 0) ctx.moveTo(x, y + wave);
      else ctx.lineTo(x, y + wave);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(84, 128, 124, 0.22)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 4) {
      const wave = Math.sin((x / size) * Math.PI * 2 + y * 0.12 + 0.9) * 2.2;
      if (x === 0) ctx.moveTo(x, y + 5 + wave);
      else ctx.lineTo(x, y + 5 + wave);
    }
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  cachedWaterTexture = texture;
  return texture;
}

/**
 * Builds an edge-only LineSegments geometry for a unit tile frame with computed line distances
 * so THREE.LineDashedMaterial renders crisp dashes.
 */
export function createDashedBridgeGeometry(
  width = 0.92,
  height = 0.24,
  depth = 0.92,
): THREE.BufferGeometry {
  const hw = width / 2;
  const hh = height / 2;
  const hd = depth / 2;

  const pts: number[] = [];
  const addEdge = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
    pts.push(x1, y1, z1, x2, y2, z2);
  };

  // Top rectangle
  addEdge(-hw, hh, -hd, hw, hh, -hd);
  addEdge(hw, hh, -hd, hw, hh, hd);
  addEdge(hw, hh, hd, -hw, hh, hd);
  addEdge(-hw, hh, hd, -hw, hh, -hd);

  // Bottom rectangle
  addEdge(-hw, -hh, -hd, hw, -hh, -hd);
  addEdge(hw, -hh, -hd, hw, -hh, hd);
  addEdge(hw, -hh, hd, -hw, -hh, hd);
  addEdge(-hw, -hh, hd, -hw, -hh, -hd);

  // Vertical corners
  addEdge(-hw, -hh, -hd, -hw, hh, -hd);
  addEdge(hw, -hh, -hd, hw, hh, -hd);
  addEdge(hw, -hh, hd, hw, hh, hd);
  addEdge(-hw, -hh, hd, -hw, hh, hd);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));

  // Manually compute line distances for LineSegments (pairs of vertices)
  const distances = new Float32Array(pts.length / 3);
  for (let i = 0; i < pts.length; i += 6) {
    const dx = pts[i + 3]! - pts[i]!;
    const dy = pts[i + 4]! - pts[i + 1]!;
    const dz = pts[i + 5]! - pts[i + 2]!;
    const len = Math.hypot(dx, dy, dz);
    const vIdx = i / 3;
    distances[vIdx] = 0;
    distances[vIdx + 1] = len;
  }
  geom.setAttribute('lineDistance', new THREE.BufferAttribute(distances, 1));
  return geom;
}

export interface ComputedBeamVisual {
  key: string;
  start: THREE.Vector3;
  end: THREE.Vector3;
  midpoint: [number, number, number];
  length: number;
  quaternion: THREE.Quaternion;
  endPoint: [number, number, number];
  showEndGlow: boolean;
  isPrismHit: boolean;
}

const BEAM_UP = new THREE.Vector3(0, 1, 0);

export function computeBeamVisuals(beams: BeamSegment[]): ComputedBeamVisual[] {
  const result: ComputedBeamVisual[] = [];
  beams.forEach((seg, idx) => {
    if (seg.cells.length === 0) return;
    const [dx, dy, dz] = BEAM_DIR_VECTORS[seg.dir];
    const isVert = dy !== 0;
    const start = new THREE.Vector3(
      seg.from[0] + dx * 0.12,
      seg.from[1] + 0.5 + dy * (isVert ? 0.14 : 0),
      seg.from[2] + dz * 0.12,
    );
    const end = new THREE.Vector3(seg.to[0], seg.to[1] + 0.5, seg.to[2]);
    if (seg.terminatedBy === 'bounds') {
      end.x += dx * 0.5;
      end.y += dy * 0.5;
      end.z += dz * 0.5;
    } else if (seg.terminatedBy === 'block') {
      end.x -= dx * 0.48;
      end.y -= dy * 0.5;
      end.z -= dz * 0.48;
    }
    const diff = new THREE.Vector3().subVectors(end, start);
    const length = diff.length();
    if (length < 0.01) return;
    const quaternion = new THREE.Quaternion().setFromUnitVectors(BEAM_UP, diff.clone().normalize());
    const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    result.push({
      key: `${idx}-${seg.from.join(',')}-${seg.to.join(',')}-${seg.dir}`,
      start,
      end,
      midpoint: [mid.x, mid.y, mid.z],
      length,
      quaternion,
      endPoint: [end.x, end.y, end.z],
      showEndGlow:
        seg.terminatedBy === 'prism' ||
        seg.terminatedBy === 'splitter' ||
        seg.terminatedBy === 'verticalPrism' ||
        seg.terminatedBy === 'block',
      isPrismHit:
        seg.terminatedBy === 'prism' ||
        seg.terminatedBy === 'splitter' ||
        seg.terminatedBy === 'verticalPrism',
    });
  });
  return result;
}
