import { randomInt } from 'node:crypto';
import { ROSTER } from '../domain/roster.js';

// Inserts the 16 teachers and their grade/subject assignments once.
// Desk PINs are random 4-digit codes made on first run; the admin console lists them.
export function seedTeachers(db) {
  const has = db.prepare('SELECT 1 FROM teachers WHERE id = ?');
  const addTeacher = db.prepare('INSERT INTO teachers (id, name, desk_label, wing, desk_pin) VALUES (?,?,?,?,?)');
  const addAssign = db.prepare('INSERT OR IGNORE INTO teacher_assignments (teacher_id, grade, subject_name) VALUES (?,?,?)');
  db.transaction(() => {
    for (const t of ROSTER) {
      if (!has.get(t.id)) {
        const pin = String(randomInt(1000, 10000));
        addTeacher.run(t.id, t.name, `Desk ${t.id.slice(1)}`, t.wing, pin);
      }
      for (const [grade, subject] of t.assignments) addAssign.run(t.id, grade, subject);
    }
  })();
}
