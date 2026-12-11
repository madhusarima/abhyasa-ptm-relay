import { AppError } from '../errors.js';

// Settings the office can change while the app is running. The meeting date: what the office saved, else the configured one.
export function getEventDate(db, cfg) {
  return db.prepare("SELECT v FROM settings WHERE k = 'eventDate'").get()?.v ?? cfg.eventDate;
}

export function setEventDate(db, raw) {
  const d = typeof raw === 'string' ? raw.trim() : '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  const real = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toISOString().slice(0, 10) === d && +m[1] >= 2020 && +m[1] <= 2100;
  if (!real) throw new AppError(400, 'BAD_DATE', 'Choose a real date.');
  db.prepare("INSERT INTO settings (k, v) VALUES ('eventDate', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(d);
  return d;
}

export const getSetting = (db, k) => db.prepare('SELECT v FROM settings WHERE k = ?').get(k)?.v ?? null;
export const putSetting = (db, k, v) => db.prepare('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, String(v));
