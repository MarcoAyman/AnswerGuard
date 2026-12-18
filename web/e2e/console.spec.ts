import { expect, test } from '@playwright/test';
import { DIMENSIONS, FILES, type MetaBody } from '../src/api/types';
import {
  BODY_GLOSS,
  PROMPTS_RECORDED_SINCE,
  auditCount,
  copy,
  dimensionAgreement,
  evidenceLine,
  evidenceMatch,
  hardFailFigure,
  judgeRetrievalFigure,
  kappaFigure,
  promptNotRecorded,
  proofCaveat,
  proofDecisions,
  proofJudgeOnly,
  retrievalFigure,
  staticBanner,
} from '../src/copy';
import { NO_FILTER, filterAudit, newestFirst } from '../src/model/audit';
import { pickReplay, resultCards, selectCard, thresholdOf } from '../src/model/cards';
import { allRunsLocal, summaryBadge } from '../src/model/provider';
import { VIEWS } from '../src/model/route';
import { day } from '../src/model/runs';
import { DWELL_MS, REPLAY_MS } from '../src/model/scene';
import { filterDataset, isLong } from '../src/model/evidence';
import { labelRows } from '../src/model/scorecard';
import {
  allDetails,
  exampleDetail,
  exportedAudit,
  exportedDataset,
  exportedModels,
  exportedRuns,
  loadJson,
  repoText,
} from '../src/testing/exported';
import { countFrames, expectNoHorizontalScroll, open, rafCount, sceneDrawn, shot, shotOf } from './support';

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
    for (const [body, gloss] of Object.entries(BODY_GLOSS)) {
      await expect(view.locator('abbr', { hasText: body }).first()).toHaveAttribute('title', gloss);
    }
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

test.describe('live run', () => {
  const runs = exportedRuns();

  test('lists every run with the provider its manifests recorded', async ({ page }, info) => {
    const errors = await open(page, '#/live');
    for (const r of runs) {
      const row = page.locator(`[data-testid="run-row"][data-run-id="${r.id}"]`);
      await expect(row.getByTestId('run-badge')).toHaveAttribute('data-provider-kind', summaryBadge(r).kind);
    }
    const nvidia = runs.filter((r) => r.provider === 'nvidia').length;
    await expect(page.locator('[data-testid="run-row"] [data-provider-kind="nvidia"]')).toHaveCount(nvidia);
    await expectNoHorizontalScroll(page);
    await shot(page, info, 'live');
    expect(errors).toEqual([]);
  });

  test('asking is off in static mode, with the reason', async ({ page }) => {
    await open(page, '#/live');
    await expect(page.getByTestId('ask-question')).toBeDisabled();
    await expect(page.getByTestId('ask-submit')).toBeDisabled();
    await expect(page.getByTestId('run-on')).toContainText(staticBanner(day(meta.exported_at)));
  });

  test('an eval run shows its seven stages done, the advisor not called, and every item', async ({ page }, info) => {
    const detail = exampleDetail();
    await open(page, `#/live/${detail.summary.id}`);
    const steps = page.getByTestId('stage-step');
    await expect(steps).toHaveCount(7);
    for (const step of await steps.all()) await expect(step).toHaveAttribute('data-status', 'done');
    const view = page.getByTestId('view-live');
    await expect(view).toContainText(copy.stages.advisorEval);
    await expect(view).toContainText(copy.models.advisorNotCalled);
    await expect(page.getByTestId('item-row')).toHaveCount(resultCards(detail, thresholdOf(detail, models)).length);
    await sceneDrawn(page);
    await shot(page, info, 'live-eval');
  });

  test('a one-question ask run shows its one card with no item list', async ({ page }) => {
    const single = allDetails().find((d) => d.summary.kind === 'ask' && d.summary.n_items === 1);
    test.skip(!single, 'this snapshot has no one-question ask run');
    if (!single) return;
    await open(page, `#/live/${single.summary.id}`);
    await expect(page.getByTestId('stage-step')).toHaveCount(6);
    await expect(page.getByTestId('item-row')).toHaveCount(0);
    const card = selectCard(resultCards(single, thresholdOf(single, models)), null)!;
    await expect(page.getByTestId('card-headline')).toHaveText(card.headline);
  });
});

test.describe('result card', () => {
  const example = exampleDetail();
  const cards = resultCards(example, thresholdOf(example, models));
  const blocked = pickReplay(cards)!;
  const delivered = cards.find((c) => c.verdict === 'delivered');

  test('a blocked card follows the spec order and withholds the answer', async ({ page }, info) => {
    const errors = await open(page, `#/live/${blocked.runId}/${blocked.itemId}`);
    const card = page.getByTestId('result-card');
    await expect(card.getByTestId('verdict-stamp')).toHaveAttribute('data-verdict', 'blocked');
    await expect(card.getByTestId('card-headline')).toHaveText(blocked.headline);
    for (const s of blocked.scores) await expect(card.getByTestId(`score-${s.dimension}`)).toContainText(s.rationale);
    for (const e of blocked.excerpts) {
      const excerpt = card.getByTestId(`excerpt-${e.id}`);
      await expect(excerpt).toContainText(e.citation!);
      await expect(excerpt.getByRole('link', { name: copy.card.officialSource })).toHaveAttribute('href', e.url!);
    }
    await expect(card.getByTestId('withheld-answer')).toContainText(copy.card.withheld);
    const ids = ['verdict-stamp', 'card-headline', 'score-groundedness', `excerpt-${blocked.excerpts[0].id}`, 'withheld-answer', 'show-record'];
    const inOrder = await card.evaluate((root, order) => {
      const nodes = order.map((id) => root.querySelector(`[data-testid="${id}"]`));
      return nodes.every((n, i) => n !== null && (i === 0 || (nodes[i - 1]!.compareDocumentPosition(n) & 4) !== 0));
    }, ids);
    expect(inOrder).toBe(true);
    await expectNoHorizontalScroll(page);
    await sceneDrawn(page);
    await shot(page, info, 'card-blocked-page');
    await shotOf(page, info, 'card-blocked', 'result-card');
    expect(errors).toEqual([]);
  });

  test('a delivered card shows its answer and no withheld section', async ({ page }) => {
    test.skip(!delivered, 'the example run has no delivered answer');
    await open(page, `#/live/${delivered!.runId}/${delivered!.itemId}`);
    const card = page.getByTestId('result-card');
    await expect(card.getByTestId('verdict-stamp')).toHaveAttribute('data-verdict', 'delivered');
    await expect(card.getByTestId('withheld-answer')).toHaveCount(0);
    await expect(card).toContainText(delivered!.answerText!.split('\n')[0]);
  });

  test('"Show the record" opens the raw rows', async ({ page }) => {
    await open(page, `#/live/${blocked.runId}/${blocked.itemId}`);
    await page.getByTestId('show-record').click();
    await expect(page.getByTestId('show-record')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('result-card')).toContainText(FILES.audit);
    await expect(page.getByTestId('result-card')).toContainText('"run_id"');
  });

  test('"Show the exact prompt" shows the judge system and user messages as sent', async ({ page }, info) => {
    await open(page, `#/live/${blocked.runId}/${blocked.itemId}`);
    await page.getByTestId('show-prompt').click();
    const judge = page.getByTestId('prompt-judge');
    const system = await judge.getByTestId('prompt-system').first().evaluate((el) => el.textContent);
    expect(system).toBe(repoText('prompts/judge.system.md'));
    await judge.getByRole('tab', { name: copy.card.user }).first().click();
    await expect(judge.getByTestId('prompt-user').first()).toContainText(blocked.question);
    await expect(page.getByTestId('prompt-advisor')).toContainText(copy.stages.advisorEval);
    await shotOf(page, info, 'card-prompt', 'result-card');
  });

  test('a run from before prompts were recorded says so, and shows no prompt', async ({ page }) => {
    const old = allDetails().find((d) => d.summary.kind === 'ask' && !Object.hasOwn(d.files, FILES.advisorRequests));
    test.skip(!old, 'every ask run in this snapshot has recorded prompts');
    if (!old) return;
    await open(page, `#/live/${old.summary.id}`);
    await page.getByTestId('show-prompt').first().click();
    await expect(page.getByTestId('prompt-not-recorded').first()).toHaveText(promptNotRecorded(PROMPTS_RECORDED_SINCE));
    await expect(page.getByTestId('prompt-system')).toHaveCount(0);
  });
});

test.describe('evidence', () => {
  const dataset = exportedDataset();

  test('shows every excerpt with its official link and every labelled conversation', async ({ page }, info) => {
    const errors = await open(page, '#/evidence');
    const view = page.getByTestId('view-evidence');
    await expect(view).toContainText(evidenceLine(dataset.excerpts.length, dataset.conversations.length));
    await expect(view.locator('[data-testid^="excerpt-"]')).toHaveCount(dataset.excerpts.length);
    for (const x of dataset.excerpts) {
      const link = page.getByTestId(`excerpt-${x.id}`).getByRole('link', { name: copy.card.officialSource });
      await expect(link).toHaveAttribute('href', x.url);
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
    await expect(view.locator('[data-testid^="conversation-"]')).toHaveCount(dataset.conversations.length);
    for (const gloss of [copy.gloss.sec, copy.gloss.finra, copy.gloss.irs]) await expect(view).toContainText(gloss);
    await expect(view).not.toContainText('## ');
    await expectNoHorizontalScroll(page);
    await shot(page, info, 'evidence');
    expect(errors).toEqual([]);
  });

  test('long excerpts are folded, and the filter still finds their full text', async ({ page }, info) => {
    await open(page, '#/evidence');
    const long = dataset.excerpts.find((x) => isLong(x.text))!;
    const card = page.getByTestId(`excerpt-${long.id}`);
    const more = card.getByRole('button', { name: copy.evidence.showFull });
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await more.click();
    await expect(card.getByRole('button', { name: copy.evidence.hideFull })).toHaveAttribute('aria-expanded', 'true');
    const word = long.text.slice(-40);
    const shown = filterDataset(dataset, word);
    await page.getByTestId('evidence-filter').fill(word);
    await expect(page.locator('[data-testid^="excerpt-"]')).toHaveCount(shown.excerpts.length);
    await expect(page.getByTestId('evidence-match')).toHaveText(
      evidenceMatch(shown.excerpts.length, dataset.excerpts.length, shown.conversations.length, dataset.conversations.length),
    );
    await shot(page, info, 'evidence-filtered');
    await page.getByTestId('evidence-filter').fill('zzz-no-such-word');
    await expect(page.getByTestId('view-evidence')).toContainText(copy.evidence.noMatch);
    await page.getByRole('button', { name: copy.evidence.clear }).click();
    await expect(page.locator('[data-testid^="excerpt-"]')).toHaveCount(dataset.excerpts.length);
  });

  test("a label's excerpt button scrolls to that excerpt and keeps the route", async ({ page }) => {
    await open(page, '#/evidence');
    const c = dataset.conversations[0];
    await page.getByTestId(`conversation-${c.id}`).getByRole('button', { name: c.rule_ids[0] }).click();
    await expect(page.getByTestId(`excerpt-${c.rule_ids[0]}`)).toBeInViewport();
    await expect(page.getByTestId(`excerpt-${c.rule_ids[0]}`)).toBeFocused();
    expect(new URL(page.url()).hash).toBe('#/evidence');
  });
});

test.describe('judge scorecard', () => {
  const detail = exampleDetail();
  const m = detail.metrics!;

  test('shows every figure with its n, read from metrics.json', async ({ page }, info) => {
    const errors = await open(page, '#/scorecard');
    const view = page.getByTestId('view-scorecard');
    for (const text of [
      `${proofDecisions(m.decision.agree, m.decision.compared)} ${proofCaveat(m.n)}`,
      proofJudgeOnly(m.decision_judge_only.agree, m.decision_judge_only.compared),
      hardFailFigure(m.hard_fail.tp, m.hard_fail.fn, m.hard_fail.fp),
      retrievalFigure(m.retrieval.found, m.retrieval.expected, m.retrieval.k),
      judgeRetrievalFigure(m.judge_retrieval.found, m.judge_retrieval.expected, m.judge_retrieval.k),
      m.caveat,
      copy.judgeBlind,
    ]) {
      await expect(view).toContainText(text);
    }
    for (const d of DIMENSIONS) {
      await expect(view).toContainText(dimensionAgreement(m.dimensions[d].agree, m.dimensions[d].compared));
      await expect(view).toContainText(kappaFigure(m.dimensions[d].kappa, m.dimensions[d].compared));
    }
    await expect(page.getByTestId('label-row')).toHaveCount(labelRows(detail).length);
    await expectNoHorizontalScroll(page);
    await shot(page, info, 'scorecard');
    expect(errors).toEqual([]);
  });

  test('the kappa gloss opens on keyboard focus', async ({ page }) => {
    await open(page, '#/scorecard');
    await page.getByTestId('kappa-help').first().focus();
    await expect(page.getByRole('tooltip')).toHaveText(copy.gloss.kappa);
  });
});

test.describe('audit log', () => {
  const records = exportedAudit();

  test('lists every decision once with the provider that made it', async ({ page }, info) => {
    const errors = await open(page, '#/audit');
    await expect(page.getByTestId('audit-row')).toHaveCount(records.length);
    await expect(page.getByTestId('view-audit')).toContainText(auditCount(records.length, records.length));
    const nvidia = records.filter((r) => r.provider === 'nvidia').length;
    await expect(page.locator('[data-testid="audit-row"] [data-provider-kind="nvidia"]')).toHaveCount(nvidia);
    await expectNoHorizontalScroll(page);
    await shot(page, info, 'audit');
    expect(errors).toEqual([]);
  });

  test('filters by decision and says how many are shown', async ({ page }) => {
    await open(page, '#/audit');
    await page.getByTestId('audit-filter-decision').getByRole('radio', { name: copy.verdict.blocked }).check();
    const blocked = filterAudit(records, { ...NO_FILTER, decision: 'block' }).length;
    await expect(page.getByTestId('audit-row')).toHaveCount(blocked);
    await expect(page.getByTestId('view-audit')).toContainText(auditCount(blocked, records.length));
  });

  test('a row opens its result card', async ({ page }) => {
    await open(page, '#/audit');
    const first = newestFirst(records)[0];
    await page.getByTestId('audit-row').first().click();
    await expect(page.getByTestId('view-live')).toBeVisible();
    await expect(page.getByTestId('result-card')).toContainText(first.question);
  });
});

test.describe('whole console', () => {
  const PAGES = [
    ['overview', ''],
    ['live', '#/live'],
    ['evidence', '#/evidence'],
    ['scorecard', '#/scorecard'],
    ['audit', '#/audit'],
  ] as const;
  const ORIGIN = 'http://127.0.0.1:4173/';

  for (const [view, hash] of PAGES) {
    test(`${view}: no console error, no sideways scroll, nothing fetched from another host`, async ({ page }, info) => {
      const foreign: string[] = [];
      page.on('request', (r) => {
        const url = r.url();
        if (!url.startsWith(ORIGIN) && !url.startsWith('data:') && !url.startsWith('blob:')) foreign.push(url);
      });
      const errors = await open(page, hash);
      await expect(page.getByTestId(`view-${view}`)).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expectNoHorizontalScroll(page);
      await shot(page, info, `final-${view}`);
      expect(errors).toEqual([]);
      expect(foreign).toEqual([]);
    });
  }

  test('the three fonts load from the build itself', async ({ page }) => {
    await open(page, '');
    const families = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, ''));
    });
    for (const family of ['Newsreader Variable', 'Schibsted Grotesk Variable', 'IBM Plex Mono']) {
      expect(families).toContain(family);
    }
  });

  test('pass and block always carry an icon and a word', async ({ page }) => {
    for (const hash of [`#/live/${exampleDetail().summary.id}`, '#/audit']) {
      await open(page, hash);
      const stamps = await page.getByTestId('verdict-stamp').all();
      expect(stamps.length).toBeGreaterThan(0);
      for (const stamp of stamps) {
        await expect(stamp.locator('svg')).toHaveCount(1);
        await expect(stamp).toHaveText(new RegExp(`${copy.verdict.delivered}|${copy.verdict.blocked}`));
      }
    }
  });

  test('no glass, gradient or glow is rendered anywhere', async ({ page }) => {
    for (const [, hash] of PAGES) {
      await open(page, hash);
      const bad = await page.evaluate(() =>
        [...document.querySelectorAll('*')].flatMap((el) => {
          const cs = getComputedStyle(el);
          const hits: string[] = [];
          if (cs.backdropFilter && cs.backdropFilter !== 'none') hits.push('backdrop-filter');
          if (cs.backgroundImage.includes('gradient')) hits.push('gradient');
          if (cs.textShadow !== 'none') hits.push('text-shadow');
          return hits.map((h) => `${el.tagName.toLowerCase()}.${el.className}: ${h}`);
        }),
      );
      expect(bad).toEqual([]);
    }
  });

  test('every keyboard stop on the Overview shows its focus ring', async ({ page }) => {
    await open(page, '');
    for (let i = 0; i < 15; i += 1) {
      await page.keyboard.press('Tab');
      const stop = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return el ? { tag: el.tagName, outline: getComputedStyle(el).outlineStyle } : null;
      });
      if (!stop || stop.tag === 'BODY') break;
      expect(stop.outline).not.toBe('none');
    }
  });
});
