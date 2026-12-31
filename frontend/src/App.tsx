import { useState } from 'react'
import { resumeRun, startRun, streamRun } from './api.ts'
import type { AgentMessage, Decision, RunEvent, ToolCall } from './api.ts'
import Approval from './Approval.tsx'

type ChatMessage = { role: 'user' | 'ai' | 'note'; text: string }
type Step = { node: string; detail: string }

function formatToolCall(toolCall: ToolCall): string {
  return `${toolCall.name}(${JSON.stringify(toolCall.args)})`
}

function describeMessage(node: string, message: AgentMessage): string {
  if (node === 'approval') return `changed by you to ${message.tool_calls.map(formatToolCall).join(', ')}`
  if (message.role === 'note') return 'told the LLM that the tool call was edited'
  if (message.role === 'tool') return `returned: ${message.text}`
  if (message.tool_calls.length > 0) return `asked for ${message.tool_calls.map(formatToolCall).join(', ')}`
  return 'answered'
}

export default function App() {
  const [input, setInput] = useState('')
  const [conversation, setConversation] = useState<ChatMessage[]>([])
  const [steps, setSteps] = useState<Step[]>([])
  const [running, setRunning] = useState(false)
  const [runId, setRunId] = useState('')
  // The tool call waiting for a decision. While it is set, the run is paused.
  const [pendingCall, setPendingCall] = useState<ToolCall | null>(null)

  function addStep(node: string, detail: string) {
    setSteps((current) => [...current, { node, detail }])
  }

  function handleEvent(event: RunEvent) {
    if (event.type === 'step') {
      if (event.messages.length === 0) addStep(event.node, event.node === 'approval' ? 'approved by you' : 'done')
      event.messages.forEach((message) => addStep(event.node, describeMessage(event.node, message)))
      const spoken = event.messages.filter((message) => message.role !== 'tool' && message.text)
      setConversation((current) => [...current, ...spoken.map(({ role, text }) => ({ role, text }) as ChatMessage)])
    } else if (event.type === 'interrupt') {
      addStep('approval', `waiting for approval of ${formatToolCall(event.tool_call)}`)
      setPendingCall(event.tool_call)
      setRunning(false)
    } else {
      addStep('run', event.type === 'done' ? 'finished' : `failed: ${event.message}`)
      setRunning(false)
    }
  }

  function reportFailure(error: unknown) {
    handleEvent({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }

  async function submit(message: string) {
    // Each question is a new run: the agent does not remember earlier ones, so the page starts fresh too.
    setInput('')
    setConversation([{ role: 'user', text: message }])
    setSteps([])
    setPendingCall(null)
    setRunning(true)
    try {
      const newRunId = await startRun(message)
      setRunId(newRunId)
      streamRun(newRunId, handleEvent)
    } catch (error) {
      reportFailure(error)
    }
  }

  async function decide(decision: Decision) {
    setPendingCall(null)
    setRunning(true)
    try {
      await resumeRun(runId, decision)
      streamRun(runId, handleEvent)
    } catch (error) {
      reportFailure(error)
    }
  }

  const statusText = pendingCall ? 'Paused: waiting for approval' : running ? 'The agent is working…' : 'Ready'

  return (
    <main>
      <h1>AI agent skeleton</h1>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (input.trim()) submit(input.trim())
        }}
      >
        <label htmlFor="question">Ask the agent</label>
        <input id="question" value={input} onChange={(event) => setInput(event.target.value)} autoComplete="off" />
        <button disabled={running || !input.trim()}>Send</button>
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
