import { Router } from 'express'
import db from '../db/index.js'
import { authMiddleware } from '../middleware/auth.js'

const router = Router()

router.use(authMiddleware)

/** 接着看：按最近观看排序的进度列表 */
router.get('/', async (req, res) => {
  try {
    const limit = req.query.limit === undefined ? 200 : Number(req.query.limit)
    res.json(await db.getProgressHistory(Number.isFinite(limit) ? limit : 200))
  } catch (error) {
    console.error('Get progress history error:', error)
    res.status(500).json({ error: '获取观看记录失败' })
  }
})

router.delete('/', async (req, res) => {
  try {
    await db.clearProgress()
    res.json({ success: true })
  } catch (error) {
    console.error('Clear progress error:', error)
    res.status(500).json({ error: '清空观看记录失败' })
  }
})

router.get('/:mediaId', async (req, res) => {
  try {
    res.json(await db.getProgress(req.params.mediaId))
  } catch (error) {
    console.error('Get progress error:', error)
    res.status(500).json({ error: '获取播放进度失败' })
  }
})

router.put('/:mediaId', async (req, res) => {
  try {
    const { positionSec, durationSec, completed } = req.body || {}
    const saved = await db.saveProgress(req.params.mediaId, { positionSec, durationSec, completed })
    // 未达到记录阈值时 saved 为 null，属于正常情况，不当成错误
    res.json(saved ?? { mediaId: req.params.mediaId, skipped: true })
  } catch (error) {
    console.error('Save progress error:', error)
    res.status(500).json({ error: '保存播放进度失败' })
  }
})

router.delete('/:mediaId', async (req, res) => {
  try {
    await db.clearProgress(req.params.mediaId)
    res.json({ success: true })
  } catch (error) {
    console.error('Clear progress item error:', error)
    res.status(500).json({ error: '清除观看记录失败' })
  }
})

export default router
