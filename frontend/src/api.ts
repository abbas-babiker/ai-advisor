export type ToolCall = { name: string; args: Record<string, unknown>; id: string }

// "human" is the research request that the backend builds from the form.
export type AgentMessage = { role: 'human' | 'ai' | 'tool' | 'note'; text: string; tool_calls: ToolCall[] }

export type ResearchRequest = { organization: string; sector: string; notes: string; language: 'English' | 'Arabic' }

// "ready": the profile is written. "waiting": paused for an approval. "unfinished": still running, or it failed.
export type ConversationSummary = {
  conversation_id: string
  title: string
  created_at: string
  sector: string
  status: 'ready' | 'waiting' | 'unfinished'
  searches: number
}

// A stored conversation. "finished" is false while it is paused, and when it stopped half-way.
export type StoredConversation = {
  organization: string
  sector: string
  profile: string
  messages: AgentMessage[]
  pending_tool_call: ToolCall | null
  finished: boolean
}

// "profile" is empty until the step that ends the research.
export type StreamEvent =
  | { type: 'step'; node: string; messages: AgentMessage[]; profile: string }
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

export async function startConversation(request: ResearchRequest): Promise<string> {
  return (await postJson('/conversations', request)).conversation_id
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
