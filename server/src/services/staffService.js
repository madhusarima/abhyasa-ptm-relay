import { randomInt } from 'node:crypto';
import { AppError } from '../errors.js';
import { GRADES, wingOfGrade, onLeaveIds } from '../domain/roster.js';
import { putSetting } from './settingsService.js';

// A desk "on leave" is simply not required of any family any more.
export function setLeave(db, tid, on) {
  const t = db.prepare('SELECT id FROM teachers WHERE id = ?').get(tid);
  if (!t) throw new AppError(404, 'NO_TEACHER', 'No such teacher.');
  return db.transaction(() => {
    let ids = onLeaveIds(db);
    let removed = 0, fams = 0;
    if (on) {
      if (db.prepare("SELECT 1 FROM bookings WHERE teacher_id = ? AND status = 'IN_PROGRESS'").get(tid)) {
        throw new AppError(409, 'IN_MEETING', 'This teacher is in a meeting right now. Finish it first.');
      }
      fams = db.prepare("SELECT COUNT(DISTINCT family_id) AS n FROM bookings WHERE teacher_id = ? AND status = 'PENDING'").get(tid).n;
      removed = db.prepare("DELETE FROM bookings WHERE teacher_id = ? AND status = 'PENDING'").run(tid).changes;
      if (!ids.includes(tid)) ids.push(tid);
    } else ids = ids.filter((x) => x !== tid);
    putSetting(db, 'leave', ids.join(','));
    return { teacherId: tid, onLeave: on, removedBookings: removed, familiesAffected: fams };
  })();
}

export function addTeacher(db, b) {
  const name = String(b?.name ?? '').trim();
  const subject = String(b?.subject ?? '').trim();
  const grades = [...new Set(Array.isArray(b?.grades) ? b.grades.map(String) : [])];
  const cover = String(b?.coverFor ?? '').trim();
  if (!name || name.length > 60) throw new AppError(400, 'BAD_NAME', "Type the teacher's name (up to 60 letters).");
  if (grades.some((g) => !GRADES.includes(g))) throw new AppError(400, 'BAD_GRADE', 'Choose classes from the list.');
  let copy = [];
  if (cover) {
    if (!db.prepare('SELECT 1 FROM teachers WHERE id = ?').get(cover)) throw new AppError(404, 'NO_TEACHER', 'The teacher to cover for was not found.');
    copy = db.prepare('SELECT grade, subject_name FROM teacher_assignments WHERE teacher_id = ? ORDER BY id').all(cover).map((r) => [r.grade, r.subject_name]);
  } else {
    if (!subject || subject.length > 60) throw new AppError(400, 'BAD_SUBJECT', 'Type the subject (up to 60 letters).');
    if (!grades.length) throw new AppError(400, 'NO_GRADES', 'Tick at least one class.');
  }
  const id = db.transaction(() => {
    const max = Math.max(0, ...db.prepare('SELECT id FROM teachers').all().map((r) => Number(/^T(\d+)$/.exec(r.id)?.[1] ?? 0)));
    const n = max + 1;
    const tid = `T${String(n).padStart(2, '0')}`;
    const pairs = cover ? copy : grades.map((g) => [g, subject]);
    const wing = cover ? db.prepare('SELECT wing FROM teachers WHERE id = ?').get(cover).wing : wingOfGrade(pairs[0][0]);
    db.prepare('INSERT INTO teachers (id, name, desk_label, wing, desk_pin) VALUES (?,?,?,?,?)').run(tid, name, `Desk ${n}`, wing, String(randomInt(1000, 10000)));
    for (const [g, s] of pairs) db.prepare('INSERT INTO teacher_assignments (teacher_id, grade, subject_name) VALUES (?,?,?)').run(tid, g, s);
    return tid;
  })();
  return { id, coveredFor: cover || null, leave: cover ? setLeave(db, cover, true) : null };
}

export function leaveNotes(db, kids) {
  const ids = onLeaveIds(db);
  if (!ids.length) return [];
  const out = [];
  for (const k of kids) {
    const by = new Map();
    for (const r of db.prepare('SELECT t.id, t.name, t.desk_label AS deskLabel, a.subject_name AS s FROM teacher_assignments a JOIN teachers t ON t.id = a.teacher_id WHERE a.grade = ? ORDER BY t.id, a.id').all(k.grade)) {
      if (!ids.includes(r.id)) continue;
      const d = by.get(r.id) ?? { teacherName: r.name, deskLabel: r.deskLabel, studentName: k.studentName, subjects: [] };
      d.subjects.push(r.s); by.set(r.id, d);
    }
    for (const { subjects, ...d } of by.values()) out.push({ ...d, subjectsLabel: subjects.join(' + ') });
  }
  return out;
}

// Takes one whole class out for now (its students, their bookings, and families left with no children).
export function removeGrade(db, grade) {
  if (!GRADES.includes(grade)) throw new AppError(400, 'BAD_GRADE', 'Choose a class from the list.');
  return db.transaction(() => {
    const kids = db.prepare('SELECT COUNT(*) AS n FROM students WHERE grade = ?').get(grade).n;
    const bk = db.prepare('DELETE FROM bookings WHERE student_id IN (SELECT id FROM students WHERE grade = ?)').run(grade).changes;
    db.prepare('DELETE FROM students WHERE grade = ?').run(grade);
    db.prepare('DELETE FROM families WHERE id NOT IN (SELECT family_id FROM students)').run();
    db.prepare('DELETE FROM arrivals WHERE family_id NOT IN (SELECT id FROM families)').run();
    return { grade, students: kids, bookings: bk };
  })();
}

// Changes only the name (and, for a one-subject desk, the subject) shown for a desk. Slots, times and status are never touched.
export function renameDesk(db, tid, nameIn, subjectIn) {
  if (!db.prepare('SELECT id FROM teachers WHERE id = ?').get(tid)) throw new AppError(404, 'NO_TEACHER', 'No such teacher.');
  const name = String(nameIn ?? '').trim(), subject = String(subjectIn ?? '').trim();
  if (!name || name.length > 60) throw new AppError(400, 'BAD_NAME', 'Type the name (up to 60 letters).');
  if (subject.length > 60) throw new AppError(400, 'BAD_SUBJECT', 'The subject can be up to 60 letters.');
  const subs = db.prepare('SELECT DISTINCT subject_name AS s FROM teacher_assignments WHERE teacher_id = ?').all(tid);
  if (subject && subs.length > 1) throw new AppError(409, 'MANY_SUBJECTS', 'This desk has more than one subject, so only the name can be changed.');
  return db.transaction(() => {
    db.prepare('UPDATE teachers SET name = ? WHERE id = ?').run(name, tid);
    let n = 0;
    if (subject) {
      db.prepare('UPDATE teacher_assignments SET subject_name = ? WHERE teacher_id = ?').run(subject, tid);
      db.prepare('UPDATE bookings SET subjects_label = ? WHERE teacher_id = ?').run(subject, tid);
      n = db.prepare('SELECT COUNT(*) AS c FROM bookings WHERE teacher_id = ?').get(tid).c;
    }
    return { teacherId: tid, name, subject: subject || null, bookingsRelabelled: n };
  })();
}
