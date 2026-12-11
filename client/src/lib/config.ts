import { useSyncExternalStore } from 'react';
import { useLang, type Lang } from './i18n';

// The meeting date lives on the server so the office can change it. Until it loads, the planned date is shown.
let iso = '2026-12-12';
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export async function loadConfig() {
  try {
    const r = await fetch('/api/config');
    if (r.ok) { const j = (await r.json()) as { eventDate?: string }; if (j.eventDate && j.eventDate !== iso) { iso = j.eventDate; emit(); } }
  } catch { /* offline: keep what we have */ }
}
export function setEventDateLocal(next: string) { iso = next; emit(); }

export function formatEventDate(day: string, lang: Lang) {
  const d = new Date(`${day}T00:00:00`);
  return new Intl.DateTimeFormat(lang === 'te' ? 'te-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}

export function useEventDate() {
  const day = useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => iso);
  const { lang } = useLang();
  return { iso: day, label: formatEventDate(day, lang) };
}
