import { useEffect, useRef, useState } from 'react'
import * as api from './api.ts'
import type { ConversationSummary, ResearchRequest, Review, StreamEvent } from './api.ts'
import Header from './Header.tsx'
import Home from './Home.tsx'
import Pack from './Pack.tsx'
import Research from './Research.tsx'
import type { Run, Stage } from './Research.tsx'
import { packSteps, proposalSteps, reviewSteps, stepsFromMessages } from './steps.ts'
import UseCases from './UseCases.tsx'

const EMPTY_RUN: Run = { organization: '', sector: '', profile: '', useCases: [], review: null, pack: null, steps: [], status: 'loading' }

function idFromAddressBar(): string {
  return window.location.pathname.match(/^\/conversation\/([^/]+)/)?.[1] ?? ''
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export default function App() {
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  // The run on screen. It starts from the address bar (/conversation/<id>), so a reload keeps it.
  // Without an id the app shows the home view.
  const [conversationId, setConversationId] = useState(idFromAddressBar)
  const [run, setRun] = useState(EMPTY_RUN)
  // Which part of the run is on screen. The header switches between them.
  const [stage, setStage] = useState<Stage>('research')
  const [errorMessage, setErrorMessage] = useState('')
  // When the run on screen was started in this browser, for the times in the timeline. 0 for a run loaded from the server.
  const startedAt = useRef(0)

  // Keeps the address bar in step with the run on screen.
  useEffect(() => {
    window.history.replaceState(null, '', conversationId ? `/conversation/${conversationId}` : '/')
  }, [conversationId])

  // On load: fill the home view and reopen the run named in the address bar.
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

  function showRun(shown: Run) {
    setRun(shown)
    // A run opens on its latest result.
    setStage(shown.pack ? 'pack' : shown.useCases.length ? 'review' : 'research')
    setErrorMessage('')
  }

  function handleEvent(event: StreamEvent) {
    if (event.type === 'step') {
      const time = elapsed()
      const results = [...proposalSteps(event.use_cases.length, time), ...packSteps(event.discovery_pack !== null, time)]
      setRun((current) => ({
        ...current,
        steps: [...current.steps, ...stepsFromMessages(event.messages, current.steps, time), ...results],
        profile: event.profile || current.profile,
        useCases: event.use_cases.length ? event.use_cases : current.useCases,
        pack: event.discovery_pack ?? current.pack,
      }))
      // The view follows the results as they arrive.
      if (event.use_cases.length) setStage('review')
      if (event.discovery_pack) setStage('pack')
    } else {
      const status = event.type === 'interrupt' ? 'waiting' : event.type === 'done' ? 'ready' : 'failed'
      setRun((current) => ({ ...current, status }))
      if (event.type === 'error') {
        // The message is shown on the research stage.
        setErrorMessage(event.message)
        setStage('research')
      }
      refreshConversations()
    }
  }

  async function start(request: ResearchRequest) {
    setRun({ ...EMPTY_RUN, status: 'running' })
    setErrorMessage('')
    try {
      const id = await api.startConversation(request)
      startedAt.current = Date.now()
      showRun({ ...EMPTY_RUN, organization: request.organization, sector: request.sector, status: 'running' })
      setConversationId(id)
      api.streamConversation(id, handleEvent)
    } catch (error) {
      // Still on the home view: the form shows the message.
      setRun({ ...EMPTY_RUN, status: 'failed' })
      setErrorMessage(messageOf(error))
    }
  }

  // Sends the review and follows the rest of the run: the agent writes the discovery pack.
  async function confirmReview(review: Review) {
    const row = reviewSteps(review.selected_ids.length, run.useCases.length, elapsed())
    setRun((current) => ({ ...current, review, steps: [...current.steps, ...row], status: 'running' }))
    try {
      await api.resumeConversation(conversationId, review)
      api.streamConversation(conversationId, handleEvent)
    } catch (error) {
      handleEvent({ type: 'error', message: messageOf(error) })
    }
  }

  // Loads a stored run from the server.
  async function openConversation(id: string) {
    startedAt.current = 0
    showRun(EMPTY_RUN)
    setConversationId(id)
    try {
      const stored = await api.fetchConversation(id)
      const proposed = stored.use_cases.length
      const kept = stored.selected_ids.length
      showRun({
        organization: stored.organization,
        sector: stored.sector,
        profile: stored.profile,
        useCases: stored.use_cases,
        review: kept ? { selected_ids: stored.selected_ids, use_case_notes: stored.use_case_notes, review_notes: stored.review_notes } : null,
        pack: stored.discovery_pack,
        steps: [...stepsFromMessages(stored.messages), ...proposalSteps(proposed), ...reviewSteps(kept, proposed), ...packSteps(stored.discovery_pack !== null)],
        status: stored.waiting_for_review ? 'waiting' : stored.discovery_pack ? 'ready' : 'unfinished',
      })
    } catch (error) {
      handleEvent({ type: 'error', message: messageOf(error) })
    }
  }

  function goHome() {
    setConversationId('')
    setErrorMessage('')
    refreshConversations()
  }

  if (!conversationId) {
    return (
      <div className="app">
        <Header />
        <Home conversations={conversations} busy={run.status === 'running'} error={errorMessage} onStart={start} onOpen={openConversation} onDelete={deleteConversation} />
      </div>
    )
  }
  return (
    <div className="app">
      <Header run={run} stage={stage} onHome={goHome} onStage={setStage} />
      <Research run={run} errorMessage={errorMessage} stage={stage}>
        {/* The review stays in the page while another stage is on screen, so the ticks and notes are not lost. */}
        {run.useCases.length > 0 && (
          <div hidden={stage !== 'review'}>
            <UseCases useCases={run.useCases} steps={run.steps} waiting={run.status === 'waiting'} review={run.review} onConfirm={confirmReview} onShowResearch={() => setStage('research')} />
          </div>
        )}
        {stage === 'pack' && run.pack && <Pack pack={run.pack} useCases={run.useCases} steps={run.steps} />}
      </Research>
    </div>
  )
}
