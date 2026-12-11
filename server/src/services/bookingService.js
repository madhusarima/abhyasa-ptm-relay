import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { familyNeeds } from './bundleEngine.js';
import { isBuffer, windowOfSlot } from '../domain/slots.js';
import { recordFreed } from './eventService.js';

export function bookingViews(db, where, ...params) {
  return db
    .prepare(
      `SELECT b.id, b.family_id AS familyId, b.student_id AS studentId, s.student_name AS studentName, s.grade,
              b.teacher_id AS teacherId, t.name AS teacherName, t.desk_label AS deskLabel,
              b.subjects_label AS subjectsLabel, b.slot_index AS slotIndex, b.sequence_order AS sequenceOrder,
              b.status, b.attendance, b.started_at_ms AS startedAtMs, b.completed_at_ms AS completedAtMs
       FROM bookings b JOIN students s ON s.id = b.student_id JOIN teachers t ON t.id = b.teacher_id
       ${where}`,
    )
    .all(...params);
}

// Writes the whole itinerary or nothing. The UNIQUE constraints are the last guard against double-booking.
export function lockBundle(db, familyId, steps) {
  if (!Array.isArray(steps) || !steps.length) throw new AppError(400, 'BAD_BUNDLE', 'No meetings were chosen.');
  const needs = familyNeeds(db, familyId);
  if (!needs.length) throw new AppError(404, 'NO_STUDENTS', 'Family not found.');
  const want = new Map();
  for (const s of needs) for (const d of s.desks) want.set(`${s.id}|${d.teacherId}`, { ...d, wing: s.wing });

  const sorted = [...steps].sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  const bad = (m) => new AppError(400, 'BAD_BUNDLE', m);
  if (sorted.length !== want.size) throw bad('The plan must include every teacher for every child.');
  const seen = new Set();
  const slots = new Set();
  let prev = null;
  sorted.forEach((s, i) => {
    const key = `${s.studentId}|${s.teacherId}`;
    if (!want.has(key) || seen.has(key)) throw bad('The plan has a wrong or repeated teacher.');
    seen.add(key);
    if (!Number.isInteger(s.slotIndex) || s.slotIndex < 0 || s.slotIndex > 49 || isBuffer(s.slotIndex)) throw bad('A slot is not bookable.');
    if (slots.has(s.slotIndex)) throw bad('Two meetings share one slot.');
    slots.add(s.slotIndex);
    if (s.sequenceOrder !== i + 1) throw bad('Meeting order is not 1, 2, 3 and so on.');
    if (prev) {
      if (s.slotIndex <= prev.slotIndex) throw bad('Meetings must run in time order.');
      if (windowOfSlot(s.slotIndex) !== windowOfSlot(prev.slotIndex)) throw bad('All meetings must be in one session.');
      if (want.get(key).wing !== prev.wing && s.slotIndex - prev.slotIndex < 2) throw bad('Leave one slot to walk between wings.');
    }
    prev = { slotIndex: s.slotIndex, wing: want.get(key).wing };
  });

  const insert = db.prepare(
    `INSERT INTO bookings (id, family_id, student_id, teacher_id, subjects_label, slot_index, sequence_order) VALUES (?,?,?,?,?,?,?)`,
  );
  const tx = db.transaction(() => {
    if (db.prepare("SELECT 1 FROM bookings WHERE family_id = ? AND status != 'PENDING' LIMIT 1").get(familyId)) {
      throw new AppError(409, 'BOOKING_LOCKED', 'Your meetings have already started, so the plan cannot change.');
    }
    const old = db.prepare('SELECT teacher_id, slot_index FROM bookings WHERE family_id = ?').all(familyId);
    db.prepare('DELETE FROM bookings WHERE family_id = ?').run(familyId);
    for (const s of sorted) {
      insert.run(randomUUID(), familyId, s.studentId, s.teacherId, want.get(`${s.studentId}|${s.teacherId}`).subjectsLabel, s.slotIndex, s.sequenceOrder);
    }
    return old;
  });
  let released;
  try {
    released = tx();
  } catch (e) {
    if (e?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      throw new AppError(409, 'SLOT_TAKEN', 'One or more slots were just booked by another parent. Showing fresh plans.');
    }
    throw e;
  }
  const kept = new Set(sorted.map((s) => `${s.teacherId}|${s.slotIndex}`));
  recordFreed(db, 'change', familyId, released.map((r) => ({ teacherId: r.teacher_id, slotIndex: r.slot_index })).filter((r) => !kept.has(`${r.teacherId}|${r.slotIndex}`)));
  return {
    bookings: bookingViews(db, 'WHERE b.family_id = ? ORDER BY b.sequence_order', familyId),
    changed: [...released, ...sorted].map((s) => ({ teacherId: s.teacher_id ?? s.teacherId, slotIndex: s.slot_index ?? s.slotIndex })),
  };
}
