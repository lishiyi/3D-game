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
  brass?: PbrTextureSet;
  wood?: PbrTextureSet;
  pebbleBed?: THREE.CanvasTexture;
  brassDial?: THREE.CanvasTexture;
  contactShadow?: THREE.CanvasTexture;
  opticalFlare?: THREE.CanvasTexture;
  brassMat?: Record<string, THREE.MeshStandardMaterial>;
  fresnelCrystal?: Record<'prism' | 'splitter' | 'verticalPrism', THREE.ShaderMaterial>;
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

export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export function valueNoise2D(u: number, v: number, freq: number, seed: number): number {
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

export function buildPbrTriple(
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

/** Shared unit hexagonal tapered basalt column geometry (1 draw call via InstancedMesh). */
export const SHARED_HEX_BASALT_GEOM = new THREE.CylinderGeometry(1, 0.82, 1, 6);

/** Shared unit faceted cloud-pad polyhedron for Japanese bonsai black pines & moss rocks. */
export const SHARED_CLOUD_PAD_GEOM = new THREE.SphereGeometry(1, 6, 4);

/** 128x128 directional walnut/ebony lacquer wood grain PBR maps. */
export function getWoodTextureSet(): PbrTextureSet | null {
  if (cache.wood) return cache.wood;
  const set = buildPbrTriple(128, THREE.RepeatWrapping, (u, v, px, py) => {
    const warp = valueNoise2D(u * 0.5, v, 8, 251) * 0.35;
    const rings = Math.sin((v * 14 + warp * 4.5) * Math.PI * 2) * 0.5 + 0.5;
    const fiber = valueNoise2D(u * 0.25, v, 32, 263) - 0.5;
    const fine = hash2D(px >> 2, py, 277) - 0.5;
    const lum = 228 + rings * 22 + fiber * 16 + fine * 8;
    return [lum + 4, lum, lum - 5, 128 + rings * 24 + fiber * 18, 122 + (1 - rings) * 32 + fiber * 14];
  });
  if (set) cache.wood = set;
  return set;
}

/** 128x128 deterministic dark-teal submerged river pebble bed texture for dual-layer ponds. */
export function getPebbleBedTexture(): THREE.CanvasTexture | null {
  if (cache.pebbleBed) return cache.pebbleBed;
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
  const tex = toTex(c.canvas, true, THREE.RepeatWrapping);
  tex.repeat.set(2, 2);
  cache.pebbleBed = tex;
  return tex;
}

/** 128x128 precision brass compass/graduation dial ring texture for prism & splitter bases. */
export function getBrassDialTexture(): THREE.CanvasTexture | null {
  if (cache.brassDial) return cache.brassDial;
  const c = makeCanvas(128);
  if (!c) return null;
  const { ctx } = c;
  ctx.clearRect(0, 0, 128, 128);
  ctx.translate(64, 64);
  ctx.strokeStyle = 'rgba(255, 232, 168, 0.72)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(84, 58, 22, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, 48, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 36; i += 1) {
    const a = (i / 36) * Math.PI * 2;
    const major = i % 9 === 0;
    const mid = i % 3 === 0;
    const r0 = major ? 44 : mid ? 48 : 51;
    const r1 = 56;
    ctx.strokeStyle = major ? 'rgba(255, 240, 190, 0.92)' : 'rgba(92, 64, 24, 0.72)';
    ctx.lineWidth = major ? 2.4 : 1.3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    ctx.stroke();
  }
  cache.brassDial = toTex(c.canvas, true);
  return cache.brassDial;
}

const FRESNEL_CRYSTAL_VERT =
  'varying vec3 vN,vV;void main(){vN=normalize(normalMatrix*normal);vec4 mv=modelViewMatrix*vec4(position,1.);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}';

const FRESNEL_CRYSTAL_FRAG =
  'uniform vec3 uBase,uRim,uSheen;uniform float uOpacity,uPower;varying vec3 vN,vV;void main(){vec3 n=normalize(vN);vec3 v=normalize(vV);float ndv=abs(dot(n,v));float f=pow(1.-clamp(ndv,0.,1.),uPower);float topSpec=pow(clamp(dot(n,normalize(vec3(.3,.85,.45))),0.,1.),4.)*.35;vec3 col=mix(uBase,uRim,clamp(f*.88+.08,0.,1.))+uSheen*topSpec;float a=clamp(uOpacity+f*.34,0.,0.96);gl_FragColor=vec4(col,a);\n#include <colorspace_fragment>\n}';

/** Lightweight cached Fresnel rim-glow ShaderMaterial for glazed L-prism, T-splitter & verticalPrism crystals. */
export function getSharedFresnelCrystalMaterial(
  variant: 'prism' | 'splitter' | 'verticalPrism',
): THREE.ShaderMaterial {
  cache.fresnelCrystal ??= {} as Record<
    'prism' | 'splitter' | 'verticalPrism',
    THREE.ShaderMaterial
  >;
  if (cache.fresnelCrystal[variant]) return cache.fresnelCrystal[variant];
  const palette =
    variant === 'prism'
      ? { base: '#5BD4C9', rim: '#E2FFF9', sheen: '#B8FFF6', opacity: 0.56 }
      : variant === 'splitter'
        ? { base: '#40CED9', rim: '#E6FEFF', sheen: '#C6FCFF', opacity: 0.62 }
        : { base: '#4ED3B0', rim: '#F2FFF6', sheen: '#FFF0B8', opacity: 0.6 };
  const mat = new THREE.ShaderMaterial({
    vertexShader: FRESNEL_CRYSTAL_VERT,
    fragmentShader: FRESNEL_CRYSTAL_FRAG,
    uniforms: {
      uBase: { value: new THREE.Color(palette.base) },
      uRim: { value: new THREE.Color(palette.rim) },
      uSheen: { value: new THREE.Color(palette.sheen) },
      uOpacity: { value: palette.opacity },
      uPower: { value: 1.9 },
    },
    transparent: true,
    depthWrite: false,
  });
  cache.fresnelCrystal[variant] = mat;
  return mat;
}

/** Shared sloped trapezoid cheek-wall (stringer) geometry matching TerracottaStairTile (+X ascent). */
function buildStairStringerGeometry(): THREE.BufferGeometry {
  const hw = 0.028;
  const p: Array<[number, number]> = [[-0.5, 0], [0.5, 0], [0.5, 1.02], [-0.5, 0.35]];
  const pos: number[] = [];
  const uvs: number[] = [];
  const q = (a: number[], b: number[], c: number[], d: number[]) => {
    for (const v of [a, b, c, a, c, d]) {
      pos.push(v[0]!, v[1]!, v[2]!);
      uvs.push(v[0]! + 0.5, v[1]!);
    }
  };
  q([p[0]![0], p[0]![1], hw], [p[1]![0], p[1]![1], hw], [p[2]![0], p[2]![1], hw], [p[3]![0], p[3]![1], hw]);
  q([p[1]![0], p[1]![1], -hw], [p[0]![0], p[0]![1], -hw], [p[3]![0], p[3]![1], -hw], [p[2]![0], p[2]![1], -hw]);
  for (let i = 0; i < 4; i += 1) {
    const [x0, y0] = p[i]!;
    const [x1, y1] = p[(i + 1) % 4]!;
    q([x0, y0, -hw], [x1, y1, -hw], [x1, y1, hw], [x0, y0, hw]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

export const SHARED_STAIR_STRINGER_GEOM = buildStairStringerGeometry();

