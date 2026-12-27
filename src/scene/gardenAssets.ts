import * as THREE from 'three';
import {
  buildPbrTriple,
  hash2D,
  hashInt,
  valueNoise2D,
  type PbrTextureSet,
} from './proceduralMaterials';

const gardenCache: {
  wood?: PbrTextureSet;
  sand?: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture };
  water?: THREE.CanvasTexture;
  pebbleBed?: THREE.CanvasTexture;
  pondDepthBed?: THREE.CanvasTexture;
} = {};

/** Shared unit hexagonal tapered basalt column geometry (1 draw call via InstancedMesh). */
export const SHARED_HEX_BASALT_GEOM = new THREE.CylinderGeometry(1, 0.76, 1, 6);

/** Shared unit faceted cloud-pad polyhedron for Japanese bonsai black pines & moss rocks. */
export const SHARED_CLOUD_PAD_GEOM = new THREE.SphereGeometry(1, 6, 4);

function makeCanvas(size: number) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  return ctx ? { canvas, ctx } : null;
}

/** 128x128 directional walnut/ebony lacquer wood grain PBR maps. */
export function getWoodTextureSet(): PbrTextureSet | null {
  if (gardenCache.wood) return gardenCache.wood;
  const set = buildPbrTriple(128, THREE.RepeatWrapping, (u, v, px, py) => {
    const warp = valueNoise2D(u * 0.5, v, 8, 251) * 0.35;
    const rings = Math.sin((v * 14 + warp * 4.5) * Math.PI * 2) * 0.5 + 0.5;
    const fiber = valueNoise2D(u * 0.25, v, 32, 263) - 0.5;
    const fine = hash2D(px >> 2, py, 277) - 0.5;
    const lum = 228 + rings * 22 + fiber * 16 + fine * 8;
    return [
      lum + 4,
      lum,
      lum - 5,
      128 + rings * 24 + fiber * 18,
      118 + (1 - rings) * 32 + fiber * 14,
    ];
  });
  if (set) gardenCache.wood = set;
  return set;
}

/**
 * Deterministic procedural raked karesansui (dry-garden) white sand albedo + bump pair.
 * Crisp parallel ridges + concentric center medallion ripples with real micro-relief.
 */
export function getSandTextureSet(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} | null {
  if (gardenCache.sand) return gardenCache.sand;
  const size = 512;
  const half = size / 2;
  const col = makeCanvas(size);
  const bmp = makeCanvas(size);
  if (!col || !bmp) return null;

  const { ctx } = col;
  const bCtx = bmp.ctx;

  // Crisp luminous dry-garden white sand base
  ctx.fillStyle = '#EAE4D8';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Subtle deterministic mineral sand speckles
  for (let i = 0; i < 1100; i += 1) {
    const px = hashInt(i * 3 + 1) * size;
    const py = hashInt(i * 3 + 2) * size;
    const tone = hashInt(i * 3 + 3);
    ctx.fillStyle =
      tone > 0.52 ? 'rgba(255, 252, 246, 0.44)' : 'rgba(156, 144, 126, 0.28)';
    ctx.fillRect(px, py, 1.4, 1.4);
    bCtx.fillStyle = tone > 0.52 ? 'rgba(215, 215, 215, 0.25)' : 'rgba(70, 70, 70, 0.25)';
    bCtx.fillRect(px, py, 1.4, 1.4);
  }

  // Sharper parallel raked sand ridges + recessed furrows
  const spacing = 12;
  for (let y = 6; y < size; y += spacing) {
    const strokeWave = (
      target: CanvasRenderingContext2D,
      dy: number,
      style: string,
      width: number,
    ) => {
      target.strokeStyle = style;
      target.lineWidth = width;
      target.beginPath();
      for (let x = 0; x <= size; x += 8) {
        const wave =
          Math.sin((x / size) * Math.PI * 2) * 2.8 +
          Math.sin((x / size) * Math.PI * 4 + y * 0.03) * 0.95;
        if (x === 0) target.moveTo(x, y + dy + wave);
        else target.lineTo(x, y + dy + wave);
      }
      target.stroke();
    };

    strokeWave(ctx, -1.7, 'rgba(255, 252, 246, 0.78)', 1.65);
    strokeWave(ctx, 1.2, 'rgba(152, 139, 120, 0.62)', 1.85);
    strokeWave(bCtx, -1.5, 'rgba(232, 232, 232, 0.78)', 2.1);
    strokeWave(bCtx, 1.4, 'rgba(42, 42, 42, 0.76)', 2.1);
  }

  // Blend central medallion softly before drawing crisp zen concentric stone ripples
  const centerGrad = ctx.createRadialGradient(half, half, 16, half, half, 152);
  centerGrad.addColorStop(0, 'rgba(234, 228, 216, 0.95)');
  centerGrad.addColorStop(0.76, 'rgba(234, 228, 216, 0.88)');
  centerGrad.addColorStop(1, 'rgba(234, 228, 216, 0)');
  ctx.fillStyle = centerGrad;
  ctx.beginPath();
  ctx.arc(half, half, 152, 0, Math.PI * 2);
  ctx.fill();

  const bGrad = bCtx.createRadialGradient(half, half, 16, half, half, 152);
  bGrad.addColorStop(0, 'rgba(128, 128, 128, 0.95)');
  bGrad.addColorStop(0.76, 'rgba(128, 128, 128, 0.85)');
  bGrad.addColorStop(1, 'rgba(128, 128, 128, 0)');
  bCtx.fillStyle = bGrad;
  bCtx.beginPath();
  bCtx.arc(half, half, 152, 0, Math.PI * 2);
  bCtx.fill();

  for (let r = 22; r <= 142; r += 11) {
    const fade = 1 - Math.max(0, (r - 104) / 46);
    ctx.strokeStyle = `rgba(255, 252, 247, ${(0.76 * fade).toFixed(3)})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(half, half, r - 1.4, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(148, 134, 114, ${(0.6 * fade).toFixed(3)})`;
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    ctx.arc(half, half, r + 1.15, 0, Math.PI * 2);
    ctx.stroke();

    bCtx.strokeStyle = `rgba(234, 234, 234, ${(0.78 * fade).toFixed(3)})`;
    bCtx.lineWidth = 1.9;
    bCtx.beginPath();
    bCtx.arc(half, half, r - 1.3, 0, Math.PI * 2);
    bCtx.stroke();

    bCtx.strokeStyle = `rgba(38, 38, 38, ${(0.76 * fade).toFixed(3)})`;
    bCtx.lineWidth = 1.9;
    bCtx.beginPath();
    bCtx.arc(half, half, r + 1.2, 0, Math.PI * 2);
    bCtx.stroke();
  }

  const map = new THREE.CanvasTexture(col.canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bmp.canvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.colorSpace = THREE.LinearSRGBColorSpace;
  bumpMap.needsUpdate = true;

  gardenCache.sand = { map, bumpMap };
  return gardenCache.sand;
}

/** Deterministic procedural celadon pond shimmer texture for subtle water wave highlights. */
export function getWaterTexture(): THREE.CanvasTexture | null {
  if (gardenCache.water) return gardenCache.water;
  const size = 128;
  const c = makeCanvas(size);
  if (!c) return null;
  const { ctx } = c;

  ctx.fillStyle = '#7BA7A3';
  ctx.fillRect(0, 0, size, size);

  for (let y = 6; y < size; y += 16) {
    ctx.strokeStyle = 'rgba(218, 242, 238, 0.34)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 4) {
      const wave =
        Math.sin((x / size) * Math.PI * 2 + y * 0.12) * 2.4 +
        Math.cos((x / size) * Math.PI * 4) * 1.05;
      if (x === 0) ctx.moveTo(x, y + wave);
      else ctx.lineTo(x, y + wave);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(72, 118, 116, 0.24)';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 4) {
      const wave = Math.sin((x / size) * Math.PI * 2 + y * 0.12 + 0.9) * 2.1;
      if (x === 0) ctx.moveTo(x, y + 5 + wave);
      else ctx.lineTo(x, y + 5 + wave);
    }
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(c.canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  gardenCache.water = texture;
  return texture;
}

/** 128x128 deterministic dark-teal submerged river pebble bed texture for perimeter moats. */
export function getPebbleBedTexture(): THREE.CanvasTexture | null {
  if (gardenCache.pebbleBed) return gardenCache.pebbleBed;
  const c = makeCanvas(128);
  if (!c) return null;
  const { ctx } = c;
  ctx.fillStyle = '#244547';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 64; i += 1) {
    const px = hashInt(i * 5 + 311) * 128;
    const py = hashInt(i * 5 + 313) * 128;
    const rx = 4 + hashInt(i * 5 + 317) * 7;
    const ry = 3 + hashInt(i * 5 + 331) * 5;
    const rot = hashInt(i * 5 + 337) * Math.PI;
    const shade = Math.round(52 + hashInt(i * 5 + 347) * 44);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rot);
    ctx.fillStyle = `rgb(${shade - 10}, ${shade + 12}, ${shade + 14})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(205, 238, 235, 0.16)';
    ctx.beginPath();
    ctx.ellipse(-rx * 0.25, -ry * 0.25, rx * 0.45, ry * 0.35, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c.canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  gardenCache.pebbleBed = tex;
  return tex;
}

/**
 * 128x128 center-deep teal -> shallow celadon shore depth-gradient pond bed texture
 * with deterministic submerged river pebbles (used for sculptural celadon garden pools).
 */
export function getPondDepthBedTexture(): THREE.CanvasTexture | null {
  if (gardenCache.pondDepthBed) return gardenCache.pondDepthBed;
  const c = makeCanvas(128);
  if (!c) return null;
  const { ctx } = c;

  // Radial depth gradient: deep teal center fading into luminous shallow celadon shore
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 72);
  grad.addColorStop(0, '#1B494E');
  grad.addColorStop(0.52, '#356E70');
  grad.addColorStop(0.84, '#6CA49F');
  grad.addColorStop(1, '#9CC6BE');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  // Subtle dark inner curb contact shadow right along stone basin walls
  ctx.strokeStyle = 'rgba(18, 42, 46, 0.45)';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 122, 122);

  // Deterministic submerged river pebbles (crisper near shallow shore, softer near deep center)
  for (let i = 0; i < 42; i += 1) {
    const px = 10 + hashInt(i * 5 + 601) * 108;
    const py = 10 + hashInt(i * 5 + 607) * 108;
    const distNorm = Math.min(1, Math.hypot(px - 64, py - 64) / 60);
    const rx = 3.2 + hashInt(i * 5 + 613) * 5.2;
    const ry = 2.4 + hashInt(i * 5 + 617) * 3.8;
    const rot = hashInt(i * 5 + 619) * Math.PI;
    const shade = Math.round(58 + distNorm * 65 + hashInt(i * 5 + 631) * 30);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rot);
    ctx.fillStyle = `rgba(${shade - 14}, ${shade + 12}, ${shade + 14}, ${(0.42 + distNorm * 0.35).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(220, 246, 242, ${(0.12 + distNorm * 0.16).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(-rx * 0.22, -ry * 0.22, rx * 0.42, ry * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c.canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  gardenCache.pondDepthBed = tex;
  return tex;
}
