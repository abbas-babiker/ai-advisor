import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { ConversationSummary, ResearchRequest } from './api.ts'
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

// What the pill of a card says for each status of a run.
const STATUS_TEXT = { ready: 'Use cases ready', waiting: 'Waiting for you', unfinished: 'Not finished' }

type Props = {
  conversations: ConversationSummary[]
  busy: boolean
  error: string
  onStart: (request: ResearchRequest) => void
  onOpen: (conversationId: string) => void
  onDelete: (conversationId: string) => void
}

function initials(name: string): string {
  const words = name.split(/\s+/).filter(Boolean)
  return words.slice(0, 2).map((word) => word[0].toUpperCase()).join('')
}

function formatDate(isoDate: string): string {
  const date = new Date(isoDate)
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  return `${day} · ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
}

function NewDiscovery({ busy, error, onStart }: Pick<Props, 'busy' | 'error' | 'onStart'>) {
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
        <span>Name the organization. The agent researches it on the web, writes a sourced profile and proposes AI use cases.</span>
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

export default function Home({ conversations, busy, error, onStart, onOpen, onDelete }: Props) {
  const [toDelete, setToDelete] = useState<ConversationSummary | null>(null)
  const confirmation = useRef<HTMLDialogElement>(null)

  function askToDelete(conversation: ConversationSummary) {
    setToDelete(conversation)
    confirmation.current?.showModal()
  }

  const dateParts: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
  const today = new Date().toLocaleDateString('en-GB', dateParts).replace(',', '')
  return (
    <main className="page">
      <div className="intro">
        <span className="meta">{today}</span>
        <h1>Your discoveries</h1>
        <p>One block per organization you are preparing to meet. Open one to follow the research and read its use cases.</p>
      </div>
      <div className="grid">
        <NewDiscovery busy={busy} error={error} onStart={onStart} />
        {conversations.map((conversation) => (
          <article key={conversation.conversation_id} className={`card ${conversation.status}`}>
            <div className="band">{conversation.sector && <span className="chip">{conversation.sector}</span>}</div>
            <div className="card-body">
              <span className="avatar" aria-hidden="true">{initials(conversation.title)}</span>
              <div>
                {/* The title is the button. Its ::after covers the card, so a click or tap anywhere opens the run. */}
                <h2>
                  <button type="button" className="card-open" onClick={() => onOpen(conversation.conversation_id)}>
                    {conversation.title}
                  </button>
                </h2>
                <span className="meta">{formatDate(conversation.created_at)}</span>
              </div>
              <div className="stats">
                <div className="stat">
                  <strong>{conversation.use_cases}</strong>
                  <span>use cases</span>
                </div>
                <div className="stat">
                  <strong>{conversation.searches}</strong>
                  <span>searches</span>
                </div>
              </div>
              <div className="card-foot">
                <span className={`pill ${conversation.status}`}>
                  {conversation.status === 'ready' && <Icon name="check" size={12} />}
                  {STATUS_TEXT[conversation.status]}
                </span>
                <button type="button" className="delete" aria-label={`Delete ${conversation.title}`} onClick={() => askToDelete(conversation)}>
                  <Icon name="trash" size={16} />
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
      <dialog ref={confirmation} className="modal" aria-labelledby="delete-discovery">
        {}
        <form method="dialog">
          <h2 id="delete-discovery">Delete this discovery?</h2>
          <p>{toDelete?.title}: its research, profile and use cases are removed. This cannot be undone.</p>
          <div className="actions">
            <button className="button outline">Cancel</button>
            <button className="button danger" onClick={() => toDelete && onDelete(toDelete.conversation_id)}>Delete</button>
          </div>
        </form>
      </dialog>
    </main>
  )
}
