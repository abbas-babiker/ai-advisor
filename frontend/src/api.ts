export type ToolCall = { name: string; args: Record<string, unknown>; id: string }

// "human" is one of the user's own questions. It only appears when a stored conversation is loaded.
export type AgentMessage = { role: 'human' | 'ai' | 'tool' | 'note'; text: string; tool_calls: ToolCall[] }

export type ConversationSummary = { conversation_id: string; title: string; created_at: string }

// A stored conversation. "finished" is false while it is paused, and when it stopped half-way.
export type StoredConversation = { messages: AgentMessage[]; pending_tool_call: ToolCall | null; finished: boolean }

export type StreamEvent =
  | { type: 'step'; node: string; messages: AgentMessage[] }
  | { type: 'interrupt'; tool_call: ToolCall }
  | { type: 'done' }
  | { type: 'error'; message: string }

export type Decision =
  | { action: 'approve' }
  | { action: 'edit'; args: Record<string, unknown> }
  | { action: 'reject'; reason: string }

async function postJson(path: string, body: unknown): Promise<{ conversation_id: string }> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`The server answered ${response.status}`)
  return response.json()
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path)
  if (!response.ok) throw new Error(`The server answered ${response.status}`)
  return response.json()
}

export function listConversations(): Promise<ConversationSummary[]> {
  return getJson('/conversations')
}

export function fetchConversation(conversationId: string): Promise<StoredConversation> {
  return getJson(`/conversations/${conversationId}`)
}

export async function startConversation(message: string): Promise<string> {
  return (await postJson('/conversations', { message })).conversation_id
}

// Adds a follow-up question to an existing conversation, so the agent keeps the earlier messages.
export async function sendMessage(conversationId: string, message: string): Promise<void> {
  await postJson(`/conversations/${conversationId}/messages`, { message })
}

// After this call the conversation is ready to continue: open the stream again to see the rest.
export async function resumeConversation(conversationId: string, decision: Decision): Promise<void> {
  await postJson(`/conversations/${conversationId}/resume`, decision)
}

export function streamConversation(conversationId: string, onEvent: (event: StreamEvent) => void): void {
  const source = new EventSource(`/conversations/${conversationId}/stream`)
  source.onmessage = (message) => {
    const event: StreamEvent = JSON.parse(message.data)
    // Every event except "step" ends the stream. Without close() the browser would reconnect by itself.
    if (event.type !== 'step') source.close()
    onEvent(event)
  }
  source.onerror = () => {
    source.close()
    onEvent({ type: 'error', message: 'The connection to the server was lost' })
  }
}
