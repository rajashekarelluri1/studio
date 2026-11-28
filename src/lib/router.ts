import { useEffect, useState } from 'react';

// Tiny router: in-memory state mirrored to the URL hash where the host allows it.
// (Inside sandboxed frames the hash may not be writable, so memory is the source of truth.)
let current = (() => { try { return location.hash.replace(/^#/, '') || '/'; } catch { return '/'; } })();
const subs = new Set<(r: string) => void>();

export function navigate(path: string) {
  current = path;
  subs.forEach((s) => s(path));
  try { if (location.hash.replace(/^#/, '') !== path) history.pushState(null, '', '#' + path); } catch { /* ignore */ }
}

try {
  addEventListener('popstate', () => {
    const h = location.hash.replace(/^#/, '') || '/';
    if (h !== current) { current = h; subs.forEach((s) => s(h)); }
  });
  addEventListener('hashchange', () => {
    const h = location.hash.replace(/^#/, '') || '/';
    if (h !== current) { current = h; subs.forEach((s) => s(h)); }
  });
} catch { /* ignore */ }

export function useRoute() {
  const [route, setRoute] = useState(current);
  useEffect(() => { subs.add(setRoute); setRoute(current); return () => { subs.delete(setRoute); }; }, []);
  return route;
}

// Intercept in-app <a href="#/..."> clicks so they go through the router.
try {
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest?.('a[href^="#/"]') as HTMLAnchorElement | null;
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    navigate(a.getAttribute('href')!.slice(1));
  });
} catch { /* ignore */ }
