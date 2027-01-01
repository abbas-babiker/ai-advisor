import type { ReactNode } from 'react'
import Markdown from 'react-markdown'
import type { UseCase } from './api.ts'
import Icon from './Icon.tsx'
import { addressOf, hostOf } from './steps.ts'
import type { Step } from './steps.ts'
import UseCases from './UseCases.tsx'
import './research.css'

// "loading": a stored run is being fetched. "unfinished": a stored run that stopped before the use cases.
export type RunStatus = 'loading' | 'running' | 'waiting' | 'ready' | 'failed' | 'unfinished'
// The two parts of a run's view: the research (profile, timeline, pages found) and the use case cards.
export type Stage = 'research' | 'use_cases'

const STATUS_TEXT: Record<RunStatus, string> = {
  loading: 'Loading',
  running: 'Agent is researching',
  waiting: 'Waiting for you',
  ready: 'Use cases ready',
  failed: 'Research failed',
  unfinished: 'Not finished',
}

type Props = {
  organization: string
  sector: string
  status: RunStatus
  errorMessage: string
  steps: Step[]
  profile: string
  useCases: UseCase[]
  stage: Stage
  onShowResearch: () => void
  // The approval panel, when a tool call waits for a decision.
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

export default function Research({ organization, sector, status, errorMessage, steps, profile, useCases, stage, onShowResearch, children }: Props) {
  const sources = steps.filter((step) => step.kind === 'source')
  const searches = steps.filter((step) => step.kind === 'search').length
  const elapsed = steps.at(-1)?.time
  const running = status === 'running'
  const stopped = status === 'failed' || status === 'unfinished'
  // The profile is there and the run still works: the agent is on the use cases.
  const proposing = running && profile !== ''

  return (
    <>
      <section className="hero">
        <div className="hero-inner">
          <div className="hero-title">
            <span className={`pill ${status}`}>
              {running && <span className="dot live" />}
              {status === 'ready' && <Icon name="check" size={12} />}
              {proposing ? 'Agent is proposing use cases' : STATUS_TEXT[status]}
            </span>
            <h1>{organization || 'Unnamed discovery'}</h1>
            <span className="meta">{sector}</span>
          </div>
          <dl className="counters">
            {elapsed && <Counter label="Elapsed" value={elapsed} />}
            <Counter label="Searches" value={searches} />
            <Counter label="Pages found" value={sources.length} />
            {useCases.length > 0 && <Counter label="Use cases" value={useCases.length} />}
          </dl>
        </div>
      </section>
      {stage === 'use_cases' ? (
        <UseCases useCases={useCases} steps={steps} onShowResearch={onShowResearch} />
      ) : (
        <main className="columns">
          <div className="main-column">
            {stopped && (
              <section className="panel error-panel" role="alert">
                <h2>{STATUS_TEXT[status]}</h2>
                <p>{errorMessage || 'This run stopped before the use cases were proposed.'}</p>
                <p>Go back to all discoveries and start a new one.</p>
              </section>
            )}
            {children}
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
                      <span className="step-text">{proposing ? 'The agent is proposing use cases' : 'The agent is searching or writing'}</span>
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
              <p className="meta">Every page the searches returned. The profile links to the ones it used.</p>
              <ol className="sources">
                {sources.map((step) => (
                  <li key={step.source}>
                    <span className="number">{step.source}</span>
                    <a href={step.link} target="_blank" rel="noreferrer">
                      {step.text}
                      <span className="meta">{addressOf(step.link ?? '')}</span>
                    </a>
                  </li>
                ))}
              </ol>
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
