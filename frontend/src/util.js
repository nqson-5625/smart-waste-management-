export const fmt = iso => iso ? new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso)) : '—'
export const iso = d => d.toISOString().replace(/\.\d{3}Z$/, 'Z')

// Nền bản đồ cho mọi <TileLayer {...TILES} />. Esri không cần API key (CARTO Voyager giờ bắt buộc key).
export const TILES = {
  url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
  attribution: 'Tiles &copy; Esri',
}
