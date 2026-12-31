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

Verify true first-load JS chunks referenced by `dist/index.html` (excluding lazy-loaded chunks such as `Debug2DView`) stay within the active phase budget (`< 100 KB` gzip in Phase 1A; `<= 300 KB` gzip in Phase 1B+) and `WinModal` is not split into a lazy chunk:

```bash
npm run check:bundle
```

## 4. Auto-Commit, Push & GitHub Pages Confirmation (Mandatory)

After local checks and bundle budget pass, automatically commit and push to `main` (do not pause to ask for push permission):

```bash
git pull --rebase && git push origin main
```

- **Code, asset, build, or workflow changes**: Watch `.github/workflows/deploy.yml` until both `build-and-test` and `deploy` succeed:

```bash
gh run watch --exit-status
```

  If CI or Pages deployment fails, inspect logs (`gh run view --log-failed`), fix the root cause, re-verify locally, and push again until deployment is green.
- **Non-code / docs-only changes** (e.g., plain-text edits to `plan.md`, `AGENTS.md`, or `.agents/` with no impact on code): Skip `gh run watch` and deployment monitoring.
