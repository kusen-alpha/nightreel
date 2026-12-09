/**
 * 前端路由常量：页面跳转与 Route 定义统一从这里取，避免路径字符串散落各处。
 */
export const ROUTES = {
  login: '/',
  gallery: '/gallery',
  galleryPattern: '/gallery/:id',
  favorites: '/favorites',
  history: '/history',
  settings: '/settings'
} as const

/** 详情页定位指定影片的查询参数名 */
export const MEDIA_FOCUS_PARAM = 'media'

/** 片单详情；传入 mediaId 时，进入后自动定位并打开该影片 */
export function galleryDetailPath(id: string, mediaId?: string) {
  const base = `${ROUTES.gallery}/${id}`
  return mediaId ? `${base}?${MEDIA_FOCUS_PARAM}=${encodeURIComponent(mediaId)}` : base
}
