import { randomInt } from 'node:crypto';
import { AppError } from '../errors.js';
import { getSetting, putSetting } from './settingsService.js';

// Welcome desk: the school's gate. A senior teacher types a child's code; the whole family is marked as arrived.
// Everyone signed in may look at the list; only the welcome desk may add to it or undo.
export const gateRequired = (db) => (getSetting(db, 'gateRequired') ?? '1') !== '0';
export const setGateRequired = (db, on) => putSetting(db, 'gateRequired', on ? '1' : '0');
export function welcomePin(db) {
  let p = getSetting(db, 'welcomePin');
  if (p === null) { p = String(randomInt(1000, 10000)); putSetting(db, 'welcomePin', p); }
  return p;
}
export const hasArrived = (db, fid) => !!db.prepare('SELECT 1 FROM arrivals WHERE family_id = ?').get(fid);
const children = (db, fid) => db.prepare('SELECT id AS code, student_name AS name, grade FROM students WHERE family_id = ? ORDER BY id').all(fid);

// The student code (e.g. 101). If a 6-digit parent PIN is typed instead, accept it when it points to one family.
function findStudentForGate(db, code) {
  const s = db.prepare('SELECT id, family_id FROM students WHERE UPPER(id) = UPPER(?)').get(code);
  if (s) return s;
  if (/^\d{6}$/.test(code)) {
    const hits = db.prepare('SELECT id, family_id FROM students WHERE login_pin = ? ORDER BY id').all(code);
    if (new Set(hits.map((h) => h.family_id)).size === 1) return hits[0];
    if (hits.length) throw new AppError(409, 'CODE_NEEDED', 'More than one family has this PIN. Please type the student code number instead (the short number, for example 101).');
  }
  throw new AppError(404, 'UNKNOWN_CODE', `No student has the code ${code}. Type the student code number (the short number from the student list, for example 101), not the parent PIN.`);
}

export function gateCheckin(db, rawCode, reflection = true, now = Date.now()) {
  const code = String(rawCode ?? '').trim();
  if (!code) throw new AppError(400, 'NO_CODE', 'Type the student code number.');
  const s = findStudentForGate(db, code);
  const fam = db.prepare('SELECT parent_name AS parentName FROM families WHERE id = ?').get(s.family_id);
  let a = db.prepare('SELECT at_ms, reflection FROM arrivals WHERE family_id = ?').get(s.family_id);
  const already = !!a;
  if (!a) {
    db.prepare('INSERT INTO arrivals (family_id, code, at_ms, reflection) VALUES (?,?,?,?)').run(s.family_id, s.id, now, reflection ? 1 : 0);
    a = db.prepare('SELECT at_ms, reflection FROM arrivals WHERE family_id = ?').get(s.family_id);
  }
  return { already, parentName: fam.parentName, children: children(db, s.family_id), atMs: a.at_ms, reflection: a.reflection === 1 };
}

export function gateUndo(db, rawCode) {
  const s = findStudentForGate(db, String(rawCode ?? '').trim());
  if (db.prepare("SELECT 1 FROM bookings WHERE family_id = ? AND status != 'PENDING'").get(s.family_id)) {
    throw new AppError(409, 'MEETING_STARTED', 'A meeting has already started for this family, so the registration stays.');
  }
  db.prepare('DELETE FROM arrivals WHERE family_id = ?').run(s.family_id);
  return { ok: true };
}

// names false: counts only (parents never see other families).
export function gateList(db, names, now = Date.now()) {
  const n = (sql) => db.prepare(sql).get().n;
  const out = {
    required: gateRequired(db), familiesTotal: n('SELECT COUNT(*) AS n FROM families'), familiesBooked: n('SELECT COUNT(DISTINCT family_id) AS n FROM bookings'),
    arrived: n('SELECT COUNT(*) AS n FROM arrivals'),
    arrivedBooked: n('SELECT COUNT(DISTINCT a.family_id) AS n FROM arrivals a JOIN bookings b ON b.family_id = a.family_id'),
    serverNowMs: now, entries: [],
  };
  if (!names) return out;
  const st = db.prepare('SELECT status, COUNT(*) AS n FROM bookings WHERE family_id = ? GROUP BY status');
  out.entries = db.prepare('SELECT a.family_id AS fid, a.at_ms AS atMs, a.reflection, f.parent_name AS parentName FROM arrivals a JOIN families f ON f.id = a.family_id ORDER BY a.at_ms DESC').all().map((r) => {
    const by = Object.fromEntries(st.all(r.fid).map((x) => [x.status, x.n]));
    const meetings = Object.values(by).reduce((a, b) => a + b, 0);
    return { parentName: r.parentName, children: children(db, r.fid), atMs: r.atMs, reflection: r.reflection === 1, booked: meetings > 0, met: by.ATTENDED ?? 0, meetings };
  });
  return out;
}

export function familyGate(db, fid) {
  const a = db.prepare('SELECT at_ms, reflection FROM arrivals WHERE family_id = ?').get(fid);
  return { required: gateRequired(db), arrived: !!a, atMs: a ? a.at_ms : null, reflection: a ? a.reflection === 1 : false };
}
