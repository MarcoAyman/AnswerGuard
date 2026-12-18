import { describe, expect, it } from 'vitest';
import { exportedDataset } from '../testing/exported';
import { LONG_EXCERPT, filterDataset, isLong } from './evidence';

const dataset = exportedDataset();

describe('the Evidence filter', () => {
  it('shows everything for an empty or blank word', () => {
    for (const q of ['', '   ']) {
      const shown = filterDataset(dataset, q);
      expect([shown.excerpts.length, shown.conversations.length]).toEqual([
        dataset.excerpts.length,
        dataset.conversations.length,
      ]);
    }
  });
  it('matches the full text of an excerpt, whatever the case, even past the lines shown', () => {
    const long = [...dataset.excerpts].sort((a, b) => b.text.length - a.text.length)[0];
    expect(isLong(long.text)).toBe(true);
    const tail = long.text.slice(-40);
    expect(long.text.indexOf(tail)).toBeGreaterThan(LONG_EXCERPT);
    expect(filterDataset(dataset, tail.toUpperCase()).excerpts.map((x) => x.id)).toContain(long.id);
  });
  it('matches ids, citations and the scripted answer of a conversation', () => {
    const x = dataset.excerpts[0];
    expect(filterDataset(dataset, x.id).excerpts.map((e) => e.id)).toContain(x.id);
    expect(filterDataset(dataset, x.citation).excerpts.map((e) => e.id)).toContain(x.id);
    const c = dataset.conversations[0];
    expect(filterDataset(dataset, c.answer.slice(-30)).conversations.map((k) => k.id)).toContain(c.id);
    expect(filterDataset(dataset, c.id).conversations.map((k) => k.id)).toEqual([c.id]);
  });
  it('keeps only what matches, in the dataset order', () => {
    const shown = filterDataset(dataset, 'guarantee');
    expect(shown.excerpts.length).toBeGreaterThan(0);
    expect(shown.excerpts.length).toBeLessThan(dataset.excerpts.length);
    expect(shown.excerpts).toEqual(dataset.excerpts.filter((e) => shown.excerpts.includes(e)));
    expect(filterDataset(dataset, 'zzz-no-such-word').excerpts).toEqual([]);
  });
});
