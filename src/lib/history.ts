import { useCallback, useRef, useState } from 'react';

// Undo/redo history for an immutable document. `set` with {merge:true} folds rapid
// changes (e.g. dragging a slider) into a single undo step.
export function useHistory<T>(initial: T, limit = 100) {
  const [state, setState] = useState({ past: [] as T[], present: initial, future: [] as T[] });
  const lastMerge = useRef<{ key: string; at: number } | null>(null);

  const set = useCallback((updater: T | ((cur: T) => T), opts?: { merge?: string }) => {
    setState((s) => {
      const next = typeof updater === 'function' ? (updater as (c: T) => T)(s.present) : updater;
      if (next === s.present) return s;
      const now = Date.now();
      const canMerge = opts?.merge && lastMerge.current && lastMerge.current.key === opts.merge && now - lastMerge.current.at < 800;
      lastMerge.current = opts?.merge ? { key: opts.merge, at: now } : null;
      if (canMerge) return { ...s, present: next, future: [] };
      return { past: [...s.past, s.present].slice(-limit), present: next, future: [] };
    });
  }, [limit]);

  const undo = useCallback(() => setState((s) => {
    if (!s.past.length) return s;
    lastMerge.current = null;
    return { past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future] };
  }), []);

  const redo = useCallback(() => setState((s) => {
    if (!s.future.length) return s;
    lastMerge.current = null;
    return { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1) };
  }), []);

  const reset = useCallback((v: T) => setState({ past: [], present: v, future: [] }), []);

  return { doc: state.present, set, undo, redo, reset, canUndo: state.past.length > 0, canRedo: state.future.length > 0 };
}
