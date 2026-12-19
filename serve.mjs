import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', woff2: 'font/woff2' }
createServer(async (req, res) => {
  const name = req.url.split('?')[0]
  const file = name === '/' ? 'index.html' : name.slice(1)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; frame-src 'self' about:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  )
  if (
    ['HEAD', 'GET'].includes(req.method) &&
    /^(index\.html|assets\/[a-zA-Z0-9_.-]+\.(css|js|woff2))$/.test(file)
  ) {
    try {
      const data = await readFile('dist/' + file)
      res.setHeader('Content-Type', types[file.split('.').at(-1)])
      return res.end(data)
    } catch {}
  }
  res.writeHead(404).end()
}).listen(8080)
