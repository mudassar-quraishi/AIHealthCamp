/**
 * ChatBox — main chat interface component.
 * Manages message display, input, typing indicator, and auto-scroll.
 */

import { useState, useRef, useEffect } from 'react'
import Message from './Message.jsx'

function ChatBox({ messages, onSendMessage, isLoading, disabled }) {
  const [input, setInput] = useState('')
  const messagesEndRef = useRef(null)
  const inputRef = useRef(null)

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isLoading])

  // Focus input when not disabled
  useEffect(() => {
    if (!disabled && !isLoading) {
      inputRef.current?.focus()
    }
  }, [disabled, isLoading])

  const handleSend = () => {
    const trimmed = input.trim()
    if (!trimmed || isLoading || disabled) return
    onSendMessage(trimmed)
    setInput('')
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  return (
    <div className="chat-container">
      <div className="messages-area">
        {messages.map((msg, index) => (
          <Message
            key={index}
            role={msg.role}
            content={msg.content}
            timestamp={msg.timestamp}
          />
        ))}

        {/* Typing indicator */}
        {isLoading && (
          <div className="typing-indicator">
            <div className="message-avatar">🤖</div>
            <div className="typing-dots">
              <span></span>
              <span></span>
              <span></span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      <div className="input-area">
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={disabled ? 'Registration complete' : 'Type your message...'}
          disabled={isLoading || disabled}
          id="chat-input"
        />
        <button
          className="send-btn"
          onClick={handleSend}
          disabled={!input.trim() || isLoading || disabled}
          id="send-button"
          aria-label="Send message"
        >
          ➤
        </button>
      </div>
    </div>
  )
}

export default ChatBox
