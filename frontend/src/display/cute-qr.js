import QRCode from 'qrcode';

// On the 2046 px wall each module is only 3 LED pixels, so the data modules stay
// plain squares: dots or rounded modules would lose dark area and stop phones reading
// it from a distance. Only the three finder "eyes" are rounded and tinted, which
// scanners tolerate because they look for the 1:1:3:1:1 ratio through the centre.
export const QR_COLORS = Object.freeze({ ink: '#23334E', eye: '#2A55C8', paper: '#FFFFFF' });
const MARGIN = 2, EYE = 7;

/** An SVG data URL with one user unit per module; LedQr scales it by whole device pixels. */
export function cuteQrDataUrl(text) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = modules.size, total = size + MARGIN * 2;
  const eyes = [[0, 0], [0, size - EYE], [size - EYE, 0]];
  const inEye = (row, col) => eyes.some(([top, left]) => row >= top && row < top + EYE && col >= left && col < left + EYE);
  const dark = (row, col) => Boolean(modules.get(row, col)) && !inEye(row, col);
  let path = '';
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size;) {
      if (!dark(row, col)) { col++; continue; }
      let end = col + 1;
      while (end < size && dark(row, end)) end++;
      path += `M${col + MARGIN} ${row + MARGIN}h${end - col}v1h-${end - col}z`;
      col = end;
    }
  }
  const { ink, eye, paper } = QR_COLORS;
  const eyeShapes = eyes.map(([top, left]) => {
    const x = left + MARGIN, y = top + MARGIN;
    return `<rect x="${x + 0.5}" y="${y + 0.5}" width="6" height="6" rx="1.3" fill="none" stroke="${eye}" stroke-width="1"/>`
      + `<rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="0.9" fill="${eye}"/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="${total}" viewBox="0 0 ${total} ${total}">`
    + `<rect width="${total}" height="${total}" fill="${paper}"/>`
    + `<path fill="${ink}" shape-rendering="crispEdges" d="${path}"/>${eyeShapes}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
