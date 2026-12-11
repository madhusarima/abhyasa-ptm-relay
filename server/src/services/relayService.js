import { AppError } from '../errors.js';
import { bookingViews } from './bookingService.js';
import { gateRequired, hasArrived } from './gateService.js';

const one = (db, id) => bookingViews(db, 'WHERE b.id = ?', id)[0];

function load(db, id, teacherId) {
  const b = one(db, id);
  if (!b) throw new AppError(404, 'NOT_FOUND', 'Booking not found.');
  if (b.teacherId !== teacherId) throw new AppError(403, 'WRONG_DESK', 'This meeting belongs to another desk.');
  return b;
}
const need = (b, status, what) => {
  if (b.status !== status) throw new AppError(409, 'BAD_STATE', `${what}: the meeting is ${b.status.toLowerCase().replace('_', ' ')}.`);
};

// Attendance is recorded only here: the teacher taps Start Meeting.
export function startMeeting(db, id, teacherId, now = Date.now()) {
  return db.transaction(() => {
    const b = load(db, id, teacherId);
    need(b, 'PENDING', 'Cannot start');
    if (gateRequired(db) && !hasArrived(db, b.familyId)) {
      throw new AppError(409, 'NOT_REGISTERED', 'This family has not registered at the welcome desk yet. Please ask them to register there first.');
    }
    if (db.prepare('SELECT is_paused FROM teachers WHERE id = ?').get(teacherId).is_paused) {
      throw new AppError(409, 'DESK_PAUSED', 'Resume your desk before starting a meeting.');
    }
    if (db.prepare("SELECT 1 FROM bookings WHERE teacher_id = ? AND status = 'IN_PROGRESS'").get(teacherId)) {
      throw new AppError(409, 'DESK_BUSY', 'Finish the meeting in progress first.');
    }
    const elsewhere = bookingViews(db, "WHERE b.family_id = ? AND b.status = 'IN_PROGRESS'", b.familyId)[0];
    if (elsewhere) {
      throw new AppError(409, 'FAMILY_BUSY', `This family is with ${elsewhere.teacherName} (${elsewhere.deskLabel}) right now.`, {
        teacherName: elsewhere.teacherName, deskLabel: elsewhere.deskLabel,
      });
    }
    db.prepare("UPDATE bookings SET status = 'IN_PROGRESS', attendance = 'PRESENT', started_at_ms = ? WHERE id = ?").run(now, id);
    return one(db, id);
  })();
}

export function completeMeeting(db, id, teacherId, now = Date.now()) {
  return db.transaction(() => {
    need(load(db, id, teacherId), 'IN_PROGRESS', 'Cannot complete');
    db.prepare("UPDATE bookings SET status = 'ATTENDED', completed_at_ms = ? WHERE id = ?").run(now, id);
    return one(db, id);
  })();
}

export function skipMeeting(db, id, teacherId) {
  return db.transaction(() => {
    need(load(db, id, teacherId), 'PENDING', 'Cannot skip');
    db.prepare("UPDATE bookings SET status = 'SKIPPED' WHERE id = ?").run(id);
    return one(db, id);
  })();
}

export function requeueMeeting(db, id, teacherId) {
  return db.transaction(() => {
    need(load(db, id, teacherId), 'SKIPPED', 'Cannot put back');
    db.prepare("UPDATE bookings SET status = 'PENDING' WHERE id = ?").run(id);
    return one(db, id);
  })();
}

// Undo for a mistaken Start Meeting tap.
export function revertStart(db, id, teacherId) {
  return db.transaction(() => {
    need(load(db, id, teacherId), 'IN_PROGRESS', 'Cannot undo');
    db.prepare("UPDATE bookings SET status = 'PENDING', attendance = 'ABSENT', started_at_ms = NULL WHERE id = ?").run(id);
    return one(db, id);
  })();
}
