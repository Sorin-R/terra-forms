// Works with the generated page and with a form you already have.
;(() => {
  const script = document.currentScript
  const form = document.querySelector(script.dataset.selector || 'form')
  if (!(form instanceof HTMLFormElement) || form.hasAttribute('data-terra-bound')) return
  form.setAttribute('data-terra-bound', '')
  const fields = JSON.parse(script.dataset.fields)
  const status = form.querySelector('output[role="status"]') || document.createElement('output')
  status.setAttribute('role', 'status')
  if (!status.parentNode) {
    if (script.dataset.flow) form.append(status)
    else form.after(status)
  }
  /* FORM_FLOW */
  const provider = script.dataset.provider
  let method = form.querySelector('[data-terra-provider]')
  if (provider === 'both' && !method) {
    const label = document.createElement('label')
    label.textContent = 'Pay with'
    method = document.createElement('select')
    method.add(new Option('Stripe', 'stripe'))
    method.add(new Option('PayPal', 'paypal'))
    label.append(method)
    const action = form.querySelector('button[type=submit],input[type=submit],button:not([type])')
    if (action) action.before(label)
    else form.append(label)
  }
  const flow = script.dataset.flow ? attachFlow(form, JSON.parse(script.dataset.flow)) : null
  // Only the hosted page participates. Never intercept a customer's existing form.
  if (parent !== window && script.dataset.terraHosted === 'yes') {
    if (new URLSearchParams(location.search).get('tf-preview') === '1') {
      form.addEventListener('submit', (event) => {
        event.preventDefault()
        status.textContent = 'Preview only. No answers were sent.'
      })
      return
    }
    let observer
    window.addEventListener('message', (event) => {
      if (event.source !== parent || event.data !== 'terra-forms:measure' ||
          !/^https?:\/\//.test(event.origin)) return
      const report = () => {
        const height = Math.ceil(document.body.getBoundingClientRect().height)
        parent.postMessage({ type: 'terra-forms:height', height }, event.origin)
      }
      observer?.disconnect()
      report()
      if ('ResizeObserver' in window) {
        observer = new ResizeObserver(report)
        observer.observe(document.body, { box: 'border-box' })
      }
    })
  }
  const url = new URL(script.dataset.endpoint || '/submit', script.src)
  if (!form.querySelector('[name="website_check"]')) {
    const trap = document.createElement('input')
    trap.name = 'website_check'
    trap.autocomplete = 'off'
    trap.tabIndex = -1
    trap.hidden = true
    form.append(trap)
  }
  const send = async (target, body) => {
    const response = await fetch(target, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const result = await response.json()
    if (!response.ok) throw Error(result.error || 'Please try again.')
    return result
  }
  let widget,
    token = '',
    started,
    session
  async function prepare() {
    try {
      const init = await send(url.href + '?start', {})
      if (!init.proof) throw Error('Check the form installation.')
      started = Date.now()
      if (init.siteKey && widget === undefined) {
        if (!window.turnstile)
          await new Promise((resolve, reject) => {
            const lib = document.createElement('script')
            lib.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
            lib.onload = resolve
            lib.onerror = () => reject(Error('Could not load verification. Check your connection.'))
            document.head.append(lib)
          })
        const box = document.createElement('div')
        box.dataset.terraVerification = ''
        box.style.gridColumn = '1 / -1'
        const button = form.querySelector('.terra-back,button[type=submit],input[type=submit]')
        if (button) button.before(box)
        else form.append(box)
        flow?.refresh()
        widget = window.turnstile.render(box, {
          sitekey: init.siteKey,
          action: 'terra_form',
          size: 'flexible',
          callback: (value) => {
            token = value
          },
          'expired-callback': () => {
            token = ''
          },
          'error-callback': () => {
            token = ''
            status.textContent = 'Verification failed. Try again.'
          },
        })
      }
      return init
    } catch (error) {
      status.textContent = error.message
      return null
    }
  }
  session = prepare()
  let revision = 0
  if (provider) form.addEventListener('input', () => revision++)
  let receiptButton
  let pending = false,
    prior,
    id
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (pending) return
    pending = true
    const version = revision
    const button = e.submitter
    try {
      const data = new FormData(form),
        answers = Object.create(null)
      if (button) button.disabled = true
      receiptButton?.remove()
      status.textContent = provider ? 'Preparing checkout…' : 'Sending…'
      for (const [key, name, type] of fields) {
        if (flow && !flow.includes(key)) continue
        const items = data.getAll(name),
          v = items[0]
        if (!v) continue
        if (type === 'file') {
          if (!(v instanceof File) || !v.size) continue
          if (v.size > 1048576) throw Error('The file is larger than 1 MB.')
          answers[key] = await new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result)
            reader.onerror = () => reject(Error('Cannot open file.'))
            reader.readAsDataURL(v)
          })
        } else if (String(v).trim()) {
          answers[key] =
            type === 'checks' || type === 'multiple'
              ? items
              : type === 'checkbox'
                ? 'yes'
                : String(v).trim()
        }
      }
      const selected = provider === 'both' ? method.value : provider
      const snapshot = JSON.stringify([answers, selected])
      if (prior !== snapshot) {
        id = crypto.randomUUID()
        prior = snapshot
      }
      let init = await session
      if (!init || Date.now() - started >= 7100000) init = await (session = prepare())
      if (!init) throw Error('Could not start the form. Check your connection and try again.')
      const wait = started + init.delay * 1000 - Date.now()
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait + 50))
      if (init.siteKey && !token) throw Error('Please complete the verification first.')
      const result = await send(url, {
        submissionId: id,
        provider: selected,
        answers,
        proof: init.proof,
        turnstile: token,
        website_check: data.get('website_check') || '',
      })
      if (provider && !result.checkout) throw Error('Check the installed payment settings.')
      if (result.checkout) {
        if (version !== revision) throw Error('Your answers changed. Check them before continuing.')
        const link = document.createElement('a')
        link.href = result.checkout
        if (
          ![
            'https://checkout.stripe.com',
            'https://www.paypal.com',
            'https://www.sandbox.paypal.com',
          ].includes(link.origin)
        )
          throw Error('Invalid checkout address.')
        link.target = '_top'
        link.rel = 'noreferrer'
        link.className = 'terra-checkout'
        link.textContent =
          (result.live ? 'Pay ' : 'Test payment · ') +
          result.total +
          ' with ' +
          (selected === 'stripe' ? 'Stripe' : 'PayPal') +
          ' →'
        status.textContent =
          'Review the total and continue to secure checkout. Your form will be sent after payment.'
        status.after(link)
        receiptButton = link
        if (button) button.hidden = true
        const reset = () => {
          link.remove()
          status.textContent = ''
          if (button) button.hidden = false
        }
        form.addEventListener('input', reset, { once: true })
        link.focus()
        return
      }
      if (result.received !== true) throw Error('Please try again.')
      HTMLFormElement.prototype.reset.call(form)
      prior = id = undefined
      status.textContent =
        script.dataset.success +
        (result.estimate ? ' Estimated total: ' + result.estimate + '.' : '') +
        (result.confirmation === 'unavailable'
          ? ' We received your enquiry but could not confirm the receipt email. No need to resubmit.'
          : '')
      if (result.document) {
        const doc = result.document
        receiptButton = document.createElement('button')
        receiptButton.type = 'button'
        receiptButton.className = 'terra-download'
        receiptButton.textContent = 'Download quotation PDF'
        receiptButton.addEventListener('click', () => {
          try {
            downloadQuote(doc)
          } catch {
            status.textContent =
              'Enquiry received. Download unavailable. Keep your reference ' + doc.reference + '.'
          }
        })
        status.after(receiptButton)
      }
      session = prepare()
    } catch (error) {
      status.textContent = error.message
      if (error.message.includes('session expired')) session = prepare()
    } finally {
      if (widget !== undefined && token) {
        token = ''
        window.turnstile.reset(widget)
      }
      pending = false
      if (button) button.disabled = false
    }
  })
})()
