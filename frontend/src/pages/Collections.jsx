import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { fetchAllCollectionEvents } from '../api'
import { WASTE } from './Bins'
import { fmt, iso, vnDate } from '../util'

const WEIGHT_SOURCE = {
  scale: 'Cân điện tử',
  manual: 'Nhập tay',
  unknown: 'Không cân',
}

export default function Collections() {
  const [binId, setBinId] = useState('')
  const [from, setFrom] = useState(vnDate(new Date(Date.now() - 30 * 86400e3)))
  const [to, setTo] = useState(vnDate())

  const queryStr = [
    binId.trim() ? `bin_id=${encodeURIComponent(binId.trim())}` : '',
    from ? `from=${encodeURIComponent(iso(new Date(from + 'T00:00:00+07:00')))}` : '',
    to ? `to=${encodeURIComponent(iso(new Date(to + 'T23:59:59+07:00')))}` : '',
  ].filter(Boolean).join('&')

  const { data, isLoading, error } = useQuery({
    queryKey: ['collection-events', queryStr],
    queryFn: () => fetchAllCollectionEvents(queryStr),
    refetchInterval: 30000,
  })

  const items = data?.items || []

  return (
    <>
      <div className="row filter" style={{ maxWidth: '640px', alignItems: 'flex-end' }}>
        <label>Mã thùng
          <input
            value={binId}
            onChange={e => setBinId(e.target.value)}
            placeholder="Ví dụ: WB-101"
          />
        </label>
        <label>Từ ngày
          <input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} />
        </label>
        <label>Đến ngày
          <input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} />
        </label>
      </div>

      {isLoading ? (
        <p className="empty">Đang tải lịch sử thu gom…</p>
      ) : error ? (
        <p className="err">Không tải được lịch sử thu gom: {error.message}</p>
      ) : (
        <>
          <table className="tbl">
            <thead>
              <tr>
                <th>Thời gian thu</th>
                <th>Thùng</th>
                <th>Nhân viên thu gom</th>
                <th>Tuyến</th>
                <th>Loại rác</th>
                <th>Khối lượng</th>
                <th>Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              {items.map(e => (
                <tr key={e.id}>
                  <td>{fmt(e.completed_at)}</td>
                  <td><Link to={`/bins/${e.bin_id}`}><b>{e.bin_id}</b></Link></td>
                  <td>{e.worker_name || e.worker_id || '—'}</td>
                  <td>
                    {e.route_id
                      ? <span>{e.route_id}{e.stop_order != null ? ` (#${e.stop_order})` : ''}</span>
                      : <span style={{ color: '#9ca3af' }}>Ngoài tuyến</span>}
                  </td>
                  <td>{WASTE[e.waste_type] || e.waste_type || '—'}</td>
                  <td>
                    {e.measured_weight_kg != null
                      ? <><b>{e.measured_weight_kg} kg</b> <small style={{ color: '#6b7280' }}>({WEIGHT_SOURCE[e.weight_source] || e.weight_source})</small></>
                      : <span style={{ color: '#9ca3af' }}>Chưa cân</span>}
                  </td>
                  <td style={{ color: '#6b7280', fontSize: '13px' }}>{e.note || '—'}</td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr><td colSpan={7} className="empty">Chưa có lượt thu gom nào trong khoảng thời gian đã chọn.</td></tr>
              )}
            </tbody>
          </table>
          <p className="hint" style={{ marginTop: '10px' }}>
            Hiển thị {items.length} lượt thu gom gần nhất (mới nhất trước).
          </p>
        </>
      )}
    </>
  )
}
