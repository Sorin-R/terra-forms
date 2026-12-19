import { CreditCard } from 'lucide-react'
import { currencies, type Design } from './model.ts'
import { type Project, exampleHost } from './export.ts'
import { folder } from './php.ts'

export function Payments({ d, update }: { d: Design; update: (v: Partial<Design>) => void }) {
  const p = d.payment
  if (!p && d.access !== 'web') return null
  type Config = NonNullable<Design['payment']>
  const patch = (v: Partial<Config>) => p && update({ payment: { ...p, ...v } })
  return (
    <div className="guide stack">
      <b>
        <CreditCard /> Payments
      </b>
      <label className="check">
        <input
          type="checkbox"
          checked={!!p}
          onChange={(e) =>
            update({
              payment: e.target.checked
                ? { provider: 'both', live: false, amount: '', currency: 'GBP' }
                : undefined,
            })
          }
        />
        Collect a one-time payment
      </label>
      {!p ? (
        <small>Offer Stripe or PayPal at checkout.</small>
      ) : (
        <>
          <label>
            Payment provider
            <select
              value={p.provider}
              onChange={(e) => patch({ provider: e.target.value as Config['provider'] })}
            >
              <option value="both">Stripe and PayPal · customer chooses</option>
              <option value="stripe">Stripe</option>
              <option value="paypal">PayPal</option>
            </select>
          </label>
          {d.quote ? (
            <p>
              Charge the full quote in {d.quote.currency}, including discounts and tax. Edit prices
              under Fields → Instant quote.
            </p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <label>
                Fixed price
                <input
                  inputMode="decimal"
                  placeholder="25.00"
                  value={p.amount}
                  onChange={(e) => patch({ amount: e.target.value })}
                />
              </label>
              <label>
                Currency
                <select
                  value={p.currency}
                  onChange={(e) => patch({ currency: e.target.value as Config['currency'] })}
                >
                  {currencies.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <small>
            Checkout accepts totals from 1.00 to 999,999.99. Delivery starts only after payment is
            confirmed.
          </small>
          <label>
            Payment environment
            <select
              value={p.live ? 'live' : 'test'}
              onChange={(e) => patch({ live: e.target.value === 'live' })}
            >
              <option value="test">Test · no real charges</option>
              <option value="live">Live · real charges</option>
            </select>
          </label>
          <p>
            {p.live
              ? 'Live payments are enabled. Install with live credentials only.'
              : 'Use Stripe test keys or PayPal sandbox credentials on your server. Test submissions still reach configured destinations.'}{' '}
            The preview cannot charge anyone. Track payments in the installed form’s private
            dashboard.
          </p>
        </>
      )}
    </div>
  )
}
export function PaymentSetup({ p }: { p: Project }) {
  const pay = p.form.payment
  if (!pay) return null
  const url =
    (p.host || exampleHost) + (p.backend === 'php' ? '/' + folder(p) + '/submit.php' : '/submit')
  return (
    <details className="guide">
      <summary>Connect payments · {pay.live ? 'Live' : 'Test'}</summary>
      <p>
        Use a fresh installation and add credentials only on your own server in{' '}
        {p.backend === 'php' ? 'the PHP setup wizard' : '.env'}. Replace any example domain below.
        Register each webhook in the same environment.
      </p>
      {pay.provider !== 'paypal' && (
        <>
          <b>Stripe</b>
          <pre>{url + '?payment=stripe'}</pre>
          <p>
            Subscribe to checkout.session.completed. Save the secret key and webhook signing secret.
          </p>
        </>
      )}
      {pay.provider !== 'stripe' && (
        <>
          <b>PayPal</b>
          <pre>{url + '?payment=paypal'}</pre>
          <p>
            Subscribe to CHECKOUT.ORDER.APPROVED and PAYMENT.CAPTURE.COMPLETED. Save the client ID,
            secret and webhook ID.
          </p>
        </>
      )}
      <b>Track payments</b>
      <p>
        After installation, open this private dashboard with your administrator account. Search by
        reference, check payment and retry missed deliveries.
      </p>
      <pre>{url.replace(/submit(\.php)?$/, 'maintain$1')}</pre>
      <p>See PAYMENTS.md in your ZIP for setup and testing.</p>
    </details>
  )
}
