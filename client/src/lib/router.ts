import { useSyncExternalStore } from 'react';

const subscribe = (cb: () => void) => {
  window.addEventListener('popstate', cb);
  window.addEventListener('av-nav', cb);
  return () => { window.removeEventListener('popstate', cb); window.removeEventListener('av-nav', cb); };
};
const snap = () => window.location.pathname + window.location.search;

export const useLocation = () => useSyncExternalStore(subscribe, snap);

export function navigate(to: string, replace = false) {
  if (to === snap()) return;
  window.history[replace ? 'replaceState' : 'pushState'](null, '', to);
  window.dispatchEvent(new Event('av-nav'));
}
export function setQuery(key: string, value: string) {
  const u = new URL(window.location.href);
  u.searchParams.set(key, value);
  navigate(u.pathname + u.search, true);
}
