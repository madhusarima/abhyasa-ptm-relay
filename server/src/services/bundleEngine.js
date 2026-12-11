import { GRADES, gradeIndex, requiredDesks, wingOfGrade } from '../domain/roster.js';
import { WINDOWS, isBuffer, skipBuffer, slotTime, slotEndTime } from '../domain/slots.js';
import { AppError } from '../errors.js';

export function familyStudents(db, familyId) {
  return db
    .prepare('SELECT id, student_name AS studentName, grade, class_code AS classCode FROM students WHERE family_id = ?')
    .all(familyId)
    .sort((a, b) => gradeIndex(a.grade) - gradeIndex(b.grade) || a.id.localeCompare(b.id));
}

export function familyNeeds(db, familyId) {
  return familyStudents(db, familyId).map((s) => ({ ...s, wing: wingOfGrade(s.grade), desks: requiredDesks(db, s.grade) }));
}

// Slots taken by other families. This family's own PENDING rows count as free (a re-book replaces them).
function occupancy(db, familyId) {
  const map = new Map();
  const rows = db.prepare("SELECT teacher_id, slot_index FROM bookings WHERE NOT (family_id = ? AND status = 'PENDING')").all(familyId);
  for (const r of rows) {
    if (!map.has(r.teacher_id)) map.set(r.teacher_id, new Set());
    map.get(r.teacher_id).add(r.slot_index);
  }
  return map;
}

// Looks for a run with no idle slots: every desk in the next free slot, a 1-slot gap
// when moving to a sibling in another wing, and the hourly buffer slots skipped.
function place(groups, taken, start, end) {
  const steps = [];
  const failed = new Set(); // states already shown to lead nowhere (keeps big families fast)
  function dfs(gi, remaining, pos) {
    if (!remaining) {
      if (gi + 1 === groups.length) return true;
      const next = groups[gi + 1];
      let p = pos;
      if (next.wing !== groups[gi].wing) p = skipBuffer(p + 1);
      return dfs(gi + 1, next.desks, p);
    }
    if (pos > end) return false;
    const key = `${gi}|${remaining.map((d) => d.teacherId).sort().join(',')}|${pos}`;
    if (failed.has(key)) return false;
    for (let i = 0; i < remaining.length; i++) {
      const d = remaining[i];
      if (taken.get(d.teacherId)?.has(pos)) continue;
      steps.push({ group: groups[gi], desk: d, slotIndex: pos });
      const rest = remaining.length === 1 ? null : remaining.filter((_, j) => j !== i);
      if (dfs(gi, rest, skipBuffer(pos + 1))) return true;
      steps.pop();
    }
    failed.add(key);
    return false;
  }
  return dfs(0, groups[0].desks, start) ? steps : null;
}

import { recentFreedKeys } from './eventService.js';

export function findBundles(db, familyId, windowName, max = 4) {
  const win = WINDOWS[windowName];
  if (!win) throw new AppError(400, 'BAD_WINDOW', 'Choose MORNING or AFTERNOON.');
  const locked = db.prepare("SELECT 1 FROM bookings WHERE family_id = ? AND status != 'PENDING' LIMIT 1").get(familyId);
  if (locked) throw new AppError(409, 'BOOKING_LOCKED', 'Your meetings have already started, so the plan cannot change.');

  const students = familyNeeds(db, familyId);
  if (!students.length) throw new AppError(404, 'NO_STUDENTS', 'No children found for this family.');
  if (students.some((s) => !s.desks.length)) throw new AppError(422, 'NO_DESKS', 'A child has no teachers set up yet. Ask the school office.');

  const taken = occupancy(db, familyId);
  const orders = [students];
  if (students.length > 1) orders.push([...students].reverse());

  const found = [];
  const seen = new Set();
  for (let start = win.from; start <= win.to; start++) {
    if (isBuffer(start)) continue;
    for (const order of orders) {
      const steps = place(order, taken, start, win.to);
      if (!steps) continue;
      const key = steps.map((s) => `${s.desk.teacherId}:${s.group.id}:${s.slotIndex}`).join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(steps);
      break;
    }
  }
  // Plans that use a time somebody just gave back go first (at most two), so those times are easy to grab.
  const hot = recentFreedKeys(db);
  const opened = (steps) => steps.filter((s) => hot.has(`${s.desk.teacherId}|${s.slotIndex}`)).length;
  const fresh = found.filter((st) => opened(st) > 0).slice(0, Math.min(2, max - 1));
  const rest = found.filter((st) => !fresh.includes(st));
  const room = max - fresh.length;
  const spread = rest.length <= room ? rest : Array.from({ length: room }, (_, i) => rest[room > 1 ? Math.round((i * (rest.length - 1)) / (room - 1)) : 0]);
  const picks = [...fresh, ...spread];
  return picks.map((steps) => {
    const out = steps.map((s, i) => ({
      sequenceOrder: i + 1,
      studentId: s.group.id,
      studentName: s.group.studentName,
      grade: s.group.grade,
      teacherId: s.desk.teacherId,
      teacherName: s.desk.teacherName,
      deskLabel: s.desk.deskLabel,
      subjectsLabel: s.desk.subjectsLabel,
      slotIndex: s.slotIndex,
      slotTime: slotTime(s.slotIndex),
    }));
    const last = out[out.length - 1];
    return {
      bundleId: `${windowName}-${out[0].slotIndex}`,
      startTime: out[0].slotTime,
      endTime: slotEndTime(last.slotIndex),
      totalDesks: out.length,
      steps: out,
      justOpened: opened(steps) > 0,
      openedCount: opened(steps),
    };
  });
}

export { GRADES };
