import { useEffect, useMemo } from 'react'
import { Polyline, Marker, Popup, useMap } from 'react-leaflet'
import L from 'leaflet'

export const ROUTE_COLORS = ['#1565c0', '#7b1fa2', '#00838f', '#d84315', '#2e7d32', '#ad1457']

export const ROUTE_STATUS_META = {
  planned: { label: 'Chờ giao', bg: '#f3f4f6', color: '#374151' },
  assigned: { label: 'Đã giao', bg: '#dbeafe', color: '#1d4ed8' },
  in_progress: { label: 'Đang chạy', bg: '#fef3c7', color: '#b45309' },
  completed: { label: 'Hoàn thành', bg: '#dcfce7', color: '#15803d' },
  cancelled: { label: 'Đã hủy', bg: '#fee2e2', color: '#b91c1c' },
}

export const STOP_STATUS_LABEL = {
  pending: 'Chờ thu gom',
  collected: 'Đã thu gom',
  skipped: 'Đã bỏ qua',
}

export function formatDistanceKm(meters) {
  if (meters == null || Number.isNaN(meters)) return '—'
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(2)} km`
}

/**
 * Convert GeoJSON LineString coordinates ([lng, lat]) to Leaflet LatLng pairs ([lat, lng]).
 */
export function toLatLngs(geometry) {
  const coords = geometry?.coordinates
  if (!Array.isArray(coords)) return []
  return coords
    .filter(pt => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
    .map(([lng, lat]) => [lat, lng])
}

/**
 * Fallback polyline coordinates if geometry is still loading: depot -> stops -> depot.
 */
export function fallbackRouteLatLngs(route) {
  if (!route?.depot || !Array.isArray(route.stops)) return []
  const pts = [
    [route.depot.lat, route.depot.lng],
    ...route.stops.map(s => [s.lat, s.lng]),
    [route.depot.lat, route.depot.lng],
  ]
  return pts.filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng))
}

export function createDepotIcon() {
  return L.divIcon({
    className: 'sw-depot-pin',
    html: `<div style="
      background:#111827;
      color:#ffffff;
      width:30px;
      height:30px;
      border-radius:8px;
      border:2px solid #ffffff;
      box-shadow:0 3px 10px rgba(0,0,0,0.35);
      display:flex;
      align-items:center;
      justify-content:center;
      font-size:15px;
    " title="Bãi tập kết">🏭</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  })
}

export function createStopBadgeIcon(order, color, status) {
  const bg = status === 'collected' ? '#16a34a' : status === 'skipped' ? '#6b7280' : color
  const text = status === 'collected' ? `✓${order}` : String(order)
  return L.divIcon({
    className: 'sw-stop-badge-pin',
    html: `<div style="
      background:${bg};
      color:#ffffff;
      min-width:22px;
      height:22px;
      padding:0 5px;
      border-radius:11px;
      border:2px solid #ffffff;
      box-shadow:0 2px 6px rgba(0,0,0,0.35);
      font-size:11px;
      font-weight:700;
      display:flex;
      align-items:center;
      justify-content:center;
      line-height:1;
    ">${text}</div>`,
    iconSize: [22, 22],
    iconAnchor: [-4, 18],
  })
}

export function RouteBoundsFitter({ positions, fitKey }) {
  const map = useMap()
  useEffect(() => {
    if (!fitKey || !positions || positions.length < 2) return
    const bounds = L.latLngBounds(positions)
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [44, 44], maxZoom: 16 })
    }
  }, [fitKey, map])
  return null
}

/**
 * Renders one collection route on a react-leaflet MapContainer:
 * - Road or straight Polyline from GET /routes/{id}/geometry
 * - Depot marker (optional)
 * - Numbered stop badges showing visit order (1, 2, 3...)
 */
export default function RouteMapLayer({
  route,
  geometry,
  color = ROUTE_COLORS[0],
  showDepot = true,
  showStops = true,
  onStopSelect,
  renderStopLink,
}) {
  const positions = useMemo(() => {
    const geomPts = toLatLngs(geometry)
    return geomPts.length > 1 ? geomPts : fallbackRouteLatLngs(route)
  }, [geometry, route])

  const isStraight = (geometry?.source || route?.distance_method) === 'straight'
  const depotIcon = useMemo(() => createDepotIcon(), [])

  if (!route) return null

  return (
    <>
      {positions.length > 1 && (
        <Polyline
          positions={positions}
          pathOptions={{
            color,
            weight: 4.5,
            opacity: 0.85,
            dashArray: isStraight ? '8, 8' : undefined,
          }}
        >
          <Popup>
            <div style={{ fontSize: 13, lineHeight: 1.5 }}>
              <b>Tuyến {route.id}</b><br />
              Người thu gom: {route.assigned_worker_name || 'Chưa giao'}<br />
              Tiến độ: {route.collected_count}/{route.stop_count} điểm<br />
              Quãng đường: {formatDistanceKm(route.planned_distance_m)} ({isStraight ? 'Đường chim bay' : 'Đường bộ OSRM'})
            </div>
          </Popup>
        </Polyline>
      )}

      {showDepot && route.depot?.lat != null && route.depot?.lng != null && (
        <Marker position={[route.depot.lat, route.depot.lng]} icon={depotIcon}>
          <Popup>
            <div style={{ fontSize: 13, lineHeight: 1.5 }}>
              <b>🏭 Bãi tập kết</b><br />
              Tọa độ: {route.depot.lat.toFixed(5)}, {route.depot.lng.toFixed(5)}<br />
              Điểm xuất phát &amp; kết thúc tuyến
            </div>
          </Popup>
        </Marker>
      )}

      {showStops && Array.isArray(route.stops) && route.stops.map(stop => {
        if (stop.lat == null || stop.lng == null) return null
        return (
          <Marker
            key={`${route.id}-stop-${stop.stop_order}`}
            position={[stop.lat, stop.lng]}
            icon={createStopBadgeIcon(stop.stop_order, color, stop.status)}
            eventHandlers={onStopSelect ? { click: () => onStopSelect(stop) } : undefined}
          >
            <Popup>
              <div style={{ fontSize: 13, lineHeight: 1.5, minWidth: 165 }}>
                <b>Điểm dừng #{stop.stop_order} · {stop.bin_id}</b><br />
                Tuyến: <span style={{ color }}>{route.id}</span><br />
                Trạng thái: <b>{STOP_STATUS_LABEL[stop.status] || stop.status}</b><br />
                Mức đầy lúc lập: {stop.planned_fill_pct != null ? `${Math.round(stop.planned_fill_pct)}%` : '—'}
                {renderStopLink ? <div style={{ marginTop: 6 }}>{renderStopLink(stop)}</div> : null}
              </div>
            </Popup>
          </Marker>
        )
      })}
    </>
  )
}
