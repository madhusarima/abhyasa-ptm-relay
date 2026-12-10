import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, serverNow } from './api';
import { onSocket } from './socket';

// Loads data, and keeps it fresh: pushed changes (Node build) or polling, plus a reload when the tab comes back.
// Hosts without WebSockets (Hostinger web plans) refresh by polling; the Node build can listen for pushes instead.
const SOCKET = import.meta.env.VITE_REALTIME === 'socket';

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[], events: string[] = [], pollMs = 4000) {
  const [state, setState] = useState<{ data?: T; error?: ApiError; loading: boolean }>({ loading: true });
  const seq = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(async () => {
    const id = ++seq.current;
    try {
      const data = await fn();
      if (id === seq.current) setState({ data, loading: false });
    } catch (e) {
      if (id === seq.current) setState((s) => ({ data: s.data, error: e as ApiError, loading: false }));
    }
  }, deps);
  useEffect(() => { setState((s) => ({ ...s, loading: true })); void reload(); }, [reload]);
  useEffect(() => {
    if (!events.length) return;
    let timer: ReturnType<typeof setTimeout>;
    const soon = () => { clearTimeout(timer); timer = setTimeout(() => void reload(), 120); };
    const offs = SOCKET ? [...events, 'connect'].map((ev) => onSocket(ev, soon)) : [];
    const poll = setInterval(() => { if (!document.hidden) void reload(); }, SOCKET ? 20000 : pollMs);
    const vis = () => { if (!document.hidden) void reload(); };
    document.addEventListener('visibilitychange', vis);
    return () => { offs.forEach((o) => o()); clearInterval(poll); clearTimeout(timer); document.removeEventListener('visibilitychange', vis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload, events.join()]);
  return { ...state, reload };
}

export const mmss = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

// remaining = started + duration - server time, redrawn every 250 ms so it never drifts.
export function useCountdown(startedAtMs: number | null | undefined, durationSec: number) {
  const [now, setNow] = useState(serverNow());
  useEffect(() => {
    if (!startedAtMs) return;
    setNow(serverNow());
    const id = setInterval(() => setNow(serverNow()), 250);
    return () => clearInterval(id);
  }, [startedAtMs]);
  if (!startedAtMs) return { remaining: durationSec, over: 0, warn: false, label: mmss(durationSec), running: false };
  const left = Math.ceil((startedAtMs + durationSec * 1000 - now) / 1000);
  const remaining = Math.max(0, left);
  return { remaining, over: Math.max(0, -left), warn: remaining <= 60, label: mmss(remaining), running: true };
}

// A soft two-note chime. The audio context is made on a tap, as browsers require.
let ctx: AudioContext | null = null;
export function enableChime() { ctx ??= new AudioContext(); void ctx.resume(); chime(1); }
export function chime(times = 2) {
  if (!ctx) return;
  for (let i = 0; i < times; i++) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const t = ctx.currentTime + i * 0.35;
    o.frequency.value = i % 2 ? 660 : 880;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.32);
  }
}
