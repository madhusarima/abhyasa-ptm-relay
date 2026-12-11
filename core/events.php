<?php
// A small public notice board: "times just opened up". It holds desk and time only, never a family or child.
function ensureEvents(): void {
    static $done = false;
    if ($done) return;
    $my = isMysql();
    $auto = $my ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
    $tail = $my ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
    $big = $my ? 'BIGINT' : 'INTEGER';
    db()->exec("CREATE TABLE IF NOT EXISTS events (id $auto, kind VARCHAR(32) NOT NULL, at_ms $big NOT NULL, family_id VARCHAR(64) NOT NULL, payload TEXT NOT NULL)$tail");
    $done = true;
}

// $freed: rows with teacherId and slotIndex that are free again. Slots someone already retook are left out.
function recordFreed(string $kind, string $fid, array $freed): void {
    ensureEvents();
    $out = [];
    foreach ($freed as $f) {
        if (scalar('SELECT COUNT(*) FROM bookings WHERE teacher_id = ? AND slot_index = ?', [$f['teacherId'], $f['slotIndex']]) > 0) continue;
        $t = row('SELECT name, desk_label FROM teachers WHERE id = ?', [$f['teacherId']]);
        if (!$t) continue;
        $out[] = ['teacherId' => $f['teacherId'], 'teacherName' => $t['name'], 'deskLabel' => $t['desk_label'],
            'slotIndex' => (int) $f['slotIndex'], 'slotTime' => slotTime((int) $f['slotIndex']), 'session' => windowOfSlot((int) $f['slotIndex'])];
    }
    if (!$out) return;
    usort($out, fn($a, $b) => $a['slotIndex'] <=> $b['slotIndex']);
    q('DELETE FROM events WHERE at_ms < ?', [nowMs() - 86400000]);
    q('INSERT INTO events (kind, at_ms, family_id, payload) VALUES (?,?,?,?)', [$kind, nowMs(), $fid, json_encode($out)]);
}

// Newest first only when since is null (just the latest id, so a fresh page never replays old news).
function eventsSince(?int $since, ?string $myFamily): array {
    ensureEvents();
    $latest = scalar('SELECT COALESCE(MAX(id), 0) FROM events');
    if ($since === null) return ['latest' => $latest, 'events' => []];
    $list = [];
    foreach (rows('SELECT id, kind, at_ms, family_id, payload FROM events WHERE id > ? ORDER BY id LIMIT 20', [$since]) as $r) {
        $freed = json_decode($r['payload'], true) ?: [];
        $list[] = ['id' => (int) $r['id'], 'kind' => $r['kind'], 'atMs' => (int) $r['at_ms'], 'mine' => $myFamily !== null && $r['family_id'] === $myFamily, 'freed' => $freed];
    }
    return ['latest' => $latest, 'events' => $list];
}

// "teacher|slot" for times freed in the last 30 minutes: plans that use them are shown first.
function recentFreedKeys(): array {
    ensureEvents();
    $keys = [];
    foreach (rows('SELECT payload FROM events WHERE at_ms >= ?', [nowMs() - 1800000]) as $r) {
        foreach (json_decode($r['payload'], true) ?: [] as $f) $keys[$f['teacherId'] . '|' . $f['slotIndex']] = true;
    }
    return $keys;
}

function cancelPlan(string $fid): array {
    $released = [];
    tx(function () use ($fid, &$released) {
        if (scalar("SELECT COUNT(*) FROM bookings WHERE family_id = ? AND status <> 'PENDING'", [$fid]) > 0) {
            throw new AppError(409, 'BOOKING_LOCKED', 'Your meetings have already started, so the plan cannot be cancelled.');
        }
        $released = rows('SELECT teacher_id AS teacherId, slot_index AS slotIndex FROM bookings WHERE family_id = ?', [$fid]);
        if (!$released) throw new AppError(404, 'NO_PLAN', 'You have no plan to cancel.');
        q('DELETE FROM bookings WHERE family_id = ?', [$fid]);
    });
    recordFreed('cancel', $fid, $released);
    return ['cancelled' => count($released)];
}
