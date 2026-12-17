import { describe, expect, it } from 'vitest';
import { allDetails, exampleDetail } from '../testing/exported';
import { allRunsLocal, providerBadge, runBadge, runProvider, summaryBadge } from './provider';

describe('provider badge honesty (spec section 8)', () => {
  it('never gives an ollama run an NVIDIA label or glyph', () => {
    const badge = providerBadge('ollama');
    expect(badge).toEqual({ kind: 'ollama', label: 'Local Ollama', glyph: 'chip' });
    expect(badge.label).not.toMatch(/nvidia/i);
  });
  it('trusts the manifests over the summary row', () => {
    const d = structuredClone(exampleDetail());
    for (const s of d.stages) if (s.manifest?.provider) s.manifest.provider = 'ollama';
    d.summary.provider = 'nvidia';
    expect(runProvider(d)).toBe('ollama');
    expect(runBadge(d).kind).toBe('ollama');
  });
  it('labels every exported run by the provider its manifests record', () => {
    for (const d of allDetails()) {
      const recorded = new Set(d.stages.map((s) => s.manifest?.provider).filter((p): p is string => !!p));
      expect(recorded.size).toBe(1);
      const badge = runBadge(d);
      if (recorded.has('ollama')) {
        expect(badge.kind).toBe('ollama');
        expect(badge.label).not.toMatch(/nvidia/i);
      }
      expect(summaryBadge(d.summary).kind).toBe(badge.kind);
    }
  });
  it('shows NVIDIA only for nvidia, and an unrecorded provider as such', () => {
    expect(providerBadge('nvidia')).toEqual({ kind: 'nvidia', label: 'NVIDIA cloud', glyph: 'cloud' });
    expect(providerBadge(null)).toEqual({ kind: 'unknown', label: 'Provider not recorded', glyph: null });
    expect(providerBadge('fake').kind).toBe('unknown');
  });
  it('knows when every run so far was local', () => {
    const run = (provider: string | null) => ({ provider }) as Parameters<typeof allRunsLocal>[0][number];
    expect(allRunsLocal([run('ollama'), run(null)])).toBe(true);
    expect(allRunsLocal([run('ollama'), run('nvidia')])).toBe(false);
    expect(allRunsLocal([])).toBe(false);
  });
});
