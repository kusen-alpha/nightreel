export type MediaType = 'image' | 'video'

export interface Media {
  id: string
  galleryId: string | null
  type: MediaType
  url: string
  thumbnail?: string | null
  name: string
  width?: number | null
  height?: number | null
  duration?: number | null
  favorite?: boolean
  caption?: string
  /** 跨片单收藏列表里返回的所属片单名称 */
  galleryName?: string
  createdAt: number
}

export interface GalleryListItem {
  id: string
  name: string
  description: string
  cover: string | null
  categoryId: string | null
  mediaType: MediaType | null
  mediaCount: number
  covers?: string[]
  previewVideo?: string | null
  createdAt: number
}

export interface Gallery extends GalleryListItem {
  media: Media[]
  nextCursor: string | null
  hasMore: boolean
}

export interface MediaPage {
  media: Media[]
  nextCursor: string | null
  hasMore: boolean
}

export interface Category {
  id: string
  name: string
  parentId: string | null
  level: number
  createdAt: number
}

export interface AppSettings {
  autoPlayVideo: boolean
  autoPlayNext: boolean
  slideshow: boolean
  /** 幻灯片停留秒数 */
  slideshowInterval: number
  galleriesPerRow: number
  blurThumbnails: boolean
  autoLockMinutes: number
  /** 影院名称，显示在登录页与片单页顶部 */
  cinemaName: string
  /** 开场标语，显示在登录页 */
  tagline: string
}

export interface UploadedFile {
  url: string
  thumbnail: string | null
  type: MediaType
  name: string
  size: number
  mime: string
  width: number | null
  height: number | null
  duration: number | null
}

export interface MediaDraft {
  type: MediaType
  url: string
  thumbnail: string | null
  name: string
  width: number | null
  height: number | null
  duration: number | null
}

export type GallerySort = 'created_desc' | 'created_asc' | 'name_asc' | 'name_desc'
