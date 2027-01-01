import { useRef, useState } from 'react'
import type { ConversationSummary, ResearchRequest } from './api.ts'
import Icon from './Icon.tsx'
import NewDiscovery from './NewDiscovery.tsx'

// What the pill of a card says for each status of a run.
const STATUS_TEXT = { ready: 'Discovery pack ready', waiting: 'Waiting for you', unfinished: 'Not finished' }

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
        <p>One block per organization you are preparing to meet. Open one to follow the research, choose its use cases and read its discovery pack.</p>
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
          <p>{toDelete?.title}: its research, profile, use cases and discovery pack are removed. This cannot be undone.</p>
          <div className="actions">
            <button className="button outline">Cancel</button>
            <button className="button danger" onClick={() => toDelete && onDelete(toDelete.conversation_id)}>Delete</button>
          </div>
        </form>
      </dialog>
    </main>
  )
}
