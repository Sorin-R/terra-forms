import type { Design } from './model.ts'
import checkout from '../runtime/checkout.html?raw'
import script from '../runtime/checkout.js?raw'
import pdf from './pdf.mjs?raw'

export function paymentKeys(d: Design) {
  if (!d.payment) return []
  return [
    ...(d.payment.provider === 'paypal' ? [] : ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET']),
    ...(d.payment.provider === 'stripe'
      ? []
      : ['PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET', 'PAYPAL_WEBHOOK_ID']),
  ]
}
export function checkoutFiles(d: Design, dir: string, url: string, php: boolean) {
  if (!d.payment) return {}
  const endpoint = url + (php ? 'submit.php' : 'submit')
  const keys = paymentKeys(d)
  return {
    [dir + '/checkout.html']: checkout,
    [dir + '/checkout.js']: script
      .replace('./SUBMIT', php ? './submit.php' : '/submit')
      .replace('/* PDF */', () => pdf.replace(/^export function /gm, 'function ')),
    'PAYMENTS.md': [
      '# One-time checkout · ' + (d.payment.live ? 'LIVE · real charges' : 'TEST · sandbox only'),
      'Use a new installation on HTTPS. Replace the example domain with your own. Use the same environment for all credentials and webhook subscriptions. Never enter card details into form fields.',
      php
        ? 'Enable PHP cURL. Add the following settings during setup.php. Only the private config.php should store them.'
        : 'Run a single Node process and preserve the private payments/ directory. Put these settings in .env outside your web root.',
      keys.join(', '),
      ...(keys.includes('STRIPE_SECRET_KEY')
        ? [
            '## Stripe Checkout',
            'Create a snapshot webhook for checkout.session.completed at ' +
              endpoint +
              '?payment=stripe',
            'Use the account secret key and this endpoint’s whsec_ signing secret. https://docs.stripe.com/checkout/fulfillment',
          ]
        : []),
      ...(keys.includes('PAYPAL_CLIENT_ID')
        ? [
            '## PayPal Orders',
            'In the PayPal developer dashboard select the REST app. Register CHECKOUT.ORDER.APPROVED and PAYMENT.CAPTURE.COMPLETED at ' +
              endpoint +
              '?payment=paypal',
            'Use the app client ID, secret and webhook ID. https://developer.paypal.com/api/rest/webhooks/',
          ]
        : []),
      '## Payment tracking and recovery',
      'On your own server, open ' +
        endpoint.replace(/submit(\.php)?$/, 'maintain$1') +
        ' with your administrator account. Select View payments. Search by the eight-character reference on the return page or by provider. Refresh for recent activity.',
      'Check payment verifies the original amount and provider order. It cannot capture funds. For a PayPal approval without capture, check the approval webhook. For a verified payment awaiting delivery, check the destinations before using Retry delivery. Only unconfirmed destinations are retried. A missing acknowledgement may mean an earlier delivery succeeded. Customer confirmation emails are not resent.',
      '## Verify before accepting payments',
      'Test a small fixed price or the final quote in sandbox with test destinations. Check cancellation, success and webhook delivery after closing the browser. The setup wizard does not test merchant credentials. Test submissions can trigger real email and API delivery. Use a new installation with live keys to go live.',
      'Customers confirm the server total at hosted checkout. The supported total is 1.00 to 999,999.99, subject to provider limits. No shipping collection, recurring billing or automatic refunds. The configured destination gets the answers only after verified payment. Owner emails include the provider reference. API answer fields are unchanged. Use the provider dashboard to reconcile transactions, disputes or refunds.',
      'Pending orders store form details and answers privately. Completed orders discard the submitted answers but keep the optional quotation and payment reference. Old records are pruned after seven days on later checkout traffic. Keep private storage writable and backed up. Paid orders with delivery problems remain for recovery. Check the provider before resending webhook events or manually resolving an ambiguous delivery. Keep existing installations active while payments are in progress.',
    ].join('\n\n'),
  }
}
