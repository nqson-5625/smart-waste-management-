import { useState, useEffect, useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet'
import L from 'leaflet'
import { ArrowLeft, ArrowRight, Truck, Trash2, Navigation, Play, CheckCircle2 } from 'lucide-react'
import { api, auth, fetchAllBins, fetchAllRoutes } from '../api'
import { TILES, vnDate } from '../util'
import ImagePlaceholder from './ImagePlaceholder'
import RouteMapLayer, {
  RouteBoundsFitter,
  ROUTE_STATUS_META,
  formatDistanceKm,
  toLatLngs,
  fallbackRouteLatLngs,
} from '../components/RouteMapLayer'

// Fix icon default Leaflet khi đóng gói Vite
delete L.Icon.Default.prototype._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
})

// Tọa độ trung tâm mặc định (khu Bách Khoa, cùng tâm với bản đồ web)
const DEFAULT_CENTER = [21.005, 105.8442]

const shiftTime = (iso) => iso
  ? new Date(iso).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })
  : ''

// Custom Icon cho Ghim thùng rác hiển thị số % (không hiện 0% giả khi chưa đo, tăng iconSize tránh cắt chữ)
const createBinIcon = (fillPct, isSelected) => {
  const hasVal = fillPct != null
  const pct = hasVal ? Math.round(fillPct) : null
  const color = !hasVal ? '#64748b' : pct >= 80 ? '#d32f2f' : pct >= 20 ? '#f57c00' : '#388e3c'
  const label = hasVal ? `${pct}%` : '—'
  return L.divIcon({
    className: 'custom-bin-pin',
    html: `
      <div style="
        background: ${color};
        color: #fff;
        padding: 3px 8px;
        border-radius: 12px;
        font-size: 11px;
        font-weight: 800;
        border: ${isSelected ? '3px solid #111827' : '2px solid #ffffff'};
        box-shadow: 0 4px 10px rgba(0,0,0,0.35);
        white-space: nowrap;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        transform: translate(-50%, -50%);
      ">
        <span style="width:6px;height:6px;border-radius:50%;background:rgba(255,255,255,0.9);display:inline-block;"></span>
        <span>${label}</span>
      </div>
    `,
    iconSize: [58, 26],
    iconAnchor: [29, 13],
  })
}

// Custom Icon cho Xe gom rác
const createTruckIcon = (isSelected) => L.divIcon({
  className: 'custom-truck-pin',
  html: `
    <div style="
      background: #2e7d32;
      color: #fff;
      width: 42px;
      height: 42px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      border: ${isSelected ? '3px solid #facc15' : '3px solid #ffffff'};
      box-shadow: 0 6px 14px rgba(46,125,50,0.45);
      font-size: 20px;
      transform: translate(-50%, -50%);
    ">
      🚚
    </div>
  `,
  iconSize: [42, 42],
  iconAnchor: [21, 21],
})

// Component giải quyết triệt để lỗi tính toán kích thước Leaflet
function MapFixer({ center, mode }) {
  const map = useMap()
  useEffect(() => {
    const fix = () => {
      map.invalidateSize()
      if (center && !isNaN(center[0]) && !isNaN(center[1])) {
        map.setView(center, map.getZoom() || 15)
      }
    }
    fix()
    const t1 = setTimeout(fix, 100)
    const t2 = setTimeout(fix, 300)
    const t3 = setTimeout(fix, 800)
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
      clearTimeout(t3)
    }
  }, [map, center, mode])
  return null
}

const ROUTE_PRIORITY = { in_progress: 0, assigned: 1, planned: 2, completed: 3 }

export default function MobileMap() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const mode = searchParams.get('mode') || 'truck' // 'truck' | 'bins'
  const [selectedRouteId, setSelectedRouteId] = useState(null)

  // Lấy dữ liệu thùng rác từ API (lặp theo next_cursor lấy đủ toàn bộ)
  const { data } = useQuery({
    queryKey: ['bins'],
    queryFn: () => fetchAllBins('status=active'),
    refetchInterval: 30000,
  })

  // Chỉ lấy tuyến của hôm nay (giờ VN); backend tự lọc theo collector đang đăng nhập
  const today = vnDate()
  const { data: routesData } = useQuery({
    queryKey: ['routes', 'date', today],
    queryFn: () => fetchAllRoutes(`service_date=${today}`),
    refetchInterval: 30000,
  })

  const bins = data?.items || []
  const routes = useMemo(() => {
    return (routesData?.items || [])
      .filter((r) => r.status !== 'cancelled')
      .slice()
      .sort((a, b) => (ROUTE_PRIORITY[a.status] ?? 9) - (ROUTE_PRIORITY[b.status] ?? 9))
  }, [routesData])

  const selectedRoute = useMemo(() => {
    if (!routes.length) return null
    if (selectedRouteId) {
      const found = routes.find((r) => r.id === selectedRouteId)
      if (found) return found
    }
    return routes[0]
  }, [routes, selectedRouteId])

  const { data: routeGeometry } = useQuery({
    queryKey: ['route-geometry', selectedRoute?.id],
    queryFn: () => api('GET', `/routes/${selectedRoute.id}/geometry`),
    enabled: !!selectedRoute?.id,
    staleTime: 60000,
  })

  const routePositions = useMemo(() => {
    const geomPts = toLatLngs(routeGeometry)
    return geomPts.length > 1 ? geomPts : fallbackRouteLatLngs(selectedRoute)
  }, [routeGeometry, selectedRoute])

  // Chỉ gắn "Điểm #N" lên thùng khi tuyến còn đang chạy hoặc mới giao
  const stopByBinId = useMemo(() => {
    const map = {}
    if (['assigned', 'in_progress'].includes(selectedRoute?.status) && selectedRoute.stops) {
      selectedRoute.stops.forEach((s) => { map[s.bin_id] = s })
    }
    return map
  }, [selectedRoute])

  const nextPendingStop = useMemo(
    () => selectedRoute?.stops?.find((s) => s.status === 'pending') || null,
    [selectedRoute]
  )

  const routeStatusMutation = useMutation({
    mutationFn: ({ id, body }) => api('PATCH', `/routes/${id}/status`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['routes'] })
    },
  })

  // Xe chưa có GPS: ước vị trí = điểm vừa thu gần nhất khi tuyến đang chạy, còn lại ở bãi tập kết.
  // Chưa có tuyến thì không vẽ xe.
  const truckPos = useMemo(() => {
    if (!selectedRoute?.depot) return null
    const done = selectedRoute.status === 'in_progress'
      ? (selectedRoute.stops || []).filter((s) => s.completed_at).sort((a, b) => a.completed_at.localeCompare(b.completed_at))
      : []
    const at = done.length ? done[done.length - 1] : selectedRoute.depot
    return [at.lat, at.lng]
  }, [selectedRoute])
  const userPos = truckPos || DEFAULT_CENTER

  // Chọn thùng đầy nhất làm mặc định ở chế độ Thùng rác (D4)
  const pickFullestBin = (list) => {
    if (!list.length) return null
    return list.slice().sort((a, b) => {
      const aAlarm = a.state?.alarm_active ? 1 : 0
      const bAlarm = b.state?.alarm_active ? 1 : 0
      if (aAlarm !== bAlarm) return bAlarm - aAlarm
      const aFill = a.state?.fill_pct ?? -1
      const bFill = b.state?.fill_pct ?? -1
      return bFill - aFill
    })[0]
  }

  // Thông tin đối tượng đang được chọn (Thùng rác HOẶC Xe gom rác)
  const [selectedEntity, setSelectedEntity] = useState(() => {
    return mode === 'truck'
      ? { type: 'truck', driver: auth.user?.display_name || 'Người thu gom' }
      : null
  })

  // Khi thay đổi mode từ URL hoặc khi danh sách thùng lần đầu được nạp (tránh giật map khi polling 30s)
  useEffect(() => {
    if (mode === 'truck') {
      setSelectedEntity({
        type: 'truck',
        driver: auth.user?.display_name || 'Người thu gom',
      })
    } else if (bins.length > 0) {
      setSelectedEntity((prev) => {
        if (prev?.type === 'bin' && prev.data?.id) {
          const updated = bins.find((b) => b.id === prev.data.id)
          return updated ? { type: 'bin', data: updated } : prev
        }
        return { type: 'bin', data: pickFullestBin(bins) }
      })
    }
  }, [mode, bins.length > 0])

  // Chuyển chế độ
  const handleToggleMode = (newMode) => {
    setSearchParams({ mode: newMode })
    if (newMode === 'truck') {
      setSelectedEntity({
        type: 'truck',
        driver: auth.user?.display_name || 'Người thu gom',
      })
    } else if (bins.length > 0) {
      setSelectedEntity({ type: 'bin', data: pickFullestBin(bins) })
    }
  }

  const binPositions = useMemo(
    () => bins.filter((b) => b.lat != null && b.lng != null).map((b) => [b.lat, b.lng]),
    [bins]
  )

  const centerPos = useMemo(() => {
    if (mode === 'bins' && binPositions.length > 1) {
      return null // RouteBoundsFitter sẽ fitBounds để thấy hết các thùng (D4)
    }
    if (selectedEntity?.type === 'bin' && selectedEntity.data) {
      return [selectedEntity.data.lat, selectedEntity.data.lng]
    }
    if (mode === 'truck' && routePositions.length > 1) {
      return null // RouteBoundsFitter sẽ căn khung toàn bộ tuyến
    }
    return userPos
  }, [selectedEntity, userPos, mode, routePositions.length, binPositions.length])

  const handleOpenBin = (bin) => {
    const stop = stopByBinId[bin.id]
    if (selectedRoute?.status === 'in_progress' && stop?.status === 'pending') {
      nav(`/m/bins/${bin.id}?route_id=${encodeURIComponent(selectedRoute.id)}&stop_order=${stop.stop_order}`)
    } else {
      nav(`/m/bins/${bin.id}`)
    }
  }

  const handleCompleteRoute = () => {
    if (!selectedRoute) return
    const pendingCount = selectedRoute.stops.filter((s) => s.status === 'pending').length
    let skipReason
    if (pendingCount > 0) {
      const input = window.prompt(`Còn ${pendingCount} điểm chưa thu. Nhập lý do bỏ qua để hoàn thành tuyến:`)
      if (!input || !input.trim()) return
      skipReason = input.trim()
    }
    routeStatusMutation.mutate({
      id: selectedRoute.id,
      body: { status: 'completed', ...(skipReason ? { skip_reason: skipReason } : {}) },
    })
  }

  const routeMeta = selectedRoute ? (ROUTE_STATUS_META[selectedRoute.status] || ROUTE_STATUS_META.assigned) : null

  return (
    <div className="m-map-screen-container">
      {/* Top Floating Controls */}
      <div className="m-map-top-bar">
        <button
          className="m-back-floating-btn"
          onClick={() => nav('/m/home')}
          aria-label="Quay lại"
        >
          <ArrowLeft size={22} />
        </button>

        {/* Thanh chuyển chế độ Xe thu rác / Thùng rác */}
        <div className="m-map-mode-toggle">
          <button
            className={`m-mode-btn ${mode === 'truck' ? 'active' : ''}`}
            onClick={() => handleToggleMode('truck')}
          >
            <Truck size={16} /> Xe thu gom
          </button>
          <button
            className={`m-mode-btn ${mode === 'bins' ? 'active' : ''}`}
            onClick={() => handleToggleMode('bins')}
          >
            <Trash2 size={16} /> Thùng rác
          </button>
        </div>
      </div>

      {/* Bộ chọn tuyến nếu collector có nhiều tuyến */}
      {mode === 'truck' && routes.length > 1 && (
        <div style={{
          position: 'absolute',
          top: 68,
          left: 16,
          right: 16,
          zIndex: 999,
          display: 'flex',
          gap: 6,
          overflowX: 'auto',
          paddingBottom: 4,
        }}>
          {routes.slice(0, 6).map((r) => {
            const active = selectedRoute?.id === r.id
            const meta = ROUTE_STATUS_META[r.status] || ROUTE_STATUS_META.assigned
            return (
              <button
                key={r.id}
                onClick={() => setSelectedRouteId(r.id)}
                style={{
                  flexShrink: 0,
                  background: active ? '#2e7d32' : '#ffffff',
                  color: active ? '#ffffff' : '#334155',
                  border: 'none',
                  borderRadius: 16,
                  padding: '6px 12px',
                  fontSize: 11,
                  fontWeight: 700,
                  boxShadow: '0 2px 8px rgba(0,0,0,0.14)',
                  cursor: 'pointer',
                }}
              >
                Tuyến {shiftTime(r.created_at)} · {meta.label} ({r.collected_count}/{r.stop_count})
              </button>
            )
          })}
        </div>
      )}

      {/* Bản đồ tương tác Leaflet */}
      <div className="m-leaflet-map-wrapper">
        <MapContainer
          center={userPos}
          zoom={15}
          zoomControl={false}
          style={{ width: '100%', height: '100%' }}
        >
          <TileLayer {...TILES} />

          <MapFixer center={centerPos} mode={mode} />
          {mode === 'truck' && selectedRoute && (
            <RouteBoundsFitter positions={routePositions} fitKey={selectedRoute.id} />
          )}
          {mode === 'bins' && binPositions.length > 0 && (
            <RouteBoundsFitter positions={binPositions} fitKey={`bins-${binPositions.length > 0}`} />
          )}

          {/* Tuyến thu gom từ backend (OSRM road / straight fallback) + bãi tập kết + số thứ tự điểm dừng */}
          {mode === 'truck' && selectedRoute && (
            <RouteMapLayer
              route={selectedRoute}
              geometry={routeGeometry}
              color="#2e7d32"
              showDepot={true}
              showStops={true}
              onStopSelect={(stop) => {
                const match = bins.find((b) => b.id === stop.bin_id)
                if (match) setSelectedEntity({ type: 'bin', data: match })
              }}
            />
          )}

          {/* Ghim Xe gom rác (Nhấn vào sẽ hiển thị thông tin tuyến/xe) */}
          {truckPos && <Marker
            position={truckPos}
            zIndexOffset={1000}
            icon={createTruckIcon(selectedEntity?.type === 'truck')}
            eventHandlers={{
              click: () => {
                setSelectedEntity({
                  type: 'truck',
                  driver: auth.user?.display_name || 'Người thu gom',
                })
              },
            }}
          >
            <Popup>
              <b>Xe thu gom rác</b><br />
              Tài xế: {selectedRoute?.assigned_worker_name || auth.user?.display_name || 'Người thu gom'}<br />
              Tuyến lúc {shiftTime(selectedRoute.created_at)}<br />
              <small>Vị trí ước tính theo điểm vừa thu (xe chưa gắn GPS)</small>
            </Popup>
          </Marker>}

          {/* Ghim các thùng rác */}
          {bins.map((bin) => {
            const isSelected = selectedEntity?.type === 'bin' && selectedEntity.data?.id === bin.id
            const fillPct = bin.state?.fill_pct
            const stop = stopByBinId[bin.id]
            return (
              <Marker
                key={bin.id}
                position={[bin.lat, bin.lng]}
                icon={createBinIcon(fillPct, isSelected)}
                eventHandlers={{
                  click: () => {
                    setSelectedEntity({ type: 'bin', data: bin })
                  },
                }}
              >
                <Popup>
                  <b>{bin.name} ({bin.code})</b><br />
                  {bin.address}<br />
                  {stop && <span style={{ color: '#2e7d32', fontWeight: 700 }}>Điểm dừng #{stop.stop_order} · {stop.status === 'collected' ? 'Đã thu' : 'Chờ thu'}<br /></span>}
                  <b>Mức rác: {fillPct != null ? `${Math.round(fillPct)}%` : 'Chưa đo'}</b>
                </Popup>
              </Marker>
            )
          })}
        </MapContainer>
      </div>

      {/* Bottom Sheet Information Card */}
      {selectedEntity?.type === 'truck' ? (
        /* Thẻ thông tin khi CHỌN XE THU RÁC / TUYẾN */
        <div className="m-map-bottom-sheet">
          <div className="m-sheet-header">
            <div>
              <h3 className="m-sheet-title">
                {selectedRoute ? `Tuyến lúc ${shiftTime(selectedRoute.created_at)}` : 'Chưa có tuyến thu gom hôm nay'}
              </h3>
              <p className="m-sheet-address">
                {selectedRoute
                  ? `${selectedRoute.service_date} · ${selectedRoute.distance_method === 'road' ? 'Đường bộ OSRM' : 'Đường chim bay'} · ${formatDistanceKm(selectedRoute.planned_distance_m)}`
                  : 'Hệ thống sẽ tự động phân tuyến theo ca'}
              </p>
            </div>
            {routeMeta && (
              <div
                className="m-sheet-pct"
                style={{
                  color: routeMeta.color,
                  background: routeMeta.bg,
                  fontSize: 12,
                  padding: '4px 10px',
                  borderRadius: 12,
                }}
              >
                {routeMeta.label}
              </div>
            )}
          </div>

          <div className="m-sheet-body">
            <div className="m-sheet-thumbnail">
              <ImagePlaceholder
                src={selectedEntity.image_url || selectedEntity.photo_url || '/images/truck-route.png'}
                fallbackSrc="/images/truck-route.png"
                label="Xe gom rác"
                iconType="truck"
              />
            </div>

            <div style={{ fontSize: 13, color: '#4b5563', flex: 1 }}>
              <div><b>{selectedRoute?.assigned_worker_name || selectedEntity.driver}</b></div>
              {selectedRoute ? (
                <>
                  <div style={{ color: '#2e7d32', fontWeight: 700, marginTop: 2 }}>
                    Tiến độ: {selectedRoute.collected_count}/{selectedRoute.stop_count} điểm ({selectedRoute.trip_count} chuyến)
                  </div>
                  <div style={{ color: '#6b7280', fontSize: 12, marginTop: 2 }}>
                    {nextPendingStop
                      ? `Điểm tiếp: #${nextPendingStop.stop_order} (${nextPendingStop.bin_id})`
                      : 'Đã hoàn tất các điểm trên tuyến'}
                  </div>
                </>
              ) : (
                <div style={{ color: '#6b7280', marginTop: 2 }}>
                  Hiện có {bins.length} thùng đang theo dõi
                </div>
              )}
            </div>

            {selectedRoute?.status === 'assigned' && (
              <button
                className="m-sheet-nav-btn"
                style={{ background: '#2e7d32', color: '#fff', width: 'auto', padding: '0 14px', borderRadius: 22, gap: 6, fontSize: 12, fontWeight: 700 }}
                disabled={routeStatusMutation.isPending}
                onClick={() => routeStatusMutation.mutate({ id: selectedRoute.id, body: { status: 'in_progress' } })}
                title="Bắt đầu tuyến thu gom"
              >
                <Play size={16} /> Bắt đầu
              </button>
            )}

            {selectedRoute?.status === 'in_progress' && (
              <div style={{ display: 'flex', gap: 6 }}>
                {nextPendingStop && (
                  <button
                    className="m-sheet-nav-btn"
                    onClick={() => nav(`/m/bins/${nextPendingStop.bin_id}?route_id=${encodeURIComponent(selectedRoute.id)}&stop_order=${nextPendingStop.stop_order}`)}
                    title={`Đi tới điểm #${nextPendingStop.stop_order}`}
                    aria-label="Xem điểm tiếp theo"
                  >
                    <Navigation size={20} color="#2e7d32" />
                  </button>
                )}
                <button
                  className="m-sheet-nav-btn"
                  style={{ background: '#15803d', color: '#fff' }}
                  disabled={routeStatusMutation.isPending}
                  onClick={handleCompleteRoute}
                  title="Hoàn thành tuyến"
                  aria-label="Hoàn thành tuyến"
                >
                  <CheckCircle2 size={20} />
                </button>
              </div>
            )}

            {(!selectedRoute || (selectedRoute.status !== 'assigned' && selectedRoute.status !== 'in_progress')) && nextPendingStop && (
              <button
                className="m-sheet-nav-btn"
                onClick={() => nav(`/m/bins/${nextPendingStop.bin_id}`)}
                title="Xem thùng rác trên tuyến"
                aria-label="Xem thùng rác trên tuyến"
              >
                <Navigation size={22} color="#2e7d32" />
              </button>
            )}
          </div>
          {routeStatusMutation.error && (
            <p style={{ color: '#dc2626', fontSize: 12, margin: '8px 0 0' }}>
              {routeStatusMutation.error.message}
            </p>
          )}
        </div>
      ) : selectedEntity?.type === 'bin' && selectedEntity.data ? (
        /* Thẻ thông tin khi CHỌN THÙNG RÁC */
        <div className="m-map-bottom-sheet">
          <div className="m-sheet-header">
            <div>
              <h3 className="m-sheet-title">
                {selectedEntity.data.name || selectedEntity.data.code}
                {stopByBinId[selectedEntity.data.id] && (
                  <span style={{ marginLeft: 8, fontSize: 12, color: '#2e7d32', fontWeight: 700 }}>
                    · Điểm #{stopByBinId[selectedEntity.data.id].stop_order}
                  </span>
                )}
              </h3>
              <p className="m-sheet-address">
                {selectedEntity.data.address || 'Chưa có địa chỉ'}
              </p>
            </div>
            <div
              className="m-sheet-pct"
              style={selectedEntity.data.state?.fill_pct == null ? { fontSize: 13, color: '#64748b' } : undefined}
            >
              {selectedEntity.data.state?.fill_pct != null
                ? `${Math.round(selectedEntity.data.state.fill_pct)}%`
                : 'Chưa có số đo'}
            </div>
          </div>

          <div className="m-sheet-body">
            <div className="m-sheet-thumbnail">
              <ImagePlaceholder
                src={selectedEntity.data.image_url || selectedEntity.data.photo_url || '/images/bin-spot-thumb.jpg'}
                fallbackSrc="/images/bin-spot-thumb.jpg"
                label="Ảnh điểm đặt thùng"
                iconType="map"
              />
            </div>

            <div style={{ fontSize: 13, color: '#4b5563', flex: 1 }}>
              <div><b>Mã thùng:</b> {selectedEntity.data.code}</div>
              <div style={{ color: '#6b7280', marginTop: 2 }}>
                Dung tích: {selectedEntity.data.capacity_l || 240}L
              </div>
            </div>

            <button
              className="m-sheet-nav-btn"
              onClick={() => handleOpenBin(selectedEntity.data)}
              title="Xem chi tiết & biểu đồ phân tích"
              aria-label="Xem chi tiết"
            >
              <ArrowRight size={22} />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
