import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CanvasTexture, SRGBColorSpace, type Texture } from 'three';
import { PartArt } from '@/editor/PartArt';
import { defOf } from '@/model/catalog';
import { localBox } from '@/model/geometry';

const COLORS: Record<string, string> = { 'var(--background)': '#0c0d0f', 'var(--wire-black)': '#3a3a3f', 'var(--muted-foreground)': '#8b8d92' };
const made = new Map<string, Promise<Texture>>();

/** The same drawing the circuit uses, as a picture to lay on the top of a 3D part. */
export function artTexture(type: string, options: Record<string, string> = {}): Promise<Texture> {
  const key = `${type}${JSON.stringify(options)}`;
  let texture = made.get(key);
  if (!texture) {
    texture = draw(type, options);
    made.set(key, texture);
    texture.catch(() => made.delete(key));
  }
  return texture;
}
async function draw(type: string, options: Record<string, string>): Promise<Texture> {
  const b = localBox(defOf(type)), k = Math.min(4, 2048 / Math.max(b.w, b.h));
  let svg = renderToStaticMarkup(createElement('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: `${b.x} ${b.y} ${b.w} ${b.h}`, width: b.w * k, height: b.h * k, fontFamily: 'Menlo, monospace' }, createElement(PartArt, { type, options })));
  for (const [name, value] of Object.entries(COLORS)) svg = svg.replaceAll(name, value);
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(b.w * k);
  canvas.height = Math.round(b.h * k);
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
