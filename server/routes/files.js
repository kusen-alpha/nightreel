import { Router } from 'express'
import { createReadStream } from 'fs'
import { stat } from 'fs/promises'
import { resolve, sep } from 'path'
import jwt from 'jsonwebtoken'
import { JWT_SECRET, UPLOAD_DIR } from '../config.js'
import { closeMedia, openMedia, readChunk } from '../lib/media-crypto.js'
import { contentTypeForUpload } from '../lib/mime.js'

export const MEDIA_COOKIE = 'nightreel_session'

const router = Router()

function readCookie(header, name) {
  if (!header) return null
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return decodeURIComponent(rest.join('='))
  }
  return null
}

/** 媒体文件必须登录后访问：Cookie 供 img/video 使用，也兼容 Bearer */
export function mediaAuth(req, res, next) {
  const token = readCookie(req.headers.cookie, MEDIA_COOKIE)
    || req.headers.authorization?.replace('Bearer ', '')
  if (!token) return res.status(401).json({ error: '未登录' })
  try {
    req.userId = jwt.verify(token, JWT_SECRET).userId
    next()
  } catch {
    res.status(401).json({ error: '登录已过期，请重新登录' })
  }
}

/** 返回 null 表示无 Range；undefined 表示 Range 非法；否则为闭区间 */
function parseRange(header, size) {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim())
  if (!match) return undefined
  const hasStart = match[1] !== ''
  const hasEnd = match[2] !== ''
  if (!hasStart && !hasEnd) return undefined

  let start
  let end
  if (!hasStart) {
    const suffix = Number(match[2])
    if (!Number.isFinite(suffix) || suffix <= 0) return undefined
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(match[1])
    end = hasEnd ? Number(match[2]) : size - 1
  }
  if (!Number.isFinite(start) || !Number.isFinite(end)) return undefined
  if (start > end || start >= size) return undefined
  return { start, end: Math.min(end, size - 1) }
}

function baseHeaders(res, filePath, cacheSeconds = 3600) {
  const type = contentTypeForUpload(filePath)
  res.setHeader('Content-Type', type || 'application/octet-stream')
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('Cache-Control', `private, max-age=${cacheSeconds}`)
}

async function sendEncrypted(req, res, meta, filePath) {
  const size = meta.plainSize
  baseHeaders(res, filePath)

  const range = parseRange(req.headers.range, size)
  if (range === undefined) {
    res.status(416).setHeader('Content-Range', `bytes */${size}`)
    return res.end()
  }
  if (size === 0) {
    res.status(200).setHeader('Content-Length', '0')
    return res.end()
  }

  const start = range ? range.start : 0
  const end = range ? range.end : size - 1
  res.status(range ? 206 : 200)
  res.setHeader('Content-Length', String(end - start + 1))
  if (range) res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
  if (req.method === 'HEAD') return res.end()

  let position = start
  while (position <= end && !req.destroyed) {
    const index = Math.floor(position / meta.chunkSize)
    const plain = await readChunk(meta, index)
    const chunkStart = index * meta.chunkSize
    const from = position - chunkStart
    const to = Math.min(plain.length, end - chunkStart + 1)
    if (to <= from) break
    if (!res.write(plain.subarray(from, to))) {
      await new Promise(done => res.once('drain', done))
    }
    position = chunkStart + to
  }
  res.end()
}

async function sendRaw(req, res, filePath, size) {
  baseHeaders(res, filePath)
  const range = parseRange(req.headers.range, size)
  if (range === undefined) {
    res.status(416).setHeader('Content-Range', `bytes */${size}`)
    return res.end()
  }
  const start = range ? range.start : 0
  const end = range ? range.end : size - 1
  res.status(range ? 206 : 200)
  res.setHeader('Content-Length', String(end - start + 1))
  if (range) res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
  if (req.method === 'HEAD') return res.end()

  await new Promise((resolvePromise, rejectPromise) => {
    const stream = createReadStream(filePath, { start, end })
    stream.on('error', rejectPromise)
    stream.on('end', resolvePromise)
    stream.on('close', resolvePromise)
    stream.pipe(res)
  })
}

router.get('/*', mediaAuth, async (req, res) => {
  let relative
  try {
    relative = decodeURIComponent(req.path).replace(/^\/+/, '')
  } catch {
    return res.status(400).json({ error: '路径不合法' })
  }
  if (!relative || relative.includes('\0')) return res.status(404).json({ error: '文件不存在' })

  const root = resolve(UPLOAD_DIR)
  const filePath = resolve(root, relative)
  if (filePath !== root && !filePath.startsWith(root + sep)) {
    return res.status(404).json({ error: '文件不存在' })
  }

  let info
  try {
    info = await stat(filePath)
  } catch {
    return res.status(404).json({ error: '文件不存在' })
  }
  if (!info.isFile()) return res.status(404).json({ error: '文件不存在' })

  let meta = null
  try {
    meta = await openMedia(filePath)
  } catch (error) {
    console.error('读取加密媒体失败:', filePath, error)
    return res.status(500).json({ error: '媒体文件损坏' })
  }

  try {
    if (meta) await sendEncrypted(req, res, meta, filePath)
    else await sendRaw(req, res, filePath, info.size)
  } catch (error) {
    console.error('发送媒体失败:', filePath, error)
    if (!res.headersSent) res.status(500).json({ error: '媒体文件损坏' })
    else res.destroy()
  } finally {
    if (meta) await closeMedia(meta)
  }
})

export default router
