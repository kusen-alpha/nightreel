import multer from 'multer'
import path from 'path'
import { createWriteStream, existsSync, unlink } from 'fs'
import { v4 as uuidv4 } from 'uuid'
import { IMAGES_DIR, THUMBS_DIR, UPLOAD_SUFFIX, VIDEOS_DIR } from '../config.js'
import { createEncryptStream, getMasterKey } from './media-crypto.js'

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime']
const ALLOWED_TYPES = [...IMAGE_TYPES, ...VIDEO_TYPES]

const MIME_EXT = {
  'image/webp': '.webp',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'video/quicktime': '.mov'
}

const RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

function resolveDir(file) {
  if (file.fieldname === 'thumb') return THUMBS_DIR
  if (IMAGE_TYPES.includes(file.mimetype)) return IMAGES_DIR
  if (VIDEO_TYPES.includes(file.mimetype)) return VIDEOS_DIR
  return null
}

/** busboy 默认按 latin1 解析文件名，中文会变乱码，这里尽量还原 UTF-8 */
export function decodeOriginalName(name) {
  if (!name || /[^\u0000-\u00ff]/.test(name)) return name
  const decoded = Buffer.from(name, 'latin1').toString('utf8')
  return decoded.includes('\ufffd') ? name : decoded
}

/** 保留原始文件名，同时去掉路径、非法字符与 Windows 保留名 */
function safeFilename(originalName, mimetype) {
  const original = path.basename(decodeOriginalName(String(originalName || '')))
  const rawExt = path.extname(original)
  const ext = MIME_EXT[mimetype] || (/^\.[a-z0-9]{1,10}$/i.test(rawExt) ? rawExt.toLowerCase() : '')
  const stemRaw = rawExt ? original.slice(0, -rawExt.length) : original
  const stem = stemRaw
    .normalize('NFC')
    .replace(/[\u0000-\u001f<>:"/\\|?*#%]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 80)
    .trim()
  const filename = `${stem || 'file'}${ext}`
  return RESERVED_NAME.test(filename) ? `file-${filename}` : filename
}

/** 同名文件在原名后累加数字：名称1、名称2，避免互相覆盖 */
function uniqueName(dir, filename) {
  if (!existsSync(path.join(dir, filename))) return filename
  const suffix = UPLOAD_SUFFIX && filename.endsWith(UPLOAD_SUFFIX) ? UPLOAD_SUFFIX : ''
  const core = suffix ? filename.slice(0, -suffix.length) : filename
  const parsed = path.parse(core)
  let index = 1
  let candidate = filename
  while (existsSync(path.join(dir, candidate))) {
    candidate = `${parsed.name}${index}${parsed.ext}${suffix}`
    index += 1
  }
  return candidate
}

const storage = new (class EncryptedStorage {
  _handleFile(req, file, cb) {
    const dir = resolveDir(file)
    if (!dir) return cb(new Error(`不支持的文件类型: ${file.mimetype}`))

    const filename = uniqueName(dir, `${safeFilename(file.originalname, file.mimetype)}${UPLOAD_SUFFIX}`)
    const target = path.join(dir, filename)
    const { stream, state } = createEncryptStream(getMasterKey())
    const out = createWriteStream(target)
    let settled = false

    const fail = error => {
      if (settled) return
      settled = true
      out.destroy()
      // 等写句柄释放后再清理半成品（Windows 下立即 unlink 会失败）
      setTimeout(() => unlink(target, () => cb(error)), 30)
    }

    file.stream.on('error', fail)
    stream.on('error', fail)
    out.on('error', fail)
    out.on('finish', () => {
      if (settled) return
      settled = true
      cb(null, { destination: dir, filename, path: target, size: state.plainSize })
    })

    file.stream.pipe(stream).pipe(out)
  }

  _removeFile(req, file, cb) {
    unlink(file.path, () => cb(null))
  }
})()

export const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 * 1024, files: 2 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_TYPES.includes(file.mimetype)) return cb(null, true)
    cb(new Error(`不支持的文件类型: ${file.mimetype}`))
  }
})

export function pickUploaded(req, field) {
  const files = req.files?.[field]
  return Array.isArray(files) && files.length ? files[0] : null
}

export function toUrl(file) {
  if (!file) return null
  const subDir = path.basename(path.dirname(file.path))
  return `/uploads/${subDir}/${file.filename}`
}

export function numberOrNull(value) {
  const num = Number(value)
  return Number.isFinite(num) && num > 0 ? num : null
}

/** 批量入库前做一次白名单过滤，避免伪造 URL 或非法类型写进数据库 */
export function sanitizeMediaItem(item) {
  if (!item || typeof item !== 'object') return null
  if (item.type !== 'image' && item.type !== 'video') return null
  if (typeof item.url !== 'string' || !item.url.startsWith('/uploads/')) return null
  return {
    id: uuidv4(),
    type: item.type,
    url: item.url,
    thumbnail: typeof item.thumbnail === 'string' && item.thumbnail.startsWith('/uploads/')
      ? item.thumbnail
      : null,
    name: String(item.name || '').slice(0, 255),
    width: numberOrNull(item.width),
    height: numberOrNull(item.height),
    duration: numberOrNull(item.duration)
  }
}
