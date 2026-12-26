import { useEffect, useRef, useState } from 'react';
import { PartIcon } from '@/editor/PartArt';
import { dither } from '@/lib/inks';
import { cn } from '@/lib/utils';
import { defOf } from '@/model/catalog';

const TYPES = ['waveshare-s3-amoled-175', 'hc-sr04', 'xiao-esp32s3', 'servo', 'pico', 'oled', 'arduino-uno', 'mpu6050', 'potentiometer', 'esp32c3-supermini', 'dht22', 'bme280', 'esp32-devkit', 'button', 'rp2040-zero', 'led'].filter((type) => { try { return !!defOf(type); } catch { return false; } });

/** A drawing on the page as big pixels in the boards' inks. */
async function dotted(svg: SVGSVGElement): Promise<string> {
  const w = svg.clientWidth, h = svg.clientHeight, copy = svg.cloneNode(true) as SVGSVGElement, style = getComputedStyle(svg);
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', String(w * 2));
  copy.setAttribute('height', String(h * 2));
  copy.setAttribute('font-family', 'Helvetica Neue, Arial, sans-serif');
  const text = new XMLSerializer().serializeToString(copy).replace(/var\((--[\w-]+)\)/g, (_, name: string) => style.getPropertyValue(name).trim()); // On its own it can't see the page's colours.
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
  await image.decode();
  const sheet = Object.assign(document.createElement('canvas'), { width: w * 2, height: h * 2 });
  sheet.getContext('2d')!.drawImage(image, 0, 0, w * 2, h * 2);
  return dither(sheet, Math.round(w / 2), Math.round(h / 2)).toDataURL();
}

/** Pixels until the pointer is on it, then the part itself. */
function Item({ type }: { type: string }) {
  const ref = useRef<HTMLDivElement>(null), [dots, setDots] = useState('');
  useEffect(() => {
    let on = true;
    const svg = ref.current!.querySelector('svg');
    if (svg) void dotted(svg).then((d) => { if (on) setDots(d); }, () => {}); // The plain drawing will do.
    return () => { on = false; };
  }, []);
  return (
    <div ref={ref} className="group relative shrink-0">
      <PartIcon type={type} className={cn('h-24 w-auto transition-opacity duration-300 sm:h-36', dots && 'opacity-0 group-hover:opacity-100')} />
      {dots && <img src={dots} alt="" draggable={false} className="absolute inset-0 size-full transition-opacity duration-300 [image-rendering:pixelated] group-hover:opacity-0" />}
    </div>
  );
}

/** Parts going by. They stop for the pointer. */
export const Shelf = () => (
  <div aria-hidden className="overflow-hidden py-20 sm:py-28">
    <div className="flex w-max hover:[animation-play-state:paused] motion-safe:animate-[bb-shelf_70s_linear_infinite]">
      {[0, 1].map((n) => <div key={n} className="flex shrink-0 items-center gap-12 pr-12 sm:gap-20 sm:pr-20">{TYPES.map((type) => <Item key={type} type={type} />)}</div>)}
    </div>
  </div>
);
