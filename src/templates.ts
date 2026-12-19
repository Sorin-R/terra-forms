import type { Design, EmailSettings } from './model.ts'

export type Audience = 'owner' | 'customer'
export function defaultsFor(d: Design): EmailSettings {
  return {
    brand: '',
    accent: /^#[a-f0-9]{6}$/i.test(d.accent) ? d.accent : '#155cc8',
    enabled: false,
    recipient:
      d.fields.find((f) => f.key === 'email' && f.type === 'email')?.key ??
      d.fields.find((f) => f.type === 'email')?.key ??
      '',
    owner: { format: 'plain', subject: '{{form_title}}', body: '{{answers}}' },
    customer: {
      format: 'branded',
      subject: 'We received your enquiry',
      body: 'Hello {{first_name}},\n\nThank you for getting in touch. We’ve received your enquiry and will review it shortly.\n\nYour reference is {{reference}}.\n\nKind regards,\n{{brand}}',
    },
  }
}
export function tokensFor(d: Design, target: Audience) {
  const fields = d.fields.filter((f) =>
    target === 'owner'
      ? !['heading', 'note'].includes(f.type)
      : ['select', 'radio', 'rating', 'checks', 'multiple'].includes(f.type),
  )
  return [
    { key: 'form_title', label: 'Form title' },
    { key: 'brand', label: 'Business name' },
    ...(d.quote ? [{ key: 'estimate', label: 'Estimated total' }] : []),
    { key: 'reference', label: 'Reference' },
    { key: 'first_name', label: 'First name' },
    ...(target === 'owner' ? [{ key: 'answers', label: 'All answers' }] : []),
    ...fields.map((f) => ({ key: 'field.' + f.key, label: f.label })),
  ]
}
export function templateProblem(d: Design) {
  const cfg = d.emails
  if (!cfg || !['email', 'both'].includes(d.delivery)) return
  if (cfg.enabled && !d.fields.some((f) => f.type === 'email' && f.key === cfg.recipient))
    return 'Select an Email field for customer confirmations in Delivery.'
  for (const target of ['owner', 'customer'] as const) {
    if (target === 'customer' && !cfg.enabled) continue
    const names = new Set(tokensFor(d, target).map((t) => t.key))
    for (const part of ['subject', 'body'] as const) {
      const text = cfg[target][part]
      const matches = Array.from(text.matchAll(/\{\{([a-z0-9_.]+)\}\}/g))
      if (
        matches.length > 40 ||
        (part === 'body' && matches.filter((m) => m[1] === 'answers').length > 1)
      )
        return 'Use up to 40 placeholders and only one All answers block per email.'
      if (
        matches.some((m) => !names.has(m[1]!) || (m[1] === 'answers' && part === 'subject')) ||
        /\{\{|\}\}/.test(text.replace(/\{\{[a-z0-9_.]+\}\}/g, ''))
      )
        return (
          'Check the placeholders in the ' +
          target +
          ' ' +
          part +
          ' under Delivery → Email templates.'
        )
    }
  }
}
const escapeHtml = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const header = (s: string) =>
  Array.from(s.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim())
    .slice(0, 180)
    .join('')
export function renderEmail(
  d: Design,
  target: Audience,
  item: {
    answers: Record<string, string>
    submissionId: string
    details: string
    estimate?: string
  },
) {
  const cfg = d.emails ?? defaultsFor(d)
  const message = cfg[target]
  const brand = cfg.brand.trim() || d.title
  const first =
    d.fields.find((f) => f.type === 'text' && f.key === 'first_name') ??
    d.fields.find((f) => f.type === 'text' && f.key === 'name')
  const word = (first ? (item.answers[first.key] ?? '') : '').trim().split(/\s+/)[0] ?? ''
  const values = new Map<string, string>([
    ['form_title', d.title],
    ['brand', brand],
    ['estimate', item.estimate ?? ''],
    ['reference', item.submissionId.slice(0, 8).toUpperCase()],
    ['first_name', /^[\p{L}][\p{L}\p{M}'’-]{0,39}$/u.test(word) ? word : 'there'],
  ])
  if (target === 'owner') values.set('answers', item.details)
  for (const { key } of tokensFor(d, target))
    if (key.startsWith('field.')) values.set(key, item.answers[key.slice(6)] ?? '')
  const fill = (s: string) =>
    s.replace(/\{\{([a-z0-9_.]+)\}\}/g, (_, k) => values.get(k) ?? '').trim()
  const subject =
    (d.access === 'chat' && target === 'owner' ? '[Chat] ' : '') +
    (header(fill(message.subject)) || header(d.title))
  const text =
    fill(message.body) || (target === 'owner' ? item.details : 'Thank you for your enquiry.')
  if (message.format === 'plain') return { subject, text }
  const accent = /^#[0-9a-f]{6}$/i.test(cfg.accent) ? cfg.accent : '#155cc8'
  const html =
    '<div style="background:#eff3f8;padding:24px 12px;font:16px/1.6 Arial,sans-serif;color:#172b46">' +
    '<div style="max-width:560px;margin:auto;background:#fff;border-radius:12px;border-top:5px solid ' +
    accent +
    ';padding:28px;overflow-wrap:anywhere">' +
    '<div style="font-size:14px;font-weight:bold;letter-spacing:.4px">' +
    escapeHtml(brand) +
    '</div>' +
    '<h1 style="font-size:23px;line-height:1.25;margin:18px 0 22px">' +
    escapeHtml(subject) +
    '</h1>' +
    '<div>' +
    escapeHtml(text).replace(/\r\n?|\n/g, '<br>') +
    '</div></div></div>'
  return { subject, text, html }
}
