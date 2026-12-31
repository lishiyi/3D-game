import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SCREENSHOT_DIR = path.resolve('test-results/e2e-screenshots');

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

test('Case 8: L15 & L20 390x844 four-viewpoint anti-clipping bounds & ~15% board zoom enlargement', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?testMode=1', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(window.__GAME_DEBUG__), undefined, { timeout: 15_000 });

  // Measure real top HUD header bottom and bottom thumb-bar top on 390x844
  const hudSafeZone = await page.evaluate(() => {
    const header = document.querySelector('header');
    const nav = document.querySelector('nav');
    const headerRect = header?.getBoundingClientRect();
    const navRect = nav?.getBoundingClientRect();
    return {
      topSafeY: headerRect ? headerRect.bottom : 84,
      bottomSafeY: navRect ? navRect.top : 748,
    };
  });

  const presets = ['iso-se', 'iso-ne', 'iso-nw', 'iso-sw'] as const;
  for (const levelId of ['level24', 'level30'] as const) {
    await page.evaluate(async (id) => {
      const dbg = window.__GAME_DEBUG__!;
      dbg.setDeterministicMode(true);
      dbg.loadLevel(id);
      await dbg.waitForIdle(5000);
    }, levelId);

    for (const preset of presets) {
      await page.evaluate(async (p) => {
        const dbg = window.__GAME_DEBUG__!;
        dbg.setCameraPreset(p);
        await dbg.waitForIdle(5000);
      }, preset);

      const bounds = await page.evaluate(() => window.__GAME_DEBUG__!.getInteractiveScreenBounds());
      expect(bounds).not.toBeNull();
      expect(bounds!.levelId).toBe(levelId);
      expect(bounds!.sampleCount).toBeGreaterThan(200);

      // Enlarged interactive framing (~16% boost over legacy 28.17px/unit -> ~32.6px/unit)
      expect(bounds!.unitTilePx).toBeGreaterThanOrEqual(31.5);
      expect(bounds!.unitTilePx).toBeLessThanOrEqual(36.5);

      // Strict horizontal screen clearance (>= 10px margin on left & right)
      expect(bounds!.minX).toBeGreaterThanOrEqual(10);
      expect(bounds!.maxX).toBeLessThanOrEqual(380);

      // Strict vertical clearance between top HUD header and bottom thumb bar (never clipped/occluded)
      expect(bounds!.minY).toBeGreaterThanOrEqual(hudSafeZone.topSafeY + 4);
      expect(bounds!.maxY).toBeLessThanOrEqual(hudSafeZone.bottomSafeY - 4);
      expect(bounds!.goalTopY).not.toBeNull();
      expect(bounds!.goalTopY!).toBeGreaterThanOrEqual(hudSafeZone.topSafeY + 4);

      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `${levelId}-390x844-${preset}.png`),
        animations: 'disabled',
      });
    }
  }

  expect(errors).toEqual([]);
});

test('Case 9: mobile power-saving pipeline (preserveDrawingBuffer gating, on-demand shadowMap, idle FPS throttle)', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });

  // 1. Production normal play must disable preserveDrawingBuffer on WebGL context
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.waitForSelector('canvas');
  const prodPreserveBuffer = await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    if (!canvas) return null;
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    return gl?.getContextAttributes()?.preserveDrawingBuffer ?? null;
  });
  expect(prodPreserveBuffer).toBe(false);

  // 2. ?testMode=1 enables preserveDrawingBuffer, disables shadowMap.autoUpdate, and stops shadow redraws when idle
  await page.goto('/?testMode=1', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(window.__GAME_DEBUG__), undefined, { timeout: 15_000 });
  await page.evaluate(async () => {
    const dbg = window.__GAME_DEBUG__!;
    dbg.setDeterministicMode(true);
    dbg.loadLevel('level24');
    await dbg.waitForIdle(5000);
  });
  // Wait for lazy Chapter-4 chunks to finish downloading, mounting via Suspense, and baking shadows
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(
    () => {
      const d = window.__GAME_DEBUG__?.getRenderDiagnostics();
      if (!d || d.pendingShadowFrames !== 0 || d.shadowUpdates === 0) return false;
      const win = window as unknown as { __lastShadowCount?: number; __shadowStableSince?: number };
      const now = performance.now();
      if (win.__lastShadowCount !== d.shadowUpdates) {
        win.__lastShadowCount = d.shadowUpdates;
        win.__shadowStableSince = now;
        return false;
      }
      return now - (win.__shadowStableSince ?? now) >= 350;
    },
    undefined,
    { timeout: 10_000 },
  );

  const testDiag1 = await page.evaluate(() => window.__GAME_DEBUG__!.getRenderDiagnostics());
  expect(testDiag1.frameloop).toBe('demand');
  expect(testDiag1.preserveDrawingBuffer).toBe(true);
  expect(testDiag1.shadowAutoUpdate).toBe(false);
  expect(testDiag1.mode).toBe('deterministic');

  // Verify zero shadow redraws and demand-mode stillness (vs ~36 frames in 60fps always mode)
  await page.waitForTimeout(600);
  const testDiag2 = await page.evaluate(() => window.__GAME_DEBUG__!.getRenderDiagnostics());
  expect(testDiag2.shadowUpdates).toBe(testDiag1.shadowUpdates);
  expect(testDiag2.totalFrames - testDiag1.totalFrames).toBeLessThanOrEqual(2);

  // 3. Exit deterministic mode -> after >1.8s idle stillness, scheduler downshifts to 20-24fps with zero idle shadow redraws
  await page.evaluate(() => {
    window.__GAME_DEBUG__!.setDeterministicMode(false);
  });
  await page.waitForFunction(
    () => {
      const d = window.__GAME_DEBUG__?.getRenderDiagnostics();
      return Boolean(d && d.mode === 'idle-throttled' && d.pendingShadowFrames === 0);
    },
    undefined,
    { timeout: 10_000 },
  );

  const idleDiag1 = await page.evaluate(() => window.__GAME_DEBUG__!.getRenderDiagnostics());
  expect(idleDiag1.mode).toBe('idle-throttled');
  expect(idleDiag1.targetFps).toBeGreaterThanOrEqual(20);
  expect(idleDiag1.targetFps).toBeLessThanOrEqual(24);

  await page.waitForTimeout(450);
  const idleDiag2 = await page.evaluate(() => window.__GAME_DEBUG__!.getRenderDiagnostics());
  expect(idleDiag2.shadowUpdates).toBe(idleDiag1.shadowUpdates);
  expect(idleDiag2.totalFrames).toBeGreaterThan(idleDiag1.totalFrames);

  // 4. Pointer interaction wakes back to full 60fps immediately
  await page.mouse.move(195, 420);
  await page.mouse.down();
  await page.mouse.move(210, 420, { steps: 3 });
  await page.mouse.up();

  const activeDiag = await page.evaluate(() => window.__GAME_DEBUG__!.getRenderDiagnostics());
  expect(activeDiag.mode).toBe('active');
  expect(activeDiag.targetFps).toBe(60);

  expect(errors).toEqual([]);
});
