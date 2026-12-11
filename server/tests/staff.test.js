import { describe, it, expect } from 'vitest';
import { freshDb, cfg } from './helpers.js';
import { requiredDesks } from '../src/domain/roster.js';
import { setLeave, addTeacher, leaveNotes } from '../src/services/staffService.js';
import { adminSummary } from '../src/services/views.js';
import { findBundles } from '../src/services/bundleEngine.js';
import { lockBundle } from '../src/services/bookingService.js';

const ROWS = ['W1,Watcher,3rd,301,Wati,9111111106'];
const ids = (db, g) => requiredDesks(db, g).map((d) => d.teacherId);

describe('teachers on leave and new teachers', () => {
  it('leave removes the desk and clears waiting bookings; returning restores it', () => {
    const db = freshDb(ROWS);
    const fid = 'FAM-9111111106';
    const b = findBundles(db, fid, 'MORNING')[0];
    lockBundle(db, fid, b.steps.map(({ studentId, teacherId, slotIndex, sequenceOrder }) => ({ studentId, teacherId, slotIndex, sequenceOrder })));
    const n = ids(db, '3rd').length;
    const r = setLeave(db, 'T14', true);
    expect(r.removedBookings).toBe(1);
    expect(ids(db, '3rd')).not.toContain('T14');
    expect(ids(db, '3rd')).toHaveLength(n - 1);
    expect(leaveNotes(db, [{ grade: '3rd', studentName: 'Watcher' }])).toHaveLength(1);
    expect(adminSummary(db, cfg).teachers.find((t) => t.id === 'T14').onLeave).toBe(true);
    setLeave(db, 'T14', false);
    expect(ids(db, '3rd')).toHaveLength(n);
    expect(() => setLeave(db, 'T99', true)).toThrow(/No such teacher/);
  });

  it('adds a teacher, and a substitute takes over from an absent teacher', () => {
    const db = freshDb(ROWS);
    const n = ids(db, '3rd').length;
    expect(addTeacher(db, { name: 'Ravi', subject: 'Drawing', grades: ['3rd'] }).id).toBe('T17');
    expect(ids(db, '3rd')).toHaveLength(n + 1);
    const s = addTeacher(db, { name: 'Sub', coverFor: 'T12' });
    expect(ids(db, '2nd')).toContain(s.id);
    expect(ids(db, '2nd')).not.toContain('T12');
    expect(() => addTeacher(db, { name: '', subject: 'x', grades: ['3rd'] })).toThrow();
    expect(() => addTeacher(db, { name: 'A', subject: 'x', grades: ['13th'] })).toThrow();
  });
});

import { removeGrade } from '../src/services/staffService.js';
describe('remove a class for now', () => {
  it('removes its students, bookings and empty families', () => {
    const db = freshDb(['U1,Uma,UKG,021,Usha,9111111107', 'S1,Sai,3rd,301,Usha,9111111107', 'K1,Kiran,3rd,302,Kala,9111111108']);
    const r = removeGrade(db, 'UKG');
    expect(r.students).toBe(1);
    expect(db.prepare('SELECT COUNT(*) AS n FROM students').get().n).toBe(2);
    expect(db.prepare('SELECT COUNT(*) AS n FROM families').get().n).toBe(2);
    removeGrade(db, '3rd');
    expect(db.prepare('SELECT COUNT(*) AS n FROM families').get().n).toBe(0);
    expect(() => removeGrade(db, '12th')).toThrow();
  });
});
