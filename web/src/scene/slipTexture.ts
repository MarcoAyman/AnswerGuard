import { CanvasTexture, SRGBColorSpace } from 'three';
import { FONTS, PALETTE } from '../styles/tokens';

const W = 1024;
const H = 480;
const PAD = 64;
const SIZE = 84;

/** The slip's face: the answer's real first line in Newsreader on paper, wrapped like handwriting on a ticket.
 * Waits for the font, so the canvas never falls back to a system serif. */
export async function slipTexture(line: string | null): Promise<CanvasTexture> {
  const font = `500 ${SIZE}px ${FONTS.display}`;
  await document.fonts.load(font);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d canvas');
  ctx.fillStyle = PALETTE.surface;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = PALETTE.muted;
  ctx.lineWidth = 4;
  ctx.strokeRect(20, 20, W - 40, H - 40);
  ctx.fillStyle = PALETTE.text;
  ctx.font = font;
  ctx.textBaseline = 'middle';
  const rows: string[] = [];
  let row = '';
  for (const word of (line ?? '').split(/\s+/).filter(Boolean)) {
    const next = row ? `${row} ${word}` : word;
    if (row && ctx.measureText(next).width > W - 2 * PAD) {
      rows.push(row);
      row = word;
    } else {
      row = next;
    }
  }
  if (row) rows.push(row);
  const shown = rows.slice(0, 4);
  const leading = SIZE * 1.16;
  const top = H / 2 - ((shown.length - 1) * leading) / 2;
  shown.forEach((text, i) => ctx.fillText(text, PAD, top + i * leading, W - 2 * PAD));
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
