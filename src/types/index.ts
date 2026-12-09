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
  /** 封面主色环境光：灯箱与详情页随着当前影片变色 */
  ambientGlow: boolean
}

/** 单部影片的播放进度 */
export interface MediaProgress {
  mediaId: string
  positionSec: number
  durationSec: number
  completed: boolean
  updatedAt: number
}

/** 观看记录：进度 + 展示所需的影片信息 */
export interface ProgressHistoryItem extends MediaProgress {
  name: string
  type: MediaType
  url: string
  thumbnail: string | null
  duration: number | null
  galleryId: string | null
  galleryName: string | null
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

export interface MediaKeyStats {
  totalFiles: number
  encryptedFiles: number
  totalBytes: number
  encryptedBytes: number
}

export type RotationState = 'idle' | 'running' | 'done' | 'failed' | 'cancelled'

export interface MediaKeyRotationJob {
  state: RotationState
  totalFiles: number
  doneFiles: number
  totalBytes: number
  doneBytes: number
  /** 当前正在重新加密的文件（相对 storage/uploads 的路径） */
  current: string | null
  failed: { file: string; error: string }[]
  startedAt: number | null
  finishedAt: number | null
  error: string | null
  /** 是否存在未完成的更换（进度接口也会带上） */
  pending?: boolean
}

export interface MediaKeyInfo {
  /** file：密钥存在 storage/db/media.key；env：来自 MEDIA_KEY 环境变量，不可在界面更换 */
  source: 'env' | 'file'
  canRotate: boolean
  /** 当前唯一密钥的指纹，用于人工核对 */
  fingerprint: string
  /** 是否有未完成的更换（存在待生效的新密钥文件） */
  pending: boolean
  pendingFingerprint: string | null
  stats: MediaKeyStats
  job: MediaKeyRotationJob
}
