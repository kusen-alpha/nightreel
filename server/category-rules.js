/**
 * 分类层级规则：只允许两级，片单只能挂在二级分类上。
 * 这里保持纯函数，方便单测，也避免路由与存储各写一套判断。
 */

export const MAX_CATEGORY_LEVEL = 2
export const FALLBACK_CATEGORY_NAME = '未分类'

/** 由父级推导层级：无父级为一级，挂在一级下的为二级 */
export function resolveCategoryLevel(parentId, categories) {
  if (!parentId) return 1
  const parent = categories.find(item => item.id === parentId)
  if (!parent) throw new Error('父分类不存在')
  if (parent.parentId) throw new Error('最多支持两级分类')
  return 2
}

/** 片单只能绑定二级分类 */
export function isSecondLevel(category) {
  return Boolean(category && category.parentId)
}

/**
 * 把历史数据规范成两级：三级及更深的分类上溯挂到一级下，孤儿分类提升为一级。
 * 返回规范化后的完整列表，调用方自行比对差异落库。
 */
export function normalizeCategoryTree(categories) {
  const byId = new Map(categories.map(item => [item.id, item]))

  return categories.map(category => {
    let parentId = category.parentId && byId.has(category.parentId) ? category.parentId : null
    const seen = new Set([category.id])
    let cursor = parentId ? byId.get(parentId) : null

    while (cursor && cursor.parentId && !seen.has(cursor.id)) {
      seen.add(cursor.id)
      parentId = cursor.parentId
      cursor = byId.get(parentId) ?? null
      if (!cursor) {
        parentId = null
        break
      }
    }

    return { ...category, parentId, level: parentId ? 2 : 1 }
  })
}

/**
 * 把直接绑在一级分类上的片单迁到该一级下的「未分类」二级分类。
 * createId 由调用方注入，纯函数不自己生成 id。
 */
export function planGalleryCategoryMigration(categories, galleries, createId) {
  const byId = new Map(categories.map(item => [item.id, item]))
  const fallbackByRoot = new Map()
  categories.forEach(item => {
    if (item.parentId && item.name === FALLBACK_CATEGORY_NAME) {
      fallbackByRoot.set(item.parentId, item.id)
    }
  })

  const newCategories = []
  const galleryUpdates = []

  for (const gallery of galleries) {
    if (!gallery.categoryId) continue
    const category = byId.get(gallery.categoryId)
    if (!category || isSecondLevel(category)) continue

    let fallbackId = fallbackByRoot.get(category.id)
    if (!fallbackId) {
      fallbackId = createId()
      fallbackByRoot.set(category.id, fallbackId)
      newCategories.push({ id: fallbackId, name: FALLBACK_CATEGORY_NAME, parentId: category.id, level: 2 })
    }
    galleryUpdates.push({ galleryId: gallery.id, categoryId: fallbackId })
  }

  return { newCategories, galleryUpdates }
}
