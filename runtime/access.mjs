import {
  randomBytes,
  createHmac,
  createHash,
  createCipheriv,
  createDecipheriv,
  timingSafeEqual,
  pbkdf2Sync,
} from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync, unlinkSync } from 'node:fs'
const path = (s) => new URL(s, import.meta.url)
const bytes = (n = 32) => randomBytes(n).toString('hex')
const digest = (s) => createHash('sha256').update(s).digest('hex')
const same = (a, b) =>
  typeof a === 'string' &&
  typeof b === 'string' &&
  timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)))
function key(create = false) {
  const file = path('manager/storage.key')
  if (create && !existsSync(file)) {
    mkdirSync(path('manager/'), { recursive: true, mode: 0o700 })
    writeFileSync(file, randomBytes(32), { flag: 'wx', mode: 0o600 })
  }
  return readFileSync(file)
}
export function encrypt(data, label) {
  const iv = randomBytes(12),
    c = createCipheriv('aes-256-gcm', key(true), iv)
  c.setAAD(Buffer.from(label))
  const text = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), text]).toString('base64')
}
export function decrypt(text, label) {
  const b = Buffer.from(text, 'base64'),
    c = createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12))
  c.setAAD(Buffer.from(label))
  c.setAuthTag(b.subarray(12, 28))
  return JSON.parse(Buffer.concat([c.update(b.subarray(28)), c.final()]).toString())
}
function base32(hex) {
  const bits = [...Buffer.from(hex, 'hex')].map((n) => n.toString(2).padStart(8, '0')).join('')
  return bits
    .match(/.{5}/g)
    .map((v) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(v, 2)])
    .join('')
}
function factor(a, seed, pin, now) {
  if (!/^[0-9]{6}$/.test(pin)) return false
  for (const step of [0, -1, 1]) {
    const t = Math.floor(now / 30) + step
    if (t <= (a.last || 0)) continue
    const b = Buffer.alloc(8)
    b.writeBigUInt64BE(BigInt(t))
    const h = createHmac('sha1', Buffer.from(seed, 'hex')).update(b).digest()
    const expected = String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1000000).padStart(6, '0')
    if (same(pin, expected)) {
      a.last = t
      return true
    }
  }
  return false
}
const passwordHash = (pass, salt) => pbkdf2Sync(pass, salt, 600000, 32, 'sha256').toString('hex')
const authFile = path('manager/access.enc')
const setupFile = path('maintenance.hash')
// Single-process installation. Keep each check and its state update together.
// Only legacy grants have a deadline. Preserve their original identity and pairing time.
function upgradeManagerLinks(grants, now) {
  let changed = false
  for (const [id, g] of Object.entries(grants)) {
    const valid = typeof g?.origin === 'string' && g.origin.length > 0
    if (valid && !Object.hasOwn(g, 'expires') && Number.isSafeInteger(g.connectedAt) && g.connectedAt > 0)
      continue
    changed = true
    if (valid && Number.isSafeInteger(g.expires) && g.expires > now && g.expires <= now + 90 * 86400)
      grants[id] = { origin: g.origin, connectedAt: g.expires - 90 * 86400 }
    else delete grants[id]
  }
  return changed
}

export function authorize(q, origin, local, reply, fail) {
  const now = Math.floor(Date.now() / 1000)
  const a = existsSync(authFile)
    ? decrypt(readFileSync(authFile, 'utf8'), 'access')
    : { sessions: {}, audit: [], fails: [], grants: {} }
  const str = (k) => (typeof q[k] === 'string' ? q[k] : '')
  const action = str('action'),
    token = str('code'),
    id = digest(token)
  const email = str('email').trim().toLowerCase(),
    password = str('password'),
    pin = str('pin').trim()
  const audit = (event, role = 'Owner') => {
    a.audit.unshift({ at: now, event, role })
    a.audit.length = Math.min(100, a.audit.length)
  }
  const save = () => {
    const text = encrypt(a, 'access')
    writeFileSync(path('manager/access.tmp'), text, { mode: 0o600 })
    renameSync(path('manager/access.tmp'), authFile)
  }
  const result = (data) => {
    save()
    reply(200, data)
    return false
  }
  const deny = (status = 403, message = 'Check the administrator credentials.') => {
    fail(status, message)
    return false
  }
  const attempt = () => {
    a.fails.push(now)
    audit('Sign-in or verification failed', 'Access')
    save()
    return deny()
  }
  const upgraded = upgradeManagerLinks(a.grants, now)
  for (const [k, s] of Object.entries(a.sessions))
    if (s.idle <= now || s.expires <= now || (s.grant && !Object.hasOwn(a.grants, s.grant)))
      delete a.sessions[k]
  if (upgraded) save()
  a.fails = a.fails.filter((t) => t > now - 600)
  if (action === 'status') {
    reply(200, { registered: !!a.email })
    return false
  }
  const issue = (grant = '', extra = {}) => {
    const session = bytes()
    if (Object.keys(a.sessions).length >= 32) delete a.sessions[Object.keys(a.sessions)[0]]
    a.sessions[digest(session)] = { idle: now + 900, expires: now + 28800, origin, grant }
    return result({ session, ...extra, ...(grant ? { connectedAt: a.grants[grant].connectedAt } : { vaultKey: a.vaultKey }) })
  }
  const resetCodes = () => {
    const codes = Array.from({ length: 8 }, () => bytes(12))
    a.recovery = codes.map(digest)
    return codes
  }
  const change = (pass) => {
    a.salt = bytes(16)
    a.hash = passwordHash(pass, a.salt)
  }
  const valid = (pass) => [...pass].length >= 15 && Buffer.byteLength(pass) <= 256
  const check = () =>
    password.length > 0 &&
    Buffer.byteLength(password) <= 256 &&
    same(passwordHash(password, a.salt), a.hash)
  const throttled = () => a.fails.length >= 6
  const wait = () => deny(429, 'Too many attempts. Wait ten minutes and try again.')
  if (!local && !['redeem', 'connect'].includes(action) && !a.sessions[id]?.grant) return deny()
  if (['register', 'login', 'recover', 'redeem', 'connect'].includes(action)) {
    if (throttled()) return wait()
    if (action === 'register') {
      if (a.email || !existsSync(setupFile)) return deny(410, 'Setup already completed.')
      const setup = JSON.parse(readFileSync(setupFile, 'utf8'))
      if (setup.expires <= now) return deny(410, 'Setup expired. Download a fresh installation.')
      if (!same(setup.hash, digest(str('setup')))) return attempt()
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254 || !valid(password))
        return deny(
          422,
          'Enter a valid email and a password of at least 15 characters (up to 256 bytes).',
        )
      a.email = email
      change(password)
      a.vaultKey = bytes()
      a.fails = []
      audit('Administrator created')
      const done = issue('', { codes: resetCodes() })
      try {
        unlinkSync(setupFile)
      } catch {}
      return done
    }
    if (!a.email) return deny()
    if (action === 'redeem' || action === 'connect') {
      let secret = str('grant'),
        gid = digest(secret)
      if (action === 'redeem') {
        if (!a.pair || a.pair.expires <= now || !same(a.pair.hash, digest(str('pair'))))
          return attempt()
        delete a.pair
        secret = bytes()
        gid = digest(secret)
        a.grants[gid] = { origin, connectedAt: now }
        audit('Form paired')
      } else if (!Object.hasOwn(a.grants, gid) || a.grants[gid].origin !== origin) return deny()
      return issue(gid, action === 'redeem' ? { grant: secret } : {})
    }
    if (action === 'recover' && email !== a.email) return attempt()
    if (action === 'recover') {
      const i = a.recovery.indexOf(digest(str('recovery').trim()))
      if (i < 0 || !valid(password) || (a.seed && !factor(a, a.seed, pin, now))) return attempt()
      a.recovery.splice(i, 1)
      a.sessions = {}
      a.grants = {}
      delete a.pair
      delete a.pending
      change(password)
      audit('Password recovered')
    } else {
      if (!check() || email !== a.email) return attempt()
      if (a.seed && !factor(a, a.seed, pin, now)) {
        const i = a.recovery.indexOf(digest(pin))
        if (i < 0) return attempt()
        a.recovery.splice(i, 1)
        audit('Recovery code used')
      }
      audit('Signed in')
    }
    a.fails = []
    return issue()
  }
  const session = a.sessions[id]
  if (!session || session.origin !== origin) return deny(401, 'Session expired. Sign in again.')
  session.idle = now + 900
  if (action === 'logout') {
    delete a.sessions[id]
    audit('Signed out', session.grant ? 'Manager' : 'Owner')
    return result({ ok: true })
  }
  if (session.grant) {
    if (action === 'unpair') {
      delete a.grants[session.grant]
      audit('Manager disconnected')
      return result({ ok: true })
    }
    if (
      ![
        'open',
        'activity',
        'entry',
        'payments',
        'verifyPayment',
        'retryDelivery',
        'backup',
        'diagnose',
        'apply',
        'review',
        'restore',
        'retention',
      ].includes(action)
    )
      return deny()
  }
  if (action === 'checkSession') return result({ ok: true })
  if (action === 'security')
    return result({
      email: a.email,
      mfa: !!a.seed,
      count: a.recovery.length,
      sessions: Object.keys(a.sessions).length,
      managers: Object.keys(a.grants).length,
      audit: a.audit,
    })
  if (action === 'logoutAll') {
    a.sessions = {}
    delete a.pending
    delete a.pair
    audit('All sessions closed')
    return result({ ok: true })
  }
  if (
    [
      'pairToken',
      'disableMfa',
      'beginMfa',
      'changePassword',
      'newCodes',
      'revokeManagers',
    ].includes(action)
  ) {
    if (throttled()) return wait()
    if (!check()) return attempt()
    if (a.seed && !factor(a, a.seed, pin, now)) {
      const i = a.recovery.indexOf(digest(pin))
      if (action !== 'disableMfa' || i < 0) return attempt()
      a.recovery.splice(i, 1)
      audit('Recovery code used')
    }
    a.fails = []
    if (action === 'pairToken') {
      const pair = bytes(16)
      a.pair = { hash: digest(pair), expires: now + 300 }
      audit('Pairing code created')
      return result({ pair })
    }
    if (action === 'beginMfa') {
      if (a.seed) return deny()
      const seed = bytes(20)
      a.pending = { seed, id, expires: now + 300 }
      return result({ seed: base32(seed), email: a.email })
    }
    if (action === 'newCodes') {
      audit('Recovery codes replaced')
      return result({ codes: resetCodes() })
    }
    if (action === 'revokeManagers') {
      a.grants = {}
      delete a.pair
      audit('Manager access revoked')
    } else if (action === 'disableMfa') {
      delete a.seed
      delete a.last
      delete a.pending
      audit('Two-factor authentication disabled')
    } else {
      if (!valid(str('next'))) return deny(422, 'Use at least 15 characters and at most 256 bytes.')
      change(str('next'))
      audit('Password changed')
    }
    a.sessions = { [id]: session }
    delete a.pending
    delete a.pair
    return result({ ok: true })
  }
  if (action === 'finishMfa') {
    if (throttled()) return wait()
    if (
      !a.pending ||
      a.pending.id !== id ||
      a.pending.expires <= now ||
      !factor(a, a.pending.seed, pin, now)
    )
      return attempt()
    a.seed = a.pending.seed
    delete a.pending
    a.sessions = { [id]: session }
    delete a.pair
    audit('Two-factor authentication enabled')
    return result({ ok: true })
  }
  if (
    [
      'apply',
      'restore',
      'backup',
      'retention',
      'retryDelivery',
      'verifyPayment',
      'saveLinks',
    ].includes(action)
  )
    audit('Requested ' + action, session.grant ? 'Manager' : 'Owner')
  save()
  return true
}
