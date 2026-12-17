/** The spec's Never list (section 4), checked in the source of every non-test file under src/. */

import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PALETTE } from './tokens';

const SRC = new URL('../', import.meta.url);
const stripComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const files = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((f) => /\.(ts|tsx|css)$/.test(f) && !f.endsWith('.test.ts') && !f.startsWith('testing'))
  .map((f) => ({ path: f, code: stripComments(readFileSync(new URL(f, SRC), 'utf-8')) }));

const PALETTE_HEX = new Set(Object.values(PALETTE).map((h) => h.toLowerCase()));
/** The NVIDIA colour may only appear where a provider is labelled from data. */
const NVIDIA_COLOUR_FILES = [
  'components/ModelsStrip.module.css',
  'components/ProviderBadge.module.css',
  'styles/tokens.css',
  'styles/tokens.ts',
];

describe('the Never list', () => {
  it('uses no colour outside the Assay palette', () => {
    const bad = files.flatMap(({ path, code }) => [
      ...[...code.matchAll(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g)]
        .map((m) => m[0].toLowerCase())
        .filter((hex) => !PALETTE_HEX.has(hex))
        .map((hex) => `${path}: ${hex}`),
      ...[...code.matchAll(/\b(?:rgba?|hsla?)\(/g)].map((m) => `${path}: ${m[0]}`),
    ]);
    expect(bad).toEqual([]);
  });
  it('has no glass, neon, gradients, particles, bloom, auto-rotation or idle loops', () => {
    const banned = [
      /backdrop-filter/i,
      /-gradient\(/i,
      /text-shadow/i,
      /\b(?:bloom|EffectComposer|Sparkles|Stars|particles?)\b/i,
      /autoRotate/,
      /\binfinite\b/i,
      /\b(?:purple|violet|magenta|neon)\b/i,
    ];
    const bad = files.flatMap(({ path, code }) => banned.filter((re) => re.test(code)).map((re) => `${path}: ${re}`));
    expect(bad).toEqual([]);
  });
  it('puts the NVIDIA colour only where a provider is labelled', () => {
    const users = files.filter((f) => /var\(--nvidia\)|PALETTE\.nvidia/.test(f.code)).map((f) => f.path);
    expect(users.filter((p) => !NVIDIA_COLOUR_FILES.includes(p))).toEqual([]);
  });
  it('renders the 3D scene on demand only (nothing loops while idle)', () => {
    const scene = files.find((f) => f.path === 'scene/AssayScene.tsx');
    if (scene) expect(scene.code).toContain('frameloop="demand"');
  });
});
