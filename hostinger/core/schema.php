<?php
require_once __DIR__ . '/domain.php';

function ensureSchema(): void {
    $my = isMysql();
    $id = $my ? 'VARCHAR(64)' : 'TEXT';
    $t = $my ? 'VARCHAR(190)' : 'TEXT';
    $tail = $my ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
    $auto = $my ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
    $big = $my ? 'BIGINT' : 'INTEGER';
    $grades = "'" . implode("','", GRADES) . "'";
    $sql = [
        "CREATE TABLE IF NOT EXISTS families (id $id PRIMARY KEY, parent_name $t NOT NULL, mobile_number $id NOT NULL UNIQUE, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)$tail",
        "CREATE TABLE IF NOT EXISTS students (id $id PRIMARY KEY, family_id $id NOT NULL, student_name $t NOT NULL, grade $id NOT NULL CHECK (grade IN ($grades)),
            class_code $id NOT NULL, mobile_number $id NOT NULL, login_pin $id NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE)$tail",
        "CREATE INDEX idx_students_pin ON students(login_pin)",
        "CREATE INDEX idx_students_family ON students(family_id)",
        "CREATE TABLE IF NOT EXISTS teachers (id $id PRIMARY KEY, name $t NOT NULL, desk_label $id NOT NULL, wing $id NOT NULL, desk_pin $id NOT NULL, is_paused INT NOT NULL DEFAULT 0)$tail",
        "CREATE TABLE IF NOT EXISTS teacher_assignments (id $auto, teacher_id $id NOT NULL, grade $id NOT NULL, subject_name $t NOT NULL,
            UNIQUE (teacher_id, grade, subject_name), FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE)$tail",
        "CREATE INDEX idx_assignments_grade ON teacher_assignments(grade)",
        "CREATE TABLE IF NOT EXISTS bookings (id $id PRIMARY KEY, family_id $id NOT NULL, student_id $id NOT NULL, teacher_id $id NOT NULL,
            subjects_label $t NOT NULL, slot_index INT NOT NULL CHECK (slot_index BETWEEN 0 AND 49 AND slot_index % 10 <> 9), sequence_order INT NOT NULL,
            status $id NOT NULL DEFAULT 'PENDING', attendance $id NOT NULL DEFAULT 'ABSENT', started_at_ms $big NULL, completed_at_ms $big NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (teacher_id, slot_index), UNIQUE (family_id, slot_index), UNIQUE (student_id, teacher_id),
            FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE, FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
            FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE)$tail",
        "CREATE INDEX idx_bookings_teacher_slot ON bookings(teacher_id, slot_index)",
        "CREATE INDEX idx_bookings_family_seq ON bookings(family_id, sequence_order)",
        "CREATE TABLE IF NOT EXISTS login_fails (id $auto, ip $id NOT NULL, at_ms $big NOT NULL)$tail",
        "CREATE INDEX idx_login_fails_ip ON login_fails(ip, at_ms)",
    ];
    foreach ($sql as $s) {
        try { db()->exec($s); }
        catch (PDOException $e) {
            // CREATE INDEX has no IF NOT EXISTS in MySQL: an existing index is fine.
            if (!str_starts_with($s, 'CREATE INDEX') || !preg_match('/already exists|Duplicate key name/i', $e->getMessage())) throw $e;
        }
    }
    seedTeachers();
}

// Inserts the 16 teachers once, with random 4-digit desk PINs; the office page lists them.
function seedTeachers(): void {
    tx(function () {
        foreach (rosterData() as [$tid, $name, $wing, $assign]) {
            if (!row('SELECT 1 AS x FROM teachers WHERE id = ?', [$tid])) {
                q('INSERT INTO teachers (id, name, desk_label, wing, desk_pin) VALUES (?,?,?,?,?)',
                    [$tid, $name, 'Desk ' . substr($tid, 1), $wing, (string) random_int(1000, 9999)]);
            }
            foreach ($assign as [$grade, $subject]) {
                if (!row('SELECT 1 AS x FROM teacher_assignments WHERE teacher_id = ? AND grade = ? AND subject_name = ?', [$tid, $grade, $subject])) {
                    q('INSERT INTO teacher_assignments (teacher_id, grade, subject_name) VALUES (?,?,?)', [$tid, $grade, $subject]);
                }
            }
        }
    });
}
