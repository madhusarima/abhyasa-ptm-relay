import { describe, it, expect } from 'vitest';
import { freshDb } from './helpers.js';
import { requiredDesks } from '../src/domain/roster.js';
import { normalizeMobile, makePin, normalizeGrade } from '../src/domain/normalize.js';
import { importStudents } from '../src/services/importService.js';

describe('PIN and siblings', () => {
  it('builds class code + last 3 digits', () => {
    expect(makePin('601', '9440579922')).toBe('601922');
    expect(makePin('610', normalizeMobile('9440579922'))).toBe('610922');
  });
  it('treats +91 / 0 / hyphen forms as one mobile and one family', () => {
    const db = freshDb(['A1,Aarav,3rd,301,Ramesh,+91 98480-11223', 'A2,Ananya,8th,802,Ramesh,09848011223']);
    const rows = db.prepare('SELECT DISTINCT family_id FROM students').all();
    expect(rows).toEqual([{ family_id: 'FAM-9848011223' }]);
    expect(db.prepare('SELECT login_pin FROM students ORDER BY id').all().map((r) => r.login_pin)).toEqual(['301223', '802223']);
  });
  it('normalises grades and rejects bad rows', () => {
    expect(normalizeGrade('3')).toBe('3rd');
    expect(normalizeGrade('Class 10')).toBe('10th');
    expect(normalizeGrade('ukg')).toBe('UKG');
    const db = freshDb();
    const r = importStudents(db, 'admission_no,student_name,grade,class_code,parent_name,mobile_number\nX1,A,12th,101,P,9999999999\nX2,B,3rd,301,P,12345');
    expect(r.imported).toBe(0);
    expect(r.errors).toHaveLength(2);
  });
});

describe('16-teacher roster', () => {
  const db = freshDb();
  it('has 16 teachers', () => expect(db.prepare('SELECT COUNT(*) AS n FROM teachers').get().n).toBe(16));
  const counts = { LKG: 1, UKG: 1, '1st': 4, '3rd': 4, '5th': 4, '6th': 7, '7th': 6, '8th': 8, '9th': 8, '10th': 8 };
  for (const [g, n] of Object.entries(counts)) it(`${g} needs ${n} desks`, () => expect(requiredDesks(db, g)).toHaveLength(n));
  it('merges RajaShekar subjects into one visit', () => {
    const d = requiredDesks(db, '8th').find((x) => x.teacherName === 'RajaShekar');
    expect(d.subjectsLabel).toBe('Social Studies + General Studies + Current Affairs');
  });
  it('3rd desks are the four primary teachers', () =>
    expect(requiredDesks(db, '3rd').map((d) => d.teacherName).sort()).toEqual(['Malleswari', 'Silpa', 'Sowmya', 'Tulasi']));
});
