import { useState } from 'react'
import { resumeRun, sendMessage, startRun, streamRun } from './api.ts'
import type { AgentMessage, Decision, RunEvent, ToolCall } from './api.ts'
import Approval from './Approval.tsx'

type ChatMessage = { role: 'user' | 'ai' | 'note'; text: string }
type Step = { node: string; detail: string }

function formatToolCall(toolCall: ToolCall): string {
  return `${toolCall.name}(${JSON.stringify(toolCall.args)})`
}

function describeMessage(message: AgentMessage): string {
  if (message.role === 'note') return 'told the LLM that the tool call was edited'
  if (message.role === 'tool') return `returned: ${message.text}`
  if (message.tool_calls.length > 0) return `asked for ${message.tool_calls.map(formatToolCall).join(', ')}`
  return 'answered'
}

function describeDecision(decision: Decision): string {
  if (decision.action === 'approve') return 'approved by you'
  if (decision.action === 'edit') return `changed by you to ${JSON.stringify(decision.args)}`
  return decision.reason ? `rejected by you: ${decision.reason}` : 'rejected by you'
}

export default function App() {
  const [input, setInput] = useState('')
  const [conversation, setConversation] = useState<ChatMessage[]>([])
  const [steps, setSteps] = useState<Step[]>([])
  const [running, setRunning] = useState(false)
  // The run that holds the current conversation. Empty until the first question is sent.
  const [runId, setRunId] = useState('')
  // The tool call waiting for a decision. While it is set, the run is paused.
  const [pendingCall, setPendingCall] = useState<ToolCall | null>(null)

  function addStep(node: string, detail: string) {
    setSteps((current) => [...current, { node, detail }])
  }

  function handleEvent(event: RunEvent) {
    if (event.type === 'step') {
      // The decision was already added to the timeline when the button was clicked.
      if (event.node === 'approval') return
      event.messages.forEach((message) => addStep(event.node, describeMessage(message)))
      const spoken = event.messages.filter((message) => message.role !== 'tool' && message.text)
      setConversation((current) => [...current, ...spoken.map(({ role, text }) => ({ role, text }) as ChatMessage)])
    } else if (event.type === 'interrupt') {
      addStep('approval', `waiting for approval of ${formatToolCall(event.tool_call)}`)
      setPendingCall(event.tool_call)
      setRunning(false)
    } else {
      addStep('run', event.type === 'done' ? 'finished' : `failed: ${event.message}`)
      setRunning(false)
      // A failed run cannot take another question, so the next one starts a new conversation.
      if (event.type === 'error') setRunId('')
    }
  }

  function reportFailure(error: unknown) {
    handleEvent({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }

  async function submit(message: string) {
    const userMessage: ChatMessage = { role: 'user', text: message }
    setInput('')
    setRunning(true)
    // With a run id this is a follow-up: it goes to the same run, so the agent still has the earlier messages.
    // Without one, a new conversation starts and the page is cleared.
    setConversation((current) => (runId ? [...current, userMessage] : [userMessage]))
    setSteps((current) => (runId ? [...current, { node: 'user', detail: 'asked a follow-up question' }] : []))
    try {
      if (runId) await sendMessage(runId, message)
      const currentRunId = runId || (await startRun(message))
      setRunId(currentRunId)
      streamRun(currentRunId, handleEvent)
    } catch (error) {
      reportFailure(error)
    }
  }

  async function decide(decision: Decision) {
    addStep('approval', describeDecision(decision))
    setPendingCall(null)
    setRunning(true)
    try {
      await resumeRun(runId, decision)
      streamRun(runId, handleEvent)
    } catch (error) {
      reportFailure(error)
    }
  }

  function startNewConversation() {
    setRunId('')
    setConversation([])
    setSteps([])
    setPendingCall(null)
  }

  // While a tool call waits for a decision, the run cannot take a new question.
  const canSend = !running && !pendingCall && input.trim() !== ''
  const statusText = pendingCall ? 'Paused: waiting for approval' : running ? 'The agent is working…' : 'Ready'

  return (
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
        <button
          type="button"
          className="secondary"
          disabled={running || conversation.length === 0}
          onClick={startNewConversation}
        >
          New conversation
        </button>
      </form>
      <p className="status" role="status">
        {statusText}
      </p>
      {/* The key gives each approval request a fresh form, so an earlier edit does not leak into the next one. */}
      {pendingCall && <Approval key={pendingCall.id} toolCall={pendingCall} onDecide={decide} />}
      <div className="columns">
        <section>
          <h2>Conversation</h2>
          {conversation.map((message, index) => (
            <p key={index} className={`message ${message.role}`}>
              <strong>{message.role}</strong>
              {message.text}
            </p>
          ))}
        </section>
        <section>
          <h2>Agent steps</h2>
          <ol>
            {steps.map((step, index) => (
              <li key={index}>
                <strong>{step.node}</strong> {step.detail}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </main>
  )
}
