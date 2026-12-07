import { existsSync, unlinkSync } from 'fs'
import { join, sep } from 'path'
import { UPLOAD_DIR } from '../config.js'

const URL_PREFIX = '/uploads/'

/** 只允许删除 storage/uploads 内的文件，避免路径穿越 */
export function removeUploadFile(url) {
  if (!url || typeof url !== 'string' || !url.startsWith(URL_PREFIX)) return

  const target = join(UPLOAD_DIR, url.slice(URL_PREFIX.length))
  if (!target.startsWith(UPLOAD_DIR + sep)) return

  try {
    if (existsSync(target)) unlinkSync(target)
  } catch (error) {
    console.error('Failed to delete file:', target, error)
  }
}
