<?php
function b64u(string $s): string { return rtrim(strtr(base64_encode($s), '+/', '-_'), '='); }
function b64d(string $s): string { return (string) base64_decode(strtr($s, '-_', '+/')); }

function signToken(array $payload, int $ttlMs = 129600000): string {
    $body = b64u(json_encode($payload + ['exp' => nowMs() + $ttlMs]));
    return $body . '.' . b64u(hash_hmac('sha256', $body, cfg()['secret'], true));
}

function verifyToken(?string $tok): ?array {
    if (!$tok || substr_count($tok, '.') !== 1) return null;
    [$body, $sig] = explode('.', $tok);
    if (!hash_equals(b64u(hash_hmac('sha256', $body, cfg()['secret'], true)), $sig)) return null;
    $p = json_decode(b64d($body), true);
    return is_array($p) && ($p['exp'] ?? 0) > nowMs() ? $p : null;
}

// Some hosts drop the Authorization header, so the app also sends X-Auth-Token.
function requestToken(): ?string {
    $t = $_SERVER['HTTP_X_AUTH_TOKEN'] ?? '';
    if ($t === '') $t = preg_replace('/^Bearer /', '', $_SERVER['HTTP_AUTHORIZATION'] ?? ($_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? ''));
    return $t !== '' ? $t : null;
}

function requireRole(string ...$roles): array {
    $t = verifyToken(requestToken());
    if (!$t) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in again.');
    if (!in_array($t['role'], $roles, true)) throw new AppError(403, 'FORBIDDEN', 'This page is not for your sign-in.');
    return $t;
}

function clientKey(): string {
    $x = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '';
    return substr(trim(explode(',', $x)[0]) ?: ($_SERVER['REMOTE_ADDR'] ?? 'unknown'), 0, 60);
}

// Only WRONG sign-ins count, so a whole school behind one address is not locked out together.
function checkLoginLimit(int $max): void {
    $since = nowMs() - 300000;
    q('DELETE FROM login_fails WHERE at_ms < ?', [$since]);
    if (scalar('SELECT COUNT(*) FROM login_fails WHERE ip = ? AND at_ms >= ?', [clientKey(), $since]) >= $max) {
        throw new AppError(429, 'TOO_MANY_TRIES', 'Too many wrong tries. Wait a few minutes and try again.');
    }
}
function recordLoginFail(): void { q('INSERT INTO login_fails (ip, at_ms) VALUES (?, ?)', [clientKey(), nowMs()]); }
