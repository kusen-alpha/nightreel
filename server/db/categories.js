import { all, count, get, initDatabase, markDirty, tx } from './connection.js'
import { mapCategoryRow } from './mappers.js'

export async function getCategories() {
  await initDatabase()
  return all('SELECT * FROM categories ORDER BY created_at ASC').map(mapCategoryRow)
}

export async function getCategoryById(id) {
  await initDatabase()
  const row = get('SELECT * FROM categories WHERE id = ?', [id])
  return row ? mapCategoryRow(row) : null
}

export async function countGalleriesInCategory(categoryId) {
  await initDatabase()
  return count('SELECT COUNT(*) FROM galleries WHERE category_id = ?', [categoryId])
}

export async function createCategory(data) {
  const db = await initDatabase()
  const now = Date.now()
  db.run(
    'INSERT INTO categories (id, name, parent_id, level, created_at) VALUES (?, ?, ?, ?, ?)',
    [data.id, data.name, data.parent_id || null, data.level || 1, now]
  )
  markDirty()
  return { id: data.id, name: data.name, parentId: data.parent_id || null, level: data.level || 1, createdAt: now }
}

export async function updateCategory(id, data) {
  const db = await initDatabase()
  const row = get('SELECT id FROM categories WHERE id = ?', [id])
  if (!row) return null

  const updates = []
  const values = []
  if (data.name !== undefined) {
    updates.push('name = ?')
    values.push(data.name)
  }
  if (data.parent_id !== undefined) {
    updates.push('parent_id = ?', 'level = ?')
    values.push(data.parent_id || null, data.parent_id ? 2 : 1)
  }

  if (updates.length) {
    values.push(id)
    db.run(`UPDATE categories SET ${updates.join(', ')} WHERE id = ?`, values)
    markDirty()
  }

  const updated = get('SELECT id, name, parent_id, level, created_at FROM categories WHERE id = ?', [id])
  return updated ? mapCategoryRow(updated) : null
}

export async function deleteCategory(id) {
  const db = await initDatabase()
  tx(() => {
    db.run('UPDATE galleries SET category_id = NULL WHERE category_id = ?', [id])
    db.run('UPDATE categories SET parent_id = NULL WHERE parent_id = ?', [id])
    db.run('DELETE FROM categories WHERE id = ?', [id])
  })
  return true
}

export async function getAllDescendantCategoryIds(categoryId) {
  await initDatabase()
  const rows = all('SELECT id, parent_id FROM categories')
  const childrenOf = new Map()
  rows.forEach(([id, parentId]) => {
    const key = parentId || '__root__'
    if (!childrenOf.has(key)) childrenOf.set(key, [])
    childrenOf.get(key).push(id)
  })

  const result = []
  const stack = [categoryId]
  const seen = new Set()
  while (stack.length) {
    const current = stack.pop()
    if (seen.has(current)) continue
    seen.add(current)
    result.push(current)
    stack.push(...(childrenOf.get(current) || []))
  }
  return result
}
