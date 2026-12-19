<?php
declare(strict_types=1);
require __DIR__ . '/handler.php';

function installer(string $dir): array {
    clearstatcache();
    $path = "$dir/setup.json";
    if (file_exists("$dir/config.php") || is_link("$dir/config.php") || !is_file($path)) {
        fail(410, 'Setup is closed. Existing settings cannot be replaced here.');
    }
    $ticket = json_decode(file_get_contents($path), true, 4, JSON_THROW_ON_ERROR);
    if (($ticket['expires'] ?? 0) <= time()) fail(410, 'Setup expired. Download a fresh ZIP and use a new folder.');
    return $ticket;
}

function checkSettings(array $expected, mixed $input, string $origin, bool $local): array {
    if (!is_array($input) || array_diff_key($input, $expected)) fail(422, 'Unexpected settings.');
    $config = [];
    foreach ($expected as $key => $_) {
        $value = $input[$key] ?? null;
        if (!is_string($value) || strlen($value) > 2048 || preg_match('/[\x00-\x1f\x7f]/', $value) ||
            ($key !== 'CUSTOM_KEY' && trim($value) === '')) fail(422, 'Check the required fields.');
        $config[$key] = $key === 'SMTP_PASS' ? $value : trim($value);
    }
    if (isset($config['SITE_ORIGIN']) && $config['SITE_ORIGIN'] !== $origin) fail(422, 'Check the website address.');
    if (isset($config['SITE_ORIGIN'])) {
        foreach (['SPAM_LIMIT'=>[1,60], 'SPAM_DELAY'=>[0,15]] as $key=>[$min,$max]) {
            if (filter_var($config[$key],FILTER_VALIDATE_INT,['options'=>['min_range'=>$min,'max_range'=>$max]])===false)
                fail(422,'Use a limit of 1–60 submissions and a delay of 0–15 seconds.');
        }
    }
    if (isset($config['TURNSTILE_SITE_KEY'])) {
        if (!extension_loaded('curl')) fail(503, 'Enable PHP cURL for Turnstile.');
        foreach (['TURNSTILE_SITE_KEY','TURNSTILE_SECRET'] as $key) {
            if (!preg_match('/^[A-Za-z0-9_-]{10,256}$/D', $config[$key])) fail(422, 'Check both Turnstile keys.');
        }
    }
    if (isset($config['TERRA_FORM_KEY']) && !preg_match('/^[a-zA-Z0-9_-]{32,256}$/D', $config['TERRA_FORM_KEY'])) {
        fail(422, 'Use 32–256 letters, digits, underscores or dashes for the incoming key.');
    }
    foreach (['CUSTOM_URL', 'DESK_URL'] as $key) {
        if (!isset($config[$key])) continue;
        $url = $config[$key];
        $parts = parse_url($url);
        if (!extension_loaded('curl')) fail(503, 'Enable PHP cURL for forwarding.');
        if (!filter_var($url, FILTER_VALIDATE_URL) || ($parts['scheme'] ?? '') !== 'https' ||
            isset($parts['user']) || isset($parts['pass']) || isset($parts['fragment']) ||
            ($key === 'DESK_URL' && !preg_match('#^/f/[a-f0-9-]{36}$#D', $parts['path'] ?? ''))) {
            fail(422, 'Check the HTTPS destination and form path.');
        }
    }
    if (isset($config['SMTP_HOST'])) {
        $host = $config['SMTP_HOST'];
        if (!filter_var($host, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME) || !str_contains($host, '.') ||
            (!$local && filter_var($host, FILTER_VALIDATE_IP)) || !in_array($config['SMTP_PORT'], ['465','587'], true)) {
            fail(422, 'Enter an SMTP hostname and choose port 465 or 587.');
        }
        foreach (['SMTP_FROM', 'MAIL_TO'] as $key) {
            if (!filter_var($config[$key], FILTER_VALIDATE_EMAIL)) fail(422, 'Check the sender and receiving addresses.');
        }
        try {
            $mail = mailer($config);
            if (!$mail->smtpConnect()) throw new RuntimeException();
            $mail->smtpClose();
        } catch (Throwable $e) {
            fail(422, 'SMTP login failed. Check the host, port, mailbox and password. No email was sent.');
        }
    }
    return $config;
}

function commitSettings(string $dir, array $config): void {
    $temp = "$dir/setup." . bin2hex(random_bytes(16)) . '.php';
    $data = "<?php\nreturn " . var_export($config, true) . ";\n";
    try {
        if (file_put_contents($temp, $data, LOCK_EX) !== strlen($data) ||
            !chmod($temp, 0600) || (fileperms($temp) & 0777) !== 0600) throw new RuntimeException();
        // Publish a complete file only once. A parallel installer cannot replace it.
        installer($dir);
        if (!rename($temp, "$dir/config.php")) throw new RuntimeException();
        unlink("$dir/setup.json");
    } finally {
        if (is_file($temp)) unlink($temp);
    }
}

// Read the one-use ticket under the same lock as its removal. A second setup
// request must see a closed installer even if the first just finished.
$lock = lockFile("$private/setup.lock");
$ticket = installer($private);
$method = $_SERVER['REQUEST_METHOD'];
if ($method === 'GET') {
    $nonce = base64_encode(random_bytes(24));
    header("Content-Security-Policy: default-src 'none'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; script-src 'nonce-$nonce'; style-src 'nonce-$nonce'");
    header('Content-Type: text/html; charset=utf-8');
    require __DIR__ . '/view.php';
    exit;
}
if ($method !== 'POST') fail(405, 'Use the setup page.');
if (($_SERVER['HTTP_ORIGIN'] ?? '') !== $origin ||
    strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0])) !== 'application/json') {
    fail(403, 'Open the installer on this site.');
}
$raw = file_get_contents('php://input', false, null, 0, 16385);
if (strlen($raw) > 16384) fail(413, 'Settings too large.');
$body = json_decode($raw, true, 5);
$code = $body['code'] ?? '';
$action = $body['action'] ?? '';
if (!is_string($code) || !in_array($action, ['unlock','check','finish'], true)) fail(400, 'Invalid request.');

$ratePath = "$private/setup.rate";
$rate = is_file($ratePath) ? json_decode(file_get_contents($ratePath), true) : [];
if (($rate['end'] ?? 0) <= time()) $rate = ['end'=>time()+60, 'count'=>0];
if ($rate['count'] >= 10) fail(429, 'Wait one minute before trying again.');
if (!hash_equals($ticket['digest'], hash('sha256', trim($code)))) {
    $rate['count']++;
    saveState($ratePath, $rate);
    fail(403, 'Check the code in INSTALL-CODE.txt from this download.');
}
if (!extension_loaded('openssl') || !extension_loaded('mbstring')) fail(503, 'Enable PHP OpenSSL and mbstring.');
$defaults = require "$private/config.example.php";
if (isset($defaults['SITE_ORIGIN'])) $defaults['SITE_ORIGIN'] = $origin;
if ($action === 'unlock') {
    $form = json_decode(file_get_contents("$private/form.json"), true, 16, JSON_THROW_ON_ERROR);
    result(200, ['title'=>$form['title'].(isset($form['payment'])?($form['payment']['live']?' · Live payments':' · Test payments'):''), 'fields'=>array_keys($defaults),
        'confirmation'=>isset($defaults['SMTP_USER']) && ($form['emails']['enabled']??false) ? $form['emails']['recipient'] : null,
        'limits'=>array_intersect_key($defaults,array_flip(['SPAM_LIMIT','SPAM_DELAY']))]);
}
$config = checkSettings($defaults, $body['settings'] ?? null, $origin, (bool)$local);
$paymentForm=json_decode(file_get_contents("$private/form.json"),true,32,JSON_THROW_ON_ERROR);
if(isset($paymentForm['payment'])){
    if(!extension_loaded('curl'))fail(503,'Enable PHP cURL for payments.');
    $live=$paymentForm['payment']['live'];
    if(isset($config['STRIPE_SECRET_KEY'])&&(!str_starts_with($config['STRIPE_SECRET_KEY'],$live?'sk_live_':'sk_test_')||
        !str_starts_with($config['STRIPE_WEBHOOK_SECRET'],'whsec_')))fail(422,'Check the Stripe key environment and webhook signing secret.');
}
if ($action === 'finish') commitSettings($private, $config);
result(200, ['ok'=>true]);
