import QRCode from 'qrcode';
import { describe, expect, it } from 'vitest';
import { cuteQrDataUrl, QR_COLORS } from './cute-qr.js';

const URL_TEXT = 'https://moodwall-library.tail1234.ts.net/join#ticket=eyJhbGciOiJIUzI1NiJ9.e30.signature';
const svgOf = text => decodeURIComponent(cuteQrDataUrl(text).replace('data:image/svg+xml;charset=utf-8,', ''));

describe('cuteQrDataUrl', () => {
  it('draws every dark data module as a square and leaves the rest light', () => {
    const { modules } = QRCode.create(URL_TEXT, { errorCorrectionLevel: 'M' });
    const size = modules.size, svg = svgOf(URL_TEXT);
    expect(svg).toContain(`width="${size + 4}" height="${size + 4}"`);
    const drawn = new Set();
    for (const [, x, y, run] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g))
      for (let i = 0; i < Number(run); i++) drawn.add(`${Number(y) - 2},${Number(x) - 2 + i}`);
    const eye = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      if (eye(r, c)) expect(drawn.has(`${r},${c}`)).toBe(false);
      else expect(drawn.has(`${r},${c}`)).toBe(Boolean(modules.get(r, c)));
    }
  });

  it('replaces the three finder patterns with rounded, high-contrast eyes', () => {
    const svg = svgOf(URL_TEXT);
    expect(svg.match(/<rect [^>]*rx="1.3"[^>]*stroke-width="1"\/>/g)).toHaveLength(3);
    expect(svg.match(/<rect [^>]*width="3" height="3" rx="0.9"[^>]*\/>/g)).toHaveLength(3);
    expect(svg).toContain(`fill="${QR_COLORS.ink}" shape-rendering="crispEdges"`);
  });
});
