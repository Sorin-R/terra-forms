import {
  choices,
  priceable,
  design,
  problem,
  type Design,
  type Pricing,
  type DocumentSettings,
} from './model.ts'
import { estimate, quotation, visible } from './flow.mjs'
import { downloadQuote } from './pdf.mjs'
import { FileDown } from 'lucide-react'
import { useState } from 'react'

export function PricingPanel({
  d,
  update,
  close,
}: {
  d: Design
  update: (v: Partial<Design>) => void
  close: () => void
}) {
  const [error, setError] = useState('')
  const q = d.quote
  const fields = d.fields.filter(priceable)
  const stale = q?.rates.filter(
    (r) =>
      !fields.some(
        (f) =>
          f.key === r.key && (choices(f.type) ? f.options.includes(r.option) : r.option === ''),
      ),
  )
  const edit = (v: Partial<Pricing>) => {
    if (q) update({ quote: { ...q, ...v } })
  }
  const pdf = q?.pdf
  const editPdf = (change: Partial<DocumentSettings>) => {
    if (pdf) edit({ pdf: { ...pdf, ...change } })
  }
  function sample() {
    setError('')
    try {
      const form = design.parse(d)
      if (!form.quote?.pdf || problem(form)) throw Error()
      const answers: Record<string, string | string[]> = Object.create(null)
      const active = new Set<string>()
      for (const f of form.fields) {
        if (!visible(f, active, answers)) continue
        active.add(f.key)
        if (f.type === 'checkbox') answers[f.key] = 'yes'
        else if (['number', 'range'].includes(f.type)) answers[f.key] = '2'
        else if (['checks', 'multiple'].includes(f.type)) answers[f.key] = f.options
        else if (f.options[0]) answers[f.key] = f.options[0]
      }
      if (form.quote.pdf.customer) answers[form.quote.pdf.customer] = 'Alex Morgan'
      const price = estimate(form.quote, form.fields, answers)
      if (!price.total) throw Error()
      downloadQuote(
        quotation(form, price, answers, 'SAMPLE', new Date().toISOString().slice(0, 10)),
      )
    } catch {
      setError('Check the form and prices before downloading the sample.')
    }
  }
  function amount(key: string, option: string, label: string) {
    if (!q) return null
    const same = (r: Pricing['rates'][number]) => r.key === key && r.option === option
    return (
      <label className="priceRow" key={option}>
        <span>{label}</span>
        <input
          inputMode="decimal"
          maxLength={9}
          placeholder="0.00"
          value={q.rates.find(same)?.price ?? ''}
          onChange={(e) => {
            const price = e.target.value
            const rates = q.rates.filter((r) => !same(r))
            if (price) rates.push({ key, option, price })
            rates.sort(
              (a, b) =>
                fields.findIndex((f) => f.key === a.key) - fields.findIndex((f) => f.key === b.key),
            )
            edit({ rates })
          }}
        />
      </label>
    )
  }
  return (
    <div className="stack">
      <button onClick={close}>← All fields</button>
      <h2>Instant quote</h2>
      <label className="securityCheck">
        <input
          type="checkbox"
          checked={!!q}
          onChange={(e) => {
            if (e.target.checked)
              update({ quote: { currency: 'GBP', base: '0', discount: '0', tax: '0', rates: [] } })
            else if (confirm('Remove these prices? You can restore a saved version from My forms.'))
              update({ quote: undefined })
          }}
        />
        Show a live estimate
      </label>
      {!q ? (
        <p>
          Add prices to choices and extras, or multiply a number by a unit price. Customers see a
          running estimate before they submit.
        </p>
      ) : (
        <>
          <div className="logicBox">
            <label className="securityCheck">
              <input
                type="checkbox"
                checked={!!pdf}
                onChange={(e) =>
                  edit({
                    pdf: e.target.checked
                      ? {
                          brand: d.emails?.brand ?? '',
                          accent: /^#[0-9a-f]{6}$/i.test(d.accent) ? d.accent : '#155cc8',
                          contact: '',
                          customer: '',
                          days: 14,
                          note: 'This estimate is subject to confirmation after we review your requirements.',
                        }
                      : undefined,
                  })
                }
              />
              Downloadable PDF quotation
            </label>
            {pdf ? (
              <>
                <small>
                  After a successful submission, visitors can download their itemised estimate. Use
                  a new installation with PDF support.
                </small>
                <label>
                  Business name
                  <input
                    value={pdf.brand}
                    maxLength={80}
                    placeholder="Your business"
                    onChange={(e) => editPdf({ brand: e.target.value })}
                  />
                </label>
                <label>
                  Public contact details
                  <input
                    value={pdf.contact}
                    maxLength={120}
                    placeholder="Business email or phone"
                    onChange={(e) => editPdf({ contact: e.target.value })}
                  />
                </label>
                <label>
                  Prepared for
                  <select
                    value={pdf.customer}
                    onChange={(e) => editPdf({ customer: e.target.value })}
                  >
                    <option value="">Omit customer name</option>
                    {d.fields
                      .filter((f) => f.type === 'text')
                      .map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.label}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="priceRow">
                  Valid for (days)
                  <input
                    type="number"
                    min="0"
                    max="365"
                    value={pdf.days}
                    onChange={(e) => editPdf({ days: Number(e.target.value) })}
                  />
                </label>
                <small>Use 0 to omit the expiry date. Dates use UTC.</small>
                <label className="priceRow">
                  PDF accent
                  <input
                    type="color"
                    value={pdf.accent}
                    onChange={(e) => editPdf({ accent: e.target.value })}
                  />
                </label>
                <label>
                  Terms
                  <textarea
                    rows={3}
                    value={pdf.note}
                    maxLength={500}
                    onChange={(e) => editPdf({ note: e.target.value })}
                  />
                </label>
                <button onClick={sample}>
                  <FileDown />
                  Download sample PDF
                </button>
                <small>Uses example selections. No enquiry is submitted.</small>
                {error && <small role="alert">{error}</small>}
              </>
            ) : (
              <small>Offer a branded PDF after submission.</small>
            )}
          </div>
          <label>
            Currency
            <select
              value={q.currency}
              onChange={(e) => edit({ currency: e.target.value as Pricing['currency'] })}
            >
              {['GBP', 'EUR', 'USD', 'CAD', 'AUD', 'NZD', 'CHF', 'RON', 'INR', 'ZAR', 'AED'].map(
                (v) => (
                  <option key={v}>{v}</option>
                ),
              )}
            </select>
          </label>
          <small>
            Changing currency keeps the amounts you enter. Prices are visible to visitors.
          </small>
          <div className="logicBox">
            {(['base', 'discount', 'tax'] as const).map((k, i) => (
              <label className="priceRow" key={k}>
                <span>{['Base price', 'Discount (%)', 'Tax (%)'][i]}</span>
                <input
                  inputMode="decimal"
                  maxLength={9}
                  value={q[k]}
                  onChange={(e) => edit({ [k]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <small>
            Discount applies before tax. Enter amounts with up to two decimals. Leave optional
            prices blank to exclude them.
          </small>
          {stale && stale.length > 0 && (
            <button onClick={() => edit({ rates: q.rates.filter((r) => !stale.includes(r)) })}>
              Remove outdated prices ({stale.length})
            </button>
          )}
          {fields.map((f) => (
            <div key={f.key} className="logicBox">
              <b>{f.label}</b>
              {choices(f.type)
                ? f.options.map((o) => amount(f.key, o, o))
                : amount(f.key, '', f.type === 'checkbox' ? 'When selected' : 'Price per unit')}
            </div>
          ))}
          <p>
            Add dropdowns, choices, checkboxes or whole number quantities under Fields. Hidden
            answers are excluded.
          </p>
          {d.delivery !== 'email' && (
            <div className="logicBox">
              <label className="securityCheck">
                <input
                  type="checkbox"
                  checked={!!q.forward}
                  onChange={(e) => edit({ forward: e.target.checked })}
                />
                Forward the calculated total
              </label>
              <small>
                Add an <b>estimated_total</b> text field to the receiving Terra Desk form or API
                first. Only the server fills it.
              </small>
            </div>
          )}
          <p>
            The business email includes the estimate in All answers. Insert Estimated total in a
            confirmation email to share it with the customer.
          </p>
        </>
      )}
    </div>
  )
}
