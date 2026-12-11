<?php
// One front door for every /api/... request.
require_once __DIR__ . '/../core/bootstrap.php';
require_once __DIR__ . '/../core/domain.php';
require_once __DIR__ . '/../core/schema.php';
require_once __DIR__ . '/../core/auth.php';
require_once __DIR__ . '/../core/bundles.php';
require_once __DIR__ . '/../core/relay.php';
require_once __DIR__ . '/../core/views.php';
require_once __DIR__ . '/../core/import.php';
require_once __DIR__ . '/../core/events.php';
require_once __DIR__ . '/../core/settings.php';
require_once __DIR__ . '/../core/gate.php';
require_once __DIR__ . '/../core/staff.php';
require_once __DIR__ . '/../core/autoimport.php';

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
header('X-Frame-Options: DENY');
header('Cache-Control: no-store');

function send($data, int $status = 200): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION);
    exit;
}
function body(): array {
    $raw = file_get_contents('php://input');
    $j = json_decode($raw ?: '{}', true);
    return is_array($j) ? $j : [];
}
function safeEq($a, $b): bool { return hash_equals((string) $a, (string) $b); }

try {
    $method = $_SERVER['REQUEST_METHOD'];
    $path = '/' . trim(preg_replace('#^.*?/api#', '', parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?? ''), '/');
    $c = cfg();
    $dur = (int) ($c['durationSec'] ?? 300);
    autoImportPending();
    ensureSettings();   // create it here, never inside a transaction (MySQL commits on CREATE)

    if ($method === 'GET' && $path === '/health') { scalar('SELECT 1'); send(['ok' => true]); }
    if ($method === 'GET' && $path === '/config') {
        send(['eventDate' => eventDate(), 'durationSec' => $dur, 'slotMinutes' => 6,
            'windows' => ['MORNING' => '09:00 AM to 12:00 PM', 'AFTERNOON' => '01:00 PM to 03:00 PM'], 'serverNowMs' => nowMs()]);
    }
    if ($method === 'GET' && $path === '/teachers/public') {
        send(['teachers' => array_values(array_filter(rows('SELECT id, name, desk_label AS deskLabel FROM teachers ORDER BY id'), fn($t) => !in_array($t['id'], onLeaveIds(), true)))]);
    }

    // ---- sign in ----
    if ($method === 'POST' && $path === '/auth/parent-login') {
        checkLoginLimit(30);
        $b = body();
        $pin = trim((string) ($b['pin'] ?? ''));
        try {
            if (!preg_match('/^\d{6}$/', $pin)) throw new AppError(401, 'INVALID_PIN', 'The PIN is 6 digits.');
            $fams = familiesForPin($pin);
            if (count($fams) > 1) {
                $mobile = normalizeMobile($b['mobileNumber'] ?? '');
                if ($mobile === '') throw new AppError(409, 'PIN_COLLISION_REQUIRE_MOBILE', 'Please also enter your 10-digit mobile number.');
                $fams = array_values(array_filter($fams, fn($f) => $f === 'FAM-' . $mobile));
            }
            if (count($fams) !== 1) throw new AppError(401, 'INVALID_PIN', 'That PIN does not match any child. Check it and try again.');
        } catch (AppError $e) { if ($e->status === 401) recordLoginFail(); throw $e; }
        send(['token' => signToken(['role' => 'parent', 'familyId' => $fams[0]]), 'family' => familyOverview($fams[0]), 'serverNowMs' => nowMs()]);
    }
    if ($method === 'POST' && $path === '/auth/teacher-login') {
        checkLoginLimit(10);
        $b = body();
        $t = row('SELECT id, name, desk_label AS deskLabel, desk_pin FROM teachers WHERE id = ?', [(string) ($b['teacherId'] ?? '')]);
        if (!$t || !safeEq($t['desk_pin'], $b['deskPin'] ?? '')) { recordLoginFail(); throw new AppError(401, 'INVALID_PIN', 'Wrong desk PIN.'); }
        send(['token' => signToken(['role' => 'teacher', 'teacherId' => $t['id']]), 'teacher' => ['id' => $t['id'], 'name' => $t['name'], 'deskLabel' => $t['deskLabel']]]);
    }
    if ($method === 'POST' && $path === '/auth/admin-login') {
        checkLoginLimit(10);
        if (!safeEq($c['adminPin'], body()['adminPin'] ?? '')) { recordLoginFail(); throw new AppError(401, 'INVALID_PIN', 'Wrong admin PIN.'); }
        send(['token' => signToken(['role' => 'admin'], 43200000)]);
    }

    if ($method === 'POST' && $path === '/auth/welcome-login') {
        checkLoginLimit(10);
        ensureGate();
        if (!safeEq(welcomePin(), body()['pin'] ?? '')) { recordLoginFail(); throw new AppError(401, 'INVALID_PIN', 'Wrong welcome desk PIN.'); }
        send(['token' => signToken(['role' => 'welcome'], 43200000)]);
    }

    // ---- parent ----
    if ($method === 'GET' && $path === '/family/overview') { $a = requireRole('parent'); send(familyOverview($a['familyId']) + ['serverNowMs' => nowMs()]); }
    if ($method === 'GET' && $path === '/family/pass') { $a = requireRole('parent'); send(familyPass($a['familyId'])); }
    if ($method === 'GET' && $path === '/bookings/bundles') {
        $a = requireRole('parent');
        $w = strtoupper((string) ($_GET['window'] ?? ''));
        if (!windowRange($w)) throw new AppError(400, 'BAD_WINDOW', 'Choose MORNING or AFTERNOON.');
        send(['bundles' => findBundles($a['familyId'], $w), 'serverNowMs' => nowMs()]);
    }
    if ($method === 'POST' && $path === '/bookings/lock') {
        $a = requireRole('parent');
        send(['bookings' => lockBundle($a['familyId'], body()['steps'] ?? null), 'serverNowMs' => nowMs()], 201);
    }

    if ($method === 'POST' && $path === '/bookings/cancel') {
        $a = requireRole('parent');
        send(cancelPlan($a['familyId']) + ['serverNowMs' => nowMs()]);
    }

    // ---- notice board: every signed-in screen asks this every few seconds ----
    if ($method === 'GET' && $path === '/events') {
        $a = requireRole('parent', 'teacher', 'admin', 'welcome');
        $since = isset($_GET['since']) && ctype_digit((string) $_GET['since']) ? (int) $_GET['since'] : null;
        send(eventsSince($since, $a['role'] === 'parent' ? $a['familyId'] : null) + ['serverNowMs' => nowMs()]);
    }

    // ---- welcome desk: everyone signed in may look; only the welcome desk may register ----
    if ($method === 'GET' && $path === '/gate/list') {
        $a = requireRole('parent', 'teacher', 'admin', 'welcome');
        send(gateList($a['role'] !== 'parent'));
    }
    if ($method === 'POST' && $path === '/gate/checkin') {
        requireRole('welcome');
        $b = body();
        send(gateCheckin((string) ($b['code'] ?? ''), ($b['reflection'] ?? true) !== false), 201);
    }
    if ($method === 'POST' && $path === '/gate/undo') {
        requireRole('welcome');
        send(gateUndo((string) (body()['code'] ?? '')));
    }

    // ---- teacher ----
    if ($method === 'GET' && $path === '/teacher/queue') { $a = requireRole('teacher'); send(teacherQueue($a['teacherId'])); }
    if ($method === 'POST' && $path === '/teacher/pause') {
        $a = requireRole('teacher');
        $p = !empty(body()['isPaused']) ? 1 : 0;
        q('UPDATE teachers SET is_paused = ? WHERE id = ?', [$p, $a['teacherId']]);
        send(['isPaused' => $p === 1]);
    }
    if ($method === 'POST' && preg_match('#^/relay/([A-Za-z0-9-]+)/(start|complete|skip|requeue|revert)$#', $path, $m)) {
        $a = requireRole('teacher');
        $fn = ['start' => 'startMeeting', 'complete' => 'completeMeeting', 'skip' => 'skipMeeting', 'requeue' => 'requeueMeeting', 'revert' => 'revertStart'][$m[2]];
        send(['booking' => $fn($m[1], $a['teacherId']), 'serverNowMs' => nowMs()]);
    }

    // ---- admin ----
    if ($method === 'GET' && $path === '/admin/matrix') { requireRole('admin'); send(adminSummary()); }
    if ($method === 'POST' && $path === '/admin/import-students') {
        requireRole('admin');
        $raw = file_get_contents('php://input');
        if ($raw === false || $raw === '') throw new AppError(400, 'BAD_FILE', 'Send the roster as a CSV file.');
        send(importStudents($raw));
    }
    if ($method === 'POST' && $path === '/admin/event-date') {
        requireRole('admin');
        send(['eventDate' => setEventDate(body()['eventDate'] ?? null)]);
    }
    if ($method === 'POST' && $path === '/admin/teacher-leave') {
        requireRole('admin');
        $b = body();
        send(setLeave((string) ($b['teacherId'] ?? ''), !empty($b['onLeave'])));
    }
    if ($method === 'POST' && $path === '/admin/teacher-rename') {
        requireRole('admin');
        $b = body();
        send(renameDesk((string) ($b['teacherId'] ?? ''), (string) ($b['name'] ?? ''), (string) ($b['subject'] ?? '')));
    }
    if ($method === 'POST' && $path === '/admin/teachers') {
        requireRole('admin');
        send(addTeacher(body()), 201);
    }
    if ($method === 'POST' && $path === '/admin/remove-grade') {
        requireRole('admin');
        send(removeGrade((string) (body()['grade'] ?? '')));
    }
    if ($method === 'POST' && $path === '/admin/gate-setting') {
        requireRole('admin');
        setGateRequired(!empty(body()['required']));
        send(['required' => gateRequired()]);
    }
    if ($method === 'POST' && $path === '/admin/reset') {
        requireRole('admin');
        $b = body();
        if (($b['confirm'] ?? '') !== 'RESET') throw new AppError(400, 'CONFIRM_NEEDED', 'Type RESET to confirm.');
        ensureEvents(); ensureGate();
        tx(function () use ($b) {
            q('DELETE FROM bookings');
            q('DELETE FROM events');
            q('DELETE FROM arrivals');
            if (($b['scope'] ?? '') === 'all') { q('DELETE FROM students'); q('DELETE FROM families'); }
        });
        send(['ok' => true]);
    }
    if ($method === 'GET' && $path === '/admin/export-csv') {
        requireRole('admin');
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="Abhyasa_Vidyalayam_PTM_' . eventDate() . '_Attendance.csv"');
        echo attendanceCsv();
        exit;
    }
    throw new AppError(404, 'NOT_FOUND', 'Not found.');
} catch (AppError $e) {
    send(['code' => $e->codeName, 'message' => $e->getMessage()] + $e->extra, $e->status);
} catch (Throwable $e) {
    error_log('PTM error: ' . $e->getMessage());
    send(['code' => 'SERVER_ERROR', 'message' => 'Something went wrong on the server.'], 500);
}
