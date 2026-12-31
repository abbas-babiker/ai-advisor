import { useEffect, useState } from 'react'
import * as api from './api.ts'
import type { ConversationSummary, Decision, StreamEvent, ToolCall } from './api.ts'
import Approval from './Approval.tsx'
import Panels, { toChatMessages } from './Panels.tsx'
import type { ChatMessage } from './Panels.tsx'
import Sidebar from './Sidebar.tsx'
import { describeDecision, describeMessage, formatToolCall, stepsFromMessages } from './steps.ts'
import type { Step } from './steps.ts'

function idFromAddressBar(): string {
  return window.location.pathname.match(/^\/conversation\/([^/]+)/)?.[1] ?? ''
}

export default function App() {
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [steps, setSteps] = useState<Step[]>([])
  const [running, setRunning] = useState(false)
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  // The current conversation. It starts from the address bar (/conversation/<id>), so a reload keeps it.
  const [conversationId, setConversationId] = useState(idFromAddressBar)
  // The tool call waiting for a decision. While it is set, the conversation is paused.
  const [pendingCall, setPendingCall] = useState<ToolCall | null>(null)

  // Keeps the address bar in step with the current conversation.
  useEffect(() => {
    window.history.replaceState(null, '', conversationId ? `/conversation/${conversationId}` : '/')
  }, [conversationId])

  // On page load: fill the sidebar and reopen the conversation named in the address bar.
  useEffect(() => {
    refreshConversations()
    if (conversationId) openConversation(conversationId)
  }, [])

  function refreshConversations() {
    api.listConversations().then(setConversations, () => setConversations([]))
  }

  function addStep(node: string, detail: string) {
    setSteps((current) => [...current, { node, detail }])
  }

  function handleEvent(event: StreamEvent) {
    if (event.type === 'step') {
      // The decision was already added to the timeline when the button was clicked.
      if (event.node === 'approval') return
      event.messages.forEach((message) => addStep(event.node, describeMessage(message)))
      setMessages((current) => [...current, ...toChatMessages(event.messages)])
    } else if (event.type === 'interrupt') {
      addStep('approval', `waiting for approval of ${formatToolCall(event.tool_call)}`)
      setPendingCall(event.tool_call)
      setRunning(false)
    } else {
      addStep('run', event.type === 'done' ? 'finished' : `failed: ${event.message}`)
      setRunning(false)
      // After a failure the conversation cannot take another question, so the next one starts a new conversation.
      if (event.type === 'error') setConversationId('')
    }
  }

  function reportFailure(error: unknown) {
    handleEvent({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }

  async function submit(message: string) {
    const userMessage: ChatMessage = { role: 'user', text: message }
    setInput('')
    setRunning(true)
    // With an id this is a follow-up: it goes to the same conversation, so the agent still has the earlier messages.
    // Without one, a new conversation starts and the page is cleared.
    setMessages((current) => (conversationId ? [...current, userMessage] : [userMessage]))
    setSteps((current) => (conversationId ? [...current, { node: 'user', detail: 'asked a follow-up question' }] : []))
    try {
      if (conversationId) await api.sendMessage(conversationId, message)
      const activeId = conversationId || (await api.startConversation(message))
      setConversationId(activeId)
      if (!conversationId) refreshConversations()
      api.streamConversation(activeId, handleEvent)
    } catch (error) {
      reportFailure(error)
    }
  }

  async function decide(decision: Decision) {
    addStep('approval', describeDecision(decision))
    setPendingCall(null)
    setRunning(true)
    try {
      await api.resumeConversation(conversationId, decision)
      api.streamConversation(conversationId, handleEvent)
    } catch (error) {
      reportFailure(error)
    }
  }

  // Loads a stored conversation from the server, including a tool call that is still waiting for a decision.
  async function openConversation(id: string) {
    startNewConversation()
    setRunning(true)
    try {
      const stored = await api.fetchConversation(id)
      const waitingCall = stored.pending_tool_call
      setMessages(toChatMessages(stored.messages))
      setSteps(stepsFromMessages(stored.messages))
      setPendingCall(waitingCall)
      if (waitingCall) addStep('approval', `waiting for approval of ${formatToolCall(waitingCall)}`)
      // A conversation that stopped half-way cannot take another question, so the next one starts a new conversation.
      if (stored.finished || waitingCall) setConversationId(id)
      else addStep('run', 'did not finish')
      setRunning(false)
    } catch (error) {
      reportFailure(error)
    }
  }

  function startNewConversation() {
    setConversationId('')
    setMessages([])
    setSteps([])
    setPendingCall(null)
  }

  // While a tool call waits for a decision, the conversation cannot take a new question.
  const canSend = !running && !pendingCall && input.trim() !== ''
  const statusText = pendingCall ? 'Paused: waiting for approval' : running ? 'The agent is working…' : 'Ready'

  return (
    <div className="layout">
      <Sidebar
        conversations={conversations}
        currentConversationId={conversationId}
        disabled={running}
        onOpen={openConversation}
        onNew={startNewConversation}
      />
      <main>
        <h1>AI agent skeleton</h1>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (canSend) submit(input.trim())
          }}
        >
          <label htmlFor="question">Ask the agent</label>
          <input id="question" value={input} onChange={(event) => setInput(event.target.value)} autoComplete="off" />
          <button disabled={!canSend}>Send</button>
        </form>
        <p className="status" role="status">
          {statusText}
        </p>
        {/* The key gives each approval request a fresh form, so an earlier edit does not leak into the next one. */}
        {pendingCall && <Approval key={pendingCall.id} toolCall={pendingCall} onDecide={decide} />}
        <Panels messages={messages} steps={steps} />
      </main>
    </div>
  )
}
