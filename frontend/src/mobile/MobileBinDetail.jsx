import { useState, useMemo } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, AlertTriangle } from 'lucide-react'
import { api, fetchAllRoutes } from '../api'
import { fmt } from '../util'
import { WASTE } from '../pages/Bins'
import ImagePlaceholder from './ImagePlaceholder'

export default function MobileBinDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const qc = useQueryClient()
  const [searchParams] = useSearchParams()

  // Một UUID duy nhất cho mỗi lượt bấm thu gom, nếu thử lại sẽ tái sử dụng đúng UUID này
  const [idempotencyKey] = useState(() => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `col-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`))
  const [collectedMsg, setCollectedMsg] = useState('')

  const { data: bin, isLoading, error } = useQuery({
    queryKey: ['bin', id],
    queryFn: () => api('GET', `/bins/${id}`),
  })

  const { data: routesData } = useQuery({
    queryKey: ['routes', 'in_progress'],
    queryFn: () => fetchAllRoutes('status=in_progress'),
  })

  const activeStop = useMemo(() => {
    const paramRouteId = searchParams.get('route_id')
    const paramOrder = searchParams.get('stop_order') ? Number(searchParams.get('stop_order')) : null
    const inProgressRoutes = (routesData?.items || []).filter(r => r.status === 'in_progress')
    for (const r of inProgressRoutes) {
      if (paramRouteId && r.id !== paramRouteId) continue
      const match = r.stops?.find(s =>
        s.bin_id === id &&
        s.status === 'pending' &&
        (paramOrder == null || s.stop_order === paramOrder)
      )
      if (match) return { route_id: r.id, stop_order: match.stop_order }
    }
    return null
  }, [routesData, id, searchParams])

  // Gọi POST /collection-events theo docs/06 mục 3.10
  const collectMutation = useMutation({
    mutationFn: () => {
      return api(
        'POST',
        '/collection-events',
        {
          bin_id: id,
          completed_at: new Date().toISOString(),
          ...(activeStop ? { route_id: activeStop.route_id, stop_order: activeStop.stop_order } : {}),
        },
        {
          'Idempotency-Key': idempotencyKey,
        }
      )
    },
    onSuccess: () => {
      setCollectedMsg('Đã ghi nhận thu gom thành công! Đang chờ cảm biến đo lại.')
      qc.invalidateQueries({ queryKey: ['bin', id] })
      qc.invalidateQueries({ queryKey: ['bins'] })
      qc.invalidateQueries({ queryKey: ['routes'] })
    },
  })

  const todayStr = useMemo(() => {
    const d = new Date()
    const dd = String(d.getDate()).padStart(2, '0')
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    const yyyy = d.getFullYear()
    return `${dd}/${mm}/${yyyy}`
  }, [])

  const st = bin?.state
  const hasFill = st?.fill_pct != null && st?.fresh !== false
  const fillLabel = isLoading
    ? 'Đang tải…'
    : hasFill
      ? `${Math.round(st.fill_pct)}%`
      : 'Chưa có số đo'

  const address = isLoading ? 'Đang tải địa chỉ…' : (bin?.address || 'Chưa có địa chỉ')
  const isRecentlyCollected = !!(
    collectedMsg ||
    (st?.last_collected_at &&
      (!st?.sampled_at || new Date(st.last_collected_at) > new Date(st.sampled_at)))
  )

  return (
    <div className="m-detail-container">
      {/* Header bar */}
      <div className="m-detail-header-bar">
        <button
          className="m-back-floating-btn"
          onClick={() => nav(-1)}
          aria-label="Quay lại"
          style={{ width: 38, height: 38, boxShadow: 'none', border: '1px solid #e2e8f0' }}
        >
          <ArrowLeft size={20} />
        </button>
        <div>
          <h2 className="m-detail-main-title">{bin?.name || id}</h2>
        </div>
      </div>

      {error && (
        <p style={{ color: '#dc2626', fontSize: 13, margin: '0 0 12px' }}>
          Không tải được thông tin thùng: {error.message}
        </p>
      )}

      <p className="m-detail-address">{address}</p>

      {/* Ảnh lớn điểm đặt thùng */}
      <div className="m-detail-hero-img">
        <ImagePlaceholder
          src={bin?.photo_url || '/images/bin-spot-large.jpg'}
          fallbackSrc="/images/bin-spot-large.jpg"
          label="Ảnh thực tế điểm đặt thùng"
          iconType="map"
        />
      </div>

      {/* Hàng ngày & Mức % thật (không hiện % giả khi chưa đo hoặc đang tải) */}
      <div className="m-detail-status-row">
        <div className="m-detail-date">Hôm nay: {todayStr}</div>
        <div
          className="m-detail-big-pct"
          style={!hasFill
            ? { fontSize: 16, color: '#64748b' }
            : { color: st.fill_pct >= 80 ? '#d32f2f' : st.fill_pct >= 20 ? '#f57c00' : '#388e3c' }}
        >
          {fillLabel}
        </div>
      </div>

      {st && st.latest_quality && st.latest_quality !== 'ok' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', borderRadius: 10, padding: '8px 12px', fontSize: 12, marginTop: 10 }}>
          <AlertTriangle size={16} />
          <span>Cảm biến báo lỗi ({st.latest_quality}); số hiển thị là lần đo tốt gần nhất.</span>
        </div>
      )}

      {/* Nút Đã thu / Xác nhận thu gom */}
      <div style={{ marginTop: 16, marginBottom: 16 }}>
        {isRecentlyCollected ? (
          <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 12, padding: '12px 16px', color: '#065f46', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Check size={18} strokeWidth={2.5} color="#059669" />
            <span>{collectedMsg || 'Đã thu gom, chờ cảm biến xác nhận'}</span>
          </div>
        ) : (
          <button
            onClick={() => collectMutation.mutate()}
            disabled={collectMutation.isPending || isLoading}
            style={{
              width: '100%',
              padding: '14px 20px',
              background: '#2e7d32',
              color: '#ffffff',
              border: 'none',
              borderRadius: 14,
              fontSize: 15,
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              boxShadow: '0 4px 12px rgba(46,125,50,0.3)',
              cursor: collectMutation.isPending || isLoading ? 'not-allowed' : 'pointer',
              opacity: collectMutation.isPending || isLoading ? 0.7 : 1,
            }}
          >
            <Check size={20} strokeWidth={2.5} />
            <span>
              {collectMutation.isPending
                ? 'Đang gửi xác nhận…'
                : activeStop
                  ? `Đã thu gom (Điểm #${activeStop.stop_order})`
                  : 'Đã thu gom thùng này'}
            </span>
          </button>
        )}
        {collectMutation.error && (
          <p style={{ color: '#dc2626', fontSize: 12, marginTop: 6, textAlign: 'center' }}>
            {collectMutation.error.message || 'Không thể ghi nhận thu gom. Vui lòng thử lại.'}
          </p>
        )}
      </div>

      {/* Thông tin thật của thùng từ API (thay cho biểu đồ Days viết cứng) */}
      {bin && (
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 14, padding: '14px 16px', display: 'grid', gap: 8, fontSize: 13 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: '#64748b' }}>Mã thùng</span>
            <b>{bin.code}</b>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: '#64748b' }}>Loại rác</span>
            <b>{WASTE[bin.waste_type] || bin.waste_type}</b>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: '#64748b' }}>Dung tích</span>
            <b>{bin.capacity_l ? `${bin.capacity_l} lít` : '—'}</b>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: '#64748b' }}>Đo lần cuối</span>
            <b>{fmt(st?.sampled_at)}</b>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: '#64748b' }}>Thu gom gần nhất</span>
            <b>{fmt(st?.last_collected_at)}</b>
          </div>
        </div>
      )}
    </div>
  )
}
