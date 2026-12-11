import { AppError } from '../errors.js';
import { slotTime, windowOfSlot } from '../domain/slots.js';

// A small public notice board: "times just opened up". Desk and time only, never a family or child.
export function recordFreed(db, kind, familyId, freed, now = Date.now()) {
  const out = [];
  for (const f of freed) {
    if (db.prepare('SELECT 1 FROM bookings WHERE teacher_id = ? AND slot_index = ?').get(f.teacherId, f.slotIndex)) continue;
    const t = db.prepare('SELECT name, desk_label FROM teachers WHERE id = ?').get(f.teacherId);
    if (!t) continue;
    out.push({ teacherId: f.teacherId, teacherName: t.name, deskLabel: t.desk_label, slotIndex: f.slotIndex, slotTime: slotTime(f.slotIndex), session: windowOfSlot(f.slotIndex) });
  }
  if (!out.length) return null;
  out.sort((a, b) => a.slotIndex - b.slotIndex);
  db.prepare('DELETE FROM events WHERE at_ms < ?').run(now - 86400000);
  const info = db.prepare('INSERT INTO events (kind, at_ms, family_id, payload) VALUES (?,?,?,?)').run(kind, now, familyId, JSON.stringify(out));
  return { id: Number(info.lastInsertRowid), kind, freed: out };
}

export function eventsSince(db, since, myFamily) {
  const latest = db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM events').get().m;
  if (since === null) return { latest, events: [] };
  const events = db.prepare('SELECT id, kind, at_ms, family_id, payload FROM events WHERE id > ? ORDER BY id LIMIT 20').all(since)
    .map((r) => ({ id: r.id, kind: r.kind, atMs: r.at_ms, mine: myFamily != null && r.family_id === myFamily, freed: JSON.parse(r.payload) }));
  return { latest, events };
}

// "teacher|slot" for times freed in the last 30 minutes: plans that use them are shown first.
export function recentFreedKeys(db, now = Date.now()) {
  const keys = new Set();
  for (const r of db.prepare('SELECT payload FROM events WHERE at_ms >= ?').all(now - 1800000)) {
    for (const f of JSON.parse(r.payload)) keys.add(`${f.teacherId}|${f.slotIndex}`);
  }
  return keys;
}

export function cancelPlan(db, familyId) {
  const tx = db.transaction(() => {
    if (db.prepare("SELECT 1 FROM bookings WHERE family_id = ? AND status != 'PENDING' LIMIT 1").get(familyId)) {
      throw new AppError(409, 'BOOKING_LOCKED', 'Your meetings have already started, so the plan cannot be cancelled.');
    }
    const released = db.prepare('SELECT teacher_id AS teacherId, slot_index AS slotIndex FROM bookings WHERE family_id = ?').all(familyId);
    if (!released.length) throw new AppError(404, 'NO_PLAN', 'You have no plan to cancel.');
    db.prepare('DELETE FROM bookings WHERE family_id = ?').run(familyId);
    return released;
  });
  const released = tx();
  recordFreed(db, 'cancel', familyId, released);
  return { cancelled: released.length, changed: released };
}
