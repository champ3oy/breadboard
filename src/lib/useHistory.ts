import { useCallback, useEffect, useRef, useState } from 'react';
import { useViewOnly } from './viewOnly';

/** Passes on a file's text each time someone else changes it. */
export type Live = (take: (text: string) => void) => () => void;

/** A value with undo and redo, saved whenever it changes. For someone who can only view, nothing here changes it but what others do. */
export function useHistory<T>(initial: T, save: (value: T) => void, live?: Live, parse?: (text: string) => T) {
  const locked = useViewOnly();
  const [state, setState] = useState({ past: [] as T[], value: initial, future: [] as T[] });
  /** For the middle of a drag: shown and saved, but not a step of its own. */
  const preview = useCallback((value: T) => { if (!locked) setState((s) => ({ ...s, value })); }, [locked]);
  const push = useCallback((value: T, before?: T) => setState((s) => {
    const from = before ?? s.value;
    return value === from ? s : { past: [...s.past.slice(-99), from], value, future: [] };
  }), []);
  const commit = useCallback((value: T, before?: T) => { if (!locked) push(value, before); }, [locked, push]);
  const undo = useCallback(() => setState((s) => (s.past.length ? { past: s.past.slice(0, -1), value: s.past.at(-1)!, future: [s.value, ...s.future] } : s)), []);
  const redo = useCallback(() => setState((s) => (s.future.length ? { past: [...s.past, s.value], value: s.future[0]!, future: s.future.slice(1) } : s)), []);
  const saved = useRef(initial), saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => { if (saved.current !== state.value) { saved.current = state.value; saveRef.current(state.value); } }, [state.value]);
  // Someone else's change is a step like any other, so it can be undone.
  const read = useRef(parse);
  read.current = parse;
  useEffect(() => live?.((text) => { try { const next = read.current!(text); saved.current = next; push(next); } catch { /* Not a file this can show: opening it again says why. */ } }), [live, push]);
  const none = () => undefined;
  return { value: state.value, preview, commit, undo: locked ? none : undo, redo: locked ? none : redo, canUndo: !locked && state.past.length > 0, canRedo: !locked && state.future.length > 0 };
}

/** Window shortcuts that stay out of the way of typing, menus and dialogs. */
export function useKeys(handler: (e: KeyboardEvent, act: (run: () => void) => void) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const path = e.composedPath()[0] as HTMLElement;
      // The file tree lives in a shadow root and has keys of its own.
      if ((e.target as HTMLElement).closest?.('input:not([type=checkbox]), select, textarea, [contenteditable=true], [role=dialog], [role=menu], [data-file-tree]') || path.closest?.('input:not([type=checkbox]), [role=treeitem], [role=tree]')) return;
      ref.current(e, (run) => { e.preventDefault(); run(); });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
