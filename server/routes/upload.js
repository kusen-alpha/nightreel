import { Router } from 'express'
import { authMiddleware } from '../middleware/auth.js'
import { decodeOriginalName, numberOrNull, pickUploaded, toUrl, upload } from '../lib/upload.js'

const router = Router()

/**
 * 单文件上传：一次请求携带原图 + 客户端生成的缩略图/封面，天然成对，不会错配。
 * 客户端负责压缩与视频截帧，服务端只做落盘与登记，避免引入原生图像依赖。
 */
router.post('/upload', authMiddleware, upload.fields([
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
        name: decodeOriginalName(file.originalname),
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

export default router
