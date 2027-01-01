// The use cases stage of a run: one card per proposed use case.
import type { UseCase } from './api.ts'
import { hostOf } from './steps.ts'
import type { Step } from './steps.ts'

type Props = {
  useCases: UseCase[]
  // The timeline rows of the run: they hold the title of every page the research found.
  steps: Step[]
  onShowResearch: () => void
}

function withoutSlash(link: string): string {
  return link.replace(/\/$/, '')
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

export default function UseCases({ useCases, steps, onShowResearch }: Props) {
  const pages = steps.filter((step) => step.kind === 'source')
  const searches = steps.filter((step) => step.kind === 'search').length

  // A source is shown by the title of its page. The backend compares links without a trailing slash, so this does too.
  function titleOf(link: string): string {
    return pages.find((page) => withoutSlash(page.link ?? '') === withoutSlash(link))?.text ?? hostOf(link)
  }

  return (
    <main className="page">
      <div className="use-cases-head">
        <h2>Proposed use cases</h2>
        <span className="meta">Research finished: {searches} searches, {pages.length} pages found.</span>
        <button type="button" className="link" onClick={onShowResearch}>View timeline</button>
      </div>
      <div className="use-cases">
        {useCases.map((useCase, index) => (
          <article key={useCase.id} className="use-case">
            <div className="use-case-head">
              <span className="meta">{String(index + 1).padStart(2, '0')} · {useCase.approach}</span>
              {/* dir="auto" lets Arabic text read from right to left. */}
              <h3 dir="auto">{useCase.title}</h3>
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
            <div className="use-case-sources">
              <span className="label">Sources</span>
              {useCase.sources.map((link) => (
                <a key={link} href={link} target="_blank" rel="noreferrer">{titleOf(link)}</a>
              ))}
              {useCase.sources.length === 0 && <span className="meta">None found in the research</span>}
            </div>
          </article>
        ))}
      </div>
    </main>
  )
}
