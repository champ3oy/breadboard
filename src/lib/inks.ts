/** What the pixelated pictures are made of: a few inks, and the pattern that mixes them. */
export const INKS = [[27, 38, 112], [70, 87, 226], [62, 122, 78], [158, 170, 246], [255, 238, 221]] as const, RUST = [196, 88, 44] as const;
export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** The same picture in six inks and big pixels. */
export function dither(source: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d')!;
  c.imageSmoothingQuality = 'high';
  c.drawImage(source, 0, 0, w, h);
  const image = c.getImageData(0, 0, w, h), d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3]! < 110) { d[i + 3] = 0; continue; }
    const [r, g, b] = [d[i]!, d[i + 1]!, d[i + 2]!], n = i / 4, x = n % w, y = (n / w) | 0;
    const spot = (BAYER[(y % 4) * 4 + (x % 4)]! + 0.5) / 16 - 0.5;
    const bright = Math.pow((0.3 * r + 0.59 * g + 0.11 * b) / 255, 0.62);
    const warm = r > 70 && r - b > 45 && r > g * 1.12;
    const ink = warm && spot < 0.32 ? RUST : INKS[Math.max(0, Math.min(4, Math.round(bright * 4.4 + spot * 1.7)))]!;
    [d[i], d[i + 1], d[i + 2], d[i + 3]] = [ink[0], ink[1], ink[2], 255];
  }
  c.putImageData(image, 0, 0);
  return canvas;
}
