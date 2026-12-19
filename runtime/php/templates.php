<?php
declare(strict_types=1);

function messageParts(array $form, string $target, array $values, string $details, string $id,?string $estimate=null): array {
    $settings = $form['emails'] ?? [];
    $template = $settings[$target] ?? ['subject'=>'{{form_title}}','body'=>'{{answers}}','format'=>'plain'];
    $brand = trim($settings['brand'] ?? '');
    if ($brand === '') $brand = $form['title'];
    $tokens = ['form_title'=>$form['title'],'brand'=>$brand,'reference'=>strtoupper(substr($id,0,8))];
    if($estimate!==null)$tokens['estimate']=$estimate;
    if ($target === 'owner') $tokens['answers'] = $details;
    $names = [];
    foreach ($form['fields'] as $field) {
        $key = $field['key'];
        if ($field['type'] === 'text') $names[$key] = $values[$key] ?? '';
        if ($target === 'owner' || in_array($field['type'],['select','radio','rating','checks','multiple'],true)) {
            $tokens['field.'.$key] = $values[$key] ?? '';
        }
    }
    $word = preg_split('/\s+/u',trim($names['first_name'] ?? $names['name'] ?? ''),2)[0];
    $tokens['first_name'] = preg_match("/^[\p{L}][\p{L}\p{M}'’-]{0,39}$/uD",$word) ? $word : 'there';
    $fill = static fn($s)=>trim(preg_replace_callback('/\{\{([a-z0-9_.]+)\}\}/',static fn($m)=>$tokens[$m[1]]??'',$s));
    $subject = trim(preg_replace('/[\x00-\x1f\x7f]+/',' ',$fill($template['subject'])));
    $subject = mb_substr($subject === '' ? $form['title'] : $subject,0,180,'UTF-8');
    if ($target==='owner' && $form['access']==='chat') $subject = '[Chat] '.$subject;
    $text = $fill($template['body']);
    if ($text === '') $text = $target==='owner' ? $details : 'Thank you for your enquiry.';
    if ($template['format'] !== 'branded') return [$subject,$text,null];
    $accent = preg_match('/^#[0-9a-f]{6}$/iD',$settings['accent']??'') ? $settings['accent'] : '#155cc8';
    $escape = static fn($s)=>htmlspecialchars($s,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8');
    $html = '<div style="background:#eff3f8;padding:24px 12px;font:16px/1.6 Arial,sans-serif;color:#172b46">'.
        '<div style="max-width:560px;margin:auto;background:#fff;border-radius:12px;border-top:5px solid '.$accent.';padding:28px;overflow-wrap:anywhere">'.
        '<div style="font-size:14px;font-weight:bold;letter-spacing:.4px">'.$escape($brand).'</div>'.
        '<h1 style="font-size:23px;line-height:1.25;margin:18px 0 22px">'.$escape($subject).'</h1>'.
        '<div>'.preg_replace('/\r\n?|\n/','<br>',$escape($text)).'</div></div></div>';
    return [$subject,$text,$html];
}

function applyTemplate(object $mail, array $parts): void {
    [$subject,$text,$html] = $parts;
    $mail->Subject = $subject;
    $mail->Body = $html ?? $text;
    if ($html !== null) {
        $mail->isHTML(true);
        $mail->AltBody = $text;
    }
}

function reserveConfirmation(string $dir, string $email): bool {
    $key = hash_hmac('sha256',strtolower($email),spamKey($dir));
    $lock = lockFile("$dir/confirmation.lock");
    $path = "$dir/confirmation.json";
    $data = is_file($path) ? json_decode(file_get_contents($path),true,8,JSON_THROW_ON_ERROR) : [];
    $data = array_filter($data,fn($entry)=>$entry['until']>time());
    $data[$key] ??= ['count'=>0,'until'=>time()+600];
    if (++$data[$key]['count'] > 3) { fclose($lock); return false; }
    saveState($path,$data);
    fclose($lock);
    return true;
}

function sendConfirmation(array $form, array $config, string $dir, array $values, string $id,?string $estimate=null): string {
    $key = $form['emails']['recipient'];
    $address = $values[$key] ?? '';
    $field = array_filter($form['fields'],fn($f)=>$f['key']===$key && $f['type']==='email');
    if (!$field || !filter_var($address,FILTER_VALIDATE_EMAIL)) return 'skipped';
    if (!reserveConfirmation($dir,$address)) return 'unavailable';
    $mail = mailer($config,$address);
    $mail->addReplyTo($config['SMTP_FROM']);
    $mail->addCustomHeader('Auto-Submitted', 'auto-replied');
    $mail->addCustomHeader('X-Auto-Response-Suppress','All');
    applyTemplate($mail,messageParts($form,'customer',$values,'',$id,$estimate));
    return $mail->send() ? 'sent' : 'unavailable';
}
