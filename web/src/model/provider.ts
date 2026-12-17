/** Which provider produced a run, and how to label it (spec section 4, Providers; Never list item 1). The source
 * of truth is the run's stage manifests. The summary row is used only before any manifest records a provider. */

import type { RunDetail, RunSummary } from '../api/types';
import { copy } from '../copy';

export type BadgeKind = 'nvidia' | 'ollama' | 'unknown';

export interface ProviderBadge {
  kind: BadgeKind;
  label: string;
  glyph: 'cloud' | 'chip' | null;
}

export function providerBadge(provider: string | null | undefined): ProviderBadge {
  if (provider === 'nvidia') return { kind: 'nvidia', label: copy.provider.nvidia, glyph: 'cloud' };
  if (provider === 'ollama') return { kind: 'ollama', label: copy.provider.ollama, glyph: 'chip' };
  return { kind: 'unknown', label: provider || copy.provider.unknown, glyph: null };
}

export function runProvider(detail: RunDetail): string | null {
  const recorded = detail.stages.map((s) => s.manifest?.provider ?? null).find((p) => p !== null);
  return recorded ?? detail.summary.provider;
}

export const runBadge = (detail: RunDetail): ProviderBadge => providerBadge(runProvider(detail));
export const summaryBadge = (summary: RunSummary): ProviderBadge => providerBadge(summary.provider);

/** The condition for copy.models.allLocal: at least one run, and every run is local (or has no provider yet). */
export function allRunsLocal(runs: Pick<RunSummary, 'provider'>[]): boolean {
  return runs.length > 0 && runs.every((r) => r.provider === 'ollama' || r.provider === null);
}
