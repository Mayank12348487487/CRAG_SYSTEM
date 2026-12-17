import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'react-hot-toast'
import { ArrowRight, BrainCircuit, Database, FileText, Layers, Move3d, Sparkles } from 'lucide-react'
import { useAuthStore } from '../store'
import NeuralCore3D from '../components/Three/NeuralCore3D'
import api from '../api'
import './Login.css'

export default function Login() {
  const [mode, setMode] = useState('login') // 'login' | 'register'
  const [form, setForm] = useState({ username: '', email: '', password: '' })
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()
  const login = useAuthStore((s) => s.login)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const endpoint = mode === 'login' ? '/auth/login' : '/auth/register'
      const payload =
        mode === 'login'
          ? { email: form.email, password: form.password }
          : { username: form.username, email: form.email, password: form.password }

      const { data } = await api.post(endpoint, payload)
      login(data.access_token, data.user)
      toast.success(`Signed in as ${data.user.username}`)
      navigate('/')
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Authentication failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-studio">
      <div className="studio-grid" />
      <div className="studio-vignette" />

      <div className="login-shell">
        {/* Left: Interactive 3D Model Showcase */}
        <section className="login-showcase fade-in">
          <div className="showcase-badge">
            <span className="badge-dot" />
            <span>CRAG WORKBENCH // V2.0</span>
          </div>

          <div className="showcase-canvas-wrap">
            <NeuralCore3D />
            <div className="showcase-drag-hint">
              <Move3d size={14} />
              <span>Drag to orbit 3D core</span>
            </div>
          </div>

          <div className="showcase-copy">
            <h1 className="showcase-heading">
              Corrective Retrieval,
              <span> Engineered with Depth.</span>
            </h1>
            <p className="showcase-sub">
              Isolated multi-PDF indexing, live relevance grading, web fallback, and persistent SQLite memory in one spatial workspace.
            </p>
            <div className="feature-pills">
              <span className="pill"><FileText size={13} /> Scoped PDFs</span>
              <span className="pill"><Layers size={13} /> LangGraph Pipeline</span>
              <span className="pill"><BrainCircuit size={13} /> Dual Memory</span>
              <span className="pill"><Database size={13} /> SQLite + Vector</span>
            </div>
          </div>
        </section>

        {/* Right: Tactile Auth Console */}
        <section className="login-panel fade-in">
          <div className="login-card glass-strong">
            <div className="card-header">
              <div className="card-eyebrow">
                <Sparkles size={13} />
                <span>OPERATOR ACCESS</span>
              </div>
              <h2 className="card-title">
                {mode === 'login' ? 'Sign in to Studio' : 'Create Studio Account'}
              </h2>
            </div>

            <div className="login-tabs">
              <button
                id="tab-login"
                type="button"
                className={`tab-btn ${mode === 'login' ? 'active' : ''}`}
                onClick={() => setMode('login')}
              >
                Sign In
              </button>
              <button
                id="tab-register"
                type="button"
                className={`tab-btn ${mode === 'register' ? 'active' : ''}`}
                onClick={() => setMode('register')}
              >
                Register
              </button>
            </div>

            <form className="login-form" onSubmit={handleSubmit} id="auth-form">
              {mode === 'register' && (
                <div className="field-group slide-in">
                  <label className="field-label" htmlFor="field-username">Username</label>
                  <input
                    id="field-username"
                    className="input"
                    type="text"
                    placeholder="mayank_joshi"
                    value={form.username}
                    onChange={(e) => setForm({ ...form, username: e.target.value })}
                    required
                  />
                </div>
              )}

              <div className="field-group">
                <label className="field-label" htmlFor="field-email">Email Address</label>
                <input
                  id="field-email"
                  className="input"
                  type="email"
                  placeholder="you@domain.com"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  required
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="field-password">Password</label>
                <input
                  id="field-password"
                  className="input"
                  type="password"
                  placeholder="••••••••"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  required
                  minLength={6}
                />
              </div>

              <button
                id="btn-submit"
                type="submit"
                className="btn btn-primary login-submit"
                disabled={loading}
              >
                {loading ? (
                  <>
                    <span className="spinner" />
                    {mode === 'login' ? 'Authenticating...' : 'Provisioning...'}
                  </>
                ) : (
                  <>
                    <span>{mode === 'login' ? 'Enter Workspace' : 'Create Account'}</span>
                    <ArrowRight size={16} />
                  </>
                )}
              </button>
            </form>

            <p className="login-switch">
              {mode === 'login' ? "Need an account? " : 'Already registered? '}
              <button
                type="button"
                className="link-btn"
                onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
              >
                {mode === 'login' ? 'Register now' : 'Sign in'}
              </button>
            </p>
          </div>
        </section>
      </div>
    </div>
  )
}
