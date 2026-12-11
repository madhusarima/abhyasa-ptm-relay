CREATE TABLE IF NOT EXISTS families (
  id TEXT PRIMARY KEY,
  parent_name TEXT NOT NULL,
  mobile_number TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  student_name TEXT NOT NULL,
  grade TEXT NOT NULL CHECK (grade IN ('LKG','UKG','1st','2nd','3rd','4th','5th','6th','7th','8th','9th','10th')),
  class_code TEXT NOT NULL,
  mobile_number TEXT NOT NULL,
  login_pin TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_students_pin ON students(login_pin);
CREATE INDEX IF NOT EXISTS idx_students_family ON students(family_id);

CREATE TABLE IF NOT EXISTS teachers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  desk_label TEXT NOT NULL,
  wing TEXT NOT NULL CHECK (wing IN ('PRE_PRIMARY','PRIMARY','HIGH_SCHOOL')),
  desk_pin TEXT NOT NULL,
  is_paused INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS teacher_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  grade TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  UNIQUE(teacher_id, grade, subject_name)
);
CREATE INDEX IF NOT EXISTS idx_assignments_grade ON teacher_assignments(grade);

CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  subjects_label TEXT NOT NULL,
  slot_index INTEGER NOT NULL CHECK (slot_index BETWEEN 0 AND 49 AND slot_index % 10 != 9),
  sequence_order INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','IN_PROGRESS','ATTENDED','SKIPPED')),
  attendance TEXT NOT NULL DEFAULT 'ABSENT' CHECK (attendance IN ('ABSENT','PRESENT')),
  started_at_ms INTEGER,
  completed_at_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(teacher_id, slot_index),
  UNIQUE(family_id, slot_index),
  UNIQUE(student_id, teacher_id)
);
CREATE INDEX IF NOT EXISTS idx_bookings_teacher_slot ON bookings(teacher_id, slot_index);
CREATE INDEX IF NOT EXISTS idx_bookings_family_seq ON bookings(family_id, sequence_order);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  at_ms INTEGER NOT NULL,
  family_id TEXT NOT NULL,
  payload TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS arrivals (
  family_id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  at_ms INTEGER NOT NULL,
  reflection INTEGER NOT NULL DEFAULT 1
);
