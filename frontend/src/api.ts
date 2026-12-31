export type ToolCall = { name: string; args: Record<string, unknown>; id: string }

export type AgentMessage = { role: 'ai' | 'tool' | 'note'; text: string; tool_calls: ToolCall[] }

export type RunEvent =
  | { type: 'step'; node: string; messages: AgentMessage[] }
  | { type: 'interrupt'; tool_call: ToolCall }
  | { type: 'done' }
  | { type: 'error'; message: string }

export async function startRun(message: string): Promise<string> {
  const response = await fetch('/runs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
  })
  if (!response.ok) throw new Error(`The server answered ${response.status}`)
  return (await response.json()).run_id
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
