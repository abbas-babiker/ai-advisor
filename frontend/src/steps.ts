// The wording of the "Agent steps" timeline.
import type { AgentMessage, Decision, ToolCall } from './api.ts'

export type Step = { node: string; detail: string }

// Which part of the system produced a message of each role.
const NODE_OF_ROLE = { human: 'user', ai: 'llm', tool: 'tools', note: 'llm' }

export function formatToolCall(toolCall: ToolCall): string {
  return `${toolCall.name}(${JSON.stringify(toolCall.args)})`
}

export function describeMessage(message: AgentMessage): string {
  if (message.role === 'human') return 'asked a question'
  if (message.role === 'note') return 'told the LLM that the tool call was edited'
  if (message.role === 'tool') return `returned: ${message.text}`
  if (message.tool_calls.length > 0) return `asked for ${message.tool_calls.map(formatToolCall).join(', ')}`
  return 'answered'
}

export function describeDecision(decision: Decision): string {
  if (decision.action === 'approve') return 'approved by you'
  if (decision.action === 'edit') return `changed by you to ${JSON.stringify(decision.args)}`
  return decision.reason ? `rejected by you: ${decision.reason}` : 'rejected by you'
}

// Rebuilds the timeline of a stored conversation. Your past approve and reject clicks are not stored,
// so those lines are missing from a rebuilt timeline.
export function stepsFromMessages(messages: AgentMessage[]): Step[] {
  return messages.map((message) => ({ node: NODE_OF_ROLE[message.role], detail: describeMessage(message) }))
}
