/* PDF */
;(() => {
  // PayPal can append ?token=…&PayerID=… after our return fragment.
  // Only the original reference and server-issued secret authorise the status request.
  const fragment = location.hash.slice(1).split(/[?&]/, 1)[0]
  const [id, secret] = fragment.split('.')
  const heading = document.querySelector('h1'),
    message = document.querySelector('p'),
    button = document.querySelector('button')
  function show(title, info) {
    heading.textContent = title
    message.textContent = info
  }
  if (id === 'cancel')
    return show(
      'Checkout cancelled',
      'Use your browser’s Back button to return to the form. Check with the business before retrying if you authorised a payment.',
    )
  if (!/^[a-f0-9-]{36}\.[a-f0-9]{64}$/i.test(fragment))
    return show(
      'Check your payment',
      'No payment reference was supplied. Contact the business before paying again.',
    )
  document.querySelector('#ref').textContent = 'Reference · ' + id.slice(0, 8).toUpperCase()
  async function check() {
    button.hidden = true
    try {
      const response = await fetch('./SUBMIT?payment=return', {
        method: 'POST',
        redirect: 'error',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, secret }),
      })
      const r = await response.json()
      if (!r.paid || !response.ok) throw Error()
      if (r.held)
        show(
          r.live ? 'Payment confirmed' : 'Test payment confirmed',
          'Your form is awaiting delivery. Contact the business with your reference. Do not pay again.',
        )
      else {
        show(
          (r.live ? 'Payment confirmed' : 'Test payment confirmed') + ' · ' + r.total,
          r.success +
            (r.confirmation === 'unavailable'
              ? '\nThe confirmation email could not be verified.'
              : ''),
        )
        if (r.document) {
          button.hidden = false
          button.textContent = 'Download quotation PDF'
          button.onclick = () => downloadQuote(r.document)
        }
        return
      }
    } catch {
      show(
        'Payment not yet confirmed',
        'Check the status again in a moment. If this continues, contact the business with your reference before paying again.',
      )
    }
    button.hidden = false
  }
  button.onclick = check
  check()
})()
