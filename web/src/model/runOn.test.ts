import { describe, expect, it } from 'vitest';
import type { ModelsBody, RunSummary } from '../api/types';
import { copy, staticBanner } from '../copy';
import { exportedModels } from '../testing/exported';
import { runOnOptions } from './runOn';

const live = { kind: 'live', version: '2.0.0' } as const;
const models = (over: Partial<ModelsBody>): ModelsBody => ({ ...exportedModels(), ...over });
const runs = (...providers: (string | null)[]) => providers.map((provider) => ({ provider }) as RunSummary);
const byValue = (opts: ReturnType<typeof runOnOptions>) => Object.fromEntries(opts.map((o) => [o.value, o]));

describe('Run on options (spec decision 5 and section 7)', () => {
  it('disables NVIDIA without a key, saying every run so far was local only when that is true', () => {
    const o = byValue(runOnOptions(models({ nvidia_key_present: false, ollama_reachable: true }), live, runs('ollama')));
    expect(o.nvidia).toMatchObject({ enabled: false, reason: `${copy.models.noKey} ${copy.models.allLocal}` });
    expect(o.auto.enabled && o.ollama.enabled).toBe(true);
    const mixed = byValue(runOnOptions(models({ nvidia_key_present: false }), live, runs('ollama', 'nvidia')));
    expect(mixed.nvidia.reason).toBe(copy.models.noKey);
  });
  it('disables local when Ollama does not answer', () => {
    const o = byValue(runOnOptions(models({ nvidia_key_present: true, ollama_reachable: false }), live, runs()));
    expect(o.ollama).toMatchObject({ enabled: false, reason: copy.models.ollamaDown });
    expect(o.auto.enabled && o.nvidia.enabled).toBe(true);
    const none = byValue(runOnOptions(models({ nvidia_key_present: false, ollama_reachable: false }), live, runs()));
    expect(none.auto).toMatchObject({ enabled: false, reason: copy.models.ollamaDown });
  });
  it('disables everything in static mode with the snapshot sentence', () => {
    const mode = { kind: 'static', exportedAt: '2026-12-17T10:00:00+00:00', gitSha: 'x' } as const;
    const opts = runOnOptions(exportedModels(), mode, runs('ollama'));
    expect(opts.map((o) => [o.value, o.enabled, o.reason])).toEqual([
      ['auto', false, staticBanner('2026-12-17')],
      ['nvidia', false, staticBanner('2026-12-17')],
      ['ollama', false, staticBanner('2026-12-17')],
    ]);
  });
});
