import { useState } from 'react'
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

// What a card says for each status of a run: the text of the pill and of the link that opens it.
const STATUS_TEXT = {
  ready: { pill: 'Use cases ready', open: 'Open use cases' },
  waiting: { pill: 'Waiting for you', open: 'Review' },
  unfinished: { pill: 'Not finished', open: 'Open' },
}

type Props = {
  conversations: ConversationSummary[]
  busy: boolean
  error: string
  onStart: (request: ResearchRequest) => void
  onOpen: (conversationId: string) => void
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

  return (
    <form
      id="new"
      className="card-new"
      onSubmit={(event) => {
        event.preventDefault()
        if (canStart) onStart(request)
      }}
    >
      <div className="card-new-title">
        <span className="plus"><Icon name="plus" size={18} /></span>
        <h2>New discovery</h2>
      </div>
      <p>Name the organization. The agent researches it on the web, writes a sourced profile and proposes AI use cases.</p>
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
  )
}

export default function Home({ conversations, busy, error, onStart, onOpen }: Props) {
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
                <h2>{conversation.title}</h2>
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
                  {STATUS_TEXT[conversation.status].pill}
                </span>
                <button type="button" className="link" onClick={() => onOpen(conversation.conversation_id)}>
                  {STATUS_TEXT[conversation.status].open}
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </main>
  )
}
