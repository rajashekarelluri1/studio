import { useSyncExternalStore } from 'react';

// Playback time lives outside React state so 60fps updates only re-render the
// few components that display it (playhead, timecode), not the whole editor.
export function createTimeStore() {
  let t = 0;
  const subs = new Set<() => void>();
  return {
    get: () => t,
    set: (v: number) => { if (v !== t) { t = v; subs.forEach((s) => s()); } },
    subscribe: (cb: () => void) => { subs.add(cb); return () => subs.delete(cb); },
  };
}
export type TimeStore = ReturnType<typeof createTimeStore>;
export const useTime = (s: TimeStore) => useSyncExternalStore(s.subscribe, s.get);
