import type { AgentMessage } from './api.ts'
import type { Step } from './steps.ts'

export type ChatMessage = { role: 'user' | 'ai' | 'note'; text: string }

// Tool results stay out of the conversation panel: the timeline shows them.
export function toChatMessages(messages: AgentMessage[]): ChatMessage[] {
  const spoken = messages.filter((message) => message.role !== 'tool' && message.text)
  return spoken.map(({ role, text }) => ({ role: role === 'human' ? 'user' : role, text }) as ChatMessage)
}

type Props = { messages: ChatMessage[]; steps: Step[] }

export default function Panels({ messages, steps }: Props) {
  return (
    <div className="columns">
      <section>
        <h2>Conversation</h2>
        {messages.map((message, index) => (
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
  )
}
