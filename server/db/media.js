import { all, count, get, initDatabase, markDirty, tx } from './connection.js'
import { mapMediaRow, MEDIA_COLUMNS, MEDIA_COLUMNS_PREFIXED } from './mappers.js'
import { removeUploadFile } from '../lib/files.js'

function normalizeMediaItem(galleryId, item, now, index) {
  return {
    id: item.id,
    galleryId,
    type: item.type,
    url: item.url,
    thumbnail: item.thumbnail || null,
    name: item.name || `Media ${now}-${index}`,
    width: Number.isFinite(Number(item.width)) ? Number(item.width) : null,
    height: Number.isFinite(Number(item.height)) ? Number(item.height) : null,
    duration: Number.isFinite(Number(item.duration)) ? Number(item.duration) : null,
    createdAt: now + index
  }
}

export async function addMediaBatch(galleryId, items) {
  const db = await initDatabase()

  const galleryRow = get('SELECT id, media_type FROM galleries WHERE id = ?', [galleryId])
  if (!galleryRow) throw new Error('图库不存在')

  const mediaType = galleryRow[1]
  if (mediaType) {
    const invalid = items.find(item => item.type !== mediaType)
    if (invalid) {
      throw new Error(`此图库只能添加${mediaType === 'image' ? '图片' : '视频'}文件`)
    }
  }

  const existing = count('SELECT COUNT(*) FROM media WHERE gallery_id = ?', [galleryId])
  const now = Date.now()
  const prepared = items.map((item, index) => normalizeMediaItem(galleryId, item, now, index))

  tx(() => {
    for (const media of prepared) {
      db.run(
        `INSERT INTO media (id, gallery_id, type, url, thumbnail, name, width, height, duration, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [media.id, media.galleryId, media.type, media.url, media.thumbnail, media.name,
          media.width, media.height, media.duration, media.createdAt]
      )
    }

    if (existing === 0 && prepared.length > 0) {
      // 封面优先用缩略图：卡片只需几百像素，避免列表页直接加载原图。
      // 列表按时间倒序，封面取本批最新的一条，和前端展示顺序保持一致。
      const newest = prepared[prepared.length - 1]
      db.run('UPDATE galleries SET cover = ? WHERE id = ?', [newest.thumbnail || newest.url, galleryId])
    }
    if (!mediaType && prepared.length > 0) {
      // 混合上传不锁定类型，否则之后另一类文件会被单类型校验挡住
      const uniform = prepared.every(item => item.type === prepared[0].type)
      if (uniform) {
        db.run('UPDATE galleries SET media_type = ? WHERE id = ?', [prepared[0].type, galleryId])
      }
    }
  })

  return prepared
}

export async function addMedia(galleryId, data) {
  const [media] = await addMediaBatch(galleryId, [data])
  return media
}

export async function deleteMedia(id, deleteFile = true) {
  const db = await initDatabase()

  const row = get('SELECT url, thumbnail, gallery_id FROM media WHERE id = ?', [id])
  if (!row) return false

  const [url, thumbnail, galleryId] = row

  tx(() => {
    db.run('DELETE FROM media WHERE id = ?', [id])
    db.run('DELETE FROM media_progress WHERE media_id = ?', [id])

    // 删除的是封面时，自动回退到剩余最新的一张，避免列表出现裂图
    if (galleryId) {
      const gallery = get('SELECT cover FROM galleries WHERE id = ?', [galleryId])
      if (gallery && (gallery[0] === url || gallery[0] === thumbnail)) {
        const next = get(
          `SELECT COALESCE(thumbnail, url) FROM media WHERE gallery_id = ?
           ORDER BY created_at DESC, id DESC LIMIT 1`,
          [galleryId]
        )
        db.run('UPDATE galleries SET cover = ? WHERE id = ?', [next ? next[0] : null, galleryId])
      }
    }
  })

  if (deleteFile) {
    removeUploadFile(url)
    if (thumbnail && thumbnail !== url) removeUploadFile(thumbnail)
  }
  return true
}

export async function getUncategorizedMedia() {
  await initDatabase()
  return all(
    `SELECT ${MEDIA_COLUMNS} FROM media WHERE gallery_id IS NULL ORDER BY created_at DESC, id DESC`
  ).map(mapMediaRow)
}

/** 跨片单的收藏列表，附带所属片单名称，供「我的收藏」页使用 */
export async function getFavoriteMedia() {
  await initDatabase()
  return all(
    `SELECT ${MEDIA_COLUMNS_PREFIXED}, g.name
     FROM media m
     LEFT JOIN galleries g ON g.id = m.gallery_id
     WHERE m.favorite = 1
     ORDER BY m.created_at DESC, m.id DESC`
  ).map(row => ({ ...mapMediaRow(row), galleryName: row[12] || '' }))
}

/** 更新单条媒体的心动标记或配文，返回最新记录供前端就地刷新 */
export async function updateMedia(id, patch = {}) {
  const db = await initDatabase()
  const row = get('SELECT id FROM media WHERE id = ?', [id])
  if (!row) return null

  const updates = []
  const values = []
  if (patch.favorite !== undefined) {
    updates.push('favorite = ?')
    values.push(patch.favorite ? 1 : 0)
  }
  if (patch.caption !== undefined) {
    updates.push('caption = ?')
    values.push(String(patch.caption).slice(0, 400))
  }
  if (updates.length) {
    values.push(id)
    db.run(`UPDATE media SET ${updates.join(', ')} WHERE id = ?`, values)
    markDirty()
  }

  const updated = get(`SELECT ${MEDIA_COLUMNS} FROM media WHERE id = ?`, [id])
  return updated ? mapMediaRow(updated) : null
}

export async function countUncategorizedMedia() {
  await initDatabase()
  return count('SELECT COUNT(*) FROM media WHERE gallery_id IS NULL')
}
