// Turns the agent's messages into the rows of the timeline.
import type { AgentMessage, Decision, ToolCall } from './api.ts'

export type StepKind = 'request' | 'search' | 'source' | 'profile' | 'note' | 'review'

// "time" is the time since the run started, empty for a run loaded from the server.
// A "source" row is one search result: "source" is its number and "link" its address.
export type Step = { kind: StepKind; label: string; text: string; time: string; link?: string; source?: number }

type SearchResult = { title: string; link: string }

export function formatToolCall(toolCall: ToolCall): string {
  return `${toolCall.name}(${JSON.stringify(toolCall.args)})`
}

export function describeDecision(decision: Decision): string {
  if (decision.action === 'approve') return 'Approved by you'
  if (decision.action === 'edit') return `Changed by you to ${JSON.stringify(decision.args)}`
  return decision.reason ? `Rejected by you: ${decision.reason}` : 'Rejected by you'
}

// The search tool answers with a JSON list of results. Anything else, such as a rejection, is plain text.
function parseResults(text: string): SearchResult[] | null {
  try {
    const value: unknown = JSON.parse(text)
    return Array.isArray(value) ? (value as SearchResult[]) : null
  } catch {
    return null
  }
}

function describeMessage(message: AgentMessage): Omit<Step, 'time'>[] {
  if (message.role === 'human') return [{ kind: 'request', label: 'Request', text: message.text }]
  if (message.role === 'note') return [{ kind: 'note', label: 'Note to the agent', text: message.text }]
  if (message.role === 'ai') {
    if (message.tool_calls.length === 0) return [{ kind: 'profile', label: 'Profile', text: 'Wrote the profile' }]
    return message.tool_calls.map((call) => {
      const query = typeof call.args.query === 'string' ? call.args.query : formatToolCall(call)
      return { kind: 'search', label: 'Search', text: query }
    })
  }
  const results = parseResults(message.text)
  if (!results) return [{ kind: 'note', label: 'Tool result', text: message.text }]
  // A page without a title comes back with its address as the title: the host name reads better.
  return results.map((result) => {
    const title = /^https?:\/\//.test(result.title) ? hostOf(result.link) : result.title
    return { kind: 'source', label: 'Result', text: title, link: result.link }
  })
}

// "earlier" holds the rows already shown, so source numbers continue and a page found twice is listed once.
export function stepsFromMessages(messages: AgentMessage[], earlier: Step[] = [], time = ''): Step[] {
  const links = new Set(earlier.map((step) => step.link))
  const steps: Step[] = []
  for (const step of messages.flatMap(describeMessage)) {
    if (step.kind === 'source') {
      if (links.has(step.link)) continue
      links.add(step.link)
      const shown = [...earlier, ...steps].filter((one) => one.kind === 'source').length
      steps.push({ ...step, time, source: shown + 1 })
    } else {
      steps.push({ ...step, time })
    }
  }
  return steps
}

// The proposal step adds no message, so its row is built from the number of use cases. No row when there are none.
export function proposalSteps(useCases: number, time = ''): Step[] {
  const text = `Proposed ${useCases} use case${useCases === 1 ? '' : 's'}`
  return useCases ? [{ kind: 'profile', label: 'Use cases', text, time }] : []
}

export function hostOf(link: string): string {
  try {
    return new URL(link).host.replace(/^www\./, '')
  } catch {
    return link
  }
}

// The host and the path: two pages of one site often share a title, and this tells them apart.
export function addressOf(link: string): string {
  try {
    const url = new URL(link)
    return decodeURI(hostOf(link) + url.pathname.replace(/\/$/, ''))
  } catch {
    return link
  }
}
