<?php
declare(strict_types=1);
ini_set('display_errors','0');
header('Cache-Control: no-store');
header('Content-Type: text/html; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'none'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'");
try {
    $private = dirname(__DIR__,2).'/terra-forms-private/'.basename(__DIR__);
    $path = "$private/versions.json";
    if (is_file($path)) {
        $current = json_decode(file_get_contents($path),true,8,JSON_THROW_ON_ERROR)['current'];
        echo json_decode($current,true,32,JSON_THROW_ON_ERROR)['html'];
    } else readfile("$private/page.html");
} catch (Throwable $e) { http_response_code(503); }
