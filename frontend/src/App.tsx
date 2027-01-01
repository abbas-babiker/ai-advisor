import { useEffect, useRef, useState } from 'react'
import * as api from './api.ts'
import type { ConversationSummary, ResearchRequest, StreamEvent, UseCase } from './api.ts'
import Home from './Home.tsx'
import Icon, { Logo } from './Icon.tsx'
import Research from './Research.tsx'
import type { RunStatus, Stage } from './Research.tsx'
import { proposalSteps, stepsFromMessages } from './steps.ts'
import type { Step } from './steps.ts'

function idFromAddressBar(): string {
  return window.location.pathname.match(/^\/conversation\/([^/]+)/)?.[1] ?? ''
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export default function App() {
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  // The run on screen. It starts from the address bar (/conversation/<id>), so a reload keeps it.
  // Without an id the page shows the home view.
  const [conversationId, setConversationId] = useState(idFromAddressBar)
  const [organization, setOrganization] = useState('')
  const [sector, setSector] = useState('')
  const [profile, setProfile] = useState('')
  const [useCases, setUseCases] = useState<UseCase[]>([])
  // Which part of the run is on screen. The header switches between the two.
  const [stage, setStage] = useState<Stage>('research')
  const [steps, setSteps] = useState<Step[]>([])
  const [status, setStatus] = useState<RunStatus>('loading')
  const [errorMessage, setErrorMessage] = useState('')
  // When the run on screen was started in this browser, for the times in the timeline. 0 for a run loaded from the server.
  const startedAt = useRef(0)

  // Keeps the address bar in step with the run on screen.
  useEffect(() => {
    window.history.replaceState(null, '', conversationId ? `/conversation/${conversationId}` : '/')
  }, [conversationId])

  // On page load: fill the home view and reopen the run named in the address bar.
  useEffect(() => {
    refreshConversations()
    if (conversationId) openConversation(conversationId)
  }, [])

  function refreshConversations() {
    api.listConversations().then(setConversations, () => setConversations([]))
  }

  function deleteConversation(id: string) {
    api.deleteConversation(id).then(refreshConversations, refreshConversations)
  }

  function elapsed(): string {
    if (!startedAt.current) return ''
    const seconds = Math.floor((Date.now() - startedAt.current) / 1000)
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
  }

  function showRun(run: { organization: string; sector: string; profile: string; useCases: UseCase[]; steps: Step[]; status: RunStatus }) {
    setOrganization(run.organization)
    setSector(run.sector)
    setProfile(run.profile)
    setUseCases(run.useCases)
    // A run that has use cases opens on them: they are its result.
    setStage(run.useCases.length ? 'use_cases' : 'research')
    setSteps(run.steps)
    setStatus(run.status)
    setErrorMessage('')
  }

  function handleEvent(event: StreamEvent) {
    if (event.type === 'step') {
      const proposed = proposalSteps(event.use_cases.length, elapsed())
      setSteps((current) => [...current, ...stepsFromMessages(event.messages, current, elapsed()), ...proposed])
      if (event.profile) setProfile(event.profile)
      if (event.use_cases.length) {
        setUseCases(event.use_cases)
        setStage('use_cases')
      }
    } else if (event.type === 'interrupt') {
      setStatus('waiting')
      refreshConversations()
    } else {
      setStatus(event.type === 'done' ? 'ready' : 'failed')
      if (event.type === 'error') setErrorMessage(event.message)
      refreshConversations()
    }
  }

  async function start(request: ResearchRequest) {
    setStatus('running')
    setErrorMessage('')
    try {
      const id = await api.startConversation(request)
      startedAt.current = Date.now()
      showRun({ ...request, profile: '', useCases: [], steps: [], status: 'running' })
      setConversationId(id)
      api.streamConversation(id, handleEvent)
    } catch (error) {
      // Still on the home view: the form shows the message.
      setStatus('failed')
      setErrorMessage(messageOf(error))
    }
  }

  // Loads a stored run from the server.
  async function openConversation(id: string) {
    startedAt.current = 0
    showRun({ organization: '', sector: '', profile: '', useCases: [], steps: [], status: 'loading' })
    setConversationId(id)
    try {
      const stored = await api.fetchConversation(id)
      const status = stored.waiting_for_review ? 'waiting' : stored.use_cases.length ? 'ready' : 'unfinished'
      const steps = [...stepsFromMessages(stored.messages), ...proposalSteps(stored.use_cases.length)]
      showRun({ ...stored, useCases: stored.use_cases, steps, status })
    } catch (error) {
      handleEvent({ type: 'error', message: messageOf(error) })
    }
  }

  function goHome() {
    setConversationId('')
    setErrorMessage('')
    refreshConversations()
  }

  const running = status === 'running'
  return (
    <div className="app">
      <header className="top">
        <span className="brand"><Logo />AI Use Case Advisor</span>
        {conversationId && (
          <>
            {/* A run that is streaming belongs to this view, so the way back opens when it ends. */}
            <button type="button" className="back" disabled={running} onClick={goHome}>
              <Icon name="back" />All discoveries
            </button>
            <nav className="stages" aria-label="Run stages">
              <button type="button" aria-current={stage === 'research' ? 'step' : undefined} onClick={() => setStage('research')}>
                {useCases.length ? <Icon name="check" /> : <span>1</span>}Research
              </button>
              <button type="button" aria-current={stage === 'use_cases' ? 'step' : undefined} disabled={!useCases.length} onClick={() => setStage('use_cases')}>
                <span>2</span>Use cases
              </button>
            </nav>
          </>
        )}
      </header>
      {conversationId ? (
        <Research
          organization={organization}
          sector={sector}
          status={status}
          errorMessage={errorMessage}
          steps={steps}
          profile={profile}
          useCases={useCases}
          stage={stage}
          onShowResearch={() => setStage('research')}
        />
      ) : (
        <Home conversations={conversations} busy={running} error={errorMessage} onStart={start} onOpen={openConversation} onDelete={deleteConversation} />
      )}
    </div>
  )
}
