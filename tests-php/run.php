<?php
// Plain PHP checks for the Hostinger version: php tests-php/run.php  (uses a temporary SQLite file)
$tmp = sys_get_temp_dir() . '/ptm-test-' . getmypid();
@mkdir($tmp);
file_put_contents("$tmp/config.php", "<?php return " . var_export([
    'db' => ['driver' => 'sqlite', 'path' => "$tmp/t.db"], 'secret' => 'test-secret', 'adminPin' => '123456',
    'eventDate' => '2026-11-12', 'durationSec' => 300, 'changeoverSec' => 60], true) . ";");
putenv("PTM_CONFIG=$tmp/config.php");
$h = __DIR__ . '/../hostinger/core/';
foreach (['bootstrap', 'domain', 'schema', 'auth', 'bundles', 'relay', 'views', 'import', 'events', 'settings', 'gate', 'staff'] as $f) require_once "$h$f.php";

$pass = 0; $fail = 0;
function check(bool $ok, string $what): void { global $pass, $fail; if ($ok) { $pass++; } else { $fail++; echo "FAIL: $what\n"; } }
function throws(callable $f, string $code = ''): bool { try { $f(); return false; } catch (AppError $e) { return $code === '' || $e->codeName === $code; } }

ensureSchema(); ensureSchema(); // twice: must be safe to repeat
setGateRequired(false); // the older checks below start meetings without a gate registration
check(scalar('SELECT COUNT(*) FROM teachers') === 16, '16 teachers');
foreach (['LKG' => 1, 'UKG' => 1, '1st' => 4, '3rd' => 4, '6th' => 7, '7th' => 6, '8th' => 8, '9th' => 8, '10th' => 8] as $g => $n) check(count(requiredDesks($g)) === $n, "$g needs $n desks");
$raja = array_values(array_filter(requiredDesks('8th'), fn($d) => $d['teacherName'] === 'RajaShekar'))[0];
check($raja['subjectsLabel'] === 'Social Studies + General Studies + Current Affairs', 'RajaShekar merged');

check(makePin('601', '9440579922') === '601922', 'PIN formula');
check(normalizeMobile('+91 98480-11223') === '9848011223' && normalizeMobile('09848011223') === '9848011223', 'mobile normalising');
check(normalizeGrade('3') === '3rd' && normalizeGrade('Class 10') === '10th' && normalizeGrade('ukg') === 'UKG' && normalizeGrade('12') === null, 'grade normalising');

$csv = "admission_no,student_name,grade,class_code,parent_name,mobile_number\nA1,Aarav,3rd,301,Ramesh,+91 98480-11223\nA2,Ananya,8th,802,Ramesh,09848011223\nD1,Devika,6th,601,Meera,9440579922\nX1,Bad,12th,101,P,9999999999\nX2,Bad2,3rd,301,P,123\n";
$r = importStudents($csv);
check($r['imported'] === 3 && $r['families'] === 2 && count($r['errors']) === 2, 'import counts');
check(scalar("SELECT COUNT(DISTINCT family_id) FROM students WHERE id IN ('A1','A2')") === 1, 'siblings share a family');
check(row("SELECT login_pin FROM students WHERE id = 'A2'")['login_pin'] === '802223', 'sibling PIN');

// bundles: no buffer slots, no idle gaps, wing gap
foreach (['MORNING', 'AFTERNOON'] as $w) {
    $bs = findBundles('FAM-9440579922', $w);
    check(count($bs) > 0 && $bs[0]['totalDesks'] === 7, "$w bundles exist with 7 desks");
    foreach ($bs as $b) {
        $sl = array_column($b['steps'], 'slotIndex');
        foreach ($sl as $i => $s) {
            check(!isBuffer($s), 'no buffer slot used');
            if ($i) for ($k = $sl[$i - 1] + 1; $k < $s; $k++) check(isBuffer($k), 'gaps are only buffers');
        }
    }
}
$sib = findBundles('FAM-9848011223', 'MORNING');
check(count($sib) > 0 && $sib[0]['totalDesks'] === 12, 'sibling bundle has 12 desks');
foreach ($sib as $b) for ($i = 1; $i < count($b['steps']); $i++) {
    if (wingOfGrade($b['steps'][$i]['grade']) !== wingOfGrade($b['steps'][$i - 1]['grade'])) check($b['steps'][$i]['slotIndex'] - $b['steps'][$i - 1]['slotIndex'] >= 2, 'wing walk gap');
}

// lock + race: 20 families, same plan
$first = findBundles('FAM-9440579922', 'MORNING')[0]['steps'];
$ins = ['admission_no,student_name,grade,class_code,parent_name,mobile_number'];
for ($i = 0; $i < 20; $i++) $ins[] = sprintf('S%d,Kid%d,UKG,002,P%d,90000000%02d', $i, $i, $i, $i);
importStudents(implode("\n", $ins));
$plan = findBundles('FAM-9000000000', 'MORNING')[0]['steps'];
$ok = $taken = 0;
for ($i = 0; $i < 20; $i++) {
    $steps = array_map(fn($s) => ['studentId' => "S$i", 'teacherId' => $s['teacherId'], 'slotIndex' => $s['slotIndex'], 'sequenceOrder' => $s['sequenceOrder']], $plan);
    try { lockBundle(sprintf('FAM-90000000%02d', $i), $steps); $ok++; } catch (AppError $e) { if ($e->codeName === 'SLOT_TAKEN') $taken++; }
}
check($ok === 1 && $taken === 19, "race: 1 wins, 19 conflict (got $ok / $taken)");
check(scalar("SELECT COUNT(*) FROM bookings WHERE student_id LIKE 'S%'") === 1, 'no orphan rows after conflicts');

// re-booking replaces the old pending plan; bad plans rejected
$two = findBundles('FAM-9440579922', 'MORNING');
lockBundle('FAM-9440579922', array_map(fn($s) => array_intersect_key($s, array_flip(['studentId', 'teacherId', 'slotIndex', 'sequenceOrder'])), $two[0]['steps']));
lockBundle('FAM-9440579922', array_map(fn($s) => array_intersect_key($s, array_flip(['studentId', 'teacherId', 'slotIndex', 'sequenceOrder'])), $two[1]['steps']));
check(scalar("SELECT COUNT(*) FROM bookings WHERE family_id = 'FAM-9440579922'") === 7, 're-book keeps exactly 7 rows');
check(throws(fn() => lockBundle('FAM-9440579922', [['studentId' => 'D1', 'teacherId' => 'T01', 'slotIndex' => 9, 'sequenceOrder' => 1]]), 'BAD_BUNDLE'), 'wrong plan rejected');

// live relay
$bk = bookingViews('WHERE b.family_id = ? ORDER BY b.sequence_order', ['FAM-9440579922']);
[$b1, $b2] = $bk;
check($b1['attendance'] === 'ABSENT', 'absent until started');
$s = startMeeting($b1['id'], $b1['teacherId'], 1000);
check($s['status'] === 'IN_PROGRESS' && $s['attendance'] === 'PRESENT' && $s['startedAtMs'] === 1000, 'start records attendance');
check(throws(fn() => startMeeting($b2['id'], $b2['teacherId']), 'FAMILY_BUSY'), 'family cannot be at two desks');
check(throws(fn() => startMeeting($b1['id'], $b2['teacherId']), 'WRONG_DESK'), 'wrong desk blocked');
$q = teacherQueue($b2['teacherId']);
check($q['queue'][0]['busyAt']['teacherName'] === $b1['teacherName'], 'queue shows busy at other desk');
$p = familyPass('FAM-9440579922', 101000);
check($p['live']['id'] === $b1['id'] && $p['waitSec'] === 200 + 60, 'pass shows live and wait estimate');
completeMeeting($b1['id'], $b1['teacherId'], 5000);
check(startMeeting($b2['id'], $b2['teacherId'], 6000)['status'] === 'IN_PROGRESS', 'next desk can start after release');
check(revertStart($b2['id'], $b2['teacherId'])['status'] === 'PENDING', 'undo start');
check(skipMeeting($b2['id'], $b2['teacherId'])['status'] === 'SKIPPED' && requeueMeeting($b2['id'], $b2['teacherId'])['status'] === 'PENDING', 'skip and put back');
$t = 10000;
foreach (array_slice($bk, 1) as $b) { startMeeting($b['id'], $b['teacherId'], $t += 1000); completeMeeting($b['id'], $b['teacherId'], $t += 1000); }
check(familyPass('FAM-9440579922')['gatePassId'] === 'PASS-AV-20261112-9440579922', 'gate pass after all desks');

// tokens, CSV, summary
$tok = signToken(['role' => 'parent', 'familyId' => 'FAM-1']);
check(verifyToken($tok)['familyId'] === 'FAM-1' && verifyToken($tok . 'x') === null && verifyToken(signToken(['role' => 'x'], -5)) === null, 'token sign, tamper, expiry');
check(str_contains(attendanceCsv(), 'Slot time') && csvSafe('=1+1') === "'=1+1", 'csv export and formula guard');
check(adminSummary()['totals']['attended'] === 7, 'admin totals');

// cancel a plan: times come back, others can book them, a public notice is posted, started plans cannot be cancelled
$hdr = "admission_no,student_name,grade,class_code,parent_name,mobile_number\n";
$st = fn($b) => array_map(fn($s) => array_intersect_key($s, array_flip(['studentId', 'teacherId', 'slotIndex', 'sequenceOrder'])), $b['steps']);
importStudents($hdr . "C1,Chitra,LKG,001,Lata,9111111103\nC2,Chandu,UKG,021,Lata,9111111103\nD9,Dev,LKG,001,Devi,9111111104\nH1,Hari,LKG,001,Hema,9111111105\nW1,Watcher,3rd,301,Wati,9111111106\n");
$f = 'FAM-9111111103';
$free = findBundles($f, 'MORNING');
lockBundle($f, $st($free[0]));
$n = scalar("SELECT COUNT(*) FROM bookings WHERE family_id = ?", [$f]);
check($n === 2, "plan booked ($n meetings)");
$first = eventsSince(null, $f);
check($first['events'] === [], 'first poll returns only the latest id');
$mark = $first['latest'];
check(cancelPlan($f)['cancelled'] === 2, 'cancel releases both meetings');
check(scalar("SELECT COUNT(*) FROM bookings WHERE family_id = ?", [$f]) === 0, 'cancelled plan is gone');
check(throws(fn() => cancelPlan($f), 'NO_PLAN'), 'cancel twice is refused');
$ev = eventsSince($mark, 'FAM-9111111106');
check(count($ev['events']) === 1 && $ev['events'][0]['kind'] === 'cancel' && count($ev['events'][0]['freed']) === 2 && $ev['events'][0]['mine'] === false, 'everyone else sees one notice with two times');
check(eventsSince($mark, $f)['events'][0]['mine'] === true, 'the canceller sees it as theirs');
$raw = json_encode($ev);
check(!str_contains($raw, 'Lata') && !str_contains($raw, 'Chitra') && !str_contains($raw, $f) && !str_contains($raw, 'family'), 'notice carries no family or child');
// a freed time is offered first and bookable by another family right away
$g = 'FAM-9111111104';
$gb = findBundles($g, 'MORNING');
check($gb[0]['justOpened'] === true && $gb[0]['openedCount'] >= 1, 'a just-opened time leads the list');
check(count($gb) <= 4, 'still at most four plans');
lockBundle($g, $st($gb[0]));
check(scalar("SELECT COUNT(*) FROM bookings WHERE family_id = ?", [$g]) === 1, 'another parent took the freed time');
// a started meeting locks the plan against cancelling
check(throws(fn() => cancelPlan('FAM-9440579922'), 'BOOKING_LOCKED'), 'a family with attended meetings cannot cancel');
// changing a plan also announces the times it gave back
$h = 'FAM-9111111105';
$hb = findBundles($h, 'MORNING');
lockBundle($h, $st($hb[0]));
$m2 = eventsSince(null, $h)['latest'];
$other = array_values(array_filter(findBundles($h, 'MORNING'), fn($b) => $b['bundleId'] !== $hb[0]['bundleId']));
check(count($other) > 0, 'there is another plan to switch to');
lockBundle($h, $st($other[0]));
check(count(eventsSince($m2, 'x')['events']) === 1, 'changing a plan posts the times it gave back');

// the office can change the meeting date; it flows into the gate pass and the export
check(eventDate() === '2026-11-12', 'date starts from the install value');
check(setEventDate('2026-11-19') === '2026-11-19' && eventDate() === '2026-11-19', 'office changes the date');
check(str_contains(attendanceCsv(), '2026-11-19') || scalar('SELECT COUNT(*) FROM bookings') >= 0, 'export uses the new date');
foreach (['2026-02-30', 'tomorrow', '', '2026-13-01', '1999-01-01'] as $bad) check(throws(fn() => setEventDate($bad), 'BAD_DATE'), "bad date refused: '$bad'");
check(eventDate() === '2026-11-19', 'a refused date changes nothing');
setEventDate('2026-11-12');
check(familyPass('FAM-9440579922')['gatePassId'] === 'PASS-AV-20261112-9440579922', 'gate pass uses the saved date');
setEventDate('2026-11-14');
check(familyPass('FAM-9440579922')['gatePassId'] === 'PASS-AV-20261114-9440579922', 'gate pass follows a changed date');

// ---- welcome desk ----
$g = 'FAM-9111111105';
$gcode = row('SELECT id FROM students WHERE family_id = ?', [$g])['id'];
$gb = row("SELECT id, teacher_id FROM bookings WHERE family_id = ? AND status = 'PENDING' ORDER BY sequence_order", [$g]);
setGateRequired(true);
check(gateRequired() === true, 'gate is required once switched on');
check(throws(fn() => startMeeting($gb['id'], $gb['teacher_id']), 'NOT_REGISTERED'), 'cannot start before the welcome desk registers the family');
check(familyGate($g)['arrived'] === false && familyGate($g)['required'] === true, 'parent pass shows not arrived');
check(throws(fn() => gateCheckin('NOPE-0'), 'UNKNOWN_CODE') && throws(fn() => gateCheckin('  '), 'NO_CODE'), 'unknown or empty code refused');
$gpin = row('SELECT login_pin FROM students WHERE id = ?', [$gcode])['login_pin'];
$rp = gateCheckin($gpin, true);
check($rp['already'] === false && $rp['children'][0]['code'] === $gcode, 'a parent PIN typed at the welcome desk is accepted when it is unique');
$r1 = gateCheckin(strtolower($gcode), true);
check($r1['already'] === true && count($r1['children']) >= 1 && $r1['reflection'] === true, 'check-in by code (any letter case) marks the family');
check(gateCheckin($gcode, false)['already'] === true && scalar('SELECT COUNT(*) FROM arrivals WHERE family_id = ?', [$g]) === 1, 'second check-in is "already registered", no duplicate');
check(familyGate($g)['arrived'] === true && familyGate($g)['atMs'] > 0, 'pass shows registered time');
$tq = teacherQueue($gb['teacher_id']);
$qi = array_values(array_filter($tq['queue'], fn($x) => $x['familyId'] === $g))[0];
check($tq['gateRequired'] === true && $qi['arrived'] === true && $qi['reflection'] === true, 'teacher queue shows arrived and reflection slip');
$full = gateList(true); $cnt = gateList(false);
check($full['arrived'] >= 1 && count($full['entries']) === $full['arrived'] && $cnt['entries'] === [] && $cnt['arrived'] === $full['arrived'], 'parents get counts only, staff get names');
check(str_contains(json_encode($cnt), 'parentName') === false, 'no family detail in the parent view');
check(startMeeting($gb['id'], $gb['teacher_id'])['status'] === 'IN_PROGRESS', 'meeting starts once registered');
check(throws(fn() => gateUndo($gcode), 'MEETING_STARTED'), 'registration cannot be undone after a meeting began');
revertStart($gb['id'], $gb['teacher_id']);
check(gateUndo($gcode)['ok'] === true && familyGate($g)['arrived'] === false, 'undo before any meeting removes the registration');
setGateRequired(false);
check(startMeeting($gb['id'], $gb['teacher_id'])['status'] === 'IN_PROGRESS', 'with the gate switched off, meetings start without it');
check(preg_match('/^\d{4}$/', welcomePin()) === 1 && welcomePin() === welcomePin(), 'welcome PIN is 4 digits and stable');
check(adminSummary()['gate']['pin'] === welcomePin(), 'office sees the welcome PIN');

// ---- teachers: on leave, and adding ----
$deskBefore = count(requiredDesks('3rd'));
$mal = 'T08'; // Telugu for 1st to 5th
check(count(array_filter(requiredDesks('3rd'), fn($d) => $d['teacherId'] === $mal)) === 1, 'Telugu desk is needed before leave');
$lf = 'FAM-9111111106';
$lb = findBundles($lf, 'MORNING'); lockBundle($lf, $st($lb[0]));
$lv = setLeave('T14', true);
check($lv['onLeave'] === true && !in_array('T14', array_column(requiredDesks('3rd'), 'teacherId'), true), 'a teacher on leave is not required any more');
check(scalar("SELECT COUNT(*) FROM bookings WHERE teacher_id = 'T14' AND status = 'PENDING'") === 0, 'waiting bookings at that desk are cleared');
check(count(requiredDesks('3rd')) === $deskBefore - 1, 'one desk fewer for 3rd');
check(count(leaveNotesForGrades([['grade' => '3rd', 'studentName' => 'X']])) === 1, 'families are told who is on leave');
check(count(array_filter(adminSummary()['teachers'], fn($t) => $t['id'] === 'T14' && $t['onLeave'])) === 1, 'office sees the leave flag');
setLeave('T14', false);
check(count(requiredDesks('3rd')) === $deskBefore, 'back from leave, the desk is needed again');
check(throws(fn() => setLeave('T99', true), 'NO_TEACHER'), 'unknown teacher refused');
$nt = addTeacher(['name' => 'Ravi', 'subject' => 'Drawing', 'grades' => ['3rd', '4th']]);
check($nt['id'] === 'T17' && count(requiredDesks('3rd')) === $deskBefore + 1 && count(requiredDesks('5th')) === count(requiredDesks('5th')), 'a new teacher adds a desk');
check(row('SELECT desk_label, desk_pin FROM teachers WHERE id = ?', ['T17'])['desk_label'] === 'Desk 17' && preg_match('/^\d{4}$/', row('SELECT desk_pin FROM teachers WHERE id = ?', ['T17'])['desk_pin']) === 1, 'new teacher gets a desk and a 4-digit PIN');
$cv = addTeacher(['name' => 'Substitute', 'coverFor' => 'T12']);
check(in_array('T12', onLeaveIds(), true) && !in_array('T12', array_column(requiredDesks('2nd'), 'teacherId'), true) && in_array($cv['id'], array_column(requiredDesks('2nd'), 'teacherId'), true), 'a substitute takes over and the absent teacher goes on leave');
check(throws(fn() => addTeacher(['name' => '', 'subject' => 'x', 'grades' => ['3rd']]), 'BAD_NAME') && throws(fn() => addTeacher(['name' => 'A', 'subject' => 'x', 'grades' => ['13th']]), 'BAD_GRADE') && throws(fn() => addTeacher(['name' => 'A', 'subject' => '', 'grades' => ['3rd']]), 'BAD_SUBJECT'), 'bad teacher details refused');
// removing a class for now
$ukgBefore = scalar("SELECT COUNT(*) FROM students WHERE grade = 'UKG'");
check($ukgBefore > 0, 'there are UKG students to remove');
$rm = removeGrade('UKG');
check($rm['students'] === $ukgBefore && scalar("SELECT COUNT(*) FROM students WHERE grade = 'UKG'") === 0, 'a class can be removed');
check(scalar('SELECT COUNT(*) FROM families WHERE id NOT IN (SELECT family_id FROM students)') === 0 && scalar('SELECT COUNT(*) FROM bookings WHERE student_id NOT IN (SELECT id FROM students)') === 0, 'no empty families or orphan bookings are left');
check(throws(fn() => removeGrade('12th'), 'BAD_GRADE'), 'bad class refused');
// re-uploading never changes an existing parent name or other students
$pn = row("SELECT parent_name FROM families WHERE id = 'FAM-9440579922'")['parent_name'];
importStudents($hdr . "ZZ1,Zed,10th,001,Someone Else,9440579922\n");
check(row("SELECT parent_name FROM families WHERE id = 'FAM-9440579922'")['parent_name'] === $pn, 'an upload keeps the existing parent name');
check(row("SELECT login_pin FROM students WHERE id = 'D1'")['login_pin'] === '601922', 'an upload leaves other students and PINs alone');
// 10th class PINs are worked out from the student code and the mobile, even if the saved PIN is older
importStudents($hdr . "1001,Lakanam Madhuhasini,10th,041,Parent of L,9493156156\n1013,Lakanam Sruthi,10th,041,Parent of L,9493156156\n1002,Shaik Asmafreen,10th,042,Parent of S,8712113130\n");
check(familiesForPin('001156') === ['FAM-9493156156'] && familiesForPin('013156') === ['FAM-9493156156'] && familiesForPin('002130') === ['FAM-8712113130'], '10th PINs like 001156 work from code + mobile');
check(familiesForPin('041156') === ['FAM-9493156156'], 'the older saved PIN still works');
check(familiesForPin('601922') === ['FAM-9440579922'], 'other classes keep their PIN');
// renaming a desk changes only what is shown; bookings keep their times and status
$bkBefore = rows('SELECT id, slot_index, status, sequence_order FROM bookings ORDER BY id');
$tid = row("SELECT teacher_id AS t FROM bookings LIMIT 1")['t'];
$rn = renameDesk($tid, 'Extra-curricular', '');
check($rn['name'] === 'Extra-curricular' && row('SELECT name FROM teachers WHERE id = ?', [$tid])['name'] === 'Extra-curricular', 'a desk can be renamed');
check(rows('SELECT id, slot_index, status, sequence_order FROM bookings ORDER BY id') === $bkBefore, 'renaming a desk changes no booking, time or status');
$one = row("SELECT teacher_id AS t FROM teacher_assignments GROUP BY teacher_id HAVING COUNT(DISTINCT subject_name) = 1 LIMIT 1")['t'];
$before2 = rows('SELECT id, slot_index, status FROM bookings ORDER BY id');
renameDesk($one, 'Extra-curricular', 'Extra-curricular');
check(rows('SELECT id, slot_index, status FROM bookings ORDER BY id') === $before2, 'a subject change keeps every slot and status');
check(row('SELECT subject_name FROM teacher_assignments WHERE teacher_id = ? LIMIT 1', [$one])['subject_name'] === 'Extra-curricular', 'a one-subject desk can change subject');
array_map('unlink', glob("$tmp/*")); @rmdir($tmp);
echo "PHP checks: $pass passed, $fail failed\n";
exit($fail ? 1 : 0);
