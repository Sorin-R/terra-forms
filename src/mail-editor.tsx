import { estimate } from './flow.mjs'
import { useRef } from 'react'
import { Mail, Inbox, Send, ArrowLeft, RotateCcw } from 'lucide-react'
import { layout, type Design, type EmailSettings } from './model.ts'
import { defaultsFor, renderEmail, tokensFor, type Audience } from './templates.ts'

type Props = {
  d: Design
  target: Audience
  choose: (target: Audience | null) => void
  update: (patch: Partial<Design>) => void
}

export function MailEditor({ d, target, choose, update }: Props) {
  const cfg = d.emails ?? defaultsFor(d)
  const current = cfg[target]
  const customer = target === 'customer'
  const addresses = d.fields.filter((f) => f.type === 'email')
  const address = addresses.find((f) => f.key === cfg.recipient)
  const subject = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLTextAreaElement>(null)
  const focused = useRef<'body' | 'subject'>('body')
  const edit = (patch: Partial<EmailSettings>) => update({ emails: { ...cfg, ...patch } })
  const message = (patch: Partial<typeof current>) => edit({ [target]: { ...current, ...patch } })
  function insert(key: string) {
    const part = key === 'answers' ? 'body' : focused.current
    const control = part === 'body' ? body.current : subject.current
    if (!control) return
    const start = control.selectionStart ?? control.value.length
    const tag = '{{' + key + '}}'
    const text =
      control.value.slice(0, start) + tag + control.value.slice(control.selectionEnd ?? start)
    message({ [part]: text })
    requestAnimationFrame(() => {
      control.focus()
      control.setSelectionRange(start + tag.length, start + tag.length)
    })
  }
  return (
    <div className="stack mailEditor">
      <button onClick={() => choose(null)}>
        <ArrowLeft /> Delivery settings
      </button>
      <h2>Email templates</h2>
      <div className="mailTabs">
        <button aria-pressed={!customer} onClick={() => choose('owner')}>
          <Inbox /> Business
        </button>
        <button aria-pressed={customer} onClick={() => choose('customer')}>
          <Send /> Customer
        </button>
      </div>
      {customer ? (
        <div className="logicBox">
          <label className="securityCheck">
            <input
              type="checkbox"
              checked={cfg.enabled}
              disabled={!addresses.length && !cfg.enabled}
              onChange={(e) =>
                edit({
                  enabled: e.target.checked,
                  recipient: address?.key ?? addresses[0]?.key ?? '',
                })
              }
            />{' '}
            Send a confirmation email
          </label>
          {addresses.length ? (
            <label>
              Customer email field
              <select
                value={address?.key ?? ''}
                aria-label="Customer email field"
                onChange={(e) => edit({ recipient: e.target.value })}
              >
                {!address && <option value="">Select an email field</option>}
                {addresses.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label} · {f.key}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <small>Add an Email input under Fields to enable confirmations.</small>
          )}
          <small>
            {cfg.enabled
              ? 'Sent after your business receives the enquiry. Replies go to your SMTP sender.'
              : 'Off. You can edit and preview this message before turning it on.'}
          </small>
          {address && (!address.required || address.when) && (
            <small>Skipped when this field is empty or hidden.</small>
          )}
        </div>
      ) : (
        <div className="guide">
          <b>
            <Mail /> Your inbox notification
          </b>
          <p>
            Sent to the inbox configured on your server. Keep the All answers placeholder to include
            every submitted field.
          </p>
        </div>
      )}
      <label>
        Business name
        <input
          maxLength={100}
          placeholder={d.title}
          value={cfg.brand}
          onChange={(e) => edit({ brand: e.target.value })}
        />
      </label>
      <div className="mailAppearance">
        <label>
          Format
          <select
            aria-label="Email format"
            value={current.format}
            onChange={(e) => message({ format: e.target.value as typeof current.format })}
          >
            <option value="plain">Plain text</option>
            <option value="branded">Branded HTML</option>
          </select>
        </label>
        {current.format === 'branded' && (
          <label>
            Accent
            <input
              type="color"
              value={cfg.accent}
              onChange={(e) => edit({ accent: e.target.value })}
            />
          </label>
        )}
      </div>
      <label>
        Subject
        <input
          ref={subject}
          value={current.subject}
          onFocus={() => (focused.current = 'subject')}
          maxLength={180}
          onChange={(e) => message({ subject: e.target.value })}
        />
      </label>
      <label>
        Message
        <textarea
          aria-label="Message"
          ref={body}
          rows={9}
          value={current.body}
          onFocus={() => (focused.current = 'body')}
          maxLength={6000}
          onChange={(e) => message({ body: e.target.value })}
        />
      </label>
      <select
        aria-label="Insert placeholder"
        value=""
        onChange={(e) => {
          if (e.target.value) insert(e.target.value)
        }}
      >
        <option value="">+ Insert placeholder</option>
        {tokensFor(d, target).map((t) => (
          <option key={t.key} value={t.key}>
            {t.label} · {t.key}
          </option>
        ))}
      </select>
      <small>
        {customer
          ? 'Only approved choices and a short first name can personalise this email. Attachments and free-text answers stay private.'
          : 'Place the cursor in the subject or message before inserting a placeholder.'}{' '}
        Business name and accent apply to both emails.
      </small>
      <button onClick={() => message(defaultsFor(d)[target])}>
        <RotateCcw /> Reset this template
      </button>
    </div>
  )
}

const escape = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
export function mailPreview(d: Design, target: Audience) {
  const samples: Record<string, string> = {
    name: 'Alex Morgan',
    first_name: 'Alex',
    last_name: 'Morgan',
    company: 'North Studio',
    details: 'Could we arrange a call next week?',
    budget: '£5,000',
    timeline: 'Three months',
  }
  const byType: Record<string, string> = {
    email: 'alex@example.org',
    tel: '+44 7700 900123',
    file: 'attachment.pdf',
    checkbox: 'yes',
    date: '2027-03-15',
    number: '5',
    rating: '4',
    url: 'https://example.org',
  }
  const answers: Record<string, string> = Object.create(null)
  const fields = d.fields.filter((f) => !layout(f.type))
  for (const f of fields)
    answers[f.key] = f.options[0] || byType[f.type] || samples[f.key] || 'Sample answer'
  const price = d.quote ? estimate(d.quote, d.fields, answers) : null
  const msg = renderEmail(d, target, {
    answers,
    submissionId: '8bf08ca1',
    ...(price?.total ? { estimate: price.total } : {}),
    details:
      fields.map((f) => f.label + ': ' + answers[f.key]).join('\n') +
      (price?.total
        ? '\n' +
          price.rows.map((row) => row.join(': ')).join('\n') +
          '\nEstimated total: ' +
          price.total
        : ''),
  })
  const to = target === 'customer' ? 'alex@example.org' : 'Your receiving inbox'
  return (
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>body{background:#fff;color:#16263d;font:15px/1.6 system-ui,sans-serif;margin:0;overflow-wrap:anywhere}header,article{padding:clamp(16px,4vw,30px)}header{border-bottom:1px solid #dde6ee}strong{font-size:20px;display:block;margin:8px 0}small{color:#62718a;display:block}b{font-size:11px;letter-spacing:.09em;color:#316798}article{white-space:pre-wrap}</style>' +
    '<header><b>SAMPLE EMAIL</b><strong>' +
    escape(msg.subject) +
    '</strong><small>From &nbsp; Your sending mailbox</small><small>To &nbsp; ' +
    to +
    '</small></header>' +
    (msg.html ?? '<article>' + escape(msg.text) + '</article>') +
    '</html>'
  )
}
