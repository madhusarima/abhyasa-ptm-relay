<?php
// Welcome desk: the school's gate. A senior teacher types a child's code; the whole family is marked as arrived.
// Everyone signed in can look at the list; only the welcome desk can add to it or undo.
function ensureGate(): void {
    static $done = false;
    if ($done) return;
    ensureSettings();
    $my = isMysql();
    $tail = $my ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
    $big = $my ? 'BIGINT' : 'INTEGER';
    db()->exec("CREATE TABLE IF NOT EXISTS arrivals (family_id VARCHAR(64) PRIMARY KEY, code VARCHAR(64) NOT NULL, at_ms $big NOT NULL, reflection INT NOT NULL DEFAULT 1)$tail");
    $done = true;
}

function gateRequired(): bool { return (getSetting('gateRequired') ?? '1') !== '0'; }
function setGateRequired(bool $on): void { putSetting('gateRequired', $on ? '1' : '0'); }

function welcomePin(): string {
    $p = getSetting('welcomePin');
    if ($p === null) { $p = (string) random_int(1000, 9999); putSetting('welcomePin', $p); }
    return $p;
}

function hasArrived(string $fid): bool {
    ensureGate();
    return scalar('SELECT COUNT(*) FROM arrivals WHERE family_id = ?', [$fid]) > 0;
}

function gateChildren(string $fid): array {
    return array_map(fn($s) => ['code' => $s['id'], 'name' => $s['name'], 'grade' => $s['grade']],
        rows('SELECT id, student_name AS name, grade FROM students WHERE family_id = ? ORDER BY id', [$fid]));
}

// The student code (e.g. 101). If a 6-digit parent PIN is typed instead, accept it when it points to one family.
function findStudentForGate(string $code): array {
    $s = row('SELECT id, family_id FROM students WHERE UPPER(id) = UPPER(?)', [$code]);
    if ($s) return $s;
    if (preg_match('/^\d{6}$/', $code)) {
        $hits = rows('SELECT id, family_id FROM students WHERE login_pin = ? ORDER BY id', [$code]);
        if (count(array_unique(array_column($hits, 'family_id'))) === 1) return $hits[0];
        if ($hits) throw new AppError(409, 'CODE_NEEDED', 'More than one family has this PIN. Please type the student code number instead (the short number, for example 101).');
    }
    throw new AppError(404, 'UNKNOWN_CODE', "No student has the code $code. Type the student code number (the short number from the student list, for example 101), not the parent PIN.");
}

function gateCheckin(string $code, bool $reflection = true, ?int $now = null): array {
    ensureGate();
    $code = trim($code);
    if ($code === '') throw new AppError(400, 'NO_CODE', 'Type the student code number.');
    $s = findStudentForGate($code);
    $fid = $s['family_id'];
    $fam = row('SELECT parent_name AS parentName FROM families WHERE id = ?', [$fid]);
    $a = row('SELECT at_ms, reflection FROM arrivals WHERE family_id = ?', [$fid]);
    $already = (bool) $a;
    if (!$a) {
        $at = $now ?? nowMs();
        try { q('INSERT INTO arrivals (family_id, code, at_ms, reflection) VALUES (?,?,?,?)', [$fid, $s['id'], $at, $reflection ? 1 : 0]); }
        catch (Throwable $e) { $already = true; }   // two desks typed the same family at once
        $a = row('SELECT at_ms, reflection FROM arrivals WHERE family_id = ?', [$fid]);
    }
    return ['already' => $already, 'parentName' => $fam['parentName'], 'children' => gateChildren($fid),
        'atMs' => (int) $a['at_ms'], 'reflection' => (int) $a['reflection'] === 1];
}

function gateUndo(string $code): array {
    ensureGate();
    $s = findStudentForGate(trim($code));
    if (scalar("SELECT COUNT(*) FROM bookings WHERE family_id = ? AND status <> 'PENDING'", [$s['family_id']]) > 0) {
        throw new AppError(409, 'MEETING_STARTED', 'A meeting has already started for this family, so the registration stays.');
    }
    q('DELETE FROM arrivals WHERE family_id = ?', [$s['family_id']]);
    return ['ok' => true];
}

// $names false: counts only (parents never see other families).
function gateList(bool $names): array {
    ensureGate();
    $bookedFams = scalar('SELECT COUNT(DISTINCT family_id) FROM bookings');
    $out = ['required' => gateRequired(), 'familiesTotal' => scalar('SELECT COUNT(*) FROM families'), 'familiesBooked' => $bookedFams,
        'arrived' => scalar('SELECT COUNT(*) FROM arrivals'),
        'arrivedBooked' => scalar('SELECT COUNT(DISTINCT a.family_id) FROM arrivals a JOIN bookings b ON b.family_id = a.family_id'),
        'serverNowMs' => nowMs(), 'entries' => []];
    if (!$names) return $out;
    $rowsA = rows('SELECT a.family_id AS fid, a.at_ms AS atMs, a.reflection, f.parent_name AS parentName FROM arrivals a JOIN families f ON f.id = a.family_id ORDER BY a.at_ms DESC');
    foreach ($rowsA as $r) {
        $st = rows('SELECT status, COUNT(*) AS n FROM bookings WHERE family_id = ? GROUP BY status', [$r['fid']]);
        $by = []; foreach ($st as $x) $by[$x['status']] = (int) $x['n'];
        $out['entries'][] = ['parentName' => $r['parentName'], 'children' => gateChildren($r['fid']), 'atMs' => (int) $r['atMs'],
            'reflection' => (int) $r['reflection'] === 1, 'booked' => array_sum($by) > 0,
            'met' => ($by['ATTENDED'] ?? 0), 'meetings' => array_sum($by)];
    }
    return $out;
}

function familyGate(string $fid): array {
    ensureGate();
    $a = row('SELECT at_ms, reflection FROM arrivals WHERE family_id = ?', [$fid]);
    return ['required' => gateRequired(), 'arrived' => (bool) $a, 'atMs' => $a ? (int) $a['at_ms'] : null, 'reflection' => $a ? (int) $a['reflection'] === 1 : false];
}
