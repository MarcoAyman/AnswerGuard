import { expect, type Page, type TestInfo } from '@playwright/test';

/** Console errors and uncaught page errors of one page; start watching before page.goto. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** Opens a hash route of the static build and waits until the snapshot's data is on screen. */
export async function open(page: Page, hash: string): Promise<string[]> {
  const errors = watchErrors(page);
  await page.goto(`./${hash}`);
  await expect(page.getByTestId('static-banner')).toBeVisible();
  return errors;
}

export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

/** A headless full-page capture wraps past about 8192 px, so a taller page is shot in parts: name-1, name-2... */
const PART = 6000;

export async function shot(page: Page, info: TestInfo, name: string, fullPage = true): Promise<void> {
  const path = (suffix: string) => `e2e/screenshots/${info.project.name}/${name}${suffix}.png`;
  const size = await page.evaluate(() => ({ w: document.documentElement.clientWidth, h: document.documentElement.scrollHeight }));
  if (!fullPage || size.h <= 8000) {
    await page.screenshot({ path: path(''), fullPage });
    return;
  }
  for (let y = 0, n = 1; y < size.h; y += PART, n += 1) {
    await page.screenshot({ path: path(`-${n}`), fullPage: true, clip: { x: 0, y, width: size.w, height: Math.min(PART, size.h - y) } });
  }
}

/** One element, whole. For pages taller than the 8192 px a headless full-page capture can hold before it wraps. */
export async function shotOf(page: Page, info: TestInfo, name: string, testId: string): Promise<void> {
  await page.getByTestId(testId).first().screenshot({ path: `e2e/screenshots/${info.project.name}/${name}.png` });
}

/** The 3D scene has drawn its first frame and placed its labels (software WebGL takes a moment). */
export async function sceneDrawn(page: Page): Promise<void> {
  const scene = page.getByTestId('scene');
  if ((await scene.getAttribute('data-renderer')) === 'webgl') await expect(scene.getByTestId('station-label')).toHaveCount(4);
}

/** Counts requestAnimationFrame calls from page load on; read with rafCount(). */
export async function countFrames(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __raf: number };
    w.__raf = 0;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => {
      w.__raf += 1;
      return raf(cb);
    };
  });
}

export const rafCount = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __raf: number }).__raf);
