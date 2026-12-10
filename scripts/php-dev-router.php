<?php
// For local testing only: php -S 127.0.0.1:8080 -t hostinger scripts/php-dev-router.php
// (the live server uses .htaccess for the same job)
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$root = __DIR__ . '/../hostinger';
if (preg_match('#^/core(/|$)#', $path)) { http_response_code(403); exit; }
if (preg_match('#^/api(/|$)#', $path)) { require "$root/api/index.php"; return true; }
if ($path !== '/' && is_file($root . $path)) return false;
if (is_dir($root . $path) && is_file("$root$path/index.php")) return false;
readfile("$root/index.html");
