import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Route, BarChart3 } from 'lucide-react'
import { api, fetchAllRoutes, fetchAllUsers } from '../api'
import { ROUTE_STATUS_META, formatDistanceKm } from '../components/RouteMapLayer'
import { fmt, vnDate } from '../util'

const STOP_STATUS_META = {
  pending: { label: 'Chờ thu', color: '#8a5a00', bg: '#fff4d6' },
  collected: { label: 'Đã thu', color: '#1b6e2c', bg: '#e3f4e6' },
  skipped: { label: 'Bỏ qua', color: '#b71c1c', bg: '#fde8e8' },
}

// Backend trả mức giảm so với baseline: dương = giảm, âm = tăng
const fmtPct = (v) => v == null ? '—' : v === 0 ? '0%' : v > 0 ? `giảm ${v.toFixed(1)}%` : `tăng ${(-v).toFixed(1)}%`
const pctColor = (v) => v == null ? '#6b7280' : v >= 0 ? '#2e7d32' : '#c62828'

function AssignModal({ route, onClose }) {
  const qc = useQueryClient()
  const [workerId, setWorkerId] = useState(route.assigned_worker_id || '')
  const { data: collectorsData, isLoading } = useQuery({
    queryKey: ['users', 'role=collector&status=active'],
    queryFn: () => fetchAllUsers('role=collector&status=active'),
  })
  const collectors = collectorsData?.items || []

  const assign = useMutation({
    mutationFn: () => api('PATCH', `/routes/${route.id}/status`, {
      status: 'assigned',
      assigned_worker_id: workerId,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['routes'] })
      onClose()
    },
  })

  return (
    <div className="overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <h3>{route.status === 'planned' ? 'Giao tuyến thu gom' : 'Giao lại tuyến thu gom'}</h3>
        <p className="hint">
          Tuyến <b>{route.id}</b> · Ngày {route.service_date} · {route.stop_count} điểm ({formatDistanceKm(route.planned_distance_m)})
        </p>
        {isLoading ? (
          <p className="empty">Đang tải danh sách nhân viên thu gom…</p>
        ) : collectors.length === 0 ? (
          <p className="err">Chưa có nhân viên thu gom (collector) đang hoạt động. Vui lòng tạo tài khoản trong mục Quản lý người dùng.</p>
        ) : (
          <label>Chọn nhân viên thu gom
            <select value={workerId} onChange={e => setWorkerId(e.target.value)}>
              <option value="">-- Chọn nhân viên --</option>
              {collectors.map(c => (
                <option key={c.id} value={c.id}>
                  {c.display_name} ({c.email})
                </option>
              ))}
            </select>
          </label>
        )}
        {assign.error && <p className="err" style={{ margin: 0 }}>{assign.error.message}</p>}
        <div className="actions">
          <button type="button" className="btn red" onClick={onClose}>HỦY</button>
          <button
            type="button"
            className="btn blue"
            disabled={assign.isPending || !workerId}
            onClick={() => assign.mutate()}
          >
            {assign.isPending ? 'ĐANG LƯU…' : 'XÁC NHẬN'}
          </button>
        </div>
      </div>
    </div>
  )
}

function StopsModal({ route, onClose }) {
  const meta = ROUTE_STATUS_META[route.status] || ROUTE_STATUS_META.planned
  return (
    <div className="overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ width: 'min(680px, 100%)' }}>
        <h3>Chi tiết tuyến {route.id}</h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', fontSize: '13px', color: '#4b5563' }}>
          <span>Ngày: <b>{route.service_date}</b></span>
          <span>Nhân viên: <b>{route.assigned_worker_name || 'Chưa giao'}</b></span>
          <span>Trạng thái: <b style={{ color: meta.color }}>{meta.label}</b></span>
          <span>Số chuyến: <b>{route.trip_count ?? 1}</b></span>
          <span>Cách tính: <b>{route.distance_method === 'road' ? 'Đường bộ (OSRM)' : 'Đường chim bay'}</b></span>
        </div>
        <div style={{ maxHeight: '340px', overflow: 'auto', border: '1px solid var(--line)', borderRadius: '6px' }}>
          <table className="tbl">
            <thead>
              <tr>
                <th>STT</th>
                <th>Thùng</th>
                <th>Mức đầy lúc lập</th>
                <th>Trạng thái</th>
                <th>Hoàn thành / Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              {(route.stops || []).map(s => {
                const sm = STOP_STATUS_META[s.status] || STOP_STATUS_META.pending
                return (
                  <tr key={s.stop_order}>
                    <td><b>#{s.stop_order}</b></td>
                    <td><Link to={`/bins/${s.bin_id}`} onClick={onClose}>{s.bin_id}</Link></td>
                    <td>{s.planned_fill_pct != null ? `${Math.round(s.planned_fill_pct)}%` : '—'}</td>
                    <td>
                      <span style={{ background: sm.bg, color: sm.color, padding: '2px 8px', borderRadius: '10px', fontSize: '12px', fontWeight: 600 }}>
                        {sm.label}
                      </span>
                    </td>
                    <td style={{ fontSize: '12px', color: '#6b7280' }}>
                      {s.completed_at ? fmt(s.completed_at) : (s.skip_reason ? `Bỏ qua: ${s.skip_reason}` : '—')}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="actions">
          <button type="button" className="btn blue" onClick={onClose}>ĐÓNG</button>
        </div>
      </div>
    </div>
  )
}

function RoutesListTab() {
  const qc = useQueryClient()
  const [dateFilter, setDateFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [assignRoute, setAssignRoute] = useState(null)
  const [detailRoute, setDetailRoute] = useState(null)
  const [notice, setNotice] = useState('')
  const [errMsg, setErrMsg] = useState('')

  const queryStr = [
    dateFilter ? `service_date=${dateFilter}` : '',
    statusFilter ? `status=${statusFilter}` : '',
  ].filter(Boolean).join('&')

  const { data, isLoading, error } = useQuery({
    queryKey: ['routes', queryStr],
    queryFn: () => fetchAllRoutes(queryStr),
    refetchInterval: 30000,
  })

  const generateRoutes = useMutation({
    mutationFn: () => api('POST', '/routes/generate'),
    onSuccess: (res) => {
      setErrMsg('')
      const created = res?.items || []
      setNotice(created.length > 0 ? `Đã tạo ${created.length} tuyến thu gom mới.` : 'Không có thùng nào cần lập tuyến thêm.')
      qc.invalidateQueries({ queryKey: ['routes'] })
    },
    onError: (err) => { setNotice(''); setErrMsg(`Lỗi lập tuyến: ${err.message}`) },
  })

  const cancelRoute = useMutation({
    mutationFn: (id) => api('PATCH', `/routes/${id}/status`, { status: 'cancelled' }),
    onSuccess: () => {
      setErrMsg('')
      setNotice('Đã hủy tuyến. Các thùng chưa thu sẽ được đưa vào lần lập tuyến tiếp theo.')
      qc.invalidateQueries({ queryKey: ['routes'] })
    },
    onError: (err) => { setNotice(''); setErrMsg(err.message) },
  })

  const items = data?.items || []

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
        <div className="row" style={{ maxWidth: '460px', flex: 1 }}>
          <label>Ngày phục vụ
            <input type="date" value={dateFilter} onChange={e => setDateFilter(e.target.value)} />
          </label>
          <label>Trạng thái
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="">Tất cả trạng thái</option>
              <option value="planned">Chờ giao (planned)</option>
              <option value="assigned">Đã giao (assigned)</option>
              <option value="in_progress">Đang thu (in_progress)</option>
              <option value="completed">Hoàn thành (completed)</option>
              <option value="cancelled">Đã hủy (cancelled)</option>
            </select>
          </label>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {(dateFilter || statusFilter) && (
            <button type="button" className="mini" style={{ padding: '9px 12px' }} onClick={() => { setDateFilter(''); setStatusFilter('') }}>
              Xóa lọc
            </button>
          )}
          <button
            type="button"
            className="btn blue"
            disabled={generateRoutes.isPending}
            onClick={() => { setNotice(''); setErrMsg(''); generateRoutes.mutate() }}
          >
            {generateRoutes.isPending ? 'ĐANG LẬP TUYẾN…' : 'TẠO TUYẾN NGAY'}
          </button>
        </div>
      </div>

      {notice && <p className="hint" style={{ color: '#2e7d32', marginBottom: '10px', fontWeight: 500 }}>{notice}</p>}
      {errMsg && <p className="err" style={{ marginTop: 0 }}>{errMsg}</p>}

      {isLoading ? (
        <p className="empty">Đang tải danh sách tuyến thu gom…</p>
      ) : error ? (
        <p className="err">Không tải được danh sách tuyến: {error.message}</p>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>Mã tuyến</th>
              <th>Ngày</th>
              <th>Nhân viên thu gom</th>
              <th>Tiến độ</th>
              <th>Quãng đường (KH / TT / Baseline)</th>
              <th>Trạng thái</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {items.map(r => {
              const meta = ROUTE_STATUS_META[r.status] || ROUTE_STATUS_META.planned
              const canAssign = r.status === 'planned' || r.status === 'assigned'
              const canCancel = r.status !== 'completed' && r.status !== 'cancelled'
              return (
                <tr key={r.id}>
                  <td>
                    <button type="button" className="link" style={{ padding: 0, fontWeight: 600 }} onClick={() => setDetailRoute(r)}>
                      {r.id}
                    </button>
                    <div style={{ fontSize: '11px', color: '#6b7280' }}>
                      {r.distance_method === 'road' ? 'Đường bộ' : 'Đường chim bay'} · {r.trip_count ?? 1} chuyến
                    </div>
                  </td>
                  <td>{r.service_date}</td>
                  <td>{r.assigned_worker_name || <span style={{ color: '#9ca3af' }}>Chưa giao</span>}</td>
                  <td><b>{r.collected_count}/{r.stop_count}</b> điểm</td>
                  <td style={{ fontSize: '13px' }}>
                    <div>KH: <b>{formatDistanceKm(r.planned_distance_m)}</b></div>
                    <div style={{ fontSize: '12px', color: '#6b7280' }}>
                      TT: {r.actual_distance_m != null ? formatDistanceKm(r.actual_distance_m) : '—'} · BL: {formatDistanceKm(r.baseline_distance_m)}
                    </div>
                  </td>
                  <td>
                    <span style={{ display: 'inline-block', background: meta.bg, color: meta.color, padding: '3px 10px', borderRadius: '12px', fontSize: '12px', fontWeight: 600 }}>
                      {meta.label}
                    </span>
                  </td>
                  <td>
                    <button type="button" className="mini" onClick={() => setDetailRoute(r)}>Chi tiết</button>
                    {canAssign && (
                      <button type="button" className="mini" style={{ color: 'var(--blue)' }} onClick={() => setAssignRoute(r)}>
                        {r.status === 'planned' ? 'Giao tuyến' : 'Giao lại'}
                      </button>
                    )}
                    {canCancel && (
                      <button
                        type="button"
                        className="mini"
                        style={{ color: 'var(--red)' }}
                        disabled={cancelRoute.isPending}
                        onClick={() => window.confirm(`Hủy tuyến ${r.id}? Các thùng chưa thu sẽ được đưa lại vào lần lập tuyến sau.`) && cancelRoute.mutate(r.id)}
                      >
                        Hủy
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
            {items.length === 0 && (
              <tr><td colSpan={7} className="empty">Chưa có tuyến thu gom nào.</td></tr>
            )}
          </tbody>
        </table>
      )}

      {assignRoute && <AssignModal route={assignRoute} onClose={() => setAssignRoute(null)} />}
      {detailRoute && <StopsModal route={detailRoute} onClose={() => setDetailRoute(null)} />}
    </>
  )
}

function RouteReportsTab() {
  const [from, setFrom] = useState(vnDate(new Date(Date.now() - 30 * 86400e3)))
  const [to, setTo] = useState(vnDate())

  const { data, isLoading, error } = useQuery({
    queryKey: ['reports-routes', from, to],
    queryFn: () => api('GET', `/reports/routes?from=${from}&to=${to}`),
  })

  const items = data?.items || []
  const sum = data?.summary || null
  // summary không có số điểm, cộng từ từng ngày
  const collected = items.reduce((a, d) => a + d.collected_count, 0)
  const stops = items.reduce((a, d) => a + d.stop_count, 0)

  return (
    <>
      <div className="row filter">
        <label>Từ ngày<input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} /></label>
        <label>Đến ngày<input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} /></label>
      </div>

      {isLoading ? (
        <p className="empty">Đang tải báo cáo tuyến…</p>
      ) : error ? (
        <p className="err">Không tải được báo cáo: {error.message}</p>
      ) : (
        <>
          {sum && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '16px' }}>
              <div className="box">
                <div className="hint">Tuyến hoàn thành</div>
                <div style={{ fontSize: '22px', fontWeight: 700, color: 'var(--blue)', marginTop: '4px' }}>
                  {sum.route_count} <small style={{ fontSize: '13px', fontWeight: 400, color: '#6b7280' }}>({sum.day_count} ngày)</small>
                </div>
                <div className="hint" style={{ marginTop: '4px' }}>{collected}/{stops} điểm đã thu</div>
              </div>
              <div className="box">
                <div className="hint">Quãng đường kế hoạch</div>
                <div style={{ fontSize: '22px', fontWeight: 700, color: '#1f2937', marginTop: '4px' }}>
                  {formatDistanceKm(sum.planned_distance_m)}
                </div>
                <div className="hint" style={{ marginTop: '4px', color: pctColor(sum.planned_reduction_pct), fontWeight: 600 }}>
                  So với baseline: {fmtPct(sum.planned_reduction_pct)}
                </div>
              </div>
              <div className="box">
                <div className="hint">Quãng đường thực tế</div>
                <div style={{ fontSize: '22px', fontWeight: 700, color: '#1f2937', marginTop: '4px' }}>
                  {sum.actual_distance_m != null ? formatDistanceKm(sum.actual_distance_m) : '—'}
                </div>
                <div className="hint" style={{ marginTop: '4px' }}>
                  {sum.actual_reduction_pct != null
                    ? <span style={{ color: pctColor(sum.actual_reduction_pct), fontWeight: 600 }}>So với baseline: {fmtPct(sum.actual_reduction_pct)}</span>
                    : 'Chưa đủ dữ liệu km thực tế'}
                </div>
              </div>
              <div className="box">
                <div className="hint">Số chuyến (KH / Baseline)</div>
                <div style={{ fontSize: '22px', fontWeight: 700, color: '#1f2937', marginTop: '4px' }}>
                  {sum.planned_trips} / {sum.baseline_trips}
                </div>
                <div className="hint" style={{ marginTop: '4px', color: pctColor(sum.trip_reduction_pct), fontWeight: 600 }}>
                  So với baseline: {fmtPct(sum.trip_reduction_pct)}
                </div>
              </div>
            </div>
          )}

          <table className="tbl">
            <thead>
              <tr>
                <th>Ngày</th>
                <th>Số tuyến</th>
                <th>Điểm thu</th>
                <th>Km kế hoạch</th>
                <th>Km thực tế</th>
                <th>Km baseline</th>
                <th>KH so với baseline</th>
                <th>TT so với baseline</th>
                <th>Chuyến (KH/BL)</th>
              </tr>
            </thead>
            <tbody>
              {items.map(d => (
                <tr key={d.service_date}>
                  <td><b>{d.service_date}</b></td>
                  <td>{d.route_count}</td>
                  <td>{d.collected_count}/{d.stop_count}</td>
                  <td>{formatDistanceKm(d.planned_distance_m)}</td>
                  <td>{d.actual_distance_m != null ? formatDistanceKm(d.actual_distance_m) : '—'}</td>
                  <td>{formatDistanceKm(d.baseline_distance_m)}</td>
                  <td style={{ color: pctColor(d.planned_reduction_pct), fontWeight: 600 }}>{fmtPct(d.planned_reduction_pct)}</td>
                  <td style={{ color: pctColor(d.actual_reduction_pct), fontWeight: d.actual_reduction_pct != null ? 600 : 400 }}>
                    {fmtPct(d.actual_reduction_pct)}
                  </td>
                  <td>{d.planned_trips} / {d.baseline_trips} ({fmtPct(d.trip_reduction_pct)})</td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr><td colSpan={9} className="empty">Chưa có tuyến hoàn thành trong khoảng ngày đã chọn.</td></tr>
              )}
            </tbody>
          </table>
          <p className="hint" style={{ marginTop: '10px' }}>
            Báo cáo chỉ tính các tuyến đã hoàn thành (completed). Km thực tế chỉ hiển thị khi mọi tuyến trong ngày đều đã nhập quãng đường thực tế.
          </p>
        </>
      )}
    </>
  )
}

export default function RoutesPage() {
  const [tab, setTab] = useState('list') // 'list' | 'reports'
  return (
    <>
      <div className="tabs" style={{ marginBottom: '16px' }}>
        <button className={tab === 'list' ? 'on' : ''} onClick={() => setTab('list')}><Route size={15} /> Danh sách &amp; Điều phối tuyến</button>
        <button className={tab === 'reports' ? 'on' : ''} onClick={() => setTab('reports')}><BarChart3 size={15} /> Báo cáo hiệu quả tuyến</button>
      </div>
      {tab === 'list' ? <RoutesListTab /> : <RouteReportsTab />}
    </>
  )
}
