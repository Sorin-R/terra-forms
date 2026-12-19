// This predicate runs in the studio, the installed browser script and Node.js.
export function visible(field, active, answers) {
  if (!field.when) return true
  return field.when.rules[field.when.match === 'any' ? 'some' : 'every'](
    ({ source, op, value }) => {
      // A skipped source never triggers another branch, even for an "empty" rule.
      if (!active.has(source)) return false
      const answer = answers[source]
      const values = (Array.isArray(answer) ? answer : [answer])
        .map((x) => String(x ?? '').trim())
        .filter(Boolean)
      if (op === 'empty') return !values.length
      if (op === 'filled') return values.length > 0
      if (!values.length) return false
      if (op === 'not') return !values.includes(value)
      if (op === 'is') return values.includes(value)
      if (op === 'contains') return values.some((x) => x.includes(value))
      if (op === 'gt') return Number(values[0]) > Number(value)
      if (op === 'lt') return Number(values[0]) < Number(value)
      return false
    },
  )
}

// All monetary operations use integer minor units and percentage basis points.
export function estimate(q, fields, answers) {
  const cents = (s) => {
    const [a, b = ''] = s.split('.')
    return Number(a) * 100 + Number(b.padEnd(2, '0'))
  }
  const money = (n) =>
    q.currency +
    ' ' +
    Math.floor(n / 100).toLocaleString('en-GB') +
    '.' +
    String(n % 100).padStart(2, '0')
  const rows = []
  let subtotal = cents(q.base)
  if (subtotal) rows.push(['Base price', money(subtotal)])
  for (const rate of q.rates) {
    const field = fields.find((f) => f.key === rate.key)
    const raw = answers[rate.key]
    if (!field || !raw) continue
    const values = Array.isArray(raw) ? raw : [raw]
    if (!values.length || values[0] === '') continue
    const unit = field.type === 'number' || field.type === 'range'
    if (unit && !/^\d{1,4}$/.test(values[0]))
      return { error: 'Use a whole quantity from 0 to 9999 for ' + field.label + '.' }
    const n = unit ? Number(values[0]) : values.includes(rate.option || 'yes') ? 1 : 0
    if (!n) continue
    const price = cents(rate.price) * n
    subtotal += price
    rows.push([(rate.option || field.label) + (unit ? ' × ' + n : ''), money(price)])
  }
  if (subtotal > 99999999999) return { error: 'This estimate is too large. Reduce the quantities.' }
  const discount = Math.floor((subtotal * cents(q.discount) + 5000) / 10000)
  const tax = Math.floor(((subtotal - discount) * cents(q.tax) + 5000) / 10000)
  const breakdown = {
    items: rows.slice(),
    subtotal: money(subtotal),
    discount: discount ? '−' + money(discount) : '',
    tax: tax ? money(tax) : '',
  }
  if (discount) rows.push(['Discount', '−' + money(discount)])
  if (tax) rows.push(['Tax', money(tax)])
  const total = money(subtotal - discount + tax)
  return { total, rows, breakdown }
}

export function quotation(form, price, answers, reference, issued) {
  const { brand, accent, contact, days, customer, note } = form.quote.pdf
  return {
    ...price.breakdown,
    total: price.total,
    brand,
    accent,
    contact,
    days,
    note,
    title: form.title,
    reference,
    issued,
    customer: customer
      ? String(answers[customer] ?? '')
          .trim()
          .slice(0, 100)
      : '',
    discountRate: form.quote.discount,
    taxRate: form.quote.tax,
  }
}

export function attachFlow(form, flow, preview = false) {
  const doc = form.ownerDocument
  const submit = form.querySelector(
    'button[type="submit"],button:not([type]),input[type="submit"],[data-terra-submit]',
  )
  const status = form.querySelector('output[role="status"]') || doc.createElement('output')
  if (!status.parentNode) {
    status.setAttribute('role', 'status')
    form.append(status)
  }
  let validationMessage = ''
  const controls = [...form.querySelectorAll('input,textarea,select')]
  const original = new Map(controls.map((el) => [el, el.disabled]))
  const multi = flow.fields.some((f) => f.step)
  const titles = [flow.firstStep || 'Your details']
  let page = 0
  const rows = flow.fields.map((f) => {
    if (f.step) titles.push(f.step)
    const inputs = controls.filter((el) => el.name === f.name)
    const roots = [...form.querySelectorAll('[data-terra-field]')].filter(
      (el) => el.dataset.terraField === f.key,
    )
    if (!roots.length)
      for (const el of inputs) {
        const wrapper = el.closest('[data-terra-group],.field,.form-group,label')
        const safe =
          wrapper &&
          form.contains(wrapper) &&
          wrapper !== form &&
          [...wrapper.querySelectorAll('input,textarea,select,button')].every((item) =>
            inputs.includes(item),
          )
        roots.push(safe ? wrapper : el)
        for (const label of el.labels || []) if (!label.contains(el)) roots.push(label)
      }
    return { f, inputs, roots, step: titles.length - 1 }
  })
  const show = (el, on) => {
    if (!el) return
    el.hidden = !on
    if (!on) {
      if (el.style.display !== 'none') el.dataset.terraDisplay = el.style.display
      el.style.setProperty('display', 'none', 'important')
    } else if (el.style.display === 'none') el.style.display = el.dataset.terraDisplay || ''
  }
  const heading = doc.createElement('div')
  heading.className = 'terra-progress'
  heading.tabIndex = -1
  heading.setAttribute('aria-live', 'polite')
  const title = doc.createElement('strong')
  const meter = doc.createElement('progress')
  meter.setAttribute('aria-label', 'Form progress')
  heading.append(title, meter)
  const back = doc.createElement('button')
  back.type = 'button'
  back.className = 'terra-back'
  back.textContent = 'Back'
  const next = doc.createElement('button')
  next.type = 'submit'
  next.textContent = 'Next'
  next.className = 'terra-next'
  if (multi) {
    const first = rows.find((r) => r.roots.length)?.roots[0]
    if (first) first.before(heading)
    else form.prepend(heading)
    if (submit) submit.before(back, next)
    else form.append(back, next)
  }
  form.noValidate = true
  let quoteBox,
    quoteError = ''
  if (flow.quote) {
    quoteBox = doc.createElement('section')
    quoteBox.className = 'terra-estimate'
    quoteBox.setAttribute('aria-live', 'polite')
    quoteBox.setAttribute('aria-label', 'Estimate')
    const action = multi ? back : submit
    if (action) action.before(quoteBox)
    else form.append(quoteBox)
  }
  let pages = [],
    active = new Set()
  function refresh(focus = false) {
    const answers = Object.create(null)
    active = new Set()
    const steps = new Set()
    for (const { f, inputs, step } of rows) {
      const allowed = visible(f, active, answers)
      for (const el of inputs) el.disabled = !allowed || original.get(el)
      if (!allowed) continue
      active.add(f.key)
      if (!f.layout && f.type !== 'hidden') steps.add(step)
      const values = []
      for (const el of inputs) {
        if (el.disabled || (['checkbox', 'radio'].includes(el.type) && !el.checked)) continue
        if (el.type === 'select-multiple')
          values.push(...[...el.selectedOptions].map((o) => o.value))
        else values.push(f.type === 'checkbox' ? 'yes' : el.value)
      }
      answers[f.key] = values
    }
    if (quoteBox) {
      const calc = estimate(flow.quote, flow.fields, answers)
      quoteError = calc.error || ''
      const parts = []
      for (const [name, price] of calc.rows || []) {
        const line = doc.createElement('div'),
          amount = doc.createElement('span')
        amount.textContent = price
        line.append(name + ' ', amount)
        parts.push(line)
      }
      const total = doc.createElement('strong')
      total.textContent = quoteError || 'Estimated total · ' + calc.total
      parts.push(total)
      quoteBox.replaceChildren(...parts)
    }
    pages = [...steps]
    if (!steps.has(page)) page = pages[0] ?? 0
    for (const { roots, f, step } of rows) {
      for (const el of roots) show(el, step === page && active.has(f.key) && f.type !== 'hidden')
    }
    if (!multi) return
    const index = pages.indexOf(page)
    const last = index === pages.length - 1
    show(submit, last)
    show(form.querySelector('[data-terra-pay]'), last)
    show(next, !last)
    show(back, index > 0)
    show(form.querySelector('[data-terra-verification]'), last)
    const text = 'Step ' + (index + 1) + ' of ' + pages.length + ' · ' + titles[page]
    if (title.textContent !== text) title.textContent = text
    meter.max = pages.length || 1
    meter.value = index + 1
    if (focus) heading.focus()
  }
  function move(to) {
    page = to
    if (status) status.textContent = ''
    refresh(true)
  }
  function validate(step) {
    for (const { f, inputs, step: s } of rows) {
      if (s !== step || !active.has(f.key) || f.layout || f.type === 'hidden') continue
      const available = inputs.filter((el) => !el.disabled)
      const empty = !available.some((el) =>
        ['checkbox', 'radio'].includes(el.type) ? el.checked : el.value.trim(),
      )
      const invalid = available.find((el) => !el.validity.valid)
      if (invalid || (f.required && empty)) {
        if (page !== step) move(step)
        const target = invalid || available[0]
        validationMessage = 'Check ' + f.label + '.'
        status.textContent = validationMessage
        target?.focus()
        target?.reportValidity()
        return false
      }
    }
    return true
  }
  function advance(e) {
    refresh()
    const index = pages.indexOf(page)
    const last = index === pages.length - 1
    if (quoteError) {
      e.preventDefault()
      e.stopImmediatePropagation()
      status.textContent = validationMessage = quoteError
      return
    }
    const valid = last ? pages.every(validate) : validate(page)
    if (!valid || !last || preview) {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (valid && !last) move(pages[index + 1])
      else if (valid && preview && status) status.textContent = 'Preview complete. No answers sent.'
    }
  }
  form.addEventListener('submit', advance, true)
  if (preview) {
    // Preview runs from the parent of a sandboxed, script-free iframe.
    for (const button of [next, submit]) button?.addEventListener('click', advance)
  }
  function changed() {
    if (validationMessage && status.textContent === validationMessage) status.textContent = ''
    validationMessage = ''
    refresh()
  }
  form.addEventListener('input', changed)
  form.addEventListener('change', changed)
  form.addEventListener('reset', () =>
    queueMicrotask(() => {
      page = 0
      refresh()
    }),
  )
  back.addEventListener('click', () => move(pages[pages.indexOf(page) - 1]))
  refresh()
  return { refresh, includes: (key) => active.has(key) }
}
