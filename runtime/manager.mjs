import { encrypt, decrypt } from './access.mjs'
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs'
const dir = new URL('./manager/', import.meta.url)
const path = (name) => new URL(name + '.json', dir)
function get(name, fallback) {
  try {
    return decrypt(readFileSync(path(name), 'utf8'), name)
  } catch (e) {
    if (e.code === 'ENOENT') return fallback
    throw e
  }
}
function put(name, data) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmp = new URL(name + '.tmp', dir)
  writeFileSync(tmp, encrypt(data, name), { mode: 0o600 })
  renameSync(tmp, path(name))
}
function history() {
  const data = get('activity', { keep: false, rows: [] })
  const rows = data.rows.filter((row) => row.created > Date.now() - 30 * 86400000)
  if (rows.length !== data.rows.length) {
    data.rows = rows
    put('activity', data)
  }
  return data
}
// Delivery is authoritative. A logging error must never provoke another send.
export function recordDelivery(form, item, r, created) {
  try {
    const data = history()
    const row = {
      id: item.submissionId,
      created,
      delivery: form.delivery,
      sent: !!r.sent,
      forwarded: !!r.forwarded,
      confirmation: r.confirmation || null,
      details: data.keep ? item.details : null,
    }
    data.rows = [row, ...data.rows.filter((v) => v.id !== row.id)].slice(0, 200)
    put('activity', data)
  } catch {
    console.warn('Manager activity could not be recorded. Check private folder permissions.')
  }
}
export function manage(action, request, reply, fail) {
  if (action === 'links' || action === 'saveLinks') {
    const old = get('links', '')
    if (action === 'links') return reply(200, { vault: old })
    const { vault, previous } = request
    if (previous !== old) return fail(409, 'Links changed. Lock and reopen the manager.')
    if (typeof vault !== 'string' || !/^[a-zA-Z0-9+/=]{40,65536}$/.test(vault))
      return fail(422, 'Invalid encrypted links.')
    put('links', vault)
    return reply(200, { saved: true })
  }
  const data = history()
  if (action === 'retention') {
    if (typeof request.keep !== 'boolean') return fail(422, 'Choose whether to keep answers.')
    data.keep = request.keep
    if (!data.keep) for (const row of data.rows) row.details = null
    put('activity', data)
  }
  if (action === 'entry') {
    const row = data.rows.find((v) => v.id === request.id)
    return row ? reply(200, { details: row.details }) : fail(404, 'Submission no longer available.')
  }
  return reply(200, {
    keep: data.keep,
    rows: data.rows.map(({ details, ...row }) => ({ ...row, available: !!details })),
  })
}
