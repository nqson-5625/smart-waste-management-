import { useState, useMemo, useEffect } from 'react'
import { useQuery, useQueries, useMutation, useQueryClient } from '@tanstack/react-query'
import { MapContainer, TileLayer, CircleMarker, Popup, useMapEvents } from 'react-leaflet'
import { Link } from 'react-router-dom'
import { Table2, Map as MapIcon, Route, MapPin, Trash2, AlertTriangle } from 'lucide-react'
import { api, auth, fetchAllBins, fetchAllRoutes, uploadBinPhoto, deleteBinPhoto } from '../api'
import { TILES, isCollectedPendingSensor, vnDate } from '../util'
import RouteMapLayer, {
  RouteBoundsFitter,
  ROUTE_COLORS,
  ROUTE_STATUS_META,
  formatDistanceKm,
  toLatLngs,
  fallbackRouteLatLngs,
} from '../components/RouteMapLayer'

const CENTER = [21.005, 105.8442] // [lat, lng] cho Leaflet
export const WASTE = { general: 'Rác thường', organic: 'Hữu cơ', recyclable: 'Tái chế', hazardous: 'Nguy hại', other: 'Khác' }

// Mã màu cho từng trạng thái trên bản đồ
export const STATUS_COLORS = {
  full: { border: '#b71c1c', fill: '#e53935' },  // Đỏ (≥80%)
  mid: { border: '#e65100', fill: '#ffb300' },   // Vàng cam (20% - 79%)
  empty: { border: '#1b5e20', fill: '#43a047' }, // Xanh lá (<20%)
  none: { border: '#424242', fill: '#9e9e9e' },  // Xám (chưa có số đo / mất tín hiệu)
}

// Ngưỡng chỉ để hiển thị; "Đầy" ưu tiên cờ alarm_active do cảm biến báo
export function binStatus(b) {
  const s = b.state
  if (!s || s.fill_pct == null || !s.fresh) return { key: 'none', label: 'Chưa có dữ liệu' }
  if (s.alarm_active || s.fill_pct >= 80) return { key: 'full', label: 'Đầy' }
  if (s.fill_pct < 20) return { key: 'empty', label: 'Rỗng' }
  return { key: 'mid', label: 'Trung bình' }
}

function Picker({ pos, onPick }) {
  useMapEvents({ click: e => onPick([e.latlng.lat, e.latlng.lng]) })
  return <CircleMarker center={pos} radius={9} pathOptions={{ color: '#c62828', fillColor: '#e53935', fillOpacity: 0.9 }} />
}

function BinModal({ bin, onClose }) {
  const qc = useQueryClient()
  const [f, setF] = useState({
    code: bin?.code || '', name: bin?.name || '', capacity_l: bin?.capacity_l ?? 240,
    address: bin?.address || '', ward_code: bin?.ward_code || 'BK', waste_type: bin?.waste_type || 'general',
  })
  const [pos, setPos] = useState(bin ? [bin.lat, bin.lng] : CENTER)
  const [photoFile, setPhotoFile] = useState(null)
  const [photoPreview, setPhotoPreview] = useState(bin?.photo_url || null)
  const [removePhoto, setRemovePhoto] = useState(false)
  const set = k => e => setF({ ...f, [k]: e.target.value })

  useEffect(() => {
    if (!photoFile) return
    const url = URL.createObjectURL(photoFile)
    setPhotoPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [photoFile])

  const save = useMutation({
    mutationFn: async () => {
      const cap = f.capacity_l === '' || f.capacity_l == null ? null : Number(f.capacity_l)
      const body = { ...f, capacity_l: cap, location: { type: 'Point', coordinates: [pos[1], pos[0]] } } // GeoJSON: [lng, lat]
      let saved
      if (bin) {
        const { code, ...rest } = body // không sửa code
        saved = await api('PATCH', `/bins/${bin.id}`, rest)
      } else {
        saved = await api('POST', '/bins', body)
      }
      const targetId = saved?.id || bin?.id || f.code
      if (photoFile) {
        await uploadBinPhoto(targetId, photoFile)
      } else if (bin && removePhoto && bin.photo_url) {
        await deleteBinPhoto(targetId)
      }
      return saved
    },
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ['bins'] })
      if (saved?.id || bin?.id) qc.invalidateQueries({ queryKey: ['bin', saved?.id || bin?.id] })
      onClose()
    },
  })
  return (
    <div className="overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <h3>{bin ? 'Sửa thùng rác' : 'Tạo thùng rác'}</h3>
        <label>Mã thùng<input value={f.code} onChange={set('code')} disabled={!!bin} placeholder="WB-011" /></label>
        <label>Tên thùng rác<input value={f.name} onChange={set('name')} /></label>
        <div className="row">
          <label>Dung tích (lít)<input type="number" min="1" max="100000" value={f.capacity_l} onChange={set('capacity_l')} /></label>
          <label>Loại rác<select value={f.waste_type} onChange={set('waste_type')}>
            {Object.entries(WASTE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Mã phường<input value={f.ward_code} onChange={set('ward_code')} /></label>
        </div>
        <label>Địa chỉ<input value={f.address} onChange={set('address')} /></label>
        <label>Ảnh vị trí đặt thùng (JPEG, PNG, WebP · tối đa 2 MB)
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={e => {
              const file = e.target.files?.[0] || null
              setPhotoFile(file)
              setRemovePhoto(false)
              if (!file) setPhotoPreview(bin?.photo_url || null)
            }}
          />
        </label>
        {photoPreview && !removePhoto && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <img src={photoPreview} alt="Xem trước ảnh thùng" style={{ width: '96px', height: '72px', objectFit: 'cover', borderRadius: '4px', border: '1px solid var(--line)' }} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <span className="hint">{photoFile ? `Đã chọn: ${photoFile.name}` : 'Ảnh hiện tại của thùng'}</span>
              <button
                type="button"
                className="mini"
                style={{ width: 'fit-content', color: 'var(--red)', borderColor: '#f5c2c7' }}
                onClick={() => {
                  setPhotoFile(null)
                  setPhotoPreview(null)
                  if (bin?.photo_url) setRemovePhoto(true)
                }}
              >
                Xóa ảnh
              </button>
            </div>
          </div>
        )}
        <p className="hint">Bấm lên bản đồ để chọn vị trí ({pos[0].toFixed(5)}, {pos[1].toFixed(5)})</p>
        <MapContainer center={pos} zoom={16} className="map">
          <TileLayer {...TILES} />
          <Picker pos={pos} onPick={setPos} />
        </MapContainer>
        {save.error && <p className="err">{save.error.status === 409 ? 'Mã thùng đã tồn tại.' : save.error.message}</p>}
        <div className="actions">
          <button className="btn red" onClick={onClose}>HỦY</button>
          <button className="btn blue" disabled={save.isPending || !f.code || !f.name || !f.address} onClick={() => save.mutate()}>{save.isPending ? 'ĐANG LƯU…' : 'XÁC NHẬN'}</button>
        </div>
      </div>
    </div>
  )
}

export default function Bins() {
  const qc = useQueryClient()
  const isAdmin = auth.isAdmin
  const { data, isLoading, error } = useQuery({
    queryKey: ['bins'], queryFn: () => fetchAllBins('status=active'), refetchInterval: 30000,
  })
  const { data: routesData } = useQuery({
    // chỉ tuyến hôm nay (giờ VN), lịch sử xem ở trang Tuyến thu gom
    queryKey: ['routes', 'date', vnDate()], queryFn: () => fetchAllRoutes(`service_date=${vnDate()}`), refetchInterval: 30000,
  })
  const [view, setView] = useState('table') // 'table' | 'map'
  const [focusBin, setFocusBin] = useState(null)
  const [showRoutes, setShowRoutes] = useState(true)
  const [selectedRouteId, setSelectedRouteId] = useState('open') // 'open' | routeId
  const [fitKey, setFitKey] = useState(0)
  const [genMsg, setGenMsg] = useState('')
  const [page, setPage] = useState(0)
  const [modal, setModal] = useState(null) // null | {} (tạo mới) | bin (sửa)
  // API không cho xóa thùng: "Xóa" = chuyển status sang retired
  const retire = useMutation({ mutationFn: id => api('PATCH', `/bins/${id}`, { status: 'retired' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['bins'] }) })
  const generateRoutes = useMutation({
    mutationFn: () => api('POST', '/routes/generate'),
    onSuccess: (res) => {
      const created = res?.items || []
      setGenMsg(created.length > 0 ? `Đã tạo ${created.length} tuyến thu gom mới.` : 'Không có thùng nào cần lập tuyến thêm.')
      setShowRoutes(true)
      setSelectedRouteId('open')
      setFitKey(k => k + 1)
      qc.invalidateQueries({ queryKey: ['routes'] })
    },
    onError: (err) => setGenMsg(`Lỗi lập tuyến: ${err.message}`),
  })

  const items = data?.items || []
  const allRoutes = useMemo(() => (routesData?.items || []).filter(r => r.status !== 'cancelled'), [routesData])
  const openRoutes = useMemo(() => allRoutes.filter(r => ['planned', 'assigned', 'in_progress'].includes(r.status)), [allRoutes])
  const visibleRoutes = useMemo(() => {
    if (!showRoutes) return []
    if (selectedRouteId === 'open') return openRoutes
    const found = allRoutes.find(r => r.id === selectedRouteId)
    return found ? [found] : openRoutes
  }, [showRoutes, selectedRouteId, openRoutes, allRoutes])

  const geometryQueries = useQueries({
    queries: (view === 'map' && showRoutes ? visibleRoutes : []).map(r => ({
      queryKey: ['route-geometry', r.id],
      queryFn: () => api('GET', `/routes/${r.id}/geometry`),
      staleTime: 60000,
    })),
  })

  const boundPositions = useMemo(() => {
    const pts = []
    visibleRoutes.forEach((r, idx) => {
      const geomPts = toLatLngs(geometryQueries[idx]?.data)
      pts.push(...(geomPts.length > 1 ? geomPts : fallbackRouteLatLngs(r)))
    })
    return pts
  }, [visibleRoutes, geometryQueries])

  const SIZE = 8
  const rows = items.slice(page * SIZE, page * SIZE + SIZE)
  const onRetire = b => window.confirm(`Ngừng sử dụng thùng ${b.code}?`) && retire.mutate(b.id)

  if (isLoading) return <p className="empty">Đang tải danh sách thùng…</p>
  if (error) return <p className="err">Không tải được danh sách: {error.message}</p>

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
        <div className="tabs">
          <button className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}><Table2 size={15} /> Dạng bảng</button>
          <button className={view === 'map' ? 'on' : ''} onClick={() => { setView('map'); setFocusBin(null); }}><MapIcon size={15} /> Dạng bản đồ</button>
        </div>
        {view === 'map' && (
          <div style={{ display: 'flex', gap: '14px', fontSize: '12px', alignItems: 'center', color: '#6b7280', flexWrap: 'wrap' }}>
            <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: '#e53935', marginRight: 4, verticalAlign: 'middle' }}></i>Đầy (≥80%)</span>
            <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: '#ffb300', marginRight: 4, verticalAlign: 'middle' }}></i>Trung bình (20-79%)</span>
            <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: '#43a047', marginRight: 4, verticalAlign: 'middle' }}></i>Rỗng (&lt;20%)</span>
            <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: '#9e9e9e', marginRight: 4, verticalAlign: 'middle' }}></i>Chưa có số đo</span>
          </div>
        )}
      </div>

      {view === 'table' ? (
        <>
          <table className="tbl">
            <thead><tr>
              <th>ID</th><th>Tên</th><th>Địa chỉ</th><th>Trạng thái</th><th>Thao tác</th>
            </tr></thead>
            <tbody>
              {rows.map(b => { const s = binStatus(b); return (
                <tr key={b.id}>
                  <td><Link to={`/bins/${b.id}`}>{b.code}</Link></td><td>{b.name}</td><td>{b.address}</td>
                  <td><span className={`badge ${s.key}`}>{s.label}</span>{b.state?.fill_pct != null && s.key !== 'none' && ` ${Math.round(b.state.fill_pct)}%`}
                    {b.state && b.state.latest_quality !== 'ok' && <span title="Cảm biến báo lỗi" style={{ display: 'inline-flex', verticalAlign: 'middle', marginLeft: '4px', color: '#d97706' }}><AlertTriangle size={14} /></span>}
                    {isCollectedPendingSensor(b) && (
                      <div style={{ fontSize: '11px', color: '#0284c7', marginTop: '3px', fontWeight: 500 }}>
                        Đã thu gom, chờ cảm biến xác nhận
                      </div>
                    )}</td>
                  <td>
                    <button className="mini" title="Xem trên bản đồ" onClick={() => { setFocusBin(b); setView('map'); }}><MapPin size={14} /></button>
                    {isAdmin && <>
                      <button className="mini" onClick={() => setModal(b)}>Sửa</button>
                      <button className="mini del" title="Ngừng sử dụng" onClick={() => onRetire(b)}><Trash2 size={14} /></button>
                    </>}
                  </td>
                </tr>) })}
              {rows.length === 0 && <tr><td colSpan={5} className="empty">{isAdmin ? 'Chưa có thùng nào. Bấm THÊM THÙNG RÁC để tạo thùng đầu tiên.' : 'Chưa có thùng nào.'}</td></tr>}
            </tbody>
          </table>
          <div className="foot">
            {isAdmin ? (
              <button className="btn blue" onClick={() => setModal({})}>THÊM THÙNG RÁC</button>
            ) : (
              <span style={{ marginRight: 'auto' }} />
            )}
            <span>{items.length ? `${page * SIZE + 1}–${Math.min((page + 1) * SIZE, items.length)} / ${items.length}` : '0'}</span>
            <button className="link" disabled={page === 0} onClick={() => setPage(page - 1)}>‹</button>
            <button className="link" disabled={(page + 1) * SIZE >= items.length} onClick={() => setPage(page + 1)}>›</button>
          </div>
        </>
      ) : (
        <div style={{ background: '#fff', borderRadius: '8px', border: '1px solid var(--line)', padding: '12px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
          {/* Thanh điều khiển tuyến thu gom trên bản đồ */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '10px', marginBottom: '10px', borderBottom: '1px solid var(--line)' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
              <label className="inl" style={{ fontSize: '13px', fontWeight: 600, color: '#1f2937', cursor: 'pointer' }}>
                <input type="checkbox" checked={showRoutes} onChange={e => setShowRoutes(e.target.checked)} />
                <Route size={15} color="var(--blue)" />
                <span>Hiển thị tuyến thu gom ({openRoutes.length} đang mở)</span>
              </label>

              {showRoutes && allRoutes.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="mini"
                    style={{
                      background: selectedRouteId === 'open' ? 'var(--blue)' : '#fff',
                      color: selectedRouteId === 'open' ? '#fff' : '#374151',
                      borderColor: selectedRouteId === 'open' ? 'var(--blue)' : '#cbd5e1',
                      padding: '4px 10px',
                      marginRight: 0,
                      borderRadius: '14px',
                      fontSize: '12px',
                      fontWeight: 600,
                    }}
                    onClick={() => { setSelectedRouteId('open'); setFocusBin(null); setFitKey(k => k + 1) }}
                  >
                    Tất cả tuyến mở ({openRoutes.length})
                  </button>
                  {allRoutes.slice(0, 8).map((r, idx) => {
                    const color = ROUTE_COLORS[idx % ROUTE_COLORS.length]
                    const meta = ROUTE_STATUS_META[r.status] || ROUTE_STATUS_META.planned
                    const active = selectedRouteId === r.id
                    return (
                      <button
                        key={r.id}
                        type="button"
                        className="mini"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          background: active ? color : '#fff',
                          color: active ? '#fff' : '#374151',
                          borderColor: active ? color : '#cbd5e1',
                          padding: '4px 10px',
                          marginRight: 0,
                          borderRadius: '14px',
                          fontSize: '12px',
                        }}
                        onClick={() => { setSelectedRouteId(r.id); setFocusBin(null); setFitKey(k => k + 1) }}
                        title={`Tuyến ${r.id} · ${r.assigned_worker_name || 'Chưa giao'} · ${formatDistanceKm(r.planned_distance_m)}`}
                      >
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: active ? '#fff' : color }} />
                        <b>{r.assigned_worker_name || r.id}</b>
                        <span>({r.collected_count}/{r.stop_count} · {formatDistanceKm(r.planned_distance_m)})</span>
                        <span style={{
                          background: active ? 'rgba(255,255,255,0.22)' : meta.bg,
                          color: active ? '#fff' : meta.color,
                          padding: '1px 6px',
                          borderRadius: '10px',
                          fontSize: '11px',
                          fontWeight: 600,
                        }}>{meta.label}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {isAdmin && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {genMsg && <span style={{ fontSize: '12px', color: '#2e7d32', fontWeight: 500 }}>{genMsg}</span>}
                <button
                  type="button"
                  className="btn blue"
                  style={{ padding: '6px 12px', fontSize: '13px' }}
                  disabled={generateRoutes.isPending}
                  onClick={() => { setGenMsg(''); generateRoutes.mutate() }}
                >
                  {generateRoutes.isPending ? 'Đang lập tuyến…' : 'Tạo tuyến ngay'}
                </button>
              </div>
            )}
          </div>

          <MapContainer
            center={focusBin ? [focusBin.lat, focusBin.lng] : CENTER}
            zoom={focusBin ? 17 : 15}
            style={{ height: '520px', width: '100%', borderRadius: '6px' }}
          >
            <TileLayer {...TILES} />
            {!focusBin && <RouteBoundsFitter positions={boundPositions} fitKey={fitKey} />}
            {visibleRoutes.map((route, idx) => {
              const colorIdx = allRoutes.findIndex(r => r.id === route.id)
              const color = ROUTE_COLORS[(colorIdx >= 0 ? colorIdx : idx) % ROUTE_COLORS.length]
              return (
                <RouteMapLayer
                  key={route.id}
                  route={route}
                  geometry={geometryQueries[idx]?.data}
                  color={color}
                  showDepot={idx === 0}
                  renderStopLink={(stop) => (
                    <Link to={`/bins/${stop.bin_id}`} style={{ color: 'var(--blue)', fontWeight: 500, fontSize: '13px' }}>
                      Xem chi tiết thùng ›
                    </Link>
                  )}
                />
              )
            })}
            {items.map(b => {
              const s = binStatus(b)
              const c = STATUS_COLORS[s.key] || STATUS_COLORS.none
              const isFocus = focusBin?.id === b.id
              return (
                <CircleMarker
                  key={b.id}
                  center={[b.lat, b.lng]}
                  radius={isFocus ? 13 : 9}
                  pathOptions={{
                    color: c.border,
                    fillColor: c.fill,
                    fillOpacity: 0.9,
                    weight: isFocus ? 3 : 2,
                  }}
                >
                  <Popup>
                    <div style={{ minWidth: '160px', lineHeight: 1.5 }}>
                      {b.photo_url && (
                        <img src={b.photo_url} alt={b.name} style={{ width: '100%', maxHeight: '100px', objectFit: 'cover', borderRadius: '4px', marginBottom: '6px' }} />
                      )}
                      <b style={{ color: 'var(--blue)', fontSize: '14px' }}>{b.name}</b> <small>({b.code})</small><br />
                      <span style={{ fontSize: '12px', color: '#6b7280' }}>{b.address}</span>
                      <div style={{ margin: '6px 0' }}>
                        <span className={`badge ${s.key}`}>{s.label}</span>
                        {b.state?.fill_pct != null && s.key !== 'none' && ` ${Math.round(b.state.fill_pct)}%`}
                      </div>
                      {isCollectedPendingSensor(b) && (
                        <div style={{ fontSize: '11px', color: '#0284c7', marginBottom: '6px', fontWeight: 500 }}>
                          Đã thu gom, chờ cảm biến xác nhận
                        </div>
                      )}
                      <Link to={`/bins/${b.id}`} style={{ color: 'var(--blue)', fontWeight: 500, fontSize: '13px' }}>
                        Xem chi tiết thùng ›
                      </Link>
                    </div>
                  </Popup>
                </CircleMarker>
              )
            })}
          </MapContainer>
          <div style={{ marginTop: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <span style={{ fontSize: '13px', color: '#6b7280' }}>
              Hiển thị <b>{items.length}</b> thùng rác
              {showRoutes && visibleRoutes.length > 0 && ` · ${visibleRoutes.length} tuyến thu gom`}
              {focusBin && ` (Đang chọn ${focusBin.code})`}
            </span>
            {isAdmin && <button className="btn blue" onClick={() => setModal({})}>THÊM THÙNG RÁC</button>}
          </div>
        </div>
      )}
      {modal && <BinModal key={modal.id || 'new'} bin={modal.id ? modal : null} onClose={() => setModal(null)} />}
    </>
  )
}
