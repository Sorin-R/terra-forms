import { useState } from 'react'
import { ArrowLeft, ArrowRight, Search, Eye } from 'lucide-react'
import { preset, type Field, type Design, type Pricing } from './model.ts'
import { render } from './engine.ts'
import { attachFlow } from './flow.mjs'
import './gallery.css'

function field(
  key: string,
  label: string,
  type: Field['type'] = 'text',
  options: string[] = [],
  required = true,
  half = false,
): Field {
  return { key, label, type, required, options, hint: '', half }
}
function select(key: string, label: string, ...choices: string[]) {
  return field(key, label, 'select', choices)
}
const extra = (key: string, label: string) => field(key, label, 'checkbox', [], false)
const details = (label: string) => field('details', label, 'textarea', [], false)
const date = (label: string) => field('date', label, 'date')
const contact = preset('Contact').fields.slice(0, 2)
const phone = field('phone', 'Phone number', 'tel', [], false)
const next = (f: Field, step: string) => ({ ...f, step })
const when = (f: Field, source: string, value: string): Field => ({
  ...f,
  when: { match: 'all', rules: [{ source, value, op: 'is' }] },
})
type Group = 'Quotes' | 'Bookings' | 'Enquiries' | 'Feedback'
const themes = {
  ocean: ['#eaf2fc', '#144d9f', '#132a48'],
  forest: ['#eff7f2', '#126555', '#143b31'],
  plum: ['#fbf1fb', '#7f3779', '#462643'],
  ink: ['#151f35', '#245ee5', '#f4f8ff'],
  sand: ['#fdf6ed', '#9a4823', '#492919'],
  violet: ['#f1f0ff', '#533eb4', '#2a215d'],
} as const
function example(
  group: Group,
  theme: keyof typeof themes,
  title: string,
  description: string,
  submit: string,
  fields: Field[],
  prices?: [string, string, number][],
) {
  const [background, accent, ink] = themes[theme]
  const quote: Pricing | undefined = prices
    ? {
        currency: 'GBP',
        base: '0',
        tax: '0',
        discount: '0',
        rates: prices.map(([key, option, price]) => ({ key, option, price: String(price) })),
        pdf: {
          brand: '',
          contact: '',
          days: 14,
          accent,
          note: 'This estimate is subject to confirmation after we review your requirements.',
          customer: 'name',
        },
      }
    : undefined
  const design: Design = {
    ...preset('Contact'),
    title,
    description,
    submit,
    fields,
    background,
    ink,
    accent,
    quote,
    surface: theme === 'ink' ? '#243552' : '#ffffff',
    radius: theme === 'sand' ? 2 : 10,
    font: ['sand', 'plum'].includes(theme) ? 'Georgia' : 'system-ui',
    firstStep: fields.some((f) => f.step) ? 'Your project' : undefined,
    css: 'h1 { color: ' + (theme === 'ink' ? '#9fc4ff' : accent) + '; }',
    success:
      group === 'Bookings'
        ? 'Thank you. We’ll contact you to confirm availability.'
        : group === 'Feedback'
          ? 'Thank you for sharing your feedback.'
          : 'Thank you. We’ve received your request.',
  }
  return { group, design }
}
const gallery = [
  example(
    'Quotes',
    'ocean',
    'Website project',
    'Choose a site and any extra services to see your estimate.',
    'Request quotation',
    [
      select('site', 'Website type', 'Landing page', 'Business website', 'Online store'),
      field('pages', 'Extra pages', 'number', [], false),
      extra('copy', 'Copywriting'),
      extra('search', 'Search optimisation'),
      ...contact,
    ],
    [
      ['site', 'Landing page', 500],
      ['site', 'Business website', 1250],
      ['site', 'Online store', 2400],
      ['pages', '', 75],
      ['copy', '', 180],
      ['search', '', 150],
    ],
  ),
  example(
    'Quotes',
    'forest',
    'Home cleaning',
    'Build your cleaning package and check the estimated cost.',
    'Request a clean',
    [
      select('clean', 'Type of clean', 'Standard clean', 'Deep clean'),
      field('rooms', 'Extra rooms', 'number', [], false),
      field('extras', 'Extras', 'checks', ['Oven', 'Fridge', 'Inside windows'], false),
      ...contact,
    ],
    [
      ['clean', 'Standard clean', 60],
      ['clean', 'Deep clean', 120],
      ['rooms', '', 15],
      ['extras', 'Oven', 25],
      ['extras', 'Fridge', 12],
      ['extras', 'Inside windows', 18],
    ],
  ),
  example(
    'Quotes',
    'plum',
    'Photography session',
    'Select a collection and tell us when you’d like to shoot.',
    'Request a session',
    [
      select('session', 'Collection', 'Portrait', 'Family', 'Brand photography'),
      extra('prints', 'Fine art prints'),
      date('Preferred session date'),
      ...contact,
    ],
    [
      ['session', 'Portrait', 175],
      ['session', 'Family', 260],
      ['session', 'Brand photography', 450],
      ['prints', '', 55],
    ],
  ),
  example(
    'Quotes',
    'sand',
    'Event catering',
    'Plan your guest list and add the finishing touches.',
    'Get a quotation',
    [
      field('guests', 'Number of guests', 'number'),
      extra('staff', 'On-site service'),
      extra('table', 'Tableware hire'),
      date('Event date'),
      ...contact,
    ],
    [
      ['guests', '', 32.5],
      ['staff', '', 175],
      ['table', '', 85],
    ],
  ),
  example(
    'Bookings',
    'violet',
    'Discovery call',
    'Tell us what you want to cover and suggest a day.',
    'Request a call',
    [
      select(
        'topic',
        'What would you like to discuss?',
        'Automation',
        'Website design',
        'Product strategy',
      ),
      date('Preferred day'),
      field('time', 'Preferred time', 'time'),
      ...contact,
      phone,
    ],
  ),
  example(
    'Bookings',
    'ink',
    'Workshop registration',
    'Reserve a place for yourself or your team.',
    'Request places',
    [
      select(
        'workshop',
        'Workshop',
        'AI for small businesses',
        'Design sprint',
        'Sales automation',
      ),
      field('places', 'Number of places', 'number'),
      ...contact,
      details('Accessibility requests'),
    ],
  ),
  example(
    'Bookings',
    'forest',
    'Site visit',
    'Request an on-site assessment for your property.',
    'Request a visit',
    [
      select('property', 'Property type', 'Home', 'Office', 'Retail unit'),
      field('postcode', 'Postcode'),
      date('Preferred day'),
      ...contact,
      phone,
    ],
  ),
  example(
    'Enquiries',
    'sand',
    'Renovation brief',
    'Describe the work and your ideal timeline.',
    'Send brief',
    [
      select('room', 'Project', 'Kitchen', 'Bathroom', 'Whole property', 'Other'),
      when(field('other', 'What would you like to renovate?'), 'room', 'Other'),
      select(
        'timing',
        'When should work start?',
        'As soon as possible',
        'Within 3 months',
        'Flexible',
      ),
      details('Scope of work'),
      next(contact[0]!, 'Contact details'),
      contact[1]!,
      phone,
    ],
  ),
  example(
    'Enquiries',
    'violet',
    'Client onboarding',
    'Share your goals and who will be involved.',
    'Send project details',
    [
      field('company', 'Company'),
      field('website', 'Existing website', 'url', [], false),
      field('goal', 'What does success look like?', 'textarea'),
      next(contact[0]!, 'Your team'),
      contact[1]!,
      details('Other stakeholders'),
    ],
  ),
  example(
    'Enquiries',
    'ocean',
    'Support request',
    'Help our team understand what happened. Leave out passwords and payment details.',
    'Request support',
    [
      select('area', 'Topic', 'Account access', 'Billing', 'Technical issue', 'Other'),
      when(field('device', 'Device and browser'), 'area', 'Technical issue'),
      field('details', 'What happened?', 'textarea'),
      ...contact,
    ],
  ),
  example(
    'Feedback',
    'plum',
    'Customer experience',
    'How was your recent experience with us?',
    'Share feedback',
    [
      field('score', 'Rate your experience from 1 to 5', 'rating'),
      details('What could we improve?'),
      extra('follow', 'I would like a reply'),
      when(field('email', 'Reply email', 'email'), 'follow', 'yes'),
    ],
  ),
  example(
    'Feedback',
    'ink',
    'Product feedback',
    'Help shape the next release.',
    'Submit feedback',
    [
      field('type', 'Feedback type', 'radio', ['Suggestion', 'Issue', 'Compliment']),
      field('details', 'What would you like us to know?', 'textarea'),
      field('email', 'Email for follow-up', 'email', [], false),
    ],
  ),
]
export function Gallery({ choose, close }: { choose: (d: Design) => void; close: () => void }) {
  const [filter, set] = useState('All'),
    [search, find] = useState(''),
    [preview, view] = useState<Design>()
  const results = gallery.filter(
    ({ design: d, group }) =>
      (filter === 'All' || filter === group) &&
      [
        d.title,
        d.description,
        group,
        d.quote ? 'PDF estimate' : '',
        ...d.fields.map((f) => f.label),
      ]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  if (preview)
    return (
      <section className="galleryPreview">
        <button onClick={() => view(undefined)}>
          <ArrowLeft /> Back to gallery
        </button>
        <div className="intro">
          <h1>{preview.title}</h1>
          <button className="primary" onClick={() => choose(preview)}>
            Use template <ArrowRight />
          </button>
        </div>
        <p>
          Try the form here. Nothing is sent.
          {preview.quote ? ' Replace the example prices and PDF details before installing.' : ''}
        </p>
        <iframe
          title="Template preview"
          sandbox="allow-same-origin"
          srcDoc={render(preview)}
          onLoad={(e) => {
            const form = e.currentTarget.contentDocument?.querySelector('form')
            if (form?.dataset.flow) attachFlow(form, JSON.parse(form.dataset.flow), true)
          }}
        />
      </section>
    )
  return (
    <section className="gallery">
      <button onClick={close}>
        <ArrowLeft /> My forms
      </button>
      <div className="intro">
        <div>
          <small>START FROM A TEMPLATE</small>
          <h1>Template gallery</h1>
        </div>
        <label className="gallerySearch">
          <Search />
          <input
            type="search"
            aria-label="Search templates"
            value={search}
            placeholder="Search templates"
            onChange={(e) => find(e.target.value)}
          />
        </label>
      </div>
      <div className="galleryFilters">
        {['All', 'Quotes', 'Bookings', 'Enquiries', 'Feedback'].map((g) => (
          <button key={g} aria-pressed={filter === g} onClick={() => set(g)}>
            {g}
          </button>
        ))}
        <small role="status">
          {results.length} {results.length === 1 ? 'template' : 'templates'}
        </small>
      </div>
      {!results.length && (
        <div className="empty">
          <p>No matches found.</p>
          <button
            onClick={() => {
              set('All')
              find('')
            }}
          >
            Clear filters
          </button>
        </div>
      )}
      <div className="library">
        {results.map(({ group, design: d }) => (
          <article className="libraryCard" key={d.title}>
            <button className="cardOpen" aria-label={'Preview ' + d.title} onClick={() => view(d)}>
              <div className="thumbnail" aria-hidden="true">
                <iframe sandbox="" title={d.title} tabIndex={-1} srcDoc={render(d)} />
              </div>
              <strong>
                {d.title}
                <Eye />
              </strong>
              <span>
                {group} · {d.fields.length} fields
                {d.quote
                  ? ' · Instant quote + PDF'
                  : d.fields.some((f) => f.step)
                    ? ' · Multi-step'
                    : d.fields.some((f) => f.when)
                      ? ' · Conditional'
                      : ''}
              </span>
            </button>
            <div className="libraryActions">
              <button onClick={() => view(d)}>Preview</button>
              <button
                className="primary"
                aria-label={'Use template ' + d.title}
                onClick={() => choose(d)}
              >
                Use template <ArrowRight />
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
