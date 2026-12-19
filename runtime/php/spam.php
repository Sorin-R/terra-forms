<?php
declare(strict_types=1);

// Each install keeps an independent secret in the same private directory as retry state.
function spamKey(string $dir): string {
    $lock = lockFile("$dir/spam-key.lock");
    $path = "$dir/spam-key";
    if (!is_file($path) && file_put_contents($path,random_bytes(32)) !== 32) throw new RuntimeException();
    $key = file_get_contents($path);
    fclose($lock);
    if (strlen($key) !== 32) throw new RuntimeException();
    return $key;
}

function startForm(array $rules,array $config,string $dir): never {
    limitRequests($dir, 'starts', 240);
    $time = (string)(int)floor(microtime(true)*1000);
    $proof = $time . '.' . hash_hmac('sha256', $time . ':' . $_SERVER['HTTP_ORIGIN'], spamKey($dir));
    respond(200,['proof'=>$proof, 'delay'=>$rules['delay'],
        'siteKey'=>$rules['turnstile'] ? setting($config, 'TURNSTILE_SITE_KEY') : '']);
}

function checkProof(array $rules,string $dir,mixed $proof): void {
    if (!$rules['delay']) return;
    if (!is_string($proof) || !preg_match('/^(\d{13})\.([a-f0-9]{64})$/D',$proof,$m) ||
        !hash_equals(hash_hmac('sha256',$m[1] . ':' . $_SERVER['HTTP_ORIGIN'],spamKey($dir)),$m[2]) ||
        microtime(true)*1000 - (int)$m[1] > 7200000) fail(422,'Form session expired. Please try again.');
    if (microtime(true)*1000 - (int)$m[1] < $rules['delay']*1000) fail(429,'Please wait a few seconds and try again.');
}

function spamList(string $values): array {
    return array_filter(array_map('trim',preg_split('/[\n,]/',mb_strtolower($values,'UTF-8'))), 'strlen');
}

function checkContent(array $form,stdClass $answers): void {
    $rules = $form['security'];
    $disposable = 'mailinator.com,guerrillamail.com,guerrillamail.net,10minutemail.com,temp-mail.org,tempmail.com,yopmail.com,trashmail.com,sharklasers.com,maildrop.cc,getnada.com,dispostable.com';
    $blocked = spamList($rules['domains'].($rules['disposable'] ? ','.$disposable : ''));
    $phrases = spamList($rules['phrases']);
    $error = 'Check the email address and message, then try again.';
    foreach ($form['fields'] as $field) {
        $value = $answers->{$field['key']} ?? null;
        if (!is_string($value)) continue;
        $type = $field['type'];
        if ($type === 'email') {
            $host = strtolower(substr(strrchr(trim($value),'@'),1));
            foreach ($blocked as $domain) if ($host === $domain || str_ends_with($host,'.'.$domain)) fail(422,$error);
        }
        if (in_array($type,['text','textarea','url'],true)) {
            $text = mb_strtolower($value,'UTF-8');
            foreach ($phrases as $phrase) if (str_contains($text,$phrase)) fail(422,$error);
        }
        if ($type === 'file' && $rules['uploads'] !== 'all' &&
            ($rules['uploads'] === 'pdf') !== str_starts_with($value,'data:application/pdf;')) fail(422,'Check the allowed attachment type.');
    }
}

function checkTurnstile(array $config, mixed $token): void {
    if (!is_string($token) || !$token || strlen($token)>2048) fail(422,'Complete the verification.');
    $curl = curl_init('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    curl_setopt_array($curl,[
        CURLOPT_POST=>true, CURLOPT_FOLLOWLOCATION=>false, CURLOPT_TIMEOUT=>8,
        CURLOPT_RETURNTRANSFER=>true, CURLOPT_SSL_VERIFYPEER=>true, CURLOPT_SSL_VERIFYHOST=>2,
        CURLOPT_POSTFIELDS=>http_build_query(['secret'=>setting($config,'TURNSTILE_SECRET'),'response'=>$token]),
    ]);
    $response = curl_exec($curl);
    if (!$response || curl_getinfo($curl,CURLINFO_RESPONSE_CODE) !== 200) fail(503,'Verification unavailable. Please try again.');
    $result = json_decode($response,true);
    if (($result['success']??false)!==true || ($result['action']??'')!=='terra_form' ||
        ($result['hostname']??'') !== parse_url($_SERVER['HTTP_ORIGIN'], PHP_URL_HOST)) fail(422,'Verification failed. Please try again.');
}

// Hold the short reservation lock only while comparing and writing hashes, never during delivery.
function reserveSubmission(string $dir,array $rules,array $config,string $id,stdClass $answers): void {
    $key = spamKey($dir);
    $peer = $_SERVER['REMOTE_ADDR'];
    $real = $_SERVER['HTTP_X_REAL_IP'] ?? '';
    if (($config['TRUSTED_PROXY']??'')===$peer && filter_var($real,FILTER_VALIDATE_IP)) $peer=$real;
    $ip = hash_hmac('sha256',$peer,$key);
    $data = (array)$answers;
    ksort($data);
    $digest = hash_hmac('sha256',json_encode($data,JSON_THROW_ON_ERROR),$key);
    $lock = lockFile("$dir/submissions.lock");
    $path = "$dir/submissions.json";
    $records = is_file($path) ? json_decode(file_get_contents($path),true,8,JSON_THROW_ON_ERROR) : [];
    $records = array_filter($records,fn($r)=>$r['until']>time());
    if (isset($records[$id])) {
        if ($records[$id]['digest']!==$digest) fail(409,'Submission ID already used.');
        fclose($lock);
        return;
    }
    $count = 0;
    foreach ($records as $record) {
        if ($ip!==$record['ip']) continue;
        if ($rules['duplicate'] && $digest===$record['digest']) fail(409,'This enquiry was submitted recently. Check delivery before trying again.');
        $count++;
    }
    if ($count >= $rules['limit']) fail(429,'Too many submissions. Try again in 10 minutes.');
    $records[$id]=['ip'=>$ip,'digest'=>$digest,'until'=>time()+600];
    saveState($path,$records);
    fclose($lock);
}
