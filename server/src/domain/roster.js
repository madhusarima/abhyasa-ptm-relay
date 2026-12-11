export const GRADES = ['LKG', 'UKG', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];

export const gradeIndex = (g) => GRADES.indexOf(g);
export const wingOfGrade = (g) => (g === 'LKG' || g === 'UKG' ? 'PRE_PRIMARY' : gradeIndex(g) <= gradeIndex('5th') ? 'PRIMARY' : 'HIGH_SCHOOL');

const span = (from, to) => GRADES.slice(gradeIndex(from), gradeIndex(to) + 1);
const each = (subject, grades) => grades.map((g) => [g, subject]);

// The exact 16-teacher roster. A teacher with several subjects for one grade
// becomes ONE desk visit (the subjects are joined into one label).
export const ROSTER = [
  { id: 'T01', name: 'Bhavani', wing: 'HIGH_SCHOOL', assignments: each('Telugu', ['6th', '7th']) },
  { id: 'T02', name: 'Chandra', wing: 'PRE_PRIMARY', assignments: each('Kindergarten L', ['LKG']) },
  { id: 'T03', name: 'Hafeeza', wing: 'HIGH_SCHOOL', assignments: each('Hindi', span('6th', '10th')) },
  { id: 'T04', name: 'Krishna', wing: 'HIGH_SCHOOL', assignments: each('Physics', ['10th']) },
  { id: 'T05', name: 'Lakshmi', wing: 'HIGH_SCHOOL', assignments: each('Math Practice', ['6th', '8th', '9th']) },
  {
    id: 'T06', name: 'Madhuri', wing: 'HIGH_SCHOOL',
    assignments: [...each('Mathematics', ['6th', '7th']), ...each('Physics', ['8th', '9th']), ...each('Chemistry', ['10th'])],
  },
  {
    id: 'T07', name: 'Malathi', wing: 'HIGH_SCHOOL',
    assignments: [...each('Science', ['6th', '7th']), ...each('Biology', span('8th', '10th'))],
  },
  { id: 'T08', name: 'Malleswari', wing: 'PRIMARY', assignments: each('Telugu', span('1st', '5th')) },
  { id: 'T09', name: 'Priyanka', wing: 'PRE_PRIMARY', assignments: each('Kindergarten U', ['UKG']) },
  {
    id: 'T10', name: 'RajaShekar', wing: 'HIGH_SCHOOL',
    assignments: [
      ...each('Social Studies', span('6th', '10th')),
      ...each('General Studies', span('6th', '9th')),
      ...each('Current Affairs', ['8th', '9th']),
    ],
  },
  { id: 'T11', name: 'Shamim', wing: 'HIGH_SCHOOL', assignments: each('English', span('6th', '10th')) },
  { id: 'T12', name: 'Silpa', wing: 'PRIMARY', assignments: each('English', span('1st', '5th')) },
  { id: 'T13', name: 'SivaPrasad', wing: 'HIGH_SCHOOL', assignments: each('Mathematics', span('8th', '10th')) },
  { id: 'T14', name: 'Sowmya', wing: 'PRIMARY', assignments: each('Mathematics', span('1st', '5th')) },
  { id: 'T15', name: 'Tulasi', wing: 'PRIMARY', assignments: each('Science', span('1st', '5th')) },
  { id: 'T16', name: 'Vasu', wing: 'HIGH_SCHOOL', assignments: each('Telugu', span('8th', '10th')) },
];

// One entry per teacher the student must meet, subjects merged into one label.
export const onLeaveIds = (db) => (db.prepare("SELECT v FROM settings WHERE k = 'leave'").get()?.v ?? '').split(',').filter(Boolean);

export function requiredDesks(db, grade) {
  const away = onLeaveIds(db);
  const rows = db
    .prepare(
      `SELECT t.id AS teacherId, t.name AS teacherName, t.desk_label AS deskLabel, t.wing AS wing, a.subject_name AS subject
       FROM teacher_assignments a JOIN teachers t ON t.id = a.teacher_id
       WHERE a.grade = ? ORDER BY t.id, a.id`,
    )
    .all(grade);
  const byTeacher = new Map();
  for (const r of rows) {
    if (away.includes(r.teacherId)) continue;
    const d = byTeacher.get(r.teacherId) ?? { teacherId: r.teacherId, teacherName: r.teacherName, deskLabel: r.deskLabel, wing: r.wing, subjects: [] };
    d.subjects.push(r.subject);
    byTeacher.set(r.teacherId, d);
  }
  return [...byTeacher.values()].map(({ subjects, ...d }) => ({ ...d, subjectsLabel: subjects.join(' + ') }));
}
