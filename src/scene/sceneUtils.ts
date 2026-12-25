import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import type { Coord3D, Dir, LevelDefinition } from '../core/types';
import { coordKey } from '../core/grid';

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

export function getBoardMetrics(gridSize: [number, number, number]): {
  center: THREE.Vector3;
  radius: number;
} {
  const [gx, gy, gz] = gridSize;
  const center = new THREE.Vector3((gx - 1) / 2, Math.max(0.5, gy * 0.42), (gz - 1) / 2);
  // Bounding radius includes subtle pedestal overhang and perimeter decorations
  const hx = gx / 2 + 0.85;
  const hy = gy / 2 + 0.9;
  const hz = gz / 2 + 0.85;
  const radius = Math.sqrt(hx * hx + hy * hy + hz * hz);
  return { center, radius };
}

export function computeAdaptiveZoom(
  gridSize: [number, number, number],
  width: number,
  height: number,
): number {
  const { radius } = getBoardMetrics(gridSize);
  const safeW = Math.max(240, width);
  const safeH = Math.max(240, height);
  const aspect = safeW / safeH;
  // Prioritize portrait iOS (390x844) narrow width so full diorama stays unclipped with comfortable HUD room
  const marginFactor = aspect < 0.72 ? 0.9 : 0.84;
  const minSide = Math.min(safeW, safeH);
  return (minSide * marginFactor) / (2 * radius);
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

let cachedSandTexture: THREE.CanvasTexture | null = null;

/**
 * Deterministic procedural raked karesansui (dry-garden) sand texture.
 * Uses pure math (no RNG) so deterministic screenshots remain pixel-identical.
 */
export function getSandTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedSandTexture) return cachedSandTexture;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Base white sand #E3DDD1
  ctx.fillStyle = '#E3DDD1';
  ctx.fillRect(0, 0, size, size);

  // Subtle horizontal rake grooves
  ctx.strokeStyle = 'rgba(181, 170, 152, 0.42)';
  ctx.lineWidth = 2;
  for (let y = 8; y < size; y += 12) {
    ctx.beginPath();
    for (let x = 0; x <= size; x += 8) {
      const wave = Math.sin((x / size) * Math.PI * 2) * 2.2;
      if (x === 0) ctx.moveTo(x, y + wave);
      else ctx.lineTo(x, y + wave);
    }
    ctx.stroke();
  }

  // Subtle concentric zen ripple rings near center
  ctx.strokeStyle = 'rgba(169, 157, 138, 0.32)';
  ctx.lineWidth = 1.6;
  for (let r = 24; r <= 96; r += 14) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  cachedSandTexture = texture;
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
