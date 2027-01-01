// Turns the agent's messages into the rows of the timeline.
import type { AgentMessage, DiscoveryPack, ToolCall, UseCase } from './api.ts'

export type StepKind = 'request' | 'search' | 'read' | 'source' | 'profile' | 'note' | 'review'

// "time" is the time since the run started, empty for a run loaded from the server.
// A "source" row is one search result: "source" is its number and "link" its address.
export type Step = { kind: StepKind; label: string; text: string; time: string; link?: string; source?: number }

type SearchResult = { title: string; link: string }

export function formatToolCall(toolCall: ToolCall): string {
  return `${toolCall.name}(${JSON.stringify(toolCall.args)})`
}

// A tool answers with JSON: a search with a list of results, an opened page with one object.
// Anything else, such as a page that could not be read, is plain text.
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function describeMessage(message: AgentMessage): Omit<Step, 'time'>[] {
  if (message.role === 'human') return [{ kind: 'request', label: 'Request', text: message.text }]
  if (message.role === 'ai') {
    if (message.tool_calls.length === 0) return [{ kind: 'profile', label: 'Profile', text: 'Wrote the profile' }]
    return message.tool_calls.map((call) => {
      if (typeof call.args.link === 'string') return { kind: 'read', label: 'Read page', text: addressOf(call.args.link), link: call.args.link }
      const query = typeof call.args.query === 'string' ? call.args.query : formatToolCall(call)
      return { kind: 'search', label: 'Search', text: query }
    })
  }
  const answer = parseJson(message.text)
  if (!Array.isArray(answer)) {
    // The text of an opened page is not shown: its row is the "Read page" row of the call.
    return answer && typeof answer === 'object' ? [] : [{ kind: 'note', label: 'Tool result', text: message.text }]
  }
  // A page without a title comes back with its address as the title: the host name reads better.
  return (answer as SearchResult[]).map((result) => {
    const title = /^https?:\/\//.test(result.title) ? hostOf(result.link) : result.title
    return { kind: 'source', label: 'Result', text: title, link: result.link }
  })
}

// "earlier" holds the rows already shown, so source numbers continue and a page found twice is listed once.
export function stepsFromMessages(messages: AgentMessage[], earlier: Step[] = [], time = ''): Step[] {
  const links = new Set(earlier.filter((step) => step.kind === 'source').map((step) => step.link))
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

// The steps after the research add no message, so their rows are built from their results.
// Each of the three functions returns no row when its result is not there yet.
export function proposalSteps(useCases: number, time = ''): Step[] {
  const text = `Proposed ${useCases} use case${useCases === 1 ? '' : 's'}`
  return useCases ? [{ kind: 'profile', label: 'Use cases', text, time }] : []
}

export function reviewSteps(kept: number, proposed: number, time = ''): Step[] {
  return kept ? [{ kind: 'review', label: 'Your review', text: `Kept ${kept} of ${proposed} use cases`, time }] : []
}

export function packSteps(written: boolean, time = ''): Step[] {
  return written ? [{ kind: 'profile', label: 'Discovery pack', text: 'Wrote the discovery pack', time }] : []
}

// Links are compared without a trailing slash, as the backend does.
function bare(link: string): string {
  return link.replace(/\/$/, '')
}

// The title of a page the research found, by its link.
export function pageTitle(steps: Step[], link: string): string {
  return steps.find((step) => step.kind === 'source' && bare(step.link ?? '') === bare(link))?.text ?? hostOf(link)
}

// Tells whether a page is used: the profile (in a Markdown link), a use case or the pack links to it.
export function usedPages(profile: string, useCases: UseCase[], pack: DiscoveryPack | null): (link: string) => boolean {
  const inProfile = [...profile.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map((match) => match[1])
  const inUseCases = useCases.flatMap((useCase) => useCase.sources)
  const inPack = pack?.use_cases.map((block) => block.source) ?? []
  const used = new Set([...inProfile, ...inUseCases, ...inPack].map(bare))
  return (link) => used.has(bare(link))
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
