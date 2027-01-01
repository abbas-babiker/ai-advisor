import { useState } from 'react'
import type { Decision, ToolCall } from './api.ts'

type Props = { toolCall: ToolCall; onDecide: (decision: Decision) => void }

function parseArguments(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text)
    const isObject = typeof value === 'object' && value !== null && !Array.isArray(value)
    return isObject ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export default function Approval({ toolCall, onDecide }: Props) {
  const [argumentsText, setArgumentsText] = useState(JSON.stringify(toolCall.args, null, 2))
  const [error, setError] = useState('')
  const [reason, setReason] = useState('')

  function sendEdit() {
    const args = parseArguments(argumentsText)
    if (args) onDecide({ action: 'edit', args })
    else setError('The arguments must be a JSON object, for example {"query": "dogs"}')
  }

  return (
    <section className="panel approval">
      <h2>Approval needed</h2>
      <p>
        The agent wants to call <code>{toolCall.name}</code>. Approve it, change the arguments first, or reject it.
      </p>
      <label className="field" htmlFor="arguments">Arguments (JSON)</label>
      <textarea
        id="arguments"
        rows={4}
        spellCheck={false}
        value={argumentsText}
        onChange={(event) => setArgumentsText(event.target.value)}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <label className="field" htmlFor="reason">Reason, if you reject (optional)</label>
      <input id="reason" value={reason} onChange={(event) => setReason(event.target.value)} autoComplete="off" />
      <div className="actions">
        <button type="button" className="button" onClick={() => onDecide({ action: 'approve' })}>
          Approve
        </button>
        <button type="button" className="button outline" onClick={sendEdit}>
          Run with edits
        </button>
        <button type="button" className="button danger" onClick={() => onDecide({ action: 'reject', reason: reason.trim() })}>
          Reject
        </button>
      </div>
    </section>
  )
}
