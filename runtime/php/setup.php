<?php
declare(strict_types=1);

ini_set('display_errors', '0');
umask(0077);
header('Cache-Control: private, no-store, max-age=0');
header('Referrer-Policy: no-referrer');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('X-Robots-Tag: noindex, nofollow');
header('Content-Type: application/json; charset=utf-8');

function result(int $status, array $data): never {
    http_response_code($status);
    echo json_encode($data, JSON_THROW_ON_ERROR);
    exit;
}
function fail(int $status, string $message): never {
    result($status, ['error' => $message]);
}

try {
    $host = strtolower($_SERVER['HTTP_HOST'] ?? '');
    $local = ($_SERVER['REMOTE_ADDR'] ?? '') === '127.0.0.1' &&
        preg_match('/^127\.0\.0\.1(:[0-9]+)?$/D', $host);
    $tls = in_array(strtolower($_SERVER['HTTPS'] ?? ''), ['on', '1'], true);
    if (!$tls && !$local) fail(403, 'Open setup using HTTPS.');
    $origin = ($tls ? 'https://' : 'http://') . $host;
    $private = realpath(dirname(__DIR__, 2) . '/terra-forms-private/' . basename(__DIR__));
    $root = realpath($_SERVER['DOCUMENT_ROOT'] ?? '');
    if (!$private || !$root || str_starts_with("$private/", "$root/") || !is_file("$private/wizard.php")) {
        fail(503, 'Check the private folder beside your website root.');
    }
    require "$private/wizard.php";
} catch (Throwable $e) {
    fail(503, 'Check the private folder, PHP extensions and file permissions.');
}
