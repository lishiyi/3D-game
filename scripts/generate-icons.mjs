import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { chromium } from '@playwright/test';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const SOURCE_SVG = path.join(PUBLIC_DIR, 'icon.svg');

const TARGETS = [
  { filename: 'apple-touch-icon.png', size: 180, maskableScale: 1 },
  { filename: 'icon-192.png', size: 192, maskableScale: 1 },
  { filename: 'icon-512.png', size: 512, maskableScale: 1 },
  { filename: 'icon-maskable-512.png', size: 512, maskableScale: 0.76 },
];

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decodes an 8-bit RGB/RGBA PNG buffer produced by Chromium and re-encodes it
 * losslessly as a compact 24-bit opaque RGB PNG (colorType=2, no alpha channel).
 * Throws if any pixel is non-opaque.
 */
function toOpaqueRgbPng(pngBuffer, expectedSize) {
  if (!pngBuffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Invalid PNG signature from Chromium screenshot.');
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  let offset = 8;
  while (offset < pngBuffer.length) {
    const length = pngBuffer.readUInt32BE(offset);
    const type = pngBuffer.subarray(offset + 4, offset + 8).toString('ascii');
    const data = pngBuffer.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (width !== expectedSize || height !== expectedSize) {
    throw new Error(`Expected ${expectedSize}x${expectedSize} PNG, got ${width}x${height}.`);
  }
  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, colorType=${colorType}.`);
  }

  const srcBpp = colorType === 6 ? 4 : 3;
  const srcStride = width * srcBpp;
  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const rawPixels = Buffer.alloc(height * srcStride);

  // Unfilter scanlines
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (srcStride + 1);
    const filterType = inflated[rowStart];
    const dstStart = y * srcStride;
    for (let x = 0; x < srcStride; x += 1) {
      const val = inflated[rowStart + 1 + x];
      const left = x >= srcBpp ? rawPixels[dstStart + x - srcBpp] : 0;
      const up = y > 0 ? rawPixels[dstStart - srcStride + x] : 0;
      const upLeft = y > 0 && x >= srcBpp ? rawPixels[dstStart - srcStride + x - srcBpp] : 0;

      let recon;
      if (filterType === 0) recon = val;
      else if (filterType === 1) recon = (val + left) & 0xff;
      else if (filterType === 2) recon = (val + up) & 0xff;
      else if (filterType === 3) recon = (val + ((left + up) >>> 1)) & 0xff;
      else if (filterType === 4) recon = (val + paethPredictor(left, up, upLeft)) & 0xff;
      else throw new Error(`Unknown PNG filter type: ${filterType}`);

      rawPixels[dstStart + x] = recon;
    }
  }

  // Strip alpha channel while asserting 100% opacity
  const dstBpp = 3;
  const dstStride = width * dstBpp;
  const rgbPixels = Buffer.alloc(height * dstStride);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const srcIdx = y * srcStride + x * srcBpp;
      const dstIdx = y * dstStride + x * dstBpp;
      if (srcBpp === 4 && rawPixels[srcIdx + 3] !== 255) {
        throw new Error(`Non-opaque pixel detected at (${x}, ${y}) with alpha=${rawPixels[srcIdx + 3]}.`);
      }
      rgbPixels[dstIdx] = rawPixels[srcIdx];
      rgbPixels[dstIdx + 1] = rawPixels[srcIdx + 1];
      rgbPixels[dstIdx + 2] = rawPixels[srcIdx + 2];
    }
  }

  // Re-filter scanlines using adaptive minimum-sum filter selection for compact lossless size
  const filtered = Buffer.alloc(height * (dstStride + 1));
  const candidates = [
    Buffer.alloc(dstStride),
    Buffer.alloc(dstStride),
    Buffer.alloc(dstStride),
    Buffer.alloc(dstStride),
    Buffer.alloc(dstStride),
  ];

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * dstStride;
    for (let x = 0; x < dstStride; x += 1) {
      const cur = rgbPixels[rowOffset + x];
      const left = x >= dstBpp ? rgbPixels[rowOffset + x - dstBpp] : 0;
      const up = y > 0 ? rgbPixels[rowOffset - dstStride + x] : 0;
      const upLeft = y > 0 && x >= dstBpp ? rgbPixels[rowOffset - dstStride + x - dstBpp] : 0;

      candidates[0][x] = cur;
      candidates[1][x] = (cur - left) & 0xff;
      candidates[2][x] = (cur - up) & 0xff;
      candidates[3][x] = (cur - ((left + up) >>> 1)) & 0xff;
      candidates[4][x] = (cur - paethPredictor(left, up, upLeft)) & 0xff;
    }

    let bestFilter = 0;
    let bestScore = Number.POSITIVE_INFINITY;
    for (let f = 0; f < 5; f += 1) {
      let score = 0;
      const buf = candidates[f];
      for (let i = 0; i < dstStride; i += 1) {
        const b = buf[i];
        score += b < 128 ? b : 256 - b;
      }
      if (score < bestScore) {
        bestScore = score;
        bestFilter = f;
      }
    }

    const outOffset = y * (dstStride + 1);
    filtered[outOffset] = bestFilter;
    candidates[bestFilter].copy(filtered, outOffset + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colorType 2 = Truecolor RGB (no alpha)
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const compressed = zlib.deflateSync(filtered, { level: 9 });
  return Buffer.concat([
    PNG_SIGNATURE,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildSvgVariant(rawSvg, maskableScale) {
  if (maskableScale === 1) {
    return rawSvg;
  }
  const transform = `translate(512 512) scale(${maskableScale}) translate(-512 -512)`;
  if (!rawSvg.includes('<g id="layer-subject">')) {
    throw new Error('public/icon.svg must contain <g id="layer-subject"> for maskable scaling.');
  }
  return rawSvg.replace(
    '<g id="layer-subject">',
    `<g id="layer-subject" transform="${transform}">`,
  );
}

async function main() {
  if (!fs.existsSync(SOURCE_SVG)) {
    throw new Error(`Missing source icon SVG: ${SOURCE_SVG}`);
  }
  const rawSvg = fs.readFileSync(SOURCE_SVG, 'utf8');

  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ deviceScaleFactor: 1 });
    const page = await context.newPage();

    console.log('Generating iOS / PWA opaque PNG icons from public/icon.svg...');
    for (const target of TARGETS) {
      const svgMarkup = buildSvgVariant(rawSvg, target.maskableScale);
      await page.setViewportSize({ width: target.size, height: target.size });
      await page.setContent(
        `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      html, body {
        margin: 0;
        padding: 0;
        width: ${target.size}px;
        height: ${target.size}px;
        overflow: hidden;
        background: #14192E;
      }
      svg {
        display: block;
        width: ${target.size}px;
        height: ${target.size}px;
      }
    </style>
  </head>
  <body>${svgMarkup}</body>
</html>`,
        { waitUntil: 'load' },
      );

      const screenshot = await page.screenshot({
        type: 'png',
        omitBackground: false,
        clip: { x: 0, y: 0, width: target.size, height: target.size },
      });

      const opaquePng = toOpaqueRgbPng(screenshot, target.size);
      const outPath = path.join(PUBLIC_DIR, target.filename);
      fs.writeFileSync(outPath, opaquePng);
      console.log(
        `  public/${target.filename}: ${target.size}x${target.size} RGB opaque (${(opaquePng.length / 1024).toFixed(2)} KB)`,
      );
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('Icon generation failed:', err);
  process.exit(1);
});
