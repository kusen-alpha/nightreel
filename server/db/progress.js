import { all, get, initDatabase, markDirty, tx } from './connection.js'

/** 看完的比例：到这里就算这一场放完了，不再出现在「接着看」里 */
export const FINISHED_RATIO = 0.92
/** 少于这个秒数不记录，避免刚点开就被当成看过 */
export const MIN_RECORD_SEC = 15

function mapProgressRow(row) {
  return {
    mediaId: row[0],
    positionSec: Number(row[1]) || 0,
    durationSec: Number(row[2]) || 0,
    completed: Boolean(row[3]),
    updatedAt: Number(row[4]) || 0
  }
}

/** 位置达到阈值才算看过：太短的不记、接近片尾的直接标记完成 */
export function normalizeProgress({ positionSec, durationSec, completed }) {
  const position = Math.max(0, Number(positionSec) || 0)
  const duration = Math.max(0, Number(durationSec) || 0)
  const finished = Boolean(completed) || (duration > 0 && position / duration >= FINISHED_RATIO)
  return { positionSec: position, durationSec: duration, completed: finished }
}

export async function getProgress(mediaId) {
  await initDatabase()
  const row = get(
    'SELECT media_id, position_sec, duration_sec, completed, updated_at FROM media_progress WHERE media_id = ?',
    [mediaId]
  )
  return row ? mapProgressRow(row) : null
}

/**
 * 写入进度：完成的记录保留标记但位置归零，续播时从头开始；
 * 未达到最小记录长度的直接忽略，返回 null 表示没有落库。
 */
export async function saveProgress(mediaId, payload) {
  const db = await initDatabase()
  const normalized = normalizeProgress(payload || {})
  const { positionSec, durationSec, completed } = normalized
  if (!completed && positionSec < MIN_RECORD_SEC) return null

  tx(() => {
    db.run(
      `INSERT OR REPLACE INTO media_progress (media_id, position_sec, duration_sec, completed, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      [mediaId, completed ? 0 : positionSec, durationSec, completed ? 1 : 0, Date.now()]
    )
  })
  markDirty()
  return getProgress(mediaId)
}

/** 历史 = 有进度记录、且影片还在的条目，按最近观看倒序 */
export async function getProgressHistory(limit = 200) {
  await initDatabase()
  const rows = all(
    `SELECT p.media_id, p.position_sec, p.duration_sec, p.completed, p.updated_at,
            m.name, m.type, m.url, m.thumbnail, m.duration, m.gallery_id, g.name
     FROM media_progress p
     JOIN media m ON m.id = p.media_id
     LEFT JOIN galleries g ON g.id = m.gallery_id
     WHERE p.completed = 0
     ORDER BY p.updated_at DESC
     LIMIT ?`,
    [Math.max(1, Math.min(500, Number(limit) || 200))]
  )

  return rows.map(row => ({
    ...mapProgressRow(row),
    name: row[5] || '',
    type: row[6],
    url: row[7],
    thumbnail: row[8] || null,
    duration: row[9] === null ? null : Number(row[9]),
    galleryId: row[10] || null,
    galleryName: row[11] || null
  }))
}

export async function clearProgress(mediaId) {
  const db = await initDatabase()
  tx(() => {
    if (mediaId) db.run('DELETE FROM media_progress WHERE media_id = ?', [mediaId])
    else db.run('DELETE FROM media_progress')
  })
  markDirty()
  return true
}
