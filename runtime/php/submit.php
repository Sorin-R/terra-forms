<?php
declare(strict_types=1);
ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function respond(int $status, array $data): never {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function fail(int $status, string $message): never {
    respond($status, ['error' => $message]);
}

try {
    $private = dirname(__DIR__, 2) . '/terra-forms-private/' . basename(__DIR__);
    if (!is_file("$private/config.php") || !is_file("$private/handler.php")) {
        fail(503, 'The form owner needs to complete the private server settings.');
    }
    $config = require "$private/config.php";
    $form = json_decode(file_get_contents("$private/form.json"), true, 16, JSON_THROW_ON_ERROR);
    if (is_file("$private/versions.json")) {
        $payload = json_decode(file_get_contents("$private/versions.json"),true,8,JSON_THROW_ON_ERROR)['current'];
        $version = json_decode($payload,true,32,JSON_THROW_ON_ERROR);
        $form = $version['project']['form'];
        $schema = json_decode($payload,false,32,JSON_THROW_ON_ERROR)->schema;
    }
    require "$private/handler.php";
    receive($private, $config, $form, $schema??null);
} catch (Throwable $e) {
    // Do not echo server paths, submitted values, provider errors or credentials.
    fail(503, 'The form owner needs to check the server settings.');
}
