import { Router } from 'express'
import { randomBytes } from 'crypto'
import bcrypt from 'bcryptjs'
import db from '../db/index.js'
import { authMiddleware } from '../middleware/auth.js'
import { getKeyInfo, parseKeyMaterial } from '../lib/media-crypto.js'
import {
  collectMediaStats,
  getRotationJob,
  resumeRotation,
  startRotation
} from '../lib/key-rotation.js'

const router = Router()

router.use(authMiddleware)

/** 当前密钥来源、指纹、是否有未完成的更换、加密覆盖情况与任务状态 */
router.get('/', async (req, res) => {
  try {
    const info = getKeyInfo()
    const stats = await collectMediaStats()
    res.json({ ...info, stats, job: getRotationJob() })
  } catch (error) {
    console.error('读取媒体密钥信息失败:', error)
    res.status(500).json({ error: '读取媒体密钥信息失败' })
  }
})

/** 轮换进度：前端轮询用，不重复扫描文件 */
router.get('/rotate', (req, res) => {
  const info = getKeyInfo()
  res.json({ ...getRotationJob(), pending: info.pending, pendingFingerprint: info.pendingFingerprint })
})

router.post('/rotate', async (req, res) => {
  try {
    const { password, generate, key } = req.body || {}
    if (!password) return res.status(400).json({ error: '请输入当前登录密码' })

    const user = await db.getUserById(req.userId)
    if (!user || !bcrypt.compareSync(String(password), user.password)) {
      return res.status(400).json({ error: '密码不正确' })
    }

    const info = getKeyInfo()
    if (!info.canRotate) {
      return res.status(400).json({ error: '当前密钥来自环境变量 MEDIA_KEY，请修改环境变量后重启服务' })
    }
    if (getRotationJob().state === 'running') {
      return res.status(409).json({ error: '已有一个重新加密任务在进行' })
    }
    if (info.pending) {
      return res.status(409).json({ error: '上一次密钥更换还没完成，请先继续完成' })
    }

    let material
    if (generate) {
      material = randomBytes(32)
    } else if (key) {
      try {
        material = parseKeyMaterial(String(key))
      } catch (error) {
        return res.status(400).json({ error: error.message })
      }
    } else {
      return res.status(400).json({ error: '请选择自动生成或手动输入新密钥' })
    }

    const job = startRotation(material)
    res.json({ success: true, job })
  } catch (error) {
    console.error('更换媒体密钥失败:', error)
    res.status(500).json({ error: error instanceof Error ? error.message : '更换媒体密钥失败' })
  }
})

/** 继续上次被中断的更换：新密钥文件已存在，无需再次输入密码 */
router.post('/rotate/resume', (req, res) => {
  try {
    res.json({ success: true, job: resumeRotation() })
  } catch (error) {
    console.error('继续密钥更换失败:', error)
    res.status(400).json({ error: error instanceof Error ? error.message : '继续密钥更换失败' })
  }
})

export default router
