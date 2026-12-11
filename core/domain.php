<?php
const GRADES = ['LKG', 'UKG', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];

function gradeIndex(string $g): int { $i = array_search($g, GRADES, true); return $i === false ? -1 : $i; }
function wingOfGrade(string $g): string {
    if ($g === 'LKG' || $g === 'UKG') return 'PRE_PRIMARY';
    return gradeIndex($g) <= gradeIndex('5th') ? 'PRIMARY' : 'HIGH_SCHOOL';
}
function gradeSpan(string $from, string $to): array { return array_slice(GRADES, gradeIndex($from), gradeIndex($to) - gradeIndex($from) + 1); }
function each_(string $subject, array $grades): array { return array_map(fn($g) => [$g, $subject], $grades); }

// The exact 16-teacher roster. Several subjects for one grade become ONE desk visit.
function rosterData(): array {
    return [
        ['T01', 'Bhavani', 'HIGH_SCHOOL', each_('Telugu', ['6th', '7th'])],
        ['T02', 'Chandra', 'PRE_PRIMARY', each_('Kindergarten L', ['LKG'])],
        ['T03', 'Hafeeza', 'HIGH_SCHOOL', each_('Hindi', gradeSpan('6th', '10th'))],
        ['T04', 'Krishna', 'HIGH_SCHOOL', each_('Physics', ['10th'])],
        ['T05', 'Lakshmi', 'HIGH_SCHOOL', each_('Math Practice', ['6th', '8th', '9th'])],
        ['T06', 'Madhuri', 'HIGH_SCHOOL', array_merge(each_('Mathematics', ['6th', '7th']), each_('Physics', ['8th', '9th']), each_('Chemistry', ['10th']))],
        ['T07', 'Malathi', 'HIGH_SCHOOL', array_merge(each_('Science', ['6th', '7th']), each_('Biology', gradeSpan('8th', '10th')))],
        ['T08', 'Malleswari', 'PRIMARY', each_('Telugu', gradeSpan('1st', '5th'))],
        ['T09', 'Priyanka', 'PRE_PRIMARY', each_('Kindergarten U', ['UKG'])],
        ['T10', 'RajaShekar', 'HIGH_SCHOOL', array_merge(each_('Social Studies', gradeSpan('6th', '10th')), each_('General Studies', gradeSpan('6th', '9th')), each_('Current Affairs', ['8th', '9th']))],
        ['T11', 'Shamim', 'HIGH_SCHOOL', each_('English', gradeSpan('6th', '10th'))],
        ['T12', 'Silpa', 'PRIMARY', each_('English', gradeSpan('1st', '5th'))],
        ['T13', 'SivaPrasad', 'HIGH_SCHOOL', each_('Mathematics', gradeSpan('8th', '10th'))],
        ['T14', 'Sowmya', 'PRIMARY', each_('Mathematics', gradeSpan('1st', '5th'))],
        ['T15', 'Tulasi', 'PRIMARY', each_('Science', gradeSpan('1st', '5th'))],
        ['T16', 'Vasu', 'HIGH_SCHOOL', each_('Telugu', gradeSpan('8th', '10th'))],
    ];
}

function requiredDesks(string $grade): array {
    $by = [];
    $away = onLeaveIds();
    foreach (rows('SELECT t.id AS teacherId, t.name AS teacherName, t.desk_label AS deskLabel, t.wing AS wing, a.subject_name AS subject
                   FROM teacher_assignments a JOIN teachers t ON t.id = a.teacher_id WHERE a.grade = ? ORDER BY t.id, a.id', [$grade]) as $r) {
        if (in_array($r['teacherId'], $away, true)) continue;
        $by[$r['teacherId']] ??= ['teacherId' => $r['teacherId'], 'teacherName' => $r['teacherName'], 'deskLabel' => $r['deskLabel'], 'wing' => $r['wing'], 'subjects' => []];
        $by[$r['teacherId']]['subjects'][] = $r['subject'];
    }
    return array_values(array_map(function ($d) { $d['subjectsLabel'] = implode(' + ', $d['subjects']); unset($d['subjects']); return $d; }, $by));
}

// ---- slots: 50 per desk, 6 minutes each; every 10th (9, 19, 29, 39, 49) is an unbookable buffer ----
function isBuffer(int $i): bool { return $i % 10 === 9; }
function skipBuffer(int $i): int { while (isBuffer($i)) $i++; return $i; }
function windowRange(string $w): ?array { return ['MORNING' => [0, 29], 'AFTERNOON' => [30, 49]][$w] ?? null; }
function windowOfSlot(int $i): string { return $i < 30 ? 'MORNING' : 'AFTERNOON'; }
function slotStartMinutes(int $i): int { return $i < 30 ? 540 + $i * 6 : 780 + ($i - 30) * 6; }
function formatClock(int $m): string { $h = intdiv($m, 60); return sprintf('%02d:%02d %s', $h % 12 ?: 12, $m % 60, $h >= 12 ? 'PM' : 'AM'); }
function slotTime(int $i): string { return formatClock(slotStartMinutes($i)); }
function slotEndTime(int $i): string { return formatClock(slotStartMinutes($i) + 6); }

// ---- normalising what the school's CSV contains ----
function normalizeMobile($raw): string { return substr(preg_replace('/\D/', '', (string) $raw), -10); }
function padClassCode($raw): string { return substr(str_pad(preg_replace('/\D/', '', (string) $raw), 3, '0', STR_PAD_LEFT), -3); }
// 10th class: the PIN is the last 3 digits of the student code (1001 -> 001) plus the last 3 digits of the mobile.
// It is worked out here too, so these PINs work even if the saved list still has older ones.
function tenthPinFor(array $s): string { return substr(str_pad(preg_replace('/\D/', '', (string) $s['id']), 3, '0', STR_PAD_LEFT), -3) . substr((string) $s['mobile_number'], -3); }
function familiesForPin(string $pin): array {
    $f = array_column(rows('SELECT family_id FROM students WHERE login_pin = ?', [$pin]), 'family_id');
    foreach (rows("SELECT id, family_id, mobile_number FROM students WHERE grade = '10th'") as $s) if (tenthPinFor($s) === $pin) $f[] = $s['family_id'];
    return array_values(array_unique($f));
}
function makePin(string $classCode, string $mobile): string { return $classCode . substr($mobile, -3); }
function ordinal(int $n): string { return $n . ($n === 1 ? 'st' : ($n === 2 ? 'nd' : ($n === 3 ? 'rd' : 'th'))); }
function normalizeGrade($raw): ?string {
    $s = strtoupper(trim((string) $raw));
    $s = trim(preg_replace('/^(CLASS|GRADE|STD)\s*/', '', $s));
    if ($s === 'LKG' || $s === 'UKG') return $s;
    if (preg_match('/^(\d{1,2})/', $s, $m) && (int) $m[1] >= 1 && (int) $m[1] <= 10) return ordinal((int) $m[1]);
    return null;
}
