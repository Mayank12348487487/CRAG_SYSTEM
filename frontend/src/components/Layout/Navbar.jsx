import { useNavigate } from 'react-router-dom'
import { toast } from 'react-hot-toast'
import { LogOut } from 'lucide-react'
import { useAuthStore } from '../../store'
import './Navbar.css'

export default function Navbar() {
  const { user, logout } = useAuthStore()
  const navigate = useNavigate()

  const handleLogout = () => {
    logout()
    toast.success('Signed out')
    navigate('/login')
  }

  return (
    <nav className="navbar glass-strong" id="main-navbar">
      <div className="nav-logo">
        <div className="nav-logo-icon">
          <svg viewBox="0 0 32 32" fill="none">
            <polygon points="16,2 28,9 28,23 16,30 4,23 4,9" stroke="url(#studioCopper)" strokeWidth="1.6" fill="rgba(224,122,60,0.08)" />
            <polygon points="16,8 22,12 22,20 16,24 10,20 10,12" stroke="#2dd4bf" strokeWidth="1.3" fill="rgba(45,212,191,0.08)" />
            <circle cx="16" cy="16" r="2.5" fill="#f4a261" />
            <defs>
              <linearGradient id="studioCopper" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#e07a3c" />
                <stop offset="100%" stopColor="#f4a261" />
              </linearGradient>
            </defs>
          </svg>
        </div>
        <div className="nav-brand-copy">
          <span className="nav-logo-text">CRAG Studio</span>
          <span className="nav-logo-badge">3D LAB</span>
        </div>
      </div>

      <div className="nav-center">
        <span className="nav-page-title">Retrieval &amp; Reasoning Graph</span>
        <span className="nav-status">
          <span className="status-dot" />
          ONLINE
        </span>
      </div>

      <div className="nav-right">
        <div className="nav-user">
          <div className="nav-avatar">
            {user?.username?.[0]?.toUpperCase() || 'U'}
          </div>
          <div className="nav-user-info">
            <span className="nav-username">{user?.username}</span>
            <span className="nav-email">{user?.email}</span>
          </div>
        </div>
        <button id="btn-logout" className="btn btn-ghost logout-btn" onClick={handleLogout}>
          <LogOut size={15} />
          Logout
        </button>
      </div>
    </nav>
  )
}
