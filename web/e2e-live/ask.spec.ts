/** The one flow the static checks cannot cover: a real question asked through the real server, watched to its
 * verdict. What "Show the exact prompt" shows is compared with the requests.jsonl the run wrote. */

import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { FILES, type RequestRow } from '../src/api/types';
import { copy } from '../src/copy';
import { watchErrors } from '../e2e/support';

const QUESTION = 'How much can I contribute to an IRA in 2024?';
const RUNS = new URL('../../runs/', import.meta.url);

function recorded(runId: string, path: string): RequestRow {
  const lines = readFileSync(new URL(`${runId}/${path}`, RUNS), 'utf-8').trim().split('\n');
  return JSON.parse(lines[0]) as RequestRow;
}
const messageOf = (row: RequestRow, role: string): string =>
  row.messages.filter((m) => m.role === role).map((m) => m.content).join('\n\n');

test('a question asked on local Ollama runs to a verdict, with the exact prompts of that run', async ({ page }) => {
  const errors = watchErrors(page);
  const shot = (name: string) => page.screenshot({ path: `e2e/screenshots/live/${name}.png`, fullPage: true });
  await page.goto('./#/live');
  await expect(page.getByTestId('running-now').first()).toBeVisible();
  await expect(page.getByTestId('static-banner')).toHaveCount(0);

  await page.getByTestId('run-on').getByRole('radio', { name: copy.models.choice.ollama }).check();
  await page.getByTestId('ask-question').fill(QUESTION);
  await page.getByTestId('ask-submit').click();
  await expect(page).toHaveURL(/#\/live\/[^/]+_ask$/);
  const runId = decodeURIComponent(new URL(page.url()).hash.split('/')[2]);
  console.log(`live run: ${runId}`);

  const view = page.getByTestId('view-live');
  await expect(view).toContainText(copy.ask.started);
  await expect(page.getByTestId('ask-submit')).toBeDisabled();
  await expect(page.locator('[data-testid="stage-step"][data-status="running"]')).toHaveCount(1, { timeout: 60_000 });
  await expect(page.locator('[data-testid="stage-step"][data-status="done"]').first()).toBeVisible();
  await expect(page.getByTestId('result-card')).toHaveCount(0);
  await shot('live-running');

  await expect(page.locator('[data-testid="stage-step"][data-status="done"]')).toHaveCount(6, { timeout: 14 * 60_000 });
  const card = page.getByTestId('result-card');
  await expect(card).toContainText(QUESTION);
  const verdict = await card.getByTestId('verdict-stamp').getAttribute('data-verdict');
  expect(['delivered', 'blocked']).toContain(verdict);
  const headline = (await card.getByTestId('card-headline').textContent()) ?? '';
  expect(headline.length).toBeGreaterThan(10);
  console.log(`live verdict: ${verdict} | ${headline}`);
  await expect(page.locator(`[data-testid="run-row"][data-run-id="${runId}"]`)).toContainText(copy.stageStatus.done);
  await expect(card.getByTestId('run-badge').last()).toHaveAttribute('data-provider-kind', 'ollama');

  await page.getByTestId('show-prompt').click();
  for (const [testId, path] of [
    ['prompt-advisor', FILES.advisorRequests],
    ['prompt-judge', FILES.judgeRequests],
  ] as const) {
    const row = recorded(runId, path);
    const section = page.getByTestId(testId);
    expect(await section.getByTestId('prompt-system').first().evaluate((el) => el.textContent)).toBe(messageOf(row, 'system'));
    await section.getByRole('tab', { name: copy.card.user }).first().click();
    const user = await section.getByTestId('prompt-user').first().locator('pre').first().evaluate((el) => el.textContent);
    expect(user).toBe(row.messages.find((m) => m.role === 'user')!.content);
    expect(user).toContain(QUESTION);
  }
  await shot('live-done');
  expect(errors).toEqual([]);
});
