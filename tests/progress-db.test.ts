import { mkdirSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { randomUUID } from 'crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// 进度表会写进 storage 目录，这里整体指向临时目录，避免动到真实数据
const storageDir = mkdtempSync(join(tmpdir(), 'nightreel-progress-'))
process.env.GALLERY_STORAGE_DIR = storageDir
mkdirSync(join(storageDir, 'db'), { recursive: true })
mkdirSync(join(storageDir, 'uploads', 'images'), { recursive: true })
mkdirSync(join(storageDir, 'uploads', 'thumbs'), { recursive: true })

const db = (await import('../server/db/index.js')).default
const { initDatabase, shutdown } = await import('../server/db/connection.js')

let galleryId = ''
let mediaId = ''

beforeAll(async () => {
  await initDatabase()
  const gallery = await db.createGallery({ id: randomUUID(), name: '进度测试', description: '' })
  galleryId = gallery.id
  const added = await db.addMediaBatch(galleryId, [
    { id: randomUUID(), type: 'video', url: '/uploads/a.mp4', name: 'a.mp4', duration: 120 }
  ])
  mediaId = added[0].id
})

afterAll(() => {
  shutdown()
  rmSync(storageDir, { recursive: true, force: true })
})

describe('观看进度', () => {
  it('不到 15 秒不落库', async () => {
    expect(await db.saveProgress(mediaId, { positionSec: 8, durationSec: 120 })).toBeNull()
    expect(await db.getProgress(mediaId)).toBeNull()
  })

  it('记录之后可以读回，并出现在接着看里', async () => {
    const saved = await db.saveProgress(mediaId, { positionSec: 34, durationSec: 120 })
    expect(saved?.positionSec).toBe(34)
    expect(saved?.completed).toBe(false)

    const history = await db.getProgressHistory()
    expect(history).toHaveLength(1)
    expect(history[0].mediaId).toBe(mediaId)
    expect(history[0].galleryId).toBe(galleryId)
    expect(history[0].name).toBe('a.mp4')
  })

  it('看到 92% 以上算放完，并从接着看里移出', async () => {
    const saved = await db.saveProgress(mediaId, { positionSec: 116, durationSec: 120 })
    expect(saved?.completed).toBe(true)
    // 完成的位置归零，下次从头开始
    expect(saved?.positionSec).toBe(0)

    expect(await db.getProgressHistory()).toHaveLength(0)
  })

  it('清空后什么都不剩', async () => {
    await db.saveProgress(mediaId, { positionSec: 40, durationSec: 120 })
    await db.clearProgress()
    expect(await db.getProgress(mediaId)).toBeNull()
    expect(await db.getProgressHistory()).toHaveLength(0)
  })

  it('删除影片时连带清掉进度', async () => {
    await db.saveProgress(mediaId, { positionSec: 50, durationSec: 120 })
    await db.deleteMedia(mediaId, false)
    expect(await db.getProgress(mediaId)).toBeNull()
  })
})
