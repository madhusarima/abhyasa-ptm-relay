<?php
// Teachers on leave, and adding teachers. A desk "on leave" is simply not required of any family any more.
function onLeaveIds(): array {
    $v = getSetting('leave');
    return $v ? array_values(array_filter(explode(',', $v))) : [];
}

function setLeave(string $tid, bool $on): array {
    $t = row('SELECT id, name FROM teachers WHERE id = ?', [$tid]);
    if (!$t) throw new AppError(404, 'NO_TEACHER', 'No such teacher.');
    ensureSettings();
    return tx(function () use ($tid, $on) {
        $ids = onLeaveIds();
        $removed = 0; $fams = 0;
        if ($on) {
            if (scalar("SELECT COUNT(*) FROM bookings WHERE teacher_id = ? AND status = 'IN_PROGRESS'", [$tid]) > 0) {
                throw new AppError(409, 'IN_MEETING', 'This teacher is in a meeting right now. Finish it first.');
            }
            $fams = scalar("SELECT COUNT(DISTINCT family_id) FROM bookings WHERE teacher_id = ? AND status = 'PENDING'", [$tid]);
            $removed = scalar("SELECT COUNT(*) FROM bookings WHERE teacher_id = ? AND status = 'PENDING'", [$tid]);
            q("DELETE FROM bookings WHERE teacher_id = ? AND status = 'PENDING'", [$tid]);
            if (!in_array($tid, $ids, true)) $ids[] = $tid;
        } else {
            $ids = array_values(array_diff($ids, [$tid]));
        }
        q('DELETE FROM settings WHERE k = ?', ['leave']);
        q('INSERT INTO settings (k, v) VALUES (?, ?)', ['leave', implode(',', $ids)]);
        return ['teacherId' => $tid, 'onLeave' => $on, 'removedBookings' => $removed, 'familiesAffected' => $fams];
    });
}

// Changes only the NAME (and, for a one-subject desk, the SUBJECT) shown for a desk. Slots, times and booking status are never touched.
function renameDesk(string $tid, string $name, string $subject): array {
    $t = row('SELECT id FROM teachers WHERE id = ?', [$tid]);
    if (!$t) throw new AppError(404, 'NO_TEACHER', 'No such teacher.');
    $name = trim($name); $subject = trim($subject);
    if ($name === '' || mb_strlen($name) > 60) throw new AppError(400, 'BAD_NAME', 'Type the name (up to 60 letters).');
    if (mb_strlen($subject) > 60) throw new AppError(400, 'BAD_SUBJECT', 'The subject can be up to 60 letters.');
    $subs = array_column(rows('SELECT DISTINCT subject_name AS s FROM teacher_assignments WHERE teacher_id = ?', [$tid]), 's');
    if ($subject !== '' && count($subs) > 1) throw new AppError(409, 'MANY_SUBJECTS', 'This desk has more than one subject, so only the name can be changed.');
    return tx(function () use ($tid, $name, $subject) {
        q('UPDATE teachers SET name = ? WHERE id = ?', [$name, $tid]);
        $n = 0;
        if ($subject !== '') {
            q('UPDATE teacher_assignments SET subject_name = ? WHERE teacher_id = ?', [$subject, $tid]);
            q('UPDATE bookings SET subjects_label = ? WHERE teacher_id = ?', [$subject, $tid]);
            $n = scalar('SELECT COUNT(*) FROM bookings WHERE teacher_id = ?', [$tid]);
        }
        return ['teacherId' => $tid, 'name' => $name, 'subject' => $subject ?: null, 'bookingsRelabelled' => $n];
    });
}

function addTeacher(array $b): array {
    $name = trim((string) ($b['name'] ?? ''));
    $subject = trim((string) ($b['subject'] ?? ''));
    $grades = array_values(array_unique(array_map('strval', is_array($b['grades'] ?? null) ? $b['grades'] : [])));
    $cover = trim((string) ($b['coverFor'] ?? ''));
    if ($name === '' || mb_strlen($name) > 60) throw new AppError(400, 'BAD_NAME', 'Type the teacher\'s name (up to 60 letters).');
    foreach ($grades as $g) if (!in_array($g, GRADES, true)) throw new AppError(400, 'BAD_GRADE', 'Choose classes from the list.');
    $copy = [];
    if ($cover !== '') {
        if (!row('SELECT 1 AS x FROM teachers WHERE id = ?', [$cover])) throw new AppError(404, 'NO_TEACHER', 'The teacher to cover for was not found.');
        $copy = rows('SELECT grade, subject_name FROM teacher_assignments WHERE teacher_id = ? ORDER BY id', [$cover]);
    } else {
        if ($subject === '' || mb_strlen($subject) > 60) throw new AppError(400, 'BAD_SUBJECT', 'Type the subject (up to 60 letters).');
        if (!$grades) throw new AppError(400, 'NO_GRADES', 'Tick at least one class.');
    }
    $new = tx(function () use ($name, $subject, $grades, $cover, $copy) {
        $max = 0;
        foreach (rows('SELECT id FROM teachers') as $r) if (preg_match('/^T(\d+)$/', $r['id'], $m)) $max = max($max, (int) $m[1]);
        $n = $max + 1;
        $id = sprintf('T%02d', $n);
        $pairs = $cover !== '' ? array_map(fn($r) => [$r['grade'], $r['subject_name']], $copy) : array_map(fn($g) => [$g, $subject], $grades);
        $wing = wingOfGrade($pairs[0][0] ?? 'LKG');
        if ($cover !== '') $wing = row('SELECT wing FROM teachers WHERE id = ?', [$cover])['wing'];
        q('INSERT INTO teachers (id, name, desk_label, wing, desk_pin) VALUES (?,?,?,?,?)', [$id, $name, "Desk $n", $wing, (string) random_int(1000, 9999)]);
        foreach ($pairs as [$g, $s]) q('INSERT INTO teacher_assignments (teacher_id, grade, subject_name) VALUES (?,?,?)', [$id, $g, $s]);
        return $id;
    });
    $left = $cover !== '' ? setLeave($cover, true) : null;
    return ['id' => $new, 'coveredFor' => $cover ?: null, 'leave' => $left];
}

// For a family: who is away, among the teachers its children would normally meet.
function leaveNotesForGrades(array $kids): array {
    $ids = onLeaveIds();
    if (!$ids) return [];
    $out = [];
    foreach ($kids as $k) {
        $by = [];
        foreach (rows('SELECT t.id, t.name, t.desk_label AS deskLabel, a.subject_name AS s FROM teacher_assignments a JOIN teachers t ON t.id = a.teacher_id WHERE a.grade = ? ORDER BY t.id, a.id', [$k['grade']]) as $r) {
            if (!in_array($r['id'], $ids, true)) continue;
            $by[$r['id']] ??= ['teacherName' => $r['name'], 'deskLabel' => $r['deskLabel'], 'studentName' => $k['studentName'], 'subjects' => []];
            $by[$r['id']]['subjects'][] = $r['s'];
        }
        foreach ($by as $d) { $d['subjectsLabel'] = implode(' + ', $d['subjects']); unset($d['subjects']); $out[] = $d; }
    }
    return $out;
}

// Takes one whole class out for now (its students, their bookings, and families left with no children).
function removeGrade(string $grade): array {
    if (!in_array($grade, GRADES, true)) throw new AppError(400, 'BAD_GRADE', 'Choose a class from the list.');
    ensureGate(); ensureEvents();
    return tx(function () use ($grade) {
        $kids = scalar('SELECT COUNT(*) FROM students WHERE grade = ?', [$grade]);
        $bk = scalar('SELECT COUNT(*) FROM bookings WHERE student_id IN (SELECT id FROM students WHERE grade = ?)', [$grade]);
        q('DELETE FROM bookings WHERE student_id IN (SELECT id FROM students WHERE grade = ?)', [$grade]);
        q('DELETE FROM students WHERE grade = ?', [$grade]);
        q('DELETE FROM families WHERE id NOT IN (SELECT family_id FROM students)');
        q('DELETE FROM arrivals WHERE family_id NOT IN (SELECT id FROM families)');
        return ['grade' => $grade, 'students' => $kids, 'bookings' => $bk];
    });
}
