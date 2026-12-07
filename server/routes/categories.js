import { Router } from 'express'
import { v4 as uuidv4 } from 'uuid'
import db from '../db/index.js'
import { authMiddleware } from '../middleware/auth.js'

const router = Router()

router.use(authMiddleware)

router.get('/', async (req, res) => {
  try {
    res.json(await db.getCategories())
  } catch (error) {
    console.error('Get categories error:', error)
    res.status(500).json({ error: '获取分类失败' })
  }
})

router.post('/', async (req, res) => {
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

router.put('/:id', async (req, res) => {
  try {
    const { name, parent_id } = req.body || {}
    if (!String(name || '').trim()) return res.status(400).json({ error: '分类名称不能为空' })

    const categories = await db.getCategories()
    const target = categories.find(item => item.id === req.params.id)
    if (!target) return res.status(404).json({ error: '分类不存在' })

    // 仅二级分类允许更换所属一级分类；一级分类移动会产生三级结构
    if (parent_id !== undefined && parent_id !== target.parentId) {
      if (!target.parentId) return res.status(400).json({ error: '一级分类不支持移动' })
      if (!parent_id) return res.status(400).json({ error: '二级分类必须挂在一级分类下' })
      const parent = categories.find(item => item.id === parent_id)
      if (!parent || parent.parentId) {
        return res.status(400).json({ error: '只能移动到一级分类' })
      }
    }

    const category = await db.updateCategory(req.params.id, {
      name: String(name).trim(),
      ...(parent_id !== undefined && target.parentId ? { parent_id } : {})
    })
    res.json(category)
  } catch (error) {
    console.error('Update category error:', error)
    res.status(500).json({ error: '更新分类失败' })
  }
})

router.delete('/:id', async (req, res) => {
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

export default router
