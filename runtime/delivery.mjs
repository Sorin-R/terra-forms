import { z } from 'zod'
import nodemailer from 'nodemailer'
import { createHmac, randomBytes } from 'node:crypto'
import { renderEmail } from './templates.ts'

export function makeDelivery(config, env, state = {}) {
  const limits = (state.limits ??= new Map())
  const key = (state.mailKey ??= randomBytes(32))
  function reserve(address) {
    const now = Date.now()
    for (const [id, record] of limits) if (record.until <= now) limits.delete(id)
    const id = createHmac('sha256', key).update(address.toLowerCase()).digest('hex')
    const entry = limits.get(id) || { count: 0, until: now + 600000 }
    limits.set(id, entry)
    return ++entry.count <= 3
  }
  function value(name) {
    if (!env[name]?.trim()) throw Error('Missing server setting ' + name)
    return env[name]
  }
  const mail = ['email', 'both'].includes(config.delivery)
  const desk = ['desk', 'both'].includes(config.delivery)
  const endpoint = desk ? 'DESK' : config.delivery === 'custom' ? 'CUSTOM' : ''
  let url, auth, from, to, transport
  if (endpoint) {
    url = new URL(value(endpoint + '_URL'))
    if (url.protocol !== 'https:' || url.username || url.password || url.hash)
      throw Error('Use an HTTPS destination without credentials.')
    if (desk && !/^\/f\/[a-f0-9-]{36}$/.test(url.pathname))
      throw Error('Enter the private Desk form address.')
    auth = desk ? value('DESK_KEY') : env.CUSTOM_KEY
  }
  if (mail) {
    const port = Number(value('SMTP_PORT'))
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Check SMTP_PORT.')
    from = z.email().parse(value('SMTP_FROM'))
    to = z.email().parse(value('MAIL_TO'))
    transport = nodemailer.createTransport({
      host: value('SMTP_HOST'),
      port,
      secure: port === 465,
      requireTLS: true,
      auth: { user: value('SMTP_USER'), pass: value('SMTP_PASS') },
      connectionTimeout: 12000,
      greetingTimeout: 12000,
      socketTimeout: 25000,
      disableFileAccess: true,
      disableUrlAccess: true,
    })
  }
  const send = async (item, body, receipt, checkpoint = async () => {}, payment = '') => {
    if (endpoint && !receipt.forwarded) {
      const headers = { 'Content-Type': 'application/json' }
      if (auth) headers.Authorization = 'Bearer ' + auth
      const result = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
        headers,
        body: JSON.stringify(
          config.quote?.forward && item.estimate
            ? { ...body, answers: { ...body.answers, estimated_total: item.estimate } }
            : body,
        ),
      })
      if (!result.ok || (desk && (await result.json()).received !== true))
        throw Error('Delivery rejected')
      receipt.forwarded = true
      await checkpoint()
    }
    if (transport && !receipt.sent) {
      const file = config.fields.find((f) => f.type === 'file')
      const email = item.answers[config.emails?.enabled ? config.emails.recipient : 'email']
      const owner = renderEmail(config, 'owner', item)
      if (payment) owner.subject = '[' + payment + '] ' + owner.subject
      const result = await transport.sendMail({
        from,
        to,
        ...(email && z.email().safeParse(email).success ? { replyTo: email } : {}),
        ...owner,
        ...(item.attachment
          ? {
              attachments: [
                {
                  filename: item.answers[file.key],
                  content: Buffer.from(item.attachment, 'base64'),
                },
              ],
            }
          : {}),
      })
      if (!result.accepted?.length) throw Error('Mail rejected')
      receipt.sent = true
      await checkpoint()
    }
    if (transport && config.emails?.enabled && !receipt.confirmation) {
      const recipient = item.answers[config.emails.recipient]
      if (!z.email().safeParse(recipient).success) {
        receipt.confirmation = 'skipped'
        return
      }
      receipt.confirmation = 'unavailable'
      await checkpoint()
      if (!reserve(recipient)) return
      try {
        const result = await transport.sendMail({
          from,
          to: recipient,
          replyTo: from,
          headers: { 'Auto-Submitted': 'auto-replied', 'X-Auto-Response-Suppress': 'All' },
          ...renderEmail(config, 'customer', item),
        })
        if (result.accepted?.length) receipt.confirmation = 'sent'
      } catch {
        // A secondary failure must not cause a second enquiry.
      }
    }
  }
  send.verify = () => transport.verify()
  return send
}
