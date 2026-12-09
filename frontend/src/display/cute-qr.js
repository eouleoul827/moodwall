import QRCode from 'qrcode';

// On the 2046 px wall each module is only 3 LED pixels, so the data modules stay
// plain squares: dots or rounded modules would lose dark area and stop phones reading
// it from a distance. Only the three finder "eyes" are rounded and tinted, which
// scanners tolerate because they look for the 1:1:3:1:1 ratio through the centre.
//
// The join URL fills the symbol to capacity, so no module can be moved to draw a
// picture. Instead the mascot JJ (white body, blue scarf, yellow star) is painted by
// tinting modules where they already are: every dark module keeps a dark colour and
// every light module a light one, so a scanner's dark/light reading never changes.
export const QR_COLORS = Object.freeze({ ink: '#23334E', eye: '#2A55C8', paper: '#FFFFFF' });
// [dark module, light module] for each part of JJ.
export const JJ_PALETTE = Object.freeze({
  out: [QR_COLORS.ink, QR_COLORS.paper],
  body: ['#6E7A8C', QR_COLORS.paper],
  scarf: ['#1F49B8', '#BFD6FF'],
  star: ['#7A5A00', '#FFE04D'],
  face: ['#000000', '#D9DDE3'],
});
const MARGIN = 2, EYE = 7;

const ellipse = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
function triangle(x, y, a, b, c) {
  const side = (p, q) => (x - q[0]) * (p[1] - q[1]) - (p[0] - q[0]) * (y - q[1]);
  const d1 = side(a, b), d2 = side(b, c), d3 = side(c, a);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}
function star(x, y, cx, cy) {
  const seg = (2 * Math.PI) / 5, angle = Math.atan2(y - cy, x - cx) + Math.PI / 2;
  const k = ((angle % seg) + seg) % seg, t = Math.abs(k - seg / 2) / (seg / 2);
  return Math.hypot(x - cx, y - cy) <= 3.4 + 4.2 * t;
}

/** Which part of JJ a module belongs to, drawn on a 77-module grid and scaled to `size`. */
export function jjPart(row, col, size) {
  const scale = 76 / (size - 1), x = col * scale, y = row * scale, cx = 38;
  if (star(x, y, cx, 52)) return 'star';
  if ((y >= 45 && y <= 51 && Math.abs(x - cx) <= 21) || triangle(x, y, [cx + 16, 45], [cx + 33, 38], [cx + 18, 52])) return 'scarf';
  if (ellipse(x, y, cx - 7, 25, 1.3, 1.9) || ellipse(x, y, cx + 7, 25, 1.3, 1.9) || ellipse(x, y, cx, 31, 2.4, 1.7)) return 'face';
  const head = ellipse(x, y, cx, 27, 21, 19) || ellipse(x, y, cx - 14, 12, 6, 7) || ellipse(x, y, cx + 14, 12, 6, 7);
  const body = (y >= 44 && Math.abs(x - cx) <= 17) || ellipse(x, y, cx - 21, 58, 6, 11) || ellipse(x, y, cx + 21, 58, 6, 11);
  return head || body ? 'body' : 'out';
}

/** An SVG data URL with one user unit per module; LedQr scales it by whole device pixels. */
export function cuteQrDataUrl(text) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = modules.size, total = size + MARGIN * 2;
  const eyes = [[0, 0], [0, size - EYE], [size - EYE, 0]];
  const inEye = (row, col) => eyes.some(([top, left]) => row >= top && row < top + EYE && col >= left && col < left + EYE);
  const colorAt = (row, col) => (inEye(row, col) ? QR_COLORS.paper
    : JJ_PALETTE[jjPart(row, col, size)][modules.get(row, col) ? 0 : 1]);
  const paths = new Map();
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size;) {
      const color = colorAt(row, col);
      let end = col + 1;
      while (end < size && colorAt(row, end) === color) end++;
      if (color !== QR_COLORS.paper) paths.set(color, `${paths.get(color) ?? ''}M${col + MARGIN} ${row + MARGIN}h${end - col}v1h-${end - col}z`);
      col = end;
    }
  }
  const { eye, paper } = QR_COLORS;
  const eyeShapes = eyes.map(([top, left]) => {
    const x = left + MARGIN, y = top + MARGIN;
    return `<rect x="${x + 0.5}" y="${y + 0.5}" width="6" height="6" rx="1.3" fill="none" stroke="${eye}" stroke-width="1"/>`
      + `<rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="0.9" fill="${eye}"/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="${total}" viewBox="0 0 ${total} ${total}">`
    + `<rect width="${total}" height="${total}" fill="${paper}"/>`
    + [...paths].map(([color, d]) => `<path fill="${color}" shape-rendering="crispEdges" d="${d}"/>`).join('')
    + `${eyeShapes}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
