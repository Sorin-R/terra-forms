import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { design, problem } from './model.ts'
import { quotation } from './flow.mjs'
import { schema, normalise } from './engine.ts'
import { recordDelivery } from './manager.mjs'
import { maintenance } from './maintenance.mjs'

import { checkout, paymentCallback } from './payments.mjs'
const env = process.env
const config = design.parse(
  JSON.parse(await readFile(new URL('./form.json', import.meta.url), 'utf8')),
)
if (problem(config)) throw Error('Check form.json in the generator.')
const web = config.access === 'web'

const origin = env.SITE_ORIGIN
if (
  !origin ||
  new URL(origin).origin !== origin ||
  !(origin.startsWith('https://') || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))
)
  throw Error('Set SITE_ORIGIN to your HTTPS origin with no path or trailing slash.')
if (!web && !/^[a-zA-Z0-9_-]{32,256}$/.test(env.TERRA_FORM_KEY || ''))
  throw Error('Set a private TERRA_FORM_KEY of at least 32 random characters.')
const admin = maintenance(env, config)
const digest = (value) => createHash('sha256').update(value).digest()
const receipts = new Map()
let minute = -1,
  attempts = 0,
  starts = 0
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  const reply = (code, data) => {
    res.writeHead(code, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(data))
  }
  const fail = (code, error) => reply(code, { error })
  try {
    const path = req.url.split('?')[0]
    if (path === '/maintain') return await admin.handle(req, res, reply, fail)
    const { config, spam, deliver, html } = admin.get()
    if (
      config.payment &&
      req.method === 'GET' &&
      ['/checkout.html', '/checkout.js'].includes(path)
    ) {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
      )
      res.setHeader(
        'Content-Type',
        path.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8',
      )
      return res.end(await readFile(new URL('./public' + path, import.meta.url)))
    }
    if (web && req.method === 'GET' && ['/', '/index.html', '/form.js'].includes(path)) {
      const script = path === '/form.js'
      const data =
        !script && html
          ? html
          : await readFile(
              new URL(script ? './public/form.js' : './public/index.html', import.meta.url),
            )
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; script-src 'self'" +
          (config.security.turnstile
            ? ' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com'
            : '') +
          "; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'",
      )
      res.writeHead(200, {
        'Content-Type': script ? 'text/javascript' : 'text/html; charset=utf-8',
      })
      return res.end(data)
    }
    if (path !== '/submit') return fail(404, 'Unknown path.')
    const action =
      config.payment && req.url.match(/^\/submit\?payment=(stripe|paypal|return)$/)?.[1]
    if (!web) {
      if (
        !timingSafeEqual(
          digest(req.headers.authorization || ''),
          digest('Bearer ' + env.TERRA_FORM_KEY),
        )
      )
        return fail(401, 'Private form key required.')
      if (req.method === 'GET')
        return reply(200, {
          name: config.title,
          parameters: z.toJSONSchema(schema(config), { unrepresentable: 'any' }),
        })
    } else if (!action) {
      if (!req.headers.origin || ![origin, config.origin].includes(req.headers.origin))
        return fail(403, 'Check the website origin.')
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin)
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Allow-Methods': 'POST',
        })
        return res.end()
      }
    }
    if (req.method !== 'POST') return fail(405, 'Use POST.')
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json')
      return fail(415, 'Use JSON.')
    const now = Date.now()
    if (minute !== Math.floor(now / 60000)) {
      minute = Math.floor(now / 60000)
      attempts = 0
      starts = 0
    }
    if (web && req.url === '/submit?start') {
      if (++starts > 240) return fail(429, 'Please wait and try again.')
      return reply(200, spam.start(req))
    }
    if (++attempts > 60) return fail(429, 'Please wait and try again.')
    let length = 0
    const chunks = []
    for await (const chunk of req) {
      length += chunk.length
      if (length > 1500000) return fail(413, 'Request too large.')
      chunks.push(chunk)
    }
    let body
    try {
      body = JSON.parse(Buffer.concat(chunks).toString())
    } catch {
      return fail(400, 'Invalid JSON.')
    }
    if (action)
      return await paymentCallback(
        config,
        action,
        req.headers,
        Buffer.concat(chunks).toString(),
        body,
        reply,
        fail,
        normalise,
      )
    let proof, token, provider
    if (web && body && typeof body === 'object') {
      if (body.website_check) return fail(422, 'Check your answers.')
      if (config.payment) {
        provider = body.provider
        delete body.provider
      }
      proof = body.proof
      token = body.turnstile
      delete body.proof
      delete body.turnstile
      delete body.website_check
    }
    const item = normalise(config, body)
    if (typeof item === 'string') return fail(422, item)
    if (web) {
      const error = await spam.check(req, body, proof, token)
      if (error) return fail(...error)
    }
    for (const [id, r] of receipts) if (r.expires < now && !r.sending) receipts.delete(id)
    const hash = digest(JSON.stringify([body.answers, config.quote ?? null])).toString('hex')
    const prev = receipts.get(item.submissionId)
    if (prev && prev.hash !== hash)
      return fail(409, 'The answers changed. Check the previous delivery first.')
    const r = prev || { hash, expires: now + 3600000 }
    if (web && !prev) {
      const error = spam.reserve(req, body)
      if (error) return fail(...error)
    }
    receipts.set(item.submissionId, r)
    if (config.payment) return await checkout(config, body, item, provider, reply, fail)
    if (!r.sending)
      r.sending = deliver(item, body, r).finally(() => {
        recordDelivery(config, item, r, r.expires - 3600000)
        r.sending = null
      })
    await r.sending
    const document =
      config.quote?.pdf && item.estimate
        ? quotation(
            config,
            { breakdown: item.breakdown, total: item.estimate },
            item.answers,
            item.submissionId.slice(0, 8).toUpperCase(),
            new Date(r.expires - 3600000).toISOString().slice(0, 10),
          )
        : undefined
    reply(200, { received: true, confirmation: r.confirmation, estimate: item.estimate, document })
  } catch {
    if (config.payment)
      return fail(502, 'Could not confirm checkout. Check payment status before retrying.')
    fail(502, 'Delivery could not be confirmed. Retry with the same answers.')
  }
})
server.requestTimeout = 30000
server.listen(Number(env.PORT || 3000), env.BIND || '127.0.0.1', () =>
  console.log('Form handler ready'),
)
