import { createContext, type ReactNode, use } from 'react';

/** Whether the open project is one this person can look at and run, but not change. */
export const ViewOnly = createContext(false);
export const useViewOnly = () => use(ViewOnly);
/** What only makes sense for someone who can change things. */
export const EditOnly = ({ children }: { children: ReactNode }) => (useViewOnly() ? null : children);
/** Controls worth seeing either way: they're turned off for someone who can only view. */
export const Locked = ({ children }: { children: ReactNode }) => <fieldset disabled={useViewOnly()} className="contents">{children}</fieldset>;
