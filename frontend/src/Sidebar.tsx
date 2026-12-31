import type { ConversationSummary } from './api.ts'

type Props = {
  conversations: ConversationSummary[]
  currentConversationId: string
  disabled: boolean
  onOpen: (conversationId: string) => void
  onNew: () => void
}

export default function Sidebar({ conversations, currentConversationId, disabled, onOpen, onNew }: Props) {
  return (
    <nav aria-label="Conversations">
      <button type="button" disabled={disabled} onClick={onNew}>
        New conversation
      </button>
      <ul>
        {conversations.map((conversation) => (
          <li key={conversation.conversation_id}>
            <button
              type="button"
              className="conversation"
              aria-current={conversation.conversation_id === currentConversationId}
              disabled={disabled}
              onClick={() => onOpen(conversation.conversation_id)}
            >
              {conversation.title}
              <small>{new Date(conversation.created_at).toLocaleString()}</small>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}
