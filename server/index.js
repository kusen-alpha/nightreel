import express from 'express'
import cors from 'cors'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { v4 as uuidv4 } from 'uuid'
import multer from 'multer'
import path from 'path'
import zlib from 'zlib'
import fs from 'fs'
import crypto from 'crypto'
import { fileURLToPath } from 'url'
import db from './database-sqlite.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()
const PORT = process.env.PORT || 3001
const isProd = process.env.NODE_ENV === 'production'
const JWT_SECRET = process.env.JWT_SECRET
  || (isProd ? crypto.randomBytes(32).toString('hex') : 'dev-secret-key-change-in-production')
if (!process.env.JWT_SECRET) {
  console.warn('[security] 未设置 JWT_SECRET，本次启动使用临时密钥（重启后所有登录态失效）')
}

const uploadsDir = path.join(__dirname, '..', 'uploads')
const imagesDir = path.join(uploadsDir, 'images')
const videosDir = path.join(uploadsDir, 'videos')
const thumbsDir = path.join(uploadsDir, 'thumbs')

;[uploadsDir, imagesDir, videosDir, thumbsDir].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
})

/* ------------------------------------------------------------------ */
/* 中间件                                                              */
/* ------------------------------------------------------------------ */

app.disable('x-powered-by')
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  res.setHeader('Referrer-Policy', 'no-referrer')
  next()
})

if (process.env.CORS_ORIGIN) {
  app.use(cors({ origin: process.env.CORS_ORIGIN.split(',').map(item => item.trim()) }))
}

/**
 * 轻量 gzip：只压缩 JSON，文本类响应体积通常能降 70% 以上。
 * 不引入额外依赖，避免安装原生包。
 */
app.use((req, res, next) => {
  if (!String(req.headers['accept-encoding'] || '').includes('gzip')) return next()

  const json = res.json.bind(res)
  res.json = (body) => {
    let payload
    try {
      payload = Buffer.from(JSON.stringify(body))
    } catch {
      return json(body)
    }
    if (payload.length < 1024) return json(body)

    zlib.gzip(payload, (error, compressed) => {
      if (error) return json(body)
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Content-Encoding', 'gzip')
      res.setHeader('Vary', 'Accept-Encoding')
      res.setHeader('Content-Length', compressed.length)
      res.end(compressed)
    })
  }
  next()
})

app.use(express.json({ limit: '2mb' }))

/* ------------------------------------------------------------------ */
/* 认证                                                                */
/* ------------------------------------------------------------------ */

const loginAttempts = new Map()
const LOGIN_WINDOW = 10 * 60 * 1000
const LOGIN_MAX_ATTEMPTS = 8
const LOGIN_BLOCK = 5 * 60 * 1000

function checkLoginRate(ip) {
  const now = Date.now()
  const record = loginAttempts.get(ip)
  if (!record) return { blocked: false }
  if (record.blockedUntil && record.blockedUntil > now) {
    return { blocked: true, retryAfter: Math.ceil((record.blockedUntil - now) / 1000) }
  }
  if (now - record.first > LOGIN_WINDOW) {
    loginAttempts.delete(ip)
    return { blocked: false }
  }
  if (record.count >= LOGIN_MAX_ATTEMPTS) {
    record.blockedUntil = now + LOGIN_BLOCK
    return { blocked: true, retryAfter: Math.ceil(LOGIN_BLOCK / 1000) }
  }
  return { blocked: false }
}

function recordLoginFailure(ip) {
  const now = Date.now()
  const record = loginAttempts.get(ip)
  if (!record || now - record.first > LOGIN_WINDOW) {
    loginAttempts.set(ip, { count: 1, first: now, blockedUntil: 0 })
  } else {
    record.count += 1
  }
}

const authMiddleware = (req, res, next) => {
  const token = req.headers.authorization?.replace('Bearer ', '')
  if (!token) return res.status(401).json({ error: '未登录' })
  try {
    const decoded = jwt.verify(token, JWT_SECRET)
    req.userId = decoded.userId
    next()
  } catch {
    return res.status(401).json({ error: '登录已过期，请重新登录' })
  }
}

app.post('/api/login', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown'
    const rate = checkLoginRate(ip)
    if (rate.blocked) {
      return res.status(429).json({ error: `尝试次数过多，请 ${rate.retryAfter} 秒后再试` })
    }

    const { password } = req.body || {}
    if (!password) return res.status(400).json({ error: '请输入密码' })

    const user = await db.getUser('admin')
    if (!user) return res.status(401).json({ error: '用户不存在' })

    if (!bcrypt.compareSync(password, user.password)) {
      recordLoginFailure(ip)
      return res.status(401).json({ error: '密码错误' })
    }

    loginAttempts.delete(ip)
    const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: '7d' })
    res.json({ token })
  } catch (error) {
    console.error('Login error:', error)
    res.status(500).json({ error: '服务器错误' })
  }
})

app.post('/api/verify-token', authMiddleware, (req, res) => {
  res.json({ valid: true })
})

app.post('/api/logout', (req, res) => {
  res.json({ success: true })
})

/* ------------------------------------------------------------------ */
/* 分类                                                                */
/* ------------------------------------------------------------------ */

app.get('/api/categories', authMiddleware, async (req, res) => {
  try {
    res.json(await db.getCategories())
  } catch (error) {
    console.error('Get categories error:', error)
    res.status(500).json({ error: '获取分类失败' })
  }
})

app.post('/api/categories', authMiddleware, async (req, res) => {
  try {
    const { name, parent_id } = req.body || {}
    if (!String(name || '').trim()) return res.status(400).json({ error: '分类名称不能为空' })

    const categories = await db.getCategories()
    let level = 1
    if (parent_id) {
      const parent = categories.find(item => item.id === parent_id)
      if (!parent) return res.status(400).json({ error: '父分类不存在' })
      if (parent.parentId) return res.status(400).json({ error: '最多支持两级分类' })
      level = 2
    }

    const category = await db.createCategory({
      id: uuidv4(),
      name: String(name).trim(),
      parent_id: parent_id || null,
      level
    })
    res.json(category)
  } catch (error) {
    console.error('Create category error:', error)
    res.status(500).json({ error: '创建分类失败' })
  }
})

app.put('/api/categories/:id', authMiddleware, async (req, res) => {
  try {
    const { name } = req.body || {}
    if (!String(name || '').trim()) return res.status(400).json({ error: '分类名称不能为空' })
    const category = await db.updateCategory(req.params.id, { name: String(name).trim() })
    if (!category) return res.status(404).json({ error: '分类不存在' })
    res.json(category)
  } catch (error) {
    console.error('Update category error:', error)
    res.status(500).json({ error: '更新分类失败' })
  }
})

app.delete('/api/categories/:id', authMiddleware, async (req, res) => {
  try {
    const categories = await db.getCategories()
    const target = categories.find(item => item.id === req.params.id)
    if (!target) return res.status(404).json({ error: '分类不存在' })

    if (categories.some(item => item.parentId === target.id)) {
      return res.status(400).json({ error: '请先清空其下的二级分类' })
    }
    const galleryCount = await db.countGalleriesInCategory(target.id)
    if (galleryCount > 0) {
      return res.status(400).json({ error: '请先把该分类下的片单移到其他二级分类' })
    }

    await db.deleteCategory(target.id)
    res.json({ success: true })
  } catch (error) {
    console.error('Delete category error:', error)
    res.status(500).json({ error: '删除分类失败' })
  }
})

/* ------------------------------------------------------------------ */
/* 图库                                                                */
/* ------------------------------------------------------------------ */

app.get('/api/galleries', authMiddleware, async (req, res) => {
  try {
    const galleries = await db.getGalleries({
      categoryId: req.query.category_id || null,
      search: req.query.search || '',
      sort: req.query.sort || 'created_desc'
    })
    res.json(galleries)
  } catch (error) {
    console.error('Get galleries error:', error)
    res.status(500).json({ error: '获取图库失败' })
  }
})

app.post('/api/galleries', authMiddleware, async (req, res) => {
  try {
    const { name, description, cover, category_id, media_type } = req.body || {}
    if (!String(name || '').trim()) return res.status(400).json({ error: '图库名称不能为空' })

    const categories = await db.getCategories()
    const category = category_id ? categories.find(item => item.id === category_id) : null
    if (!category || !category.parentId) {
      return res.status(400).json({ error: '片单必须绑定到二级分类' })
    }

    const gallery = await db.createGallery({
      id: uuidv4(),
      name: String(name).trim(),
      description: description || '',
      cover,
      category_id: category.id,
      media_type: media_type || null
    })
    res.json(gallery)
  } catch (error) {
    console.error('Create gallery error:', error)
    res.status(500).json({ error: '创建图库失败' })
  }
})

app.get('/api/galleries/:id', authMiddleware, async (req, res) => {
  try {
    const gallery = await db.getGallery(req.params.id, {
      limit: req.query.limit,
      cursor: req.query.cursor
    })
    if (!gallery) return res.status(404).json({ error: '图库不存在' })
    res.json(gallery)
  } catch (error) {
    console.error('Get gallery error:', error)
    res.status(500).json({ error: '获取图库失败' })
  }
})

app.put('/api/galleries/:id', authMiddleware, async (req, res) => {
  try {
    const { name, description, cover, category_id, media_type } = req.body || {}

    // 只有显式传了分类才校验，避免「改封面」这类局部更新被绑定规则拦住
    if (category_id !== undefined) {
      const categories = await db.getCategories()
      const category = category_id ? categories.find(item => item.id === category_id) : null
      if (!category || !category.parentId) {
        return res.status(400).json({ error: '片单必须绑定到二级分类' })
      }
    }

    const gallery = await db.updateGallery(req.params.id, { name, description, cover, category_id, media_type })
    if (!gallery) return res.status(404).json({ error: '图库不存在' })
    res.json(gallery)
  } catch (error) {
    console.error('Update gallery error:', error)
    res.status(500).json({ error: '更新图库失败' })
  }
})

app.delete('/api/galleries/:id', authMiddleware, async (req, res) => {
  try {
    const deleteFiles = req.query.deleteFiles !== 'false'
    await db.deleteGallery(req.params.id, deleteFiles)
    res.json({ success: true })
  } catch (error) {
    console.error('Delete gallery error:', error)
    res.status(500).json({ error: '删除图库失败' })
  }
})

/* ------------------------------------------------------------------ */
/* 上传与媒体                                                          */
/* ------------------------------------------------------------------ */

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (file.fieldname === 'thumb') return cb(null, thumbsDir)

    const imageTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
    const videoTypes = ['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime']
    if (imageTypes.includes(file.mimetype)) return cb(null, imagesDir)
    if (videoTypes.includes(file.mimetype)) return cb(null, videosDir)
    return cb(new Error(`不支持的文件类型: ${file.mimetype}`))
  },
  filename: (req, file, cb) => {
    const mimeExt = {
      'image/webp': '.webp',
      'image/jpeg': '.jpg',
      'image/png': '.png',
      'image/gif': '.gif',
      'video/quicktime': '.mov'
    }[file.mimetype]
    const ext = mimeExt || path.extname(file.originalname).toLowerCase() || ''
    cb(null, `${Date.now()}-${uuidv4()}${ext}`)
  }
})

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 * 1024, files: 2 },
  fileFilter: (req, file, cb) => {
    const allowed = [
      'image/jpeg', 'image/png', 'image/gif', 'image/webp',
      'video/mp4', 'video/webm', 'video/ogg', 'video/quicktime'
    ]
    if (allowed.includes(file.mimetype)) return cb(null, true)
    cb(new Error(`不支持的文件类型: ${file.mimetype}`))
  }
})

function pickUploaded(req, field) {
  const files = req.files?.[field]
  return Array.isArray(files) && files.length ? files[0] : null
}

function toUrl(file) {
  if (!file) return null
  const subDir = path.basename(path.dirname(file.path))
  return `/uploads/${subDir}/${file.filename}`
}

function numberOrNull(value) {
  const num = Number(value)
  return Number.isFinite(num) && num > 0 ? num : null
}

/**
 * 单文件上传：一次请求携带原图 + 客户端生成的缩略图/封面，天然成对，不会错配。
 * 客户端负责压缩与视频截帧，服务端只做落盘与登记，避免引入原生图像依赖。
 */
app.post('/api/upload', authMiddleware, upload.fields([
  { name: 'file', maxCount: 1 },
  { name: 'thumb', maxCount: 1 }
]), (req, res) => {
  try {
    const file = pickUploaded(req, 'file')
    if (!file) return res.status(400).json({ error: '没有上传文件' })

    const thumb = pickUploaded(req, 'thumb')
    const isVideo = file.mimetype.startsWith('video/')

    res.json({
      file: {
        url: toUrl(file),
        thumbnail: toUrl(thumb),
        type: isVideo ? 'video' : 'image',
        name: file.originalname,
        size: file.size,
        mime: file.mimetype,
        width: numberOrNull(req.body?.width),
        height: numberOrNull(req.body?.height),
        duration: numberOrNull(req.body?.duration)
      }
    })
  } catch (error) {
    console.error('Upload error:', error)
    res.status(500).json({ error: '文件上传失败' })
  }
})

function sanitizeMediaItem(item) {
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

app.post('/api/galleries/:id/media/batch', authMiddleware, async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : []
    const sanitized = items.map(sanitizeMediaItem).filter(Boolean)
    if (!sanitized.length) return res.status(400).json({ error: '没有可添加的媒体' })

    const created = await db.addMediaBatch(req.params.id, sanitized)
    res.json({ media: created, count: created.length })
  } catch (error) {
    console.error('Batch add media error:', error)
    res.status(400).json({ error: error.message || '添加媒体失败' })
  }
})

app.post('/api/galleries/:id/media', authMiddleware, async (req, res) => {
  try {
    const item = sanitizeMediaItem({ ...req.body, id: uuidv4() })
    if (!item) return res.status(400).json({ error: '媒体参数不合法' })
    const media = await db.addMedia(req.params.id, item)
    res.json(media)
  } catch (error) {
    console.error('Add media error:', error)
    res.status(400).json({ error: error.message || '添加媒体失败' })
  }
})

app.get('/api/galleries/:id/media', authMiddleware, async (req, res) => {
  try {
    const page = await db.getGalleryMedia(req.params.id, {
      limit: req.query.limit,
      cursor: req.query.cursor
    })
    res.json(page)
  } catch (error) {
    console.error('Get gallery media error:', error)
    res.status(500).json({ error: '获取媒体失败' })
  }
})

app.patch('/api/media/:id', authMiddleware, async (req, res) => {
  try {
    const { favorite, caption } = req.body || {}
    if (favorite === undefined && caption === undefined) {
      return res.status(400).json({ error: '没有需要更新的字段' })
    }
    const media = await db.updateMedia(req.params.id, { favorite, caption })
    if (!media) return res.status(404).json({ error: '媒体不存在' })
    res.json(media)
  } catch (error) {
    console.error('Update media error:', error)
    res.status(500).json({ error: '更新媒体失败' })
  }
})

app.delete('/api/media/:id', authMiddleware, async (req, res) => {
  try {
    await db.deleteMedia(req.params.id)
    res.json({ success: true })
  } catch (error) {
    console.error('Delete media error:', error)
    res.status(500).json({ error: '删除媒体失败' })
  }
})

app.get('/api/media/favorites', authMiddleware, async (req, res) => {
  try {
    res.json(await db.getFavoriteMedia())
  } catch (error) {
    console.error('Get favorite media error:', error)
    res.status(500).json({ error: '获取收藏影片失败' })
  }
})

app.get('/api/media/uncategorized', authMiddleware, async (req, res) => {
  try {
    res.json(await db.getUncategorizedMedia())
  } catch (error) {
    console.error('Get uncategorized media error:', error)
    res.status(500).json({ error: '获取未分类媒体失败' })
  }
})

app.get('/api/media/uncategorized/count', authMiddleware, async (req, res) => {
  try {
    res.json({ count: await db.countUncategorizedMedia() })
  } catch (error) {
    console.error('Count uncategorized media error:', error)
    res.status(500).json({ error: '获取未分类数量失败' })
  }
})

/* ------------------------------------------------------------------ */
/* 设置与账户                                                          */
/* ------------------------------------------------------------------ */

app.get('/api/settings', authMiddleware, async (req, res) => {
  try {
    res.json(await db.getSettings())
  } catch (error) {
    console.error('Get settings error:', error)
    res.status(500).json({ error: '获取设置失败' })
  }
})

app.put('/api/settings', authMiddleware, async (req, res) => {
  try {
    const body = req.body || {}
    const patch = body.key !== undefined ? { [body.key]: body.value } : body
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      return res.status(400).json({ error: '设置参数不合法' })
    }
    res.json(await db.updateSettings(patch))
  } catch (error) {
    console.error('Update settings error:', error)
    res.status(500).json({ error: '保存设置失败' })
  }
})

app.post('/api/change-password', authMiddleware, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {}
    const user = await db.getUserById(req.userId)
    if (!user) return res.status(404).json({ error: '用户不存在' })

    if (!bcrypt.compareSync(String(currentPassword || ''), user.password)) {
      return res.status(400).json({ error: '当前密码不正确' })
    }
    if (String(newPassword || '').length < 8) {
      return res.status(400).json({ error: '新密码至少需要 8 位' })
    }

    await db.updateUserPassword(req.userId, String(newPassword))
    res.json({ success: true })
  } catch (error) {
    console.error('Change password error:', error)
    res.status(500).json({ error: '修改密码失败' })
  }
})

/* ------------------------------------------------------------------ */
/* 静态资源                                                            */
/* ------------------------------------------------------------------ */

// 上传文件名唯一，内容不会变更，可放心长缓存
app.use('/uploads', express.static(uploadsDir, {
  maxAge: '30d',
  immutable: true,
  fallthrough: true
}))

const distPath = path.join(__dirname, '..', 'dist')
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath, {
    maxAge: '1y',
    immutable: true,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('index.html')) {
        res.setHeader('Cache-Control', 'no-cache')
      }
    }
  }))
  app.get('*', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache')
    res.sendFile(path.join(distPath, 'index.html'))
  })
}

/* ------------------------------------------------------------------ */
/* 错误处理与启动                                                      */
/* ------------------------------------------------------------------ */

app.use((err, req, res, next) => {
  console.error('Server error:', err.message)
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: '文件大小超过限制（最大 5GB）' })
  }
  if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ error: '上传字段不合法' })
  }
  if (err.message?.includes('不支持的文件类型')) {
    return res.status(400).json({ error: err.message })
  }
  res.status(500).json({ error: err.message || '服务器错误' })
})

let server = null

async function startServer() {
  try {
    await db.initApp()
    server = app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`)
    })
  } catch (error) {
    console.error('Failed to start server:', error)
    process.exit(1)
  }
}

function gracefulShutdown(signal) {
  console.log(`\n${signal} received, flushing database...`)
  try {
    db.shutdown()
  } finally {
    if (server) {
      server.close(() => process.exit(0))
      setTimeout(() => process.exit(0), 3000).unref()
    } else {
      process.exit(0)
    }
  }
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'))
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
process.on('exit', () => db.shutdown())

startServer()
