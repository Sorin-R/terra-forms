<?php
declare(strict_types=1);

function validDate(string $format, string $value): bool {
    $date = DateTimeImmutable::createFromFormat('!' . $format, $value);
    return $date && $date->format($format) === $value;
}

function singleValue(array $field, string $value): bool {
    if (str_contains($value, "\0") || trim($value) === '') return false;
    $type = $field['type'];
    if ($type === 'textarea') return mb_strlen($value, 'UTF-8') <= 12000;
    if (strpbrk($value, "\r\n") !== false || mb_strlen($value, 'UTF-8') > 500) return false;
    return (bool) match ($type) {
        'text', 'hidden' => true,
        'email' => strlen($value) <= 254 && filter_var($value, FILTER_VALIDATE_EMAIL),
        'url' => filter_var($value, FILTER_VALIDATE_URL) && in_array(strtolower(parse_url($value, PHP_URL_SCHEME)), ['http','https'], true),
        'tel' => preg_match('/^[+() .0-9-]{5,45}$/D', $value) && preg_match_all('/[0-9]/', $value) >= 5,
        'number' => strlen($value) <= 40 && preg_match('/^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/D', $value) && is_finite((float)$value),
        'range' => preg_match('/^\d{1,3}$/D', $value) && (int)$value <= 100,
        'date' => validDate('Y-m-d', $value),
        'month' => validDate('Y-m', $value),
        'time' => validDate('H:i', $value),
        'datetime-local' => validDate('Y-m-d\TH:i', $value),
        'week' => preg_match('/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/D', $value),
        'color' => preg_match('/^#[a-f0-9]{6}$/iD', $value),
        'rating' => preg_match('/^[1-5]$/D', $value),
        'select', 'radio' => in_array($value, $field['options'], true),
        'checkbox' => $value === 'yes',
        default => false,
    };
}

function attachment(string $value): array {
    $types = ['application/pdf'=>['pdf',"%PDF-"],'image/png'=>['png',"\x89PNG\r\n\x1a\n"],'image/jpeg'=>['jpg',"\xff\xd8\xff"]];
    foreach ($types as $mime => [$extension, $signature]) {
        $prefix = "data:$mime;base64,";
        if (!str_starts_with($value, $prefix)) continue;
        $encoded = substr($value, strlen($prefix));
        $bytes = base64_decode($encoded, true);
        if ($bytes !== false && strlen($bytes) <= 1048576 && str_starts_with($bytes, $signature) && base64_encode($bytes) === $encoded) {
            return [$bytes, "attachment.$extension", $mime];
        }
    }
    fail(422, 'Upload a PDF, JPEG or PNG up to 1 MB.');
}

function matchesRule(array $rule, array $active, stdClass $answers): bool {
    $source = $rule['source'];
    if (!isset($active[$source])) return false;
    $answer = $answers->{$source} ?? [];
    $values = array_map('trim', is_array($answer) ? $answer : [$answer]);
    $value = $rule['value'];
    if ($rule['op'] === 'empty') return !$values;
    if (!$values) return false;
    return match ($rule['op']) {
        'filled' => true,
        'is' => in_array($value, $values, true),
        'not' => !in_array($value, $values, true),
        'contains' => (bool)array_filter($values, fn($v)=>str_contains($v,$value)),
        'gt' => (float)$values[0] > (float)$value,
        'lt' => (float)$values[0] < (float)$value,
        default => false,
    };
}

function estimatePrice(array $q, array $fields, stdClass $answers, array &$lines, ?array &$breakdown): string {
    $units = static function(string $s): int {
        if (!preg_match('/^\d{1,6}(?:\.\d{1,2})?$/D',$s)) fail(422,'Check the configured prices.');
        $parts=explode('.',$s);
        return (int)$parts[0]*100 + (int)str_pad($parts[1]??'',2,'0');
    };
    $money = static fn($n)=>$q['currency'].' '.number_format(intdiv($n,100),0,'.',',').'.'.str_pad((string)($n%100),2,'0',STR_PAD_LEFT);
    $subtotal=$units($q['base']);
    $items=[];
    if ($subtotal) {
        $lines[]='Base price: '.$money($subtotal);
        $items[]=['Base price',$money($subtotal)];
    }
    $byKey=array_column($fields,null,'key');
    foreach ($q['rates'] as $rate) {
        $key=$rate['key'];
        if (!isset($answers->$key)) continue;
        $values=(array)$answers->$key;
        $field=$byKey[$key];
        $unit=in_array($field['type'],['number','range'],true);
        if ($unit && !preg_match('/^\d{1,4}$/D',$values[0])) fail(422,'Use a whole quantity from 0 to 9999 for '.$field['label'].'.');
        $option=$rate['option']!==''?$rate['option']:'yes';
        $count=$unit?(int)$values[0]:(int)in_array($option,$values,true);
        if (!$count) continue;
        $price=$units($rate['price'])*$count;
        $subtotal+=$price;
        if ($subtotal>99999999999) fail(422,'This estimate is too large. Reduce the quantities.');
        $label=($rate['option']!==''?$option:$field['label']).($unit?' × '.$count:'');
        $items[]=[$label,$money($price)];
        $lines[]=$label.': '.$money($price);
    }
    $discount=intdiv($subtotal*$units($q['discount'])+5000,10000);
    $tax=intdiv(($subtotal-$discount)*$units($q['tax'])+5000,10000);
    if ($discount) $lines[]='Discount: −'.$money($discount);
    if ($tax) $lines[]='Tax: '.$money($tax);
    $total=$money($subtotal-$discount+$tax);
    $breakdown=['items'=>$items,'subtotal'=>$money($subtotal),'discount'=>$discount?'−'.$money($discount):'','tax'=>$tax?$money($tax):''];
    $lines[]='Estimated total: '.$total;
    return $total;
}

// Validate the published definition, never a list of field names supplied by a browser.
function validateAnswers(array $form, stdClass $answers): array {
    $remaining = (array)$answers;
    $values = [];
    $active = [];
    $lines = [];
    $upload = null;
    foreach ($form['fields'] as $f) {
        $key = $f['key'];
        $type = $f['type'];
        if (in_array($type, ['heading','note'], true)) continue;
        $error = 'Check ' . $f['label'] . '.';
        if (isset($f['when'])) {
            $conditions = $f['when'];
            $matches = array_map(fn($rule)=>matchesRule($rule, $active, $answers), $conditions['rules']);
            $visible = $conditions['match']==='any' ? in_array(true,$matches,true) : !in_array(false,$matches,true);
            if (!$visible) {
                if (array_key_exists($key, $remaining)) fail(422, $error);
                continue;
            }
        }
        $active[$key] = true;
        if (!array_key_exists($key, $remaining)) {
            if ($f['required']) fail(422, $error);
            continue;
        }
        $v = $remaining[$key];
        unset($remaining[$key]);
        if (in_array($type, ['multiple','checks'], true)) {
            if (!is_array($v) || !$v || count($v) > count($f['options'])) fail(422, $error);
            foreach ($v as $item) {
                if (!is_string($item) || !in_array($item, $f['options'], true)) fail(422, $error);
            }
            if (count(array_unique($v)) !== count($v)) fail(422, $error);
            $text = implode(', ', $v);
        } elseif ($type === 'file' && is_string($v)) {
            $upload = attachment($v);
            $text = $upload[1];
        } else {
            if (!is_string($v) || !singleValue($f, $v)) fail(422, $error);
            $text = trim($v);
        }
        $values[$key] = $text;
        $lines[] = $f['label'] . ': ' . $text;
    }
    $breakdown=null;
    $estimate=isset($form['quote'])?estimatePrice($form['quote'],$form['fields'],$answers,$lines,$breakdown):null;
    $details = implode("\n", $lines);
    if ($remaining || !$lines || mb_strlen($details, 'UTF-8') > 20000) fail(422, 'Check the submitted fields.');
    return [$details, $upload, $values,$estimate,$breakdown];
}
