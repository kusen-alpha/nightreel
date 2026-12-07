import { Router } from 'express'
import db from '../db/index.js'
import { authMiddleware } from '../middleware/auth.js'

const router = Router()

router.use(authMiddleware)

router.get('/', async (req, res) => {
  try {
    res.json(await db.getSettings())
  } catch (error) {
    console.error('Get settings error:', error)
    res.status(500).json({ error: '获取设置失败' })
  }
})

router.put('/', async (req, res) => {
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

export default router
