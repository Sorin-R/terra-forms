import { layout, list, type Design } from './model.ts'
import fit from '../runtime/fit.js?raw'
export const browserLanguages = [
  'HTML',
  'JavaScript',
  'React / JSX',
  'Vue',
  'Angular',
  'Svelte',
  'PHP / WordPress',
  'Link',
]
export const serverLanguages = ['Node.js', 'Python', 'PHP', 'Ruby', 'cURL', 'JSON schema']
export function snippet(d: Design, url: string, lang: string) {
  const height = Math.max(400, 220 + d.fields.length * 92 + (d.payment ? 220 : 0))
  const iframe = `<iframe src="${url}" title="Enquiry form" loading="lazy" width="100%" height="${height}" style="border:0;display:block"></iframe>`
  const answers = Object.fromEntries(
    d.fields
      .filter((f) => !layout(f.type))
      .map((f) => {
        const values: Record<string, string> = {
          email: 'visitor@example.com',
          number: '10',
          tel: '+44 7700 900123',
          checkbox: 'yes',
          date: '2027-01-01',
          month: '2027-01',
          week: '2027-W01',
          time: '10:00',
          'datetime-local': '2027-01-01T10:00',
          color: '#4572bc',
          range: '50',
          rating: '5',
          url: 'https://example.com',
          file: 'data:application/pdf;base64,REPLACE_WITH_FILE',
          hidden: f.hint,
        }
        return [f.key, list(f.type) ? [f.options[0]] : values[f.type] || f.options[0] || 'Example']
      }),
  )
  const payload = JSON.stringify(answers, null, 2)
  const data = payload.replaceAll("'", "'\\''")
  switch (lang) {
    case 'HTML':
      return iframe.replace('<iframe ', '<iframe data-terra-fit ') + '\n<script>' + fit + '</script>'
    case 'Link':
      return url
    case 'JavaScript':
      return `<div id="terra-form"></div>
<script>
const frame = document.createElement("iframe")
frame.src = "${url}"
frame.title = "Enquiry form"
frame.style.cssText = "width:100%;height:${height}px;border:0"
document.getElementById("terra-form").replaceChildren(frame)
</script>`
    case 'React / JSX':
      return `export default function EnquiryForm() {
  return (${iframe.replace('style="border:0;display:block"', 'style={{ border: 0, display: "block" }}')})
}`
    case 'Vue':
      return `<template>\n  ${iframe}\n</template>`
    case 'PHP / WordPress':
      return `<?php echo '${iframe}'; ?>`
    case 'Node.js':
      return `// Server only. Reuse the submission ID for retries.
const submissionId = crypto.randomUUID()
const answers = ${payload}
const res = await fetch("${url}", {
  method: "POST", headers: {
    Authorization: "Bearer " + process.env.TERRA_FORM_KEY,
    "Content-Type": "application/json"
  }, body: JSON.stringify({ submissionId, answers })
})
if (!res.ok) throw Error(await res.text())`
    case 'Python':
      return `import json, os, uuid, urllib.request
answers = ${payload}
body = json.dumps({"submissionId": str(uuid.uuid4()), "answers": answers}).encode()
req = urllib.request.Request("${url}", data=body, headers={
    "Authorization": "Bearer " + os.environ["TERRA_FORM_KEY"],
    "Content-Type": "application/json"
})
with urllib.request.urlopen(req, timeout=20) as response:
    print(response.status)`
    case 'Ruby':
      return `require 'net/http'
require 'json'
require 'securerandom'
answers = JSON.parse('${payload.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}')
res = Net::HTTP.post(URI('${url}'), JSON.generate({submissionId: SecureRandom.uuid, answers: answers}),
  'Authorization' => "Bearer #{ENV.fetch('TERRA_FORM_KEY')}", 'Content-Type' => 'application/json')
res.value`
    case 'PHP':
      return `<?php
$answers = json_decode('${payload.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}', true);
$id = random_bytes(16);
$id[6] = chr((ord($id[6]) & 15) | 64);
$id[8] = chr((ord($id[8]) & 63) | 128);
$submissionId = vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($id), 4));
$ch = curl_init('${url}');
curl_setopt_array($ch, [
  CURLOPT_POST => true,
  CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Authorization: Bearer '.getenv('TERRA_FORM_KEY')],
  CURLOPT_POSTFIELDS => json_encode(compact('submissionId','answers')),
  CURLOPT_RETURNTRANSFER => true
]);
if (curl_exec($ch) === false || curl_getinfo($ch, CURLINFO_HTTP_CODE) !== 200) {
  throw new Exception('Form submission failed');
}`
    case 'cURL':
      return `id=$(uuidgen)
curl --fail --request POST '${url}' \\
  -H "Authorization: Bearer $TERRA_FORM_KEY" \\
  -H 'Content-Type: application/json' \\
  --data '{"submissionId":"'"$id"'","answers":${data}}'`
    case 'JSON schema':
      return `curl --fail -H "Authorization: Bearer $TERRA_FORM_KEY" '${url}'`
    default:
      return iframe
  }
}
