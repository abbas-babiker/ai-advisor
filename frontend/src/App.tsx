import { useState } from 'react'
import { startRun, streamRun } from './api.ts'
import type { AgentMessage, RunEvent, ToolCall } from './api.ts'

type ChatMessage = { role: 'user' | 'ai' | 'note'; text: string }
type Step = { node: string; detail: string }
type Status = 'idle' | 'running' | 'paused'

const STATUS_TEXT: Record<Status, string> = {
  idle: 'Ready',
  running: 'The agent is working…',
  paused: 'Paused: waiting for approval',
}

function formatToolCall(toolCall: ToolCall): string {
  return `${toolCall.name}(${JSON.stringify(toolCall.args)})`
}

function describeMessage(message: AgentMessage): string {
  if (message.role === 'note') return 'told the LLM that the tool call was edited'
  if (message.role === 'tool') return `returned: ${message.text}`
  if (message.tool_calls.length > 0) return `asked for ${message.tool_calls.map(formatToolCall).join(', ')}`
  return 'answered'
}

export default function App() {
  const [input, setInput] = useState('')
  const [conversation, setConversation] = useState<ChatMessage[]>([])
  const [steps, setSteps] = useState<Step[]>([])
  const [status, setStatus] = useState<Status>('idle')

  function addStep(node: string, detail: string) {
    setSteps((current) => [...current, { node, detail }])
  }

  function handleEvent(event: RunEvent) {
    if (event.type === 'step') {
      if (event.messages.length === 0) addStep(event.node, 'done')
      event.messages.forEach((message) => addStep(event.node, describeMessage(message)))
      const spoken = event.messages.filter((message) => message.role !== 'tool' && message.text)
      setConversation((current) => [...current, ...spoken.map(({ role, text }) => ({ role, text }) as ChatMessage)])
    } else if (event.type === 'interrupt') {
      addStep('approval', `waiting for approval of ${formatToolCall(event.tool_call)}`)
      setStatus('paused')
    } else {
      addStep('run', event.type === 'done' ? 'finished' : `failed: ${event.message}`)
      setStatus('idle')
    }
  }

  async function submit(message: string) {
    // Each question is a new run: the agent does not remember earlier ones, so the page starts fresh too.
    setInput('')
    setConversation([{ role: 'user', text: message }])
    setSteps([])
    setStatus('running')
    try {
      streamRun(await startRun(message), handleEvent)
    } catch (error) {
      handleEvent({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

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
        <button disabled={status === 'running' || !input.trim()}>Send</button>
      </form>
      <p className="status" role="status">
        {STATUS_TEXT[status]}
      </p>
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
