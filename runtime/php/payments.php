<?php
declare(strict_types=1);

function paymentRequest(string $url,string $auth,?string $data,bool $encoded,string $unique='',bool $stripe=false): array {
    $headers=['Authorization: '.$auth,'Content-Type: '.($encoded?'application/x-www-form-urlencoded':'application/json')];
    // Keep the Checkout request contract independent of the merchant account default.
    if($stripe)$headers[]='Stripe-Version: 2026-12-16.endive';
    if($unique!=='')$headers[]=$unique;
    $curl=curl_init($url);
    curl_setopt_array($curl,[CURLOPT_HTTPHEADER=>$headers,CURLOPT_RETURNTRANSFER=>true,
        CURLOPT_FOLLOWLOCATION=>false,CURLOPT_SSL_VERIFYPEER=>true,CURLOPT_SSL_VERIFYHOST=>2,
        CURLOPT_CONNECTTIMEOUT=>5,CURLOPT_TIMEOUT=>12]);
    if($data!==null)curl_setopt($curl,CURLOPT_POSTFIELDS,$data);
    $response=curl_exec($curl);
    $status=curl_getinfo($curl,CURLINFO_RESPONSE_CODE);
    if($status<200||$status>=300||!is_string($response))throw new RuntimeException('Checkout service unavailable');
    return json_decode($response,true,64,JSON_THROW_ON_ERROR);
}

function gateway(string $provider,bool $live,array $config): Closure {
    $stripe=$provider==='stripe';
    $host=$stripe?'https://api.stripe.com':($live?'https://api-m.paypal.com':'https://api-m.sandbox.paypal.com');
    if($stripe && (!str_starts_with(setting($config,'STRIPE_SECRET_KEY'),$live?'sk_live_':'sk_test_') ||
        !str_starts_with(setting($config,'STRIPE_WEBHOOK_SECRET'),'whsec_'))) fail(503,'Check the Stripe environment.');
    if(!$stripe)setting($config,'PAYPAL_WEBHOOK_ID');
    return static function(string $path,mixed $body=null,string $id='')use($host,$config,$stripe):array{
        static $token=null;
        if($stripe)$token=setting($config,'STRIPE_SECRET_KEY');
        if(!$token){
            $auth='Basic '.base64_encode(setting($config,'PAYPAL_CLIENT_ID').':'.setting($config,'PAYPAL_CLIENT_SECRET'));
            $token=paymentRequest($host.'/v1/oauth2/token',$auth,'grant_type=client_credentials',true)['access_token'];
        }
        $data=$body===null?null:($stripe?http_build_query($body):json_encode($body,JSON_THROW_ON_ERROR));
        return paymentRequest($host.$path,'Bearer '.$token,$data,$stripe,
            $id===''?'':(($stripe?'Idempotency-Key: ':'PayPal-Request-Id: ').$id),$stripe);
    };
}

function orderState(string $dir,string $id): array {
    if(!preg_match('/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iD',$id))fail(400,'Check the reference.');
    $key=hash('sha256',$id);
    $lock=lockFile($dir.'/order-'.substr($key,0,2).'.lock');
    $path="$dir/order-$key.json";
    $records=is_file($path)?openRecord(file_get_contents($path),basename($path)):[];
    return [$path,$lock,$records];
}

function checkout(string $dir,array $config,array $form,object $body,mixed $provider,?string $estimate):never {
    $pay=$form['payment'];
    if(!in_array($provider,['stripe','paypal'],true)||!in_array($pay['provider'],['both',$provider],true))
        fail(422,'Choose a payment provider.');
    $currency=$form['quote']['currency']??$pay['currency'];
    $amount=isset($form['quote'])?str_replace(',','',explode(' ',$estimate??'')[1]??''):number_format((float)$pay['amount'],2,'.','');
    $cents=(int)str_replace('.','',$amount);
    if(!preg_match('/^\d{1,6}\.\d\d$/D',$amount)||$cents<100)fail(422,'Choose a total between 1.00 and 999,999.99.');
    $id=$body->submissionId;
    $live=$pay['live'];
    $hash=hash('sha256',json_encode([$provider,$body->answers,$currency,$amount,$live],JSON_THROW_ON_ERROR));
    if(!is_file("$dir/pruned")||filemtime("$dir/pruned")<time()-3600){
        touch("$dir/pruned");
        foreach(glob("$dir/order-*.json") as $file){
            if(filemtime($file)>time()-604800)continue;
            $entry=openRecord(file_get_contents($file),basename($file));
            if(is_array($entry)&&empty(current($entry)['hold']))unlink($file);
        }
    }
    [$path,$lock,$records]=orderState($dir,$id);
    if(!isset($records[$id])){
        $records[$id]=compact('form','hash','currency','amount','cents','live','provider')+[
            'delivery'=>$form['delivery'],'secret'=>bin2hex(random_bytes(32)),'created'=>time(),'expires'=>time()+3600,
            'sent'=>false,'forwarded'=>false,'request'=>json_encode($body,JSON_THROW_ON_ERROR)];
        saveState($path,$records);
    }
    $r=&$records[$id];
    if($r['hash']!==$hash||!empty($r['paid'])||time()-$r['created']>10800)
        fail(409,'This checkout has changed or closed. Check your payment before starting again.');
    if(!isset($r['remote'])){
        $api=gateway($provider,$live,$config);
        $page=setting($config,'SITE_ORIGIN').'/'.basename(__DIR__).'/checkout.html';
        $success=$page.'#'.$id.'.'.$r['secret'];
        $cancel=$page.'#cancel';
        if($provider==='stripe'){
            $order=$api('/v1/checkout/sessions',['mode'=>'payment','allowed_payment_method_types'=>['card'],'client_reference_id'=>$id,
                'success_url'=>$success,'cancel_url'=>$cancel,'line_items'=>[['quantity'=>1,'price_data'=>[
                'currency'=>strtolower($currency),'unit_amount'=>$cents,'product_data'=>['name'=>$r['form']['title']]]]]],$id);
            $url=$order['url'];
            $origin='https://checkout.stripe.com/';
        }else{
            $order=$api('/v2/checkout/orders',['intent'=>'CAPTURE','purchase_units'=>[['custom_id'=>$id,
                'amount'=>['currency_code'=>$currency,'value'=>$amount]]],'payment_source'=>['paypal'=>['experience_context'=>[
                'shipping_preference'=>'NO_SHIPPING','user_action'=>'PAY_NOW','return_url'=>$success,'cancel_url'=>$cancel]]]],$id);
            $url='';
            foreach($order['links'] as $link)if(in_array($link['rel'],['approve','payer-action'],true))$url=$link['href'];
            $origin=$live?'https://www.paypal.com/':'https://www.sandbox.paypal.com/';
        }
        if(!str_starts_with($url,$origin)||!preg_match('/^[A-Za-z0-9_-]+$/D',$order['id']??''))throw new RuntimeException();
        $r['link']=$url;
        $r['remote']=$order['id'];
        saveState($path,$records);
    }
    respond(200,['checkout'=>$r['link'],'total'=>"$currency $amount",'live'=>$live]);
}

function paymentEvent(string $provider,Closure $api,array $config,string $raw,object $event):array {
    if($provider==='stripe'){
        $parts=explode(',',$_SERVER['HTTP_STRIPE_SIGNATURE']??'');
        $ts='';
        foreach($parts as $part)if(str_starts_with($part,'t='))$ts=substr($part,2);
        $expected='v1='.hash_hmac('sha256',$ts.'.'.$raw,setting($config,'STRIPE_WEBHOOK_SECRET'));
        if(!ctype_digit($ts)||abs(time()-(int)$ts)>300||!array_filter($parts,fn($p)=>hash_equals($expected,$p)))
            fail(403,'Unverified event.');
        if(($event->type??'')!=='checkout.session.completed')respond(200,['ignored'=>true]);
        return [$event->data->object->client_reference_id??null,$event->data->object->id??null];
    }
    $check=['webhook_event'=>$event,'webhook_id'=>setting($config,'PAYPAL_WEBHOOK_ID')];
    foreach(['auth_algo','cert_url','transmission_id','transmission_sig','transmission_time'] as $field){
        $value=$_SERVER['HTTP_PAYPAL_'.strtoupper($field)]??'';
        if(!$value)fail(403,'Unverified event.');
        $check[$field]=$value;
    }
    $result=$api('/v1/notifications/verify-webhook-signature',$check);
    if(($result['verification_status']??'')!=='SUCCESS')fail(403,'Unverified event.');
    $approved=($event->event_type??'')==='CHECKOUT.ORDER.APPROVED';
    if($approved&&isset($event->resource->purchase_units[0]->custom_id))
        return [$event->resource->purchase_units[0]->custom_id,$event->resource->id];
    $remote=$approved?($event->resource->id??''):($event->resource->supplementary_data->related_ids->order_id??'');
    if((!$approved&&($event->event_type??'')!=='PAYMENT.CAPTURE.COMPLETED')||!preg_match('/^[A-Z0-9]+$/D',$remote))respond(200,['ignored'=>true]);
    $order=$api('/v2/checkout/orders/'.$remote);
    return [$order['purchase_units'][0]['custom_id']??null,$remote];
}

function paymentRow(string $id,array $r):array {
    return [
        'id'=>$id, 'created'=>$r['created']*1000, 'provider'=>$r['provider'], 'live'=>$r['live'],
        'total'=>$r['currency'].' '.$r['amount'],
        'status'=>empty($r['remote'])?'incomplete':(empty($r['paid'])?'pending':($r['hold']?'held':'delivered')),
        'delivery'=>$r['delivery']??null,'sent'=>!empty($r['sent']),'forwarded'=>!empty($r['forwarded']),
        'confirmation'=>$r['confirmation']??null
    ];
}

function paymentHistory(string $dir,array $pay):array {
    $rows=[];
    foreach(glob("$dir/order-*.json") as $file){
        $raw=@file_get_contents($file);
        if($raw===false && !is_file($file))continue;
        $records=openRecord($raw,basename($file));
        foreach($records as $id=>$r){
            if($r['live']===$pay['live'] && basename($file)==='order-'.hash('sha256',$id).'.json')
                $rows[]=paymentRow($id,$r);
        }
    }
    usort($rows,fn($a,$b)=>$b['created']<=>$a['created']);
    return $rows;
}

// Only the authenticated maintenance handler can call this. Checks never capture funds.
function managePayment(string $dir,array $config,array $pay,string $action,mixed $id):never {
    if($action==='payments')result(200,['rows'=>paymentHistory($dir,$pay)]);
    if(!is_string($id)||!is_dir($dir))fail(400,'Check the payment reference.');
    [$path,$lock,$records]=orderState($dir,$id);
    $r=&$records[$id];
    if(empty($r['remote'])||$r['live']!==$pay['live']||!in_array($pay['provider'],['both',$r['provider']],true))
        fail(404,'Payment unavailable. Refresh the list.');
    if($action==='verifyPayment' && empty($r['paid'])){
        $status=verifiedPayment($r,gateway($r['provider'],$r['live'],$config),$id,false);
        if($status!==true)result(200,['row'=>paymentRow($id,$r),'check'=>$status==='approved'?'approved':'unconfirmed']);
        $r['paid']=$r['hold']=true;
        unset($r['link']);
        saveState($path,$records);
    }
    if($action==='retryDelivery'){
        if(empty($r['paid']))fail(409,'Confirm payment first.');
        if($r['hold'])fulfilPayment($dir,$config,$id,$path,$records);
    }
    result(200,['row'=>paymentRow($id,$r)]);
}

function verifiedPayment(array $r,Closure $api,string $id,bool $capture=true):bool|string {
    if($r['provider']==='stripe'){
        $s=$api('/v1/checkout/sessions/'.$r['remote']);
        return $s['id']===$r['remote'] && $s['mode']==='payment' && $s['livemode']===$r['live'] &&
            $s['status']==='complete' && $s['payment_status']==='paid' && $s['client_reference_id']===$id &&
            $s['amount_total']===$r['cents'] && $s['currency']===strtolower($r['currency']);
    }
    $path='/v2/checkout/orders/'.$r['remote'];
    $matches=fn($a)=>($a['currency_code']??null)===$r['currency']&&($a['value']??null)===$r['amount'];
    for($i=0;$i<2;$i++){
        $o=$api($path);
        $u=$o['purchase_units'][0]??[];
        if($o['id']!==$r['remote']||$o['intent']!=='CAPTURE'||count($o['purchase_units'])!==1||
            $u['custom_id']!==$id||!$matches($u['amount']))return false;
        if($o['status']==='COMPLETED'){
            $captures=$u['payments']['captures']??[];
            return count($captures)===1 && $captures[0]['status']==='COMPLETED' && $matches($captures[0]['amount']);
        }
        if($o['status']!=='APPROVED'||$i)return false;
        if(!$capture)return 'approved';
        $api($path.'/capture',(object)[],$id.'-cap');
    }
    return false;
}

function paymentCallback(string $private,array $config,array $pay):never {
    if($_SERVER['REQUEST_METHOD']!=='POST')fail(405,'Use POST.');
    $dir="$private/state";
    umask(0077);
    if(!is_dir($dir)&&!mkdir($dir,0700)&&!is_dir($dir))fail(503,'Check private folder permissions.');
    limitRequests($dir,'callbacks',240);
    $raw=file_get_contents('php://input',false,null,0,1000001);
    $event=json_decode($raw,false,64);
    if(!is_object($event)||strlen($raw)>1000000)fail(400,'Invalid payment response.');
    $action=$_GET['payment'];
    $customer=$action==='return';
    if($customer){
        $id=$event->id??'';
    }else{
        if(!in_array($action,['stripe','paypal'],true)||!in_array($pay['provider'],['both',$action],true))fail(404,'Unknown provider.');
        [$id,$remote]=paymentEvent($action,gateway($action,$pay['live'],$config),$config,$raw,$event);
        if(!is_string($id)||!preg_match('/^[a-f0-9-]{36}$/iD',$id))respond(200,['ignored'=>true]);
    }
    if(!is_string($id))fail(400,'Invalid order.');
    [$path,$lock,$records]=orderState($dir,$id);
    $r=&$records[$id];
    if(empty($r['remote'])||$r['live']!==$pay['live']||($customer?
        (!is_string($event->secret??null)||!hash_equals($r['secret'],$event->secret)):
        ($r['provider']!==$action||$r['remote']!==$remote))){
        if($customer)fail(404,'Check payment reference.');
        respond(200,['ignored'=>true]);
    }
    if(empty($r['paid'])){
        if(!verifiedPayment($r,gateway($r['provider'],$r['live'],$config),$id))respond($customer?202:503,['pending'=>true]);
        $r['paid']=$r['hold']=true;
        unset($r['link']);
        saveState($path,$records);
    }
    if($r['hold']&&!fulfilPayment($dir,$config,$id,$path,$records))
        respond($customer?200:503,$customer?['paid'=>true,'held'=>true,'live'=>$r['live']]:['retry'=>true]);
    respond(200,$customer?['paid'=>true]+$r['result']:['ok'=>true]);
}

function fulfilPayment(string $dir,array $config,string $id,string $path,array &$records):bool {
        $r=&$records[$id];
        $body=json_decode($r['request'],false,32,JSON_THROW_ON_ERROR);
        try{
            $result=deliverOrder($r['form'],$config,$dir,$body,$path,$records,validateAnswers($r['form'],$body->answers),
                ($r['live']?'Paid':'Test payment').' · '.$r['provider'].' '.$r['currency'].' '.$r['amount'].' · '.$r['remote']);
        }catch(Throwable $e){
            return false;
        }
        $r['result']=$result+['success'=>$r['form']['success'],'live'=>$r['live'],'total'=>$r['currency'].' '.$r['amount']];
        $r['hold']=false;
        unset($r['request'],$r['form']);
        saveState($path,$records);
        return true;
}
