import { Outlet, Link, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { Smartphone, Truck, Trash2, Monitor } from 'lucide-react'
import { auth } from '../api'
import './mobile.css'

// '/m' là cửa vào của app (start_url), tự chuyển tiếp ở App.jsx nên không chặn
const PUBLIC_MOBILE_PATHS = new Set(['/m', '/m/', '/m/splash', '/m/onboarding', '/m/login'])

export default function MobileLayout() {
  const nav = useNavigate()
  const loc = useLocation()
  const mode = new URLSearchParams(loc.search).get('mode')

  // Chặn truy cập các trang mobile nội bộ khi chưa đăng nhập (C1)
  if (!auth.token && !PUBLIC_MOBILE_PATHS.has(loc.pathname)) {
    return <Navigate to="/m/login" replace />
  }

  const isActive = (path, expectedMode) => {
    if (loc.pathname !== path) return false
    if (expectedMode) return mode === expectedMode
    return true
  }

  return (
    <div className="mobile-app-root">
      {/* Thanh công cụ hỗ trợ thử nghiệm trên Desktop (tự ẩn trên màn hình điện thoại) */}
      <header className="mobile-dev-bar">
        <div className="mobile-dev-top">
          <span className="mobile-dev-brand">
            <Smartphone size={14} />
            MOBILE (NGƯỜI THU GOM)
          </span>
          <button type="button" className="mobile-dev-web-btn" onClick={() => nav('/bins')}>
            <Monitor size={13} />
            Web Desktop
          </button>
        </div>
        <nav className="mobile-dev-nav">
          <Link to="/m/splash" className={isActive('/m/splash') ? 'on' : ''}>Splash</Link>
          <Link to="/m/onboarding" className={isActive('/m/onboarding') ? 'on' : ''}>Tour</Link>
          <Link to="/m/login" className={isActive('/m/login') ? 'on' : ''}>Login</Link>
          <Link to="/m/home" className={isActive('/m/home') ? 'on' : ''}>Home</Link>
          <Link to="/m/map?mode=truck" className={isActive('/m/map', 'truck') ? 'on' : ''}>
            <Truck size={12} /> Xe thu gom
          </Link>
          <Link to="/m/map?mode=bins" className={isActive('/m/map', 'bins') ? 'on' : ''}>
            <Trash2 size={12} /> Thùng rác
          </Link>
        </nav>
      </header>

      {/* Khung điện thoại thông minh (Phone Device Shell) */}
      <main className="mobile-device-frame">
        <Outlet />
      </main>
    </div>
  )
}
