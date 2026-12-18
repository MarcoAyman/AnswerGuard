/** States the snapshot has no run for: a failed run, a running run, files changed after the run, and a run from
 * before prompts were recorded. The console is put in live mode by answering /api/* from the test, with bodies cut
 * from the real exported runs, so nothing here is an invented verdict. */

import { expect, test, type Page } from '@playwright/test';
import { FILES, type RunDetail, type StageEntry } from '../src/api/types';
import { PROMPTS_RECORDED_SINCE, copy, promptNotRecorded, runFailed } from '../src/copy';
import { allDetails, exampleDetail, exportedAudit, exportedDataset, exportedModels, exportedRuns } from '../src/testing/exported';
import { expectNoHorizontalScroll, sceneDrawn, shot, watchErrors } from './support';

const ask = allDetails().find((d) => d.summary.kind === 'ask' && d.summary.n_items === 1)!;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The ask run as it stood when the given stage was the last one reached: later stages have no manifest and no
 * files, and the summary has no outcome yet. */
function cutAt(id: string, stage: number, status: 'running' | 'failed', error: string | null): RunDetail {
  const d = clone(ask);
  d.stages = d.stages.map((s): StageEntry =>
    s.number < stage ? s : { ...s, status: s.number === stage ? status : 'pending', manifest: null },
  );
  const later = d.stages.filter((s) => s.number >= stage).map((s) => `stage${s.number}-${s.name}/`);
  d.files = Object.fromEntries(Object.entries(d.files).filter(([path]) => !later.some((p) => path.startsWith(p))));
  d.summary = { ...d.summary, id, status, error, n_items: null, n_delivered: null, n_blocked: null, duration_s: 12.4 };
  return d;
}

const ERROR = 'ReadTimeout: the judge model did not answer within 120 s';
const failed = cutAt('20261217-150000_ask', 4, 'failed', ERROR);
const running = cutAt('20261217-150500_ask', 4, 'running', null);

const changed = clone(exampleDetail());
changed.summary = { ...changed.summary, id: '20261217-151000_eval', is_example: false };
changed.integrity_failures = [FILES.rules, FILES.judgeRequests];
for (const path of changed.integrity_failures) delete changed.files[path];

const old = clone(ask);
old.summary = { ...old.summary, id: '20261201-090000_ask', started_at: '2026-12-01T08:00:00.000000Z' };
delete old.files[FILES.advisorRequests];
delete old.files[FILES.judgeRequests];

const mocked = [running, failed, changed, old];

async function live(page: Page, hash: string): Promise<string[]> {
  const errors = watchErrors(page);
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/health') return route.fulfill(json({ ok: true, version: 'test' }));
    if (path === '/api/models') return route.fulfill(json({ ...exportedModels(), ollama_reachable: true }));
    if (path === '/api/dataset') return route.fulfill(json(exportedDataset()));
    if (path === '/api/audit') return route.fulfill(json(exportedAudit()));
    if (path === '/api/runs') return route.fulfill(json([...mocked.map((d) => d.summary), ...exportedRuns()]));
    const id = decodeURIComponent(path.replace('/api/runs/', ''));
    const detail = mocked.find((d) => d.summary.id === id) ?? allDetails().find((d) => d.summary.id === id);
    return detail ? route.fulfill(json(detail)) : route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
  await page.goto(`./${hash}`);
  await expect(page.getByTestId('running-now').first()).toBeVisible();
  return errors;
}

test.describe('states the snapshot does not hold', () => {
  test('live mode: asking is on, and a provider that cannot run says why', async ({ page }) => {
    await live(page, `#/live/${failed.summary.id}`);
    await expect(page.getByTestId('static-banner')).toHaveCount(0);
    await expect(page.getByTestId('ask-question')).toBeEnabled();
    const runOn = page.getByTestId('run-on');
    await expect(runOn.getByRole('radio', { name: copy.models.choice.nvidia })).toBeDisabled();
    await expect(runOn).toContainText(copy.models.noKey);
    await expect(runOn.getByRole('radio', { name: copy.models.choice.ollama })).toBeEnabled();
    await expect(page.getByTestId('ask-submit')).toBeDisabled();
    await page.getByTestId('ask-question').fill('How much can I contribute to an IRA in 2024?');
    await expect(page.getByTestId('ask-submit')).toBeEnabled();
  });

  test('a failed run shows the stages it finished, where it stopped and the error, and no verdict', async ({ page }, info) => {
    const errors = await live(page, `#/live/${failed.summary.id}`);
    const steps = page.getByTestId('stage-step');
    await expect(steps).toHaveCount(6);
    expect(await steps.evaluateAll((els) => els.map((el) => el.getAttribute('data-status')))).toEqual([
      'done', 'done', 'done', 'done', 'failed', 'pending',
    ]);
    const stop = page.getByTestId('stage-error');
    await expect(stop).toContainText(runFailed(copy.stageTitle.judge));
    await expect(stop).toContainText(ERROR);
    await expect(page.getByTestId('result-card')).toHaveCount(0);
    await expect(page.getByTestId('verdict-stamp')).toHaveCount(0);
    await expectNoHorizontalScroll(page);
    await shot(page, info, 'state-failed');
    expect(errors).toEqual([]);
  });

  test('a running run shows one running stage, no card yet, and nothing that loops', async ({ page }, info) => {
    const errors = await live(page, `#/live/${running.summary.id}`);
    await expect(page.locator('[data-testid="stage-step"][data-status="running"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="stage-step"][data-status="running"]')).toContainText(copy.stages.judge);
    await expect(page.getByTestId('result-card')).toHaveCount(0);
    await expect(page.getByTestId('stage-error')).toHaveCount(0);
    const animated = await page.evaluate(() =>
      [...document.querySelectorAll('*')].filter((el) => getComputedStyle(el).animationIterationCount === 'infinite').length,
    );
    expect(animated).toBe(0);
    await expectNoHorizontalScroll(page);
    await shot(page, info, 'state-running');
    expect(errors).toEqual([]);
  });

  test('files changed after a run are named, and what they held is not shown', async ({ page }, info) => {
    const errors = await live(page, `#/live/${changed.summary.id}/T-FIN-007`);
    const note = page.getByTestId('integrity-note');
    await expect(note).toContainText(copy.run.integrityNote);
    for (const path of changed.integrity_failures) await expect(note).toContainText(path);
    const card = page.getByTestId('result-card');
    await expect(card.locator('[data-testid^="excerpt-"]').first()).toContainText(copy.run.changed);
    await page.getByTestId('show-prompt').click();
    await expect(page.getByTestId('prompt-judge')).toContainText(copy.run.changed);
    await expect(page.getByTestId('prompt-system')).toHaveCount(0);
    await sceneDrawn(page);
    await expectNoHorizontalScroll(page);
    await shot(page, info, 'state-integrity');
    expect(errors).toEqual([]);
  });

  test('a run from before prompts were recorded says so, and rebuilds none', async ({ page }, info) => {
    const errors = await live(page, `#/live/${old.summary.id}`);
    await page.getByTestId('show-prompt').click();
    const notes = page.getByTestId('prompt-not-recorded');
    await expect(notes).toHaveCount(2);
    await expect(notes.first()).toHaveText(promptNotRecorded(PROMPTS_RECORDED_SINCE));
    await expect(page.getByTestId('prompt-system')).toHaveCount(0);
    await sceneDrawn(page);
    await shot(page, info, 'state-prompt-not-recorded');
    expect(errors).toEqual([]);
  });
});
