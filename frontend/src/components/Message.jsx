/**
 * Message component — renders a single chat message bubble.
 * Handles both user and bot messages with different styling.
 */

function Message({ role, content, timestamp }) {
  const isUser = role === 'user'
  const timeStr = timestamp
    ? new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : ''

  return (
    <div className={`message ${isUser ? 'user' : 'bot'}`}>
      <div className="message-avatar">
        {isUser ? '👤' : '🤖'}
      </div>
      <div>
        <div className="message-content">
          {content.split('\n').map((line, i) => (
            <span key={i}>
              {line}
              {i < content.split('\n').length - 1 && <br />}
            </span>
          ))}
        </div>
        {timeStr && <div className="message-time">{timeStr}</div>}
      </div>
    </div>
  )
}

export default Message
