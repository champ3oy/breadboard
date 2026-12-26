import type { Layer } from '@/model/pcb';

// The colours PCB people know from KiCad. The rest are in index.css, for each theme.
export const COPPER: Record<Layer, string> = { top: '#cf2233', bottom: '#4682d8' };
export const PAD: Record<Layer, string> = { top: '#dd3543', bottom: '#5a92e0' }, HOLE_IN: Record<Layer, string> = { top: '#8d1522', bottom: '#2a569b' };
export const AREA = '#e02fd4';
