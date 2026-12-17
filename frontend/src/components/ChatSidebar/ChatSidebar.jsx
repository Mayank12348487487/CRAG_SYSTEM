import { useState, useEffect, useRef } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { toast } from 'react-hot-toast'
import { Brain, ChevronLeft, ChevronRight, Cpu, FileText, Send, Trash2 } from 'lucide-react'
import { useChatStore, useAuthStore } from '../../store'
import api from '../../api'
import './ChatSidebar.css'

export default function ChatSidebar() {
  const {
    isSidebarOpen, toggleSidebar,
    messages, setMessages, addMessage,
    documents, selectedPdf, setSelectedPdf,
    isLoading, setLoading,
    addStep, clearSteps,
    memorySummary, setMemorySummary,
  } = useChatStore()
  const user = useAuthStore((s) => s.user)

  const [input, setInput] = useState('')
  const [showMemory, setShowMemory] = useState(false)
  const messagesEndRef = useRef(null)

  useEffect(() => {
    fetchMessages()
    fetchMemory()
  }, [])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const fetchMessages = async () => {
    try {
      const { data } = await api.get('/chat/history')
      setMessages(data)
    } catch (err) {
      console.error('Failed to load messages', err)
    }
  }

  const fetchMemory = async () => {
    try {
      const { data } = await api.get('/chat/memory')
      setMemorySummary(data.summary)
    } catch {}
  }

  const sendMessage = async () => {
    if (!input.trim() || isLoading) return

    const question = input.trim()
    setInput('')
    setLoading(true)
    clearSteps()

    addMessage({ role: 'user', content: question, id: Date.now(), created_at: new Date() })

    try {
      const baseUrl = import.meta.env.VITE_API_URL || ''
      const response = await fetch(`${baseUrl}/api/chat/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localStorage.getItem('token')}`,
        },
        body: JSON.stringify({
          question,
          selected_pdf: selectedPdf || null,
          session_id: 'default',
        }),
      })

      if (!response.ok || !response.body) {
        throw new Error(`HTTP ${response.status}`)
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let assistantMsg = ''
      let sseBuffer = ''

      const assistantId = Date.now() + 1
      addMessage({ role: 'assistant', content: '...', id: assistantId, created_at: new Date() })

      const updateAssistant = (content, sources) => {
        useChatStore.setState((s) => ({
          messages: s.messages.map((m) =>
            m.id === assistantId
              ? { ...m, content, ...(sources !== undefined ? { sources } : {}) }
              : m,
          ),
        }))
      }

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        sseBuffer += decoder.decode(value, { stream: true })
        const lines = sseBuffer.split('\n')
        sseBuffer = lines.pop() || ''

        for (const rawLine of lines) {
          const line = rawLine.trim()
          if (!line.startsWith('data: ')) continue
          try {
            const evt = JSON.parse(line.slice(6))

            if (evt.type === 'step') {
              addStep({ node: evt.node, log: evt.log })
            } else if (evt.type === 'token') {
              assistantMsg += evt.token
              updateAssistant(assistantMsg)
            } else if (evt.type === 'done') {
              assistantMsg = evt.answer || assistantMsg
              updateAssistant(assistantMsg, evt.sources)
            } else if (evt.type === 'error') {
              toast.error(evt.message)
              if (!assistantMsg) {
                updateAssistant(`Error: ${evt.message}`, [])
              }
            }
          } catch (_) {}
        }
      }

      await fetchMemory()
    } catch {
      toast.error('Failed to send message')
    } finally {
      setLoading(false)
    }
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  const handleClearHistory = async () => {
    try {
      await api.post('/chat/clear_history')
      setMessages([])
      toast.success('Chat history cleared')
    } catch {
      toast.error('Failed to clear history')
    }
  }

  return (
    <>
      <button
        id="sidebar-toggle"
        className={`sidebar-toggle-btn ${isSidebarOpen ? 'open' : ''}`}
        onClick={toggleSidebar}
        title={isSidebarOpen ? 'Collapse chat' : 'Open chat'}
      >
        {isSidebarOpen ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
      </button>

      <aside className={`chat-sidebar glass-strong ${isSidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-header">
          <div className="sidebar-title-row">
            <div className="sidebar-title-group">
              <span className="sidebar-title-icon">
                <Cpu size={15} />
              </span>
              <h2 className="sidebar-title">Query Console</h2>
            </div>
            <div className="sidebar-actions">
              <button
                className={`icon-btn ${showMemory ? 'active' : ''}`}
                onClick={() => setShowMemory(!showMemory)}
                title="View long-term memory"
              >
                <Brain size={15} />
              </button>
              <button
                className="icon-btn"
                onClick={handleClearHistory}
                title="Clear chat history"
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>

          {showMemory && (
            <div className="memory-panel slide-in">
              <div className="memory-header-row">
                <p className="memory-title">Long-Term Memory</p>
                <span className="memory-badge">SQLite</span>
              </div>
              <p className="memory-text">{memorySummary || 'No memory yet — start a conversation.'}</p>
            </div>
          )}
        </div>

        <div className="messages-area">
          {messages.length === 0 && (
            <div className="no-session">
              <div className="empty-avatar">
                {user?.username?.[0]?.toUpperCase() || 'U'}
              </div>
              <p className="empty-title">
                Ready, {user?.username || 'Operator'}
              </p>
              <p className="empty-sub">
                Upload PDFs or images on the canvas, pick a scope below if needed, and ask questions.
              </p>
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className={`message ${m.role === 'user' ? 'user-msg' : 'assistant-msg'} fade-in`}>
              <div className="msg-avatar">
                {m.role === 'user' ? (user?.username?.[0]?.toUpperCase() || 'U') : <Cpu size={14} />}
              </div>
              <div className="msg-content">
                {m.content === '...' ? (
                  <div className="typing-indicator"><span /><span /><span /></div>
                ) : (
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
                )}
                {m.sources?.length > 0 && (
                  <div className="msg-sources">
                    {m.sources.map((s, i) => (
                      <span key={i} className="source-tag">
                        <FileText size={10} />
                        {s}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
          <div ref={messagesEndRef} />
        </div>

        <div className="chat-input-area">
          {isLoading && <div className="loading-bar"><div className="loading-fill" /></div>}
          {documents.length > 0 && (
            <div className="pdf-scope-row">
              <label htmlFor="pdf-scope-select" className="pdf-scope-label">
                <FileText size={12} />
                <span>Scope</span>
              </label>
              <select
                id="pdf-scope-select"
                className="pdf-scope-select"
                value={selectedPdf}
                onChange={(e) => setSelectedPdf(e.target.value)}
                disabled={isLoading}
              >
                <option value="">All Docs ({documents.length}) — auto-detect by name</option>
                {documents.map((doc) => (
                  <option key={doc} value={doc}>{doc}</option>
                ))}
              </select>
            </div>
          )}
          <div className="chat-input-row">
            <textarea
              id="chat-input"
              className="chat-textarea"
              placeholder="Ask about an uploaded PDF or image... (Enter to send)"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isLoading}
              rows={2}
            />
            <button id="btn-send" className="send-btn" onClick={sendMessage} disabled={!input.trim() || isLoading}>
              {isLoading ? <span className="spinner" /> : <Send size={16} />}
            </button>
          </div>
        </div>
      </aside>
    </>
  )
}
