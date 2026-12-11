<?php
// Shared helpers: errors, config, database.

class AppError extends Exception {
    public function __construct(public int $status, public string $codeName, string $msg = '', public array $extra = []) {
        parent::__construct($msg !== '' ? $msg : $codeName);
    }
}

function cfg(): array {
    static $c = null;
    if ($c === null) {
        $f = getenv('PTM_CONFIG') ?: __DIR__ . '/config.php';
        if (!is_file($f)) throw new AppError(503, 'NOT_INSTALLED', 'The app is not installed yet. Open /install/ first.');
        $c = require $f;
        if (is_file(__DIR__ . '/event.php')) $c = array_merge($c, require __DIR__ . '/event.php');
    }
    return $c;
}

function nowMs(): int { return (int) round(microtime(true) * 1000); }
function isMysql(): bool { return cfg()['db']['driver'] === 'mysql'; }

function db(): PDO {
    static $pdo = null;
    if ($pdo === null) {
        $d = cfg()['db'];
        if ($d['driver'] === 'sqlite') {
            $pdo = new PDO('sqlite:' . $d['path']);
            $pdo->exec('PRAGMA foreign_keys = ON');
            $pdo->exec('PRAGMA busy_timeout = 5000');
        } else {
            $pdo = new PDO("mysql:host={$d['host']};dbname={$d['name']};charset=utf8mb4", $d['user'], $d['pass']);
            $pdo->setAttribute(PDO::ATTR_EMULATE_PREPARES, false);
        }
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    }
    return $pdo;
}

function q(string $sql, array $p = []): PDOStatement { $s = db()->prepare($sql); $s->execute($p); return $s; }
function rows(string $sql, array $p = []): array { return q($sql, $p)->fetchAll(); }
function row(string $sql, array $p = []): ?array { $r = q($sql, $p)->fetch(); return $r === false ? null : $r; }
function scalar(string $sql, array $p = []): int { $r = q($sql, $p)->fetch(PDO::FETCH_NUM); return $r ? (int) $r[0] : 0; }

// Runs $f inside one transaction; any exception undoes everything.
function tx(callable $f) {
    $d = db();
    if ($d->inTransaction()) return $f();
    $d->beginTransaction();
    try { $r = $f(); $d->commit(); return $r; }
    catch (Throwable $e) { if ($d->inTransaction()) $d->rollBack(); throw $e; }
}

function isUniqueError(Throwable $e): bool {
    if (!($e instanceof PDOException)) return false;
    $m = $e->getMessage();
    return $e->getCode() === '23000' || $e->getCode() === '40001' || str_contains($m, 'UNIQUE constraint') || str_contains($m, 'Duplicate entry') || str_contains($m, 'Deadlock');
}
// MySQL row lock so two taps cannot both pass a check; SQLite already has one writer at a time.
function lockSuffix(): string { return isMysql() ? ' FOR UPDATE' : ''; }
