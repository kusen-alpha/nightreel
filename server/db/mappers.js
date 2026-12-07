/** 行映射：数据库行 → 前端使用的 camelCase 结构，供各领域模块复用 */
export function mapCategoryRow(row) {
  return { id: row[0], name: row[1], parentId: row[2], level: row[3], createdAt: row[4] }
}

export function mapGalleryRow(row) {
  return {
    id: row[0],
    name: row[1],
    description: row[2],
    cover: row[3],
    categoryId: row[4],
    mediaType: row[5],
    createdAt: row[6],
    mediaCount: Number(row[7] ?? 0),
    covers: [],
    previewVideo: null
  }
}

export function mapMediaRow(row) {
  return {
    id: row[0],
    galleryId: row[1],
    type: row[2],
    url: row[3],
    thumbnail: row[4],
    name: row[5],
    width: row[6] ?? null,
    height: row[7] ?? null,
    duration: row[8] ?? null,
    favorite: Boolean(row[9]),
    caption: row[10] || '',
    createdAt: row[11]
  }
}

export const MEDIA_COLUMNS =
  'id, gallery_id, type, url, thumbnail, name, width, height, duration, favorite, caption, created_at'

export const MEDIA_COLUMNS_PREFIXED = MEDIA_COLUMNS.split(', ')
  .map(column => `m.${column}`)
  .join(', ')

export function encodeCursor(media) {
  return `${media.createdAt}:${media.id}`
}

export function decodeCursor(cursor) {
  if (!cursor || typeof cursor !== 'string') return null
  const index = cursor.indexOf(':')
  if (index < 0) return null
  const createdAt = Number(cursor.slice(0, index))
  const id = cursor.slice(index + 1)
  if (!Number.isFinite(createdAt) || !id) return null
  return { createdAt, id }
}
