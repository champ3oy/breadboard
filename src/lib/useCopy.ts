import { useEffect, useRef, useState } from 'react';

/** Copies text and says so for a moment; `failed` when the browser refuses. */
export function useCopy() {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle'), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async (value: string): Promise<boolean> => {
    clearTimeout(timer.current);
    let ok = true;
    try { await navigator.clipboard.writeText(value); } catch { ok = false; }
    setState(ok ? 'copied' : 'failed');
    timer.current = setTimeout(() => setState('idle'), 2000);
    return ok;
  };
  return { state, copy };
}
