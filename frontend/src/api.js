import { preparePhotoFile } from './util'

const BASE = import.meta.env.VITE_API_BASE || '/api/v1'
const MOCK = import.meta.env.VITE_USE_MOCK === 'true'

export const auth = {
  get token() { return localStorage.getItem('sw_token') },
  get user() { try { return JSON.parse(localStorage.getItem('sw_user')) } catch { return null } },
  get isAdmin() { return this.user?.roles?.includes('admin') ?? false },
  get isCollector() { return this.user?.roles?.includes('collector') ?? false },
  set(t, u) { localStorage.setItem('sw_token', t); localStorage.setItem('sw_user', JSON.stringify(u)) },
  clear() { localStorage.removeItem('sw_token'); localStorage.removeItem('sw_user') },
}

// Lỗi backend: {code, message, request_id, details} -> ném Error có status/code/details
export async function api(method, path, body, headers = {}) {
  if (MOCK) return mock(method, path, body, headers)
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth.token ? { Authorization: `Bearer ${auth.token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 401 && path !== '/auth/login') {
    auth.clear()
    location.assign(location.pathname.startsWith('/m') ? '/m/login' : '/login')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw Object.assign(new Error(data?.message || res.statusText), { status: res.status, code: data?.code, details: data?.details })
  return data
}

// Lặp theo next_cursor tới khi null để lấy đầy đủ thùng rác (tránh sót khi > 100 thùng)
export async function fetchAllBins(query = 'status=active') {
  let allItems = []
  let cursor = null
  for (let page = 0; page < 20; page++) {
    const sep = query ? (query.includes('?') ? '&' : '&') : ''
    const q = `${query ? query + sep : ''}limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`
    const res = await api('GET', `/bins${q ? '?' + q.replace(/^\?+/, '') : ''}`)
    const list = res?.items || []
    allItems = [...allItems, ...list]
    if (!res?.next_cursor || list.length < 100) break
    cursor = res.next_cursor
  }
  return { items: allItems }
}

export async function fetchAllRoutes(query = '') {
  let allItems = []
  let cursor = null
  for (let page = 0; page < 10; page++) {
    const q = `${query ? query + '&' : ''}limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`
    const res = await api('GET', `/routes${q ? '?' + q : ''}`)
    const list = res?.items || []
    allItems = [...allItems, ...list]
    if (!res?.next_cursor || list.length < 100) break
    cursor = res.next_cursor
  }
  return { items: allItems }
}

export async function fetchAllUsers(query = '') {
  let allItems = []
  let cursor = null
  for (let page = 0; page < 10; page++) {
    const q = `${query ? query + '&' : ''}limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`
    const res = await api('GET', `/users${q ? '?' + q : ''}`)
    const list = res?.items || []
    allItems = [...allItems, ...list]
    if (!res?.next_cursor || list.length < 100) break
    cursor = res.next_cursor
  }
  return { items: allItems }
}

export async function fetchAllCollectionEvents(query = '') {
  let allItems = []
  let cursor = null
  for (let page = 0; page < 10; page++) {
    const q = `${query ? query + '&' : ''}limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`
    const res = await api('GET', `/collection-events${q ? '?' + q : ''}`)
    const list = res?.items || []
    allItems = [...allItems, ...list]
    if (!res?.next_cursor || list.length < 100) break
    cursor = res.next_cursor
  }
  return { items: allItems }
}

// Mục 3.7b: PUT /bins/{id}/photo (multipart/form-data, field "photo", không tự đặt Content-Type)
export async function uploadBinPhoto(binId, rawFile) {
  const file = await preparePhotoFile(rawFile)
  if (MOCK) return mock('PUT', `/bins/${binId}/photo`, { file })
  const fd = new FormData()
  fd.append('photo', file)
  const res = await fetch(`${BASE}/bins/${encodeURIComponent(binId)}/photo`, {
    method: 'PUT',
    headers: auth.token ? { Authorization: `Bearer ${auth.token}` } : {},
    body: fd,
  })
  if (res.status === 401) {
    auth.clear()
    location.assign(location.pathname.startsWith('/m') ? '/m/login' : '/login')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const msg = res.status === 413 ? 'Ảnh quá lớn (tối đa 2 MB).' : (data?.message || res.statusText)
    throw Object.assign(new Error(msg), { status: res.status, code: data?.code, details: data?.details })
  }
  return data
}

export function deleteBinPhoto(binId) {
  return api('DELETE', `/bins/${encodeURIComponent(binId)}/photo`)
}

/* ---------- Dữ liệu giả, bám đúng đặc tả v0.1 ---------- */
const mk = (i, fill, alarm) => ({
  id: `WB-00${i}`, code: `WB-00${i}`, name: `Điểm ${i}`, address: `Ngõ ${i} Đại Cồ Việt`, ward_code: 'BK',
  waste_type: 'general', capacity_l: 240, status: 'active', lat: 21.005 + i * 0.0007, lng: 105.844 + i * 0.0005,
  photo_url: null,
  state: fill == null ? null : { device_id: `bin-00${i}`, fill_pct: fill, alarm_active: alarm, latest_quality: 'ok', fresh: true, sampled_at: new Date().toISOString(), last_collected_at: null },
})
let bins = [mk(1, 86.5, true), mk(2, 45, false), mk(3, 8, false), mk(4, null), mk(5, 92, true), mk(6, 60, false), mk(7, 15, false), mk(8, 70, false), mk(9, 5, false), mk(10, 33, false)]

let users = [
  { id: 'u1', email: 'admin@smartwaste.vn', display_name: 'Quản trị viên', roles: ['admin'], status: 'active', phone: '0901234567', last_login_at: new Date().toISOString(), created_at: '2026-10-01T08:00:00Z' },
  { id: 'u2', email: 'collector1@smartwaste.vn', display_name: 'Nguyễn Văn Gom', roles: ['collector'], status: 'active', phone: '0922382811', last_login_at: new Date(Date.now() - 7200e3).toISOString(), created_at: '2026-10-05T08:00:00Z' },
  { id: 'u3', email: 'collector2@smartwaste.vn', display_name: 'Trần Thị Thu', roles: ['collector'], status: 'active', phone: '0987654321', last_login_at: null, created_at: '2026-10-10T08:00:00Z' },
]

const dev = Object.fromEntries(bins.filter(b => b.state).map(b => [b.id, b.state.device_id]))
const devices = new Set(Object.values(dev))
const acked = new Set()
const err = (st, code, msg) => Object.assign(new Error(msg), { status: st, code })
const DEPOT = { lat: 21.0047, lng: 105.8431 }
const mkStop = (b, order) => ({
  stop_order: order,
  bin_id: b.id,
  lat: b.lat,
  lng: b.lng,
  planned_fill_pct: b.state?.fill_pct ?? 85,
  status: 'pending',
  completed_at: null,
  collection_event_id: null,
  skip_reason: null,
})

let routes = [
  {
    id: 'rt-20261129-0600-1',
    service_date: new Date().toISOString().slice(0, 10),
    status: 'assigned',
    assigned_worker_id: 'u2',
    assigned_worker_name: 'Nguyễn Văn Gom',
    depot: DEPOT,
    stops: [bins[0], bins[4], bins[7]].map((b, i) => mkStop(b, i + 1)),
    stop_count: 3,
    collected_count: 0,
    trip_count: 1,
    distance_method: 'road',
    planned_distance_m: 3420,
    baseline_distance_m: 11800,
    actual_distance_m: null,
    actual_distance_source: null,
    started_at: null,
    completed_at: null,
    created_by: 'system:route-worker',
    created_at: new Date(Date.now() - 3600e3).toISOString(),
  },
]

let collectionEvents = [
  {
    id: 'col-demo-1',
    bin_id: 'WB-001',
    worker_id: 'u2',
    worker_name: 'Nguyễn Văn Gom',
    route_id: 'rt-20261129-0600-1',
    stop_order: 1,
    completed_at: new Date(Date.now() - 7200e3).toISOString(),
    recorded_at: new Date(Date.now() - 7200e3).toISOString(),
    waste_type: 'general',
    measured_weight_kg: 42.5,
    weight_source: 'scale',
    fill_before_pct: 88,
    fill_after_pct: 5,
    note: 'Thu gom ca sáng',
  },
]

const alertsOf = () => bins.filter(x => x.state?.alarm_active).map(x => ({
  id: 'a' + x.id, type: 'full', status: acked.has('a' + x.id) ? 'acknowledged' : 'open', severity: 'warning', scope_type: 'bin',
  scope_id: x.id, bin_id: x.id, opened_at: new Date(Date.now() - 3600e3).toISOString(), acknowledged_at: null, acknowledged_by: null, resolved_at: null, resolve_reason: null,
}))

async function mock(m, p, b, h = {}) {
  await new Promise(r => setTimeout(r, 150))
  const [path, qs] = p.split('?'); const q = new URLSearchParams(qs); const seg = path.split('/')
  if (path === '/auth/login') {
    const isCollector = b?.email?.toLowerCase().includes('collector') || b?.email?.toLowerCase().includes('thugom')
    return {
      access_token: 'mock',
      token_type: 'bearer',
      expires_in: 28800,
      user: isCollector
        ? { id: 'u2', display_name: 'Nguyễn Văn Gom', phone: '09223828', roles: ['collector'] }
        : { id: 'u1', display_name: 'Quản trị viên', roles: ['admin'] },
    }
  }
  if (path === '/auth/me') return auth.user || { id: 'u1', display_name: 'Quản trị viên', roles: ['admin'] }
  if (path === '/auth/change-password') {
    if (!b?.current_password) throw err(422, 'VALIDATION', 'Vui lòng nhập mật khẩu hiện tại')
    if (!b?.new_password || b.new_password.length < 8) throw err(422, 'VALIDATION', 'Mật khẩu mới phải có ít nhất 8 ký tự')
    return { ok: true }
  }
  if (path === '/bins' && m === 'GET') return { items: bins.filter(x => x.status !== 'retired'), next_cursor: null }
  if (path === '/bins' && m === 'POST') {
    if (bins.some(x => x.code === b.code)) throw err(409, 'CONFLICT', 'Mã thùng đã tồn tại')
    const n = { ...b, id: b.code, status: 'active', lat: b.location.coordinates[1], lng: b.location.coordinates[0], state: null }
    bins = [...bins, n]; return n
  }
  if (seg[1] === 'bins' && seg[2]) {
    const bin = bins.find(x => x.id === seg[2])
    if (!bin) throw err(404, 'NOT_FOUND', 'Không tìm thấy thùng')
    if (!seg[3] && m === 'GET') return { ...bin, notes: '', device: dev[bin.id] ? { id: dev[bin.id], lifecycle: 'active', enabled: true } : null, open_alerts: alertsOf().filter(a => a.bin_id === bin.id && (a.status === 'open' || a.status === 'acknowledged')) }
    if (!seg[3] && m === 'PATCH') {
      const lat = b.location?.coordinates?.[1], lng = b.location?.coordinates?.[0]
      bins = bins.map(x => x.id === bin.id ? { ...x, ...b, ...(lat ? { lat, lng } : {}) } : x)
      return bins.find(x => x.id === bin.id)
    }
    if (seg[3] === 'telemetry') {
      if (!dev[bin.id]) return { items: [], next_cursor: null }
      const to = new Date(q.get('to')).getTime(), from = new Date(q.get('from')).getTime()
      const cursor = q.get('cursor') ? parseInt(q.get('cursor'), 10) : 0
      const total = 140, n = Math.min(100, Math.max(0, total - cursor))
      const step = (to - from) / total, base = bin.state?.fill_pct ?? 30
      const items = Array.from({ length: n }, (_, idx) => {
        const i = cursor + idx
        const bad = i % 23 === 7, fill = (base - i * 0.9 + 1000) % 100, t = new Date(to - i * step).toISOString()
        return { message_id: `m${i}`, sampled_at: t, received_at: t, reason: 'periodic', quality: bad ? 'no_echo' : 'ok', fill_pct: bad ? null : fill, distance_mm: null, alarm_active: !bad && fill >= 80, lid_open: false, rssi_dbm: -90, snr_db: 7, time_quality: 'ok' }
      })
      const nextCursor = cursor + n < total ? String(cursor + n) : null
      return { items, next_cursor: nextCursor }
    }
    if (seg[3] === 'photo' && m === 'PUT') {
      const f = b?.file
      if (!f) throw err(422, 'VALIDATION', 'Thiếu file ảnh')
      const url = URL.createObjectURL(f)
      bins = bins.map(x => x.id === bin.id ? { ...x, photo_url: url } : x)
      return { bin_id: bin.id, content_type: f.type || 'image/jpeg', size_bytes: f.size || 0, photo_url: url }
    }
    if (seg[3] === 'photo' && m === 'DELETE') {
      if (!bin.photo_url) throw err(404, 'NOT_FOUND', 'Thùng chưa có ảnh')
      bins = bins.map(x => x.id === bin.id ? { ...x, photo_url: null } : x)
      return null
    }
    if (seg[3] === 'assignments' && m === 'POST') {
      if (Object.entries(dev).some(([id, v]) => v === b.device_id && id !== bin.id)) throw err(409, 'CONFLICT', 'Thiết bị đang gắn với thùng khác')
      dev[bin.id] = b.device_id; bin.state = null
      return { bin_id: bin.id, device_id: b.device_id }
    }
  }
  if (path === '/devices' && m === 'POST') {
    if (!/^bin-\d{3,6}$/.test(b.id)) throw err(422, 'VALIDATION', 'Mã thiết bị phải dạng bin-001 (3 đến 6 chữ số)')
    if (devices.has(b.id)) throw err(409, 'CONFLICT', 'Mã thiết bị đã tồn tại')
    devices.add(b.id); return b
  }
  if (seg[1] === 'devices' && seg[3] === 'configs' && m === 'POST') {
    return { ok: true, ...b }
  }
  if (path === '/alerts' && m === 'GET') {
    const statuses = (q.get('status') || 'open').split(',').map(s => s.trim())
    return { items: alertsOf().filter(a => statuses.includes(a.status)), next_cursor: null }
  }
  if (seg[1] === 'alerts' && seg[3] === 'ack') {
    acked.add(seg[2]); return { ...alertsOf().find(a => a.id === seg[2]), status: 'acknowledged', acknowledged_at: new Date().toISOString() }
  }
  if (path === '/routes' && m === 'GET') {
    let list = routes.slice()
    const isAdminUser = auth.user?.roles?.includes('admin') ?? true
    if (!isAdminUser) list = list.filter(r => r.assigned_worker_id === (auth.user?.id || 'u2'))
    if (q.get('service_date')) list = list.filter(r => r.service_date === q.get('service_date'))
    if (q.get('status')) list = list.filter(r => r.status === q.get('status'))
    if (q.get('assigned_worker_id') && isAdminUser) list = list.filter(r => r.assigned_worker_id === q.get('assigned_worker_id'))
    return { items: list, next_cursor: null }
  }
  if (path === '/routes/generate' && m === 'POST') {
    const busyIds = new Set(
      routes
        .filter(r => ['planned', 'assigned', 'in_progress'].includes(r.status))
        .flatMap(r => r.stops.filter(s => s.status === 'pending').map(s => s.bin_id))
    )
    const needBins = bins.filter(x => x.status === 'active' && x.state && (x.state.alarm_active || (x.state.fill_pct ?? 0) >= 80) && !busyIds.has(x.id))
    if (needBins.length === 0) return { items: [] }
    const newRoute = {
      id: `rt-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(routes.length + 1).padStart(2, '0')}`,
      service_date: new Date().toISOString().slice(0, 10),
      status: 'assigned',
      assigned_worker_id: 'u2',
      assigned_worker_name: 'Nguyễn Văn Gom',
      depot: DEPOT,
      stops: needBins.map((x, idx) => mkStop(x, idx + 1)),
      stop_count: needBins.length,
      collected_count: 0,
      trip_count: 1,
      distance_method: 'road',
      planned_distance_m: 1500 + needBins.length * 650,
      baseline_distance_m: 11800,
      actual_distance_m: null,
      actual_distance_source: null,
      started_at: null,
      completed_at: null,
      created_by: auth.user?.id || 'u1',
      created_at: new Date().toISOString(),
    }
    routes = [newRoute, ...routes]
    return { items: [newRoute] }
  }
  if (seg[1] === 'routes' && seg[2]) {
    const route = routes.find(r => r.id === seg[2])
    if (!route) throw err(404, 'NOT_FOUND', 'Không tìm thấy tuyến')
    if (seg[3] === 'geometry' && m === 'GET') {
      const waypoints = [route.depot, ...route.stops, route.depot]
      const coordinates = []
      for (let i = 0; i < waypoints.length; i++) {
        const cur = waypoints[i]
        if (i > 0) {
          const prev = waypoints[i - 1]
          coordinates.push([cur.lng, prev.lat])
        }
        coordinates.push([cur.lng, cur.lat])
      }
      return { route_id: route.id, type: 'LineString', source: route.distance_method || 'road', coordinates }
    }
    if (seg[3] === 'status' && m === 'PATCH') {
      const nextStatus = b?.status
      const nowIso = new Date().toISOString()
      const worker = b?.assigned_worker_id ? users.find(u => u.id === b.assigned_worker_id) : null
      const updated = {
        ...route,
        status: nextStatus,
        ...(nextStatus === 'assigned' && b?.assigned_worker_id ? {
          assigned_worker_id: b.assigned_worker_id,
          assigned_worker_name: worker?.display_name || b.assigned_worker_id,
        } : {}),
        ...(nextStatus === 'in_progress' ? { started_at: nowIso } : {}),
        ...(nextStatus === 'completed' ? {
          completed_at: nowIso,
          actual_distance_m: b?.actual_distance_m ?? route.actual_distance_m,
          actual_distance_source: b?.actual_distance_source ?? route.actual_distance_source,
          stops: route.stops.map(s => s.status === 'pending' ? { ...s, status: 'skipped', skip_reason: b?.skip_reason || 'Bỏ qua' } : s),
        } : {}),
      }
      routes = routes.map(r => r.id === route.id ? updated : r)
      return updated
    }
  }
  if (path === '/users' && m === 'GET') {
    let list = users.slice()
    if (q.get('role')) list = list.filter(u => u.roles.includes(q.get('role')))
    if (q.get('status')) list = list.filter(u => u.status === q.get('status'))
    return { items: list, next_cursor: null }
  }
  if (path === '/users' && m === 'POST') {
    const email = (b?.email || '').trim().toLowerCase()
    if (!email || !b?.display_name) throw err(422, 'VALIDATION', 'Email và tên hiển thị là bắt buộc')
    if (!b?.password || b.password.length < 8 || b.password.length > 72) throw err(422, 'VALIDATION', 'Mật khẩu phải từ 8 đến 72 ký tự')
    if (!Array.isArray(b?.roles) || b.roles.length === 0) throw err(422, 'VALIDATION', 'Chọn ít nhất một vai trò')
    if (users.some(u => u.email.toLowerCase() === email)) throw err(409, 'CONFLICT', 'Email đã tồn tại')
    const nu = {
      id: `usr-${Date.now().toString(36)}`,
      email,
      display_name: b.display_name.trim(),
      roles: [...new Set(b.roles)],
      status: 'active',
      phone: b.phone || null,
      last_login_at: null,
      created_at: new Date().toISOString(),
    }
    users = [...users, nu]
    return nu
  }
  if (seg[1] === 'users' && seg[2] && m === 'PATCH') {
    const u = users.find(x => x.id === seg[2])
    if (!u) throw err(404, 'NOT_FOUND', 'Không tìm thấy tài khoản')
    if (!b || Object.keys(b).length === 0) throw err(422, 'VALIDATION', 'Không có trường nào thay đổi')
    if (u.id === (auth.user?.id || 'u1') && (b.status === 'disabled' || (b.roles && !b.roles.includes('admin')))) {
      throw err(409, 'CONFLICT', 'Không thể tự khóa hoặc tự bỏ quyền admin của chính mình')
    }
    const { password, ...rest } = b
    if (password !== undefined && (password.length < 8 || password.length > 72)) {
      throw err(422, 'VALIDATION', 'Mật khẩu phải từ 8 đến 72 ký tự')
    }
    const updated = { ...u, ...rest }
    users = users.map(x => x.id === u.id ? updated : x)
    return updated
  }
  if (path === '/reports/routes' && m === 'GET') {
    const fromD = q.get('from') || '2026-01-01'
    const toD = q.get('to') || '2099-12-31'
    const done = routes.filter(r => r.status === 'completed' && r.service_date >= fromD && r.service_date <= toD)
    const byDay = new Map()
    for (const r of done) {
      const cur = byDay.get(r.service_date) || {
        service_date: r.service_date, route_count: 0, stop_count: 0, collected_count: 0,
        planned_distance_m: 0, actual_distance_m: 0, all_actual: true,
        baseline_distance_m: r.baseline_distance_m || 11800, planned_trips: 0, baseline_trips: 2,
      }
      cur.route_count += 1
      cur.stop_count += r.stop_count || 0
      cur.collected_count += r.collected_count || 0
      cur.planned_distance_m += r.planned_distance_m || 0
      cur.planned_trips += r.trip_count || 1
      if (r.actual_distance_m == null) cur.all_actual = false
      else cur.actual_distance_m += r.actual_distance_m
      byDay.set(r.service_date, cur)
    }
    const items = Array.from(byDay.values()).sort((a, b) => a.service_date.localeCompare(b.service_date)).map(d => {
      const actual = d.all_actual ? d.actual_distance_m : null
      const pRed = d.baseline_distance_m ? ((d.baseline_distance_m - d.planned_distance_m) / d.baseline_distance_m) * 100 : null
      const aRed = actual != null && d.baseline_distance_m ? ((d.baseline_distance_m - actual) / d.baseline_distance_m) * 100 : null
      const tRed = d.baseline_trips ? ((d.baseline_trips - d.planned_trips) / d.baseline_trips) * 100 : null
      return {
        service_date: d.service_date, route_count: d.route_count, stop_count: d.stop_count, collected_count: d.collected_count,
        planned_distance_m: d.planned_distance_m, actual_distance_m: actual, baseline_distance_m: d.baseline_distance_m,
        planned_trips: d.planned_trips, baseline_trips: d.baseline_trips,
        planned_reduction_pct: pRed, actual_reduction_pct: aRed, trip_reduction_pct: tRed,
      }
    })
    const sum = items.reduce((acc, d) => ({
      day_count: acc.day_count + 1,
      route_count: acc.route_count + d.route_count,
      stop_count: acc.stop_count + d.stop_count,
      collected_count: acc.collected_count + d.collected_count,
      planned_distance_m: acc.planned_distance_m + d.planned_distance_m,
      actual_distance_m: acc.actual_distance_m != null && d.actual_distance_m != null ? acc.actual_distance_m + d.actual_distance_m : null,
      baseline_distance_m: acc.baseline_distance_m + d.baseline_distance_m,
      planned_trips: acc.planned_trips + d.planned_trips,
      baseline_trips: acc.baseline_trips + d.baseline_trips,
    }), { day_count: 0, route_count: 0, stop_count: 0, collected_count: 0, planned_distance_m: 0, actual_distance_m: items.length ? 0 : null, baseline_distance_m: 0, planned_trips: 0, baseline_trips: 0 })
    const summary = {
      ...sum,
      planned_reduction_pct: sum.baseline_distance_m ? ((sum.baseline_distance_m - sum.planned_distance_m) / sum.baseline_distance_m) * 100 : null,
      actual_reduction_pct: sum.actual_distance_m != null && sum.baseline_distance_m ? ((sum.baseline_distance_m - sum.actual_distance_m) / sum.baseline_distance_m) * 100 : null,
      trip_reduction_pct: sum.baseline_trips ? ((sum.baseline_trips - sum.planned_trips) / sum.baseline_trips) * 100 : null,
    }
    return { items, summary }
  }
  if (path === '/collection-events' && m === 'GET') {
    let list = collectionEvents.slice()
    const isAdminUser = auth.user?.roles?.includes('admin') ?? true
    if (!isAdminUser) list = list.filter(e => e.worker_id === (auth.user?.id || 'u2'))
    if (q.get('bin_id')) list = list.filter(e => e.bin_id === q.get('bin_id'))
    if (q.get('worker_id') && isAdminUser) list = list.filter(e => e.worker_id === q.get('worker_id'))
    if (q.get('route_id')) list = list.filter(e => e.route_id === q.get('route_id'))
    if (q.get('from')) list = list.filter(e => e.completed_at >= q.get('from'))
    if (q.get('to')) list = list.filter(e => e.completed_at <= q.get('to'))
    return { items: list, next_cursor: null }
  }
  if (path === '/collection-events' && m === 'POST') {
    const key = h?.['Idempotency-Key'] || h?.['idempotency-key']
    const bin = bins.find(x => x.id === b?.bin_id)
    const completedAt = b?.completed_at || new Date().toISOString()
    if (bin && bin.state) {
      bin.state.last_collected_at = completedAt
      bin.state.fill_pct = 0
      bin.state.alarm_active = false
    }
    const eventId = 'col-' + Date.now()
    if (b?.route_id && b?.stop_order != null) {
      routes = routes.map(r => {
        if (r.id !== b.route_id) return r
        const stops = r.stops.map(s => s.stop_order === b.stop_order ? { ...s, status: 'collected', completed_at: completedAt, collection_event_id: eventId } : s)
        return { ...r, stops, collected_count: stops.filter(s => s.status === 'collected').length }
      })
    }
    const created = {
      id: eventId,
      bin_id: b?.bin_id,
      worker_id: auth.user?.id || 'u2',
      worker_name: auth.user?.display_name || 'Nguyễn Văn Gom',
      route_id: b?.route_id || null,
      stop_order: b?.stop_order ?? null,
      completed_at: completedAt,
      recorded_at: new Date().toISOString(),
      waste_type: bin?.waste_type || 'general',
      measured_weight_kg: b?.measured_weight_kg ?? null,
      weight_source: b?.measured_weight_kg != null ? (b?.weight_source || 'manual') : 'unknown',
      fill_before_pct: b?.fill_before_pct ?? null,
      fill_after_pct: b?.fill_after_pct ?? null,
      note: b?.note ?? null,
      idempotency_key: key || null,
    }
    collectionEvents = [created, ...collectionEvents]
    return created
  }
  if (path === '/stats/waste-by-type') return {
    items: [
      { waste_type: 'general', bin_count: bins.length, collection_count: 24, avg_fill_pct: 71.2, known_weight_kg: 310.5, known_weight_count: 6, unknown_weight_count: 18 },
      { waste_type: 'organic', bin_count: 0, collection_count: 9, avg_fill_pct: 64, known_weight_kg: null, known_weight_count: 0, unknown_weight_count: 9 },
      { waste_type: 'recyclable', bin_count: 0, collection_count: 5, avg_fill_pct: 58.4, known_weight_kg: 42, known_weight_count: 2, unknown_weight_count: 3 },
    ]
  }
  throw err(404, 'NOT_FOUND', `Mock chưa hỗ trợ ${m} ${p}`)
}
