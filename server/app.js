import express from 'express'
import cors from 'cors'
import { existsSync } from 'fs'
import { join } from 'path'
import { CORS_ORIGIN, DIST_DIR, ensureRuntimeDirs } from './config.js'
import { securityHeaders } from './middleware/security-headers.js'
import { gzipJson } from './middleware/gzip-json.js'
import { errorHandler } from './middleware/error-handler.js'
import authRoutes from './routes/auth.js'
import categoryRoutes from './routes/categories.js'
import galleryRoutes from './routes/galleries.js'
import mediaRoutes from './routes/media.js'
import settingsRoutes from './routes/settings.js'
import progressRoutes from './routes/progress.js'
import mediaKeyRoutes from './routes/media-key.js'
import uploadRoutes from './routes/upload.js'
import fileRoutes from './routes/files.js'

/** 组装 Express 应用，便于测试时直接引入而不用启动端口 */
export function createApp() {
  ensureRuntimeDirs()

  const app = express()
  app.disable('x-powered-by')

  app.use(securityHeaders)
  if (CORS_ORIGIN) {
    app.use(cors({ origin: CORS_ORIGIN.split(',').map(item => item.trim()) }))
  }
  app.use(gzipJson)
  app.use(express.json({ limit: '2mb' }))

  app.use('/api', authRoutes)
  app.use('/api', uploadRoutes)
  app.use('/api/categories', categoryRoutes)
  app.use('/api/galleries', galleryRoutes)
  app.use('/api/media', mediaRoutes)
  app.use('/api/settings', settingsRoutes)
  app.use('/api/progress', progressRoutes)
  app.use('/api/media-key', mediaKeyRoutes)

  // 媒体文件加密落盘，必须登录后由解密路由按 Range 输出
  app.use('/uploads', fileRoutes)
  app.use('/uploads', (req, res) => {
    res.status(404).json({ error: '文件不存在' })
  })

  if (existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR, {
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
      res.sendFile(join(DIST_DIR, 'index.html'))
    })
  }

  app.use(errorHandler)
  return app
}
