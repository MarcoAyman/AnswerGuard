/** Test-only: reads the exported snapshot (public/data, written by `make export`) and repo files, so the pure
 * layers are tested against real run rows. Never imported by app code. */

import { readFileSync } from 'node:fs';
import type { AuditRecord, DatasetBody, ModelsBody, RunDetail, RunSummary } from '../api/types';

const DATA = new URL('../../public/data/', import.meta.url);
const REPO = new URL('../../../', import.meta.url);

export function loadJson<T>(rel: string): T {
  return JSON.parse(readFileSync(new URL(rel, DATA), 'utf-8')) as T;
}

export const exportedRuns = (): RunSummary[] => loadJson('runs.json');
export const exportedModels = (): ModelsBody => loadJson('models.json');
export const exportedDataset = (): DatasetBody => loadJson('dataset.json');
export const exportedAudit = (): AuditRecord[] => loadJson('audit.json');
export const runDetail = (id: string): RunDetail => loadJson(`runs/${id}.json`);
export const allDetails = (): RunDetail[] => exportedRuns().map((r) => runDetail(r.id));

export function exampleDetail(): RunDetail {
  const example = exportedRuns().find((r) => r.is_example);
  if (!example) throw new Error('no example run in web/public/data: run make export');
  return runDetail(example.id);
}

export function repoText(rel: string): string {
  return readFileSync(new URL(rel, REPO), 'utf-8');
}
