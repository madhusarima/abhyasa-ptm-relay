<?php
const IMPORT_COLUMNS = ['admission_no', 'student_name', 'grade', 'class_code', 'parent_name', 'mobile_number'];

// Children who share a normalised mobile number land in one family.
function importStudents(string $text): array {
    $h = fopen('php://temp', 'w+');
    fwrite($h, preg_replace('/^\xEF\xBB\xBF/', '', $text));
    rewind($h);
    $table = [];
    while (($r = fgetcsv($h, 0, ',', '"', '')) !== false) if (array_filter($r, fn($x) => trim((string) $x) !== '')) $table[] = $r;
    if (count($table) < 2) return ['imported' => 0, 'families' => 0, 'errors' => [['line' => 1, 'reason' => 'The file has no student rows.']]];
    $header = array_map(fn($x) => strtolower(trim((string) $x)), $table[0]);
    $missing = array_values(array_diff(IMPORT_COLUMNS, $header));
    if ($missing) return ['imported' => 0, 'families' => 0, 'errors' => [['line' => 1, 'reason' => 'Missing columns: ' . implode(', ', $missing)]]];
    $col = array_flip($header);

    $errors = [];
    $fams = [];
    $imported = 0;
    tx(function () use ($table, $col, &$errors, &$fams, &$imported) {
        foreach (array_slice($table, 1) as $i => $r) {
            $line = $i + 2;
            $get = fn($k) => trim((string) ($r[$col[$k]] ?? ''));
            $id = $get('admission_no'); $name = $get('student_name'); $parent = $get('parent_name');
            $grade = normalizeGrade($get('grade')); $mobile = normalizeMobile($get('mobile_number')); $class = padClassCode($get('class_code'));
            if ($id === '' || $name === '' || $parent === '') { $errors[] = ['line' => $line, 'reason' => 'Admission number, student name and parent name are all needed.']; continue; }
            if (!$grade) { $errors[] = ['line' => $line, 'reason' => 'Grade "' . $get('grade') . '" is not LKG, UKG or 1 to 10.']; continue; }
            if (!preg_match('/^\d{10}$/', $mobile)) { $errors[] = ['line' => $line, 'reason' => 'Mobile number "' . $get('mobile_number') . '" does not have 10 digits.']; continue; }
            if ($get('class_code') === '') { $errors[] = ['line' => $line, 'reason' => 'Class code is empty.']; continue; }
            $fid = 'FAM-' . $mobile;
            $old = row('SELECT family_id, grade FROM students WHERE id = ?', [$id]);
            if ($old && ($old['family_id'] !== $fid || $old['grade'] !== $grade) && scalar('SELECT COUNT(*) FROM bookings WHERE student_id = ?', [$id]) > 0) {
                $errors[] = ['line' => $line, 'reason' => "$id already has bookings, so the family or grade cannot change."]; continue;
            }
            if (row('SELECT 1 AS x FROM families WHERE mobile_number = ?', [$mobile])) q("UPDATE families SET parent_name = ? WHERE mobile_number = ? AND (parent_name = '' OR parent_name IS NULL)", [$parent, $mobile]);   // an existing parent name is never overwritten
            else q('INSERT INTO families (id, parent_name, mobile_number) VALUES (?,?,?)', [$fid, $parent, $mobile]);
            $pin = makePin($class, $mobile);
            if ($old) q('UPDATE students SET family_id = ?, student_name = ?, grade = ?, class_code = ?, mobile_number = ?, login_pin = ? WHERE id = ?', [$fid, $name, $grade, $class, $mobile, $pin, $id]);
            else q('INSERT INTO students (id, family_id, student_name, grade, class_code, mobile_number, login_pin) VALUES (?,?,?,?,?,?,?)', [$id, $fid, $name, $grade, $class, $mobile, $pin]);
            $fams[$fid] = true;
            $imported++;
        }
    });
    return ['imported' => $imported, 'families' => count($fams), 'errors' => $errors];
}
