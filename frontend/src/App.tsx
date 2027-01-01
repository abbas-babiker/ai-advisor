import { useEffect, useRef, useState } from 'react'
import * as api from './api.ts'
import type { ConversationSummary, Decision, ResearchRequest, StreamEvent, ToolCall } from './api.ts'
import Approval from './Approval.tsx'
import Home from './Home.tsx'
import Icon, { Logo } from './Icon.tsx'
import Research from './Research.tsx'
import type { RunStatus } from './Research.tsx'
import { describeDecision, stepsFromMessages } from './steps.ts'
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
  const [steps, setSteps] = useState<Step[]>([])
  const [status, setStatus] = useState<RunStatus>('loading')
  const [errorMessage, setErrorMessage] = useState('')
  // The tool call waiting for a decision. Only set when the approval step is switched on in the backend.
  const [pendingCall, setPendingCall] = useState<ToolCall | null>(null)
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

  function elapsed(): string {
    if (!startedAt.current) return ''
    const seconds = Math.floor((Date.now() - startedAt.current) / 1000)
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
  }

  function showRun(run: { organization: string; sector: string; profile: string; steps: Step[]; status: RunStatus }) {
    setOrganization(run.organization)
    setSector(run.sector)
    setProfile(run.profile)
    setSteps(run.steps)
    setStatus(run.status)
    setErrorMessage('')
    setPendingCall(null)
  }

  function handleEvent(event: StreamEvent) {
    if (event.type === 'step') {
      // The decision was already added to the timeline when the button was clicked.
      if (event.node === 'approval') return
      setSteps((current) => [...current, ...stepsFromMessages(event.messages, current, elapsed())])
      if (event.profile) setProfile(event.profile)
    } else if (event.type === 'interrupt') {
      setPendingCall(event.tool_call)
      setStatus('waiting')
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
      showRun({ ...request, profile: '', steps: [], status: 'running' })
      setConversationId(id)
      api.streamConversation(id, handleEvent)
    } catch (error) {
      // Still on the home view: the form shows the message.
      setStatus('failed')
      setErrorMessage(messageOf(error))
    }
  }

  async function decide(decision: Decision) {
    setSteps((current) => [...current, { kind: 'review', label: 'Your decision', text: describeDecision(decision), time: elapsed() }])
    setPendingCall(null)
    setStatus('running')
    try {
      await api.resumeConversation(conversationId, decision)
      api.streamConversation(conversationId, handleEvent)
    } catch (error) {
      handleEvent({ type: 'error', message: messageOf(error) })
    }
  }

  // Loads a stored run from the server, including a tool call that is still waiting for a decision.
  async function openConversation(id: string) {
    startedAt.current = 0
    showRun({ organization: '', sector: '', profile: '', steps: [], status: 'loading' })
    setConversationId(id)
    try {
      const stored = await api.fetchConversation(id)
      const waiting = stored.pending_tool_call !== null
      const status = waiting ? 'waiting' : stored.profile ? 'ready' : 'unfinished'
      showRun({ ...stored, steps: stepsFromMessages(stored.messages), status })
      setPendingCall(stored.pending_tool_call)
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
        {conversationId ? (
          // A run that is streaming belongs to this view, so the way back opens when it ends.
          <button type="button" className="back" disabled={running} onClick={goHome}>
            <Icon name="back" />All discoveries
          </button>
        ) : (
          <a className="button new" href="#new"><Icon name="plus" />New discovery</a>
        )}
      </header>
      {conversationId ? (
        <Research organization={organization} sector={sector} status={status} errorMessage={errorMessage} steps={steps} profile={profile}>
          {/* The key gives each approval request a fresh form, so an earlier edit does not leak into the next one. */}
          {pendingCall && <Approval key={pendingCall.id} toolCall={pendingCall} onDecide={decide} />}
        </Research>
      ) : (
        <Home conversations={conversations} busy={running} error={errorMessage} onStart={start} onOpen={openConversation} />
      )}
    </div>
  )
}
