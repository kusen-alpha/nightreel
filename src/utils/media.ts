import { api } from '../services/api'
import type { MediaDraft, MediaType } from '../types'

/** 原图长边上限：超过这个尺寸对屏幕浏览已无意义，只会拖慢加载 */
const IMAGE_MAX_EDGE = 2560
const IMAGE_QUALITY = 0.86
const THUMB_MAX_EDGE = 480
const THUMB_QUALITY = 0.72
/** 小于该体积的图片没必要重新编码 */
const SKIP_COMPRESS_BELOW = 200 * 1024
const VIDEO_TIMEOUT = 10_000
const UPLOAD_CONCURRENCY = 3

export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/gif,image/webp'
export const VIDEO_ACCEPT = 'video/mp4,video/webm,video/ogg,video/quicktime'

export function fileKind(file: File): MediaType | null {
  if (file.type.startsWith('image/')) return 'image'
  if (file.type.startsWith('video/')) return 'video'
  const ext = file.name.split('.').pop()?.toLowerCase() || ''
  if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) return 'image'
  if (['mp4', 'webm', 'ogg', 'mov'].includes(ext)) return 'video'
  return null
}

/** 瀑布流用的宽高比，缺省按 4:5 竖图估算 */
export function mediaRatio(item: { width?: number | null; height?: number | null }): number {
  const width = Number(item.width) || 0
  const height = Number(item.height) || 0
  if (width > 0 && height > 0) return height / width
  return 1.25
}

function extensionFor(mime: string): string {
  if (mime === 'image/webp') return 'webp'
  if (mime === 'image/jpeg') return 'jpg'
  if (mime === 'image/png') return 'png'
  return 'bin'
}

function renameFile(name: string, ext: string): string {
  const base = name.replace(/\.[^.]+$/, '') || 'media'
  return `${base}.${ext}`
}

function fitSize(width: number, height: number, maxEdge: number) {
  const longest = Math.max(width, height)
  if (longest <= maxEdge) return { width, height }
  const scale = maxEdge / longest
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise(resolve => canvas.toBlob(resolve, mime, quality))
}

async function encode(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  maxEdge: number,
  quality: number
): Promise<{ blob: Blob; width: number; height: number }> {
  const { width, height } = fitSize(sourceWidth, sourceHeight, maxEdge)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height

  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前浏览器不支持画布处理')

  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, width, height)

  // webp 在体积与画质之间最划算；不支持时退回 jpeg
  let blob = await canvasToBlob(canvas, 'image/webp', quality)
  if (!blob || blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/jpeg', quality)
  }
  canvas.width = 0
  canvas.height = 0
  if (!blob) throw new Error('图片编码失败')
  return { blob, width, height }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('图片无法解码'))
    image.src = url
  })
}

interface PreparedFile {
  upload: File
  thumb: File | null
  meta: { width: number | null; height: number | null; duration: number | null }
}

async function prepareImage(file: File): Promise<PreparedFile> {
  const url = URL.createObjectURL(file)
  try {
    const image = await loadImage(url)
    const width = image.naturalWidth || image.width
    const height = image.naturalHeight || image.height
    if (!width || !height) throw new Error('图片尺寸异常')

    const thumbEncoded = await encode(image, width, height, THUMB_MAX_EDGE, THUMB_QUALITY)
    const thumb = new File(
      [thumbEncoded.blob],
      renameFile(file.name, extensionFor(thumbEncoded.blob.type)),
      { type: thumbEncoded.blob.type }
    )

    // GIF 需要保留动画，直接上传原文件；SVG 于服务端不在白名单内
    const keepOriginal = file.type === 'image/gif' || file.size < SKIP_COMPRESS_BELOW
    if (keepOriginal) {
      return { upload: file, thumb, meta: { width, height, duration: null } }
    }

    const compressed = await encode(image, width, height, IMAGE_MAX_EDGE, IMAGE_QUALITY)
    if (compressed.blob.size >= file.size * 0.95) {
      return { upload: file, thumb, meta: { width, height, duration: null } }
    }

    const upload = new File(
      [compressed.blob],
      renameFile(file.name, extensionFor(compressed.blob.type)),
      { type: compressed.blob.type }
    )
    return { upload, thumb, meta: { width: compressed.width, height: compressed.height, duration: null } }
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function prepareVideo(file: File): Promise<PreparedFile> {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.preload = 'metadata'
  video.muted = true
  video.playsInline = true

  const cleanup = () => {
    video.removeAttribute('src')
    try {
      video.load()
    } catch {
      /* ignore */
    }
    URL.revokeObjectURL(url)
  }

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('读取视频信息超时')), VIDEO_TIMEOUT)
      video.onloadedmetadata = () => {
        window.clearTimeout(timer)
        resolve()
      }
      video.onerror = () => {
        window.clearTimeout(timer)
        reject(new Error('视频无法解码'))
      }
      video.src = url
    })

    const width = video.videoWidth || 0
    const height = video.videoHeight || 0
    const duration = Number.isFinite(video.duration) ? video.duration : null
    if (!width || !height) {
      return { upload: file, thumb: null, meta: { width: null, height: null, duration } }
    }

    // 取 10% 处（最多 2 秒）作为封面，避开片头黑场
    const target = Math.min(Math.max(0.1, (duration || 1) * 0.1), 2)
    await new Promise<void>(resolve => {
      const timer = window.setTimeout(resolve, VIDEO_TIMEOUT)
      video.onseeked = () => {
        window.clearTimeout(timer)
        resolve()
      }
      try {
        video.currentTime = target
      } catch {
        window.clearTimeout(timer)
        resolve()
      }
    })

    const poster = await encode(video, width, height, THUMB_MAX_EDGE, THUMB_QUALITY)
    const thumb = new File(
      [poster.blob],
      renameFile(file.name, extensionFor(poster.blob.type)),
      { type: poster.blob.type }
    )
    return { upload: file, thumb, meta: { width, height, duration } }
  } catch {
    // 封面失败不影响上传，前台用占位图兜底
    return { upload: file, thumb: null, meta: { width: null, height: null, duration: null } }
  } finally {
    cleanup()
  }
}

async function prepareFile(file: File): Promise<PreparedFile> {
  const kind = fileKind(file)
  if (kind === 'video') return prepareVideo(file)
  if (kind === 'image') {
    try {
      return await prepareImage(file)
    } catch {
      return { upload: file, thumb: null, meta: { width: null, height: null, duration: null } }
    }
  }
  throw new Error('不支持的文件类型')
}

export interface UploadState {
  /** 所有文件的总进度 0~1 */
  ratio: number
  done: number
  total: number
  fileName: string
}

export interface UploadHandlers {
  onState?: (state: UploadState) => void
  onItem?: (draft: MediaDraft, file: File) => void
  onError?: (message: string, file: File) => void
}

export interface UploadOutcome {
  drafts: MediaDraft[]
  failures: { file: File; message: string }[]
}

/**
 * 浏览器端完成压缩、缩略图、视频封面，再逐张上传。
 * 并发控制在 3：足够跑满带宽，又不会让手机端内存爆掉。
 */
export async function uploadFiles(files: File[], handlers: UploadHandlers = {}): Promise<UploadOutcome> {
  const total = files.length
  const drafts: MediaDraft[] = []
  const failures: { file: File; message: string }[] = []
  if (!total) return { drafts, failures }

  const progress = new Array<number>(total).fill(0)
  let done = 0
  let cursor = 0

  const report = (fileName: string) => {
    const ratio = progress.reduce((sum, value) => sum + value, 0) / total
    handlers.onState?.({ ratio, done, total, fileName })
  }

  const worker = async () => {
    while (cursor < total) {
      const index = cursor
      cursor += 1
      const file = files[index]

      try {
        progress[index] = 0.06
        report(file.name)

        const prepared = await prepareFile(file)
        progress[index] = 0.3
        report(file.name)

        const uploaded = await api.uploadOne(
          prepared.upload,
          prepared.thumb,
          prepared.meta,
          (loaded, size) => {
            progress[index] = 0.3 + 0.7 * (size > 0 ? loaded / size : 1)
            report(file.name)
          }
        )

        const draft: MediaDraft = {
          type: uploaded.type,
          url: uploaded.url,
          thumbnail: uploaded.thumbnail,
          name: uploaded.name,
          width: uploaded.width,
          height: uploaded.height,
          duration: uploaded.duration
        }
        drafts.push(draft)
        handlers.onItem?.(draft, file)
      } catch (error) {
        const message = error instanceof Error ? error.message : '上传失败'
        failures.push({ file, message })
        handlers.onError?.(message, file)
      } finally {
        progress[index] = 1
        done += 1
        report(file.name)
      }
    }
  }

  const workerCount = Math.min(UPLOAD_CONCURRENCY, total)
  await Promise.all(Array.from({ length: workerCount }, () => worker()))
  return { drafts, failures }
}
