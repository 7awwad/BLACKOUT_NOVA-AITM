// Draws a QR code as SVG in one of several styles, so every printed BLACKOUT card looks different.
// Styles change the shape of the modules and of the three corner finders, never their positions,
// and every code uses error correction H, so the in-game scanner (jsQR) still reads them.
import QRCode from 'qrcode';

export const QR_STYLES = ['square', 'dots', 'rounded', 'diamond', 'columns', 'rows', 'mosaic'] as const;
export type QrStyle = (typeof QR_STYLES)[number];
export const QR_STYLE_NAMES: Record<QrStyle, string> = {
  square: 'Classic', dots: 'Dots', rounded: 'Soft', diamond: 'Diamonds', columns: 'Columns', rows: 'Lines', mosaic: 'Mosaic',
};

const INK = '#0d141c';
const PAPER = '#ffffff';

/** SVG markup for `text` in the given style. `accent` colours the finders; keep it dark enough to scan. */
export function qrSvg(text: string, style: QrStyle, accent = INK): string {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'H' });
  const n = qr.modules.size;
  const on = (r: number, c: number) => r >= 0 && c >= 0 && r < n && c < n && !!qr.modules.get(r, c);
  const finder = (r: number, c: number) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  const q = 4; // quiet zone, in modules
  const parts: string[] = [];
  const rect = (x: number, y: number, w: number, h: number, rx = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"${rx ? ` rx="${rx}"` : ''}/>`;

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!on(r, c) || finder(r, c)) continue;
      const x = c + q, y = r + q;
      switch (style) {
        case 'square': parts.push(rect(x, y, 1, 1)); break;
        case 'dots': parts.push(`<circle cx="${x + 0.5}" cy="${y + 0.5}" r="0.5"/>`); break;
        case 'rounded': {
          // Corners round off only where no neighbour touches them, so runs read as soft blobs.
          const up = on(r - 1, c), dn = on(r + 1, c), lf = on(r, c - 1), rt = on(r, c + 1);
          const k = 0.45;
          const tl = !up && !lf ? k : 0, tr = !up && !rt ? k : 0, br = !dn && !rt ? k : 0, bl = !dn && !lf ? k : 0;
          parts.push(`<path d="M${x + tl} ${y}H${x + 1 - tr}${tr ? `Q${x + 1} ${y} ${x + 1} ${y + tr}` : ''}V${y + 1 - br}${br ? `Q${x + 1} ${y + 1} ${x + 1 - br} ${y + 1}` : ''}H${x + bl}${bl ? `Q${x} ${y + 1} ${x} ${y + 1 - bl}` : ''}V${y + tl}${tl ? `Q${x} ${y} ${x + tl} ${y}` : ''}Z"/>`);
          break;
        }
        case 'diamond': parts.push(`<path d="M${x + 0.5} ${y - 0.2}L${x + 1.2} ${y + 0.5}L${x + 0.5} ${y + 1.2}L${x - 0.2} ${y + 0.5}Z"/>`); break;
        case 'columns': {
          if (on(r - 1, c) && !finder(r - 1, c)) break; // drawn as part of the run above
          let len = 1; while (on(r + len, c) && !finder(r + len, c)) len++;
          parts.push(rect(x + 0.04, y + 0.02, 0.92, len - 0.04, 0.46)); break;
        }
        case 'rows': {
          if (on(r, c - 1) && !finder(r, c - 1)) break;
          let len = 1; while (on(r, c + len) && !finder(r, c + len)) len++;
          parts.push(rect(x + 0.02, y + 0.04, len - 0.04, 0.92, 0.46)); break;
        }
        case 'mosaic': parts.push(rect(x + 0.08, y + 0.08, 0.84, 0.84, 0.12)); break;
      }
    }
  }

  // The three finders: an outer frame (7x7, 1 module thick) and a 3x3 centre, drawn in the style's shape.
  const finders: string[] = [];
  for (const [r, c] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    const x = c + q, y = r + q;
    const outer = { square: 0, dots: 3.5, rounded: 2.2, diamond: 0, columns: 1.6, rows: 1.6, mosaic: 0.8 }[style];
    const inner = { square: 0, dots: 1.5, rounded: 1, diamond: 0, columns: 0.6, rows: 0.6, mosaic: 0.4 }[style];
    if (style === 'diamond') {
      finders.push(`<path fill-rule="evenodd" d="M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5z"/>`);
      finders.push(rect(x + 2, y + 2, 3, 3));
    } else if (style === 'dots') {
      finders.push(`<circle cx="${x + 3.5}" cy="${y + 3.5}" r="3" fill="none" stroke="${accent}" stroke-width="1"/>`);
      finders.push(`<circle cx="${x + 3.5}" cy="${y + 3.5}" r="1.5"/>`);
    } else {
      finders.push(`<rect x="${x + 0.5}" y="${y + 0.5}" width="6" height="6" rx="${Math.max(0, outer - 0.5)}" fill="none" stroke="${accent}" stroke-width="1"/>`);
      finders.push(rect(x + 2, y + 2, 3, 3, inner));
    }
  }

  const size = n + q * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="geometricPrecision">`
    + `<rect width="${size}" height="${size}" fill="${PAPER}"/>`
    + `<g fill="${INK}">${parts.join('')}</g>`
    + `<g fill="${accent}">${finders.join('')}</g></svg>`;
}

export const qrDataUrl = (svg: string) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
