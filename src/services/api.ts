import type {
  AppSettings,
  Category,
  Gallery,
  GalleryListItem,
  GallerySort,
  Media,
  MediaDraft,
  MediaKeyInfo,
  MediaKeyRotationJob,
  MediaPage,
  MediaProgress,
  ProgressHistoryItem,
  UploadedFile
} from '../types'

// 默认走同源 /api；前后端分离部署时可用 VITE_API_BASE 指向完整地址
const BASE = (import.meta.env.VITE_API_BASE || '/api').replace(/\/$/, '')
const TOKEN_KEY = 'gallery-token'

export class ApiError extends Error {
  status: number

  constructor(message: string, status = 0) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

let onUnauthorized: (() => void) | null = null

export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken()
  const headers: Record<string, string> = {
    ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((options.headers as Record<string, string>) || {})
  }

  const res = await fetch(`${BASE}${path}`, { ...options, headers })
  const text = await res.text()
  let payload: unknown = null
  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = { error: text }
    }
  }

  if (!res.ok) {
    if (res.status === 401) onUnauthorized?.()
    const message = (payload as { error?: string } | null)?.error || `请求失败 (${res.status})`
    throw new ApiError(message, res.status)
  }
  return payload as T
}

// 同一时刻相同 GET 只保留一个在途请求，避免重复挂载造成并发浪费
const inflightGets = new Map<string, Promise<unknown>>()

function get<T>(path: string): Promise<T> {
  const existing = inflightGets.get(path)
  if (existing) return existing as Promise<T>
  const pending = request<T>(path).finally(() => inflightGets.delete(path))
  inflightGets.set(path, pending)
  return pending
}

function qs(params: Record<string, string | number | null | undefined>) {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') search.append(key, String(value))
  })
  const text = search.toString()
  return text ? `?${text}` : ''
}

export const api = {
  login(password: string) {
    return request<{ token: string }>('/login', {
      method: 'POST',
      body: JSON.stringify({ password })
    })
  },

  verifyToken() {
    return request<{ valid: boolean }>('/verify-token', { method: 'POST' })
  },

  categories: {
    list: () => get<Category[]>('/categories'),
    create: (data: { name: string; parent_id: string | null }) =>
      request<Category>('/categories', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: { name: string; parent_id?: string | null }) =>
      request<Category>(`/categories/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id: string) =>
      request<{ success: boolean }>(`/categories/${id}`, { method: 'DELETE' })
  },

  galleries: {
    list: (params: { categoryId?: string | null; search?: string; sort?: GallerySort } = {}) =>
      get<GalleryListItem[]>(`/galleries${qs({
        category_id: params.categoryId || '',
        search: params.search || '',
        sort: params.sort || ''
      })}`),
    get: (id: string, params: { limit?: number; cursor?: string | null } = {}) =>
      get<Gallery>(`/galleries/${id}${qs({ limit: params.limit, cursor: params.cursor })}`),
    media: (id: string, params: { limit?: number; cursor?: string | null } = {}) =>
      get<MediaPage>(`/galleries/${id}/media${qs({ limit: params.limit, cursor: params.cursor })}`),
    create: (data: {
      name: string
      description: string
      cover?: string
      category_id?: string | null
      media_type?: 'image' | 'video' | null
    }) => request<GalleryListItem>('/galleries', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: {
      name?: string
      description?: string
      cover?: string | null
      category_id?: string | null
      media_type?: 'image' | 'video' | null
    }) => request<GalleryListItem>(`/galleries/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id: string, deleteFiles: boolean) =>
      request<{ success: boolean }>(`/galleries/${id}?deleteFiles=${deleteFiles}`, { method: 'DELETE' }),
    addMediaBatch: (id: string, items: MediaDraft[]) =>
      request<{ media: Media[]; count: number }>(`/galleries/${id}/media/batch`, {
        method: 'POST',
        body: JSON.stringify({ items })
      })
  },

  media: {
    remove: (id: string) => request<{ success: boolean }>(`/media/${id}`, { method: 'DELETE' }),
    update: (id: string, patch: { favorite?: boolean; caption?: string }) =>
      request<Media>(`/media/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    uncategorized: () => get<Media[]>('/media/uncategorized'),
    uncategorizedCount: () => get<{ count: number }>('/media/uncategorized/count'),
    favorites: () => get<Media[]>('/media/favorites')
  },

  settings: {
    get: () => get<Partial<AppSettings>>('/settings'),
    update: (patch: Partial<AppSettings>) =>
      request<AppSettings>('/settings', { method: 'PUT', body: JSON.stringify(patch) })
  },

  /** 观看进度：续播、接着看列表与清空 */
  progress: {
    history: () => get<ProgressHistoryItem[]>('/progress'),
    get: (mediaId: string) => get<MediaProgress | null>(`/progress/${mediaId}`),
    save: (mediaId: string, payload: { positionSec: number; durationSec: number; completed?: boolean }) =>
      request<MediaProgress | { skipped: true }>(`/progress/${mediaId}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      }),
    clear: (mediaId: string) => request<{ success: boolean }>(`/progress/${mediaId}`, { method: 'DELETE' }),
    clearAll: () => request<{ success: boolean }>('/progress', { method: 'DELETE' })
  },

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ success: boolean }>('/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword })
    }),

  /** 媒体文件密钥：查看当前密钥信息、更换密钥并逐个文件重新加密 */
  mediaKey: {
    info: () => get<MediaKeyInfo>('/media-key'),
    rotate: (payload: { password: string; generate?: boolean; key?: string }) =>
      request<{ success: boolean; job: MediaKeyRotationJob }>('/media-key/rotate', {
        method: 'POST',
        body: JSON.stringify(payload)
      }),
    status: () => get<MediaKeyRotationJob>('/media-key/rotate'),
    /** 继续上次被中断的更换（新密钥文件已在服务端） */
    resume: () =>
      request<{ success: boolean; job: MediaKeyRotationJob }>('/media-key/rotate/resume', { method: 'POST' })
  },

  /** 单文件上传：原图 + 客户端生成的缩略图一起提交，带真实进度 */
  uploadOne(
    file: File,
    thumb: File | null,
    meta: { width: number | null; height: number | null; duration: number | null },
    onProgress?: (loaded: number, total: number) => void
  ): Promise<UploadedFile> {
    const form = new FormData()
    form.append('file', file)
    if (thumb) form.append('thumb', thumb)
    if (meta.width) form.append('width', String(meta.width))
    if (meta.height) form.append('height', String(meta.height))
    if (meta.duration) form.append('duration', String(meta.duration))

    const token = getToken()

    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `${BASE}/upload`)
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)

      xhr.upload.addEventListener('progress', event => {
        if (event.lengthComputable) onProgress?.(event.loaded, event.total)
      })

      xhr.addEventListener('load', () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const payload = JSON.parse(xhr.responseText) as { file: UploadedFile }
            onProgress?.(file.size, file.size)
            resolve(payload.file)
          } catch {
            reject(new ApiError('上传响应解析失败', xhr.status))
          }
        } else {
          let message = `上传失败 (${xhr.status})`
          try {
            message = (JSON.parse(xhr.responseText) as { error?: string }).error || message
          } catch { /* ignore */ }
          if (xhr.status === 401) onUnauthorized?.()
          reject(new ApiError(message, xhr.status))
        }
      })

      xhr.addEventListener('error', () => reject(new ApiError('网络错误，上传中断')))
      xhr.addEventListener('abort', () => reject(new ApiError('已取消上传')))
      xhr.send(form)
    })
  }
}
