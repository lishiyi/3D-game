import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SCREENSHOT_DIR = path.resolve('test-results/e2e-screenshots');

interface CanvasPixelAudit {
  width: number;
  height: number;
  nonBackgroundRatio: number;
  isAllBlack: boolean;
  isAllWhite: boolean;
  distinctBuckets: number;
}

async function auditCanvasPixels(page: Page): Promise<CanvasPixelAudit> {
  return page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    if (!canvas) {
      return {
        width: 0,
        height: 0,
        nonBackgroundRatio: 0,
        isAllBlack: true,
        isAllWhite: false,
        distinctBuckets: 0,
      };
    }

    const w = canvas.width;
    const h = canvas.height;
    const off = document.createElement('canvas');
    off.width = 160;
    off.height = 160;
    const ctx = off.getContext('2d');
    if (!ctx) {
      return {
        width: w,
        height: h,
        nonBackgroundRatio: 0,
        isAllBlack: true,
        isAllWhite: false,
        distinctBuckets: 0,
      };
    }

    ctx.drawImage(canvas, 0, 0, off.width, off.height);
    const { data } = ctx.getImageData(0, 0, off.width, off.height);
    const total = off.width * off.height;

    let allBlack = true;
    let allWhite = true;
    let nonBg = 0;
    const buckets = new Set<number>();

    // Background washi paper color #EDE8DF = (237, 232, 223)
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      if (r > 8 || g > 8 || b > 8) allBlack = false;
      if (r < 248 || g < 248 || b < 248) allWhite = false;

      if (Math.abs(r - 237) > 12 || Math.abs(g - 232) > 12 || Math.abs(b - 223) > 12) {
        nonBg += 1;
      }
      buckets.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
    }

    return {
      width: w,
      height: h,
      nonBackgroundRatio: nonBg / total,
      isAllBlack: allBlack,
      isAllWhite: allWhite,
      distinctBuckets: buckets.size,
    };
  });
}

async function waitForBridgeReady(page: Page) {
  await page.waitForFunction(() => Boolean(window.__GAME_DEBUG__), undefined, {
    timeout: 15_000,
  });
  await page.evaluate(async () => {
    window.__GAME_DEBUG__!.setDeterministicMode(true);
    await window.__GAME_DEBUG__!.waitForIdle(5000);
  });
}

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

test('Case 1: deterministic full-level screenshots (L01-L03 initial & won) with pixel validation', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });

  await page.goto('/?testMode=1', { waitUntil: 'networkidle' });
  await waitForBridgeReady(page);

  const levels: Array<{ id: string; preset: 'iso-se'; expectedMoves: number }> = [
    { id: 'level01', preset: 'iso-se', expectedMoves: 2 },
    { id: 'level02', preset: 'iso-se', expectedMoves: 2 },
    { id: 'level03', preset: 'iso-se', expectedMoves: 3 },
  ];

  for (const lvl of levels) {
    await page.evaluate(
      async ({ id, preset }) => {
        const dbg = window.__GAME_DEBUG__!;
        dbg.setDeterministicMode(true);
        dbg.loadLevel(id);
        dbg.setCameraPreset(preset);
        await dbg.waitForIdle(5000);
      },
      { id: lvl.id, preset: lvl.preset },
    );

    const initAudit = await auditCanvasPixels(page);
    expect(initAudit.width).toBeGreaterThan(0);
    expect(initAudit.height).toBeGreaterThan(0);
    expect(initAudit.isAllBlack).toBe(false);
    expect(initAudit.isAllWhite).toBe(false);
    expect(initAudit.nonBackgroundRatio).toBeGreaterThan(0.08);
    expect(initAudit.distinctBuckets).toBeGreaterThan(6);

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, `${lvl.id}-initial.png`),
      animations: 'disabled',
    });

    // Step through solver deterministically until won
    for (let guard = 0; guard < 12; guard += 1) {
      const state = await page.evaluate(() => window.__GAME_DEBUG__!.getState());
      if (state.isWon) break;

      const applied = await page.evaluate(async () => {
        const dbg = window.__GAME_DEBUG__!;
        const ok = dbg.applyDebugSolutionStep();
        await dbg.waitForIdle(5000);
        return ok;
      });
      expect(applied).toBe(true);
    }

    const finalState = await page.evaluate(() => window.__GAME_DEBUG__!.getState());
    expect(finalState.isWon).toBe(true);
    expect(finalState.isIdle).toBe(true);
    expect(finalState.moves).toBe(lvl.expectedMoves);

    const wonAudit = await auditCanvasPixels(page);
    expect(wonAudit.isAllBlack).toBe(false);
    expect(wonAudit.isAllWhite).toBe(false);
    expect(wonAudit.nonBackgroundRatio).toBeGreaterThan(0.08);

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, `${lvl.id}-won.png`),
      animations: 'disabled',
    });
  }

  expect(errors).toEqual([]);
});

test('Case 2: iOS 390x844 real pointer drag (>20px) + real screen clicks solve L01', async ({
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
  await waitForBridgeReady(page);

  await page.evaluate(async () => {
    const dbg = window.__GAME_DEBUG__!;
    dbg.loadLevel('level01');
    dbg.setCameraPreset('iso-se');
    await dbg.waitForIdle(5000);
  });

  const beforeDrag = await page.evaluate(() => window.__GAME_DEBUG__!.getState());
  expect(beforeDrag.playerPos).toEqual([0, 1, 3]);
  expect(beforeDrag.moves).toBe(0);

  // 1. Drag > 20px horizontally on the canvas to rotate camera; verify <8px threshold prevents accidental move
  await page.mouse.move(170, 420);
  await page.mouse.down();
  await page.mouse.move(230, 420, { steps: 8 });
  await page.mouse.up();

  await page.evaluate(() => window.__GAME_DEBUG__!.waitForIdle(5000));
  const afterDrag = await page.evaluate(() => window.__GAME_DEBUG__!.getState());
  expect(afterDrag.playerPos).toEqual([0, 1, 3]);
  expect(afterDrag.moves).toBe(0);

  // 2. Click prism p1 at (1, 1, 2) twice via real screen coordinates
  for (let expectedMove = 1; expectedMove <= 2; expectedMove += 1) {
    const prismScreen = await page.evaluate(() =>
      window.__GAME_DEBUG__!.projectWorldPoint([1, 1.45, 2]),
    );
    expect(prismScreen).not.toBeNull();
    await page.mouse.click(prismScreen!.x, prismScreen!.y);
    await page.evaluate(() => window.__GAME_DEBUG__!.waitForIdle(5000));

    const st = await page.evaluate(() => window.__GAME_DEBUG__!.getState());
    expect(st.moves).toBe(expectedMove);
  }

  // 3. Click goal shrine at (5, 2, 2) via real screen coordinates to cross activated lightBridge & stair
  const goalScreen = await page.evaluate(() =>
    window.__GAME_DEBUG__!.projectWorldPoint([5, 2.35, 2]),
  );
  expect(goalScreen).not.toBeNull();
  await page.mouse.click(goalScreen!.x, goalScreen!.y);
  await page.evaluate(() => window.__GAME_DEBUG__!.waitForIdle(5000));

  const wonState = await page.evaluate(() => window.__GAME_DEBUG__!.getState());
  expect(wonState.isWon).toBe(true);
  expect(wonState.moves).toBe(2);
  expect(wonState.playerPos).toEqual([5, 2, 2]);

  const winDialog = page.getByRole('dialog', { name: '通关结算' });
  await expect(winDialog).toBeVisible();

  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, 'level01-real-input-won.png'),
    animations: 'disabled',
  });

  // 4. Regression: click "下一关" inside WinModal and verify transition to level02
  await winDialog.getByRole('button', { name: '下一关' }).click();
  await page.evaluate(() => window.__GAME_DEBUG__!.waitForIdle(5000));

  const nextLevelState = await page.evaluate(() => window.__GAME_DEBUG__!.getState());
  expect(nextLevelState.levelId).toBe('level02');
  expect(nextLevelState.isWon).toBe(false);
  await expect(winDialog).toBeHidden();

  expect(errors).toEqual([]);
});
