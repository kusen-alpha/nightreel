import { Router } from 'express'
import { v4 as uuidv4 } from 'uuid'
import db from '../db/index.js'
import { authMiddleware } from '../middleware/auth.js'
import { sanitizeMediaItem } from '../lib/upload.js'

const router = Router()

router.use(authMiddleware)

router.get('/', async (req, res) => {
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

router.post('/', async (req, res) => {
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

router.get('/:id', async (req, res) => {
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

router.put('/:id', async (req, res) => {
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

router.delete('/:id', async (req, res) => {
  try {
    const deleteFiles = req.query.deleteFiles !== 'false'
    await db.deleteGallery(req.params.id, deleteFiles)
    res.json({ success: true })
  } catch (error) {
    console.error('Delete gallery error:', error)
    res.status(500).json({ error: '删除图库失败' })
  }
})

router.post('/:id/media/batch', async (req, res) => {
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

router.post('/:id/media', async (req, res) => {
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

router.get('/:id/media', async (req, res) => {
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

export default router
