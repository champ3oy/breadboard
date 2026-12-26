import { Avatar, Style } from '@dicebear/core';
import disco from '@dicebear/styles/disco.json';
import { useMemo } from 'react';
import { cn } from './utils';

const style = new Style(disco);
/** The picture Milkbox gives someone with this name. Drawn here, so the name isn't sent to anyone. */
export function UserAvatar({ name, className }: { name: string; className?: string }) {
  const src = useMemo(() => new Avatar(style, { seed: name }).toDataUri(), [name]);
  return <img src={src} alt="" draggable={false} className={cn('size-8 shrink-0 rounded-full bg-muted', className)} />;
}
