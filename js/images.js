export const CARD = 85.6 / 53.98;       // a standard wallet card, width / height

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** Redraws anything drawable with the longer side at most max pixels. */
export function shrink(src, max) {
  const w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height;
  const s = Math.min(1, max / Math.max(w, h));
  const c = canvas(w * s, h * s), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** Opens a picture file, turned the way the camera says is up. */
export async function open(file, max) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return shrink(img, max);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function rotate(src) {
  const c = canvas(src.height, src.width), g = c.getContext('2d');
  g.translate(c.width, 0);
  g.rotate(Math.PI / 2);
  g.drawImage(src, 0, 0);
  return c;
}

export const jpeg = (c, quality = 0.9) => new Promise((res, rej) =>
  c.toBlob((b) => (b ? b.arrayBuffer().then(res, rej) : rej(new Error('picture'))), 'image/jpeg', quality));

/** Card frame in the middle of a picture this shape: corners as fractions, clockwise from top left. */
export function frame(ratio, fill = 0.88) {
  let w = fill, h = (fill * ratio) / CARD;
  if (h > fill) { h = fill; w = (fill * CARD) / ratio; }
  const l = (1 - w) / 2, t = (1 - h) / 2;
  return [[l, t], [l + w, t], [l + w, t + h], [l, t + h]];
}

/** True while the corners still go round clockwise, i.e. none has been dragged across another. */
export const valid = (q) => q.every((a, i) => {
  const b = q[(i + 1) % 4], c = q[(i + 2) % 4];
  return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 0.0005;
});

/** Cuts the four-cornered area out of the picture and squares it up. */
export function straighten(src, quad, long = 1600) {
  const W = src.width, H = src.height, p = quad.map(([x, y]) => [x * W, y * H]);
  const d = (i, j) => Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]);
  let ratio = (d(0, 1) + d(3, 2)) / Math.max(1, d(0, 3) + d(1, 2));
  // Close to a wallet card? Then use the exact shape and undo any camera tilt.
  if (Math.abs(ratio / CARD - 1) < 0.18) ratio = CARD;
  else if (Math.abs(ratio * CARD - 1) < 0.18) ratio = 1 / CARD;
  ratio = Math.min(5, Math.max(0.2, ratio));
  const out = ratio >= 1 ? canvas(long, long / ratio) : canvas(long * ratio, long);
  const w = out.width, h = out.height;

  // Perspective map from the output's unit square to the four corners.
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = p;
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / det, k = (dx1 * sy - sx * dy1) / det;
  const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, e = y1 - y0 + g * y1, f = y3 - y0 + k * y3;

  const from = src.getContext('2d').getImageData(0, 0, W, H).data;
  const pic = new ImageData(w, h), to = pic.data;
  for (let y = 0, o = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++, o += 4) {
      const u = (x + 0.5) / w, z = g * u + k * v + 1;
      const fx = Math.min(W - 1.001, Math.max(0, (a * u + b * v + x0) / z - 0.5));
      const fy = Math.min(H - 1.001, Math.max(0, (e * u + f * v + y0) / z - 0.5));
      const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, i = (iy * W + ix) * 4, j = i + W * 4;
      for (let c = 0; c < 3; c++) {
        to[o + c] = (from[i + c] * (1 - tx) + from[i + 4 + c] * tx) * (1 - ty)
          + (from[j + c] * (1 - tx) + from[j + 4 + c] * tx) * ty;
      }
      to[o + 3] = 255;
    }
  }
  out.getContext('2d').putImageData(pic, 0, 0);
  return out;
}
