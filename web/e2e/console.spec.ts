import { expect, test } from '@playwright/test';
import { copy, evidenceLine, proofCaveat, proofDecisions, proofJudgeOnly, staticBanner } from '../src/copy';
import { pickReplay, resultCards, thresholdOf } from '../src/model/cards';
import { VIEWS } from '../src/model/route';
import { day } from '../src/model/runs';
import { DWELL_MS, REPLAY_MS } from '../src/model/scene';
import { allRunsLocal } from '../src/model/provider';
import { exampleDetail, exportedDataset, exportedModels, exportedRuns, loadJson } from '../src/testing/exported';
import type { MetaBody } from '../src/api/types';
import { countFrames, expectNoHorizontalScroll, open, rafCount, shot } from './support';

const meta = loadJson<MetaBody>('meta.json');
const models = exportedModels();

test.describe('shell', () => {
  test('opens on Overview in static mode with the snapshot banner', async ({ page }) => {
    const errors = await open(page, '');
    await expect(page.getByTestId('view-overview')).toBeVisible();
    await expect(page.getByTestId('static-banner')).toContainText(staticBanner(day(meta.exported_at)));
    await expect(page.getByTestId('running-now')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('every view opens from the nav with no console error and no horizontal scroll', async ({ page }, info) => {
    const errors = await open(page, '');
    for (const view of VIEWS) {
      const link = page.getByRole('navigation').getByRole('link', { name: copy.nav[view], exact: true });
      await link.click();
      await expect(page.getByTestId(`view-${view}`)).toBeVisible();
      await expect(link).toHaveAttribute('aria-current', 'page');
      await expectNoHorizontalScroll(page);
    }
    await shot(page, info, 'shell');
    expect(errors).toEqual([]);
  });

  test('the models strip names the two models hosted on NVIDIA', async ({ page }) => {
    await open(page, '');
    const strip = page.getByTestId('models-strip').first();
    await expect(strip).toContainText(copy.models.title);
    await expect(strip).toContainText(models.profiles.nvidia.advisor_model);
    await expect(strip).toContainText(models.profiles.nvidia.judge_model);
    // honesty: the build target never stands alone when every run in the snapshot was local
    await expect(strip.getByTestId('all-local')).toHaveCount(allRunsLocal(exportedRuns()) ? 1 : 0);
  });

  test('the skip link is the first focus stop, with a visible focus ring', async ({ page }) => {
    await open(page, '');
    await page.keyboard.press('Tab');
    const focused = page.locator(':focus');
    await expect(focused).toHaveText(copy.a11y.skip);
    expect(await focused.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
  });
});

test.describe('scene', () => {
  test('stays still while idle, replays once, then stops drawing', async ({ page }, info) => {
    await countFrames(page);
    await open(page, '');
    const scene = page.getByTestId('scene');
    await expect(scene).toHaveAttribute('data-phase', 'idle');
    await page.waitForTimeout(1500);
    const idleStart = await rafCount(page);
    await page.waitForTimeout(1000);
    expect(await rafCount(page)).toBe(idleStart);
    // The 3D scene itself must be what is checked and shot: headless Chromium draws WebGL through SwiftShader.
    await expect(scene).toHaveAttribute('data-renderer', 'webgl');
    await expect(scene.getByTestId('station-label')).toHaveCount(4);
    await page.getByTestId('hero-replay').click();
    await expect(scene).toHaveAttribute('data-phase', 'playing');
    // Mid-rest shots: wait until the slip has settled at the station (not a fixed sleep, which drifts under
    // software WebGL), then shoot the viewport only, part-way through the station's own action.
    await expect(scene).toHaveAttribute('data-at', 'comb', { timeout: REPLAY_MS });
    await page.waitForTimeout(DWELL_MS / 4);
    await shot(page, info, 'scene-comb', false);
    await expect(scene).toHaveAttribute('data-at', 'dials', { timeout: REPLAY_MS });
    await page.waitForTimeout(DWELL_MS / 4);
    await shot(page, info, 'scene-dials', false);
    await expect(scene).toHaveAttribute('data-phase', 'done', { timeout: REPLAY_MS + 3000 });
    await page.waitForTimeout(500);
    const doneStart = await rafCount(page);
    await page.waitForTimeout(1000);
    expect(await rafCount(page)).toBe(doneStart);
    await shot(page, info, 'scene-done');
  });

  test('reduced motion draws the SVG path and jumps to the end', async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, '');
    const scene = page.getByTestId('scene');
    await expect(scene).toHaveAttribute('data-renderer', 'svg');
    await page.getByTestId('hero-replay').click();
    await expect(scene).toHaveAttribute('data-phase', 'done');
    await expectNoHorizontalScroll(page);
    await shot(page, info, 'scene-svg');
  });

  test('no WebGL draws the SVG path', async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext as (...args: unknown[]) => unknown;
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
        value(this: HTMLCanvasElement, type: string, ...args: unknown[]) {
          return type.startsWith('webgl') ? null : original.call(this, type, ...args);
        },
      });
    });
    await open(page, '');
    await expect(page.getByTestId('scene')).toHaveAttribute('data-renderer', 'svg');
  });

  test('the stations carry their sentences', async ({ page }) => {
    await open(page, '');
    const scene = page.getByTestId('scene');
    for (const sentence of [copy.stages.retrieve, copy.stages.hardFail, copy.stages.judge, copy.stages.gate, copy.stages.audit]) {
      await expect(scene).toContainText(sentence);
    }
  });
});

test.describe('overview', () => {
  const example = exampleDetail();
  const m = example.metrics!;
  const replay = pickReplay(resultCards(example, thresholdOf(example, models)))!;
  const dataset = exportedDataset();

  test('tells the story top to bottom with numbers read from data', async ({ page }, info) => {
    const errors = await open(page, '');
    const view = page.getByTestId('view-overview');
    await expect(view.getByRole('heading', { level: 1 })).toHaveText(copy.hero.title);
    await expect(page.getByTestId('hero-replay')).toBeInViewport();
    if (info.project.name === 'desktop') await expect(page.getByTestId('scene')).toBeInViewport(); // first screen
    await expect(view).toContainText(evidenceLine(dataset.excerpts.length, dataset.conversations.length));
    const proof = page.getByTestId('proof-decisions');
    await expect(proof).toContainText(`${proofDecisions(m.decision.agree, m.decision.compared)} ${proofCaveat(m.n)}`);
    await expect(proof).toContainText(proofJudgeOnly(m.decision_judge_only.agree, m.decision_judge_only.compared));
    await expect(proof).toContainText(m.caveat);
    await expectNoHorizontalScroll(page);
    await shot(page, info, 'overview');
    expect(errors).toEqual([]);
  });

  test('replays a blocked answer to its stamp, reason and three scores', async ({ page }, info) => {
    await open(page, '');
    await page.getByTestId('hero-replay').click();
    const stamp = page.getByTestId('verdict-stamp');
    await expect(stamp).toHaveAttribute('data-verdict', 'blocked', { timeout: 12_000 });
    await expect(stamp).toContainText(copy.verdict.blocked);
    await expect(stamp.locator('svg')).toHaveCount(1);
    await expect(page.getByTestId('card-headline')).toHaveText(replay.headline);
    for (const s of replay.scores) await expect(page.getByTestId(`score-${s.dimension}`)).toContainText(String(s.score));
    await shot(page, info, 'overview-replayed');
  });

  test('"Ask your own" opens the Live run view', async ({ page }) => {
    await open(page, '');
    await page.getByTestId('hero-ask').click();
    await expect(page.getByTestId('view-live')).toBeVisible();
  });
});
