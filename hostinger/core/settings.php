<?php
// Settings the office can change while the app is running (stored in the database, not in config.php).
function ensureSettings(): void {
    static $done = false;
    if ($done) return;
    $my = isMysql();
    $tail = $my ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
    $id = $my ? 'VARCHAR(64)' : 'TEXT';
    db()->exec("CREATE TABLE IF NOT EXISTS settings (k $id PRIMARY KEY, v VARCHAR(255) NOT NULL)$tail");
    $done = true;
}

// The meeting date: what the office saved, else the date written at install time.
function eventDate(): string {
    ensureSettings();
    $r = row('SELECT v FROM settings WHERE k = ?', ['eventDate']);
    return $r ? $r['v'] : cfg()['eventDate'];
}

function setEventDate($raw): string {
    $d = is_string($raw) ? trim($raw) : '';
    if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $d, $m) || !checkdate((int) $m[2], (int) $m[3], (int) $m[1]) || (int) $m[1] < 2020 || (int) $m[1] > 2100) {
        throw new AppError(400, 'BAD_DATE', 'Choose a real date.');
    }
    ensureSettings();
    tx(function () use ($d) {
        q('DELETE FROM settings WHERE k = ?', ['eventDate']);
        q('INSERT INTO settings (k, v) VALUES (?, ?)', ['eventDate', $d]);
    });
    return $d;
}

function getSetting(string $k): ?string {
    ensureSettings();
    $r = row('SELECT v FROM settings WHERE k = ?', [$k]);
    return $r ? $r['v'] : null;
}
function putSetting(string $k, string $v): void {
    ensureSettings();
    tx(function () use ($k, $v) {
        q('DELETE FROM settings WHERE k = ?', [$k]);
        q('INSERT INTO settings (k, v) VALUES (?, ?)', [$k, $v]);
    });
}
