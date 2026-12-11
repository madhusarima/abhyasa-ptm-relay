<?php
// If a file named pending-import.csv is placed in this folder (it is closed to the web), the next request imports it
// once with the normal student import, writes only counts to import-result.txt, and deletes the file.
function autoImportPending(): void {
    $dir = __DIR__;
    $f = "$dir/pending-import.csv";
    if (!is_file($f)) return;
    $run = "$dir/pending-import.running";
    if (!@rename($f, $run)) return;   // another request took it
    try {
        $r = importStudents((string) file_get_contents($run));
        $msg = date('c') . " imported {$r['imported']}, families {$r['families']}, errors " . count($r['errors']) . "\n";
        foreach (array_slice($r['errors'], 0, 20) as $e) $msg .= " line {$e['line']}: {$e['reason']}\n";
    } catch (Throwable $e) {
        $msg = date('c') . ' failed: ' . $e->getMessage() . "\n";
    }
    @unlink($run);
    @file_put_contents("$dir/import-result.txt", $msg, FILE_APPEND);
}
