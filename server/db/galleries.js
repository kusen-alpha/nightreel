import { all, count, get, initDatabase, markDirty, PAGE_SIZE, tx } from './connection.js'
import {
  decodeCursor,
  encodeCursor,
  mapGalleryRow,
  mapMediaRow,
  MEDIA_COLUMNS
} from './mappers.js'
import { getAllDescendantCategoryIds } from './categories.js'
import { removeUploadFile } from '../lib/files.js'

const GALLERY_SORTS = {
  created_desc: 'g.created_at DESC, g.id DESC',
  created_asc: 'g.created_at ASC, g.id ASC',
  name_asc: 'g.name ASC, g.id ASC',
  name_desc: 'g.name DESC, g.id DESC'
}

/**
 * 列表页需要拼贴封面和视频悬停预览，避免每张卡片再单独请求一次。
 * 图库数量通常不大，这里按图库逐个取最多 4 个封面即可。
 */
function attachCovers(galleries) {
  for (const gallery of galleries) {
    gallery.covers = all(
      `SELECT COALESCE(thumbnail, url) FROM media WHERE gallery_id = ?
       ORDER BY created_at DESC, id DESC LIMIT 4`,
      [gallery.id]
    ).map(row => row[0]).filter(Boolean)

    const video = get(
      `SELECT url FROM media WHERE gallery_id = ? AND type = 'video'
       ORDER BY created_at DESC, id DESC LIMIT 1`,
      [gallery.id]
    )
    gallery.previewVideo = video ? video[0] : null
  }
  return galleries
}

function fetchMediaPage(galleryId, cursor, limit) {
  const params = [galleryId]
  let where = 'gallery_id = ?'
  if (cursor) {
    where += ' AND (created_at < ? OR (created_at = ? AND id < ?))'
    params.push(cursor.createdAt, cursor.createdAt, cursor.id)
  }
  params.push(limit + 1)

  const rows = all(
    `SELECT ${MEDIA_COLUMNS} FROM media WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT ?`,
    params
  )
  const hasMore = rows.length > limit
  const media = rows.slice(0, limit).map(mapMediaRow)
  return {
    media,
    hasMore,
    nextCursor: hasMore && media.length ? encodeCursor(media[media.length - 1]) : null
  }
}

export async function getGalleries(options = {}) {
  await initDatabase()
  const { categoryId = null, search = '', sort = 'created_desc' } = options

  let query = `
    SELECT g.*,
           (SELECT COUNT(*) FROM media WHERE gallery_id = g.id) as media_count
    FROM galleries g
  `
  const conditions = []
  const params = []

  if (categoryId) {
    const categoryIds = await getAllDescendantCategoryIds(categoryId)
    conditions.push(`g.category_id IN (${categoryIds.map(() => '?').join(',')})`)
    params.push(...categoryIds)
  }

  const keyword = String(search || '').trim()
  if (keyword) {
    conditions.push('(g.name LIKE ? OR g.description LIKE ?)')
    params.push(`%${keyword}%`, `%${keyword}%`)
  }

  if (conditions.length) query += ` WHERE ${conditions.join(' AND ')}`
  query += ` ORDER BY ${GALLERY_SORTS[sort] || GALLERY_SORTS.created_desc}`

  return attachCovers(all(query, params).map(mapGalleryRow))
}

export async function getGallery(id, options = {}) {
  await initDatabase()
  const limit = Math.min(Math.max(Number(options.limit) || PAGE_SIZE, 1), 200)
  const row = get('SELECT * FROM galleries WHERE id = ?', [id])
  if (!row) return null

  const cursor = decodeCursor(options.cursor)
  const page = fetchMediaPage(id, cursor, limit)

  return {
    id: row[0],
    name: row[1],
    description: row[2],
    cover: row[3],
    categoryId: row[4],
    mediaType: row[5],
    createdAt: row[6],
    mediaCount: count('SELECT COUNT(*) FROM media WHERE gallery_id = ?', [id]),
    media: page.media,
    nextCursor: page.nextCursor,
    hasMore: page.hasMore
  }
}

export async function getGalleryMedia(galleryId, options = {}) {
  await initDatabase()
  const limit = Math.min(Math.max(Number(options.limit) || PAGE_SIZE, 1), 200)
  const cursor = decodeCursor(options.cursor)
  return fetchMediaPage(galleryId, cursor, limit)
}

export async function createGallery(data) {
  const db = await initDatabase()
  const now = Date.now()
  const gallery = {
    id: data.id,
    name: data.name,
    description: data.description || '',
    cover: data.cover || null,
    categoryId: data.category_id || null,
    mediaType: data.media_type || null,
    createdAt: now,
    mediaCount: 0
  }

  db.run(
    'INSERT INTO galleries (id, name, description, cover, category_id, media_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [gallery.id, gallery.name, gallery.description, gallery.cover, gallery.categoryId, gallery.mediaType, now]
  )
  markDirty()
  return gallery
}

export async function updateGallery(id, data) {
  const db = await initDatabase()
  const row = get('SELECT id FROM galleries WHERE id = ?', [id])
  if (!row) return null

  const updates = []
  const values = []

  if (data.name !== undefined) { updates.push('name = ?'); values.push(data.name) }
  if (data.description !== undefined) { updates.push('description = ?'); values.push(data.description) }
  if (data.cover !== undefined) { updates.push('cover = ?'); values.push(data.cover) }
  if (data.category_id !== undefined) { updates.push('category_id = ?'); values.push(data.category_id) }
  if (data.media_type !== undefined) { updates.push('media_type = ?'); values.push(data.media_type) }

  if (updates.length > 0) {
    values.push(id)
    db.run(`UPDATE galleries SET ${updates.join(', ')} WHERE id = ?`, values)
    markDirty()
  }

  const updated = get(
    `SELECT g.*, (SELECT COUNT(*) FROM media WHERE gallery_id = g.id) as media_count
     FROM galleries g WHERE g.id = ?`,
    [id]
  )
  return updated ? attachCovers([mapGalleryRow(updated)])[0] : null
}

export async function deleteGallery(id, deleteFiles = true) {
  const db = await initDatabase()

  const mediaRows = all('SELECT url, thumbnail FROM media WHERE gallery_id = ?', [id])
  const urls = mediaRows.flatMap(row => [row[0], row[1]]).filter(Boolean)

  tx(() => {
    if (deleteFiles) {
      db.run('DELETE FROM media WHERE gallery_id = ?', [id])
    } else {
      db.run('UPDATE media SET gallery_id = NULL WHERE gallery_id = ?', [id])
    }
    db.run('DELETE FROM galleries WHERE id = ?', [id])
  })

  if (deleteFiles) urls.forEach(removeUploadFile)
  return true
}
