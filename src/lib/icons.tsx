/** Icons Tabler doesn't have, drawn like its filled ones: 24 units across, one solid colour. */
import type { ReactNode } from 'react';
type Props = { className?: string };
const Icon = ({ className, children }: Props & { children: ReactNode }) => <svg aria-hidden viewBox="0 0 24 24" fill="currentColor" className={className}>{children}</svg>;

/** A board with an outline of its own, and a corner to drag. */
export const ShapeIcon = ({ className }: Props) => <Icon className={className}><path d="M5 3h8a2 2 0 0 1 2 2v3a1 1 0 0 0 1 1h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" /><circle cx="19.5" cy="4.5" r="2" /></Icon>;

/** An LED beside a resistor. */
export const ComponentsIcon = ({ className }: Props) => <Icon className={className}><path d="M7 2.5A4.5 4.5 0 0 1 11.5 7v4a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V7A4.5 4.5 0 0 1 7 2.5Z" /><rect x="4.2" y="13" width="1.9" height="8.5" rx=".95" /><rect x="7.9" y="13" width="1.9" height="6" rx=".95" /><rect x="14.5" y="6.5" width="7" height="11" rx="2" /><rect x="17.05" y="2.5" width="1.9" height="19" rx=".95" /></Icon>;

/** A chip, with its legs and the notch that marks its top. */
export const ChipIcon = ({ className }: Props) => <Icon className={className}><path d="M8.5 2.5H10a2 2 0 0 0 4 0h1.5a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2Z" />{[1.5, 18.5].flatMap((x) => [6, 11, 16].map((y) => <rect key={`${x} ${y}`} x={x} y={y} width="4" height="2" rx="1" />))}</Icon>;
