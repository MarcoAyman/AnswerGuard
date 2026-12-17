/** Assay design tokens (spec section 4). tokens.css declares the same values as CSS variables; tokens.test.ts
 * keeps the two equal and checks WCAG AA contrast. The 3D scene reads its colours from here. */

export const PALETTE = {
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
} as const;

export type PaletteName = keyof typeof PALETTE;

/** UI transitions 180-240 ms ease-out; the verdict stamp lands once from 1.06 to 1 (no bounce). */
export const MOTION = { uiMs: 200, uiEase: 'cubic-bezier(0.2, 0, 0, 1)', stampFrom: 1.06, stampMs: 220 } as const;

/** Google Fonts families, self-hosted through Fontsource so static mode needs no network. */
export const FONTS = {
  display: "'Newsreader Variable', Georgia, serif",
  ui: "'Schibsted Grotesk Variable', system-ui, sans-serif",
  mono: "'IBM Plex Mono', ui-monospace, monospace",
} as const;

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of a #RRGGBB colour. */
export function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG contrast ratio of two #RRGGBB colours (1 to 21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
