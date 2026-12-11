<?php
function withTime(array $b): array { $b['slotTime'] = slotTime($b['slotIndex']); return $b; }
function remainingSec(array $b, int $now, int $dur): int {
    return $b['startedAtMs'] ? max(0, (int) ceil(($b['startedAtMs'] + $dur * 1000 - $now) / 1000)) : $dur;
}

function familyOverview(string $fid): array {
    $fam = row('SELECT id, parent_name AS parentName, mobile_number AS mobileNumber FROM families WHERE id = ?', [$fid]);
    $sibs = [];
    $total = 0;
    foreach (familyNeeds($fid) as $s) {
        $desks = array_map(fn($d) => ['teacherName' => $d['teacherName'], 'deskLabel' => $d['deskLabel'], 'subjectsLabel' => $d['subjectsLabel']], $s['desks']);
        $total += count($desks);
        $sibs[] = ['id' => $s['id'], 'studentName' => $s['studentName'], 'grade' => $s['grade'], 'classCode' => $s['classCode'], 'wing' => $s['wing'], 'desks' => $desks];
    }
    return $fam + ['siblings' => $sibs, 'totalDesks' => $total, 'leaveNotes' => leaveNotesForGrades($sibs),
        'hasBooking' => scalar('SELECT COUNT(*) FROM bookings WHERE family_id = ?', [$fid]) > 0,
        'locked' => scalar("SELECT COUNT(*) FROM bookings WHERE family_id = ? AND status <> 'PENDING'", [$fid]) > 0];
}

function familyPass(string $fid, ?int $now = null): array {
    $now ??= nowMs();
    $c = cfg();
    $dur = (int) ($c['durationSec'] ?? 300);
    $chg = (int) ($c['changeoverSec'] ?? 60);
    $ov = familyOverview($fid);
    $bookings = array_map('withTime', bookingViews('WHERE b.family_id = ? ORDER BY b.sequence_order', [$fid]));
    $live = $next = null;
    $attended = $skipped = 0;
    foreach ($bookings as $b) {
        if ($b['status'] === 'IN_PROGRESS') $live ??= $b;
        if ($b['status'] === 'PENDING') $next ??= $b;
        if ($b['status'] === 'ATTENDED') $attended++;
        if ($b['status'] === 'SKIPPED') $skipped++;
    }
    $wait = null;
    if ($next) {
        $wait = $live ? remainingSec($live, $now, $dur) + $chg : 0;
        $deskLive = bookingViews("WHERE b.teacher_id = ? AND b.status = 'IN_PROGRESS' AND b.family_id <> ?", [$next['teacherId'], $fid])[0] ?? null;
        if ($deskLive) $wait = max($wait, remainingSec($deskLive, $now, $dur) + $chg);
    }
    $done = $bookings && $attended === count($bookings);
    return [
        'family' => ['id' => $ov['id'], 'parentName' => $ov['parentName']],
        'siblings' => array_map(fn($s) => ['id' => $s['id'], 'studentName' => $s['studentName'], 'grade' => $s['grade']], $ov['siblings']),
        'bookings' => $bookings, 'live' => $live, 'next' => $next, 'waitSec' => $wait,
        'attendedCount' => $attended, 'totalDesks' => count($bookings), 'skippedCount' => $skipped,
        'gatePassId' => $done ? 'PASS-AV-' . str_replace('-', '', eventDate()) . '-' . str_replace('FAM-', '', $fid) : null,
        'durationSec' => $dur, 'serverNowMs' => $now, 'gate' => familyGate($fid), 'leaveNotes' => $ov['leaveNotes'],
    ];
}

function teacherQueue(string $tid, ?int $now = null): array {
    $now ??= nowMs();
    $t = row('SELECT id, name, desk_label AS deskLabel, is_paused AS isPaused FROM teachers WHERE id = ?', [$tid]);
    $list = array_map('withTime', bookingViews('WHERE b.teacher_id = ? ORDER BY b.slot_index', [$tid]));
    $fids = array_values(array_unique(array_column($list, 'familyId')));
    $parent = $prog = $busy = [];
    if ($fids) {
        $in = implode(',', array_fill(0, count($fids), '?'));
        foreach (rows("SELECT id, parent_name AS parentName FROM families WHERE id IN ($in)", $fids) as $r) $parent[$r['id']] = $r['parentName'];
        foreach (rows("SELECT family_id AS fid, COUNT(*) AS total, SUM(CASE WHEN status = 'ATTENDED' THEN 1 ELSE 0 END) AS attended FROM bookings WHERE family_id IN ($in) GROUP BY family_id", $fids) as $r) {
            $prog[$r['fid']] = ['attended' => (int) $r['attended'], 'total' => (int) $r['total']];
        }
        foreach (bookingViews("WHERE b.status = 'IN_PROGRESS' AND b.family_id IN ($in)", $fids) as $r) $busy[$r['familyId']][] = $r;
    }
    ensureGate();
    $arr = [];
    foreach (rows('SELECT family_id, reflection FROM arrivals') as $r) $arr[$r['family_id']] = (int) $r['reflection'] === 1;
    $queue = [];
    $counts = ['total' => count($list), 'attended' => 0, 'waiting' => 0, 'skipped' => 0];
    $active = null;
    foreach ($list as $b) {
        $else = null;
        foreach ($busy[$b['familyId']] ?? [] as $x) if ($x['teacherId'] !== $tid) $else = $x;
        $item = $b + ['parentName' => $parent[$b['familyId']] ?? '', 'busyAt' => $else ? ['teacherName' => $else['teacherName'], 'deskLabel' => $else['deskLabel']] : null,
            'familyProgress' => $prog[$b['familyId']] ?? ['attended' => 0, 'total' => 0],
            'arrived' => isset($arr[$b['familyId']]), 'reflection' => $arr[$b['familyId']] ?? false];
        $queue[] = $item;
        if ($b['status'] === 'IN_PROGRESS') $active ??= $item;
        if ($b['status'] === 'ATTENDED') $counts['attended']++;
        if ($b['status'] === 'PENDING') $counts['waiting']++;
        if ($b['status'] === 'SKIPPED') $counts['skipped']++;
    }
    return ['teacher' => ['id' => $t['id'], 'name' => $t['name'], 'deskLabel' => $t['deskLabel'], 'isPaused' => (int) $t['isPaused'] === 1],
        'active' => $active, 'queue' => $queue, 'counts' => $counts, 'durationSec' => (int) (cfg()['durationSec'] ?? 300), 'serverNowMs' => $now, 'gateRequired' => gateRequired()];
}

function adminSummary(): array {
    $teachers = rows('SELECT id, name, desk_label AS deskLabel, desk_pin AS deskPin, is_paused AS isPaused FROM teachers ORDER BY id');
    $grid = [];
    foreach ($teachers as $t) $grid[$t['id']] = array_fill(0, 50, null);
    foreach (rows('SELECT teacher_id, slot_index, status FROM bookings') as $b) $grid[$b['teacher_id']][(int) $b['slot_index']] = $b['status'];
    $by = [];
    foreach (rows('SELECT status, COUNT(*) AS n FROM bookings GROUP BY status') as $r) $by[$r['status']] = (int) $r['n'];
    return [
        'totals' => ['students' => scalar('SELECT COUNT(*) FROM students'), 'families' => scalar('SELECT COUNT(*) FROM families'),
            'familiesBooked' => scalar('SELECT COUNT(DISTINCT family_id) FROM bookings'), 'meetings' => array_sum($by),
            'pending' => $by['PENDING'] ?? 0, 'inProgress' => $by['IN_PROGRESS'] ?? 0, 'attended' => $by['ATTENDED'] ?? 0, 'skipped' => $by['SKIPPED'] ?? 0],
        'teachers' => array_map(fn($t) => ['id' => $t['id'], 'name' => $t['name'], 'deskLabel' => $t['deskLabel'], 'deskPin' => $t['deskPin'],
            'isPaused' => (int) $t['isPaused'] === 1, 'onLeave' => in_array($t['id'], onLeaveIds(), true), 'slots' => $grid[$t['id']]], $teachers),
        'gate' => ['pin' => welcomePin(), 'required' => gateRequired(), 'arrived' => scalar('SELECT COUNT(*) FROM arrivals')],
        'serverNowMs' => nowMs(),
    ];
}

// Spreadsheets run text that starts with = + - @ as a formula, so a quote is put in front.
function csvSafe($v): string { $s = (string) ($v ?? ''); return preg_match('/^[=+\-@\t\r]/', $s) ? "'" . $s : $s; }

function attendanceCsv(): string {
    $iso = fn($ms) => $ms ? gmdate('Y-m-d\TH:i:s.000\Z', intdiv((int) $ms, 1000)) : '';
    $h = fopen('php://temp', 'w+');
    fwrite($h, "\xEF\xBB\xBF");
    $put = fn(array $r) => fputcsv($h, array_map('csvSafe', $r), ',', '"', '', "\r\n");
    $put(['Date', 'Slot time', 'Desk', 'Teacher', 'Subjects', 'Admission no', 'Student', 'Grade', 'Parent', 'Mobile', 'Status', 'Attendance', 'Started at', 'Completed at', 'Seconds', 'Welcome desk arrival']);
    ensureGate();
    $arrAt = [];
    foreach (rows('SELECT family_id, at_ms FROM arrivals') as $a) $arrAt[$a['family_id']] = $a['at_ms'];
    foreach (rows('SELECT b.slot_index, t.desk_label, t.name AS teacher, b.subjects_label, s.id AS adm, s.student_name, s.grade, f.parent_name, f.mobile_number,
            b.status, b.attendance, b.started_at_ms, b.completed_at_ms, b.family_id
        FROM bookings b JOIN students s ON s.id = b.student_id JOIN teachers t ON t.id = b.teacher_id JOIN families f ON f.id = b.family_id
        ORDER BY b.slot_index, t.id') as $r) {
        $secs = $r['started_at_ms'] && $r['completed_at_ms'] ? (int) round(($r['completed_at_ms'] - $r['started_at_ms']) / 1000) : '';
        $put([eventDate(), slotTime((int) $r['slot_index']), $r['desk_label'], $r['teacher'], $r['subjects_label'], $r['adm'], $r['student_name'], $r['grade'],
            $r['parent_name'], $r['mobile_number'], $r['status'], $r['attendance'], $iso($r['started_at_ms']), $iso($r['completed_at_ms']), $secs, $iso($arrAt[$r['family_id']] ?? null)]);
    }
    rewind($h);
    return stream_get_contents($h);
}
