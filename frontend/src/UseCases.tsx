// The review stage of a run: one card per proposed use case. While the run waits, the consultant ticks
// the ones to keep and adds notes. Afterwards the cards show what was kept.
import { useState } from 'react'
import type { Review, UseCase } from './api.ts'
import Icon from './Icon.tsx'
import { pageTitle } from './steps.ts'
import type { Step } from './steps.ts'

type Props = {
  useCases: UseCase[]
  // The timeline rows of the run: they hold the title of every page the research found.
  steps: Step[]
  // True while the run is paused for the review.
  waiting: boolean
  // The review that was sent, once there is one.
  review: Review | null
  onConfirm: (review: Review) => void
  onShowResearch: () => void
}

// The pack covers the first three use cases the consultant keeps, as MAX_COVERED in discovery_pack.py says.
const MAX_COVERED = 3

// The sources of a use case, each shown by the title of its page.
export function Sources({ links, steps }: { links: string[]; steps: Step[] }) {
  return (
    <div className="use-case-sources">
      <span className="label">Sources</span>
      {links.map((link) => (
        <a key={link} href={link} target="_blank" rel="noreferrer">{pageTitle(steps, link)}</a>
      ))}
      {links.length === 0 && <span className="meta">None found in the research</span>}
    </div>
  )
}

function Score({ kind, label, score, reason }: { kind: 'value' | 'feasibility'; label: string; score: number; reason: string }) {
  return (
    <div className="score">
      <div className="score-head">
        <span className="label">{label}</span>
        <span className={`bar ${kind}`} role="img" aria-label={`${label}: ${score} out of 5`}>
          {[1, 2, 3, 4, 5].map((level) => <i key={level} className={level <= score ? 'on' : ''} />)}
        </span>
        <span>{score}/5</span>
      </div>
      <span dir="auto">{reason}</span>
    </div>
  )
}

function Generate({ kept, total, onClick }: { kept: number; total: number; onClick: () => void }) {
  return (
    <div className="generate">
      <span className="meta" aria-live="polite">{kept} of {total} use cases kept</span>
      <button type="button" className="button" disabled={kept === 0} onClick={onClick}>
        Generate discovery pack<Icon name="arrow" size={16} />
      </button>
    </div>
  )
}

export default function UseCases({ useCases, steps, waiting, review, onConfirm, onShowResearch }: Props) {
  // The review in progress. It lives in the browser until "Generate discovery pack" sends it.
  const [kept, setKept] = useState<string[]>([])
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [overall, setOverall] = useState('')
  const keptIds = waiting ? kept : review?.selected_ids ?? []
  const searches = steps.filter((step) => step.kind === 'search').length
  const pages = steps.filter((step) => step.kind === 'source').length

  function toggle(id: string) {
    setKept(kept.includes(id) ? kept.filter((one) => one !== id) : [...kept, id])
  }

  function confirm() {
    const written = kept.filter((id) => notes[id]?.trim()).map((id) => [id, notes[id]])
    onConfirm({ selected_ids: kept, use_case_notes: Object.fromEntries(written), review_notes: overall })
  }

  return (
    <main className="page">
      {waiting && (
        <section className="review-band">
          <div>
            <h2>Choose what goes into the meeting</h2>
            <p>The agent proposed {useCases.length} use cases. Keep the ones worth discussing and add notes. The discovery pack is built only from what you keep. It covers three at most: the first three you tick. The others you keep are listed as parked.</p>
          </div>
          <Generate kept={kept.length} total={useCases.length} onClick={confirm} />
        </section>
      )}
      <div className="use-cases-head">
        <h2>Proposed use cases</h2>
        <span className="meta">Research finished: {searches} searches, {pages} pages found.</span>
        <button type="button" className="link" onClick={onShowResearch}>View timeline</button>
        {waiting && (
          <div className="actions">
            <button type="button" className="button outline" onClick={() => setKept(useCases.map((useCase) => useCase.id))}>Keep all</button>
            <button type="button" className="button outline" onClick={() => setKept([])}>Clear</button>
          </div>
        )}
      </div>
      <div className="use-cases">
        {useCases.map((useCase, index) => {
          // The place of the use case among the kept ones, in the order they were ticked. -1 when it is not kept.
          const place = keptIds.indexOf(useCase.id)
          const isKept = place >= 0
          const fate = place < MAX_COVERED ? 'In the pack' : 'Parked'
          const sentNote = review?.use_case_notes[useCase.id]
          return (
            <article key={useCase.id} className={`use-case ${isKept ? 'kept' : ''}`}>
              <div className="use-case-top">
                {waiting && (
                  <button type="button" className="tick" aria-pressed={isKept} aria-label={`Keep ${useCase.title}`} onClick={() => toggle(useCase.id)}>
                    {isKept && <Icon name="check" size={18} />}
                  </button>
                )}
                <div className="use-case-head">
                  <span className="meta">{String(index + 1).padStart(2, '0')} · {useCase.approach}{isKept && ` · ${fate}`}</span>
                  {/* dir="auto" lets Arabic text read from right to left. */}
                  <h3 dir="auto">{useCase.title}</h3>
                </div>
              </div>
              <div className="fact">
                <span className="label">Problem</span>
                <p dir="auto">{useCase.problem}</p>
              </div>
              <div className="fact">
                <span className="label">Data needed</span>
                <p dir="auto">{useCase.data_needed}</p>
              </div>
              <div className="scores">
                <Score kind="value" label="Value" score={useCase.value_score} reason={useCase.value_reason} />
                <Score kind="feasibility" label="Feasibility" score={useCase.feasibility_score} reason={useCase.feasibility_reason} />
              </div>
              <Sources links={useCase.sources} steps={steps} />
              {waiting && isKept && (
                <label className="field">
                  Your note for the agent
                  <textarea rows={2} value={notes[useCase.id] ?? ''} placeholder="What should the pack stress, ask or avoid for this use case?" onChange={(event) => setNotes({ ...notes, [useCase.id]: event.target.value })} />
                </label>
              )}
              {!waiting && sentNote && (
                <div className="fact">
                  <span className="label">Your note</span>
                  <p dir="auto">{sentNote}</p>
                </div>
              )}
            </article>
          )
        })}
      </div>
      {waiting && (
        <section className="panel review-foot">
          <label className="field">
            Anything else the agent should know before it writes the pack?
            <textarea rows={2} value={overall} placeholder="Who is in the room, what to avoid, how long the meeting is" onChange={(event) => setOverall(event.target.value)} />
          </label>
          <Generate kept={kept.length} total={useCases.length} onClick={confirm} />
        </section>
      )}
      {!waiting && review?.review_notes && (
        <section className="panel">
          <h2>Your note for the pack</h2>
          <p dir="auto">{review.review_notes}</p>
        </section>
      )}
    </main>
  )
}
