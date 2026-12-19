<?php
declare(strict_types=1);

function activityLog(string $dir):array {
    $path="$dir/activity.json";
    $data=is_file($path)?openRecord(file_get_contents($path),basename($path)):['keep'=>false,'rows'=>[]];
    $rows=array_values(array_filter($data['rows'],fn($v)=>$v['created']>(time()-2592000)*1000));
    if(count($rows)!==count($data['rows'])){
        $data['rows']=$rows;
        savePrivate($path,$data);
    }
    return $data;
}

function recordDelivery(array $form,string $id,array $record,string $details):void {
    try{
        $lock=lockFile(__DIR__.'/activity.lock');
        $data=activityLog(__DIR__);
        $row=[
            'id'=>$id,'created'=>($record['created']??($record['expires']-3600))*1000,'delivery'=>$form['delivery'],
            'sent'=>!empty($record['sent']),'forwarded'=>!empty($record['forwarded']),
            'confirmation'=>$record['confirmation']??null,'details'=>$data['keep']?$details:null
        ];
        $rows=array_values(array_filter($data['rows'],fn($v)=>$v['id']!==$id));
        array_unshift($rows,$row);
        $data['rows']=array_slice($rows,0,200);
        savePrivate(__DIR__.'/activity.json',$data);
    }catch(Throwable $e){
        error_log('Manager activity could not be recorded. Check private folder permissions.');
    }
}

function manageForms(string $action,array $request):never {
    if(in_array($action,['links','saveLinks'],true)){
        $path=__DIR__.'/links.json';
        $old=is_file($path)?json_decode(file_get_contents($path),true,4,JSON_THROW_ON_ERROR)['vault']:'';
        if($action==='links')result(200,['vault'=>$old]);
        $vault=$request['vault']??null;
        if(($request['previous']??null)!==$old)fail(409,'Links changed. Lock and reopen the manager.');
        if(!is_string($vault)||strlen($vault)>65536||!preg_match('~^[a-zA-Z0-9+/=]{40,}$~D',$vault))fail(422,'Invalid encrypted links.');
        saveState($path,['vault'=>$vault]);
        result(200,['saved'=>true]);
    }
    $lock=lockFile(__DIR__.'/activity.lock');
    $data=activityLog(__DIR__);
    if($action==='retention'){
        if(!is_bool($request['keep']??null))fail(422,'Choose whether to keep answers.');
        $data['keep']=$request['keep'];
        if(!$data['keep'])foreach($data['rows'] as $i=>$row)$data['rows'][$i]['details']=null;
        savePrivate(__DIR__.'/activity.json',$data);
    }
    foreach($data['rows'] as $i=>$row){
        if($action==='entry'&&$row['id']===($request['id']??null))result(200,['details'=>$row['details']]);
        $data['rows'][$i]['available']=!empty($row['details']);
        unset($data['rows'][$i]['details']);
    }
    if($action==='entry')fail(404,'Submission no longer available.');
    result(200,$data);
}

