import { Shield, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { defaults, rules, problem, type Design, type Protection } from './model.ts'

export function Security({ d, update }: { d: Design; update: (v: Partial<Design>) => void }) {
  const s = rules(d)
  const edit = (patch: Partial<Protection>) => update({ security: { ...s, ...patch } })
  const advanced = s.level === 'advanced'
  const error = problem(d)
  if (d.access !== 'web')
    return (
      <section className="stack">
        <h2>Private API</h2>
        <div className="guide">
          <b>
            <ShieldCheck /> Server access only
          </b>
          <p>
            Your chat or agent authenticates with its private key. Requests have a shared rate limit
            and duplicate submission IDs are checked.
          </p>
          <p>Browser checks apply when you choose a public website in Delivery.</p>
        </div>
      </section>
    )
  return (
    <section className="stack">
      <h2>Spam protection</h2>
      <div className="protection" role="group" aria-label="Protection level">
        {(
          [
            ['basic', 'Basic', 'Hidden bot field and a higher visitor limit.', Shield],
            [
              'recommended',
              'Recommended',
              'Adds a short delay and duplicate checks. No third party required.',
              ShieldCheck,
            ],
            [
              'advanced',
              'Advanced',
              'Custom limits, blocklists and optional Cloudflare Turnstile.',
              SlidersHorizontal,
            ],
          ] as const
        ).map(([level, label, note, Icon]) => (
          <button
            key={level}
            aria-pressed={s.level === level}
            onClick={() => update({ security: { ...(d.security ?? defaults()), level } })}
          >
            <Icon />
            <span>
              {label}
              <small>{note}</small>
            </span>
          </button>
        ))}
      </div>
      {advanced && (
        <div className="stack securityRules">
          <label>
            Minimum time · {s.delay} seconds
            <input
              type="range"
              min="0"
              max="15"
              value={s.delay}
              onChange={(e) => edit({ delay: Number(e.target.value) })}
            />
          </label>
          <label>
            Submissions per IP every 10 minutes
            <select value={s.limit} onChange={(e) => edit({ limit: Number(e.target.value) })}>
              {Array.from({ length: 60 }, (_, i) => (
                <option key={i + 1}>{i + 1}</option>
              ))}
            </select>
          </label>
          {(
            [
              ['duplicate', 'Block repeat answers for 10 minutes'],
              ['disposable', 'Block common disposable email domains'],
              ['turnstile', 'Use Cloudflare Turnstile'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="securityCheck">
              <input
                type="checkbox"
                checked={s[key]}
                onChange={(e) => edit({ [key]: e.target.checked })}
              />
              {label}
            </label>
          ))}
          {s.turnstile && (
            <div className="guide">
              <b>Set up on your server</b>
              <p>
                Enter both keys in the PHP installer or Node environment. Cloudflare checks visitors
                on the installed form. Allow each website hostname in your widget settings.
              </p>
            </div>
          )}
          <label>
            Blocked email domains
            <textarea
              placeholder="example.org, example.net"
              maxLength={2000}
              value={s.domains}
              onChange={(e) => edit({ domains: e.target.value })}
            />
          </label>
          <label>
            Blocked words or phrases
            <textarea
              placeholder="Buy followers, instant rankings"
              maxLength={2000}
              value={s.phrases}
              onChange={(e) => edit({ phrases: e.target.value })}
            />
          </label>
          <small>
            Separate entries with commas or new lines. Domains include subdomains. Phrases match
            anywhere in free text, ignoring case.
          </small>
          {d.fields.some((f) => f.type === 'file') && (
            <label>
              Allowed attachments · 1 MB maximum
              <select
                value={s.uploads}
                onChange={(e) => edit({ uploads: e.target.value as Protection['uploads'] })}
              >
                <option value="all">PDF, JPEG and PNG</option>
                <option value="pdf">PDF only</option>
                <option value="images">JPEG and PNG only</option>
              </select>
            </label>
          )}
          {error && <div className="warning">{error}</div>}
        </div>
      )}
      <div className="guide">
        <b>
          <ShieldCheck /> On your server
        </b>
        <p>
          Up to {s.limit} submissions per IP in 10 minutes
          {s.delay ? ' · ' + s.delay + ' second minimum' : ''}.{' '}
          {s.duplicate ? 'Repeated answers from the same IP are blocked.' : ''}
        </p>
        <p>New downloads only. The preview never submits your answers.</p>
      </div>
    </section>
  )
}
