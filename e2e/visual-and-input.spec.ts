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

test('Case 1: deterministic full-level screenshots (L01-L10 initial, active & won) with pixel validation', async ({
  page,
}) => {
  test.setTimeout(120_000);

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
    { id: 'level04', preset: 'iso-se', expectedMoves: 2 },
    { id: 'level05', preset: 'iso-se', expectedMoves: 2 },
    { id: 'level06', preset: 'iso-se', expectedMoves: 4 },
    { id: 'level07', preset: 'iso-se', expectedMoves: 5 },
    { id: 'level08', preset: 'iso-se', expectedMoves: 4 },
    { id: 'level09', preset: 'iso-se', expectedMoves: 5 },
    { id: 'level10', preset: 'iso-se', expectedMoves: 7 },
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
    for (let guard = 0; guard < 16; guard += 1) {
      const state = await page.evaluate(() => window.__GAME_DEBUG__!.getState());
      if (state.isWon) break;

      const isBeforeGoal = await page.evaluate(() => {
        const res = window.__GAME_DEBUG__!.solveCurrentLevel();
        return res.status === 'solvable' && res.steps?.length === 1 && res.steps[0]?.type === 'moveToGoal';
      });
      if (isBeforeGoal) {
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `${lvl.id}-active.png`),
          animations: 'disabled',
        });
      }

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

    if (lvl.id === 'level10') {
      const winDialog = page.getByRole('dialog', { name: '通关结算' });
      await expect(winDialog).toBeVisible();
      await expect(winDialog).toContainText('全十关已通关');
      await expect(winDialog.getByRole('button', { name: '返回选关' })).toBeVisible();
      await expect(winDialog.getByRole('button', { name: '下一关' })).toHaveCount(0);
    }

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

test('Case 3: production default route hides 2D debug entry and window.__GAME_DEBUG__', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });

  await page.goto('/', { waitUntil: 'networkidle' });

  // Debug bridge must remain undefined on default production access
  const debugBridgeType = await page.evaluate(() => typeof window.__GAME_DEBUG__);
  expect(debugBridgeType).toBe('undefined');

  // 2D debug link must not be rendered on the HUD or inside the level picker drawer
  await expect(page.getByText('2D 调试')).toHaveCount(0);

  await page.getByRole('button', { name: '选关' }).click();
  const levelDialog = page.getByRole('dialog', { name: '选择关卡' });
  await expect(levelDialog).toBeVisible();
  await expect(page.getByText('2D 调试')).toHaveCount(0);

  await levelDialog.getByRole('button', { name: '关闭' }).click();
  await expect(levelDialog).toBeHidden();
  expect(errors).toEqual([]);
});

test('Case 4: level persistence + new version.json shows update capsule without auto-reload', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });

  await page.goto('/', { waitUntil: 'networkidle' });

  // 1. Switch to level03 via level picker and confirm moves === 0 & localStorage persisted
  await page.getByRole('button', { name: '选关' }).click();
  const levelDialog = page.getByRole('dialog', { name: '选择关卡' });
  await expect(levelDialog).toBeVisible();
  await levelDialog.getByRole('button', { name: /光影流转/ }).click();
  await expect(levelDialog).toBeHidden();

  await expect(page.getByRole('heading', { name: '光影流转' })).toBeVisible();
  await expect(page.getByTestId('hud-moves')).toHaveText('0');
  const storedLevel = await page.evaluate(() =>
    window.localStorage.getItem('helio-terrarium:current-level'),
  );
  expect(storedLevel).toBe('level03');

  // 2. Mock a newer version.json, reload so app restores level03 (moves === 0) and runs update check
  await page.route('**/version.json*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ version: 'e2e-next-999', builtAt: '2026-12-25T00:00:00.000Z' }),
    });
  });

  await page.reload({ waitUntil: 'networkidle' });

  let unexpectedReloads = 0;
  const onFrameNav = () => {
    unexpectedReloads += 1;
  };
  page.on('framenavigated', onFrameNav);

  // Update capsule must appear while staying on level03 without auto-reloading
  const updateBanner = page.getByTestId('update-available-banner');
  await expect(updateBanner).toBeVisible();
  await expect(updateBanner).toContainText('发现新版本');
  await expect(updateBanner).toContainText('点击更新');
  await page.waitForTimeout(500);

  expect(unexpectedReloads).toBe(0);
  await expect(page.getByRole('heading', { name: '光影流转' })).toBeVisible();
  await expect(page.getByTestId('hud-moves')).toHaveText('0');

  // 3. Clicking the capsule triggers cache-busted reload and preserves level03
  page.off('framenavigated', onFrameNav);
  let sawCacheBustRequest = false;
  page.on('request', (req) => {
    if (req.url().includes('_v=e2e-next-999')) {
      sawCacheBustRequest = true;
    }
  });

  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle' }),
    updateBanner.click(),
  ]);
  expect(sawCacheBustRequest).toBe(true);
  await expect(page.getByRole('heading', { name: '光影流转' })).toBeVisible();
  expect(page.url()).not.toContain('_v=');

  // 4. Verify invalid stored level falls back to level01, and ?testMode=1 ignores localStorage
  await page.unroute('**/version.json*');
  await page.evaluate(() => {
    window.localStorage.setItem('helio-terrarium:current-level', 'invalid-level');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: '初光' })).toBeVisible();

  await page.evaluate(() => {
    window.localStorage.setItem('helio-terrarium:current-level', 'level03');
  });
  await page.goto('/?testMode=1', { waitUntil: 'networkidle' });
  await waitForBridgeReady(page);
  const testModeState = await page.evaluate(() => window.__GAME_DEBUG__!.getState());
  expect(testModeState.levelId).toBe('level01');
  const untouchedStored = await page.evaluate(() =>
    window.localStorage.getItem('helio-terrarium:current-level'),
  );
  expect(untouchedStored).toBe('level03');

  expect(errors).toEqual([]);
});

test('Case 5: 10-level chapter drawer shows total stars, 2-digit numbering (10 · 枯山幻境), and switches to L10', async ({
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
  await page.goto('/', { waitUntil: 'networkidle' });

  await page.getByRole('button', { name: '选关' }).click();
  const levelDialog = page.getByRole('dialog', { name: '选择关卡' });
  await expect(levelDialog).toBeVisible();

  // Verify total star counter and all 3 chapter headings
  const totalStars = levelDialog.getByTestId('drawer-total-stars');
  await expect(totalStars).toHaveText(/^★ \d+ \/ 30$/);
  await expect(levelDialog).toContainText('第一章');
  await expect(levelDialog).toContainText('第二章');
  await expect(levelDialog).toContainText('第三章');

  // Verify two-digit numbering fix: "10 · 枯山幻境" and never "010"
  const l10Option = levelDialog.getByTestId('level-option-level10');
  await l10Option.scrollIntoViewIfNeeded();
  await expect(l10Option).toContainText('10 · 枯山幻境');
  await expect(levelDialog).not.toContainText('010');

  // Click L10 and confirm level title renders properly
  await l10Option.click();
  await expect(levelDialog).toBeHidden();
  await expect(page.getByRole('heading', { name: '枯山幻境' })).toBeVisible();
  await expect(page.getByTestId('hud-moves')).toHaveText('0');

  expect(errors).toEqual([]);
});

test('Case 6: top safe-area mute toggle persists state on 390x844 and stays isolated in ?testMode=1', async ({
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
  await page.goto('/', { waitUntil: 'networkidle' });

  const muteBtn = page.getByTestId('hud-mute-toggle');
  await expect(muteBtn).toBeVisible();
  await expect(muteBtn).toHaveAttribute('aria-pressed', 'false');

  // Ensure button stays inside top 390px viewport without crowding bottom thumb bar
  const box = await muteBtn.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(box!.y).toBeLessThan(120);

  // Toggle mute ON and verify localStorage persistence across reload
  await muteBtn.click();
  await expect(muteBtn).toHaveAttribute('aria-pressed', 'true');
  const storedMuted = await page.evaluate(() =>
    window.localStorage.getItem('helio-terrarium:muted'),
  );
  expect(storedMuted).toBe('true');

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('hud-mute-toggle')).toHaveAttribute('aria-pressed', 'true');

  // Toggle mute OFF and verify persistence
  await page.getByTestId('hud-mute-toggle').click();
  await expect(page.getByTestId('hud-mute-toggle')).toHaveAttribute('aria-pressed', 'false');
  const storedUnmuted = await page.evaluate(() =>
    window.localStorage.getItem('helio-terrarium:muted'),
  );
  expect(storedUnmuted).toBe('false');

  // In ?testMode=1, mute button stays forced muted and does not mutate localStorage
  await page.goto('/?testMode=1', { waitUntil: 'networkidle' });
  await waitForBridgeReady(page);
  const testModeMuteBtn = page.getByTestId('hud-mute-toggle');
  await expect(testModeMuteBtn).toHaveAttribute('aria-pressed', 'true');
  await testModeMuteBtn.click();
  await expect(testModeMuteBtn).toHaveAttribute('aria-pressed', 'true');
  const untouchedMute = await page.evaluate(() =>
    window.localStorage.getItem('helio-terrarium:muted'),
  );
  expect(untouchedMute).toBe('false');

  // Verify iOS standalone PWA top-edge sentinel satisfies WebKit fixedContainerEdges rules
  const sentinelAudit = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('.ios-status-bar-sentinel');
    const statusBarMeta = document.querySelector<HTMLMetaElement>(
      'meta[name="apple-mobile-web-app-status-bar-style"]',
    );
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);
    return {
      statusBarStyle: statusBarMeta?.content ?? null,
      position: style.position,
      backgroundColor: style.backgroundColor,
      backgroundClip: style.backgroundClip,
      pointerEvents: style.pointerEvents,
      backdropFilter: style.backdropFilter,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      viewportWidth: window.innerWidth,
    };
  });
  expect(sentinelAudit).not.toBeNull();
  expect(sentinelAudit!.statusBarStyle).not.toBe('black-translucent');
  expect(sentinelAudit!.position).toBe('fixed');
  expect(sentinelAudit!.top).toBe(0);
  expect(sentinelAudit!.width).toBeGreaterThanOrEqual(sentinelAudit!.viewportWidth * 0.9);
  expect(sentinelAudit!.height).toBeGreaterThan(10);
  expect(sentinelAudit!.backgroundColor).toBe('rgb(237, 232, 223)');
  expect(sentinelAudit!.backgroundClip).toBe('text');
  expect(sentinelAudit!.pointerEvents).toBe('none');
  expect(sentinelAudit!.backdropFilter).toBe('none');

  expect(errors).toEqual([]);
});


