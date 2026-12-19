import { z } from 'zod'
import { parseColour } from './colour.ts'
import { templateProblem } from './templates.ts'
export const kinds = {
  text: 'Short text',
  textarea: 'Long text',
  email: 'Email',
  tel: 'Phone number',
  url: 'Website',
  number: 'Number',
  select: 'Dropdown',
  radio: 'Single choice',
  checkbox: 'Checkbox',
  checks: 'Checkbox group',
  multiple: 'Multiple select',
  date: 'Date',
  time: 'Time',
  'datetime-local': 'Date & time',
  month: 'Month',
  week: 'Week',
  range: 'Slider',
  rating: 'Rating',
  color: 'Colour',
  file: 'File upload',
  hidden: 'Hidden value',
  heading: 'Section title',
  note: 'Paragraph',
}
export type Kind = keyof typeof kinds
export const choices = (type: Kind) => ['select', 'radio', 'checks', 'multiple'].includes(type)
export const layout = (type: Kind) => type === 'heading' || type === 'note'
export const list = (type: Kind) => type === 'multiple' || type === 'checks'
const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^\r\n\0]*$/)
const condition = z.strictObject({
  source: line(40).min(1),
  op: z.enum(['is', 'not', 'contains', 'filled', 'empty', 'gt', 'lt']),
  value: line(180),
})
export type Condition = z.infer<typeof condition>
const field = z.strictObject({
  step: line(70).min(1).optional(),
  when: z
    .strictObject({
      match: z.enum(['all', 'any']),
      rules: z.array(condition).min(1).max(8),
    })
    .optional(),
  key: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,39}$/)
    .refine(
      (v) =>
        ![
          'constructor',
          'prototype',
          'website_check',
          'dataset',
          'querySelector',
          'querySelectorAll',
          'replaceChildren',
          'addEventListener',
        ].includes(v),
    ),
  label: line(180).min(1),
  type: z.enum(Object.keys(kinds) as [Kind, ...Kind[]]),
  hint: line(240),
  required: z.boolean(),
  half: z.boolean(),
  options: z.array(line(100).min(1)).max(50),
})
export type Field = z.infer<typeof field>
const colour = z
  .string()
  .trim()
  .refine((v) => !!parseColour(v), 'Enter a valid colour.')
const security = z.strictObject({
  level: z.enum(['basic', 'recommended', 'advanced']),
  delay: z.number().int().min(0).max(15),
  limit: z.number().int().min(1).max(60),
  duplicate: z.boolean(),
  disposable: z.boolean(),
  domains: z.string().max(2000),
  phrases: z.string().max(2000),
  turnstile: z.boolean(),
  uploads: z.enum(['all', 'images', 'pdf']),
})
export type Protection = z.infer<typeof security>
export function defaults(level: Protection['level'] = 'recommended'): Protection {
  const basic = level === 'basic'
  return {
    level,
    delay: basic ? 0 : 3,
    limit: basic ? 20 : 5,
    duplicate: !basic,
    disposable: false,
    domains: '',
    phrases: '',
    turnstile: false,
    uploads: 'all',
  }
}
export function rules(d: Design) {
  return d.security?.level === 'advanced' ? d.security : defaults(d.security?.level)
}
const message = z.strictObject({
  format: z.enum(['plain', 'branded']),
  subject: line(180).min(1),
  body: z
    .string()
    .trim()
    .min(1)
    .max(6000)
    .regex(/^[^\0]+$/),
})
const emails = z.strictObject({
  brand: line(100),
  accent: z.string().regex(/^#[0-9a-f]{6}$/i),
  enabled: z.boolean(),
  recipient: line(40),
  owner: message,
  customer: message,
})
export type EmailSettings = z.infer<typeof emails>
const amount = z.string().regex(/^\d{1,6}(?:\.\d{1,2})?$/)
const percent = amount.refine((v) => Number(v) <= 100)
const documentSettings = z.strictObject({
  brand: line(80),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  days: z.number().int().min(0).max(365),
  contact: line(120),
  note: z
    .string()
    .trim()
    .max(500)
    .regex(/^[^\0]*$/),
  customer: line(40),
})
export type DocumentSettings = z.infer<typeof documentSettings>
const pricing = z.strictObject({
  pdf: documentSettings.optional(),
  forward: z.boolean().optional(),
  currency: z.enum(['GBP', 'EUR', 'USD', 'CAD', 'AUD', 'NZD', 'CHF', 'RON', 'INR', 'ZAR', 'AED']),
  base: amount,
  discount: percent,
  tax: percent,
  rates: z.array(z.strictObject({ key: line(40), option: line(180), price: amount })).max(300),
})
export type Pricing = z.infer<typeof pricing>
export const priceable = (f: Field) =>
  choices(f.type) || ['checkbox', 'number', 'range'].includes(f.type)
export const currencies = ['GBP', 'EUR', 'USD', 'CAD', 'AUD', 'NZD', 'CHF'] as const
const payment = z.strictObject({
  provider: z.enum(['stripe', 'paypal', 'both']),
  live: z.boolean(),
  amount: z.union([amount, z.literal('')]),
  currency: z.enum(currencies),
})
export const design = z.strictObject({
  payment: payment.optional(),
  quote: pricing.optional(),
  emails: emails.optional(),
  firstStep: line(70).min(1).optional(),
  security: security.optional(),
  title: line(100).min(1),
  description: z.string().trim().max(500),
  submit: line(50).min(1),
  success: line(240).min(1),
  origin: z
    .string()
    .max(250)
    .refine((v) => {
      try {
        return !v || (new URL(v).origin === v && /^https?:\/\//.test(v))
      } catch {
        return false
      }
    }),
  access: z.enum(['web', 'agent', 'chat']),
  delivery: z.enum(['both', 'desk', 'email', 'custom']).default('email'),
  fields: z.array(field).min(1).max(60),
  background: colour,
  ink: colour,
  accent: colour,
  buttonInk: colour,
  surface: colour,
  radius: z.number().int().min(0).max(40),
  font: z.enum(['system-ui', 'Georgia', 'Arial', 'monospace']),
  gap: z.number().int().min(6).max(40),
  css: z.string().max(4000),
})
export type Design = z.infer<typeof design>
export const properties =
  'color|background-color|border-color|border-width|border-radius|padding|margin|gap|font-size|font-weight|line-height|letter-spacing|text-align|text-transform|border-style|font-family'
export function validCSS(css: string) {
  const block =
    /^(form|h1|label|input|select|textarea|button|fieldset|legend|p|\.field|\.control)\s*\{([^{}]+)\}/
  let rest = css.trim()
  while (rest) {
    const match = rest.match(block)
    if (!match) return false
    for (const item of match[2]!.split(';')) {
      if (!item.trim()) continue
      const value = /^(?:background-color|color|border-color)\s*:\s*(.+)$/.exec(item.trim())?.[1]
      if (value && parseColour(value)?.css === value) continue
      if (
        !new RegExp(
          '^(' + properties + ')\\s*:\\s*(#[a-fA-F0-9]{3,8}|[a-zA-Z0-9% .-]{1,60})$',
        ).test(item.trim())
      )
        return false
    }
    rest = rest.slice(match[0].length).trim()
  }
  return true
}
export const canTrigger = (f: Field) => !layout(f.type) && !['hidden', 'file'].includes(f.type)
export const isInput = (f: Field) => !layout(f.type) && f.type !== 'hidden'
export const hasFlow = (d: Design) => !!d.quote || d.fields.some((f) => f.step || f.when)
export function valuesFor(f: Field) {
  if (f.type === 'rating') return ['1', '2', '3', '4', '5']
  if (f.type === 'checkbox') return ['yes']
  return choices(f.type) ? f.options : []
}
export function operators(f: Field): Condition['op'][] {
  const ops: Condition['op'][] = ['is', 'not', 'filled', 'empty']
  if (['number', 'range', 'rating'].includes(f.type)) ops.push('gt', 'lt')
  if (['text', 'textarea', 'email', 'url', 'tel'].includes(f.type)) ops.push('contains')
  return ops
}
export function problem(d: Design) {
  if (d.payment) {
    if (d.access !== 'web') return 'Payments require a website form. Check Delivery.'
    if (d.fields.some((f) => f.type === 'file'))
      return 'Remove upload fields before accepting payments.'
    if (d.quote && !currencies.some((c) => c === d.quote?.currency))
      return 'Choose GBP, EUR, USD, CAD, AUD, NZD or CHF under Instant quote for checkout.'
    if (!d.quote && Number(d.payment.amount) < 1)
      return 'Set a price of at least 1.00 under Delivery → Payments.'
  }
  if (d.quote) {
    if (
      d.quote.pdf?.customer &&
      !d.fields.some((f) => f.type === 'text' && f.key === d.quote?.pdf?.customer)
    )
      return 'Select a current name field for the PDF under Fields → Instant quote.'
    if (d.quote.forward && d.fields.some((f) => f.key === 'estimated_total'))
      return 'The estimated_total key is reserved for forwarding the server estimate.'
    if (d.access !== 'web')
      return 'Instant quotes need a website form. Disable pricing under Fields or switch back to website delivery.'
    const codes = new Set<string>()
    for (const r of d.quote.rates) {
      const f = d.fields.find((f) => f.key === r.key)
      const id = JSON.stringify([r.key, r.option])
      if (
        codes.has(id) ||
        !f ||
        !priceable(f) ||
        (choices(f.type) ? !f.options.includes(r.option) : r.option !== '')
      )
        return 'Check outdated prices under Fields → Instant quote.'
      codes.add(id)
    }
  }
  const mailIssue = templateProblem(d)
  if (mailIssue) return mailIssue
  if (hasFlow(d) && d.access !== 'web')
    return 'Steps and visibility rules need a website form. Switch back to website delivery or remove them in Fields.'
  const earlier = new Map<string, Field>()
  let inputs = 0
  for (const f of d.fields) {
    if (f.step) {
      if (!inputs)
        return 'Each step needs a visible input. Move or merge the step before ' + f.label + '.'
      inputs = 0
    }
    if (isInput(f)) inputs++
    if (f.type === 'hidden' && f.when)
      return 'Remove the visibility rule on ' + f.label + ' or choose a visible input.'
    for (const c of f.when?.rules ?? []) {
      const source = earlier.get(c.source)
      if (!source || !canTrigger(source))
        return 'Choose an earlier input for the rule on ' + f.label + '.'
      if (!operators(source).includes(c.op)) return 'Check the comparison on ' + f.label + '.'
      if (['filled', 'empty'].includes(c.op)) continue
      if (!c.value) return 'Enter a comparison value for ' + f.label + '.'
      if (['gt', 'lt'].includes(c.op)) {
        if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(c.value) || !Number.isFinite(Number(c.value)))
          return 'Enter a number for the rule on ' + f.label + '.'
      } else if (valuesFor(source).length && !valuesFor(source).includes(c.value))
        return 'Choose a current option for the rule on ' + f.label + '.'
    }
    earlier.set(f.key, f)
  }
  if (!inputs && hasFlow(d))
    return 'Add an input to the final step or merge it with the previous step.'
  if (d.access === 'web') {
    const { domains, phrases } = rules(d)
    const entries = (s: string) =>
      s
        .split(/[\n,]/)
        .map((x) => x.trim())
        .filter(Boolean)
    if (
      entries(domains).some(
        (x) => !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(x),
      )
    )
      return 'Check Security. Use domain names such as example.org without @ or https://.'
    if ([domains, phrases].some((s) => entries(s).length > 50))
      return 'Use up to 50 entries per list in Security.'
    if (d.fields.some((f) => f.key === 'website_check'))
      return 'The field key website_check is reserved for spam protection.'
  }
  if (!validCSS(d.css)) return 'Check the CSS selectors and properties in Style.'
  if (!d.fields.some((f) => !layout(f.type) && f.type !== 'hidden')) return 'Add a visible input.'
  const keys = new Set<string>()
  for (const f of d.fields) {
    if (keys.has(f.key)) return 'Use a unique API key for each field. Duplicate field ' + f.key
    keys.add(f.key)
    if (choices(f.type) && (!f.options.length || new Set(f.options).size !== f.options.length))
      return 'Add unique choices for ' + f.label
    if (f.key === 'email' && f.type !== 'email') return 'The email key must use an Email field.'
  }
  if (d.fields.filter((f) => f.type === 'file').length > 1)
    return 'One upload field per form is supported.'
}
export function preset(type: string): Design {
  const f = (
    key: string,
    label: string,
    type: Kind = 'text',
    required = false,
    half = true,
    options: string[] = [],
  ): Field => ({ key, label, type, required, half, options, hint: '' })
  const basics = [f('name', 'Full name', 'text', true), f('email', 'Email address', 'email', true)]
  const quote = [
    f('phone', 'Phone number', 'tel'),
    f('company', 'Company'),
    f('service', 'Service', 'select', true, false, [
      'Website development',
      'AI integration',
      'Consultation',
      'Other',
    ]),
    f('budget', 'Budget'),
    f('timeline', 'Timeline'),
  ]
  if (type === 'Instant quote')
    return {
      ...preset('Contact'),
      title: 'Website estimate',
      description: 'Choose your package and extras for an instant estimate.',
      fields: [
        f('package', 'Website package', 'select', true, false, [
          'Landing page',
          'Business website',
        ]),
        f('pages', 'Additional pages', 'number', false, true),
        f('seo', 'SEO setup', 'checkbox', false, true),
        ...basics,
      ],
      quote: {
        currency: 'GBP',
        base: '0',
        discount: '0',
        tax: '0',
        rates: [
          { key: 'package', option: 'Landing page', price: '500' },
          { key: 'package', option: 'Business website', price: '1250' },
          { key: 'pages', option: '', price: '75' },
          { key: 'seo', option: '', price: '150' },
        ],
      },
    }
  const chat = type === 'Website chat'
  return {
    title:
      type === 'Contact'
        ? 'Get in touch'
        : type === 'Blank'
          ? 'New form'
          : chat
            ? 'Website chat enquiry'
            : 'Request a quote',
    origin: '',
    description: '',
    submit: 'Send enquiry',
    success: 'Thank you. We’ve received your enquiry.',
    access: chat ? 'chat' : 'web',
    delivery: 'email',
    fields:
      type === 'Blank'
        ? []
        : [
            ...basics,
            ...(type === 'Contact' ? [] : quote),
            ...(chat ? [f('conversation', 'Conversation link', 'url', false, false)] : []),
            f('details', 'How can we help?', 'textarea', true, false),
          ],
    background: '#ffffff',
    ink: '#192942',
    accent: '#155cc8',
    buttonInk: '#ffffff',
    surface: '#f4f7fb',
    radius: 12,
    font: 'system-ui',
    gap: 18,
    css: '',
  }
}
