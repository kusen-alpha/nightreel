import { Router } from 'express'
import db from '../db/index.js'
import { authMiddleware } from '../middleware/auth.js'

const router = Router()

router.use(authMiddleware)

router.patch('/:id', async (req, res) => {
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

router.delete('/:id', async (req, res) => {
  try {
    await db.deleteMedia(req.params.id)
    res.json({ success: true })
  } catch (error) {
    console.error('Delete media error:', error)
    res.status(500).json({ error: '删除媒体失败' })
  }
})

router.get('/favorites', async (req, res) => {
  try {
    res.json(await db.getFavoriteMedia())
  } catch (error) {
    console.error('Get favorite media error:', error)
    res.status(500).json({ error: '获取收藏影片失败' })
  }
})

router.get('/uncategorized', async (req, res) => {
  try {
    res.json(await db.getUncategorizedMedia())
  } catch (error) {
    console.error('Get uncategorized media error:', error)
    res.status(500).json({ error: '获取未分类媒体失败' })
  }
})

router.get('/uncategorized/count', async (req, res) => {
  try {
    res.json({ count: await db.countUncategorizedMedia() })
  } catch (error) {
    console.error('Count uncategorized media error:', error)
    res.status(500).json({ error: '获取未分类数量失败' })
  }
})

export default router
