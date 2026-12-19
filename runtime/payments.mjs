import { encrypt, decrypt } from './access.mjs'
import { recordDelivery } from './manager.mjs'
import { createHmac, timingSafeEqual, randomBytes, createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, rename, readdir, unlink } from 'node:fs/promises'
import { makeDelivery } from './delivery.mjs'
import { quotation } from './flow.mjs'

const state = new URL('./payments/', import.meta.url)
const env = process.env
const locks = new Map(),
  deliveryState = {}
const refKey = (id) => createHash('sha256').update(id).digest('hex')
const idPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const secure = (a, b) =>
  typeof a === 'string' &&
  typeof b === 'string' &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b))
function required(name) {
  const key = env[name]?.trim()
  if (!key) throw Error('Check ' + name)
  return key
}
let lastSweep = 0
// One handler process per installation. Serialise provider returns and webhook retries.
async function transaction(id, fn) {
  if (!idPattern.test(id)) throw Error('Order')
  const key = refKey(id)
  const run = (locks.get(key) || Promise.resolve())
    .catch(() => {})
    .then(async () => {
      await mkdir(state, { recursive: true, mode: 0o700 })
      const path = new URL(key + '.json', state),
        temp = new URL(key + '.tmp', state)
      let record = {}
      try {
        record = decrypt(await readFile(path, 'utf8'), key)
      } catch (e) {
        if (e.code !== 'ENOENT') throw e
      }
      const save = async () => {
        await writeFile(temp, encrypt(record, key), { mode: 0o600 })
        await rename(temp, path)
      }
      return fn(record, save)
    })
  locks.set(key, run)
  try {
    return await run
  } finally {
    if (locks.get(key) === run) locks.delete(key)
  }
}
async function sweep() {
  if (Date.now() - lastSweep < 3600000) return
  lastSweep = Date.now()
  for (const name of await readdir(state).catch(() => [])) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue
    const file = new URL(name, state)
    try {
      const r = decrypt(await readFile(file, 'utf8'), name.slice(0, 64))
      if (Date.now() - r.created > 7 * 86400000 && !r.hold && !locks.has(name.slice(0, 64)))
        await unlink(file)
    } catch {}
  }
}
function gateway(provider, live) {
  const stripe = provider === 'stripe'
  const host = stripe
    ? 'https://api.stripe.com'
    : live
      ? 'https://api-m.paypal.com'
      : 'https://api-m.sandbox.paypal.com'
  if (
    stripe &&
    (!required('STRIPE_SECRET_KEY').startsWith(live ? 'sk_live_' : 'sk_test_') ||
      !required('STRIPE_WEBHOOK_SECRET').startsWith('whsec_'))
  )
    throw Error('Wrong Stripe keys')
  if (!stripe) required('PAYPAL_WEBHOOK_ID')
  let auth = stripe ? 'Bearer ' + required('STRIPE_SECRET_KEY') : null
  async function request(path, authorization, body, unique) {
    const response = await fetch(host + path, {
      method: body ? 'POST' : 'GET',
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
      headers: {
        Authorization: authorization,
        // Match the Checkout parameter contract even on older merchant accounts.
        ...(stripe ? { 'Stripe-Version': '2026-12-16.endive' } : {}),
        'Content-Type':
          body instanceof URLSearchParams
            ? 'application/x-www-form-urlencoded'
            : 'application/json',
        ...(unique ? { [stripe ? 'Idempotency-Key' : 'PayPal-Request-Id']: unique } : {}),
      },
      body: body instanceof URLSearchParams ? body : JSON.stringify(body),
    })
    if (!response.ok) throw Error('Checkout service')
    return response.json()
  }
  return async (path, body, unique) => {
    if (!auth) {
      const token = await request(
        '/v1/oauth2/token',
        'Basic ' +
          Buffer.from(
            required('PAYPAL_CLIENT_ID') + ':' + required('PAYPAL_CLIENT_SECRET'),
          ).toString('base64'),
        new URLSearchParams({ grant_type: 'client_credentials' }),
      )
      if (!token.access_token) throw Error('PayPal login')
      auth = 'Bearer ' + token.access_token
    }
    return request(path, auth, body, unique)
  }
}
export async function checkout(form, body, item, provider, reply, fail) {
  const pay = form.payment
  if (!['stripe', 'paypal'].includes(provider) || !['both', provider].includes(pay.provider))
    return fail(422, 'Choose a payment provider.')
  const currency = form.quote?.currency || pay.currency
  const amount = form.quote
    ? item.estimate?.replaceAll(',', '').split(' ')[1]
    : Number(pay.amount).toFixed(2)
  const cents = Number(amount?.replace('.', ''))
  if (!/^\d{1,6}\.\d\d$/.test(amount) || cents < 100)
    return fail(422, 'Choose a total between 1.00 and 999,999.99.')
  const id = body.submissionId,
    live = pay.live
  const hash = refKey(JSON.stringify([provider, body.answers, currency, amount, live]))
  await sweep()
  await transaction(id, async (r, save) => {
    if (r.hash && (r.hash !== hash || r.paid || Date.now() - r.created > 3 * 3600000))
      return fail(
        409,
        'This checkout has changed or closed. Check your payment before starting again.',
      )
    if (!r.hash) {
      Object.assign(r, {
        id,
        delivery: form.delivery,
        hash,
        form,
        body,
        provider,
        currency,
        amount,
        cents,
        live,
        created: Date.now(),
        secret: randomBytes(32).toString('hex'),
      })
      await save()
    }
    if (!r.remote) {
      const api = gateway(provider, live)
      const page = env.SITE_ORIGIN + '/checkout.html'
      const success = page + '#' + id + '.' + r.secret,
        cancel = page + '#cancel'
      const stripe = provider === 'stripe'
      const order = stripe
        ? await api(
            '/v1/checkout/sessions',
            new URLSearchParams({
              mode: 'payment',
              'allowed_payment_method_types[0]': 'card',
              client_reference_id: id,
              success_url: success,
              cancel_url: cancel,
              'line_items[0][price_data][currency]': currency.toLowerCase(),
              'line_items[0][price_data][unit_amount]': String(cents),
              'line_items[0][price_data][product_data][name]': r.form.title,
              'line_items[0][quantity]': '1',
            }),
            id,
          )
        : await api(
            '/v2/checkout/orders',
            {
              intent: 'CAPTURE',
              purchase_units: [
                { custom_id: id, amount: { currency_code: currency, value: amount } },
              ],
              payment_source: {
                paypal: {
                  experience_context: {
                    shipping_preference: 'NO_SHIPPING',
                    user_action: 'PAY_NOW',
                    return_url: success,
                    cancel_url: cancel,
                  },
                },
              },
            },
            id,
          )
      const link = new URL(
        stripe
          ? order.url
          : order.links.find((l) => ['approve', 'payer-action'].includes(l.rel)).href,
      )
      if (
        !/^[a-zA-Z0-9_-]+$/.test(order.id || '') ||
        link.origin !==
          (stripe
            ? 'https://checkout.stripe.com'
            : live
              ? 'https://www.paypal.com'
              : 'https://www.sandbox.paypal.com')
      )
        throw Error('Invalid checkout')
      r.remote = order.id
      r.link = link.href
      await save()
    }
    reply(200, { checkout: r.link, total: currency + ' ' + amount, live })
  })
}
async function webhook(provider, api, headers, raw, event) {
  if (provider === 'stripe') {
    const parts = (headers['stripe-signature'] || '').split(',')
    const ts = parts.find((v) => v.startsWith('t='))?.slice(2)
    if (!/^\d+$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false
    const sig = createHmac('sha256', required('STRIPE_WEBHOOK_SECRET'))
      .update(ts + '.' + raw)
      .digest('hex')
    if (!parts.some((v) => secure('v1=' + sig, v))) return false
    if (event.type !== 'checkout.session.completed') return null
    return [event.data.object.client_reference_id, event.data.object.id]
  }
  const check = { webhook_id: required('PAYPAL_WEBHOOK_ID'), webhook_event: event }
  for (const field of [
    'auth_algo',
    'cert_url',
    'transmission_id',
    'transmission_sig',
    'transmission_time',
  ]) {
    const value = headers['paypal-' + field.replaceAll('_', '-')]
    if (!value) return false
    check[field] = value
  }
  const result = await api('/v1/notifications/verify-webhook-signature', check)
  if (result.verification_status !== 'SUCCESS') return false
  const resource = event.resource
  const approved = event.event_type === 'CHECKOUT.ORDER.APPROVED'
  if (approved && resource.purchase_units?.[0]?.custom_id)
    return [resource.purchase_units[0].custom_id, resource.id]
  if (!approved && event.event_type !== 'PAYMENT.CAPTURE.COMPLETED') return null
  const remote = approved ? resource.id : resource.supplementary_data?.related_ids?.order_id
  if (!/^[A-Z0-9]+$/.test(remote || '')) return null
  const order = await api('/v2/checkout/orders/' + remote)
  return [order.purchase_units?.[0]?.custom_id, remote]
}
// Maintenance uses the same per-order lock as callbacks. Never serialise the stored request.
function paymentRow(r) {
  return {
    id: r.id,
    created: r.created,
    provider: r.provider,
    live: r.live,
    total: r.currency + ' ' + r.amount,
    status: !r.remote ? 'incomplete' : !r.paid ? 'pending' : r.hold ? 'held' : 'delivered',
    delivery: r.delivery,
    sent: !!r.sent,
    forwarded: !!r.forwarded,
    confirmation: r.confirmation || null,
  }
}
export async function paymentHistory(pay) {
  const rows = []
  for (const file of await readdir(state).catch((e) => {
    if (e.code === 'ENOENT') return []
    throw e
  })) {
    if (!/^[a-f0-9]{64}\.json$/.test(file)) continue
    try {
      const r = decrypt(await readFile(new URL(file, state), 'utf8'), file.slice(0, 64))
      if (r.live === pay.live && idPattern.test(r.id) && file === refKey(r.id) + '.json')
        rows.push(paymentRow(r))
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
  }
  return rows.sort((a, b) => b.created - a.created)
}

export async function managePayment(pay, action, id, normalise, reply, fail) {
  if (typeof id !== 'string' || !idPattern.test(id))
    return fail(400, 'Check the payment reference.')
  return transaction(id, async (r, save) => {
    if (
      !r.remote ||
      r.id !== id ||
      r.live !== pay.live ||
      !['both', r.provider].includes(pay.provider)
    )
      return fail(404, 'Payment unavailable. Refresh the list.')
    if (action === 'verifyPayment' && !r.paid) {
      const status = await verified(r, gateway(r.provider, r.live), false)
      if (status !== true)
        return reply(200, {
          row: paymentRow(r),
          check: status === 'approved' ? 'approved' : 'unconfirmed',
        })
      r.paid = r.hold = true
      delete r.link
      await save()
    }
    if (action === 'retryDelivery') {
      if (!r.paid) return fail(409, 'Confirm payment first.')
      if (r.hold) await fulfil(r, save, id, normalise)
    }
    return reply(200, { row: paymentRow(r) })
  })
}
async function verified(r, api, capture = true) {
  const id = r.body.submissionId
  if (r.provider === 'stripe') {
    const s = await api('/v1/checkout/sessions/' + r.remote)
    return (
      s.id === r.remote &&
      s.mode === 'payment' &&
      s.livemode === r.live &&
      s.status === 'complete' &&
      s.payment_status === 'paid' &&
      s.client_reference_id === id &&
      s.amount_total === r.cents &&
      s.currency === r.currency.toLowerCase()
    )
  }
  const path = '/v2/checkout/orders/' + r.remote
  const matches = (a) => a?.currency_code === r.currency && a.value === r.amount
  for (let i = 0; i < 2; i++) {
    const o = await api(path)
    const u = o.purchase_units?.[0]
    if (
      o.id !== r.remote ||
      o.intent !== 'CAPTURE' ||
      o.purchase_units?.length !== 1 ||
      u.custom_id !== id ||
      !matches(u.amount)
    )
      return false
    if (o.status === 'COMPLETED') {
      const captures = u.payments?.captures
      return (
        captures?.length === 1 && captures[0].status === 'COMPLETED' && matches(captures[0].amount)
      )
    }
    if (o.status !== 'APPROVED' || i) return false
    if (!capture) return 'approved'
    await api(path + '/capture', {}, id + '-cap')
  }
}
export async function paymentCallback(form, action, headers, raw, event, reply, fail, normalise) {
  const customer = action === 'return'
  const pay = form.payment
  let id = event?.id,
    remote
  if (!customer) {
    if (!['stripe', 'paypal'].includes(action) || !['both', action].includes(pay.provider))
      return fail(404, 'Unknown provider.')
    const ids = await webhook(action, gateway(action, pay.live), headers, raw, event)
    if (ids === false) return fail(403, 'Unverified event.')
    if (!ids || !idPattern.test(ids[0])) return reply(200, { ignored: true })
    ;[id, remote] = ids
  }
  if (!idPattern.test(id)) return fail(400, 'Invalid reference.')
  return transaction(id, async (r, save) => {
    if (
      !r.remote ||
      r.live !== pay.live ||
      (customer ? !secure(r.secret, event.secret) : r.provider !== action || r.remote !== remote)
    )
      return customer ? fail(404, 'Check payment reference.') : reply(200, { ignored: true })
    if (!r.paid) {
      if (!(await verified(r, gateway(r.provider, r.live))))
        return reply(customer ? 202 : 503, { pending: true })
      r.paid = true
      r.hold = true
      delete r.link
      await save()
    }
    if (r.hold && !(await fulfil(r, save, id, normalise))) {
      return reply(
        customer ? 200 : 503,
        customer ? { paid: true, held: true, live: r.live } : { retry: true },
      )
    }
    reply(
      200,
      customer
        ? {
            paid: true,
            success: r.success,
            live: r.live,
            total: r.currency + ' ' + r.amount,
            document: r.document,
            confirmation: r.confirmation,
          }
        : { ok: true },
    )
  })
}

async function fulfil(r, save, id, normalise) {
  const item = normalise(r.form, r.body)
  if (typeof item === 'string') throw Error('Payment snapshot invalid')
  const deliver = makeDelivery(r.form, env, deliveryState)
  const label =
    (r.live ? 'Paid' : 'Test payment') +
    ' · ' +
    r.provider +
    ' ' +
    r.currency +
    ' ' +
    r.amount +
    ' · ' +
    r.remote
  try {
    await deliver(item, r.body, r, save, label)
  } catch {
    return false
  } finally {
    recordDelivery(r.form, item, r, r.created)
  }
  if (r.form.quote?.pdf)
    r.document = quotation(
      r.form,
      { breakdown: item.breakdown, total: item.estimate },
      item.answers,
      id.slice(0, 8).toUpperCase(),
      new Date(r.created).toISOString().slice(0, 10),
    )
  r.success = r.form.success
  delete r.form
  delete r.body
  r.hold = false
  await save()
  return true
}
