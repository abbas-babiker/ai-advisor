export type ToolCall = { name: string; args: Record<string, unknown>; id: string }

// "human" is the research request that the backend builds from the form.
export type AgentMessage = { role: 'human' | 'ai' | 'tool'; text: string; tool_calls: ToolCall[] }

export type ResearchRequest = { organization: string; sector: string; notes: string; language: 'English' | 'Arabic' }

// One proposed AI use case. The scores go from 1 to 5. "sources" holds links the research found.
export type UseCase = {
  id: string
  title: string
  problem: string
  approach: 'predictive' | 'generative' | 'agentic'
  data_needed: string
  value_score: number
  value_reason: string
  feasibility_score: number
  feasibility_reason: string
  sources: string[]
}

export type Review = { selected_ids: string[]; use_case_notes: Record<string, string>; review_notes: string }

// One use case in the discovery pack: a hypothesis with the page it rests on ("" when none was found),
// three questions, three data items and one metric.
export type PackBlock = {
  use_case_id: string
  hypothesis: string
  source: string
  questions: { stakeholder: string; question: string }[]
  data_items: string[]
  metric: string
}

// The discovery pack. It covers three of the kept use cases at most, one block each, and names the other
// kept ones as parked. A use case is named by its id.
export type DiscoveryPack = {
  agenda: { minutes: number; topic: string; goal: string }[]
  use_cases: PackBlock[]
  parked_ids: string[]
  proof_of_value_plan: { use_case_id: string; reason: string; scope: string; duration: string; risks: string[] }
}

// "ready": the discovery pack is written. "waiting": paused for the review.
// "unfinished": still running, or it stopped before the pack. "use_cases" is how many were proposed.
export type ConversationSummary = {
  conversation_id: string
  title: string
  created_at: string
  sector: string
  status: 'ready' | 'waiting' | 'unfinished'
  searches: number
  use_cases: number
}

// A stored conversation. "finished" is false while it is paused, and when it stopped half-way.
export type StoredConversation = {
  organization: string
  sector: string
  profile: string
  use_cases: UseCase[]
  // The review as it was sent: empty until the consultant confirms it.
  selected_ids: string[]
  use_case_notes: Record<string, string>
  review_notes: string
  discovery_pack: DiscoveryPack | null
  messages: AgentMessage[]
  // True while the run is paused for the consultant's review of the use cases.
  waiting_for_review: boolean
  finished: boolean
}

// Each result comes with one step: the profile with the step that ends the research, then the use cases,
// and after the review the discovery pack. "interrupt" means the run waits for the review.
export type StreamEvent =
  | { type: 'step'; node: string; messages: AgentMessage[]; profile: string; use_cases: UseCase[]; discovery_pack: DiscoveryPack | null }
  | { type: 'interrupt' }
  | { type: 'done' }
  | { type: 'error'; message: string }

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

export async function deleteConversation(conversationId: string): Promise<void> {
  const response = await fetch(`/conversations/${conversationId}`, { method: 'DELETE' })
  if (!response.ok) throw new Error(`The server answered ${response.status}`)
}

export async function startConversation(request: ResearchRequest): Promise<string> {
  return (await postJson('/conversations', request)).conversation_id
}

// After this call the run is ready to continue: open the stream again to see the rest.
export async function resumeConversation(conversationId: string, review: Review): Promise<void> {
  await postJson(`/conversations/${conversationId}/resume`, review)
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
