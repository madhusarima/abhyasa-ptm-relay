import { io, type Socket } from 'socket.io-client';
import { getSession, syncClock } from './api';

let sock: Socket | null = null;
let usedToken = '';

function get(): Socket | null {
  const s = getSession();
  if (!s) { sock?.disconnect(); sock = null; usedToken = ''; return null; }
  if (!sock || usedToken !== s.token) {
    sock?.disconnect();
    usedToken = s.token;
    sock = io({ auth: { token: s.token }, transports: ['polling'] });
    for (const ev of ['hello', 'relay:updated', 'queue:shifted', 'matrix:changed']) {
      sock.on(ev, (m: { serverNowMs?: number }) => syncClock(m?.serverNowMs));
    }
  }
  return sock;
}

export function onSocket(event: string, cb: (payload?: unknown) => void): () => void {
  const s = get();
  if (!s) return () => {};
  s.on(event, cb);
  return () => { s.off(event, cb); };
}
