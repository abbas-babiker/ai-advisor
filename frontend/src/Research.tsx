import type { ReactNode } from 'react'
import Markdown from 'react-markdown'
import type { DiscoveryPack, Review, UseCase } from './api.ts'
import Icon from './Icon.tsx'
import { addressOf, hostOf, usedPages } from './steps.ts'
import type { Step } from './steps.ts'
import './research.css'

// "loading": a stored run is being fetched. "waiting": paused for the review.
// "unfinished": a stored run that stopped before the discovery pack.
export type RunStatus = 'loading' | 'running' | 'waiting' | 'ready' | 'failed' | 'unfinished'
// The three parts of a run's view: the research (profile, timeline, pages found), the review of the
// use case cards, and the discovery pack.
export type Stage = 'research' | 'review' | 'pack'

// Everything the view of one run shows. The review and the pack are null until they exist.
export type Run = {
  organization: string
  sector: string
  profile: string
  useCases: UseCase[]
  review: Review | null
  pack: DiscoveryPack | null
  steps: Step[]
  status: RunStatus
}

const STATUS_TEXT: Record<RunStatus, string> = {
  loading: 'Loading',
  running: 'Agent is researching',
  waiting: 'Waiting for you',
  ready: 'Discovery pack ready',
  failed: 'Run failed',
  unfinished: 'Not finished',
}

type Props = {
  run: Run
  errorMessage: string
  stage: Stage
  // The review and the pack. They are shown under the header of the run when their stage is on screen.
  children: ReactNode
}

function Counter({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

function TimelineRow({ step }: { step: Step }) {
  return (
    <li>
      <span className="time">{step.time}</span>
      <span className={`tile ${step.kind}`}><Icon name={step.kind} /></span>
      <div className="step">
        <span className={`step-label ${step.kind}`}>{step.label}</span>
        <span className="step-text">{step.text}</span>
        {step.link && <a href={step.link} target="_blank" rel="noreferrer">{hostOf(step.link)}</a>}
      </div>
      {step.source && <span className="badge">Page {step.source}</span>}
    </li>
  )
}

function PageList({ pages }: { pages: Step[] }) {
  return (
    <ol className="sources">
      {pages.map((step) => (
        <li key={step.source}>
          <span className="number">{step.source}</span>
          <a href={step.link} target="_blank" rel="noreferrer">
            {step.text}
            <span className="meta">{addressOf(step.link ?? '')}</span>
          </a>
        </li>
      ))}
    </ol>
  )
}

export default function Research({ run, errorMessage, stage, children }: Props) {
  const { organization, sector, status, steps, profile } = run
  const kept = run.review?.selected_ids.length ?? 0
  const sources = steps.filter((step) => step.kind === 'source')
  const searches = steps.filter((step) => step.kind === 'search').length
  const reads = steps.filter((step) => step.kind === 'read').length
  // The pages that something links to come first in "Pages found". The others follow.
  const isUsed = usedPages(profile, run.useCases, run.pack)
  const used = sources.filter((step) => isUsed(step.link ?? ''))
  const others = sources.filter((step) => !isUsed(step.link ?? ''))
  const elapsed = steps.at(-1)?.time
  const running = status === 'running'
  const stopped = status === 'failed' || status === 'unfinished'
  // What the agent is doing while the run works: the results that are already there tell.
  const working = kept ? 'writing the discovery pack' : profile ? 'proposing use cases' : 'searching or writing'

  return (
    <>
      <section className="hero">
        <div className="hero-inner">
          <div className="hero-title">
            <span className={`pill ${status}`}>
              {running && <span className="dot live" />}
              {status === 'ready' && <Icon name="check" size={12} />}
              {running && profile ? `Agent is ${working}` : STATUS_TEXT[status]}
            </span>
            <h1>{organization || 'Unnamed discovery'}</h1>
            <span className="meta">{sector}</span>
          </div>
          <dl className="counters">
            {elapsed && <Counter label="Elapsed" value={elapsed} />}
            <Counter label="Searches" value={searches} />
            <Counter label="Pages found" value={sources.length} />
            {reads > 0 && <Counter label="Pages read" value={reads} />}
            {run.useCases.length > 0 && <Counter label="Use cases" value={run.useCases.length} />}
            {kept > 0 && <Counter label="Kept" value={kept} />}
          </dl>
        </div>
      </section>
      {children}
      {stage === 'research' && (
        <main className="columns">
          <div className="main-column">
            {stopped && (
              <section className="panel error-panel" role="alert">
                <h2>{STATUS_TEXT[status]}</h2>
                <p>{errorMessage || 'This run stopped before the discovery pack was written.'}</p>
                <p>Go back to all discoveries and start a new one.</p>
              </section>
            )}
            {profile && (
              <section className="panel">
                <div className="panel-head">
                  <h2>Organization profile</h2>
                  <span className="meta">Every fact links to its source</span>
                </div>
                {/* dir="auto" lets an Arabic profile read from right to left. */}
                <div className="profile" dir="auto">
                  <Markdown components={{ a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer" /> }}>
                    {profile}
                  </Markdown>
                </div>
              </section>
            )}
            <section className="panel">
              <div className="panel-head">
                <h2>Timeline</h2>
                <span className="meta">Every step the agent takes, oldest first</span>
              </div>
              <ol className="timeline">
                {steps.map((step, index) => <TimelineRow key={index} step={step} />)}
                {running && (
                  <li className="current">
                    <span className="time" />
                    <span className="tile profile"><Icon name="search" /></span>
                    <div className="step">
                      <span className="step-label search live">Working now</span>
                      <span className="step-text">The agent is {working}</span>
                    </div>
                  </li>
                )}
              </ol>
              {steps.length === 0 && !running && <p className="meta">No steps to show.</p>}
            </section>
          </div>
          <aside>
            <section className="panel">
              <h2>{running ? 'Pages found so far' : 'Pages found'}</h2>
              <p className="meta">Every page the searches returned. "Used" are the ones the profile, a use case or the pack links to.</p>
              {used.length > 0 && <h3>Used</h3>}
              <PageList pages={used} />
              {used.length > 0 && others.length > 0 && <h3>Also found</h3>}
              <PageList pages={others} />
            </section>
            {!profile && !stopped && (
              <section className="panel">
                <h2>Profile</h2>
                <p className="meta">Written when the research finishes: overview, strategy, operations, data and technology, with source links.</p>
                <div className="placeholder" aria-hidden="true"><div /><div /><div /></div>
              </section>
            )}
          </aside>
        </main>
      )}
    </>
  )
}
