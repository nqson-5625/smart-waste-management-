import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, auth, fetchAllUsers } from '../api'
import { fmt } from '../util'

const ROLE_LABELS = {
  admin: 'Quản trị viên',
  collector: 'Nhân viên thu gom',
}

const STATUS_META = {
  active: { label: 'Hoạt động', cls: 'empty' },
  disabled: { label: 'Đã khóa', cls: 'full' },
  pending: { label: 'Chờ kích hoạt', cls: 'mid' },
}

function UserModal({ user, onClose }) {
  const qc = useQueryClient()
  const isEdit = !!user
  const isSelf = isEdit && user.id === auth.user?.id
  const [f, setF] = useState({
    email: user?.email || '',
    display_name: user?.display_name || '',
    phone: user?.phone || '',
    roles: user?.roles ? [...user.roles] : ['collector'],
    status: user?.status === 'disabled' ? 'disabled' : 'active',
    password: '',
  })
  const [localErr, setLocalErr] = useState('')
  const set = k => e => setF(prev => ({ ...prev, [k]: e.target.value }))

  const toggleRole = (role) => {
    if (isSelf && role === 'admin') return
    setF(prev => {
      const has = prev.roles.includes(role)
      const next = has ? prev.roles.filter(r => r !== role) : [...prev.roles, role]
      return { ...prev, roles: next }
    })
  }

  const save = useMutation({
    mutationFn: async () => {
      setLocalErr('')
      if (!f.display_name.trim()) throw new Error('Vui lòng nhập tên hiển thị.')
      if (f.roles.length === 0) throw new Error('Vui lòng chọn ít nhất một vai trò.')

      if (!isEdit) {
        if (!f.email.trim()) throw new Error('Vui lòng nhập email.')
        if (f.password.length < 8 || f.password.length > 72) {
          throw new Error('Mật khẩu phải từ 8 đến 72 ký tự.')
        }
        const body = {
          email: f.email.trim(),
          display_name: f.display_name.trim(),
          password: f.password,
          roles: f.roles,
          ...(f.phone.trim() ? { phone: f.phone.trim() } : {}),
        }
        return api('POST', '/users', body)
      }

      const patch = {}
      if (f.display_name.trim() !== (user.display_name || '')) patch.display_name = f.display_name.trim()
      const nextPhone = f.phone.trim() || null
      if (nextPhone !== (user.phone || null)) patch.phone = nextPhone
      const oldRoles = [...(user.roles || [])].sort().join(',')
      const newRoles = [...f.roles].sort().join(',')
      if (oldRoles !== newRoles) patch.roles = f.roles
      if (f.status !== user.status) patch.status = f.status
      if (f.password) {
        if (f.password.length < 8 || f.password.length > 72) {
          throw new Error('Mật khẩu mới phải từ 8 đến 72 ký tự.')
        }
        patch.password = f.password
      }
      if (Object.keys(patch).length === 0) {
        throw new Error('Không có thông tin nào thay đổi.')
      }
      return api('PATCH', `/users/${user.id}`, patch)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] })
      onClose()
    },
    onError: (err) => setLocalErr(err.message),
  })

  return (
    <div className="overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <h3>{isEdit ? 'Chỉnh sửa người dùng' : 'Tạo tài khoản người dùng'}</h3>

        <label>Email
          <input
            type="email"
            value={f.email}
            onChange={set('email')}
            disabled={isEdit}
            placeholder="collector@smartwaste.vn"
          />
        </label>

        <label>Tên hiển thị
          <input value={f.display_name} onChange={set('display_name')} placeholder="Nguyễn Văn A" />
        </label>

        <div className="row">
          <label>Số điện thoại (không bắt buộc)
            <input value={f.phone} onChange={set('phone')} placeholder="0901234567" />
          </label>
          {isEdit && (
            <label>Trạng thái
              <select value={f.status} onChange={set('status')} disabled={isSelf}>
                <option value="active">Hoạt động (active)</option>
                <option value="disabled">Khóa (disabled)</option>
              </select>
            </label>
          )}
        </div>

        <div>
          <div style={{ fontSize: '13px', color: '#6b7280', marginBottom: '6px' }}>Vai trò</div>
          <div className="row">
            {Object.entries(ROLE_LABELS).map(([k, label]) => (
              <label key={k} className="inl" style={{ color: '#1f2937', cursor: isSelf && k === 'admin' ? 'default' : 'pointer' }}>
                <input
                  type="checkbox"
                  checked={f.roles.includes(k)}
                  disabled={isSelf && k === 'admin'}
                  onChange={() => toggleRole(k)}
                />
                {label}
              </label>
            ))}
          </div>
          {isSelf && <p className="hint" style={{ marginTop: '4px' }}>Không thể tự khóa hoặc tự bỏ quyền quản trị của chính mình.</p>}
        </div>

        <label>
          {isEdit ? 'Đặt lại mật khẩu mới (để trống nếu giữ nguyên)' : 'Mật khẩu ban đầu (8–72 ký tự)'}
          <input
            type="password"
            value={f.password}
            onChange={set('password')}
            placeholder={isEdit ? 'Nhập mật khẩu mới nếu muốn đặt lại…' : 'Tối thiểu 8 ký tự'}
          />
        </label>
        {isEdit && user.status === 'pending' && f.status === 'active' && !f.password && (
          <p className="hint" style={{ color: '#b45309' }}>
            Lưu ý: Nếu tài khoản chờ kích hoạt chưa có mật khẩu, cần nhập mật khẩu mới khi kích hoạt.
          </p>
        )}

        {localErr && <p className="err" style={{ margin: 0 }}>{localErr}</p>}

        <div className="actions">
          <button type="button" className="btn red" onClick={onClose}>HỦY</button>
          <button type="button" className="btn blue" disabled={save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? 'ĐANG LƯU…' : 'XÁC NHẬN'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function Users() {
  const qc = useQueryClient()
  const [roleFilter, setRoleFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [modal, setModal] = useState(null) // null | {} (tạo) | user (sửa)
  const [actionErr, setActionErr] = useState('')

  const queryStr = [
    roleFilter ? `role=${roleFilter}` : '',
    statusFilter ? `status=${statusFilter}` : '',
  ].filter(Boolean).join('&')

  const { data, isLoading, error } = useQuery({
    queryKey: ['users', queryStr],
    queryFn: () => fetchAllUsers(queryStr),
  })

  const toggleStatus = useMutation({
    mutationFn: ({ user, nextStatus }) => api('PATCH', `/users/${user.id}`, { status: nextStatus }),
    onSuccess: () => {
      setActionErr('')
      qc.invalidateQueries({ queryKey: ['users'] })
    },
    onError: (err) => setActionErr(err.message),
  })

  const items = data?.items || []

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
        <div className="row" style={{ maxWidth: '440px', flex: 1 }}>
          <label>Lọc vai trò
            <select value={roleFilter} onChange={e => setRoleFilter(e.target.value)}>
              <option value="">Tất cả vai trò</option>
              <option value="admin">Quản trị viên (admin)</option>
              <option value="collector">Nhân viên thu gom (collector)</option>
            </select>
          </label>
          <label>Lọc trạng thái
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="">Tất cả trạng thái</option>
              <option value="active">Hoạt động (active)</option>
              <option value="disabled">Đã khóa (disabled)</option>
              <option value="pending">Chờ kích hoạt (pending)</option>
            </select>
          </label>
        </div>
        <button className="btn blue" onClick={() => setModal({})}>+ TẠO NGƯỜI DÙNG</button>
      </div>

      {actionErr && <p className="err" style={{ marginTop: 0 }}>{actionErr}</p>}

      {isLoading ? (
        <p className="empty">Đang tải danh sách người dùng…</p>
      ) : error ? (
        <p className="err">Không tải được danh sách: {error.message}</p>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>Tên hiển thị</th>
              <th>Email</th>
              <th>Vai trò</th>
              <th>Điện thoại</th>
              <th>Trạng thái</th>
              <th>Đăng nhập cuối</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {items.map(u => {
              const st = STATUS_META[u.status] || { label: u.status, cls: 'none' }
              const isSelf = u.id === auth.user?.id
              return (
                <tr key={u.id}>
                  <td>
                    <b>{u.display_name}</b>
                    {isSelf && <small style={{ color: 'var(--blue)', marginLeft: '6px' }}>(Bạn)</small>}
                  </td>
                  <td>{u.email}</td>
                  <td>
                    {(u.roles || []).map(r => (
                      <span
                        key={r}
                        style={{
                          display: 'inline-block',
                          padding: '2px 8px',
                          borderRadius: '10px',
                          fontSize: '12px',
                          marginRight: '4px',
                          background: r === 'admin' ? '#e3f2fd' : '#e8f5e9',
                          color: r === 'admin' ? '#1565c0' : '#2e7d32',
                          fontWeight: 500,
                        }}
                      >
                        {ROLE_LABELS[r] || r}
                      </span>
                    ))}
                  </td>
                  <td>{u.phone || '—'}</td>
                  <td><span className={`badge ${st.cls}`} style={{ width: 'auto', minWidth: '86px', padding: '0 10px' }}>{st.label}</span></td>
                  <td>{fmt(u.last_login_at)}</td>
                  <td>
                    <button className="mini" onClick={() => setModal(u)}>Sửa</button>
                    {!isSelf && u.status !== 'pending' && (
                      <button
                        className="mini"
                        style={{ color: u.status === 'active' ? 'var(--red)' : '#2e7d32' }}
                        disabled={toggleStatus.isPending}
                        onClick={() => {
                          const nextStatus = u.status === 'active' ? 'disabled' : 'active'
                          const label = nextStatus === 'disabled' ? 'Khóa tài khoản' : 'Mở khóa tài khoản'
                          if (window.confirm(`${label} ${u.display_name} (${u.email})?`)) {
                            toggleStatus.mutate({ user: u, nextStatus })
                          }
                        }}
                      >
                        {u.status === 'active' ? 'Khóa' : 'Mở khóa'}
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
            {items.length === 0 && (
              <tr><td colSpan={7} className="empty">Không có người dùng nào phù hợp bộ lọc.</td></tr>
            )}
          </tbody>
        </table>
      )}

      {modal && <UserModal key={modal.id || 'new'} user={modal.id ? modal : null} onClose={() => setModal(null)} />}
    </>
  )
}
