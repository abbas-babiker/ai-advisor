// The card on the home view that opens the form for a new discovery, and the dialog with the form.
import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { ResearchRequest } from './api.ts'
import Icon from './Icon.tsx'

// Suggestions only: the sector is optional and any text is accepted. General ones first, then by name.
const SECTORS = [
  'Private sector',
  'Public sector',
  'Non-profit',
  'Agriculture and food',
  'Banking and insurance',
  'Construction and real estate',
  'Consultancy and professional services',
  'Education',
  'Energy, oil and gas',
  'Government',
  'Healthcare and pharmaceuticals',
  'Hospitality and tourism',
  'Manufacturing',
  'Media and entertainment',
  'Retail and e-commerce',
  'Technology and software',
  'Telecom',
  'Transport and logistics',
  'Utilities',
]

type Props = {
  busy: boolean
  error: string
  onStart: (request: ResearchRequest) => void
}

export default function NewDiscovery({ busy, error, onStart }: Props) {
  const [request, setRequest] = useState<ResearchRequest>({ organization: '', sector: '', notes: '', language: 'English' })
  const change = (field: keyof ResearchRequest, value: string) => setRequest({ ...request, [field]: value })
  const canStart = !busy && request.organization.trim() !== ''
  // The form lives in a dialog, so the card that opens it is as tall as the cards of the runs.
  const dialog = useRef<HTMLDialogElement>(null)

  function open() {
    dialog.current?.showModal()
    dialog.current?.querySelector('input')?.focus()
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (canStart) onStart(request)
  }

  return (
    <>
      <button type="button" className="card-new" onClick={open}>
        <span className="plus"><Icon name="plus" size={18} /></span>
        <strong>New discovery</strong>
        <span>Name the organization. The agent researches it on the web and proposes AI use cases. You keep the ones worth discussing, and it writes the discovery pack.</span>
      </button>
      {/* A modal dialog of the browser: it keeps the focus inside and closes with Escape. */}
      <dialog ref={dialog} className="modal" aria-labelledby="new-discovery">
        <form onSubmit={submit}>
          <div className="modal-head">
            <h2 id="new-discovery">New discovery</h2>
            <button type="button" className="back" onClick={() => dialog.current?.close()}>Close</button>
          </div>
          <label className="field">
            Organization
            <input value={request.organization} placeholder="Organization name" autoComplete="off" onChange={(event) => change('organization', event.target.value)} />
          </label>
          <label className="field">
            Sector (optional)
            <input value={request.sector} placeholder="Choose or type a sector" list="sectors" onChange={(event) => change('sector', event.target.value)} />
            <datalist id="sectors">{SECTORS.map((sector) => <option key={sector} value={sector} />)}</datalist>
          </label>
          <label className="field">
            Notes for the agent (optional)
            <textarea rows={2} value={request.notes} placeholder="What should the research focus on?" onChange={(event) => change('notes', event.target.value)} />
          </label>
          <label className="field">
            Output language (optional)
            <select value={request.language} onChange={(event) => change('language', event.target.value)}>
              <option>English</option>
              <option>Arabic</option>
            </select>
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="button accent" disabled={!canStart}>
            {busy ? 'Starting…' : 'Start research'}
            <Icon name="arrow" size={16} />
          </button>
        </form>
      </dialog>
    </>
  )
}
