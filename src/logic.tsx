import { Plus, Split, GitBranch, X, Layers, ChevronDown } from 'lucide-react'
import { useState } from 'react'
import {
  canTrigger,
  isInput,
  operators,
  valuesFor,
  type Condition,
  type Design,
  type Field,
} from './model.ts'

type Props = { d: Design; update: (v: Partial<Design>) => void }
const labels = {
  is: 'Is',
  not: 'Is not',
  contains: 'Contains',
  filled: 'Is filled',
  empty: 'Is empty',
  gt: 'Greater than',
  lt: 'Less than',
}
function fresh(source: Field): Condition {
  const options = valuesFor(source)
  return { source: source.key, op: options.length ? 'is' : 'filled', value: options[0] ?? '' }
}
export function Conditions({
  d,
  index,
  edit,
}: {
  d: Design
  index: number
  edit: (v: Partial<Field>) => void
}) {
  const field = d.fields[index]!
  const options = d.fields.slice(0, index).filter(canTrigger)
  const conditions = field.when?.rules ?? []
  if (!conditions.length && (field.type === 'hidden' || !options.length || d.access !== 'web'))
    return null
  function set(rules: Condition[]) {
    edit({ when: rules.length ? { match: field.when?.match ?? 'all', rules } : undefined })
  }
  function patch(i: number, v: Partial<Condition>) {
    set(conditions.map((r, j) => (j === i ? { ...r, ...v } : r)))
  }
  return (
    <div className="logicBox">
      <b>
        <GitBranch /> Conditional logic
      </b>
      {!conditions.length && (
        <small>Always shown. Add a rule to show this field only for certain answers.</small>
      )}
      {conditions.length > 1 && (
        <label>
          Show when
          <select
            value={field.when!.match}
            onChange={(e) =>
              edit({ when: { match: e.target.value as 'all' | 'any', rules: conditions } })
            }
          >
            <option value="all">All rules match</option>
            <option value="any">Any rule matches</option>
          </select>
        </label>
      )}
      {conditions.map((rule, i) => {
        const source = options.find((f) => f.key === rule.source)
        const choices = source ? valuesFor(source) : []
        const ops = source ? operators(source) : []
        return (
          <div className="logicRule" key={i}>
            <div className="row">
              <strong>{i ? 'Rule ' + (i + 1) : 'Show this field if'}</strong>
              <button
                aria-label={'Remove rule ' + (i + 1)}
                onClick={() => set(conditions.filter((_, j) => i !== j))}
              >
                <X />
              </button>
            </div>
            <select
              aria-label={'Source field ' + (i + 1)}
              value={rule.source}
              onChange={(e) => patch(i, fresh(options.find((x) => x.key === e.target.value)!))}
            >
              {!source && (
                <option value={rule.source} disabled>
                  Choose an earlier field
                </option>
              )}
              {options.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label}
                </option>
              ))}
            </select>
            {source && (
              <>
                <select
                  aria-label={'Comparison ' + (i + 1)}
                  value={rule.op}
                  onChange={(e) =>
                    patch(i, { op: e.target.value as Condition['op'], value: choices[0] ?? '' })
                  }
                >
                  {!ops.includes(rule.op) && (
                    <option value={rule.op} disabled>
                      Choose comparison
                    </option>
                  )}
                  {ops.map((op) => (
                    <option key={op} value={op}>
                      {labels[op]}
                    </option>
                  ))}
                </select>
                {!['filled', 'empty'].includes(rule.op) &&
                  (choices.length && !['gt', 'lt'].includes(rule.op) ? (
                    <select
                      aria-label={'Rule value ' + (i + 1)}
                      value={rule.value}
                      onChange={(e) => patch(i, { value: e.target.value })}
                    >
                      {!choices.includes(rule.value) && (
                        <option disabled value={rule.value}>
                          Choose an option
                        </option>
                      )}
                      {choices.map((x) => (
                        <option key={x} value={x}>
                          {source.type === 'checkbox' ? 'Checked' : x}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      aria-label={'Rule value ' + (i + 1)}
                      placeholder="Enter a value"
                      maxLength={180}
                      value={rule.value}
                      onChange={(e) => patch(i, { value: e.target.value })}
                    />
                  ))}
              </>
            )}
          </div>
        )
      })}
      {conditions.length < 8 && options.length > 0 && (
        <button onClick={() => set([...conditions, fresh(options.at(-1)!)])}>
          <Plus />
          Add rule
        </button>
      )}
    </div>
  )
}

export function Steps({ d, update }: Props) {
  const [open, toggle] = useState(-1)
  function edit(index: number, patch: Partial<Field>) {
    update({ fields: d.fields.map((f, i) => (i === index ? { ...f, ...patch } : f)) })
  }
  const count = 1 + d.fields.filter((f) => f.step !== undefined).length
  let n = 1,
    seen = false
  return (
    <div className="stack">
      <div className="guide">
        <b>
          <Layers /> {count === 1 ? 'Single page' : count + ' steps'}
        </b>
        <p>
          Split before a field to start a new step. Select a field below to control when it appears.
          Empty steps are skipped.
        </p>
      </div>
      {count > 1 && (
        <label>
          Step 1 name
          <input
            maxLength={70}
            value={d.firstStep ?? 'Your details'}
            onChange={(e) => update({ firstStep: e.target.value })}
          />
        </label>
      )}
      <div className="stepList">
        {d.fields.map((f, i) => {
          const starts = f.step !== undefined
          const split = seen && !starts && d.fields.slice(i).some(isInput)
          if (starts) {
            seen = false
            n++
          }
          if (isInput(f)) seen = true
          const available = f.when || (f.type !== 'hidden' && d.fields.slice(0, i).some(canTrigger))
          return (
            <div key={i} className="stepItem">
              {starts && (
                <div className="stepName">
                  <label>
                    Step {n} name
                    <input
                      maxLength={70}
                      value={f.step}
                      onChange={(e) => edit(i, { step: e.target.value })}
                    />
                  </label>
                  <button
                    title="Merge with previous step"
                    aria-label={'Merge step ' + n}
                    onClick={() => edit(i, { step: undefined })}
                  >
                    <X />
                  </button>
                </div>
              )}
              <div className="flowLine">
                <button
                  disabled={!available}
                  aria-expanded={open === i}
                  onClick={() => toggle(i === open ? -1 : i)}
                >
                  {f.when ? <GitBranch /> : <span className="flowIndex">{i + 1}</span>}
                  <span>{f.label}</span>
                  {available && <ChevronDown />}
                </button>
                {split && (
                  <button
                    className="splitBtn"
                    title={'Start a step before ' + f.label}
                    aria-label={'Start step before ' + f.label}
                    onClick={() => edit(i, { step: f.label.slice(0, 70) })}
                  >
                    <Split />
                    Split
                  </button>
                )}
              </div>
              {open === i && <Conditions d={d} index={i} edit={(patch) => edit(i, patch)} />}
            </div>
          )
        })}
      </div>
      {count > 1 && (
        <button
          onClick={() => update({ fields: d.fields.map((f) => ({ ...f, step: undefined })) })}
        >
          Merge all steps
        </button>
      )}
    </div>
  )
}
