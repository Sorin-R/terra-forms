<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Install your form · Terra Forms</title>
<style nonce="<?= $nonce ?>">
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(ellipse at top left,#1a385b,transparent 55%),#0a1426;color:#f2f7ff;font:15px/1.55 system-ui,sans-serif;min-height:100vh}
main{width:min(640px,94%);margin:auto;padding:clamp(20px,6vh,68px) 0}
header,nav,li,footer{display:flex;align-items:center;gap:10px}
header{font-size:19px;font-weight:700;letter-spacing:-.5px}
svg{background:#b7e2ff;padding:9px;border-radius:12px}
article{background:#13233bef;border:1px solid #344965;border-radius:22px;margin:24px 0;padding:clamp(18px,5vw,36px);box-shadow:0 18px 48px #040b1730}
nav{color:#9aafc9;font-weight:600;font-size:13px;border-bottom:1px solid #304663;padding-bottom:21px;justify-content:space-between}
nav span{display:flex;align-items:center;gap:7px}
i{font-style:normal;border-radius:50%;background:#253c57;width:25px;line-height:25px;text-align:center}
[aria-current]{color:#bce6ff}
[aria-current] i{background:#bce6ff;color:#10243a}
h1{font-size:clamp(23px,5vw,29px);letter-spacing:-.8px;margin:24px 0 4px;overflow-wrap:anywhere}
p,footer{color:#bacbe1;margin:0 0 22px}
footer{font-size:13px;justify-content:center;text-align:center}
label{display:block;font-size:14px;font-weight:600;margin-top:16px}
input,select,button{font:inherit;color:inherit;border:1px solid #39516e;border-radius:10px;background:#0b182c;padding:12px;width:100%;margin-top:6px}
input,select{font-weight:400;font-size:16px}
input:read-only{color:#b5cbe3}
button{cursor:pointer;background:#263c57;font-weight:650;min-height:46px}
button:hover{filter:brightness(1.12)}
button:disabled{opacity:.6;cursor:wait}
button.primary{color:#10243a;background:#b7e2ff;border:0}
:focus-visible{outline:2px solid #9ad7ff;outline-offset:3px}
#actions{display:flex;gap:12px;margin-top:20px}
#back{width:auto;padding-inline:20px}
#notice:not(:empty){border-radius:10px;padding:12px;background:#183c44;color:#96eed7;margin-top:18px}
#notice.error:not(:empty){background:#492838;color:#ffd1d8}
small{display:block;color:#b2c6e0;margin:6px 0}
.row{display:grid;gap:12px;grid-template-columns:1fr 160px}
#review{overflow-wrap:anywhere;white-space:pre-line;line-height:2}
[hidden]{display:none}
@media(max-width:520px){.row{display:block}nav{gap:4px;font-size:12px}nav span{gap:4px}i{width:19px;line-height:19px}}
</style>
</head>
<body><main>
<header><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#163450" stroke-width="1.8" stroke-linejoin="round"><path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/></svg> Terra Forms</header>
<article>
<nav aria-label="Installation"><span aria-current="step"><i>1</i>Unlock</span><span><i>2</i>Delivery</span><span><i>3</i>Review</span></nav>
<h1 tabindex="-1">Install your form</h1>
<p id="intro">Open INSTALL-CODE.txt from your downloaded ZIP. Paste the one-time code below within 7 days of download.</p>
<form autocomplete="off" method="post">
<label id="unlock">Installation code<input id="code" type="password" required autocomplete="off" placeholder="Paste your code" spellcheck="false"></label>
<div id="fields" hidden></div>
<div id="review" hidden></div>
<div id="notice" role="status" aria-live="polite"></div>
<div id="actions"><button id="back" type="button" hidden>Edit</button><button class="primary">Unlock setup</button></div>
</form>
<noscript>Enable JavaScript to continue.</noscript>
</article>
<footer>Private setup on your server · Credentials stay out of the generator.</footer>
</main>
<script nonce="<?= $nonce ?>">
'use strict'
const $ = s => document.querySelector(s)
const form = $('form'), fields = $('#fields'), code = $('#code'), back = $('#back'), next = $('.primary')
const inputs = {}, labels = {
  STRIPE_SECRET_KEY:'Stripe secret key',STRIPE_WEBHOOK_SECRET:'Stripe webhook signing secret',
  PAYPAL_CLIENT_ID:'PayPal client ID',PAYPAL_CLIENT_SECRET:'PayPal client secret',PAYPAL_WEBHOOK_ID:'PayPal webhook ID',
  SITE_ORIGIN:'Website address', TERRA_FORM_KEY:'Incoming API key', SMTP_USER:'Mailbox login',
  TURNSTILE_SITE_KEY:'Turnstile site key', TURNSTILE_SECRET:'Turnstile secret key',
  SPAM_LIMIT:'Submissions per IP every 10 minutes', SPAM_DELAY:'Minimum time in seconds',
  SMTP_PASS:'Mailbox password', SMTP_HOST:'SMTP host', SMTP_PORT:'Secure port',
  SMTP_FROM:'Send from', MAIL_TO:'Deliver enquiries to', DESK_URL:'Terra Desk form URL',
  DESK_KEY:'Terra Desk form key', CUSTOM_URL:'Destination URL', CUSTOM_KEY:'Bearer token (optional)'
}
let step = 0, busy = false, title = '', confirmation = ''
function notice(text, error = false) {
  $('#notice').className = error ? 'error' : ''
  $('#notice').textContent = text
}
function show(n) {
  step = n
  document.querySelectorAll('nav span').forEach((el,i) => {
    if (i === Math.min(n,2)) el.setAttribute('aria-current','step')
    else el.removeAttribute('aria-current')
  })
  $('#unlock').hidden = n !== 0
  fields.hidden = n !== 1
  $('#review').hidden = n !== 2
  back.hidden = n !== 2
  $('#actions').hidden = n === 3
  $('h1').textContent = ['',title,'Review delivery','Your form is ready'][n]
  $('#intro').textContent = ['',inputs.SMTP_USER ? 'Use your email provider’s settings. Testing signs in without sending an email.' : 'Enter your private connection settings. Checking validates the format without contacting the destination.',
    'Confirm the destinations below. Finishing saves your private settings and closes setup.',
    'Setup is locked. You can remove setup.php from the public folder. Use install.txt in your ZIP to connect your website or app.'][n]
  next.textContent = ['',inputs.SMTP_USER ? 'Test connection' : 'Check settings','Finish installation','Done'][n]
  notice('')
  $('h1').focus()
}
function draw(keys, limits) {
  const row = document.createElement('div')
  row.className = 'row'
  for (const k of keys) {
    const label = document.createElement('label')
    label.textContent = labels[k]
    const el = document.createElement(k === 'SMTP_PORT' ? 'select' : 'input')
    inputs[k] = el
    if (k === 'SMTP_PORT') {
      el.add(new Option('465 · TLS','465'))
      el.add(new Option('587 · STARTTLS','587'))
    } else {
      el.type = /PASS|KEY|SECRET/.test(k) ? 'password' : /_URL$/.test(k) ? 'url' : /SMTP_FROM|MAIL_TO/.test(k) ? 'email' : 'text'
      el.autocomplete = 'off'
      el.spellcheck = false
      if (k === 'SITE_ORIGIN') { el.value = location.origin; el.readOnly = true }
      if (k === 'SPAM_LIMIT' || k === 'SPAM_DELAY') {
        el.type = 'number'
        el.min = k === 'SPAM_LIMIT' ? '1' : '0'
        el.max = k === 'SPAM_LIMIT' ? '60' : '15'
        el.value = limits[k]
      }
      if (k === 'SMTP_HOST') el.value = 'smtp.hostinger.com'
    }
    el.required = k !== 'CUSTOM_KEY'
    label.append(el)
    if (k === 'SMTP_HOST') fields.append(row)
    if (k === 'SMTP_HOST' || k === 'SMTP_PORT') row.append(label)
    else fields.append(label)
    if (k === 'TERRA_FORM_KEY') {
      const hint = document.createElement('small')
      hint.textContent = 'Paste a new 32–256 character random key and keep a copy for your calling server.'
      fields.append(hint)
    }
  }
  inputs.SMTP_USER?.addEventListener('change', () => {
    const email = inputs.SMTP_USER.value.trim()
    if (email.includes('@')) {
      if (!inputs.SMTP_FROM.value) inputs.SMTP_FROM.value = email
      if (!inputs.MAIL_TO.value) inputs.MAIL_TO.value = email
    }
  })
}
back.onclick = () => { if (!busy) show(1) }
form.onsubmit = async event => {
  event.preventDefault()
  if (busy || step === 3) return
  busy = next.disabled = back.disabled = true
  const settings = Object.fromEntries(Object.entries(inputs).map(([k,v]) => [k,v.value]))
  for (const input of Object.values(inputs)) input.disabled = true
  code.disabled = true
  notice(['Checking code…','Checking settings…','Saving settings…'][step])
  try {
    const res = await fetch(location.pathname, {
      method:'POST', redirect:'error', credentials:'omit', cache:'no-store',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:['unlock','check','finish'][step],code:code.value.trim(),settings})
    })
    const data = await res.json()
    if (!res.ok) return notice(data.error || 'Check the installation files.',true)
    if (step === 0) {
      title = data.title
      confirmation = data.confirmation
      draw(data.fields,data.limits)
      show(1)
    } else if (step === 1) {
      $('#review').textContent = Object.entries(settings).filter(([k]) => !/KEY|PASS|SECRET/.test(k))
        .map(([k,v]) => labels[k] + ' · ' + v).join('\n')
      if (inputs.SMTP_USER) $('#review').textContent += '\nCustomer confirmations · ' +
        (confirmation ? 'On, sent to the ' + confirmation + ' field' : 'Off')
      show(2)
      notice((inputs.SMTP_USER ? 'SMTP login verified. ' : '') +
        (inputs.STRIPE_SECRET_KEY||inputs.PAYPAL_CLIENT_ID?'Payment credentials are untested. Check webhooks before launch. ':'') +
        (inputs.DESK_URL || inputs.CUSTOM_URL ? 'API format checked only. ' : '') + 'No message sent.')
    } else {
      code.value = ''
      for (const input of Object.values(inputs)) input.value = ''
      fields.replaceChildren()
      $('#review').textContent = ''
      show(3)
      notice('Installation complete.')
    }
  } catch { notice('Could not confirm the result. Check your connection and reload setup.',true) }
  finally {
    busy = next.disabled = back.disabled = false
    for (const input of Object.values(inputs)) input.disabled = step === 2
    code.disabled = step !== 0
  }
}
</script>
</body></html>
