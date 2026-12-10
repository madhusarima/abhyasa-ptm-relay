import type { Role } from '../types';

export interface Session { token: string; role: Role; label: string }
const KEY = 'av_session';

export const getSession = (): Session | null => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; }
};
export const setSession = (s: Session | null) => {
  if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY);
  window.dispatchEvent(new Event('av-session'));
};

// The server's clock is the truth for every timer; phones and tablets can be minutes off.
let offsetMs = 0;
export const syncClock = (serverNowMs?: number) => { if (typeof serverNowMs === 'number') offsetMs = serverNowMs - Date.now(); };
export const serverNow = () => Date.now() + offsetMs;

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public body: Record<string, unknown> = {}) { super(message); }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const s = getSession();
  const headers = new Headers(init.headers);
  if (s) { headers.set('Authorization', `Bearer ${s.token}`); headers.set('X-Auth-Token', s.token); }
  let res: Response;
  try { res = await fetch(path, { ...init, headers }); }
  catch { throw new ApiError(0, 'OFFLINE', 'No connection. Check your internet and try again.'); }
  const isJson = res.headers.get('content-type')?.includes('json');
  const body = isJson ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && s && body?.code === 'UNAUTHENTICATED') setSession(null);
    throw new ApiError(res.status, body?.code ?? 'ERROR', body?.message ?? 'Something went wrong.', body ?? {});
  }
  const data = (isJson ? body : await res.text()) as T;
  if (data && typeof data === 'object' && 'serverNowMs' in data) syncClock((data as { serverNowMs: number }).serverNowMs);
  return data;
}

const json = (method: string, body?: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
});

export const api = {
  get: <T>(path: string) => call<T>(path),
  post: <T>(path: string, body?: unknown) => call<T>(path, json('POST', body)),
  postCsv: <T>(path: string, text: string) => call<T>(path, { method: 'POST', headers: { 'Content-Type': 'text/csv' }, body: text }),
  async download(path: string, filename: string) {
    const s = getSession();
    const res = await fetch(path, { headers: s ? { Authorization: `Bearer ${s.token}`, 'X-Auth-Token': s.token } : {} });
    if (!res.ok) throw new ApiError(res.status, 'ERROR', 'Could not download the file.');
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: filename });
    a.click();
    URL.revokeObjectURL(url);
  },
};
