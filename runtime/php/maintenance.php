<?php
declare(strict_types=1);
require __DIR__.'/handler.php';

function summaryOf(string $payload): string {
    $form = json_decode($payload,true,32,JSON_THROW_ON_ERROR)['project']['form'];
    $receipt = ($form['emails']['enabled']??false) ? 'on for '.$form['emails']['recipient'] : 'off';
    return $form['title'].' · '.count($form['fields']).' fields · '.$form['delivery'].' · Confirmations '.$receipt.
        (isset($form['quote'])?' · Estimate in '.$form['quote']['currency']:'');
}

function checkUpdate(array $update,string $base): string {
    $text = $update['payload']??null;
    if (!in_array($update['format']??'',['terra-update-v1','terra-update-pdf-v1','terra-update-pay-v1'],true) || !is_string($text) || strlen($text)>4000000 ||
        hash('sha256',$text)!==($update['checksum']??'')) fail(422,'Use an intact JSON file from Generate update.');
    $bundle = json_decode($text,true,32);
    $next = $bundle['project']??[];
    $old = json_decode($base,true,32,JSON_THROW_ON_ERROR)['project'];
    foreach (['format','formId','backend','folder'] as $key)
        if (($next[$key]??null)!==($old[$key]??null)) fail(422,'Choose the original project, platform and folder.');
    $form=$next['form']??[];
    if (($form['payment']??null)!==($old['form']['payment']??null) ||
        (isset($form['payment']) && ($form['quote']['currency']??null)!==($old['form']['quote']['currency']??null)))
        fail(422,'Install in a fresh folder to change checkout settings.');
    foreach (['access','delivery','origin'] as $key)
        if (($form[$key]??null)!==($old['form'][$key]??null)) fail(422,'Access, delivery and origin must match this installation.');
    if (($form['security']['turnstile']??false)!==($old['form']['security']['turnstile']??false))
        fail(422,'Keep the installed Turnstile setting.');
    if (empty($next['formId']) || empty($form['fields']) || !is_array($form['fields']) || count($form['fields'])>60 ||
        !is_string($form['title']??null)) fail(422,'Invalid form.');
    $types=[];
    foreach($form['fields'] as $field){
        $key=$field['key']??'';
        if (!preg_match('/^[a-z][a-z0-9_]{0,39}$/D',$key) || isset($types[$key]) || !is_string($field['type']??null))
            fail(422,'Check the field keys.');
        $types[$key]=$field['type'];
    }
    if (($form['emails']['enabled']??false) && ($types[$form['emails']['recipient']]??'')!=='email')
        fail(422,'Select a valid customer email field.');
    if ($form['access']==='web'){
        $page=$bundle['html']??'';
        if (!is_string($page) || !str_starts_with($page,'<!doctype html>') ||
            substr_count(strtolower($page),'<script')!==1 ||
            !str_contains($page,'<script src="./form.js" data-endpoint="submit.php"') ||
            preg_match('/<(?!\/?(?:html|meta|title|style|form|h1|h2|p|div|span|fieldset|legend|label|input|textarea|select|option|small|button|output|script)\b|!doctype html>)/i',$page) ||
            preg_match('/<[^>]*\s(?:on[a-z]+|formaction|action|srcdoc|http-equiv)\s*=/i',$page)) fail(422,'Check the generated form page.');
    } elseif(!is_array($bundle['schema']['parameters']??null)) fail(422,'Missing API schema.');
    return $text;
}

if ($_SERVER['REQUEST_METHOD']==='GET'){
    header('Content-Type: text/html; charset=utf-8');
    $nonce=base64_encode(random_bytes(18));
    header("Content-Security-Policy: default-src 'none'; script-src 'nonce-$nonce'; style-src 'unsafe-inline'; connect-src 'self' https: http://127.0.0.1:* http://localhost:*; frame-src 'self' https: http://127.0.0.1:* http://localhost:*; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    echo str_replace('<script>','<script nonce="'.$nonce.'">',file_get_contents("$private/maintain.html"));exit;
}
$incoming=$_SERVER['HTTP_ORIGIN']??'';
$linked=false;
if($incoming!==$origin && $incoming!=='' && is_file("$private/config.php")){
    $trusted=(require "$private/config.php")['MANAGER_ORIGIN']??'';
    $linked=$incoming===$trusted && (str_starts_with($trusted,'https://') || ($local && preg_match('~^http://(localhost|127\.0\.0\.1)(:\d+)?$~D',$trusted)));
    if($linked){
        header('Vary: Origin');
        header('Access-Control-Allow-Origin: '.$trusted);
        header('Access-Control-Allow-Methods: POST');
        header('Access-Control-Allow-Headers: Content-Type');
        if($_SERVER['REQUEST_METHOD']==='OPTIONS'){http_response_code(204);exit;}
    }
}
if ($_SERVER['REQUEST_METHOD']!=='POST' || (!$linked && $incoming!==$origin) ||
    ($_SERVER['CONTENT_TYPE']??'')!=='application/json') fail(403,'Use this site’s maintenance page.');
$raw=file_get_contents('php://input',false,null,0,6000001);
if(strlen($raw)>6000000) fail(413,'Update too large.');
$request=json_decode($raw,true,8);
if(!is_array($request))fail(400,'Invalid request.');
if(!is_file("$private/config.php")) fail(409,'Complete installation first.');
$config=require "$private/config.php";
$lock=lockFile("$private/maintenance.lock");
authorizeManager($request,$incoming,$incoming===$origin);
$path="$private/versions.json";
$base=file_get_contents("$private/base.json");
$versions=is_file($path)?json_decode(file_get_contents($path),true,8,JSON_THROW_ON_ERROR):['current'=>$base,'previous'=>null];
$action=$request['action']??'';
$current=$versions['current'];
if($action!=='open' && ($request['revision']??'')!==hash('sha256',$current)) fail(409,'This version changed. Lock and open again.');
if(in_array($action,['activity','entry','retention','links','saveLinks'],true))manageForms($action,$request);
$pay=json_decode($base,true,32,JSON_THROW_ON_ERROR)['project']['form']['payment']??null;
if($pay && in_array($action,['payments','verifyPayment','retryDelivery'],true)){
    fclose($lock);
    require_once __DIR__.'/payments.php';
    try {
        managePayment("$private/state",$config,$pay,$action,$request['id']??null);
    } catch(Throwable $e) {
        fail(503,'Could not check this payment. Refresh and check your provider before retrying.');
    }
}
if($action==='backup') {
    $project=json_decode($current,false,32,JSON_THROW_ON_ERROR)->project;
    result(200,['project'=>$project]);
}
if($action==='diagnose'){
    $lines=['PHP '.PHP_VERSION, is_writable($private)?'Private storage writable':'Check private storage permissions'];
    $lines[]=extension_loaded('openssl')&&extension_loaded('mbstring')?'OpenSSL and mbstring available':'Check PHP extensions';
    if(isset($config['SMTP_HOST'])){
        try{$mail=mailer($config);$ok=$mail->smtpConnect();$mail->smtpClose();}catch(Throwable $e){$ok=false;}
        $lines[]=$ok?'SMTP login verified':'SMTP login failed';
    }
    foreach(['DESK_URL','CUSTOM_URL'] as $key) if(isset($config[$key]))
        $lines[]=extension_loaded('curl')&&str_starts_with($config[$key],'https://')?'HTTPS forwarding configured, destination untested':'Check forwarding settings';
    result(200,['report'=>implode("\n",$lines)."\nNo message sent."]);
}
if($action==='apply'||$action==='review'){
    $next=checkUpdate($request['update']??[],$base);
    if($action==='review') result(200,['summary'=>summaryOf($next)]);
} elseif($action==='restore'&&$versions['previous']) $next=$versions['previous'];
elseif($action!=='open') fail(422,'Choose an available action.');
if(isset($next)){
    if($next===$current) fail(409,'This version is already installed.');
    $versions=['current'=>$next,'previous'=>$current];
    saveState($path,$versions);
}
$active=json_decode($versions['current'],true,32,JSON_THROW_ON_ERROR)['project']['form'];
result(200,['manager'=>1,'title'=>$active['title'],'delivery'=>$active['delivery'],'access'=>$active['access'],'payments'=>!!$pay,'summary'=>summaryOf($versions['current']),'revision'=>hash('sha256',$versions['current']),
    'embedHeight'=>max(400,220+count($active['fields'])*92+($pay?220:0)),
    'previous'=>$versions['previous']?summaryOf($versions['previous']):null]);
