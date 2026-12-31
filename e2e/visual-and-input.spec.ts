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

interface InteractiveBoundsBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/** Exact L01 interactive bounds (excludes decorative pine/lantern and outer lacquer tray). */
const L01_INTERACTIVE_BOUNDS: InteractiveBoundsBox = {
  minX: -0.5,
  maxX: 5.52,
  minY: 0,
  maxY: 3.06,
  minZ: -0.5,
  maxZ: 3.5,
};

/**
 * Pure isometric-SE orthographic screen projection matching GameCanvas + sceneUtils
 * interactive framing so production-route E2E tests (without window.__GAME_DEBUG__)
 * can target exact 3D objects.
 */
function projectIsoSEPoint(
  pos: [number, number, number],
  bounds: InteractiveBoundsBox,
  width: number,
  height: number,
): { x: number; y: number } {
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;

  const hx = (bounds.maxX - bounds.minX) / 2 + 0.08;
  const hy = (bounds.maxY - bounds.minY) / 2 + 0.08;
  const hz = (bounds.maxZ - bounds.minZ) / 2 + 0.08;
  const maxHorizHalf = Math.hypot(hx, hz);
  const maxVertHalf = (1 / Math.sqrt(3)) * maxHorizHalf + Math.sqrt(2 / 3) * hy;

  const isPortrait = width < height;
  const horizFill = isPortrait ? 0.91 : 0.86;
  const usableVert = isPortrait
    ? Math.min(height * 0.75, Math.max(180, height - 196))
    : Math.min(height * 0.8, Math.max(180, height - 156));
  const zoom = Math.min((width * horizFill) / (2 * maxHorizHalf), usableVert / (2 * maxVertHalf));

  const dx = pos[0] - cx;
  const dy = pos[1] - cy;
  const dz = pos[2] - cz;

  // Camera at iso-se (+1,+1,+1) looking at center: right = (1,0,-1)/sqrt(2), up = (-1,2,-1)/sqrt(6)
  const rightDot = (dx - dz) / Math.SQRT2;
  const upDot = (-dx + 2 * dy - dz) / Math.sqrt(6);

  return {
    x: width / 2 + rightDot * zoom,
    y: height / 2 - upDot * zoom,
  };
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

async function dismissCoverIfVisible(page: Page) {
  const cover = page.getByTestId('zen-cover');
  if (await cover.isVisible()) {
    await page.getByTestId('cover-enter-btn').click();
    await expect(cover).toBeHidden();
  }
}

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

interface SweepLevelSpec {
  id: string;
  preset: 'iso-se';
  expectedMoves: number;
  verifyPortraitBounds?: boolean;
  finaleAct?: 1 | 2 | 3;
}

async function runDeterministicLevelSweep(
  page: Page,
  levels: readonly SweepLevelSpec[],
): Promise<void> {
  const errors: string[] = [];
  const audioRequests: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  page.on('request', (req) => {
    if (req.url().includes('/audio/')) {
      audioRequests.push(req.url());
    }
  });

  await page.goto('/?testMode=1', { waitUntil: 'networkidle' });
  await waitForBridgeReady(page);

  // ?testMode=1 must auto-skip ZenCover and lock day theme
  await expect(page.getByTestId('zen-cover')).toHaveCount(0);
  await expect(page.getByTestId('hud-theme-toggle')).toHaveAttribute('data-theme', 'day');

  for (const lvl of levels) {
    if (lvl.verifyPortraitBounds) {
      await page.setViewportSize({ width: 390, height: 844 });
    }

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

    if (lvl.verifyPortraitBounds) {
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
      const bounds = await page.evaluate(() => window.__GAME_DEBUG__!.getInteractiveScreenBounds());
      expect(bounds).not.toBeNull();
      expect(bounds!.minX).toBeGreaterThanOrEqual(10);
      expect(bounds!.maxX).toBeLessThanOrEqual(380);
      expect(bounds!.minY).toBeGreaterThanOrEqual(hudSafeZone.topSafeY + 4);
      expect(bounds!.maxY).toBeLessThanOrEqual(hudSafeZone.bottomSafeY - 4);
    }

    // ?testMode=1 must never render onboarding bubbles or mechanic tip cards
    await expect(page.getByTestId('onboarding-guide-bubble')).toHaveCount(0);
    await expect(page.getByTestId(`mechanic-tip-card-${lvl.id}`)).toHaveCount(0);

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

    // ?testMode=1 skips the 1200ms victory drawer delay (or enters Finale showcase immediately for Act 3)
    const winDialog = page.getByRole('dialog', { name: '通关结算' });
    if (lvl.finaleAct === 3) {
      // Phase B: FinalePhase strictly hides ordinary WinModal and displays unobstructed showcase bar
      expect(finalState.finalePhase).toBe('showcase');
      await expect(winDialog).toHaveCount(0);
      const showcaseBar = page.getByTestId('finale-showcase-bar');
      await expect(showcaseBar).toBeVisible({ timeout: 2000 });
      await expect(showcaseBar.getByTestId('finale-cleared-summary')).toContainText('/ 40');
      await expect(showcaseBar.getByTestId('finale-stars-summary')).toContainText('/ 120');
    } else {
      await expect(winDialog).toBeVisible({ timeout: 500 });

      if (lvl.id === 'level37') {
        await expect(winDialog.getByRole('button', { name: '开启终章 · 破镜开基' })).toBeVisible();
      }

      if (lvl.finaleAct === 1) {
        const actBanner = winDialog.getByTestId('win-finale-act-banner');
        await expect(actBanner).toBeVisible();
        await expect(actBanner).toContainText('禅塔底层已点亮');
        await expect(winDialog.getByTestId('win-finale-epilogue')).toHaveCount(0);
        await expect(winDialog.getByRole('button', { name: '步入终章·二 · 垂光接霄' })).toBeVisible();
      }

      if (lvl.finaleAct === 2) {
        const actBanner = winDialog.getByTestId('win-finale-act-banner');
        await expect(actBanner).toBeVisible();
        await expect(actBanner).toContainText('禅塔中层已点亮');
        await expect(winDialog.getByTestId('win-finale-epilogue')).toHaveCount(0);
        await expect(winDialog.getByRole('button', { name: '登顶终章·三 · 万象归禅' })).toBeVisible();
      }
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

  expect(audioRequests).toEqual([]);
  expect(errors).toEqual([]);
}

test('Case 1A: deterministic screenshots (L01-L14 initial, active & won) with pixel validation', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await runDeterministicLevelSweep(page, [
    { id: 'level01', preset: 'iso-se', expectedMoves: 2 },
    { id: 'level02', preset: 'iso-se', expectedMoves: 2 },
    { id: 'level03', preset: 'iso-se', expectedMoves: 3 },
    { id: 'level04', preset: 'iso-se', expectedMoves: 4 },
    { id: 'level05', preset: 'iso-se', expectedMoves: 4 },
    { id: 'level06', preset: 'iso-se', expectedMoves: 5 },
    { id: 'level07', preset: 'iso-se', expectedMoves: 2 },
    { id: 'level08', preset: 'iso-se', expectedMoves: 2 },
    { id: 'level09', preset: 'iso-se', expectedMoves: 4 },
    { id: 'level10', preset: 'iso-se', expectedMoves: 4 },
    { id: 'level11', preset: 'iso-se', expectedMoves: 5 },
    { id: 'level12', preset: 'iso-se', expectedMoves: 5 },
    { id: 'level13', preset: 'iso-se', expectedMoves: 4 },
    { id: 'level14', preset: 'iso-se', expectedMoves: 5 },
  ]);
});

test('Case 1B: deterministic screenshots (L15-L28 initial, active & won) with pixel validation', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await runDeterministicLevelSweep(page, [
    { id: 'level15', preset: 'iso-se', expectedMoves: 5 },
    { id: 'level16', preset: 'iso-se', expectedMoves: 5 },
    { id: 'level17', preset: 'iso-se', expectedMoves: 7 },
    { id: 'level18', preset: 'iso-se', expectedMoves: 6 },
    { id: 'level19', preset: 'iso-se', expectedMoves: 3 },
    { id: 'level20', preset: 'iso-se', expectedMoves: 4 },
    { id: 'level21', preset: 'iso-se', expectedMoves: 5 },
    { id: 'level22', preset: 'iso-se', expectedMoves: 5 },
    { id: 'level23', preset: 'iso-se', expectedMoves: 6 },
    { id: 'level24', preset: 'iso-se', expectedMoves: 7 },
    { id: 'level25', preset: 'iso-se', expectedMoves: 6 },
    { id: 'level26', preset: 'iso-se', expectedMoves: 5 },
    { id: 'level27', preset: 'iso-se', expectedMoves: 5 },
    { id: 'level28', preset: 'iso-se', expectedMoves: 7 },
  ]);
});

test('Case 1C: deterministic screenshots (L29-LEc trilogy initial, active & won) + L31-LEc 390x844 anti-clipping', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await runDeterministicLevelSweep(page, [
    { id: 'level29', preset: 'iso-se', expectedMoves: 6 },
    { id: 'level30', preset: 'iso-se', expectedMoves: 8 },
    { id: 'level31', preset: 'iso-se', expectedMoves: 4, verifyPortraitBounds: true },
    { id: 'level32', preset: 'iso-se', expectedMoves: 5, verifyPortraitBounds: true },
    { id: 'level33', preset: 'iso-se', expectedMoves: 7, verifyPortraitBounds: true },
    { id: 'level34', preset: 'iso-se', expectedMoves: 5, verifyPortraitBounds: true },
    { id: 'level35', preset: 'iso-se', expectedMoves: 7, verifyPortraitBounds: true },
    { id: 'level36', preset: 'iso-se', expectedMoves: 7, verifyPortraitBounds: true },
    { id: 'level37', preset: 'iso-se', expectedMoves: 8, verifyPortraitBounds: true },
    { id: 'levelEa', preset: 'iso-se', expectedMoves: 6, verifyPortraitBounds: true, finaleAct: 1 },
    { id: 'levelEb', preset: 'iso-se', expectedMoves: 7, verifyPortraitBounds: true, finaleAct: 2 },
    { id: 'levelEc', preset: 'iso-se', expectedMoves: 10, verifyPortraitBounds: true, finaleAct: 3 },
  ]);
});

test('Case 2: iOS 390x844 split ZenCover -> non-blocking L01 onboarding -> drag & long-press preview -> real clicks solve L01 -> delayed bottom WinModal drawer', async ({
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

  // 1. Cold start displays top/bottom split ZenCover leaving central diorama unobstructed
  const cover = page.getByTestId('zen-cover');
  await expect(cover).toBeVisible();
  await expect(cover).toContainText('棱镜枯山水');
  const topBandBox = await page.getByTestId('cover-top-band').boundingBox();
  const bottomBandBox = await page.getByTestId('cover-bottom-band').boundingBox();
  expect(topBandBox).not.toBeNull();
  expect(bottomBandBox).not.toBeNull();
  const clearCenterRatio = (bottomBandBox!.y - (topBandBox!.y + topBandBox!.height)) / 844;
  expect(clearCenterRatio).toBeGreaterThanOrEqual(0.45);

  const enterBtn = page.getByTestId('cover-enter-btn');
  await expect(enterBtn).toHaveText('入庭解谜');

  await enterBtn.click();
  await expect(cover).toBeHidden();
  await expect(page.getByRole('heading', { name: '初光' })).toBeVisible();
  await expect(page.getByTestId('hud-moves')).toHaveText('0');

  // Lightweight L01 Stage-1 onboarding bubble appears without blocking canvas input
  const guideBubble = page.getByTestId('onboarding-guide-bubble');
  await expect(guideBubble).toBeVisible();
  await expect(guideBubble).toHaveAttribute('data-stage', 'level01-prism');
  await expect(guideBubble).toContainText('点击高亮的棱镜旋转');

  // Wait for smooth camera return to iso-se preset
  await page.waitForTimeout(550);

  // 2. Drag > 20px horizontally to orbit camera without moving player, then drag back to iso-se
  await page.mouse.move(170, 420);
  await page.mouse.down();
  await page.mouse.move(215, 420, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(250);
  await expect(page.getByTestId('hud-moves')).toHaveText('0');

  await page.mouse.move(215, 420);
  await page.mouse.down();
  await page.mouse.move(170, 420, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(450);

  // 3. Long-press L01 prism p1 at (1, 1.45, 2) for >= 350ms: preview capsule appears, release cancels without rotating
  const prismScreen = projectIsoSEPoint([1, 1.45, 2], L01_INTERACTIVE_BOUNDS, 390, 844);
  await page.mouse.move(prismScreen.x, prismScreen.y);
  await page.mouse.down();
  await page.waitForTimeout(380);

  const previewCapsule = page.getByTestId('beam-preview-capsule');
  await expect(previewCapsule).toBeVisible();
  await expect(previewCapsule).toContainText('预演下一转光路');

  await page.mouse.up();
  await expect(previewCapsule).toBeHidden();
  await page.waitForTimeout(220);
  await expect(page.getByTestId('hud-moves')).toHaveText('0');

  // 4. Click prism p1 twice via real screen coordinates -> light bridge materializes -> Stage-2 guide bubble
  await page.mouse.click(prismScreen.x, prismScreen.y);
  await expect(page.getByTestId('hud-moves')).toHaveText('1');
  await page.waitForTimeout(550);

  await page.mouse.click(prismScreen.x, prismScreen.y);
  await expect(page.getByTestId('hud-moves')).toHaveText('2');
  await page.waitForTimeout(450);

  await expect(guideBubble).toHaveAttribute('data-stage', 'level01-goal');
  await expect(guideBubble).toContainText('光藤桥已凝实');

  // 5. Click goal shrine at (5, 2.35, 2) via real screen coordinates to win L01
  const goalScreen = projectIsoSEPoint([5, 2.35, 2], L01_INTERACTIVE_BOUNDS, 390, 844);
  await page.mouse.click(goalScreen.x, goalScreen.y);

  // Onboarding bubble disappears on win; delayed bottom drawer slides in after 1200ms
  await expect(guideBubble).toBeHidden({ timeout: 2500 });
  const winDialog = page.getByRole('dialog', { name: '通关结算' });
  await expect(winDialog).toBeVisible({ timeout: 5000 });
  await expect(winDialog.getByTestId('win-moves-summary')).toContainText('本次 2 步 · 最佳 2 步');
  await expect(winDialog.getByTestId('win-new-best-badge')).toBeVisible();
  await expect(winDialog.getByTestId('win-optimal-badge')).toBeVisible();

  // Bottom drawer occupies only the lower band (~32%-38%), keeping upper diorama exposed
  const drawerBox = await winDialog.boundingBox();
  expect(drawerBox).not.toBeNull();
  expect(drawerBox!.height).toBeLessThanOrEqual(844 * 0.42);
  expect(drawerBox!.y).toBeGreaterThanOrEqual(844 * 0.55);

  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, 'level01-real-input-won.png'),
    animations: 'disabled',
  });

  // 6. Click "下一关" inside WinModal and verify transition to L02, L02 onboarding bubble, and best-moves persistence
  await winDialog.getByRole('button', { name: '下一关' }).click();
  await expect(winDialog).toBeHidden();
  await expect(page.getByRole('heading', { name: '借影' })).toBeVisible();
  await expect(page.getByTestId('hud-moves')).toHaveText('0');
  await expect(page.getByTestId('onboarding-guide-bubble')).toHaveAttribute(
    'data-stage',
    'level02-block',
  );
  const storedBestMoves = await page.evaluate(() =>
    window.localStorage.getItem('helio-terrarium:best-moves-v2'),
  );
  expect(storedBestMoves).toBe(JSON.stringify({ level01: 2 }));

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
  await dismissCoverIfVisible(page);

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

test('Case 4: level persistence + new version.json shows update capsule without auto-reload & skips cover on _v reload', async ({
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
  await dismissCoverIfVisible(page);

  // 1. Switch to level03 via level picker and confirm moves === 0 & localStorage persisted
  await page.getByRole('button', { name: '选关' }).click();
  const levelDialog = page.getByRole('dialog', { name: '选择关卡' });
  await expect(levelDialog).toBeVisible();
  await levelDialog.getByRole('button', { name: /光影流转/ }).click();
  await expect(levelDialog).toBeHidden();

  await expect(page.getByRole('heading', { name: '光影流转' })).toBeVisible();
  await expect(page.getByTestId('hud-moves')).toHaveText('0');
  const storedLevel = await page.evaluate(() =>
    window.localStorage.getItem('helio-terrarium:current-level-v2'),
  );
  expect(storedLevel).toBe('level03');

  // 2. Mock a newer version.json, reload so app restores level03 and runs update check
  await page.route('**/version.json*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ version: 'e2e-next-999', builtAt: '2026-12-25T00:00:00.000Z' }),
    });
  });

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('cover-enter-btn')).toContainText('继续 · 03 关');
  await dismissCoverIfVisible(page);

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

  // 3. Clicking the capsule triggers cache-busted reload, preserves level03, and auto-skips ZenCover once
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
  await expect(page.getByTestId('zen-cover')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '光影流转' })).toBeVisible();
  expect(page.url()).not.toContain('_v=');

  // 4. Verify invalid stored level falls back to level01, and ?testMode=1 ignores localStorage
  await page.unroute('**/version.json*');
  await page.evaluate(() => {
    window.localStorage.setItem('helio-terrarium:current-level-v2', 'invalid-level');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await dismissCoverIfVisible(page);
  await expect(page.getByRole('heading', { name: '初光' })).toBeVisible();

  await page.evaluate(() => {
    window.localStorage.setItem('helio-terrarium:current-level-v2', 'level03');
  });
  await page.goto('/?testMode=1', { waitUntil: 'networkidle' });
  await waitForBridgeReady(page);
  const testModeState = await page.evaluate(() => window.__GAME_DEBUG__!.getState());
  expect(testModeState.levelId).toBe('level01');
  const untouchedStored = await page.evaluate(() =>
    window.localStorage.getItem('helio-terrarium:current-level-v2'),
  );
  expect(untouchedStored).toBe('level03');

  expect(errors).toEqual([]);
});

test('Case 5: 40-level 7-chapter drawer shows /120 stars, Chapter 6, Finale trilogy (LEa-LEc), L31 tip card, and LEa/LEc load', async ({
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
  await dismissCoverIfVisible(page);

  await page.getByRole('button', { name: '选关' }).click();
  const levelDialog = page.getByRole('dialog', { name: '选择关卡' });
  await expect(levelDialog).toBeVisible();

  // Verify dynamic total star counter (40 * 3 = 120), cleared counter (/ 40), and all 7 chapter headings
  const totalStars = levelDialog.getByTestId('drawer-total-stars');
  await expect(totalStars).toHaveText(/^★ \d+ \/ 120$/);
  await expect(levelDialog.getByTestId('drawer-cleared-count')).toHaveText(/^已通 \d+ \/ 40$/);
  await expect(levelDialog).toContainText('第一章');
  await expect(levelDialog).toContainText('第二章');
  await expect(levelDialog).toContainText('第三章');
  await expect(levelDialog).toContainText('第四章');
  await expect(levelDialog).toContainText('垂光秘境');
  await expect(levelDialog).toContainText('第五章');
  await expect(levelDialog).toContainText('玄机巧构');
  await expect(levelDialog).toContainText('第六章');
  await expect(levelDialog).toContainText('游镜禅庭');
  await expect(levelDialog).toContainText('终章');
  await expect(levelDialog).toContainText('万象归禅');

  // Verify new Chapter 1 level & two-digit numbering across chapters up to Chapter 6 L31-L37 and Finale Trilogy (LEa-LEc)
  const l04Option = levelDialog.getByTestId('level-option-level04');
  await l04Option.scrollIntoViewIfNeeded();
  await expect(l04Option).toContainText('04 · 折光双渡');

  const l17Option = levelDialog.getByTestId('level-option-level17');
  await l17Option.scrollIntoViewIfNeeded();
  await expect(l17Option).toContainText('17 · 枯山幻境');
  await expect(l17Option).not.toContainText('017');

  const l30Option = levelDialog.getByTestId('level-option-level30');
  await l30Option.scrollIntoViewIfNeeded();
  await expect(l30Option).toContainText('30 · 双璧贯霄');

  const l37Option = levelDialog.getByTestId('level-option-level37');
  await l37Option.scrollIntoViewIfNeeded();
  await expect(l37Option).toContainText('37 · 玉墨双契');

  const lanterns = levelDialog.getByTestId('finale-pagoda-lanterns');
  await lanterns.scrollIntoViewIfNeeded();
  await expect(lanterns).toBeVisible();
  await expect(levelDialog.getByTestId('finale-lantern-levelEa')).toBeVisible();
  await expect(levelDialog.getByTestId('finale-lantern-levelEb')).toBeVisible();
  await expect(levelDialog.getByTestId('finale-lantern-levelEc')).toBeVisible();

  const lEaOption = levelDialog.getByTestId('level-option-levelEa');
  await lEaOption.scrollIntoViewIfNeeded();
  await expect(lEaOption).toContainText('终章·一 · 破镜开基');
  await expect(lEaOption.getByTestId('drawer-finale-badge')).toBeVisible();

  const lEbOption = levelDialog.getByTestId('level-option-levelEb');
  await lEbOption.scrollIntoViewIfNeeded();
  await expect(lEbOption).toContainText('终章·二 · 垂光接霄');
  await expect(lEbOption.getByTestId('drawer-finale-badge')).toBeVisible();

  const lEcOption = levelDialog.getByTestId('level-option-levelEc');
  await lEcOption.scrollIntoViewIfNeeded();
  await expect(lEcOption).toContainText('终章·三 · 万象归禅');
  await expect(lEcOption.getByTestId('drawer-finale-badge')).toBeVisible();

  const l31Option = levelDialog.getByTestId('level-option-level31');
  await l31Option.scrollIntoViewIfNeeded();
  await expect(l31Option).toContainText('31 · 初移玉镜');

  // Click L31 and confirm level title + first-appearance Mirror Block mechanic tip card render and persist dismissal
  await l31Option.click();
  await expect(levelDialog).toBeHidden();
  await expect(page.getByRole('heading', { name: '初移玉镜' })).toBeVisible();
  await expect(page.getByTestId('hud-moves')).toHaveText('0');

  const tipCard = page.getByTestId('mechanic-tip-card-level31');
  await expect(tipCard).toBeVisible();
  await expect(tipCard).toContainText('游镜石');
  await tipCard.getByTestId('mechanic-tip-dismiss').click();
  await expect(tipCard).toBeHidden();

  const seenTips = await page.evaluate(() =>
    window.localStorage.getItem('helio-terrarium:seen-tips-v2'),
  );
  expect(seenTips).toBe(JSON.stringify(['level31']));

  // Reopen drawer and select Finale Act 1 (levelEa), then Finale Act 3 (levelEc)
  await page.getByRole('button', { name: '选关' }).click();
  await expect(levelDialog).toBeVisible();
  const lEaBtn = levelDialog.getByTestId('level-option-levelEa');
  await lEaBtn.scrollIntoViewIfNeeded();
  await lEaBtn.click();
  await expect(levelDialog).toBeHidden();
  await expect(page.getByRole('heading', { name: '破镜开基' })).toBeVisible();
  await expect(page.getByTestId('hud-moves')).toHaveText('0');

  await page.getByRole('button', { name: '选关' }).click();
  await expect(levelDialog).toBeVisible();
  const lEcBtn = levelDialog.getByTestId('level-option-levelEc');
  await lEcBtn.scrollIntoViewIfNeeded();
  await lEcBtn.click();
  await expect(levelDialog).toBeHidden();
  await expect(page.getByRole('heading', { name: '万象归禅' })).toBeVisible();
  await expect(page.getByTestId('hud-moves')).toHaveText('0');

  expect(errors).toEqual([]);
});

test('Case 6: top 3-state audio toggle & drawer BGM/SFX switches persist on 390x844 and stay isolated in ?testMode=1', async ({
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
  await expect(page.getByTestId('cover-mute-toggle')).toHaveAttribute('data-audio-mode', 'all');
  await dismissCoverIfVisible(page);

  const audioBtn = page.getByTestId('hud-mute-toggle');
  await expect(audioBtn).toBeVisible();
  await expect(audioBtn).toHaveAttribute('data-audio-mode', 'all');
  await expect(audioBtn).toHaveAttribute('aria-pressed', 'false');

  // Ensure button stays inside top 390px viewport without crowding bottom thumb bar
  const box = await audioBtn.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(box!.y).toBeLessThan(120);

  // 1st click: all -> sfx-only (BGM off, SFX on)
  await audioBtn.click();
  await expect(audioBtn).toHaveAttribute('data-audio-mode', 'sfx-only');
  await expect(audioBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('audio-toast')).toContainText('仅音效');
  const storedSfxOnly = await page.evaluate(() => ({
    bgm: window.localStorage.getItem('helio-terrarium:bgm-enabled'),
    sfx: window.localStorage.getItem('helio-terrarium:sfx-enabled'),
  }));
  expect(storedSfxOnly).toEqual({ bgm: 'false', sfx: 'true' });

  // 2nd click: sfx-only -> muted (BGM off, SFX off)
  await audioBtn.click();
  await expect(audioBtn).toHaveAttribute('data-audio-mode', 'muted');
  await expect(audioBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('audio-toast')).toContainText('静音');
  const storedMuted = await page.evaluate(() => ({
    bgm: window.localStorage.getItem('helio-terrarium:bgm-enabled'),
    sfx: window.localStorage.getItem('helio-terrarium:sfx-enabled'),
  }));
  expect(storedMuted).toEqual({ bgm: 'false', sfx: 'false' });

  // Reload and verify muted persists on both ZenCover and HUD
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('cover-mute-toggle')).toHaveAttribute('data-audio-mode', 'muted');
  await dismissCoverIfVisible(page);
  await expect(page.getByTestId('hud-mute-toggle')).toHaveAttribute('data-audio-mode', 'muted');
  await expect(page.getByTestId('hud-mute-toggle')).toHaveAttribute('aria-pressed', 'true');

  // 3rd click: muted -> all (BGM on, SFX on)
  await page.getByTestId('hud-mute-toggle').click();
  await expect(page.getByTestId('hud-mute-toggle')).toHaveAttribute('data-audio-mode', 'all');
  await expect(page.getByTestId('hud-mute-toggle')).toHaveAttribute('aria-pressed', 'false');

  // Drawer independent BGM & SFX switches: disable BGM only and verify persistence across reload
  await page.getByRole('button', { name: '选关' }).click();
  const levelDialog = page.getByRole('dialog', { name: '选择关卡' });
  await expect(levelDialog).toBeVisible();
  const bgmSwitch = levelDialog.getByTestId('drawer-bgm-toggle');
  const sfxSwitch = levelDialog.getByTestId('drawer-sfx-toggle');
  await expect(bgmSwitch).toHaveAttribute('aria-checked', 'true');
  await expect(sfxSwitch).toHaveAttribute('aria-checked', 'true');

  await bgmSwitch.click();
  await expect(bgmSwitch).toHaveAttribute('aria-checked', 'false');
  await expect(sfxSwitch).toHaveAttribute('aria-checked', 'true');
  await levelDialog.getByRole('button', { name: '关闭' }).click();
  await expect(page.getByTestId('hud-mute-toggle')).toHaveAttribute('data-audio-mode', 'sfx-only');

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('cover-mute-toggle')).toHaveAttribute('data-audio-mode', 'sfx-only');
  await dismissCoverIfVisible(page);
  await expect(page.getByTestId('hud-mute-toggle')).toHaveAttribute('data-audio-mode', 'sfx-only');

  // In ?testMode=1, zero /audio/ requests occur, toggle stays forced muted, and localStorage is untouched
  const testModeAudioRequests: string[] = [];
  const onReq = (req: { url: () => string }) => {
    if (req.url().includes('/audio/')) testModeAudioRequests.push(req.url());
  };
  page.on('request', onReq);
  await page.goto('/?testMode=1', { waitUntil: 'networkidle' });
  await waitForBridgeReady(page);
  const testModeAudioBtn = page.getByTestId('hud-mute-toggle');
  await expect(testModeAudioBtn).toHaveAttribute('data-audio-mode', 'muted');
  await expect(testModeAudioBtn).toHaveAttribute('aria-pressed', 'true');
  await testModeAudioBtn.click();
  await expect(testModeAudioBtn).toHaveAttribute('data-audio-mode', 'muted');
  expect(testModeAudioRequests).toEqual([]);
  page.off('request', onReq);

  const untouchedPrefs = await page.evaluate(() => ({
    bgm: window.localStorage.getItem('helio-terrarium:bgm-enabled'),
    sfx: window.localStorage.getItem('helio-terrarium:sfx-enabled'),
  }));
  expect(untouchedPrefs).toEqual({ bgm: 'false', sfx: 'true' });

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

test('Case 7: day/dusk/night theme cycling syncs theme-color meta, persists across reload, and stays locked to day in ?testMode=1', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });

  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await dismissCoverIfVisible(page);

  const getThemeColorMeta = () =>
    page.evaluate(
      () => document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content ?? null,
    );

  const themeBtn = page.getByTestId('hud-theme-toggle');
  await expect(themeBtn).toHaveAttribute('data-theme', 'day');
  expect(await getThemeColorMeta()).toBe('#EDE8DF');

  // Cycle day -> dusk
  await themeBtn.click();
  await expect(themeBtn).toHaveAttribute('data-theme', 'dusk');
  await expect(page.getByTestId('theme-toast')).toContainText('暮色灯影');
  expect(await getThemeColorMeta()).toBe('#4A3642');

  // Cycle dusk -> night
  await themeBtn.click();
  await expect(themeBtn).toHaveAttribute('data-theme', 'night');
  await expect(page.getByTestId('theme-toast')).toContainText('月夜霜庭');
  expect(await getThemeColorMeta()).toBe('#192236');

  const storedNight = await page.evaluate(() =>
    window.localStorage.getItem('helio-terrarium:theme'),
  );
  expect(storedNight).toBe('night');

  // Reload and verify night theme persists immediately (including theme-color meta)
  await page.reload({ waitUntil: 'networkidle' });
  expect(await getThemeColorMeta()).toBe('#192236');
  await dismissCoverIfVisible(page);
  await expect(page.getByTestId('hud-theme-toggle')).toHaveAttribute('data-theme', 'night');

  // ?testMode=1 forces day theme without overwriting stored 'night'
  await page.goto('/?testMode=1', { waitUntil: 'networkidle' });
  await waitForBridgeReady(page);
  await expect(page.getByTestId('hud-theme-toggle')).toHaveAttribute('data-theme', 'day');
  expect(await getThemeColorMeta()).toBe('#EDE8DF');
  const untouchedTheme = await page.evaluate(() =>
    window.localStorage.getItem('helio-terrarium:theme'),
  );
  expect(untouchedTheme).toBe('night');

  expect(errors).toEqual([]);
});

test('Case 8: Phase B Grand Finale dual freeze-frames (35° pagoda & 90° lotus), WinModal mutex, hide-UI/restore, and Rewatch Lotus CTA', async ({
  page,
}) => {
  const errors: string[] = [];
  const audioRequests: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  page.on('request', (req) => {
    if (req.url().includes('/audio/')) audioRequests.push(req.url());
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?testMode=1', { waitUntil: 'networkidle' });
  await waitForBridgeReady(page);

  // Load and solve levelEc deterministically -> auto-enters 'showcase' with WinModal strictly hidden
  await page.evaluate(async () => {
    const dbg = window.__GAME_DEBUG__!;
    dbg.setDeterministicMode(true);
    dbg.loadLevel('levelEc');
    await dbg.waitForIdle(5000);
    for (let i = 0; i < 16; i += 1) {
      if (dbg.getState().isWon) break;
      dbg.applyDebugSolutionStep();
      await dbg.waitForIdle(5000);
    }
  });

  await expect(page.getByRole('dialog', { name: '通关结算' })).toHaveCount(0);
  const showcaseBar = page.getByTestId('finale-showcase-bar');
  await expect(showcaseBar).toBeVisible({ timeout: 3000 });
  await expect(showcaseBar.getByTestId('finale-cleared-summary')).toContainText('/ 40');
  await expect(showcaseBar.getByTestId('finale-stars-summary')).toContainText('/ 120');

  // Wait briefly for lazy FinaleLotusScene chunk to mount and settle two frames
  await page.waitForTimeout(350);
  await page.evaluate(() => window.__GAME_DEBUG__!.waitForIdle(5000));

  // Verify locked B0 90-degree top-down parameters (polar=0.02, brickOpacity=0.04, bloom=1)
  const lotusVisual = await page.evaluate(() => window.__GAME_DEBUG__!.getFinaleVisualState());
  expect(lotusVisual.active).toBe(true);
  expect(lotusVisual.phase).toBe('showcase');
  expect(lotusVisual.polar).toBeCloseTo(0.02, 4);
  expect(lotusVisual.brickOpacity).toBeCloseTo(0.04, 3);
  expect(lotusVisual.bloomProgress).toBeCloseTo(1, 3);

  const lotusAudit = await auditCanvasPixels(page);
  expect(lotusAudit.isAllBlack).toBe(false);
  expect(lotusAudit.isAllWhite).toBe(false);
  expect(lotusAudit.nonBackgroundRatio).toBeGreaterThan(0.1);
  expect(lotusAudit.distinctBuckets).toBeGreaterThan(8);

  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, 'levelEc-finale-lotus-90.png'),
    animations: 'disabled',
  });

  // Jump deterministically to 35-degree 3-tier merged pagoda freeze-frame ('tower')
  await page.evaluate(async () => {
    const dbg = window.__GAME_DEBUG__!;
    dbg.setFinalePhase('tower');
    await dbg.waitForIdle(5000);
  });
  await page.waitForTimeout(150);

  await expect(page.getByRole('dialog', { name: '通关结算' })).toHaveCount(0);
  await expect(page.getByTestId('finale-skip-btn')).toBeVisible();
  const towerVisual = await page.evaluate(() => window.__GAME_DEBUG__!.getFinaleVisualState());
  expect(towerVisual.active).toBe(true);
  expect(towerVisual.phase).toBe('tower');
  expect(towerVisual.topFactor).toBeCloseTo(0, 3);
  expect(towerVisual.brickOpacity).toBeCloseTo(1, 3);
  expect(towerVisual.bloomProgress).toBe(0);

  const towerAudit = await auditCanvasPixels(page);
  expect(towerAudit.isAllBlack).toBe(false);
  expect(towerAudit.isAllWhite).toBe(false);
  expect(towerAudit.nonBackgroundRatio).toBeGreaterThan(0.1);

  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, 'levelEc-finale-tower-35.png'),
    animations: 'disabled',
  });

  // Click Skip button -> returns directly to 'showcase'
  await page.getByTestId('finale-skip-btn').click();
  await expect(showcaseBar).toBeVisible();

  // Click Hide UI -> enters 'hidden' wallpaper mode (bar hidden, low-opacity restore icon visible)
  await page.getByTestId('finale-hide-ui-btn').click();
  await expect(showcaseBar).toHaveCount(0);
  const restoreBtn = page.getByTestId('finale-restore-ui-btn');
  await expect(restoreBtn).toBeVisible();

  // Short tap blank canvas restores 'showcase'
  await page.mouse.click(195, 340);
  await expect(showcaseBar).toBeVisible();

  // Hide UI again and verify corner restore icon button restores 'showcase'
  await page.getByTestId('finale-hide-ui-btn').click();
  await expect(showcaseBar).toHaveCount(0);
  await restoreBtn.click();
  await expect(showcaseBar).toBeVisible();

  // Open level drawer -> verify unlocked "重赏莲华" button is visible and works even from level01
  await page.getByTestId('finale-open-drawer-btn').click();
  const levelDialog = page.getByRole('dialog', { name: '选择关卡' });
  await expect(levelDialog).toBeVisible();
  const rewatchBtn = levelDialog.getByTestId('drawer-rewatch-lotus-btn');
  await rewatchBtn.scrollIntoViewIfNeeded();
  await expect(rewatchBtn).toBeVisible();
  await expect(rewatchBtn).toContainText('重赏莲华');

  // Load level01, reopen drawer, launch "重赏莲华"
  const l01Option = levelDialog.getByTestId('level-option-level01');
  await l01Option.scrollIntoViewIfNeeded();
  await l01Option.click();
  await expect(levelDialog).toBeHidden();
  await expect(page.getByRole('heading', { name: '初光' })).toBeVisible();

  await page.getByRole('button', { name: '选关' }).click();
  await expect(levelDialog).toBeVisible();
  await rewatchBtn.scrollIntoViewIfNeeded();
  await rewatchBtn.click();
  await expect(levelDialog).toBeHidden();
  await expect(showcaseBar).toBeVisible();
  await expect(page.getByRole('dialog', { name: '通关结算' })).toHaveCount(0);

  expect(audioRequests).toEqual([]);
  expect(errors).toEqual([]);
});
