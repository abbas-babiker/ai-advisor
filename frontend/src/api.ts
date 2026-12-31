export type ToolCall = { name: string; args: Record<string, unknown>; id: string }

export type AgentMessage = { role: 'ai' | 'tool' | 'note'; text: string; tool_calls: ToolCall[] }

export type RunEvent =
  | { type: 'step'; node: string; messages: AgentMessage[] }
  | { type: 'interrupt'; tool_call: ToolCall }
  | { type: 'done' }
  | { type: 'error'; message: string }

export type Decision =
  | { action: 'approve' }
  | { action: 'edit'; args: Record<string, unknown> }
  | { action: 'reject'; reason: string }

async function postJson(path: string, body: unknown): Promise<{ run_id: string }> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`The server answered ${response.status}`)
  return response.json()
}

export async function startRun(message: string): Promise<string> {
  return (await postJson('/runs', { message })).run_id
}

// Adds a follow-up question to an existing run, so the agent keeps the earlier messages.
export async function sendMessage(runId: string, message: string): Promise<void> {
  await postJson(`/runs/${runId}/messages`, { message })
}

// After this call the run is ready to continue: open the stream again to see the rest.
export async function resumeRun(runId: string, decision: Decision): Promise<void> {
  await postJson(`/runs/${runId}/resume`, decision)
}

export function streamRun(runId: string, onEvent: (event: RunEvent) => void): void {
  const source = new EventSource(`/runs/${runId}/stream`)
  source.onmessage = (message) => {
    const event: RunEvent = JSON.parse(message.data)
    // Every event except "step" ends the stream. Without close() the browser would reconnect by itself.
    if (event.type !== 'step') source.close()
    onEvent(event)
  }
  source.onerror = () => {
    source.close()
    onEvent({ type: 'error', message: 'The connection to the server was lost' })
  }
}
