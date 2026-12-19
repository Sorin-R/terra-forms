import { authorize } from './access.mjs'
import { manage } from './manager.mjs'
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { paymentHistory, managePayment } from './payments.mjs'
import { normalise } from './engine.ts'
import { design, problem } from './model.ts'
import { makeDelivery } from './delivery.mjs'
import { protection } from './spam.mjs'

const path = (file) => new URL('./' + file, import.meta.url)
const read = (file) => readFileSync(path(file), 'utf8')
const digest = (s) => createHash('sha256').update(s).digest('hex')
const summary = (s) => {
  const form = JSON.parse(s).project.form
  return (
    form.title +
    ' · ' +
    form.fields.length +
    ' fields · ' +
    form.delivery +
    ' · Confirmations ' +
    (form.emails?.enabled ? 'on for ' + form.emails.recipient : 'off') +
    (form.quote ? ' · Estimate in ' + form.quote.currency : '')
  )
}
export function maintenance(env, config) {
  const state = {}
  const base = read('base.json'),
    initial = JSON.parse(base).project
  const file = 'versions/active.json'
  let versions = existsSync(path(file)) ? JSON.parse(read(file)) : { current: base, previous: null }
  function prepare(value) {
    const bundle = JSON.parse(value)
    const p = bundle.project
    const d = design.parse(p.form)
    if (
      !initial.formId ||
      p.formId !== initial.formId ||
      p.backend !== initial.backend ||
      p.format !== initial.format ||
      JSON.stringify(d.payment) !== JSON.stringify(config.payment) ||
      (d.payment && d.quote?.currency !== config.quote?.currency) ||
      ['access', 'origin', 'delivery'].some((k) => d[k] !== config[k]) ||
      d.security?.turnstile !== config.security?.turnstile ||
      problem(d)
    )
      throw Error()
    if (
      d.access === 'web' &&
      (!bundle.html.startsWith('<!doctype html>') ||
        !bundle.html.includes('<script src="/form.js" data-endpoint="/submit"') ||
        (bundle.html.match(/<script/gi) || []).length !== 1 ||
        /<(?!\/?(?:html|meta|title|style|form|h1|h2|p|div|span|fieldset|legend|label|input|textarea|select|option|small|button|output|script)\b|!doctype html>)/i.test(
          bundle.html,
        ) ||
        /<[^>]*\s(?:on[a-z]+|formaction|action|srcdoc|http-equiv)\s*=/i.test(bundle.html))
    )
      throw Error()
    return {
      config: d,
      html: bundle.html,
      deliver: makeDelivery(d, env, state),
      spam: d.access === 'web' ? protection(d, env, state) : null,
    }
  }
  let live =
    versions.current === base
      ? {
          config,
          html: null,
          deliver: makeDelivery(config, env, state),
          spam: config.access === 'web' ? protection(config, env, state) : null,
        }
      : prepare(versions.current)
  async function handle(req, res, reply, fail) {
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    const nonce = randomBytes(18).toString('base64')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-" +
        nonce +
        "'; connect-src 'self' https: http://127.0.0.1:* http://localhost:*; frame-src 'self' https: http://127.0.0.1:* http://localhost:*; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    )
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(read('maintain.html').replace('<script>', '<script nonce="' + nonce + '">'))
    }
    const origin = req.headers.origin
    const linked =
      !!origin &&
      origin === env.MANAGER_ORIGIN &&
      /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)(:|$))/.test(origin)
    if (linked) {
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Access-Control-Allow-Methods', 'POST')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      if (req.method === 'OPTIONS') {
        res.writeHead(204)
        return res.end()
      }
    }
    if (
      req.method !== 'POST' ||
      (!linked && origin !== env.SITE_ORIGIN) ||
      req.headers['content-type'] !== 'application/json'
    )
      return fail(403, 'Use this site’s maintenance page.')
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      if ((size += chunk.length) > 6000000) return fail(413, 'Update too large.')
      chunks.push(chunk)
    }
    try {
      const request = JSON.parse(Buffer.concat(chunks))
      const { action, revision, update, id } = request
      if (!authorize(request, origin, origin === env.SITE_ORIGIN, reply, fail)) return
      const current = versions.current
      if (action !== 'open' && revision !== digest(current))
        return fail(409, 'This version changed. Lock and open again.')
      if (['activity', 'entry', 'retention', 'links', 'saveLinks'].includes(action)) {
        try {
          return manage(action, request, reply, fail)
        } catch {
          return fail(503, 'Check the private manager folder and permissions.')
        }
      }
      if (config.payment && ['payments', 'verifyPayment', 'retryDelivery'].includes(action)) {
        try {
          if (action === 'payments')
            return reply(200, { rows: await paymentHistory(config.payment) })
          return await managePayment(config.payment, action, id, normalise, reply, fail)
        } catch {
          return fail(
            503,
            'Could not check this payment. Refresh and check your provider before retrying.',
          )
        }
      }
      if (action === 'backup') return reply(200, { project: JSON.parse(current).project })
      if (action === 'diagnose') {
        const lines = ['Node.js ' + process.versions.node]
        if (['email', 'both'].includes(config.delivery)) {
          try {
            await live.deliver.verify()
            lines.push('SMTP login verified')
          } catch {
            lines.push('SMTP login failed')
          }
        }
        if (config.delivery !== 'email')
          lines.push('HTTPS forwarding configured, destination untested')
        return reply(200, { report: lines.join('\n') + '\nNo message sent.' })
      }
      if (action !== 'open') {
        const next = action === 'restore' ? versions.previous : update?.payload
        if (
          !next ||
          next.length > 4000000 ||
          (action !== 'restore' &&
            (!['apply', 'review'].includes(action) ||
              !['terra-update-v1', 'terra-update-pdf-v1', 'terra-update-pay-v1'].includes(
                update.format,
              ) ||
              digest(next) !== update.checksum))
        )
          return fail(422, 'Choose an intact update from this project.')
        const pending = prepare(next)
        if (action === 'review') return reply(200, { summary: summary(next) })
        if (next === current) return fail(409, 'This version is already installed.')
        const fresh = { current: next, previous: current }
        try {
          mkdirSync(path('versions'), { recursive: true, mode: 0o700 })
          writeFileSync(path(file + '.tmp'), JSON.stringify(fresh), { mode: 0o600 })
          renameSync(path(file + '.tmp'), path(file))
        } catch {
          return fail(503, 'Check private versions directory permissions.')
        }
        versions = fresh
        live = pending
      }
      reply(200, {
        manager: 1,
        title: live.config.title,
        delivery: live.config.delivery,
        access: live.config.access,
        embedHeight: Math.max(400, 220 + live.config.fields.length * 92 + (live.config.payment ? 220 : 0)),
        payments: !!config.payment,
        summary: summary(versions.current),
        revision: digest(versions.current),
        previous: versions.previous && summary(versions.previous),
      })
    } catch {
      return fail(422, 'Check the original project, platform, delivery and security settings.')
    }
  }
  return { handle, get: () => live }
}
