import { z } from 'zod'
import { estimate, visible } from './flow.mjs'
import { hasFlow } from './model.ts'
import { parseColour } from './colour.ts'
import { choices, layout, list, rules, type Design, type Field } from './model.ts'
const escape = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
function control(f: Field, i: number, uploads: string) {
  const accept =
    uploads === 'pdf' ? '.pdf' : uploads === 'images' ? '.jpg,.jpeg,.png' : '.pdf,.jpg,.jpeg,.png'
  const hintTypes =
    uploads === 'pdf' ? 'PDF' : uploads === 'images' ? 'JPEG or PNG' : 'PDF, PNG or JPEG'
  const key = escape(f.key),
    label = escape(f.label),
    id = 'f' + i,
    hint = escape(f.hint)
  if (layout(f.type)) return f.type === 'heading' ? `<h2>${label}</h2>` : `<p>${label}</p>`
  if (f.type === 'hidden') return `<input type="hidden" name="${key}" value="${hint}">`
  const required = f.required ? 'required' : ''
  const attr = `name="${key}" id="${id}" ${required}`
  const title = label + (required ? ' <span aria-hidden="true">*</span>' : '')
  let html = ''
  const opts = f.type === 'rating' ? ['1', '2', '3', '4', '5'] : f.options
  if (['radio', 'rating', 'checks'].includes(f.type)) {
    const checks = f.type === 'checks'
    html = `<fieldset ${checks && required ? 'data-many' : ''}><legend>${title}</legend>${opts.map((v) => `<label class="item"><input type="${checks ? 'checkbox' : 'radio'}" name="${key}" value="${escape(v)}" ${checks ? '' : required}>${escape(v)}</label>`).join('')}</fieldset>`
  } else if (f.type === 'checkbox')
    html = `<label class="item"><input type="checkbox" ${attr} value="yes">${title}</label>`
  else {
    html = `<label for="${id}">${title}</label>`
    if (f.type === 'textarea')
      html += `<textarea class="control" rows="4" maxlength="12000" ${attr}></textarea>`
    else if (choices(f.type))
      html += `<select class="control" ${attr} ${list(f.type) ? 'multiple' : ''}>${list(f.type) ? '' : '<option value="">Choose…</option>'}${opts.map((v) => `<option>${escape(v)}</option>`).join('')}</select>`
    else
      html += `<input class="control" type="${f.type}" ${attr} ${f.type === 'file' ? 'accept="' + accept + '"' : f.type === 'number' ? 'step="any"' : 'maxlength="500"'}>`
  }
  return `<div class="field ${f.half ? 'half' : ''}">${html}${hint ? `<small>${hint}</small>` : ''}${f.type === 'file' ? '<small>' + hintTypes + ' · 1 MB maximum</small>' : ''}</div>`
}
export function flowInfo(d: Design, names: Record<string, string> = {}) {
  return {
    quote: d.quote ? { ...d.quote, pdf: undefined } : undefined,
    firstStep: d.firstStep || 'Your details',
    fields: d.fields.map((f) => ({
      key: f.key,
      name: names[f.key] || f.key,
      label: f.label,
      type: f.type,
      layout: layout(f.type),
      required: f.required,
      step: f.step,
      when: f.when,
    })),
  }
}
export function render(d: Design, script = '') {
  const interactive = hasFlow(d)
  const preview =
    !script && interactive ? ' data-flow="' + escape(JSON.stringify(flowInfo(d))) + '"' : ''
  const ink = parseColour(d.ink)!
  const accent = parseColour(d.accent)!.css
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(d.title)}</title><style>
 *{box-sizing:border-box}body{margin:0;background:${parseColour(d.background)!.css};color:${ink.css};font:16px/1.5 ${d.font};overflow-wrap:anywhere}
 form{width:min(100%,760px);margin:auto;padding:clamp(18px,5vw,42px);display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:${d.gap}px}
 form>*{grid-column:1/-1;min-width:0}h1,h2,p{margin:0;white-space:pre-line}h1{font-size:clamp(24px,5vw,34px);line-height:1.2;letter-spacing:-.035em}h2{font-size:20px}
 label,legend{font-weight:600;font-size:.9rem;display:block}fieldset,legend{min-width:0;border:0;margin:0;padding:0}
 .control,button{display:block;font:inherit;border-radius:${d.radius}px;width:100%;padding:11px 14px}
 .control{margin-top:6px;border:1px solid ${ink.hex}40;color:inherit;background:${parseColour(d.surface)!.css};min-height:46px}
 textarea{resize:vertical}input[type=color]{padding:4px}input{accent-color:${accent}}:focus-visible{outline:3px solid ${accent};outline-offset:2px}
 .item{display:inline-flex;gap:8px;margin:6px 16px 0 0;align-items:center;font-weight:400}small{display:block;margin-top:5px}
 button{background:${accent};color:${parseColour(d.buttonInk)!.css};border:0;font-weight:650;cursor:pointer}button:disabled{cursor:wait;opacity:.8}
 .terra-estimate{display:grid;gap:6px;padding:18px;border:1px solid ${accent};border-radius:${d.radius}px;font-variant-numeric:tabular-nums}
 .terra-estimate div{display:flex;justify-content:space-between;gap:10px;font-size:.9rem}.terra-estimate span{white-space:nowrap}.terra-estimate strong{font-size:1.12rem}
 .terra-checkout{display:block;text-align:center;text-decoration:none;padding:14px;border-radius:${d.radius}px;background:${accent};color:${parseColour(d.buttonInk)!.css};font-weight:650}
 .terra-download{background:transparent;border:1px solid currentColor;color:inherit}
 .trap{display:none}output:empty{display:none}@media(min-width:500px){.half{grid-column:span 1}}
 ${d.css}
 .terra-progress{display:grid;gap:9px;font-size:.88rem}.terra-progress progress{height:7px;width:100%;border:0;accent-color:${accent};background:${ink.hex}20;border-radius:8px;overflow:hidden}
 .terra-progress progress::-webkit-progress-bar{background:transparent}.terra-progress progress::-webkit-progress-value{background:${accent}}
 form>.terra-back{background:transparent;color:inherit;border:1px solid ${ink.hex}55;grid-column:1}
 .terra-back:not([hidden])~button:not([hidden]){grid-column:2}
 [hidden]{display:none!important}
 </style><form method="post"${preview}><h1>${escape(d.title)}</h1>${d.description ? `<p>${escape(d.description)}</p>` : ''}
 ${d.fields
   .map((f, i) => {
     const html = control(f, i, rules(d).uploads)
     return interactive
       ? html.replace(/^<([a-z0-9]+)/, '<$1 data-terra-field="' + escape(f.key) + '"')
       : html
   })
   .join(
     '',
   )}<input name="website_check" class="trap" tabindex="-1" autocomplete="off" aria-hidden="true">
 ${d.payment ? `<div data-terra-pay class="terra-estimate"><div>${d.payment.live ? 'One-time payment' : 'Test payment'} · ${d.quote ? 'Full quote total' : escape(d.payment.currency + ' ' + Number(d.payment.amount).toFixed(2))}</div>${d.payment.provider === 'both' ? '<label>Pay with<select class="control" data-terra-provider><option value="stripe">Stripe</option><option value="paypal">PayPal</option></select></label>' : '<small>Secure checkout with ' + (d.payment.provider === 'stripe' ? 'Stripe' : 'PayPal') + '</small>'}</div>` : ''}
 <button data-terra-submit type="${script ? 'submit' : 'button'}">${d.payment ? 'Continue to checkout' : escape(d.submit)}</button><output role="status"></output></form>${script}</html>`
}
function pattern(f: Field) {
  switch (f.type) {
    case 'email':
      return z.email().max(254)
    case 'url':
      return z.url({ protocol: /^https?$/ }).max(500)
    case 'tel':
      return z.string().regex(/^(?=(?:\D*\d){5})[+() .\d-]{5,45}$/)
    case 'date':
      return z.iso.date()
    case 'time':
      return z.iso.time({ precision: -1 })
    case 'datetime-local':
      return z
        .string()
        .refine(
          (v) =>
            z.iso.date().safeParse(v.split('T')[0]).success &&
            /^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(v),
        )
    case 'week':
      return z.string().regex(/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/)
    case 'month':
      return z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    case 'color':
      return z.string().regex(/^#[a-f0-9]{6}$/i)
    case 'number':
      return z
        .string()
        .max(40)
        .regex(/^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/)
        .refine((v) => Number.isFinite(Number(v)))
    case 'range':
      return z
        .string()
        .regex(/^\d{1,3}$/)
        .refine((v) => Number(v) <= 100)
    case 'rating':
      return z.enum(['1', '2', '3', '4', '5'])
    case 'checkbox':
      return z.literal('yes')
    case 'select':
    case 'radio':
      return z.enum(f.options)
    case 'textarea':
      return z
        .string()
        .max(12000)
        .regex(/^[^\0]*$/)
    default:
      return z
        .string()
        .max(500)
        .regex(/^[^\0\r\n]*$/)
  }
}
export function schema(d: Design) {
  const fields = d.fields
    .filter((f) => !layout(f.type))
    .map((f) => {
      let rule: z.ZodType = list(f.type)
        ? z.array(z.enum(f.options)).min(1).max(f.options.length)
        : f.type === 'file'
          ? z
              .string()
              .max(1400000)
              .regex(/^data:(application\/pdf|image\/png|image\/jpeg);base64,[a-zA-Z0-9+/]+=*$/)
          : pattern(f)
      rule = rule.describe(f.label)
      return [f.key, f.required && !f.when ? rule : rule.optional()]
    })
  return z.strictObject({
    submissionId: z.uuid(),
    answers: z.strictObject(Object.fromEntries(fields)),
  })
}
export type Normalised = {
  submissionId: string
  answers: Record<string, string>
  details: string
  breakdown?: { items: string[][]; subtotal: string; discount: string; tax: string }
  estimate?: string
  attachment: string | null
}
export function normalise(d: Design, input: unknown): Normalised | string {
  const r = schema(d).safeParse(input)
  if (!r.success)
    return (
      'Check ' +
      (d.fields.find((f) => f.key === r.error.issues[0]?.path[1])?.label ??
        'the submitted fields') +
      '.'
    )
  const answers: Record<string, string> = {}
  let attachment: string | null = null
  const lines: string[] = []
  const active = new Set<string>()
  for (const f of d.fields) {
    if (layout(f.type)) continue
    const value = r.data.answers[f.key]
    if (!visible(f, active, r.data.answers)) {
      if (value !== undefined) return 'Remove the answer for ' + f.label + '.'
      continue
    }
    active.add(f.key)
    if (value === undefined && f.required) return 'Check ' + f.label + '.'
    if (value === undefined) continue
    let v = Array.isArray(value) ? value.join(', ') : String(value).trim()
    if (!v || (Array.isArray(value) && new Set(value).size !== value.length))
      return 'Check ' + f.label + '.'
    if (f.type === 'file') {
      const [header, encoded] = v.split(',')
      const file = Buffer.from(encoded!, 'base64')
      const ext =
        header === 'data:image/png;base64'
          ? 'png'
          : header === 'data:image/jpeg;base64'
            ? 'jpg'
            : 'pdf'
      const magic = { png: '89504e470d0a1a0a', jpg: 'ffd8ff', pdf: '255044462d' }[ext]
      if (file.length > 1048576 || !file.subarray(0, 8).toString('hex').startsWith(magic))
        return 'Upload a PDF, JPEG or PNG up to 1 MB.'
      attachment = encoded!
      v = 'attachment.' + ext
    }
    answers[f.key] = v
    lines.push(f.label + ': ' + v)
  }
  const price = d.quote ? estimate(d.quote, d.fields, r.data.answers) : null
  if (price?.error) return price.error
  if (price?.total)
    lines.push(...price.rows.map(([k, v]) => k + ': ' + v), 'Estimated total: ' + price.total)
  const details = lines.join('\n')
  if (!details || details.length > 20000)
    return 'Enter at least one answer and keep the total under 20,000 characters.'
  return {
    answers,
    details,
    submissionId: r.data.submissionId,
    attachment,
    ...(price?.total ? { estimate: price.total, breakdown: price.breakdown } : {}),
  }
}
