// A self-contained A4 renderer shared by the studio and the installed form.
// PDF content streams are ASCII. All variable text is encoded as hex, never PDF syntax.
export function makeQuotePdf(data) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const pages = [],
    images = [],
    commands = []
  const ink = '#162943',
    muted = '#50647e',
    rule = '#d8e1eb'
  const accent = /^#[\da-f]{6}$/i.test(data.accent) ? data.accent : '#155cc8'
  const rgb = (color) =>
    color
      .slice(1)
      .match(/../g)
      .map((c) => (parseInt(c, 16) / 255).toFixed(3))
      .join(' ')
  const clean = (s) =>
    String(s)
      .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  const hex = (v, n = 2) => v.toString(16).padStart(n, '0')
  const font = (size, bold) => (bold ? 'bold ' : '') + size + 'px Arial,sans-serif'
  function width(text, size, bold) {
    ctx.font = font(size, bold)
    return ctx.measureText(text).width
  }
  function wrap(value, max, size, bold = false) {
    const lines = []
    let line = ''
    for (const word of clean(value).split(' ')) {
      if (line && width(line + ' ' + word, size, bold) > max) {
        lines.push(line)
        line = ''
      }
      if (line) line += ' '
      for (const char of word) {
        if (line && width(line + char, size, bold) > max) {
          lines.push(line)
          line = ''
        }
        line += char
      }
    }
    if (line) lines.push(line)
    return lines
  }
  const box = (x, y, w, h, color) =>
    commands.push(rgb(color) + ' rg ' + [x, 842 - y - h, w, h].join(' ') + ' re f')
  function text(value, x, y, size = 11, bold = false, color = ink, right = false) {
    const s = clean(value)
    if (!s) return
    const w = width(s, size, bold)
    if (right) x -= w
    const latin = s
      .replaceAll('−', '-')
      .replaceAll('’', "'")
      .replaceAll('‘', "'")
      .replace(/[“”]/g, '"')
      .replace(/[–—]/g, '-')
    if (/^[\x20-\x7e\xa0-\xff]*$/.test(latin)) {
      const bytes = Array.from(latin, (c) => hex(c.charCodeAt(0))).join('')
      commands.push(
        'BT /' +
          (bold ? 'B' : 'R') +
          ' ' +
          size +
          ' Tf ' +
          rgb(color) +
          ' rg ' +
          x.toFixed(2) +
          ' ' +
          (842 - y) +
          ' Td <' +
          bytes +
          '> Tj ET',
      )
    } else {
      // Preserve browser shaping for names and labels outside WinAnsi.
      const img = document.createElement('canvas')
      const h = Math.ceil(size * 1.7),
        wide = Math.ceil(w + 5)
      img.width = wide * 3
      img.height = h * 3
      const paint = img.getContext('2d')
      paint.scale(3, 3)
      paint.fillStyle = 'white'
      paint.fillRect(0, 0, wide, h)
      paint.font = font(size, bold)
      paint.fillStyle = color
      paint.fillText(s, 2, size * 1.2)
      const bytes = atob(img.toDataURL('image/jpeg', 0.96).split(',')[1])
      const payload = Array.from(bytes, (c) => hex(c.charCodeAt(0))).join('') + '>'
      const index = images.push({ payload, width: img.width, height: img.height })
      const actual = s
        .split('')
        .map((c) => hex(c.charCodeAt(0), 4))
        .join('')
      commands.push(
        '/Span << /ActualText <feff' +
          actual +
          '> >> BDC q ' +
          wide +
          ' 0 0 ' +
          h +
          ' ' +
          (x - 2).toFixed(2) +
          ' ' +
          (842 - y + size * 1.2 - h).toFixed(2) +
          ' cm /I' +
          index +
          ' Do Q EMC',
      )
    }
  }
  const date = (n) =>
    new Date(Date.parse(data.issued + 'T00:00:00Z') + n * 86400000).toLocaleDateString('en-GB', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
  let y = 0
  const label = (s, x, top) => text(s, x, top, 9, true, muted)
  function start() {
    box(0, 0, 595, 7, accent)
    box(42, 37, 5, 20, accent)
    const name = data.brand || 'Project estimate'
    const names = wrap(name, 355, 13, true)
    const size =
      names.length === 1 ? Math.min(16, (355 * 13) / Math.max(1, width(clean(name), 13, true))) : 13
    names.forEach((s, i) => text(s, 56, 53 + 16 * i, size, true))
    text(
      data.reference === 'SAMPLE' ? 'SAMPLE ONLY' : 'REF / ' + data.reference,
      553,
      52,
      10,
      true,
      muted,
      true,
    )
    box(42, 74 + (names.length - 1) * 16, 511, 1, rule)
    y = 106 + (names.length - 1) * 16
  }
  function finish() {
    box(42, 786, 511, 1, rule)
    text('Quotation   /   ' + data.reference, 42, 810, 9, true, muted)
    pages.push(commands.splice(0))
  }
  function columns() {
    box(42, y, 511, 28, '#eff4fa')
    label('DESCRIPTION', 54, y + 18)
    text('AMOUNT', 541, y + 18, 9, true, muted, true)
    y += 28
  }
  start()
  label('QUOTATION', 42, y)
  y += 34
  for (const line of wrap(data.title, 495, 25, true)) {
    text(line, 42, y, 25, true)
    y += 30
  }
  y += 11
  label('ISSUED', 42, y)
  if (data.days) label('VALID THROUGH', 209, y)
  if (data.customer) label('PREPARED FOR', 365, y)
  text(date(0), 42, y + 18, 11, true)
  if (data.days) text(date(data.days), 209, y + 18, 11, true)
  const names = wrap(data.customer, 180, 11, true)
  names.forEach((s, i) => text(s, 365, y + 18 + 15 * i, 11, true))
  y += Math.max(1, names.length) * 15 + 31
  columns()
  const adjustments = [
    [data.discount, 'Discount (' + data.discountRate + '%)'],
    [data.tax, 'Tax (' + data.taxRate + '%)'],
  ].filter(([v]) => v)
  const totalHeight = adjustments.length ? 91 + adjustments.length * 21 : 64
  const rows = data.items.length ? data.items : [[data.title, data.subtotal]]
  rows.forEach(([description, amount], i) => {
    const lines = wrap(description, 323, 11)
    const h = Math.max(1, lines.length) * 16 + 21
    if (y + h + (i === rows.length - 1 ? totalHeight : 0) > 763) {
      finish()
      start()
      columns()
    }
    lines.forEach((s, j) => text(s, 54, y + 22 + j * 16))
    text(amount, 541, y + 22, 11, true, ink, true)
    y += h
    box(42, y, 511, 0.65, rule)
  })
  if (adjustments.length) {
    y += 23
    for (const [amount, title] of [[data.subtotal, 'Subtotal'], ...adjustments]) {
      text(title, 267, y, 10, false, muted)
      text(amount, 541, y, 10, false, ink, true)
      y += 21
    }
  } else y += 16
  box(42, y, 511, 51, ink)
  box(42, y, 5, 51, accent)
  text('Estimated total', 57, y + 31, 13, true, '#ffffff')
  text(data.total, 538, y + 32, 18, true, '#ffffff', true)
  y += 82
  for (const [heading, content] of [
    ['TERMS', data.note],
    ['CONTACT', data.contact],
  ]) {
    if (!content) continue
    const lines = content.split('\n').flatMap((line) => wrap(line, 500, 10))
    if (!lines.length) continue
    if (y + 22 + lines.length * 15 > 770) {
      finish()
      start()
    }
    label(heading, 42, y)
    y += 20
    for (const s of lines) {
      if (y > 764) {
        finish()
        start()
      }
      text(s, 42, y, 10, false, muted)
      y += 15
    }
    y += 15
  }
  finish()
  const objects = []
  const add = (body) => objects.push(body)
  const stream = (s, attrs = '') =>
    '<< ' + attrs + ' /Length ' + s.length + ' >>\nstream\n' + s + '\nendstream'
  add('<< /Type /Catalog /Pages 2 0 R >>')
  add('')
  for (const face of ['Helvetica', 'Helvetica-Bold'])
    add('<< /Type /Font /Subtype /Type1 /BaseFont /' + face + ' /Encoding /WinAnsiEncoding >>')
  const resources = images
    .map(
      ({ payload, width, height }, i) =>
        '/I' +
        (i + 1) +
        ' ' +
        add(
          stream(
            payload,
            '/Type /XObject /Subtype /Image /Width ' +
              width +
              ' /Height ' +
              height +
              ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode]',
          ),
        ) +
        ' 0 R',
    )
    .join(' ')
  const ids = pages.map((page, i) => {
    text('Page ' + (i + 1) + ' of ' + pages.length, 553, 810, 9, false, muted, true)
    const content = add(stream([...page, ...commands.splice(0)].join('\n')))
    return (
      add(
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /R 3 0 R /B 4 0 R >> /XObject << ' +
          resources +
          ' >> >> /Contents ' +
          content +
          ' 0 R >>',
      ) + ' 0 R'
    )
  })
  objects[1] = '<< /Type /Pages /Count ' + ids.length + ' /Kids [' + ids.join(' ') + '] >>'
  let pdf = '%PDF-1.4\n'
  let xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n'
  objects.forEach((body, i) => {
    xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n'
    pdf += i + 1 + ' 0 obj\n' + body + '\nendobj\n'
  })
  const tail =
    xref +
    'trailer\n<< /Size ' +
    (objects.length + 1) +
    ' /Root 1 0 R >>\nstartxref\n' +
    pdf.length +
    '\n%%EOF\n'
  return new Blob([pdf, tail], { type: 'application/pdf' })
}

export function downloadQuote(data) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(makeQuotePdf(data))
  a.download = 'quotation-' + data.reference.replace(/[^A-Za-z0-9-]/g, '') + '.pdf'
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
