import { expect, test } from '@playwright/test';
import { copy, staticBanner } from '../src/copy';
import { VIEWS } from '../src/model/route';
import { day } from '../src/model/runs';
import { allRunsLocal } from '../src/model/provider';
import { exportedModels, exportedRuns, loadJson } from '../src/testing/exported';
import type { MetaBody } from '../src/api/types';
import { expectNoHorizontalScroll, open, shot } from './support';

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
