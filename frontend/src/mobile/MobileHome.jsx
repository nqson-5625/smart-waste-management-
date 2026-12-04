import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Search, User, LogOut, AlertTriangle, X, MapPin } from 'lucide-react'
import { auth, fetchAllBins } from '../api'
import ImagePlaceholder from './ImagePlaceholder'

export default function MobileHome() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const [searchTerm, setSearchTerm] = useState('')
  const user = auth.user
  const isAdmin = auth.isAdmin

  const { data: binsData } = useQuery({
    queryKey: ['bins'],
    queryFn: () => fetchAllBins('status=active'),
    refetchInterval: 30000,
    enabled: !!auth.token,
  })
  const bins = binsData?.items || []

  const filteredBins = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    if (!q) return []
    return bins.filter(b =>
      (b.code || '').toLowerCase().includes(q) ||
      (b.name || '').toLowerCase().includes(q) ||
      (b.address || '').toLowerCase().includes(q)
    ).slice(0, 8)
  }, [bins, searchTerm])

  const handleLogout = () => {
    auth.clear()
    qc.clear()
    nav('/m/login', { replace: true })
  }

  return (
    <div className="m-home-container">
      {/* Cảnh báo nếu đang dùng tài khoản Admin trên Mobile */}
      {isAdmin && (
        <div style={{ background: '#fef2f2', borderBottom: '1px solid #fecaca', padding: '10px 16px', fontSize: '12px', color: '#991b1b', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <AlertTriangle size={16} />
            <span>Tài khoản Admin không phù hợp cho Mobile.</span>
          </div>
          <button
            onClick={handleLogout}
            style={{ background: '#dc2626', color: '#fff', border: 'none', borderRadius: 4, padding: '4px 8px', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
          >
            Đổi sang Người thu gom
          </button>
        </div>
      )}

      {/* Header cong màu xanh lá theo nguyên mẫu */}
      <div className="m-home-curved-header">
        <h1 className="m-home-app-title">Smart Garbaging</h1>

        {/* Thông tin User */}
        <div className="m-home-user-profile">
          <div className="m-home-avatar">
            <User size={30} strokeWidth={2.2} />
          </div>
          <div className="m-home-user-info">
            <div className="m-home-username">{user?.display_name || 'Người thu gom'}</div>
            {user?.phone && <div className="m-home-userphone">{user.phone}</div>}
          </div>
          <button
            className="m-home-action-btn"
            onClick={handleLogout}
            title="Đăng xuất"
            aria-label="Đăng xuất"
          >
            <LogOut size={20} />
          </button>
        </div>

        {/* Search bar: lọc thùng theo mã, tên hoặc địa chỉ (C4) */}
        <div className="m-home-search-bar">
          <input
            type="text"
            placeholder="Tìm kiếm mã thùng, tên hoặc địa chỉ…"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          {searchTerm ? (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Xóa tìm kiếm"
              style={{ background: 'none', border: 'none', padding: 0, display: 'inline-flex', cursor: 'pointer', color: '#9ca3af' }}
            >
              <X size={18} />
            </button>
          ) : (
            <Search size={18} color="#9ca3af" />
          )}
        </div>
      </div>

      {/* Kết quả tìm kiếm nhanh */}
      {searchTerm.trim() !== '' && (
        <div style={{ padding: '12px 20px 0' }}>
          <div style={{ background: '#ffffff', borderRadius: 16, border: '1px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 4px 12px rgba(0,0,0,0.05)' }}>
            {filteredBins.length === 0 ? (
              <div style={{ padding: '14px 16px', fontSize: 13, color: '#64748b', textAlign: 'center' }}>
                Không tìm thấy thùng phù hợp với "{searchTerm.trim()}".
              </div>
            ) : (
              filteredBins.map((b, idx) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => nav(`/m/bins/${b.id}`)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    background: '#fff',
                    border: 'none',
                    borderTop: idx > 0 ? '1px solid #f1f5f9' : 'none',
                    padding: '10px 14px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <MapPin size={16} color="#2e7d32" style={{ flexShrink: 0 }} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#1f2937', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {b.code} · {b.name}
                      </div>
                      <div style={{ fontSize: 12, color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {b.address}
                      </div>
                    </div>
                  </div>
                  <span style={{ fontSize: 12, fontWeight: 700, color: b.state?.fill_pct != null ? (b.state.fill_pct >= 80 ? '#d32f2f' : '#2e7d32') : '#94a3b8', flexShrink: 0 }}>
                    {b.state?.fill_pct != null ? `${Math.round(b.state.fill_pct)}%` : 'Chưa đo'}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Thân trang: Let's collect garbage */}
      <div className="m-home-body">
        <h2 className="m-section-heading">Let's collect garbage</h2>

        <div className="m-cards-grid">
          {/* Card 1: Start with garbage truck */}
          <div
            className="m-action-card"
            onClick={() => nav('/m/map?mode=truck')}
            role="button"
            tabIndex={0}
          >
            <div className="m-card-img-wrap">
              <ImagePlaceholder
                src="/images/truck-route.png"
                label="Lộ trình xe thu gom"
                iconType="truck"
              />
            </div>
            <div className="m-card-title-footer">
              Start with garbage truck
            </div>
          </div>

          {/* Card 2: Smart bin */}
          <div
            className="m-action-card"
            onClick={() => nav('/m/map?mode=bins')}
            role="button"
            tabIndex={0}
          >
            <div className="m-card-img-wrap">
              <ImagePlaceholder
                src="/images/smart-bin-preview.png"
                label="Thùng rác thông minh"
                iconType="bin"
              />
            </div>
            <div className="m-card-title-footer">
              Smart bin
            </div>
          </div>
        </div>

        {/* Thông tin nhanh tiện ích */}
        <div style={{ marginTop: 28, background: '#ffffff', borderRadius: 18, padding: 16, border: '1px solid #f1f5f9', boxShadow: '0 4px 12px rgba(0,0,0,0.03)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#22c55e' }} />
            <b style={{ fontSize: 13, color: '#334155' }}>Trạng thái mạng lưới IoT:</b>
          </div>
          <p style={{ margin: 0, fontSize: 13, color: '#64748b', lineHeight: 1.5 }}>
            Hệ thống đang giám sát và đồng bộ tự động {bins.length} điểm thu gom rác trên bản đồ theo thời gian thực.
          </p>
        </div>
      </div>
    </div>
  )
}
