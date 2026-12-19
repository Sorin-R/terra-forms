import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'

const split = (s) =>
  s
    .toLowerCase()
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean)
const disposable =
  'mailinator.com,guerrillamail.com,guerrillamail.net,10minutemail.com,temp-mail.org,tempmail.com,yopmail.com,trashmail.com,sharklasers.com,maildrop.cc,getnada.com,dispostable.com'
const reject = [422, 'Check the email address and message, then try again.']

export function protection(form, env, state = {}) {
  const rules = form.security
  const deny = split(rules.domains + (rules.disposable ? ',' + disposable : ''))
  const phrases = split(rules.phrases)
  if (
    rules.turnstile &&
    ![env.TURNSTILE_SITE_KEY, env.TURNSTILE_SECRET].every((k) => /^[\w-]{10,256}$/.test(k || ''))
  )
    throw Error('Configure both Cloudflare Turnstile keys.')
  const key = (state.proofKey ??= randomBytes(32))
  const hash = (value) => createHmac('sha256', key).update(value).digest('hex')
  const records = (state.rules ??= new Map())
  const visitor = (req) => {
    const peer = req.socket.remoteAddress
    const real = req.headers['x-real-ip']
    return hash(peer === env.TRUSTED_PROXY && typeof real === 'string' && isIP(real) ? real : peer)
  }
  return {
    start(req) {
      const timestamp = Date.now()
      return {
        proof: timestamp + '.' + hash(timestamp + ':' + req.headers.origin),
        delay: rules.delay,
        siteKey: rules.turnstile ? env.TURNSTILE_SITE_KEY : '',
      }
    },
    async check(req, body, proof, token) {
      if (rules.delay) {
        const [timestamp, digest] = String(proof).split('.')
        const valid =
          /^[a-f0-9]{64}$/.test(digest) &&
          timingSafeEqual(
            Buffer.from(digest),
            Buffer.from(hash(timestamp + ':' + req.headers.origin)),
          )
        const elapsed = Date.now() - Number(timestamp)
        if (!valid || !Number.isFinite(elapsed) || elapsed > 7200000)
          return [422, 'Form session expired. Please try again.']
        if (elapsed < rules.delay * 1000) return [429, 'Please wait a few seconds and try again.']
      }
      for (const f of form.fields) {
        const value = body.answers[f.key]
        if (typeof value !== 'string') continue
        const lower = value.trim().toLowerCase()
        if (f.type === 'email') {
          const host = lower.split('@').pop()
          if (deny.some((domain) => host === domain || host.endsWith('.' + domain))) return reject
        }
        if (['text', 'textarea', 'url'].includes(f.type) && phrases.some((s) => lower.includes(s)))
          return reject
        if (
          f.type === 'file' &&
          rules.uploads !== 'all' &&
          (rules.uploads === 'pdf') !== lower.startsWith('data:application/pdf;')
        )
          return [422, 'Check the allowed attachment type.']
      }
      if (rules.turnstile) {
        if (typeof token !== 'string' || !token || token.length > 2048)
          return [422, 'Complete the verification.']
        try {
          const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(8000),
            body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token }),
          })
          if (!res.ok) throw Error()
          const result = await res.json()
          if (
            result.success !== true ||
            result.action !== 'terra_form' ||
            result.hostname !== new URL(req.headers.origin).hostname
          )
            return [422, 'Verification failed. Please try again.']
        } catch {
          return [503, 'Verification unavailable. Please try again.']
        }
      }
    },
    reserve(req, body) {
      const ip = visitor(req)
      const id = body.submissionId
      const data = Object.keys(body.answers)
        .sort()
        .map((k) => [k, body.answers[k]])
      const digest = hash(JSON.stringify(data))
      const now = Date.now()
      let count = 0
      for (const [other, r] of records) {
        if (r.until <= now) {
          records.delete(other)
          continue
        }
        if (other === id) return r.digest === digest ? null : [409, 'Submission ID already used.']
        if (r.ip !== ip) continue
        if (rules.duplicate && digest === r.digest)
          return [409, 'This enquiry was submitted recently. Check delivery before trying again.']
        count++
      }
      if (count >= rules.limit) return [429, 'Too many submissions. Try again in 10 minutes.']
      records.set(id, { ip, digest, until: now + 600000 })
    },
  }
}
