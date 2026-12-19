let vaultKey = '',
  mode = '',
  mfa = false,
  enrolling = false,
  locking = false
function showField(id, show) {
  const el = $(id)
  el.closest('label').hidden = !show
  el.disabled = !show
  if (!show) el.value = ''
}
function screen(next) {
  mode = next
  const setup = mode === 'register',
    reset = mode === 'recover'
  $('access').hidden = false
  $('hint').textContent = setup
    ? 'Create one administrator for this installation. Your setup code works once and expires seven days after download.'
    : reset
      ? 'Use a saved recovery code and a new password. If two-factor authentication is on, enter your authenticator code too. Recovery closes sessions and revokes connected managers.'
      : 'Sign in to manage your forms. Leave the two-factor field empty if you haven’t enabled it.'
  $('enter').textContent = setup ? 'Create administrator' : reset ? 'Reset password' : 'Sign in'
  $('passLabel').textContent =
    mode === 'login' ? 'Password' : 'New password · at least 15 characters'
  $('pass').autocomplete = mode === 'login' ? 'current-password' : 'new-password'
  $('pass').value = $('pin').value = ''
  $('pin').placeholder = reset
    ? 'Six-digit authenticator code'
    : 'Authenticator or unused recovery code'
  showField('code', setup)
  showField('recovery', reset)
  showField('pin', !setup)
  $('forgot').hidden = setup
  $('forgot').textContent = reset ? 'Back to sign in' : 'Forgot password?'
  note('')
}
$('forgot').onclick = () => screen(mode === 'login' ? 'recover' : 'login')
function hideSecret() {
  $('secretPanel').hidden = true
  $('secretText').textContent = ''
  $('qr').hidden = true
  $('qr').width = 0
  enrolling = false
  if (primary) factorLabel()
}
function reveal(title, help, text) {
  hideSecret()
  $('secretTitle').textContent = title
  $('secretHelp').textContent = help
  $('secretText').textContent = text
  $('secretPanel').hidden = false
  $('secretPanel').scrollIntoView({ block: 'start' })
}
$('dismiss').onclick = hideSecret
function codes(list) {
  reveal(
    'Save your recovery codes',
    'Save these eight codes in a private password manager now. Each code works once. You won’t see them again. A code can replace a lost authenticator at sign-in or reset a password. Keep two available for a lost phone.',
    list.join('\n'),
  )
}
function enroll(data) {
  reveal(
    'Scan with your authenticator',
    'Use Google Authenticator or another TOTP app. Scan this QR code or enter the key below. Confirm with a six-digit code within five minutes.',
    data.seed,
  )
  const matrix = qrcode(0, 'M')
  matrix.addData(
    'otpauth://totp/Terra%20Forms:' +
      encodeURIComponent(data.email) +
      '?secret=' +
      data.seed +
      '&issuer=Terra%20Forms&digits=6&period=30',
  )
  matrix.make()
  const qr = $('qr'),
    n = matrix.getModuleCount(),
    size = 5
  qr.width = qr.height = (n + 8) * size
  const ctx = qr.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, qr.width, qr.height)
  ctx.fillStyle = '#071627'
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      if (matrix.isDark(i, j)) ctx.fillRect((j + 4) * size, (i + 4) * size, size, size)
  qr.hidden = false
  enrolling = true
  factorLabel()
  $('verify').focus({ preventScroll: true })
}
$('access').onsubmit = async (e) => {
  e.preventDefault()
  if ($('enter').disabled) return
  $('enter').disabled = $('forgot').disabled = true
  note('Checking…')
  try {
    const auth = await call({ url: home }, mode, {
      email: $('email').value,
      password: $('pass').value,
      pin: $('pin').value.trim(),
      recovery: $('recovery').value.trim(),
      setup: $('code').value.trim(),
    })
    session = auth.session
    vaultKey = auth.vaultKey
    $('access').reset()
    if (auth.codes) codes(auth.codes)
    await run('open')
  } catch (e) {
    note(e.message)
    $('pin').value = ''
  } finally {
    $('enter').disabled = $('forgot').disabled = false
  }
}
call({ url: home }, 'status')
  .then((data) => screen(data.registered ? 'login' : 'register'))
  .catch((e) => note(e.message + ' Reload to try again.'))
function lockDashboard() {
  if (locking) return
  locking = true
  $('embedDialog').close()
  document.querySelector('main').hidden = true
  hideSecret()
  for (const f of new Set([primary, ...forms])) {
    if (!f?.code) continue
    fetch(endpoint(f.url), {
      method: 'POST',
      keepalive: true,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'logout', code: f.code }),
    }).catch(() => {})
  }
  vaultKey = session = ''
  location.reload()
}
function factorLabel() {
  $('factor').textContent = enrolling
    ? 'Confirm two-factor authentication'
    : mfa
      ? 'Turn off two-factor authentication'
      : 'Set up two-factor authentication'
  showField('verify', mfa || enrolling)
  $('factorHint').hidden = !mfa
  showField('currentPass', !enrolling)
  $('dismiss').textContent = enrolling ? 'Cancel setup' : 'Done'
}
async function refreshSecurity() {
  const s = await call(primary, 'security')
  mfa = s.mfa
  $('summary').textContent =
    s.email +
    ' · Two-factor authentication ' +
    (mfa ? 'on' : 'off (optional)') +
    ' · ' +
    s.count +
    ' recovery codes left · ' +
    s.sessions +
    ' sessions · ' +
    s.managers +
    ' linked managers'
  $('log').replaceChildren()
  for (const row of s.audit)
    element(
      $('log'),
      'li',
      new Date(row.at * 1000).toLocaleString() + ' · ' + row.role + ' · ' + row.event,
    )
  factorLabel()
  $('security').hidden = false
}
function clearSettings() {
  hideSecret()
  $('currentPass').value = $('verify').value = $('nextPass').value = ''
  $('security').hidden = true
}
$('closeSecurity').onclick = clearSettings
$('owner').onclick = () => {
  if (!$('security').hidden) return clearSettings()
  secure('security')
}
async function secure(action) {
  if (busy) return
  busy = true
  $('hub').inert = true
  note('Checking…')
  try {
    if (action === 'security') {
      await refreshSecurity()
      note('')
      return
    }
    const data = await call(primary, action, {
      password: $('currentPass').value,
      pin: $('verify').value.trim(),
      next: $('nextPass').value,
    })
    if (action === 'logoutAll') return lockDashboard()
    hideSecret()
    $('currentPass').value = $('verify').value = $('nextPass').value = ''
    if (data.codes) codes(data.codes)
    await refreshSecurity()
    if (data.pair)
      reveal(
        'Link this form',
        'In your main dashboard, choose Link form and enter this address and one-time code within five minutes. Only share it with a manager you trust.',
        home + '\n' + data.pair,
      )
    if (data.seed) enroll(data)
    note(data.ok ? 'Security settings updated.' : '')
  } catch (e) {
    note(e.message + ' If two-factor authentication is on, use a fresh code.')
    $('verify').value = ''
  } finally {
    busy = false
    $('hub').inert = false
  }
}
$('factor').onclick = () => {
  if (enrolling || !mfa || confirm('Turn off two-factor authentication?'))
    secure(enrolling ? 'finishMfa' : mfa ? 'disableMfa' : 'beginMfa')
}
$('makePair').onclick = () => secure('pairToken')
$('change').onclick = () => secure('changePassword')
$('replaceCodes').onclick = () => {
  if (confirm('Replace all previous recovery codes?')) secure('newCodes')
}
$('revoke').onclick = () => {
  if (confirm('Disconnect every manager linked to this installation?')) secure('revokeManagers')
}
$('logoutAll').onclick = () => {
  if (confirm('Sign out every device on this installation, including this browser?'))
    secure('logoutAll')
}
