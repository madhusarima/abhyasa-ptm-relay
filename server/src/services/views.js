import { getEventDate } from './settingsService.js';
import { bookingViews } from './bookingService.js';
import { familyNeeds } from './bundleEngine.js';
import { slotTime, slotStartMinutes } from '../domain/slots.js';
import { toCsv } from './csv.js';
import { familyGate, gateRequired, welcomePin } from './gateService.js';
import { leaveNotes } from './staffService.js';
import { onLeaveIds } from '../domain/roster.js';

const withTime = (b) => ({ ...b, slotTime: slotTime(b.slotIndex) });
export const remainingSec = (b, now, durSec) => (b.startedAtMs ? Math.max(0, Math.ceil((b.startedAtMs + durSec * 1000 - now) / 1000)) : durSec);

export function familyOverview(db, familyId) {
  const fam = db.prepare('SELECT id, parent_name AS parentName, mobile_number AS mobileNumber FROM families WHERE id = ?').get(familyId);
  const siblings = familyNeeds(db, familyId).map((s) => ({
    id: s.id, studentName: s.studentName, grade: s.grade, classCode: s.classCode, wing: s.wing,
    desks: s.desks.map((d) => ({ teacherName: d.teacherName, deskLabel: d.deskLabel, subjectsLabel: d.subjectsLabel })),
  }));
  const booked = db.prepare('SELECT COUNT(*) AS n FROM bookings WHERE family_id = ?').get(familyId).n;
  const started = !!db.prepare("SELECT 1 FROM bookings WHERE family_id = ? AND status != 'PENDING' LIMIT 1").get(familyId);
  return { ...fam, siblings, totalDesks: siblings.reduce((n, s) => n + s.desks.length, 0), hasBooking: booked > 0, locked: started, leaveNotes: leaveNotes(db, siblings) };
}

// The parent's live relay pass.
export function familyPass(db, familyId, cfg, now = Date.now()) {
  const overview = familyOverview(db, familyId);
  const bookings = bookingViews(db, 'WHERE b.family_id = ? ORDER BY b.sequence_order', familyId).map(withTime);
  const live = bookings.find((b) => b.status === 'IN_PROGRESS') ?? null;
  const next = bookings.find((b) => b.status === 'PENDING') ?? null;
  const attendedCount = bookings.filter((b) => b.status === 'ATTENDED').length;
  let waitSec = null;
  if (next) {
    let wait = live ? remainingSec(live, now, cfg.slotDurationSec) + cfg.changeoverSec : 0;
    const deskLive = bookingViews(db, "WHERE b.teacher_id = ? AND b.status = 'IN_PROGRESS' AND b.family_id != ?", next.teacherId, familyId)[0];
    if (deskLive) wait = Math.max(wait, remainingSec(deskLive, now, cfg.slotDurationSec) + cfg.changeoverSec);
    waitSec = wait;
  }
  const done = bookings.length > 0 && attendedCount === bookings.length;
  return {
    family: { id: overview.id, parentName: overview.parentName },
    siblings: overview.siblings.map(({ id, studentName, grade }) => ({ id, studentName, grade })),
    bookings, live, next, waitSec, attendedCount, totalDesks: bookings.length,
    skippedCount: bookings.filter((b) => b.status === 'SKIPPED').length,
    gatePassId: done ? `PASS-AV-${getEventDate(db, cfg).replaceAll('-', '')}-${familyId.replace('FAM-', '')}` : null,
    durationSec: cfg.slotDurationSec,
    serverNowMs: now,
    gate: familyGate(db, familyId),
    leaveNotes: overview.leaveNotes,
  };
}

export function teacherQueue(db, teacherId, cfg, now = Date.now()) {
  const teacher = db.prepare('SELECT id, name, desk_label AS deskLabel, is_paused AS isPaused FROM teachers WHERE id = ?').get(teacherId);
  const rows = bookingViews(db, 'WHERE b.teacher_id = ? ORDER BY b.slot_index', teacherId).map(withTime);
  const parent = db.prepare('SELECT parent_name AS parentName FROM families WHERE id = ?');
  const progress = db.prepare("SELECT COUNT(*) AS total, SUM(status='ATTENDED') AS attended FROM bookings WHERE family_id = ?");
  const arr = new Map(db.prepare('SELECT family_id, reflection FROM arrivals').all().map((r) => [r.family_id, r.reflection === 1]));
  const queue = rows.map((b) => {
    const elsewhere = bookingViews(db, "WHERE b.family_id = ? AND b.status = 'IN_PROGRESS' AND b.teacher_id != ?", b.familyId, teacherId)[0];
    const p = progress.get(b.familyId);
    return {
      ...b,
      parentName: parent.get(b.familyId)?.parentName ?? '',
      busyAt: elsewhere ? { teacherName: elsewhere.teacherName, deskLabel: elsewhere.deskLabel } : null,
      familyProgress: { attended: p.attended ?? 0, total: p.total },
      arrived: arr.has(b.familyId),
      reflection: arr.get(b.familyId) ?? false,
    };
  });
  return {
    teacher: { ...teacher, isPaused: !!teacher.isPaused },
    active: queue.find((b) => b.status === 'IN_PROGRESS') ?? null,
    queue,
    counts: {
      total: queue.length,
      attended: queue.filter((b) => b.status === 'ATTENDED').length,
      waiting: queue.filter((b) => b.status === 'PENDING').length,
      skipped: queue.filter((b) => b.status === 'SKIPPED').length,
    },
    durationSec: cfg.slotDurationSec,
    serverNowMs: now,
    gateRequired: gateRequired(db),
  };
}

export function adminSummary(db, cfg, now = Date.now()) {
  const n = (sql) => db.prepare(sql).get().n;
  const teachers = db.prepare('SELECT id, name, desk_label AS deskLabel, desk_pin AS deskPin, is_paused AS isPaused FROM teachers ORDER BY id').all();
  const grid = Object.fromEntries(teachers.map((t) => [t.id, Array(50).fill(null)]));
  for (const b of db.prepare('SELECT teacher_id, slot_index, status FROM bookings').all()) grid[b.teacher_id][b.slot_index] = b.status;
  const tally = db.prepare('SELECT status, COUNT(*) AS n FROM bookings GROUP BY status').all();
  const by = Object.fromEntries(tally.map((r) => [r.status, r.n]));
  return {
    totals: {
      students: n('SELECT COUNT(*) AS n FROM students'),
      families: n('SELECT COUNT(*) AS n FROM families'),
      familiesBooked: n('SELECT COUNT(DISTINCT family_id) AS n FROM bookings'),
      meetings: tally.reduce((a, r) => a + r.n, 0),
      pending: by.PENDING ?? 0, inProgress: by.IN_PROGRESS ?? 0, attended: by.ATTENDED ?? 0, skipped: by.SKIPPED ?? 0,
    },
    teachers: teachers.map((t) => ({ ...t, isPaused: !!t.isPaused, onLeave: onLeaveIds(db).includes(t.id), slots: grid[t.id] })),
    gate: { pin: welcomePin(db), required: gateRequired(db), arrived: n('SELECT COUNT(*) AS n FROM arrivals') },
    serverNowMs: now,
  };
}

export function attendanceCsv(db, cfg) {
  const iso = (ms) => (ms ? new Date(ms).toISOString() : '');
  const arrAt = new Map(db.prepare('SELECT family_id, at_ms FROM arrivals').all().map((a) => [a.family_id, a.at_ms]));
  const rows = db
    .prepare(
      `SELECT b.slot_index, t.desk_label, t.name AS teacher, b.subjects_label, s.id AS adm, s.student_name, s.grade,
              f.parent_name, f.mobile_number, b.status, b.attendance, b.started_at_ms, b.completed_at_ms, b.family_id
       FROM bookings b JOIN students s ON s.id = b.student_id JOIN teachers t ON t.id = b.teacher_id JOIN families f ON f.id = b.family_id
       ORDER BY b.slot_index, t.id`,
    )
    .all()
    .map((r) => [
      getEventDate(db, cfg), slotTime(r.slot_index), r.desk_label, r.teacher, r.subjects_label, r.adm, r.student_name, r.grade,
      r.parent_name, r.mobile_number, r.status, r.attendance, iso(r.started_at_ms), iso(r.completed_at_ms),
      r.started_at_ms && r.completed_at_ms ? Math.round((r.completed_at_ms - r.started_at_ms) / 1000) : '',
      iso(arrAt.get(r.family_id)),
    ]);
  return toCsv(
    ['Date', 'Slot time', 'Desk', 'Teacher', 'Subjects', 'Admission no', 'Student', 'Grade', 'Parent', 'Mobile', 'Status', 'Attendance', 'Started at', 'Completed at', 'Seconds', 'Welcome desk arrival'],
    rows,
  );
}
export { slotStartMinutes };
