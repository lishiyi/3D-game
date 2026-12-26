import * as THREE from 'three';
import type { Coord3D } from '../core/types';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const cache: {
  gypsum?: PbrTextureSet;
  terracotta?: PbrTextureSet;
  inkstone?: PbrTextureSet;
  brass?: PbrTextureSet;
  contactShadow?: THREE.CanvasTexture;
  opticalFlare?: THREE.CanvasTexture;
  brassMat?: Record<string, THREE.MeshStandardMaterial>;
} = {};

export function hashInt(n: number): number {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export function hash2D(x: number, y: number, seed: number): number {
  return hashInt(Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041));
}

export function hash3D(x: number, y: number, z: number, seed: number): number {
  return hashInt(
    Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647) + Math.imul(seed, 1274126177),
  );
}

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function valueNoise2D(u: number, v: number, freq: number, seed: number): number {
  const gx = u * freq;
  const gy = v * freq;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % freq) + freq) % freq;
  const x1 = (x0 + 1) % freq;
  const y0 = ((iy % freq) + freq) % freq;
  const y1 = (y0 + 1) % freq;
  const a = hash2D(x0, y0, seed);
  const b = hash2D(x1, y0, seed);
  const c = hash2D(x0, y1, seed);
  const d = hash2D(x1, y1, seed);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

const clampByte = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));

function makeCanvas(size: number) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  return ctx ? { canvas, ctx } : null;
}

function toTex(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  wrap: THREE.Wrapping = THREE.ClampToEdgeWrapping,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildPbrTriple(
  size: number,
  wrap: THREE.Wrapping,
  fn: (u: number, v: number, px: number, py: number) => [number, number, number, number, number],
): PbrTextureSet | null {
  const m = makeCanvas(size);
  const b = makeCanvas(size);
  const r = makeCanvas(size);
  if (!m || !b || !r) return null;
  const mImg = m.ctx.createImageData(size, size);
  const bImg = b.ctx.createImageData(size, size);
  const rImg = r.ctx.createImageData(size, size);
  for (let py = 0; py < size; py += 1) {
    const v = (py + 0.5) / size;
    for (let px = 0; px < size; px += 1) {
      const [cr, cg, cb, bv, rv] = fn((px + 0.5) / size, v, px, py);
      const i = (py * size + px) * 4;
      mImg.data[i] = clampByte(cr);
      mImg.data[i + 1] = clampByte(cg);
      mImg.data[i + 2] = clampByte(cb);
      mImg.data[i + 3] = 255;
      const bByte = clampByte(bv);
      const rByte = clampByte(rv);
      bImg.data[i] = bImg.data[i + 1] = bImg.data[i + 2] = bByte;
      bImg.data[i + 3] = 255;
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rByte;
      rImg.data[i + 3] = 255;
    }
  }
  m.ctx.putImageData(mImg, 0, 0);
  b.ctx.putImageData(bImg, 0, 0);
  r.ctx.putImageData(rImg, 0, 0);
  return {
    map: toTex(m.canvas, true, wrap),
    bumpMap: toTex(b.canvas, false, wrap),
    roughnessMap: toTex(r.canvas, false, wrap),
  };
}

/** 256x256 gypsum micro-grain + 8.5% baked perimeter edge AO. */
export function getGypsumTextureSet(): PbrTextureSet | null {
  if (cache.gypsum) return cache.gypsum;
  const set = buildPbrTriple(256, THREE.ClampToEdgeWrapping, (u, v, px, py) => {
    const edge = Math.min(u, 1 - u, v, 1 - v);
    const corner = Math.hypot(Math.max(0, 0.09 - Math.min(u, 1 - u)), Math.max(0, 0.09 - Math.min(v, 1 - v)));
    const ao = (0.85 + 0.15 * smoothstep(0, 0.085, edge)) * (1 - 0.07 * smoothstep(0, 0.09, corner));
    const c = valueNoise2D(u, v, 16, 11) - 0.5;
    const f = valueNoise2D(u, v, 64, 23) - 0.5;
    const g = hash2D(px, py, 37) - 0.5;
    const lum = (249 + c * 7 + f * 5 + g * 4 + Math.sin(u * 40 + c * 2.5) * 1.5 * (valueNoise2D(u, v, 8, 53) - 0.5)) * ao;
    return [lum + g * 1.4, lum, lum - g * 1.1, 132 + c * 26 + f * 22 + g * 12 - (1 - ao) * 58, 216 + (1 - ao) * 26 + f * 18 + g * 10];
  });
  if (set) cache.gypsum = set;
  return set;
}

/** 256x256 terracotta clay grain for stairs. */
export function getTerracottaTextureSet(): PbrTextureSet | null {
  if (cache.terracotta) return cache.terracotta;
  const set = buildPbrTriple(256, THREE.ClampToEdgeWrapping, (u, v, px, py) => {
    const ao = 0.88 + 0.12 * smoothstep(0, 0.075, Math.min(u, 1 - u, v, 1 - v));
    const clay = valueNoise2D(u, v, 20, 71) - 0.5;
    const grit = valueNoise2D(u, v, 64, 83) - 0.5;
    const sp = hash2D(px, py, 97);
    const mineral = sp > 0.96 ? 14 : sp < 0.04 ? -16 : (sp - 0.5) * 7;
    const base = (247 + clay * 11 + grit * 7 + mineral) * ao;
    return [base + 3, base - 1, base - 4, 128 + clay * 30 + grit * 28 + mineral * 1.4 - (1 - ao) * 42, 204 + clay * 18 + grit * 14 + (1 - ao) * 24];
  });
  if (set) cache.terracotta = set;
  return set;
}

/** 256x256 matte inkstone with carved veins & subtle luminous chamfered edge rim. */
export function getInkstoneTextureSet(): PbrTextureSet | null {
  if (cache.inkstone) return cache.inkstone;
  const set = buildPbrTriple(256, THREE.ClampToEdgeWrapping, (u, v, px, py) => {
    const edge = Math.min(u, 1 - u, v, 1 - v);
    const bevel = smoothstep(0.015, 0.042, edge) * (1 - smoothstep(0.048, 0.09, edge));
    const rim = 0.86 + 0.14 * smoothstep(0, 0.025, edge);
    const vein = Math.sin((u * 3.5 + v * 2.2) * Math.PI + valueNoise2D(u, v, 12, 109) * 3.2);
    const st = valueNoise2D(u, v, 32, 127) - 0.5;
    const gr = hash2D(px, py, 139) - 0.5;
    const base = (224 + st * 14 + gr * 8 + vein * 5 + bevel * 28) * rim;
    return [base - 2, base, base + 4, 128 + st * 24 + gr * 14 + bevel * 22, 212 - bevel * 64 + st * 16 + gr * 8];
  });
  if (set) cache.inkstone = set;
  return set;
}

/** 256x256 directional brushed brass PBR maps. */
export function getBrassTextureSet(): PbrTextureSet | null {
  if (cache.brass) return cache.brass;
  const set = buildPbrTriple(256, THREE.RepeatWrapping, (u, v, px, py) => {
    const streak = valueNoise2D(u * 0.25, v, 48, 151) - 0.5;
    const fine = hash2D(px >> 2, py, 163) - 0.5;
    const sheen = valueNoise2D(u, v, 12, 179) - 0.5;
    const lum = 244 + streak * 16 + fine * 10 + sheen * 8;
    return [lum + 4, lum + 1, lum - 6, 128 + streak * 24 + fine * 20, 104 + streak * 24 + fine * 16 + sheen * 14];
  });
  if (set) cache.brass = set;
  return set;
}

/** Shared cached brushed-brass MeshStandardMaterial avoiding duplicate materials across entities. */
export function getSharedBrassMaterial(hex = '#C5A059'): THREE.MeshStandardMaterial {
  cache.brassMat ??= {};
  if (cache.brassMat[hex]) return cache.brassMat[hex]!;
  const tex = getBrassTextureSet();
  const mat = new THREE.MeshStandardMaterial({
    color: hex,
    map: tex?.map ?? null,
    bumpMap: tex?.bumpMap ?? null,
    bumpScale: 0.008,
    roughnessMap: tex?.roughnessMap ?? null,
    roughness: 0.82,
    metalness: 0.44,
    emissive: '#3A280E',
    emissiveIntensity: 0.08,
  });
  cache.brassMat[hex] = mat;
  return mat;
}

/** 128x128 soft radial ambient occlusion contact shadow texture. */
export function getContactShadowTexture(): THREE.CanvasTexture | null {
  if (cache.contactShadow) return cache.contactShadow;
  const c = makeCanvas(128);
  if (!c) return null;
  const g = c.ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.36, 'rgba(255,255,255,0.62)');
  g.addColorStop(0.68, 'rgba(255,255,255,0.20)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.ctx.fillStyle = g;
  c.ctx.fillRect(0, 0, 128, 128);
  cache.contactShadow = toTex(c.canvas, true);
  return cache.contactShadow;
}

/** 128x128 procedural optical refraction cross-starburst + soft glow texture. */
export function getOpticalFlareTexture(): THREE.CanvasTexture | null {
  if (cache.opticalFlare) return cache.opticalFlare;
  const c = makeCanvas(128);
  if (!c) return null;
  const img = c.ctx.createImageData(128, 128);
  for (let py = 0; py < 128; py += 1) {
    const dy = (py - 63.5) / 64;
    for (let px = 0; px < 128; px += 1) {
      const dx = (px - 63.5) / 64;
      const r = Math.hypot(dx, dy);
      const d1 = (dx + dy) * 0.7071;
      const d2 = (dx - dy) * 0.7071;
      const val =
        (Math.exp(-r * r * 14) +
          Math.exp(-r * r * 3.8) * 0.45 +
          (Math.exp(-Math.abs(dy) * 26) * Math.exp(-Math.abs(dx) * 2.4) +
            Math.exp(-Math.abs(dx) * 26) * Math.exp(-Math.abs(dy) * 2.4)) *
            0.85 +
          (Math.exp(-Math.abs(d1) * 32) * Math.exp(-Math.abs(d2) * 3.6) +
            Math.exp(-Math.abs(d2) * 32) * Math.exp(-Math.abs(d1) * 3.6)) *
            0.34) *
        (1 - smoothstep(0.72, 1, r));
      const i = (py * 128 + px) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = clampByte(val * 255);
    }
  }
  c.ctx.putImageData(img, 0, 0);
  cache.opticalFlare = toTex(c.canvas, true);
  return cache.opticalFlare;
}

const tempColor = new THREE.Color();

/** Deterministic +-2.5% per-tile lightness & warmth micro-tint compatible with all themes. */
export function getMicroTintedColor(baseHex: string, pos: Coord3D, strength = 0.025): string {
  const [x, y, z] = pos;
  const mul = 1 + (hash3D(x, y, z, 211) * 2 - 1) * strength;
  const warm = (hash3D(x, y, z, 229) * 2 - 1) * (strength * 0.65);
  tempColor.set(baseHex);
  tempColor.r = THREE.MathUtils.clamp(tempColor.r * (mul + warm), 0, 1);
  tempColor.g = THREE.MathUtils.clamp(tempColor.g * mul, 0, 1);
  tempColor.b = THREE.MathUtils.clamp(tempColor.b * (mul - warm), 0, 1);
  return `#${tempColor.getHexString()}`;
}

export const SHARED_UNIT_PLANE_GEOM = new THREE.PlaneGeometry(1, 1);
