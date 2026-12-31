import * as THREE from 'three';

const roundedBoxCache = new Map<string, THREE.BufferGeometry>();
const chamferedCylCache = new Map<string, THREE.BufferGeometry>();

function quantKey(values: number[]): string {
  return values.map((v) => Math.round(v * 10000)).join('|');
}

/**
 * Maps a uniform grid sample c in [-0.5, 0.5] (with `seg = segments * 2 + 1` steps)
 * into `[tanAngle, coreSign]` using ONLY the 3D coordinate so shared cube edges/corners
 * produce identical positions and smooth watertight normals across adjacent faces.
 */
function mapBevelAxis(c: number, segments: number, seg: number): [number, number] {
  const idx = Math.round((c + 0.5) * seg);
  if (idx <= segments) {
    const t = 1 - idx / segments; // 1 at outer corner, 0 at inner flat boundary
    return [-Math.tan(t * (Math.PI * 0.25)), -1];
  }
  const t = (idx - (segments + 1)) / segments; // 0 at inner flat boundary, 1 at outer corner
  return [Math.tan(t * (Math.PI * 0.25)), 1];
}

/**
 * Creates a watertight rounded/beveled box BufferGeometry with:
 * - exact axis-aligned normals on every flat face (preserving `face.normal.y > 0.9` top-picking)
 * - smooth circular-arc edges and spherical corners that catch soft specular & tri-face shading
 * - proportional non-stretched [0, 1] per-face UVs compatible with procedural edge/bevel textures
 */
export function createRoundedBoxGeometry(
  width: number,
  height: number,
  depth: number,
  radius: number,
  segments = 2,
  radiusY?: number,
): THREE.BufferGeometry {
  const hx = width * 0.5;
  const hy = height * 0.5;
  const hz = depth * 0.5;
  const rxz = Math.max(0, Math.min(radius, hx * 0.98, hz * 0.98));
  const ry = Math.max(0, Math.min(radiusY ?? radius, hy * 0.98));

  if ((rxz < 1e-4 && ry < 1e-4) || segments < 1) {
    return new THREE.BoxGeometry(width, height, depth);
  }

  const seg = segments * 2 + 1;
  const geom = new THREE.BoxGeometry(1, 1, 1, seg, seg, seg);
  const posAttr = geom.attributes.position as THREE.BufferAttribute;
  const normAttr = geom.attributes.normal as THREE.BufferAttribute;
  const uvAttr = geom.attributes.uv as THREE.BufferAttribute;

  const cx = hx - rxz;
  const cy = hy - ry;
  const cz = hz - rxz;
  const invRxz = rxz > 1e-4 ? 1 / rxz : 0;
  const invRy = ry > 1e-4 ? 1 / ry : 0;

  for (let i = 0; i < posAttr.count; i += 1) {
    const ox = posAttr.getX(i);
    const oy = posAttr.getY(i);
    const oz = posAttr.getZ(i);

    // Original unit-box face normal identifies UV projection axes
    const fnx = normAttr.getX(i);
    const fny = normAttr.getY(i);
    const fnz = normAttr.getZ(i);

    const [ux, sx] = mapBevelAxis(ox, segments, seg);
    const [uy, sy] = mapBevelAxis(oy, segments, seg);
    const [uz, sz] = mapBevelAxis(oz, segments, seg);

    const len = Math.hypot(ux, uy, uz) || 1;
    const dx = ux / len;
    const dy = uy / len;
    const dz = uz / len;

    const px = sx * cx + dx * rxz;
    const py = sy * cy + dy * ry;
    const pz = sz * cz + dz * rxz;

    // Exact ellipsoid surface normal preserves (0, ±1, 0) on flat caps and watertight seams across faces
    const rawNx = invRxz > 0 ? dx * invRxz : dx;
    const rawNy = invRy > 0 ? dy * invRy : dy;
    const rawNz = invRxz > 0 ? dz * invRxz : dz;
    const nLen = Math.hypot(rawNx, rawNy, rawNz) || 1;

    posAttr.setXYZ(i, px, py, pz);
    normAttr.setXYZ(i, rawNx / nLen, rawNy / nLen, rawNz / nLen);

    let u = 0.5;
    let v = 0.5;
    if (fnx > 0.5) {
      u = 0.5 - pz / depth;
      v = 0.5 + py / height;
    } else if (fnx < -0.5) {
      u = 0.5 + pz / depth;
      v = 0.5 + py / height;
    } else if (fny > 0.5) {
      u = 0.5 + px / width;
      v = 0.5 - pz / depth;
    } else if (fny < -0.5) {
      u = 0.5 + px / width;
      v = 0.5 + pz / depth;
    } else if (fnz > 0.5) {
      u = 0.5 + px / width;
      v = 0.5 + py / height;
    } else {
      u = 0.5 - px / width;
      v = 0.5 + py / height;
    }
    uvAttr.setXY(i, THREE.MathUtils.clamp(u, 0, 1), THREE.MathUtils.clamp(v, 0, 1));
  }

  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
  uvAttr.needsUpdate = true;
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Returns a shared cached rounded box geometry for the given dimensions and bevel radii.
 * Never dispose geometries returned by this cache.
 */
export function getRoundedBoxGeometry(
  width: number,
  height: number,
  depth: number,
  radius: number,
  segments = 2,
  radiusY?: number,
): THREE.BufferGeometry {
  const key = quantKey([width, height, depth, radius, segments, radiusY ?? radius]);
  let geom = roundedBoxCache.get(key);
  if (!geom) {
    geom = createRoundedBoxGeometry(width, height, depth, radius, segments, radiusY);
    roundedBoxCache.set(key, geom);
  }
  return geom;
}

/**
 * Creates a cylinder/prism with softly chamfered top and bottom rims, smooth curved side normals,
 * and exact flat (0, ±1, 0) cap normals for clean metallic/stone specular highlights.
 */
export function createChamferedCylinderGeometry(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  radialSegments = 24,
  bevel = 0.02,
): THREE.BufferGeometry {
  const hh = height * 0.5;
  const b = Math.max(0, Math.min(bevel, hh * 0.45, radiusTop * 0.45, radiusBottom * 0.45));
  if (b < 1e-4) {
    return new THREE.CylinderGeometry(radiusTop, radiusBottom, height, radialSegments);
  }

  const segs = Math.max(3, Math.round(radialSegments));
  const rings: Array<{ y: number; r: number; ny: number; nr: number; v: number }> = [
    { y: -hh, r: radiusBottom - b, ny: -0.7071, nr: 0.7071, v: 0 },
    { y: -hh + b, r: radiusBottom, ny: 0, nr: 1, v: b / height },
    { y: hh - b, r: radiusTop, ny: 0, nr: 1, v: 1 - b / height },
    { y: hh, r: radiusTop - b, ny: 0.7071, nr: 0.7071, v: 1 },
  ];

  // Account for slight cone slope on the main side wall normals
  const slopeDy = height - 2 * b;
  const slopeDr = radiusBottom - radiusTop;
  const slopeLen = Math.hypot(slopeDy, slopeDr) || 1;
  const sideNr = slopeDy / slopeLen;
  const sideNy = slopeDr / slopeLen;
  rings[1]!.nr = sideNr;
  rings[1]!.ny = sideNy;
  rings[2]!.nr = sideNr;
  rings[2]!.ny = sideNy;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Side + chamfer bands
  const cols = segs + 1;
  for (let rIdx = 0; rIdx < rings.length; rIdx += 1) {
    const ring = rings[rIdx]!;
    for (let s = 0; s <= segs; s += 1) {
      const u = s / segs;
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      positions.push(ring.r * sinT, ring.y, ring.r * cosT);
      normals.push(ring.nr * sinT, ring.ny, ring.nr * cosT);
      uvs.push(u, ring.v);
    }
  }
  for (let rIdx = 0; rIdx < rings.length - 1; rIdx += 1) {
    const rowA = rIdx * cols;
    const rowB = (rIdx + 1) * cols;
    for (let s = 0; s < segs; s += 1) {
      const a = rowA + s;
      const bIdx = rowB + s;
      const c = rowB + s + 1;
      const d = rowA + s + 1;
      indices.push(a, d, bIdx, d, c, bIdx);
    }
  }

  // Flat top cap (exact +Y normal)
  const topCenter = positions.length / 3;
  positions.push(0, hh, 0);
  normals.push(0, 1, 0);
  uvs.push(0.5, 0.5);
  const topR = radiusTop - b;
  const topStart = positions.length / 3;
  for (let s = 0; s <= segs; s += 1) {
    const theta = (s / segs) * Math.PI * 2;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    positions.push(topR * sinT, hh, topR * cosT);
    normals.push(0, 1, 0);
    uvs.push(0.5 + sinT * 0.5, 0.5 - cosT * 0.5);
  }
  for (let s = 0; s < segs; s += 1) {
    indices.push(topCenter, topStart + s, topStart + s + 1);
  }

  // Flat bottom cap (exact -Y normal)
  const botCenter = positions.length / 3;
  positions.push(0, -hh, 0);
  normals.push(0, -1, 0);
  uvs.push(0.5, 0.5);
  const botR = radiusBottom - b;
  const botStart = positions.length / 3;
  for (let s = 0; s <= segs; s += 1) {
    const theta = (s / segs) * Math.PI * 2;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    positions.push(botR * sinT, -hh, botR * cosT);
    normals.push(0, -1, 0);
    uvs.push(0.5 + sinT * 0.5, 0.5 + cosT * 0.5);
  }
  for (let s = 0; s < segs; s += 1) {
    indices.push(botCenter, botStart + s + 1, botStart + s);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Returns a shared cached chamfered cylinder geometry.
 * Never dispose geometries returned by this cache.
 */
export function getChamferedCylinderGeometry(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  radialSegments = 24,
  bevel = 0.02,
): THREE.BufferGeometry {
  const key = quantKey([radiusTop, radiusBottom, height, radialSegments, bevel]);
  let geom = chamferedCylCache.get(key);
  if (!geom) {
    geom = createChamferedCylinderGeometry(radiusTop, radiusBottom, height, radialSegments, bevel);
    chamferedCylCache.set(key, geom);
  }
  return geom;
}
