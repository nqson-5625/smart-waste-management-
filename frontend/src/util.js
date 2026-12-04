export const fmt = iso => iso ? new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso)) : '—'
export const iso = d => d.toISOString().replace(/\.\d{3}Z$/, 'Z')
export const vnDate = (d = new Date()) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10)

// Mục 3.2: last_collected_at mới hơn sampled_at mà alarm_active vẫn true -> "đã thu gom, chờ cảm biến xác nhận"
export function isCollectedPendingSensor(b) {
  const s = b?.state
  if (!s || !s.alarm_active || !s.last_collected_at || !s.sampled_at) return false
  return new Date(s.last_collected_at).getTime() > new Date(s.sampled_at).getTime()
}

// Mục 3.7b: thu nhỏ ảnh trên canvas (cạnh dài ~1600px, JPEG 0.8) nếu vượt quá 2 MB hoặc ảnh quá lớn
export async function preparePhotoFile(file, maxBytes = 2 * 1024 * 1024, maxDim = 1600) {
  if (!file) return null
  const allowed = ['image/jpeg', 'image/png', 'image/webp']
  if (file.type && !allowed.includes(file.type)) {
    throw new Error('Chỉ hỗ trợ ảnh định dạng JPEG, PNG hoặc WebP.')
  }
  if (file.size <= maxBytes) return file

  const bitmapUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Không thể đọc file ảnh.'))
      el.src = bitmapUrl
    })
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
    const w = Math.max(1, Math.round(img.width * scale))
    const h = Math.max(1, Math.round(img.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0, w, h)

    for (const q of [0.8, 0.65, 0.5]) {
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', q))
      if (blob && blob.size <= maxBytes) {
        return new File([blob], (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
      }
    }
    throw new Error('Ảnh vẫn vượt quá 2 MB sau khi nén. Vui lòng chọn ảnh nhỏ hơn.')
  } finally {
    URL.revokeObjectURL(bitmapUrl)
  }
}

// Nền bản đồ cho mọi <TileLayer {...TILES} />. Esri không cần API key (CARTO Voyager giờ bắt buộc key).
export const TILES = {
  url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
  attribution: 'Tiles &copy; Esri',
}
