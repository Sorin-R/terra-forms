<?php
declare(strict_types=1);
require __DIR__ . '/validation.php';
require_once __DIR__ . '/access.php';
require_once __DIR__ . '/manager.php';
require __DIR__ . '/delivery.php';
require __DIR__ . '/spam.php';
require __DIR__ . '/templates.php';

function setting(array $config, string $name): string {
    $value = $config[$name] ?? null;
    if (!is_string($value) || trim($value) === '') fail(503, 'Complete the private server settings.');
    return $value;
}

// Shared-hosting PHP processes do not share memory. Use bounded lock buckets and
// atomic writes so a retry can skip a destination that already confirmed delivery.
function lockFile(string $path) {
    $stream = fopen($path, 'c+');
    if (!$stream || !flock($stream, LOCK_EX)) throw new RuntimeException('Lock unavailable');
    return $stream;
}

function saveState(string $path, array $data): void {
    if(str_starts_with(basename($path),'order-')){savePrivate($path,$data);return;}
    $text = json_encode($data, JSON_THROW_ON_ERROR);
    if (file_put_contents("$path.tmp", $text) !== strlen($text) || !rename("$path.tmp", $path)) {
        throw new RuntimeException('Cannot save delivery progress');
    }
}

function limitRequests(string $dir, string $bucket='rate', int $maximum=60): void {
    $lock = lockFile("$dir/$bucket.lock");
    $path = "$dir/$bucket.json";
    $rate = is_file($path) ? json_decode(file_get_contents($path), true, 8, JSON_THROW_ON_ERROR) : [];
    $minute = intdiv(time(), 60);
    $count = ($rate['minute'] ?? 0) === $minute ? $rate['count'] + 1 : 1;
    if ($count > $maximum) fail(429, 'Please wait and try again.');
    saveState($path, compact('minute','count'));
    fclose($lock);
}

function receive(string $private, array $config, array $form, ?object $schema=null): never {
    $method = $_SERVER['REQUEST_METHOD'];
    $web = $form['access'] === 'web';
    if(isset($form['payment'])){
        require_once __DIR__.'/payments.php';
        if(isset($_GET['payment'])) paymentCallback($private,$config,$form['payment']);
    }
    if ($web) {
        $form['security']['limit'] = (int)setting($config,'SPAM_LIMIT');
        $form['security']['delay'] = (int)setting($config,'SPAM_DELAY');
        if ($form['security']['limit']<1 || $form['security']['limit']>60 ||
            $form['security']['delay']<0 || $form['security']['delay']>15) fail(503,'Check the spam protection settings.');
        $site = setting($config, 'SITE_ORIGIN');
        $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
        if (!$origin || !in_array($origin, [$site, $form['origin']], true)) fail(403, 'Check the website origin.');
        header('Vary: Origin');
        header('Access-Control-Allow-Origin: ' . $origin);
        if ($method === 'OPTIONS') {
            header('Access-Control-Allow-Methods: POST');
            header('Access-Control-Allow-Headers: Content-Type');
            http_response_code(204);
            exit;
        }
    } else {
        $key = setting($config, 'TERRA_FORM_KEY');
        if (!preg_match('/^[A-Za-z0-9_-]{32,256}$/D', $key)) fail(503, 'Configure the private API key.');
        $auth = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
        if (!hash_equals('Bearer ' . $key, $auth)) fail(401, 'Private form key required.');
        if ($method === 'GET') {
            if ($schema) echo json_encode($schema, JSON_THROW_ON_ERROR); else readfile("$private/schema.json");
            exit;
        }
    }
    if ($method !== 'POST') fail(405, 'Use POST.');
    if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0])) !== 'application/json') fail(415, 'Use JSON.');
    $dir = "$private/state";
    umask(0077);
    if (!is_dir($dir) && !mkdir($dir, 0700) && !is_dir($dir)) fail(503, 'Check private folder permissions.');
    if ($web && isset($_GET['start'])) startForm($form['security'], $config, $dir);
    limitRequests($dir);
    $raw = file_get_contents('php://input', false, null, 0, 1500001);
    if (strlen($raw) > 1500000) fail(413, 'Request too large.');
    $body = json_decode($raw, false, 16);
    if (!$body instanceof stdClass) fail(400, 'Expected a JSON object.');
    if ($web) {
        if (($body->website_check ?? '') !== '') fail(422, 'Check your answers.');
        $proof = $body->proof ?? null;
        $token = $body->turnstile ?? null;
        unset($body->website_check,$body->proof,$body->turnstile);
    }
    if(isset($form['payment'])){
        $provider=$body->provider??'';
        unset($body->provider);
    }
    $id = $body->submissionId ?? null;
    $answers = $body->answers ?? null;
    if (count((array)$body) !== 2 || !$answers instanceof stdClass || !is_string($id) ||
        !preg_match('/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iD', $id)) fail(422, 'Check the submission ID and answers.');
    [$details, $upload, $values,$estimate,$breakdown] = validateAnswers($form, $answers);
    if ($web) {
        checkProof($form['security'],$dir,$proof);
        checkContent($form,$answers);
        if ($form['security']['turnstile']) checkTurnstile($config,$token);
    }
    if(isset($form['payment'])) {
        reserveSubmission($dir,$form['security'],$config,$id,$answers);
        checkout($dir,$config,$form,$body,$provider,$estimate);
    }
    $hash = hash('sha256', json_encode([$answers,$form['quote']??null], JSON_THROW_ON_ERROR));
    $path = "$dir/receipts-" . substr(hash('sha256', $id), 0, 1);
    $lock = lockFile("$path.lock");
    $records = is_file($path) ? json_decode(file_get_contents($path), true, 8, JSON_THROW_ON_ERROR) : [];
    $records = array_filter($records, fn($r) => $r['expires'] > time());
    if ($web && !isset($records[$id])) reserveSubmission($dir,$form['security'],$config,$id,$answers);
    $records[$id] ??= ['hash'=>$hash, 'expires'=>time()+3600, 'forwarded'=>false, 'sent'=>false];
    $record = &$records[$id];
    if ($record['hash'] !== $hash) fail(409, 'Submission ID already used for different answers.');
    $result=deliverOrder($form,$config,$dir,$body,$path,$records,[$details,$upload,$values,$estimate,$breakdown]);
    fclose($lock);
    respond(200,$result);
}

function deliverOrder(array $form,array $config,string $dir,object $body,string $path,array &$records,array $validated,string $paid=''): array {
    [$details,$upload,$values,$estimate,$breakdown]=$validated;
    $id=$body->submissionId;
    $record=&$records[$id];
    $mail = in_array($form['delivery'], ['email', 'both'], true) ? mailer($config) : null;
    if ($mail) {
        applyTemplate($mail,messageParts($form,'owner',$values,$details,$id,$estimate));
        if($paid!=='') $mail->Subject='['.$paid.'] '.$mail->Subject;
        $reply = ($form['emails']['enabled']??false) ? $form['emails']['recipient'] : 'email';
        if (isset($values[$reply])) $mail->addReplyTo($values[$reply]);
        if ($upload) $mail->addStringAttachment($upload[0], $upload[1], 'base64', $upload[2]);
    }
    try {
        if ($form['delivery'] !== 'email' && !$record['forwarded']) {
            if ($estimate!==null && ($form['quote']['forward']??false)) $body->answers->estimated_total=$estimate;
            forward($config, $form['delivery'] !== 'custom', json_encode($body, JSON_THROW_ON_ERROR));
            $record['forwarded'] = true;
            saveState($path, $records);
        }
        if ($mail && !$record['sent']) {
            $mail->send();
            $record['sent'] = true;
            saveState($path, $records);
        }
    } catch (Throwable $e) {
        recordDelivery($form,$id,$record,$details);
        if($paid!=='')throw $e;
        fail(502, 'Delivery could not be confirmed. Retry with the same answers.');
    }
    $result = ['received'=>true];
    if($estimate!==null)$result['estimate']=$estimate;
    if ($estimate!==null && isset($form['quote']['pdf'])) {
        $pdf=$form['quote']['pdf'];
        $result['document']=$breakdown+[
            'title'=>$form['title'],'reference'=>strtoupper(substr($id,0,8)),
            'issued'=>gmdate('Y-m-d',$record['expires']-3600),'total'=>$estimate,
            'customer'=>mb_substr($values[$pdf['customer']]??'',0,100,'UTF-8'),
            'brand'=>$pdf['brand'],'contact'=>$pdf['contact'],'accent'=>$pdf['accent'],
            'days'=>$pdf['days'],'note'=>$pdf['note'],'discountRate'=>$form['quote']['discount'],'taxRate'=>$form['quote']['tax']
        ];
    }
    if ($mail && ($form['emails']['enabled']??false)) {
        if (!isset($record['confirmation'])) {
            // Reserve first so an ambiguous SMTP result is never retried automatically.
            $record['confirmation'] = 'unavailable';
            try {
                saveState($path, $records);
                $record['confirmation'] = sendConfirmation($form,$config,$dir,$values,$id,$estimate);
                saveState($path, $records);
            } catch (Throwable $e) {
                // The business already has the enquiry.
            }
        }
        $result['confirmation'] = $record['confirmation'];
    }
    recordDelivery($form,$id,$record,$details);
    return $result;
}
