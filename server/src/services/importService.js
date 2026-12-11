import { parseCsv } from './csv.js';
import { normalizeMobile, isValidMobile, normalizeGrade, padClassCode, makePin, familyIdOf } from '../domain/normalize.js';

const REQUIRED = ['admission_no', 'student_name', 'grade', 'class_code', 'parent_name', 'mobile_number'];

// Students who share a normalized mobile number land in one family.
export function importStudents(db, csvText) {
  const table = parseCsv(csvText);
  if (table.length < 2) return { imported: 0, families: 0, errors: [{ line: 1, reason: 'The file has no student rows.' }] };
  const header = table[0].map((h) => h.trim().toLowerCase());
  const missing = REQUIRED.filter((h) => !header.includes(h));
  if (missing.length) return { imported: 0, families: 0, errors: [{ line: 1, reason: `Missing columns: ${missing.join(', ')}` }] };
  const col = Object.fromEntries(REQUIRED.map((h) => [h, header.indexOf(h)]));

  const upFamily = db.prepare(
    `INSERT INTO families (id, parent_name, mobile_number) VALUES (?,?,?)
     ON CONFLICT(mobile_number) DO UPDATE SET parent_name = CASE WHEN families.parent_name = '' THEN excluded.parent_name ELSE families.parent_name END`,
  );
  const getStudent = db.prepare('SELECT family_id, grade FROM students WHERE id = ?');
  const hasBookings = db.prepare('SELECT 1 FROM bookings WHERE student_id = ? LIMIT 1');
  const upStudent = db.prepare(
    `INSERT INTO students (id, family_id, student_name, grade, class_code, mobile_number, login_pin) VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET family_id = excluded.family_id, student_name = excluded.student_name, grade = excluded.grade,
       class_code = excluded.class_code, mobile_number = excluded.mobile_number, login_pin = excluded.login_pin`,
  );

  const errors = [];
  const families = new Set();
  let imported = 0;
  db.transaction(() => {
    table.slice(1).forEach((r, i) => {
      const line = i + 2;
      const get = (k) => (r[col[k]] ?? '').trim();
      const id = get('admission_no');
      const name = get('student_name');
      const parent = get('parent_name');
      const grade = normalizeGrade(get('grade'));
      const mobile = normalizeMobile(get('mobile_number'));
      const classCode = padClassCode(get('class_code'));
      if (!id || !name || !parent) return errors.push({ line, reason: 'Admission number, student name and parent name are all needed.' });
      if (!grade) return errors.push({ line, reason: `Grade "${get('grade')}" is not LKG, UKG or 1 to 10.` });
      if (!isValidMobile(mobile)) return errors.push({ line, reason: `Mobile number "${get('mobile_number')}" does not have 10 digits.` });
      if (!get('class_code')) return errors.push({ line, reason: 'Class code is empty.' });
      const famId = familyIdOf(mobile);
      const old = getStudent.get(id);
      if (old && (old.family_id !== famId || old.grade !== grade) && hasBookings.get(id)) {
        return errors.push({ line, reason: `${id} already has bookings, so the family or grade cannot change.` });
      }
      upFamily.run(famId, parent, mobile);
      upStudent.run(id, famId, name, grade, classCode, mobile, makePin(classCode, mobile));
      families.add(famId);
      imported += 1;
    });
  })();
  return { imported, families: families.size, errors };
}
