import { useEffect, useRef } from 'react';
import { BAYER, INKS } from '@/lib/inks';
import { still } from '@/lib/motion';

/** One pixel of it, in CSS pixels. The boards' own are about this big. */
const PIXEL = 4, REACH = 40;
const smooth = (v: number) => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
/** Slow clouds in the boards' inks and pixels, behind the whole page. They gather at the pointer, and keep clear of whatever is marked data-clear. */
export function Dots({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!, g = canvas.getContext('2d')!, calm = still(), mouse = { x: 0, y: 0, on: 0, aim: 0 };
    let image: ImageData | undefined, room = new Float32Array(0), frame = 0, last = 0;
    // The clouds are worked out for every 2 × 2 pixels, and each pixel then decides for itself.
    const draw = (t: number, ease: number) => {
      if (!image) return;
      const { width: w, height: h, data: d } = image, cols = Math.ceil(w / 2), drift = window.scrollY / PIXEL / 3;
      const clear = [...document.querySelectorAll('[data-clear]')].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.bottom > -120 && r.top < window.innerHeight + 120)
        .map((r) => ({ l: r.left / PIXEL, r: r.right / PIXEL, t: r.top / PIXEL, b: r.bottom / PIXEL }));
      mouse.on += (mouse.aim - mouse.on) * 0.12;
      for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
        let open = 1;
        for (const c of clear) open = Math.min(open, smooth((Math.hypot(Math.max(c.l - x, 0, x - c.r), Math.max(c.t - y, 0, y - c.b)) - 3) / REACH));
        const n = (y >> 1) * cols + (x >> 1), free = (room[n]! += (open - room[n]!) * ease);
        const u = x / 46, v = (y + drift) / 46, bend = Math.sin(v * 1.3 + t * 0.21) + Math.sin(u * 0.7 - t * 0.17);
        const cloud = (Math.sin(u + bend * 1.2 + t * 0.12) + Math.sin(v * 1.6 - bend + t * 0.19) + Math.sin((u + v) * 0.8 + t * 0.09)) / 6 + 0.5;
        const edge = 0.35 + 0.65 * smooth(Math.abs(x / w - 0.5) * 2.4 - 0.25);
        const near = Math.exp(-((x - mouse.x) ** 2 + (y - mouse.y) ** 2) / 460) * 0.6 * mouse.on;
        const much = (cloud * edge * 0.95 + near) * free;
        for (let b = 0; b < 2 && y + b < h; b++) for (let a = 0; a < 2 && x + a < w; a++) {
          const px = x + a, py = y + b, i = (py * w + px) * 4, spot = (BAYER[(py % 4) * 4 + (px % 4)]! + 0.5) / 16;
          if (much < spot * 0.85 + 0.12) { d[i + 3] = 0; continue; }
          const ink = INKS[much > 0.66 + spot * 0.3 ? 3 : (px + py) % 2 && much > 0.5 ? 2 : 1]!;
          d[i] = ink[0]; d[i + 1] = ink[1]; d[i + 2] = ink[2]; d[i + 3] = 255;
        }
      }
      g.putImageData(image, 0, 0);
    };
    const size = () => {
      const w = Math.ceil(canvas.clientWidth / PIXEL), h = Math.ceil(canvas.clientHeight / PIXEL);
      if (!w || !h) return;
      canvas.width = w; canvas.height = h;
      image = g.createImageData(w, h);
      room = new Float32Array(Math.ceil(w / 2) * Math.ceil(h / 2));
      draw(performance.now() / 1000, 1);
    };
    const tick = (now: number) => { if (now - last > 32) { last = now; draw(now / 1000, 0.3); } frame = requestAnimationFrame(tick); };
    const resized = new ResizeObserver(size), scrolled = () => draw(0, 1);
    resized.observe(canvas);
    if (calm) window.addEventListener('scroll', scrolled, { passive: true }); else frame = requestAnimationFrame(tick);
    const move = (e: PointerEvent) => { if (e.pointerType === 'mouse') { mouse.x = e.clientX / PIXEL; mouse.y = e.clientY / PIXEL; mouse.aim = 1; } }, leave = () => { mouse.aim = 0; };
    window.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    return () => { cancelAnimationFrame(frame); resized.disconnect(); window.removeEventListener('scroll', scrolled); window.removeEventListener('pointermove', move); document.documentElement.removeEventListener('pointerleave', leave); };
  }, []);
  return <canvas ref={ref} aria-hidden className={className} style={{ imageRendering: 'pixelated' }} />;
}
