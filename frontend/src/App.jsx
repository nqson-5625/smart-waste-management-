import { useState, useEffect } from 'react'
import { Routes, Route, NavLink, Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, auth } from './api'
import Login from './pages/Login'
import Bins from './pages/Bins'
import BinDetail from './pages/BinDetail'
import Stats from './pages/Stats'
import Users from './pages/Users'
import RoutesPage from './pages/Routes'
import Collections from './pages/Collections'
import AlertBell from './components/AlertBell'

// Mobile PWA Pages
import MobileLayout from './mobile/MobileLayout'
import SplashScreen from './mobile/SplashScreen'
import OnboardingScreen from './mobile/OnboardingScreen'
import MobileLogin from './mobile/MobileLogin'
import MobileHome from './mobile/MobileHome'
import MobileMap from './mobile/MobileMap'
import MobileBinDetail from './mobile/MobileBinDetail'

function Crumb() {
  const { pathname } = useLocation()
  if (pathname.startsWith('/bins/')) return <nav className="crumb">Trang chủ / <Link to="/bins">Xem lượng rác</Link> / <b>Chi tiết thùng</b></nav>
  const titles = {
    '/stats': 'Xem thống kê',
    '/routes': 'Tuyến thu gom',
    '/collections': 'Lịch sử thu gom',
    '/users': 'Quản lý người dùng',
  }
  return <nav className="crumb">Trang chủ / <b>{titles[pathname] || 'Xem lượng rác'}</b></nav>
}

function ChangePasswordModal({ onClose }) {
  const [f, setF] = useState({ current_password: '', new_password: '' })
  const [msg, setMsg] = useState('')
  const set = k => e => setF({ ...f, [k]: e.target.value })
  const change = useMutation({
    mutationFn: () => api('POST', '/auth/change-password', f),
    onSuccess: () => {
      setMsg('Đổi mật khẩu thành công!')
      setTimeout(onClose, 1200)
    },
  })
  return (
    <div className="overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <h3>Đổi mật khẩu</h3>
        <label>Mật khẩu hiện tại
          <input type="password" required value={f.current_password} onChange={set('current_password')} placeholder="Nhập mật khẩu hiện tại" />
        </label>
        <label>Mật khẩu mới (tối thiểu 8 ký tự)
          <input type="password" required minLength={8} value={f.new_password} onChange={set('new_password')} placeholder="Nhập mật khẩu mới" />
        </label>
        {msg && <p className="hint" style={{ color: '#2e7d32', textAlign: 'center' }}>{msg}</p>}
        {change.error && <p className="err">{change.error.message}</p>}
        <div className="actions">
          <button className="btn red" onClick={onClose}>HỦY</button>
          <button className="btn blue" disabled={change.isPending || !f.current_password || f.new_password.length < 8} onClick={() => change.mutate()}>XÁC NHẬN</button>
        </div>
      </div>
    </div>
  )
}

function Layout() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const [showPwd, setShowPwd] = useState(false)
  const token = auth.token

  // Khôi phục phiên và lấy roles mới nhất từ server - Đặt hook trước các lệnh return
  const { data: me } = useQuery({
    queryKey: ['me', token],
    queryFn: () => api('GET', '/auth/me'),
    staleTime: 60000,
    enabled: !!token,
  })

  useEffect(() => {
    if (me && token && auth.token === token) {
      auth.set(token, me)
    }
  }, [me, token])

  if (!token) return <Navigate to="/login" replace />

  // Web chỉ dành cho Admin: Chặn collector trên web để không bị lỗi 403 ở biểu đồ
  if (!auth.isAdmin) {
    if (auth.isCollector) return <Navigate to="/m/home" replace />
    return <Navigate to="/login" replace />
  }

  const logout = () => { auth.clear(); qc.clear(); nav('/login') }
  const user = me || auth.user
  const roleName = 'Quản trị viên'

  return (
    <div className="shell">
      <aside className="side">
        <h1>PHẦN MỀM QUẢN LÝ RÁC THẢI</h1>
        <p className="grp">ĐỔ RÁC</p>
        <NavLink to="/bins">Xem lượng rác</NavLink>
        <NavLink to="/routes">Tuyến thu gom</NavLink>
        <NavLink to="/collections">Lịch sử thu gom</NavLink>
        <p className="grp">THỐNG KÊ</p>
        <NavLink to="/stats">Xem thống kê</NavLink>
        <p className="grp">HỆ THỐNG</p>
        <NavLink to="/users">Quản lý người dùng</NavLink>
      </aside>
      <div className="main">
        <header className="top">
          <Crumb />
          <div className="top-r">
            <AlertBell />
            <span>{user?.display_name} <small style={{ color: '#6b7280', fontSize: '12px' }}>({roleName})</small></span>
            <button className="link" onClick={() => setShowPwd(true)}>Đổi mật khẩu</button>
            <button className="link" onClick={logout}>Đăng xuất</button>
          </div>
        </header>
        <main className="content"><Outlet /></main>
      </div>
      {showPwd && <ChangePasswordModal onClose={() => setShowPwd(false)} />}
    </div>
  )
}

export default function App() {
  return (
    <Routes>
      {/* Các tuyến đường Mobile PWA */}
      <Route path="/m" element={<MobileLayout />}>
        {/* Mở app: đã đăng nhập thì vào thẳng trang chủ, chưa thì qua màn chào */}
        <Route index element={<Navigate to={auth.token ? '/m/home' : '/m/splash'} replace />} />
        <Route path="splash" element={<SplashScreen />} />
        <Route path="onboarding" element={<OnboardingScreen />} />
        <Route path="login" element={<MobileLogin />} />
        <Route path="home" element={<MobileHome />} />
        <Route path="map" element={<MobileMap />} />
        <Route path="bins/:id" element={<MobileBinDetail />} />
      </Route>

      {/* Tuyến đường Web Desktop */}
      <Route path="/login" element={<Login />} />
      <Route element={<Layout />}>
        <Route path="/" element={<Navigate to="/bins" replace />} />
        <Route path="/bins" element={<Bins />} />
        <Route path="/bins/:id" element={<BinDetail />} />
        <Route path="/routes" element={<RoutesPage />} />
        <Route path="/collections" element={<Collections />} />
        <Route path="/stats" element={<Stats />} />
        <Route path="/users" element={<Users />} />
      </Route>

      {/* Đường dẫn không tồn tại -> quay về /bins (D1) */}
      <Route path="*" element={<Navigate to="/bins" replace />} />
    </Routes>
  )
}
