import { createContext, useContext } from 'react';

/** Where an editor can put its panel with a portal: beside the sheet. */
export type Slots = { side: HTMLElement | null };
export const SlotsContext = createContext<Slots>({ side: null });
export const useSlots = () => useContext(SlotsContext);
