import './library.css'
import { useState } from 'react'
import { History, Trash2, Copy, Download, ArrowUpRight } from 'lucide-react'
import { render } from './engine.ts'
import { download, modes, projectSchema, validate, type Project } from './export.ts'

type Snapshot = { saved: number; project: Project }
export type Draft = { id: string; project: Project; saved?: number; history?: Snapshot[] }
const date = (n?: number) =>
  n
    ? new Date(n).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
    : 'Earlier draft'
export function snapshot(d: Draft, list: Draft[]) {
  const old = list.find((x) => x.id === d.id)
  const project = projectSchema.parse(d.project)
  const history = old?.history?.slice() ?? []
  if (old && JSON.stringify(old.project) !== JSON.stringify(project))
    history.unshift({ saved: old.saved ?? 0, project: old.project })
  return [
    { id: d.id, project, saved: Date.now(), history: history.slice(0, 10) },
    ...list.filter((x) => x.id !== d.id),
  ]
}
export function Card({
  draft,
  open,
  remove,
}: {
  draft: Draft
  open: (d: Draft, dirty?: boolean) => void
  remove: () => void
}) {
  const [show, set] = useState(false)
  const p = draft.project,
    d = p.form,
    versions = draft.history ?? []
  const duplicate = () =>
    open(
      {
        id: crypto.randomUUID(),
        project: {
          ...p,
          formId: crypto.randomUUID(),
          folder: 'form-' + crypto.randomUUID().slice(0, 8),
          form: { ...d, title: d.title.slice(0, 65) + ' copy' },
        },
      },
      true,
    )
  return (
    <article className="libraryCard">
      <button
        className="cardOpen"
        aria-label={d.title + ' · Open saved form'}
        onClick={() => open(draft)}
      >
        <div className="thumbnail" aria-hidden="true">
          {!validate(p) && (
            <iframe
              loading="lazy"
              sandbox=""
              tabIndex={-1}
              title="Design thumbnail"
              srcDoc={render(projectSchema.parse(p).form)}
            />
          )}
        </div>
        <strong>
          {d.title}
          <ArrowUpRight />
        </strong>
        <span>
          {modes[d.delivery]} · {d.fields.length} fields · {p.backend === 'php' ? 'PHP' : 'Node.js'}
        </span>
        <small>Saved {date(draft.saved)}</small>
      </button>
      <div className="libraryActions">
        <button onClick={duplicate}>
          <Copy />
          Duplicate
        </button>
        <button onClick={() => set(!show)} aria-expanded={show}>
          <History />
          History ({versions.length})
        </button>
        <button
          title="Back up project"
          aria-label={'Back up ' + d.title}
          onClick={() => download(d.title, JSON.stringify(p, null, 2), 'json')}
        >
          <Download />
        </button>
        <button aria-label={'Delete ' + d.title} onClick={remove}>
          <Trash2 />
        </button>
      </div>
      {show && (
        <div className="revisions">
          <b>Version history</b>
          <p>
            Keep up to 10 earlier saves here. Restore opens a draft for review. Save to keep it.
          </p>
          {versions.map((v, i) => (
            <div key={i}>
              <span>
                {v.project.form.title}
                <small>{date(v.saved)}</small>
              </span>
              <button onClick={() => open({ ...draft, project: v.project }, true)}>Restore</button>
            </div>
          ))}
        </div>
      )}
    </article>
  )
}
