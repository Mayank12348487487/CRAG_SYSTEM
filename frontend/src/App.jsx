import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import { useAuthStore } from './store'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'

function ProtectedRoute({ children }) {
  const token = useAuthStore((s) => s.token)
  return token ? children : <Navigate to="/login" replace />
}

export default function App() {
  return (
    <BrowserRouter>
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            background: 'rgba(18, 20, 26, 0.96)',
            color: '#f3efe6',
            border: '1px solid rgba(224, 122, 60, 0.35)',
            backdropFilter: 'blur(18px)',
            fontFamily: 'Plus Jakarta Sans, sans-serif',
            fontSize: '13px',
            boxShadow: '0 14px 34px rgba(0, 0, 0, 0.6)',
          },
          success: { iconTheme: { primary: '#2dd4bf', secondary: '#0b0c0f' } },
          error: { iconTheme: { primary: '#e76f51', secondary: '#0b0c0f' } },
        }}
      />
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
