// Same-origin Terra Forms receiver. The Desk key stays on the PHP server.
const endpoint = '/website-quote/submit.php'
const form = document.querySelector('#request')
const button = form.querySelector('button')
const statusLine = document.querySelector('#status')
let attempt
let sent = false

async function post(url, body, signal) {
  const response = await fetch(url, {
    method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store', signal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!response.ok) throw Error('Delivery unavailable')
  return response.json()
}

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (button.disabled || sent) return
  const data = new FormData(form)
  const value = name => String(data.get(name) || '').trim()
  const answers = {
    first_name: value('first_name'), last_name: value('last_name'), email: value('email'),
    service: 'Other',
    details: [
      'Terra Forms — Professional installation quote',
      value('kind'),
      value('site') && 'Website: ' + value('site'),
      value('notes'),
    ].filter(Boolean).join('\n'),
  }
  const signature = JSON.stringify(answers)
  button.disabled = true
  statusLine.className = ''
  statusLine.textContent = 'Sending your request…'
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 25000)
  try {
    if (attempt?.signature !== signature)
      attempt = { signature, submissionId: crypto.randomUUID() }
    const session = await post(endpoint + '?start=1', {}, controller.signal)
    if (!session.proof || session.siteKey || !Number.isInteger(session.delay) ||
        session.delay < 0 || session.delay > 15) throw Error('Unexpected receiver')
    await new Promise(resolve => setTimeout(resolve, session.delay * 1000 + 150))
    const result = await post(endpoint, {
      answers, submissionId: attempt.submissionId, proof: session.proof,
      website_check: value('website_check'),
    }, controller.signal)
    if (result.received !== true) throw Error('Delivery unconfirmed')
    sent = true
    form.reset()
    form.hidden = true
    document.querySelector('h2').textContent = 'Thank you'
    statusLine.textContent = 'Your installation request has been received. Terra Connect will email you about your quote.'
  } catch {
    statusLine.className = 'error'
    statusLine.textContent = 'We couldn’t confirm delivery. Try again with the same details or email hello@terraconnect.co.uk.'
  } finally {
    clearTimeout(timer)
    button.disabled = sent
    statusLine.focus()
  }
})
button.disabled = false
