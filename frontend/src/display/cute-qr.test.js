import QRCode from 'qrcode';
import { describe, expect, it } from 'vitest';
import { cuteQrDataUrl, jjPart, JJ_PALETTE, QR_COLORS } from './cute-qr.js';

// As long as the real join URL (about 400 bytes), so the symbol is the 77-module one the wall shows.
const URL_TEXT = `https://moodwall-library.tail1234.ts.net/join#ticket=${'eyJhbGciOiJIUzI1NiJ9'.repeat(17)}`;
const svgOf = text => decodeURIComponent(cuteQrDataUrl(text).replace('data:image/svg+xml;charset=utf-8,', ''));
const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

function drawnColors(svg) {
  const drawn = new Map();
  for (const [, color, d] of svg.matchAll(/<path fill="(#[0-9A-F]{6})" shape-rendering="crispEdges" d="([^"]*)"\/>/g))
    for (const [, x, y, run] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g))
      for (let i = 0; i < Number(run); i++) drawn.set(`${Number(y) - 2},${Number(x) - 2 + i}`, color);
  return drawn;
}

describe('cuteQrDataUrl', () => {
  it('keeps every module dark or light as encoded while painting JJ over it', () => {
    const { modules } = QRCode.create(URL_TEXT, { errorCorrectionLevel: 'M' });
    const size = modules.size, svg = svgOf(URL_TEXT), drawn = drawnColors(svg);
    expect(size).toBe(77);
    expect(svg).toContain(`width="${size + 4}" height="${size + 4}"`);
    const eye = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);
    const parts = new Set();
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      if (eye(r, c)) { expect(drawn.has(`${r},${c}`)).toBe(false); continue; }
      const part = jjPart(r, c, size); parts.add(part);
      const expected = JJ_PALETTE[part][modules.get(r, c) ? 0 : 1];
      expect(drawn.get(`${r},${c}`) ?? QR_COLORS.paper).toBe(expected);
    }
    expect([...parts].sort()).toEqual(['body', 'face', 'out', 'scarf', 'star']);
  });

  it('keeps every dark tint clearly darker than every light tint', () => {
    const darks = Object.values(JJ_PALETTE).map(([dark]) => luminance(dark));
    const lights = Object.values(JJ_PALETTE).map(([, light]) => luminance(light));
    expect(Math.max(...darks)).toBeLessThan(0.2);
    expect(Math.min(...lights)).toBeGreaterThan(0.6);
  });

  it('replaces the three finder patterns with rounded, high-contrast eyes', () => {
    const svg = svgOf(URL_TEXT);
    expect(svg.match(/<rect [^>]*rx="1.3"[^>]*stroke-width="1"\/>/g)).toHaveLength(3);
    expect(svg.match(/<rect [^>]*width="3" height="3" rx="0.9"[^>]*\/>/g)).toHaveLength(3);
    expect(svg).toContain(`fill="${QR_COLORS.ink}" shape-rendering="crispEdges"`);
  });
});
