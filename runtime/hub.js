// Manager connections are made directly by the owner's browser.
const home = location.origin + location.pathname
let primary,
  forms = [],
  vault = '',
  view = 'Forms',
  visible = 12,
  busy = false,
  active = home,
  timer
const destination = {
  email: 'Email',
  both: 'Terra Desk + email',
  desk: 'Terra Desk',
  custom: 'API',
}
const tell = (text) => ($('managerMessage').textContent = text)
const button = (parent, label, fn, cls = '') => {
  const b = element(parent, 'button', label, cls)
  b.type = 'button'
  b.onclick = fn
  return b
}
function endpoint(value) {
  const u = new URL(value, home)
  if (
    (u.protocol !== 'https:' &&
      !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) ||
    u.search ||
    u.hash ||
    u.username ||
    u.password ||
    !(u.pathname === '/maintain' || /^\/[a-zA-Z0-9_-]+\/maintain\.php$/.test(u.pathname))
  )
    throw Error('Use the full HTTPS maintenance address from Install.')
  return u.href
}
async function call(form, action, extra = {}) {
  if (primary && form.url !== home && action !== 'logout') await call(primary, 'checkSession')
  const res = await fetch(endpoint(form.url), {
    method: 'POST',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    credentials: 'omit',
    signal: AbortSignal.timeout(25000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, code: form.code, revision: form.revision, ...extra }),
  })
  if (res.status === 401 && form.url === home) lockDashboard()
  if (!res.ok) {
    const error = await res.json().catch(() => ({}))
    throw Error(
      res.status === 409
        ? 'The form changed. Lock and reopen the dashboard.'
        : form.url === home && typeof error.error === 'string'
          ? error.error
          : 'Check the other form’s address, pairing code and access settings.',
    )
  }
  return res.json()
}
async function seal(data, decode = false) {
  const bytes = new TextEncoder()
  const raw = await crypto.subtle.importKey('raw', bytes.encode(vaultKey), 'HKDF', false, [
    'deriveKey',
  ])
  const key = await crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: bytes.encode(home),
      info: bytes.encode('terra-forms-manager-v1'),
    },
    raw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
  if (decode) {
    const b = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    return JSON.parse(
      new TextDecoder().decode(
        await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12)),
      ),
    )
  }
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const buf = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes.encode(JSON.stringify(data))),
  )
  if (buf.length > 48000) throw Error('Connection list is full.')
  return btoa(String.fromCharCode(...iv, ...buf))
}
async function saveLinks(next) {
  const encoded = await seal(next.slice(1).map(({ url, grant }) => ({ url, grant })))
  await call(primary, 'saveLinks', { vault: encoded, previous: vault })
  forms = next
  vault = encoded
  $('scope').value = ''
  $('query').value = ''
  choose('Forms')
}
async function loadForm(f, info) {
  const data = info || (await call(f, 'open'))
  if (!data.manager) throw Error('Use an installation with Terra Forms Manager 3.2 or later.')
  Object.assign(f, {
    info: data,
    title: data.title,
    revision: data.revision,
    offline: false,
    rows: [],
    payments: [],
    partial: false,
  })
  const [log, payments] = await Promise.allSettled([
    call(f, 'activity'),
    data.payments ? call(f, 'payments') : { rows: [] },
  ])
  if (log.status === 'fulfilled') {
    f.rows = log.value.rows
    f.keep = log.value.keep
  } else {
    f.keep = undefined
    f.partial = true
  }
  if (payments.status === 'fulfilled') f.payments = payments.value.rows
  else f.partial = true
}
async function task(fn) {
  if (busy) return
  busy = true
  $('hub').inert = true
  $('tools').inert = true
  tell('Updating…')
  try {
    await fn()
    if ($('managerMessage').textContent === 'Updating…') tell('')
  } catch (e) {
    tell(
      e instanceof TypeError
        ? 'Could not connect. Check the address and allowed manager origin.'
        : e.message,
    )
  } finally {
    busy = false
    $('hub').inert = false
    $('tools').inert = false
  }
}
function closePair() {
  $('otherCode').value = ''
  $('address').value = ''
  $('pair').hidden = true
}
function choose(tab) {
  view = tab
  visible = 12
  $('query').value = ''
  $('scope').value = ''
  renderHub()
}
function selectForm(f, showPayments = false) {
  if (f.offline || !f.info) return
  active = f.url
  session = f.code
  revision = f.revision
  $('title').textContent = f.info.summary
  $('info').textContent =
    new URL(f.url).host + new URL(f.url).pathname + ' · Version ' + revision.slice(0, 10)
  $('tools').hidden = false
  $('restore').hidden = !f.info.previous
  $('old').textContent = f.info.previous || ''
  $('ledger').hidden = !f.info.payments
  $('history').hidden = true
  $('refresh').textContent = 'View payments'
  $('refSearch').value = ''
  $('file').value = ''
  $('review').textContent = ''
  update = null
  $('apply').disabled = true
  rows = []
  filter = 'all'
  page = 0
  $('orders').replaceChildren()
  if (showPayments) showPaymentPanel(f)
  renderHub()
  $('tools').scrollIntoView({ behavior: 'smooth' })
}
function showPaymentPanel(f) {
  $('refresh').textContent = 'Refresh'
  $('history').hidden = false
  $('feedback').textContent = ''
  rows = f.payments
  renderPayments()
}
function deliveryStatus(r) {
  const out = []
  if (r.delivery !== 'email')
    out.push(
      (r.delivery === 'custom' ? 'API' : 'Terra Desk') +
        (r.forwarded ? ' received' : ' unconfirmed'),
    )
  if (['email', 'both'].includes(r.delivery))
    out.push(r.sent ? 'Email accepted' : 'Email unconfirmed')
  if (r.confirmation) out.push('Customer email ' + r.confirmation)
  return out.join(' · ')
}
function attention(r) {
  return (
    (r.delivery !== 'email' && !r.forwarded) ||
    (['email', 'both'].includes(r.delivery) && !r.sent) ||
    r.confirmation === 'unavailable'
  )
}
const stamp = (v) =>
  new Date(v).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
function renderHub() {
  const all = forms.filter((f) => !f.offline)
  const entries = all.flatMap((f) => f.rows.map((row) => ({ f, row })))
  const payments = all.flatMap((f) => f.payments.map((row) => ({ f, row })))
  const needs = entries.filter(({ row }) => attention(row))
  const problems = forms.filter((f) => f.offline || f.partial)
  $('problems').textContent = problems.length
    ? 'Some records are unavailable. Totals include loaded records only. Refresh after checking the affected forms.'
    : ''
  $('stats').replaceChildren()
  for (const [name, count, tab] of [
    ['Forms', forms.length, 'Forms'],
    ['Submissions', entries.length, 'Submissions'],
    [
      payments.some(({ row }) => !row.live && ['held', 'delivered'].includes(row.status))
        ? 'Paid incl. tests'
        : 'Paid orders',
      payments.filter(({ row }) => ['held', 'delivered'].includes(row.status)).length,
      'All payments',
    ],
    ['Delivery issues', needs.length, 'Delivery log'],
  ]) {
    const b = button($('stats'), '', () => {
      choose(tab)
      if (name === 'Delivery issues') {
        $('query').value = 'issue'
        renderHub()
      }
    })
    element(b, 'span', name)
    element(b, 'b', String(count))
  }
  $('nav').replaceChildren()
  for (const name of ['Forms', 'Submissions', 'All payments', 'Delivery log', 'Settings']) {
    const b = button($('nav'), name, () => choose(name))
    b.setAttribute('aria-pressed', String(view === name))
  }
  const scope = $('scope'),
    previous = scope.value
  scope.replaceChildren(new Option('All forms', ''))
  for (const f of forms) scope.add(new Option(f.title || new URL(f.url).pathname, f.url))
  scope.value = forms.some((f) => f.url === previous) ? previous : ''
  scope.hidden = view === 'Forms'
  $('find').hidden = view === 'Settings'
  $('prefs').hidden = view !== 'Settings'
  $('results').replaceChildren()
  $('retention').replaceChildren()
  $('more').hidden = true
  const q = $('query').value.trim().toLowerCase()
  const match = (...args) => args.join(' ').toLowerCase().includes(q)
  if (view === 'Forms' || view === 'Settings') {
    for (const f of forms) {
      if (view === 'Forms' && !match(f.title, f.url, f.info?.delivery)) continue
      const card = element(
        $(view === 'Forms' ? 'results' : 'retention'),
        'div',
        '',
        f.url === active ? 'tile chosen' : 'tile',
      )
      const line = element(card, 'div', '', 'strip')
      element(line, 'strong', f.title || 'Unavailable form')
      element(
        line,
        'span',
        f.offline
          ? 'Offline'
          : f.partial
            ? 'Incomplete data'
            : f === primary
              ? 'Main form'
              : f.url === active
                ? 'Selected'
                : 'Connected',
        f.offline || f.partial ? 'flag warn' : 'flag',
      )
      element(card, 'span', f.url, 'caption')
      if (f !== primary && !f.offline)
        element(
          card,
          'span',
          Number.isSafeInteger(f.connectedAt)
            ? 'Connected since ' + new Date(f.connectedAt * 1000).toLocaleDateString('en-GB', {
                day: 'numeric', month: 'short', year: 'numeric',
              }) + ' · No expiry'
            : 'Update this form’s Manager to keep its connection without expiry.',
          'meta',
        )
      if (!f.offline && view === 'Forms') {
        element(
          card,
          'span',
          (destination[f.info.delivery] || '') +
            ' · ' +
            f.rows.length +
            (f.rows.length === 1 ? ' submission' : ' submissions') +
            (f.info.payments
              ? ' · ' + f.payments.length + (f.payments.length === 1 ? ' checkout' : ' checkouts')
              : ''),
          'meta',
        )
        button(card, 'Manage form', () => selectForm(f))
        if (f.info.access === 'web') button(card, 'Embed form', () => openEmbed(f), 'quiet')
        button(
          card,
          'View entries',
          () => {
            choose('Submissions')
            scope.value = f.url
            renderHub()
          },
          'quiet',
        )
      }
      if (view === 'Settings') {
        if (!f.offline && typeof f.keep === 'boolean') {
          const b = button(
            card,
            f.keep ? 'Stop and erase saved answers' : 'Save future answers',
            () =>
              task(async () => {
                if (
                  !confirm(
                    f.keep
                      ? 'Erase saved answers for this form and stop saving new ones? Delivery records remain.'
                      : 'Store future answers privately on this form’s server? Check your privacy notice first.',
                  )
                )
                  return
                const data = await call(f, 'retention', { keep: !f.keep })
                f.keep = data.keep
                f.rows = data.rows
                renderHub()
                tell('Answer storage updated.')
              }),
          )
          b.title = 'Change answer storage'
        }
        if (f !== primary)
          button(
            card,
            'Disconnect',
            () =>
              task(async () => {
                if (!confirm('Disconnect ' + (f.title || f.url) + ' from this Manager? The form will keep receiving submissions. You’ll need a new pairing code to reconnect.'))
                  return
                if (f.url === active) selectForm(primary)
                await saveLinks(forms.filter((x) => x !== f))
                try {
                  if (f.offline) f.code = (await call(f, 'connect', { grant: f.grant })).session
                  await call(f, 'unpair')
                  tell('Form disconnected.')
                } catch {
                  tell(
                    'Removed here only. To finish disconnecting, open Security on the other form and choose Revoke managers.',
                  )
                }
              }),
            'quiet',
          )
      }
    }
    if (view === 'Forms' && !$('results').childElementCount)
      element($('results'), 'p', 'No matching forms.')
    return
  }
  const paying = view === 'All payments'
  const matches = (paying ? payments : entries)
    .filter(
      ({ row: r, f }) =>
        (!scope.value || scope.value === f.url) &&
        match(
          f.title,
          r.id,
          r.provider,
          r.total,
          r.status,
          paying ? '' : attention(r) ? 'issue' : 'delivered',
        ),
    )
    .sort((a, b) => b.row.created - a.row.created)
  if (!matches.length)
    element(
      $('results'),
      'p',
      scope.value || q ? 'No matching records.' : 'No records yet. New activity will appear here.',
    )
  for (const { row: r, f } of matches.slice(0, visible)) {
    const card = element($('results'), 'div', '', 'tile')
    const top = element(card, 'div', '', 'strip')
    element(top, 'strong', f.title)
    const issue = paying ? ['held', 'incomplete'].includes(r.status) : attention(r)
    element(
      top,
      'span',
      paying
        ? {
            pending: 'Unconfirmed',
            held: 'Paid · Awaiting delivery',
            delivered: 'Paid · Delivered',
            incomplete: 'Incomplete',
          }[r.status]
        : issue
          ? 'Check delivery'
          : 'Delivered',
      issue ? 'flag warn' : 'flag',
    )
    element(card, 'span', r.id.slice(0, 8).toUpperCase() + ' · ' + stamp(r.created), 'caption')
    element(
      card,
      'span',
      paying
        ? r.total +
            ' · ' +
            (r.provider === 'stripe' ? 'Stripe' : 'PayPal') +
            (r.live ? ' · Live' : ' · Test')
        : deliveryStatus(r),
      'meta',
    )
    if (paying)
      button(card, 'Open payments', () => {
        selectForm(f, true)
        $('refSearch').value = r.id
        renderPayments()
      })
    if (view === 'Submissions') {
      if (!r.available) element(card, 'span', 'Answers not retained', 'caption')
      else {
        const detail = element(card, 'div', '', 'bodycopy')
        detail.hidden = true
        const btn = button(card, 'View answers', () =>
          task(async () => {
            if (detail.hidden) {
              const data = await call(f, 'entry', { id: r.id })
              detail.textContent = data.details || 'Answers no longer available.'
            } else detail.textContent = ''
            detail.hidden = !detail.hidden
            btn.textContent = detail.hidden ? 'View answers' : 'Hide answers'
          }),
        )
      }
    }
  }
  $('more').hidden = matches.length <= visible
}
async function refreshHub(initial) {
  const rootInfo = initial || (await call(primary, 'open'))
  let saved
  try {
    const data = await call({ ...primary, revision: rootInfo.revision }, 'links')
    saved = data.vault ? await seal(data.vault, true) : []
    if (!Array.isArray(saved)) throw Error()
    for (const f of saved)
      if (f.url !== endpoint(f.url) || !/^[a-f0-9]{64}$/.test(f.grant)) throw Error()
    vault = data.vault
  } catch {
    $('linkForm').disabled = true
    throw Error(
      'Cannot open the encrypted form list. Check the original dashboard address and private storage.',
    )
  }
  const next = [primary, ...saved.map(({ url, grant }) => ({ url, grant }))]
  for (let n = 0; n < next.length; n += 4) {
    await Promise.all(
      next.slice(n, n + 4).map(async (f) => {
        try {
          if (f !== primary) {
            const previous = forms.find((old) => old.url === f.url && old.grant === f.grant)
            const auth = await call(f, 'connect', { grant: f.grant })
            f.code = auth.session
            f.connectedAt = auth.connectedAt
            if (previous?.code) await call(previous, 'logout').catch(() => {})
          }
          await loadForm(f, f === primary ? rootInfo : null)
        } catch {
          f.offline = true
        }
      }),
    )
  }
  forms = next
  $('linkForm').disabled = false
  const selected = forms.find((f) => f.url === active)
  if (!selected || selected.offline || selected.revision !== revision) {
    $('tools').hidden = true
    active = home
    session = primary.code
    revision = primary.revision
    update = null
    tell('Select an available form to use its tools.')
  } else if (!initial && !$('history').hidden) showPaymentPanel(selected)
  renderHub()
}
function armLock() {
  clearTimeout(timer)
  if (primary) timer = setTimeout(lockDashboard, 900000)
}
for (const event of ['pointerdown', 'keydown']) document.addEventListener(event, armLock)
$('more').onclick = () => {
  visible += 12
  renderHub()
}
$('scope').onchange = () => {
  visible = 12
  renderHub()
}
$('query').oninput = () => {
  visible = 12
  renderHub()
}
$('reloadHub').onclick = () => task(() => refreshHub())
$('linkForm').onclick = () => {
  $('pair').hidden = false
  $('address').focus()
}
$('pairCancel').onclick = closePair
$('pairSave').onclick = () =>
  task(async () => {
    if (!$('address').value.trim()) throw Error('Enter the other form’s maintenance address.')
    const url = endpoint($('address').value.trim())
    if (forms.some((f) => f.url === url)) throw Error('That address is already connected.')
    const code = $('otherCode').value.trim()
    if (!/^[a-f0-9]{32}$/.test(code))
      throw Error('Use a fresh pairing code from Security on the other form.')
    if (
      new URL(url).origin !== location.origin &&
      !confirm('Verify this form’s code at ' + url + '? Only continue if you control this address.')
    )
      return
    const auth = await call({ url }, 'redeem', { pair: code })
    const form = { url, grant: auth.grant, code: auth.session, connectedAt: auth.connectedAt }
    try {
      await loadForm(form)
      await saveLinks([...forms, form])
    } catch (error) {
      await call(form, 'unpair').catch(() => {})
      throw error
    }
    closePair()
    tell('Form linked. Bookmark this dashboard to manage your forms.')
  })
