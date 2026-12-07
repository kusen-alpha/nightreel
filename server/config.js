import { existsSync, mkdirSync, renameSync } from 'fs'
import { dirname, join, resolve } from 'path'
import { fileURLToPath } from 'url'
import crypto from 'crypto'

const __dirname = dirname(fileURLToPath(import.meta.url))

export const ROOT_DIR = resolve(__dirname, '..')
export const DIST_DIR = join(ROOT_DIR, 'dist')

/**
 * 运行期数据（数据库与上传文件）统一放在 storage/ 下，并且不进 Git。
 * 需要挂载外部卷时，用环境变量指向别处即可，无需改代码。
 */
export const STORAGE_DIR = process.env.GALLERY_STORAGE_DIR || join(ROOT_DIR, 'storage')
export const DATA_DIR = process.env.GALLERY_DATA_DIR || join(STORAGE_DIR, 'db')
/** 0.1.0 之前数据库与密钥放在 storage/data，启动时自动迁移到 storage/db */
const LEGACY_DATA_DIR = join(STORAGE_DIR, 'data')
export const UPLOAD_DIR = process.env.GALLERY_UPLOAD_DIR || join(STORAGE_DIR, 'uploads')
export const IMAGES_DIR = join(UPLOAD_DIR, 'images')
export const VIDEOS_DIR = join(UPLOAD_DIR, 'videos')
export const THUMBS_DIR = join(UPLOAD_DIR, 'thumbs')

/** 上传文件统一追加的后缀：本机其他软件不会把它识别成图片/视频，本系统按真实扩展名返回 MIME */
export const UPLOAD_SUFFIX = process.env.GALLERY_UPLOAD_SUFFIX ?? '.yy'

export const DB_PATH = join(DATA_DIR, 'gallery.db')
export const TMP_DB_PATH = join(DATA_DIR, 'gallery.db.tmp')
export const JSON_DB_PATH = join(DATA_DIR, 'db.json')

export const PORT = Number(process.env.PORT) || 3001
export const isProd = process.env.NODE_ENV === 'production'
export const JWT_SECRET = process.env.JWT_SECRET
  || (isProd ? crypto.randomBytes(32).toString('hex') : 'dev-secret-key-change-in-production')
export const CORS_ORIGIN = process.env.CORS_ORIGIN || ''

/** 启动时确保所有运行期目录存在，避免上传或落盘时才发现目录缺失 */
export function ensureRuntimeDirs() {
  migrateLegacyDataDir()
  const dirs = [STORAGE_DIR, DATA_DIR, UPLOAD_DIR, IMAGES_DIR, VIDEOS_DIR, THUMBS_DIR]
  for (const dir of dirs) {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  }
}

/** 老版本目录自动改名，失败就报错，避免悄悄生成新密钥导致旧媒体全部打不开 */
function migrateLegacyDataDir() {
  if (process.env.GALLERY_DATA_DIR) return
  if (!existsSync(LEGACY_DATA_DIR) || existsSync(DATA_DIR)) return
  try {
    renameSync(LEGACY_DATA_DIR, DATA_DIR)
  } catch {
    throw new Error('检测到旧数据目录 storage/data，但自动改名失败。请先停止服务，手动改名为 storage/db 后再启动')
  }
}
