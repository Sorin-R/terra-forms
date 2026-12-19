import React, { useState } from 'react'
import { PricingPanel } from './pricing.tsx'
import { Steps, Conditions } from './logic.tsx'
import { Layers, GitBranch } from 'lucide-react'
import { ArrowDown, ArrowUp, Check, ChevronRight, Copy, Plus, Trash2 } from 'lucide-react'
import { kinds, layout, choices, properties, type Design, type Field, type Kind } from './model.ts'
import { parseColour, palette, colourKeys } from './colour.ts'
export { Code, Fields, Style }
function Code({ text }: { text: string }) {
  const [copied, set] = useState(false)
  return (
    <>
      <textarea
        aria-label="Generated code"
        className="code"
        readOnly
        value={text}
        onFocus={(e) => e.target.select()}
      />
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text)
            set(true)
            setTimeout(() => set(false), 1600)
          } catch {
            alert('Select the code and copy it manually.')
          }
        }}
      >
        {copied ? <Check /> : <Copy />}
        {copied ? 'Copied' : 'Copy code'}
      </button>
    </>
  )
}
function Fields({ d, update }: { d: Design; update: (v: Partial<Design>) => void }) {
  const [selected, set] = useState(-1)
  const [kind, choose] = useState<Kind>('text')
  const [pricing, showPricing] = useState(false)
  const [steps, showSteps] = useState(false)
  const fields = d.fields
  const f = fields[selected]
  function add(type: Kind, original?: Field) {
    const key = type === 'tel' ? 'phone' : type.replace('-', '_')
    let k = key,
      i = 2
    while (fields.some((x) => x.key === k)) k = key + '_' + i++
    update({
      fields: [
        ...fields,
        {
          type,
          label: kinds[type],
          hint: '',
          half: false,
          required: false,
          options: choices(type) ? ['Option 1', 'Option 2'] : [],
          ...original,
          step: undefined,
          key: k,
        },
      ],
    })
    set(fields.length)
  }
  function edit(v: Partial<Field>) {
    update({
      fields: fields.map((x, i) => {
        if (i === selected) return { ...x, ...v }
        if (v.key === undefined || !x.when || !f) return x
        return {
          ...x,
          when: {
            ...x.when,
            rules: x.when.rules.map((c) => (c.source === f.key ? { ...c, source: v.key! } : c)),
          },
        }
      }),
    })
  }
  function move(to: number) {
    const a = fields.slice()
    a.splice(to, 0, ...a.splice(selected, 1))
    update({ fields: a.map((field, i) => ({ ...field, step: fields[i]?.step })) })
    set(to)
  }
  const options = Object.entries(kinds).map(([v, l]) => (
    <option value={v} key={v}>
      {l}
    </option>
  ))
  if (pricing) return <PricingPanel d={d} update={update} close={() => showPricing(false)} />
  if (steps)
    return (
      <div className="stack">
        <button onClick={() => showSteps(false)}>← All fields</button>
        <h2>Steps &amp; logic</h2>
        <Steps d={d} update={update} />
      </div>
    )
  if (f)
    return (
      <div className="stack">
        <button onClick={() => set(-1)}>← All fields</button>
        <label>
          Field label
          <input value={f.label} onChange={(e) => edit({ label: e.target.value })} />
        </label>
        <label>
          Input type
          <select
            value={f.type}
            onChange={(e) => {
              const type = e.target.value as Kind
              edit({
                type,
                options: choices(type)
                  ? f.options.length
                    ? f.options
                    : ['Option 1', 'Option 2']
                  : [],
              })
            }}
          >
            {options}
          </select>
        </label>
        <label>
          Field key
          <input value={f.key} onChange={(e) => edit({ key: e.target.value })} />
        </label>
        <small>
          Use lowercase letters, numbers and underscores. Use email as the reply address key.
        </small>
        {!layout(f.type) && (
          <label>
            {f.type === 'hidden' ? 'Default value · visible in page source' : 'Helper text'}
            <input value={f.hint} onChange={(e) => edit({ hint: e.target.value })} />
          </label>
        )}
        {choices(f.type) && (
          <label>
            Options · one per line
            <textarea
              rows={6}
              value={f.options.join('\n')}
              onChange={(e) => edit({ options: e.target.value.split('\n') })}
            />
          </label>
        )}
        {!layout(f.type) && f.type !== 'hidden' && (
          <div className="row">
            {(['required', 'half'] as const).map((k) => (
              <label className="check" key={k}>
                <input
                  type="checkbox"
                  checked={f[k]}
                  onChange={(e) => edit({ [k]: e.target.checked })}
                />
                {k === 'half' ? 'Half width' : 'Required'}
              </label>
            ))}
          </div>
        )}
        <Conditions d={d} index={selected} edit={edit} />
        <div className="row">
          <button title="Move up" disabled={!selected} onClick={() => move(selected - 1)}>
            <ArrowUp />
          </button>
          <button
            title="Move down"
            disabled={selected === fields.length - 1}
            onClick={() => move(selected + 1)}
          >
            <ArrowDown />
          </button>
          <button title="Duplicate" onClick={() => add(f.type, f)}>
            <Copy />
          </button>
          <button
            title="Remove"
            onClick={() => {
              const remaining = fields.filter((_, i) => i !== selected)
              if (f.step && remaining[selected] && !remaining[selected]?.step)
                remaining[selected] = { ...remaining[selected]!, step: f.step }
              if (remaining[0]?.step) remaining[0] = { ...remaining[0]!, step: undefined }
              update({ fields: remaining })
              set(-1)
            }}
          >
            <Trash2 />
          </button>
        </div>
        <button className="primary" onClick={() => set(-1)}>
          Done
        </button>
      </div>
    )
  return (
    <div className="stack">
      <label>
        Form title
        <input value={d.title} onChange={(e) => update({ title: e.target.value })} />
      </label>
      <label>
        Description
        <textarea
          rows={2}
          value={d.description}
          onChange={(e) => update({ description: e.target.value })}
        />
      </label>
      <div className="row">
        <select
          aria-label="New input"
          value={kind}
          onChange={(e) => choose(e.target.value as Kind)}
        >
          {options}
        </select>
        <button className="primary" onClick={() => add(kind)}>
          <Plus /> Add
        </button>
      </div>
      <div className="fields">
        {(d.access === 'web' || d.quote) && (
          <button className="flowOpen" onClick={() => showPricing(true)}>
            <span>Instant quote</span>
            <small>{d.quote ? d.quote.currency + ' · On' : 'Off'}</small>
          </button>
        )}
        {(d.access === 'web' || fields.some((x) => x.when || x.step)) && fields.length > 1 && (
          <button className="flowOpen" onClick={() => showSteps(true)}>
            <Layers />
            <span>Steps &amp; logic</span>
            <small>
              {fields.filter((x) => x.step).length + 1}{' '}
              {fields.some((x) => x.step) ? 'steps' : 'page'}
            </small>
            <ChevronRight />
          </button>
        )}
        {fields.map((f, i) => (
          <button key={i} onClick={() => set(i)}>
            <span>
              {f.label}
              {f.required ? ' *' : ''}
            </span>
            {f.when && <GitBranch />}
            <small>{kinds[f.type]}</small>
            <ChevronRight />
          </button>
        ))}
      </div>
      <label>
        Button label
        <input value={d.submit} onChange={(e) => update({ submit: e.target.value })} />
      </label>
      <label>
        Success message
        <input value={d.success} onChange={(e) => update({ success: e.target.value })} />
      </label>
    </div>
  )
}
function ColourInput({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const parsed = parseColour(value)
  const id = React.useId()
  const previous = React.useRef(value)
  return (
    <div className="swatch">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="colour-value"
        type="text"
        value={value}
        spellCheck={false}
        maxLength={128}
        autoComplete="off"
        autoCapitalize="none"
        aria-invalid={!parsed}
        aria-describedby={parsed ? undefined : id + '-error'}
        onFocus={(e) => {
          previous.current = value
          e.currentTarget.select()
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            onChange(previous.current)
            e.currentTarget.blur()
          }
        }}
        onChange={(e) => onChange(e.target.value)}
      />
      <input
        type="color"
        aria-label={label + ' picker'}
        value={parsed?.hex ?? '#000000'}
        onChange={(e) => onChange(e.target.value)}
      />
      {!parsed && <small id={id + '-error'}>Enter a colour such as #1484ff or navy.</small>}
    </div>
  )
}
function Style({ d, update }: { d: Design; update: (v: Partial<Design>) => void }) {
  return (
    <div className="stack">
      <h2>Appearance</h2>
      <div className="row">
        {[
          ['Ocean', '#ffffff', '#192942', '#155cc8', '#ffffff', '#f4f7fb'],
          ['Ink', '#101b32', '#f2f6ff', '#88e9dc', '#082528', '#1d2d48'],
          ['Clay', '#fff9f0', '#37291c', '#a04324', '#ffffff', '#ffffff'],
        ].map(([title, background, ink, accent, buttonInk, surface]) => (
          <button
            key={title}
            onClick={() =>
              update({
                background: background!,
                ink: ink!,
                accent: accent!,
                buttonInk: buttonInk!,
                surface: surface!,
              })
            }
          >
            {title}
          </button>
        ))}
      </div>
      {colourKeys.map((k) => (
        <ColourInput key={k} label={palette[k]} value={d[k]} onChange={(v) => update({ [k]: v })} />
      ))}
      <details className="formats">
        <summary>Accepted colour formats</summary>
        <p>
          Paste a hex code with or without #, a colour name, transparent, RGB, HSL, HWB, Lab, LCH,
          OKLab, OKLCH or Display P3. Use alpha for transparency.
        </p>
        <p>
          Examples include #3698, rgb(30 100 255 / 80%), hsl(210 80% 50%) and oklch(70% 0.15 240).
          HSV, HSB and CMYK values convert to screen colours.
        </p>
      </details>
      {d.origin && (
        <small>
          Style applies to hosted and embedded forms. Your existing website form keeps its own CSS.
        </small>
      )}
      <label>
        Typeface
        <select value={d.font} onChange={(e) => update({ font: e.target.value as Design['font'] })}>
          {['system-ui', 'Arial', 'Georgia', 'monospace'].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      {(['radius', 'gap'] as const).map((k) => (
        <label key={k}>
          {k === 'gap' ? 'Field spacing' : 'Corner radius'} · {d[k]} px
          <input
            type="range"
            min={k === 'gap' ? 6 : 0}
            max={40}
            value={d[k]}
            onChange={(e) => update({ [k]: Number(e.target.value) })}
          />
        </label>
      ))}
      <label>
        Custom CSS
        <textarea
          className="code"
          placeholder="button { border-radius: 24px; }"
          value={d.css}
          onChange={(e) => update({ css: e.target.value })}
        />
      </label>
      <details>
        <summary>Supported CSS</summary>
        <p>
          form, h1, label, input, select, textarea, button, fieldset, legend, p, .field or .control
        </p>
        <p>
          {properties.split('|').join(', ')}. Use plain values or CSS colours such as rgba(30, 100,
          255, 0.8).
        </p>
      </details>
    </div>
  )
}
