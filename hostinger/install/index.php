<?php
// One-time setup page. Fill the form once; it saves the settings and builds the database tables.
// After it works, delete this install folder from the server.
$core = __DIR__ . '/../core';
$lock = $core . '/installed.lock';
$error = '';
$done = false;
function h($s) { return htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8'); }

if (is_file($lock)) {
    $error = 'This app is already installed. Delete the install folder from the server.';
} elseif ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $host = trim($_POST['host'] ?? 'localhost');
    $name = trim($_POST['name'] ?? '');
    $user = trim($_POST['user'] ?? '');
    $pass = (string) ($_POST['pass'] ?? '');
    $pin = trim($_POST['pin'] ?? '');
    if ($name === '' || $user === '') $error = 'Database name and user are needed.';
    elseif (!preg_match('/^\d{6,10}$/', $pin)) $error = 'The office PIN must be 6 to 10 digits.';
    else {
        try {
            new PDO("mysql:host=$host;dbname=$name;charset=utf8mb4", $user, $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        } catch (Throwable $e) {
            $error = 'Could not connect to the database. Check the name, user and password. (' . $e->getMessage() . ')';
        }
    }
    if ($error === '') {
        $config = [
            'db' => ['driver' => 'mysql', 'host' => $host, 'name' => $name, 'user' => $user, 'pass' => $pass],
            'secret' => bin2hex(random_bytes(32)),
            'adminPin' => $pin,
            'eventDate' => '2026-12-12',
            'durationSec' => 300,
            'changeoverSec' => 60,
        ];
        if (@file_put_contents($core . '/config.php', "<?php\nreturn " . var_export($config, true) . ";\n") === false) {
            $error = 'Could not save the settings. Make sure the core folder can be written to.';
        } else {
            @chmod($core . '/config.php', 0600);
            try {
                require_once $core . '/bootstrap.php';
                require_once $core . '/domain.php';
                require_once $core . '/schema.php';
                ensureSchema();
                file_put_contents($lock, date('c'));
                $done = true;
            } catch (Throwable $e) {
                @unlink($core . '/config.php');
                $error = 'The database tables could not be created: ' . $e->getMessage();
            }
        }
    }
}
?><!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Install PTM app</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;background:#f1f3f6;color:#12141c;margin:0;padding:24px}
main{max-width:34rem;margin:0 auto;background:#fff;border:2px solid #12141c;padding:24px}
h1{font-size:1.5rem;margin:0 0 8px} label{display:block;margin-top:16px;font-weight:600}
input{width:100%;box-sizing:border-box;min-height:48px;border:2px solid #12141c;padding:0 12px;font:inherit;margin-top:4px}
button{margin-top:24px;min-height:52px;width:100%;border:0;background:#2147d6;color:#fff;font:700 1rem system-ui;cursor:pointer}
.err{background:#fde8e8;border:2px solid #b3261e;padding:12px;margin-top:16px}.ok{background:#e6f4ea;border:2px solid #1e7e34;padding:12px;margin-top:16px}
small{color:#555}
</style></head><body><main>
<h1>Install the PTM app</h1>
<?php if ($done): ?>
  <div class="ok"><strong>Done.</strong> The database is ready and the 16 teachers are loaded.</div>
  <p><strong>Next:</strong> delete the <code>install</code> folder from the server, then <a href="/">open the app</a> and sign in as Office with your PIN.</p>
<?php else: ?>
  <p>Type the MySQL details you made in hPanel. Nothing here is sent anywhere else.</p>
  <?php if ($error): ?><div class="err"><?= h($error) ?></div><?php endif; ?>
  <?php if (!is_file($lock)): ?>
  <form method="post" autocomplete="off">
    <label>Database host <input name="host" value="<?= h($_POST['host'] ?? 'localhost') ?>"></label>
    <label>Database name <input name="name" value="<?= h($_POST['name'] ?? '') ?>" required></label>
    <label>Database user <input name="user" value="<?= h($_POST['user'] ?? '') ?>" required></label>
    <label>Database password <input name="pass" type="password"></label>
    <label>Office PIN <small>(6 to 10 digits; you will use it to open the Office page)</small>
      <input name="pin" inputmode="numeric" pattern="[0-9]{6,10}" maxlength="10" required></label>
    <button>Install</button>
  </form>
  <?php endif; ?>
<?php endif; ?>
</main></body></html>
