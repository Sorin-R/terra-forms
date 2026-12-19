<?php
declare(strict_types=1);

use PHPMailer\PHPMailer\PHPMailer;

function mailer(array $config, ?string $customer = null): PHPMailer {
    require_once __DIR__ . '/phpmailer/Exception.php';
    require_once __DIR__ . '/phpmailer/SMTP.php';
    require_once __DIR__ . '/phpmailer/PHPMailer.php';
    $m = new PHPMailer(true);
    $m->isSMTP();
    $m->CharSet = 'UTF-8';
    $m->Host = setting($config, 'SMTP_HOST');
    if (!preg_match('/^[a-z0-9.-]+$/iD', $m->Host)) fail(503, 'Check the SMTP host.');
    $m->Port = filter_var(setting($config, 'SMTP_PORT'), FILTER_VALIDATE_INT, ['options'=>['min_range'=>1,'max_range'=>65535]]);
    if (!$m->Port) fail(503, 'Check the SMTP port.');
    $m->SMTPSecure = $m->Port === 465 ? PHPMailer::ENCRYPTION_SMTPS : PHPMailer::ENCRYPTION_STARTTLS;
    $m->Timeout = 12;
    $m->SMTPAuth = true;
    $m->Username = setting($config, 'SMTP_USER');
    $m->Password = setting($config, 'SMTP_PASS');
    $m->setFrom(setting($config, 'SMTP_FROM'));
    $m->addAddress($customer ?? setting($config, 'MAIL_TO'));
    return $m;
}

function forward(array $config, bool $desk, string $json): void {
    $url = setting($config, $desk ? 'DESK_URL' : 'CUSTOM_URL');
    $key = $desk ? setting($config, 'DESK_KEY') : ($config['CUSTOM_KEY'] ?? '');
    $parts = parse_url($url);
    if (($parts['scheme'] ?? '') !== 'https' || !isset($parts['host']) || isset($parts['user']) ||
        isset($parts['pass']) || isset($parts['fragment']) || strpbrk($url . $key, "\r\n") !== false ||
        ($desk && !preg_match('#^/f/[0-9a-f-]{36}$#D', $parts['path'] ?? ''))) {
        fail(503, 'Check the private delivery settings.');
    }
    $headers = ['Content-Type: application/json'];
    if ($key !== '') $headers[] = 'Authorization: Bearer ' . $key;
    $curl = curl_init($url);
    $response = '';
    curl_setopt_array($curl, [
        CURLOPT_POST => true, CURLOPT_POSTFIELDS => $json, CURLOPT_HTTPHEADER => $headers,
        CURLOPT_FOLLOWLOCATION => false, CURLOPT_CONNECTTIMEOUT => 6, CURLOPT_TIMEOUT => 15,
        CURLOPT_SSL_VERIFYPEER => true, CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_WRITEFUNCTION => static function ($handle, string $chunk) use (&$response, $desk): int {
            if ($desk) $response .= $chunk;
            return strlen($response) > 65536 ? 0 : strlen($chunk);
        },
    ]);
    $ok = curl_exec($curl);
    $status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    if (!$ok || $status < 200 || $status >= 300 || ($desk && (json_decode($response)->received ?? false) !== true)) {
        throw new RuntimeException('Forwarding failed');
    }
}
