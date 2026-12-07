import path from 'path'
import { UPLOAD_SUFFIX } from '../config.js'

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ogg': 'video/ogg',
  '.mov': 'video/quicktime'
}

/**
 * 上传文件带伪装后缀（默认 .yy），express.static 无法按后缀推断类型。
 * 这里剥掉伪装后缀，按真实扩展名返回 Content-Type，浏览器才能播放/显示。
 */
export function contentTypeForUpload(filePath) {
  const inner = UPLOAD_SUFFIX && filePath.endsWith(UPLOAD_SUFFIX)
    ? filePath.slice(0, -UPLOAD_SUFFIX.length)
    : filePath
  return MIME_BY_EXT[path.extname(inner).toLowerCase()] || null
}
