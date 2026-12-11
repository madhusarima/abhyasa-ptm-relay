<?php
function familyStudents(string $fid): array {
    $s = rows('SELECT id, student_name AS studentName, grade, class_code AS classCode FROM students WHERE family_id = ?', [$fid]);
    usort($s, fn($a, $b) => gradeIndex($a['grade']) <=> gradeIndex($b['grade']) ?: strcmp($a['id'], $b['id']));
    return $s;
}
function familyNeeds(string $fid): array {
    return array_map(fn($s) => $s + ['wing' => wingOfGrade($s['grade']), 'desks' => requiredDesks($s['grade'])], familyStudents($fid));
}

// Slots already held by other families. This family's own PENDING rows count as free (a re-book replaces them).
function occupancy(string $fid): array {
    $m = [];
    foreach (rows("SELECT teacher_id, slot_index FROM bookings WHERE NOT (family_id = ? AND status = 'PENDING')", [$fid]) as $r) $m[$r['teacher_id']][(int) $r['slot_index']] = true;
    return $m;
}

// A run with no idle slots: each desk in the next free slot, one slot to walk between wings, buffer slots skipped.
function placeRun(array $groups, array $taken, int $start, int $end): ?array {
    $steps = [];
    $failed = []; // states already shown to lead nowhere (this is what keeps big families fast)
    $dfs = function (int $gi, ?array $remaining, int $pos) use (&$dfs, &$steps, &$failed, $groups, $taken, $end): bool {
        if ($remaining === null) {
            if ($gi + 1 === count($groups)) return true;
            $p = $pos;
            if ($groups[$gi + 1]['wing'] !== $groups[$gi]['wing']) $p = skipBuffer($p + 1);
            return $dfs($gi + 1, $groups[$gi + 1]['desks'], $p);
        }
        if ($pos > $end) return false;
        $ids = array_column($remaining, 'teacherId');
        sort($ids);
        $key = $gi . '|' . implode(',', $ids) . '|' . $pos;
        if (isset($failed[$key])) return false;
        foreach ($remaining as $i => $d) {
            if (isset($taken[$d['teacherId']][$pos])) continue;
            $steps[] = ['group' => $groups[$gi], 'desk' => $d, 'slotIndex' => $pos];
            $rest = count($remaining) === 1 ? null : array_values(array_filter($remaining, fn($_, $j) => $j !== $i, ARRAY_FILTER_USE_BOTH));
            if ($dfs($gi, $rest, skipBuffer($pos + 1))) return true;
            array_pop($steps);
        }
        $failed[$key] = true;
        return false;
    };
    return $dfs(0, $groups[0]['desks'], $start) ? $steps : null;
}

function findBundles(string $fid, string $window, int $max = 4): array {
    $range = windowRange($window);
    if (!$range) throw new AppError(400, 'BAD_WINDOW', 'Choose MORNING or AFTERNOON.');
    if (scalar("SELECT COUNT(*) FROM bookings WHERE family_id = ? AND status <> 'PENDING'", [$fid]) > 0) {
        throw new AppError(409, 'BOOKING_LOCKED', 'Your meetings have already started, so the plan cannot change.');
    }
    $students = familyNeeds($fid);
    if (!$students) throw new AppError(404, 'NO_STUDENTS', 'No children found for this family.');
    foreach ($students as $s) if (!$s['desks']) throw new AppError(422, 'NO_DESKS', 'A child has no teachers set up yet. Ask the school office.');

    $taken = occupancy($fid);
    $orders = [$students];
    if (count($students) > 1) $orders[] = array_reverse($students);

    $found = [];
    $seen = [];
    for ($start = $range[0]; $start <= $range[1]; $start++) {
        if (isBuffer($start)) continue;
        foreach ($orders as $order) {
            $steps = placeRun($order, $taken, $start, $range[1]);
            if (!$steps) continue;
            $key = implode('|', array_map(fn($s) => $s['desk']['teacherId'] . ':' . $s['group']['id'] . ':' . $s['slotIndex'], $steps));
            if (isset($seen[$key])) continue;
            $seen[$key] = true;
            $found[] = $steps;
            break;
        }
    }
    // Plans that use a time somebody just gave back go first (at most two), so those times are easy to grab.
    $hot = recentFreedKeys();
    $opened = fn($steps) => count(array_filter($steps, fn($s) => isset($hot[$s['desk']['teacherId'] . '|' . $s['slotIndex']])));
    $fresh = array_slice(array_values(array_filter($found, fn($st) => $opened($st) > 0)), 0, min(2, $max - 1));
    $rest = array_values(array_filter($found, fn($st) => !in_array($st, $fresh, true)));
    $room = $max - count($fresh);
    $n = count($rest);
    $picks = [];
    if ($n <= $room) $picks = $rest;
    else for ($i = 0; $i < $room; $i++) $picks[] = $rest[$room > 1 ? (int) round($i * ($n - 1) / ($room - 1)) : 0];
    $picks = array_merge($fresh, $picks);

    return array_map(function ($steps) use ($window, $opened) {
        $out = [];
        foreach ($steps as $i => $s) {
            $out[] = ['sequenceOrder' => $i + 1, 'studentId' => $s['group']['id'], 'studentName' => $s['group']['studentName'], 'grade' => $s['group']['grade'],
                'teacherId' => $s['desk']['teacherId'], 'teacherName' => $s['desk']['teacherName'], 'deskLabel' => $s['desk']['deskLabel'],
                'subjectsLabel' => $s['desk']['subjectsLabel'], 'slotIndex' => $s['slotIndex'], 'slotTime' => slotTime($s['slotIndex'])];
        }
        $last = $out[count($out) - 1];
        $n = $opened($steps);
        return ['bundleId' => $window . '-' . $out[0]['slotIndex'], 'startTime' => $out[0]['slotTime'], 'endTime' => slotEndTime($last['slotIndex']), 'totalDesks' => count($out), 'steps' => $out,
            'justOpened' => $n > 0, 'openedCount' => $n];
    }, $picks);
}

function bookingViews(string $where, array $p = []): array {
    $rows = rows("SELECT b.id, b.family_id AS familyId, b.student_id AS studentId, s.student_name AS studentName, s.grade,
            b.teacher_id AS teacherId, t.name AS teacherName, t.desk_label AS deskLabel, b.subjects_label AS subjectsLabel,
            b.slot_index AS slotIndex, b.sequence_order AS sequenceOrder, b.status, b.attendance,
            b.started_at_ms AS startedAtMs, b.completed_at_ms AS completedAtMs
        FROM bookings b JOIN students s ON s.id = b.student_id JOIN teachers t ON t.id = b.teacher_id $where", $p);
    return array_map(function ($r) {
        $r['slotIndex'] = (int) $r['slotIndex'];
        $r['sequenceOrder'] = (int) $r['sequenceOrder'];
        $r['startedAtMs'] = $r['startedAtMs'] === null ? null : (int) $r['startedAtMs'];
        $r['completedAtMs'] = $r['completedAtMs'] === null ? null : (int) $r['completedAtMs'];
        return $r;
    }, $rows);
}

// Writes the whole itinerary or nothing. The UNIQUE keys are the last guard against double-booking.
function lockBundle(string $fid, $steps): array {
    $bad = fn($m) => new AppError(400, 'BAD_BUNDLE', $m);
    if (!is_array($steps) || !$steps) throw $bad('No meetings were chosen.');
    $needs = familyNeeds($fid);
    if (!$needs) throw new AppError(404, 'NO_STUDENTS', 'Family not found.');
    $want = [];
    foreach ($needs as $s) foreach ($s['desks'] as $d) $want[$s['id'] . '|' . $d['teacherId']] = $d + ['studentWing' => $s['wing']];

    usort($steps, fn($a, $b) => ($a['sequenceOrder'] ?? 0) <=> ($b['sequenceOrder'] ?? 0));
    if (count($steps) !== count($want)) throw $bad('The plan must include every teacher for every child.');
    $seen = [];
    $slots = [];
    $prev = null;
    foreach ($steps as $i => $s) {
        $key = ($s['studentId'] ?? '') . '|' . ($s['teacherId'] ?? '');
        if (!isset($want[$key]) || isset($seen[$key])) throw $bad('The plan has a wrong or repeated teacher.');
        $seen[$key] = true;
        $slot = $s['slotIndex'] ?? null;
        if (!is_int($slot) || $slot < 0 || $slot > 49 || isBuffer($slot)) throw $bad('A slot is not bookable.');
        if (isset($slots[$slot])) throw $bad('Two meetings share one slot.');
        $slots[$slot] = true;
        if (($s['sequenceOrder'] ?? null) !== $i + 1) throw $bad('Meeting order is not 1, 2, 3 and so on.');
        if ($prev) {
            if ($slot <= $prev['slot']) throw $bad('Meetings must run in time order.');
            if (windowOfSlot($slot) !== windowOfSlot($prev['slot'])) throw $bad('All meetings must be in one session.');
            if ($want[$key]['studentWing'] !== $prev['wing'] && $slot - $prev['slot'] < 2) throw $bad('Leave one slot to walk between wings.');
        }
        $prev = ['slot' => $slot, 'wing' => $want[$key]['studentWing']];
    }

    $released = [];
    try {
        tx(function () use ($fid, $steps, $want, &$released) {
            if (scalar("SELECT COUNT(*) FROM bookings WHERE family_id = ? AND status <> 'PENDING'", [$fid]) > 0) {
                throw new AppError(409, 'BOOKING_LOCKED', 'Your meetings have already started, so the plan cannot change.');
            }
            $released = rows('SELECT teacher_id AS teacherId, slot_index AS slotIndex FROM bookings WHERE family_id = ?', [$fid]);
            q('DELETE FROM bookings WHERE family_id = ?', [$fid]);
            foreach ($steps as $s) {
                $d = $want[$s['studentId'] . '|' . $s['teacherId']];
                q('INSERT INTO bookings (id, family_id, student_id, teacher_id, subjects_label, slot_index, sequence_order) VALUES (?,?,?,?,?,?,?)',
                    [bin2hex(random_bytes(16)), $fid, $s['studentId'], $s['teacherId'], $d['subjectsLabel'], $s['slotIndex'], $s['sequenceOrder']]);
            }
        });
    } catch (Throwable $e) {
        if (isUniqueError($e)) throw new AppError(409, 'SLOT_TAKEN', 'One or more slots were just booked by another parent. Showing fresh plans.');
        throw $e;
    }
    $kept = [];
    foreach ($steps as $s) $kept[$s['teacherId'] . '|' . $s['slotIndex']] = true;
    recordFreed('change', $fid, array_values(array_filter($released, fn($r) => !isset($kept[$r['teacherId'] . '|' . $r['slotIndex']]))));
    return bookingViews('WHERE b.family_id = ? ORDER BY b.sequence_order', [$fid]);
}
