import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const DIST_DIR = path.resolve('dist');
const INDEX_HTML = path.join(DIST_DIR, 'index.html');
const ASSETS_DIR = path.join(DIST_DIR, 'assets');
const DEFAULT_BUDGET_KB = 300;
const BUDGET_KB = Number(process.env.BUNDLE_BUDGET_KB ?? DEFAULT_BUDGET_KB);

if (!Number.isFinite(BUDGET_KB) || BUDGET_KB <= 0) {
  console.error(`Invalid BUNDLE_BUDGET_KB: ${process.env.BUNDLE_BUDGET_KB}`);
  process.exit(1);
}

if (!fs.existsSync(INDEX_HTML)) {
  console.error(`Missing ${INDEX_HTML}. Run "npm run build" before checking bundle size.`);
  process.exit(1);
}

function normalizeAssetRelPath(rawUrl) {
  const cleaned = rawUrl.split(/[?#]/)[0].trim();
  if (/^https?:\/\//i.test(cleaned)) return null;
  return cleaned.replace(/^\.\//, '').replace(/^\//, '');
}

function extractFirstLoadJsPaths(html) {
  const refs = [];
  const seen = new Set();

  // <script type="module" ... src="...">
  const scriptRegex = /<script\b([^>]*)>/gi;
  for (const match of html.matchAll(scriptRegex)) {
    const attrs = match[1] ?? '';
    if (!/\btype\s*=\s*["']module["']/i.test(attrs)) continue;
    const srcMatch = attrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
    if (!srcMatch) continue;
    const rel = normalizeAssetRelPath(srcMatch[1]);
    if (rel && rel.endsWith('.js') && !seen.has(rel)) {
      seen.add(rel);
      refs.push(rel);
    }
  }

  // <link rel="modulepreload" ... href="...">
  const linkRegex = /<link\b([^>]*)>/gi;
  for (const match of html.matchAll(linkRegex)) {
    const attrs = match[1] ?? '';
    if (!/\brel\s*=\s*["']modulepreload["']/i.test(attrs)) continue;
    const hrefMatch = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (!hrefMatch) continue;
    const rel = normalizeAssetRelPath(hrefMatch[1]);
    if (rel && rel.endsWith('.js') && !seen.has(rel)) {
      seen.add(rel);
      refs.push(rel);
    }
  }

  return refs;
}

function measureFile(absPath) {
  const rawBuf = fs.readFileSync(absPath);
  const gzBuf = zlib.gzipSync(rawBuf);
  return {
    rawBytes: rawBuf.length,
    gzipBytes: gzBuf.length,
  };
}

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(2)} KB`;
}

const html = fs.readFileSync(INDEX_HTML, 'utf8');
const firstLoadRelPaths = extractFirstLoadJsPaths(html);

if (firstLoadRelPaths.length === 0) {
  console.error('No first-load JS <script type="module"> or <link rel="modulepreload"> found in dist/index.html.');
  process.exit(1);
}

const firstLoadSet = new Set(firstLoadRelPaths);
let firstLoadRaw = 0;
let firstLoadGzip = 0;

console.log('=== First-Load JS Chunks (from dist/index.html) ===');
for (const rel of firstLoadRelPaths) {
  const abs = path.join(DIST_DIR, rel);
  if (!fs.existsSync(abs)) {
    console.error(`Referenced first-load JS chunk not found: ${rel}`);
    process.exit(1);
  }
  const { rawBytes, gzipBytes } = measureFile(abs);
  firstLoadRaw += rawBytes;
  firstLoadGzip += gzipBytes;
  console.log(`  ${rel}: ${formatKb(gzipBytes)} gzip (${formatKb(rawBytes)} raw)`);
}

const allAssetJs = fs.existsSync(ASSETS_DIR)
  ? fs
      .readdirSync(ASSETS_DIR)
      .filter((f) => f.endsWith('.js'))
      .sort()
      .map((f) => `assets/${f}`)
  : [];

const lazyRelPaths = allAssetJs.filter((rel) => !firstLoadSet.has(rel));
let lazyRaw = 0;
let lazyGzip = 0;

console.log('\n=== Lazy-Loaded JS Chunks (excluded from first-load budget) ===');
if (lazyRelPaths.length === 0) {
  console.log('  (none)');
} else {
  for (const rel of lazyRelPaths) {
    const abs = path.join(DIST_DIR, rel);
    const { rawBytes, gzipBytes } = measureFile(abs);
    lazyRaw += rawBytes;
    lazyGzip += gzipBytes;
    console.log(`  ${rel}: ${formatKb(gzipBytes)} gzip (${formatKb(rawBytes)} raw)`);
  }
}

const winModalLazy = lazyRelPaths.find((rel) => /WinModal/i.test(path.basename(rel)));
if (winModalLazy) {
  console.error(`\nFAIL: WinModal must be directly bundled, not lazy-loaded (${winModalLazy}).`);
  process.exit(1);
}
const zenCoverLazy = lazyRelPaths.find((rel) => /ZenCover/i.test(path.basename(rel)));
if (zenCoverLazy) {
  console.error(`\nFAIL: ZenCover must be directly bundled, not lazy-loaded (${zenCoverLazy}).`);
  process.exit(1);
}
const finaleLotusFirstLoad = firstLoadRelPaths.find((rel) => /FinaleLotusScene/i.test(path.basename(rel)));
if (finaleLotusFirstLoad) {
  console.error(
    `\nFAIL: FinaleLotusScene must be lazy-loaded and excluded from first-load modulepreload (${finaleLotusFirstLoad}).`,
  );
  process.exit(1);
}
const finaleLotusLazy = lazyRelPaths.find((rel) => /FinaleLotusScene/i.test(path.basename(rel)));
if (!finaleLotusLazy) {
  console.error('\nFAIL: Missing lazy-loaded FinaleLotusScene chunk in dist/assets.');
  process.exit(1);
}

const firstLoadGzipKb = firstLoadGzip / 1024;
const headroomKb = BUDGET_KB - firstLoadGzipKb;

console.log('\n=== Bundle Summary ===');
console.log(
  `First-load JS total: ${firstLoadGzipKb.toFixed(2)} KB gzip (${formatKb(firstLoadRaw)} raw) | Budget: <= ${BUDGET_KB.toFixed(2)} KB gzip (headroom: ${headroomKb.toFixed(2)} KB)`,
);
console.log(
  `Lazy-loaded JS total: ${(lazyGzip / 1024).toFixed(2)} KB gzip (${formatKb(lazyRaw)} raw)`,
);

if (firstLoadGzipKb > BUDGET_KB) {
  console.error(
    `\nFAIL: First-load JS gzip (${firstLoadGzipKb.toFixed(2)} KB) exceeds budget (${BUDGET_KB.toFixed(2)} KB).`,
  );
  process.exit(1);
}

console.log('\n=== Audio & PWA Artifact Audit (dist/audio, dist/sw.js & dist/version.json) ===');
const REQUIRED_BGM_FILES = [
  'audio/bgm-guqin.m4a',
  'audio/bgm-shakuhachi.m4a',
  'audio/bgm-finale.m4a',
];
for (const relAudio of REQUIRED_BGM_FILES) {
  const absAudio = path.join(DIST_DIR, relAudio);
  if (!fs.existsSync(absAudio)) {
    console.error(`FAIL: Missing required BGM artifact: dist/${relAudio}`);
    process.exit(1);
  }
  const size = fs.statSync(absAudio).size;
  if (size <= 0) {
    console.error(`FAIL: Empty BGM artifact: dist/${relAudio}`);
    process.exit(1);
  }
  console.log(`  dist/${relAudio}: ${(size / (1024 * 1024)).toFixed(2)} MB`);
}

const VERSION_JSON = path.join(DIST_DIR, 'version.json');
const SW_JS = path.join(DIST_DIR, 'sw.js');

if (!fs.existsSync(VERSION_JSON)) {
  console.error(`FAIL: Missing ${VERSION_JSON}.`);
  process.exit(1);
}

let versionManifest;
try {
  versionManifest = JSON.parse(fs.readFileSync(VERSION_JSON, 'utf8'));
} catch (err) {
  console.error(`FAIL: Invalid JSON in ${VERSION_JSON}:`, err);
  process.exit(1);
}
if (
  typeof versionManifest?.version !== 'string' ||
  versionManifest.version.trim().length === 0 ||
  typeof versionManifest?.builtAt !== 'string'
) {
  console.error(`FAIL: ${VERSION_JSON} must contain non-empty "version" and "builtAt" fields.`);
  process.exit(1);
}

if (!fs.existsSync(SW_JS)) {
  console.error(`FAIL: Missing ${SW_JS}.`);
  process.exit(1);
}

const swContent = fs.readFileSync(SW_JS, 'utf8');
const precacheMatch = swContent.match(/precacheAndRoute\(\[([\s\S]*?)\]/);
if (!precacheMatch) {
  console.error('FAIL: dist/sw.js is missing precacheAndRoute([...]).');
  process.exit(1);
}

const precacheBlock = precacheMatch[1] ?? '';
const pwaChecks = [
  {
    ok: /prefix\s*:\s*["']helio-terrarium["']/.test(swContent),
    message: 'dist/sw.js must isolate caches with prefix "helio-terrarium".',
  },
  {
    ok: swContent.includes('cleanupOutdatedCaches'),
    message: 'dist/sw.js must enable cleanupOutdatedCaches().',
  },
  {
    ok: swContent.includes('SKIP_WAITING') && !/,\s*self\.skipWaiting\(\)/.test(swContent),
    message: 'dist/sw.js must use prompt-based SKIP_WAITING activation (no autoUpdate skipWaiting).',
  },
  {
    ok: !precacheBlock.includes('version.json'),
    message: 'dist/sw.js must NOT precache version.json.',
  },
  {
    ok: !/\.(?:m4a|mp3)/i.test(precacheBlock),
    message: 'dist/sw.js must NOT precache .m4a or .mp3 audio files.',
  },
  {
    ok: /version\\\.json[\s\S]{0,80}NetworkOnly/.test(swContent),
    message: 'dist/sw.js must route version.json through NetworkOnly.',
  },
  {
    ok:
      swContent.includes('helio-terrarium-audio') &&
      /CacheFirst[\s\S]{0,160}helio-terrarium-audio|helio-terrarium-audio[\s\S]{0,160}CacheFirst/.test(
        swContent,
      ),
    message: 'dist/sw.js must configure CacheFirst runtime cache "helio-terrarium-audio" for /audio/*.m4a.',
  },
  {
    ok: /createHandlerBoundToURL\(["']index\.html["']\)/.test(swContent),
    message: 'dist/sw.js must configure relative navigateFallback "index.html".',
  },
  {
    ok: precacheBlock.includes(path.basename(finaleLotusLazy)),
    message: `dist/sw.js must precache lazy FinaleLotusScene chunk (${finaleLotusLazy}) for offline playback.`,
  },
];

for (const check of pwaChecks) {
  if (!check.ok) {
    console.error(`FAIL: ${check.message}`);
    process.exit(1);
  }
}

console.log(
  `  version.json: v${versionManifest.version} | sw.js: ${(fs.statSync(SW_JS).size / 1024).toFixed(2)} KB (cacheId=helio-terrarium, prompt mode, version.json=NetworkOnly, audio=CacheFirst)`,
);
console.log('\nPASS: First-load JS gzip, BGM audio assets, and PWA offline artifacts passed all checks.');
