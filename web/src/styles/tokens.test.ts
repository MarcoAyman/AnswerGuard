import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HANDOFF_MS } from '../model/scene';
import { FONTS, MOTION, PALETTE, contrast } from './tokens';

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf-8');
const cssVar = (name: string): string | undefined => css.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6});`))?.[1];

describe('Assay tokens (spec section 4)', () => {
  it('are the spec hex values', () => {
    expect(PALETTE).toEqual({
      bg: '#F3EFE6',
      surface: '#FBF9F4',
      text: '#16201C',
      muted: '#5F665F',
      pass: '#1F6B4A',
      block: '#B3261E',
      accent: '#8F6418',
      inset: '#0F1613',
      nvidia: '#2F4BD8',
      ollama: '#4A5560',
    });
  });
  it('tokens.css declares the same values', () => {
    for (const [name, hex] of Object.entries(PALETTE)) expect(cssVar(name)).toBe(hex);
  });
  it('every text colour passes WCAG AA (4.5:1) on bg and on surface', () => {
    for (const fg of ['text', 'muted', 'pass', 'block', 'accent', 'nvidia', 'ollama'] as const) {
      for (const bg of ['bg', 'surface'] as const) expect(contrast(PALETTE[fg], PALETTE[bg])).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('paper text passes on a pass, block or provider fill', () => {
    for (const fill of ['pass', 'block', 'nvidia', 'ollama'] as const) {
      expect(contrast(PALETTE.surface, PALETTE[fill])).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('on the scene inset only paper colours carry text; brass reaches 3:1 for shapes', () => {
    expect(contrast(PALETTE.bg, PALETTE.inset)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(PALETTE.surface, PALETTE.inset)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(PALETTE.accent, PALETTE.inset)).toBeGreaterThanOrEqual(3);
  });
  it('motion stays in the spec ranges', () => {
    expect(MOTION.uiMs).toBeGreaterThanOrEqual(180);
    expect(MOTION.uiMs).toBeLessThanOrEqual(240);
    expect(HANDOFF_MS).toBeGreaterThanOrEqual(500);
    expect(HANDOFF_MS).toBeLessThanOrEqual(700);
    expect(MOTION.stampFrom).toBe(1.06);
  });
  it('uses the three spec font families', () => {
    expect(FONTS.display.startsWith("'Newsreader Variable'")).toBe(true);
    expect(FONTS.ui.startsWith("'Schibsted Grotesk Variable'")).toBe(true);
    expect(FONTS.mono.startsWith("'IBM Plex Mono'")).toBe(true);
  });
});
