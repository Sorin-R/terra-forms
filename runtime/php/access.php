<?php
declare(strict_types=1);

function storageKey(bool $create=false):string{
    $path=__DIR__.'/storage.key';
    if($create&&!is_file($path)){
        $lock=lockFile(__DIR__.'/storage.lock');
        clearstatcache();
        if(!is_file($path)){
            if(file_put_contents("$path.tmp",random_bytes(32))!==32||!chmod("$path.tmp",0600)||!rename("$path.tmp",$path))throw new RuntimeException();
        }
    }
    $key=file_get_contents($path);
    if(strlen($key)!==32)throw new RuntimeException();
    return $key;
}
function sealRecord(array $value,string $label):string{
    $iv=random_bytes(12);
    $cipher=openssl_encrypt(json_encode($value,JSON_THROW_ON_ERROR),'aes-256-gcm',storageKey(true),OPENSSL_RAW_DATA,$iv,$tag,$label);
    if($cipher===false)throw new RuntimeException();
    return base64_encode($iv.$tag.$cipher);
}
function openRecord(string $text,string $label):array{
    $b=base64_decode($text,true);
    if(!$b||strlen($b)<29)throw new RuntimeException();
    $plain=openssl_decrypt(substr($b,28),'aes-256-gcm',storageKey(),OPENSSL_RAW_DATA,substr($b,0,12),substr($b,12,16),$label);
    if($plain===false)throw new RuntimeException();
    return json_decode($plain,true,64,JSON_THROW_ON_ERROR);
}
function savePrivate(string $path,array $value):void{
    $text=sealRecord($value,basename($path));
    if(file_put_contents("$path.tmp",$text)!==strlen($text)||!rename("$path.tmp",$path))throw new RuntimeException();
}
function base32Seed(string $seed):string{
    $bits='';$out='';
    foreach(str_split(hex2bin($seed)) as $b)$bits.=sprintf('%08b',ord($b));
    foreach(str_split($bits,5) as $n)$out.='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[bindec($n)];
    return $out;
}
function checkFactor(array &$a,string $seed,string $pin,int $now):bool{
    if(!preg_match('/^[0-9]{6}$/D',$pin))return false;
    foreach([0,-1,1] as $offset){
        $step=intdiv($now,30)+$offset;
        if($step<=($a['last']??0))continue;
        $hash=hash_hmac('sha1',pack('N2',0,$step),hex2bin($seed),true);
        $n=unpack('N',substr($hash,ord($hash[19])&15,4))[1]&0x7fffffff;
        if(hash_equals(sprintf('%06d',$n%1000000),$pin)){$a['last']=$step;return true;}
    }
    return false;
}
// Only legacy grants have a deadline. Preserve their original identity and pairing time.
function upgradeManagerLinks(array &$grants,int $now):bool{
    $changed=false;
    foreach($grants as $id=>$g){
        $valid=is_string($g['origin']??null)&&$g['origin']!=='';
        if($valid&&!array_key_exists('expires',$g)&&is_int($g['connectedAt']??null)&&$g['connectedAt']>0)continue;
        $changed=true;
        if($valid&&is_int($g['expires']??null)&&$g['expires']>$now&&$g['expires']<=$now+90*86400)
            $grants[$id]=['origin'=>$g['origin'],'connectedAt'=>$g['expires']-90*86400];
        else unset($grants[$id]);
    }
    return $changed;
}
// Called while the installation's maintenance lock is held.
function authorizeManager(array $q,string $origin,bool $local):void{
    $now=time();$file=__DIR__.'/access.enc';
    $a=is_file($file)?openRecord(file_get_contents($file),'access.enc'):['sessions'=>[],'audit'=>[],'fails'=>[],'grants'=>[]];
    $str=fn($k)=>is_string($q[$k]??null)?$q[$k]:'';
    $hash=fn($v)=>hash('sha256',$v);
    $random=fn($n=32)=>bin2hex(random_bytes($n));
    $action=$str('action');$id=$hash($str('code'));
    $email=strtolower(trim($str('email')));$pass=$str('password');$pin=trim($str('pin'));
    $audit=function($event,$role='Owner')use(&$a,$now){
        array_unshift($a['audit'],['event'=>$event,'at'=>$now,'role'=>$role]);
        $a['audit']=array_slice($a['audit'],0,100);
    };
    $save=function()use(&$a,$file){savePrivate($file,$a);};
    $ok=function($v=['ok'=>true])use($save){$save();result(200,$v);};
    $deny=fn()=>fail(403,'Check the administrator credentials.');
    $attempt=function()use(&$a,$now,$audit,$save,$deny){
        $a['fails'][]=$now;$audit('Sign-in or verification failed','Access');$save();$deny();
    };
    $upgraded=upgradeManagerLinks($a['grants'],$now);
    foreach($a['sessions'] as $k=>$s)if($s['idle']<=$now||$s['expires']<=$now||($s['grant']!==''&&!isset($a['grants'][$s['grant']])))unset($a['sessions'][$k]);
    if($upgraded)$save();
    $a['fails']=array_values(array_filter($a['fails'],fn($t)=>$t>$now-600));
    if($action==='status')result(200,['registered'=>isset($a['email'])]);
    $issue=function($grant='',$extra=[])use(&$a,$now,$origin,$hash,$random,$ok){
        $session=$random();
        if(count($a['sessions'])>=32)array_shift($a['sessions']);
        $a['sessions'][$hash($session)]=['idle'=>$now+900,'expires'=>$now+28800,'origin'=>$origin,'grant'=>$grant];
        $ok(['session'=>$session]+$extra+($grant===''?['vaultKey'=>$a['vaultKey']]:['connectedAt'=>$a['grants'][$grant]['connectedAt']]));
    };
    $codes=function()use(&$a,$hash,$random){
        $v=[];for($i=0;$i<8;$i++)$v[]=$random(12);
        $a['recovery']=array_map($hash,$v);return $v;
    };
    $derive=fn($p,$salt)=>hash_pbkdf2('sha256',$p,$salt,600000,64);
    $change=function($p)use(&$a,$derive,$random){$a['salt']=$random(16);$a['hash']=$derive($p,$a['salt']);};
    $valid=fn($p)=>strlen($p)<=256&&preg_match('/^.{15,}$/usD',$p)===1;
    $check=fn()=>strlen($pass)>0&&strlen($pass)<=256&&hash_equals($a['hash'],$derive($pass,$a['salt']));
    $throttle=function()use(&$a){if(count($a['fails'])>=6)fail(429,'Too many attempts. Wait ten minutes and try again.');};
    if(!$local&&!in_array($action,['redeem','connect'],true)&&empty($a['sessions'][$id]['grant']))$deny();
    if(in_array($action,['register','login','recover','redeem','connect'],true)){
        $throttle();
        if($action==='register'){
            $setup=__DIR__.'/maintenance.hash';
            if(isset($a['email'])||!is_file($setup))fail(410,'Setup already completed.');
            $ticket=json_decode(file_get_contents($setup),true,4,JSON_THROW_ON_ERROR);
            if($ticket['expires']<=$now)fail(410,'Setup expired. Download a fresh installation.');
            if(!hash_equals($ticket['hash'],$hash($str('setup'))))$attempt();
            if(!filter_var($email,FILTER_VALIDATE_EMAIL)||strlen($email)>254||!$valid($pass))fail(422,'Enter a valid email and a password of at least 15 characters (up to 256 bytes).');
            $a['email']=$email;$change($pass);$a['vaultKey']=$random();$a['fails']=[];
            $audit('Administrator created');$backup=$codes();$save();@unlink($setup);
            $issue('',['codes'=>$backup]);
        }
        if(!isset($a['email']))$deny();
        if($action==='redeem'||$action==='connect'){
            $secret=$str('grant');$gid=$hash($secret);
            if($action==='redeem'){
                if(!isset($a['pair'])||$a['pair']['expires']<=$now||!hash_equals($a['pair']['hash'],$hash($str('pair'))))$attempt();
                unset($a['pair']);$secret=$random();$gid=$hash($secret);
                $a['grants'][$gid]=['origin'=>$origin,'connectedAt'=>$now];$audit('Form paired');
            }elseif(($a['grants'][$gid]['origin']??null)!==$origin)$deny();
            $issue($gid,$action==='redeem'?['grant'=>$secret]:[]);
        }
        if($action==='recover'&&$email!==$a['email'])$attempt();
        if($action==='recover'){
            $i=array_search($hash(trim($str('recovery'))),$a['recovery'],true);
            if($i===false||!$valid($pass)||(isset($a['seed'])&&!checkFactor($a,$a['seed'],$pin,$now)))$attempt();
            array_splice($a['recovery'],$i,1);$a['sessions']=[];$a['grants']=[];unset($a['pair'],$a['pending']);
            $change($pass);$audit('Password recovered');
        }else{
            if(!$check()||$email!==$a['email'])$attempt();
            if(isset($a['seed'])&&!checkFactor($a,$a['seed'],$pin,$now)){
                $i=array_search($hash($pin),$a['recovery'],true);
                if($i===false)$attempt();
                array_splice($a['recovery'],$i,1);$audit('Recovery code used');
            }
            $audit('Signed in');
        }
        $a['fails']=[];$issue();
    }
    $s=$a['sessions'][$id]??null;
    if(!$s||$s['origin']!==$origin)fail(401,'Session expired. Sign in again.');
    $a['sessions'][$id]['idle']=$now+900;
    if($action==='logout'){unset($a['sessions'][$id]);$audit('Signed out',$s['grant']?'Manager':'Owner');$ok();}
    if($s['grant']){
        if($action==='unpair'){unset($a['grants'][$s['grant']]);$audit('Manager disconnected');$ok();}
        if(!in_array($action,['open','activity','entry','payments','verifyPayment','retryDelivery','backup','diagnose','apply','review','restore','retention'],true))$deny();
    }
    if($action==='checkSession')$ok();
    if($action==='security')$ok(['email'=>$a['email'],'mfa'=>isset($a['seed']),'count'=>count($a['recovery']),'sessions'=>count($a['sessions']),'managers'=>count($a['grants']),'audit'=>$a['audit']]);
    if($action==='logoutAll'){
        $a['sessions']=[];unset($a['pending'],$a['pair']);$audit('All sessions closed');$ok();
    }
    if(in_array($action,['pairToken','disableMfa','beginMfa','changePassword','newCodes','revokeManagers'],true)){
        $throttle();
        if(!$check())$attempt();
        if(isset($a['seed'])&&!checkFactor($a,$a['seed'],$pin,$now)){
            $i=array_search($hash($pin),$a['recovery'],true);
            if($action!=='disableMfa'||$i===false)$attempt();
            array_splice($a['recovery'],$i,1);$audit('Recovery code used');
        }
        $a['fails']=[];
        if($action==='pairToken'){
            $pair=$random(16);$a['pair']=['hash'=>$hash($pair),'expires'=>$now+300];
            $audit('Pairing code created');$ok(['pair'=>$pair]);
        }
        if($action==='beginMfa'){
            if(isset($a['seed']))$deny();
            $seed=$random(20);$a['pending']=['seed'=>$seed,'id'=>$id,'expires'=>$now+300];
            $ok(['seed'=>base32Seed($seed),'email'=>$a['email']]);
        }
        if($action==='newCodes'){$audit('Recovery codes replaced');$ok(['codes'=>$codes()]);}
        if($action==='revokeManagers'){
            $a['grants']=[];$audit('Manager access revoked');
        }elseif($action==='disableMfa'){
            unset($a['seed'],$a['last'],$a['pending']);$audit('Two-factor authentication disabled');
        }else{
            if(!$valid($str('next')))fail(422,'Use at least 15 characters and at most 256 bytes.');
            $change($str('next'));$audit('Password changed');
        }
        $a['sessions']=[$id=>$a['sessions'][$id]];unset($a['pending'],$a['pair']);$ok();
    }
    if($action==='finishMfa'){
        $throttle();
        if(!isset($a['pending'])||$a['pending']['id']!==$id||$a['pending']['expires']<=$now||!checkFactor($a,$a['pending']['seed'],$pin,$now))$attempt();
        $a['seed']=$a['pending']['seed'];unset($a['pending'],$a['pair']);$a['sessions']=[$id=>$a['sessions'][$id]];
        $audit('Two-factor authentication enabled');$ok();
    }
    if(in_array($action,['apply','restore','backup','retention','retryDelivery','verifyPayment','saveLinks'],true))$audit('Requested '.$action,$s['grant']?'Manager':'Owner');
    $save();
}

