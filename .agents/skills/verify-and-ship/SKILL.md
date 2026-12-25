---
name: verify-and-ship
description: >-
  Run Helio-Terrarium's full local verification ladder (typecheck, lint, Vitest
  unit and solver suites, production build, and first-load JS gzip bundle budget
  check) and monitor GitHub Pages CI deployment on `main`. Use before committing,
  pushing, or closing out a feature or phase milestone.
---

# Verify & Ship (Local Gate + GitHub Pages CI)

## 1. Pre-Push Sync

```bash
git pull --rebase
```

## 2. Batched Local Verification

Run typecheck, lint, unit/solver tests (dot reporter), and production build in one command:

```bash
npm run typecheck && npm run lint && npm run test -- --reporter=dot && npm run build
```

## 3. First-Load JS Gzip Bundle Budget Check

Verify the built JS assets stay within the active phase budget (`< 100 KB` gzip in Phase 1A; `< 280 KB` gzip in Phase 1B) and `WinModal` is not split into a lazy chunk:

```bash
node -e '
const fs = require("node:fs");
const zlib = require("node:zlib");
const dir = "dist/assets";
const jsFiles = fs.readdirSync(dir).filter((f) => f.endsWith(".js"));
let totalGzip = 0;
for (const f of jsFiles) {
  const gz = zlib.gzipSync(fs.readFileSync(`${dir}/${f}`)).length;
  totalGzip += gz;
  console.log(`${f}: ${(gz / 1024).toFixed(2)} KB gzip`);
}
console.log(`TOTAL JS: ${(totalGzip / 1024).toFixed(2)} KB gzip`);
'
```

## 4. Auto-Commit, Push & GitHub Pages Confirmation (Mandatory)

After local checks and bundle budget pass, automatically commit and push to `main` (do not pause to ask for push permission), then watch `.github/workflows/deploy.yml` until both `build-and-test` and `deploy` succeed:

```bash
git pull --rebase && git push origin main
gh run watch --exit-status
```

If CI or Pages deployment fails, inspect logs (`gh run view --log-failed`), fix the root cause, re-verify locally, and push again until deployment is green.
