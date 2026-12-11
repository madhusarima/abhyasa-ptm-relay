import { useEffect, useSyncExternalStore } from 'react';
import { api, getSession } from './api';

export interface FreedSlot { teacherId: string; teacherName: string; deskLabel: string; slotIndex: number; slotTime: string; session: 'MORNING' | 'AFTERNOON' }
export interface PlanEvent { id: number; kind: 'cancel' | 'change'; atMs: number; mine: boolean; freed: FreedSlot[] }

// The notice board: every signed-in screen asks every few seconds whether times were given back.
let queue: PlanEvent[] = [];
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const POLL_MS = 4000;

export const dismissEvent = () => { queue = queue.slice(1); emit(); };
export const useEventQueue = () => useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => queue);

export function usePlanEvents() {
  useEffect(() => {
    let since: number | null = null;
    let stop = false;
    const tick = async () => {
      if (document.hidden || !getSession()) return;
      try {
        const r = await api.get<{ latest: number; events: PlanEvent[] }>(since === null ? '/api/events' : `/api/events?since=${since}`);
        if (stop) return;
        const first = since === null;
        since = r.latest;
        if (first) return;
        const fresh = r.events.filter((e) => !e.mine);
        if (r.events.length) window.dispatchEvent(new Event('av-plan-event'));
        if (fresh.length) { queue = [...queue, ...fresh]; emit(); }
      } catch { /* offline for a moment: try again next tick */ }
    };
    void tick();
    const id = setInterval(tick, POLL_MS);
    const vis = () => { if (!document.hidden) void tick(); };
    document.addEventListener('visibilitychange', vis);
    return () => { stop = true; clearInterval(id); document.removeEventListener('visibilitychange', vis); queue = []; };
  }, []);
}
