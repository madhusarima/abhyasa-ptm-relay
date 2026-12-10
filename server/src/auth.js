import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from './errors.js';

const b64 = (s) => Buffer.from(s).toString('base64url');
const mac = (body, secret) => createHmac('sha256', secret).update(body).digest('base64url');

export function signToken(payload, secret, ttlMs = 36 * 3600 * 1000) {
  const body = b64(JSON.stringify({ ...payload, exp: Date.now() + ttlMs }));
  return `${body}.${mac(body, secret)}`;
}

export function verifyToken(token, secret) {
  if (typeof token !== 'string') return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const good = Buffer.from(mac(body, secret));
  const got = Buffer.from(sig);
  if (good.length !== got.length || !timingSafeEqual(good, got)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch { return null; }
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && timingSafeEqual(x, y);
}

// Express middleware: requires a token with one of the roles.
export function requireRole(secret, ...roles) {
  return (req, _res, next) => {
    const t = verifyToken((req.headers.authorization ?? '').replace(/^Bearer /, ''), secret);
    if (!t) return next(new AppError(401, 'UNAUTHENTICATED', 'Please sign in again.'));
    if (!roles.includes(t.role)) return next(new AppError(403, 'FORBIDDEN', 'This page is not for your sign-in.'));
    req.auth = t;
    next();
  };
}

// Counts FAILED sign-ins per visitor so a PIN cannot be guessed in bulk. Good logins never count,
// so a whole school behind one shared address is not locked out.
export function limiter(max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = String(req.headers['x-forwarded-for'] ?? req.ip).split(',')[0].trim();
    const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    hits.set(key, list);
    if (list.length >= max) return next(new AppError(429, 'TOO_MANY_TRIES', 'Too many wrong tries. Wait a few minutes and try again.'));
    res.on('finish', () => { if (res.statusCode === 401) list.push(Date.now()); });
    next();
  };
}
