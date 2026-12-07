import initSqlJs from 'sql.js'
import bcrypt from 'bcryptjs'
import { randomUUID } from 'crypto'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'fs'
import { normalizeCategoryTree, planGalleryCategoryMigration } from './category-rules.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const dataDir = join(__dirname, '..', 'data')
if (!existsSync(dataDir)) {
  mkdirSync(dataDir, { recursive: true })
}

const dbPath = join(dataDir, 'gallery.db')
const tmpDbPath = join(dataDir, 'gallery.db.tmp')
const jsonDbPath = join(dataDir, 'db.json')

const PAGE_SIZE = 60
const SAVE_DELAY = 120

let db = null
let SQL = null
let dirty = false
let saveTimer = null

/* ------------------------------------------------------------------ */
/* 初始化与持久化                                                      */
/* ------------------------------------------------------------------ */

async function initDatabase() {
  if (db) return db

  SQL = await initSqlJs()

  if (existsSync(dbPath)) {
    const buffer = readFileSync(dbPath)
    db = new SQL.Database(buffer)
    migrateSchema()
  } else {
    db = new SQL.Database()
    createTables()
    insertDefaultData()
  }

  db.run('PRAGMA foreign_keys = ON')
  normalizeCategoryHierarchy()
  saveNow()
  return db
}

/**
 * 启动时把历史数据收敛成「两级分类 + 片单只挂二级」：
 * 三级及更深的分类上溯到一级下，直接绑一级的片单迁入该一级下的「未分类」。
 * 每次都跑一遍，数据已合规时不做任何写入。
 */
function normalizeCategoryHierarchy() {
  const rows = all('SELECT id, name, parent_id, level, created_at FROM categories').map(mapCategoryRow)
  if (!rows.length) return

  const normalized = normalizeCategoryTree(rows)
  const changed = normalized.filter((item, index) => {
    const before = rows[index]
    return item.parentId !== before.parentId || item.level !== before.level
  })

  const galleries = all('SELECT id, category_id FROM galleries WHERE category_id IS NOT NULL').map(
    ([id, categoryId]) => ({ id, categoryId })
  )
  const { newCategories, galleryUpdates } = planGalleryCategoryMigration(normalized, galleries, randomUUID)

  if (!changed.length && !newCategories.length && !galleryUpdates.length) return

  tx(() => {
    for (const item of changed) {
      db.run('UPDATE categories SET parent_id = ?, level = ? WHERE id = ?', [item.parentId, item.level, item.id])
    }
    for (const item of newCategories) {
      db.run('INSERT INTO categories (id, name, parent_id, level, created_at) VALUES (?, ?, ?, ?, ?)', [
        item.id,
        item.name,
        item.parentId,
        item.level,
        Date.now()
      ])
    }
    for (const item of galleryUpdates) {
      db.run('UPDATE galleries SET category_id = ? WHERE id = ?', [item.categoryId, item.galleryId])
    }
  })
  markDirty()
}

/**
 * 写入只标记脏数据并合并落盘：一次上传 50 个文件不会触发 50 次全库序列化。
 * 服务退出与关键写操作会同步 flush，避免丢失。
 */
function markDirty() {
  dirty = true
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    flush()
  }, SAVE_DELAY)
}

function flush() {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  if (!dirty || !db) return
  try {
    const buffer = Buffer.from(db.export())
    // 先写临时文件再原子替换，避免进程中断留下半个数据库
    writeFileSync(tmpDbPath, buffer)
    renameSync(tmpDbPath, dbPath)
    dirty = false
  } catch (error) {
    console.error('Failed to persist database:', error)
  }
}

function saveNow() {
  dirty = true
  flush()
}

function tx(fn) {
  db.run('BEGIN')
  try {
    const result = fn()
    db.run('COMMIT')
    markDirty()
    return result
  } catch (error) {
    try { db.run('ROLLBACK') } catch { /* ignore */ }
    throw error
  }
}

function all(sql, params = []) {
  const result = db.exec(sql, params)
  if (!result.length) return []
  return result[0].values
}

function get(sql, params = []) {
  const rows = all(sql, params)
  return rows[0] ?? null
}

function count(sql, params = []) {
  const row = get(sql, params)
  return Number(row?.[0] ?? 0)
}

/* ------------------------------------------------------------------ */
/* 表结构                                                              */
/* ------------------------------------------------------------------ */

function createTables() {
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )
  `)

  db.run(`
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      parent_id TEXT,
      level INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (parent_id) REFERENCES categories(id) ON DELETE SET NULL
    )
  `)

  db.run(`
    CREATE TABLE IF NOT EXISTS galleries (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      cover TEXT,
      category_id TEXT,
      media_type TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
    )
  `)

  db.run(`
    CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY,
      gallery_id TEXT,
      type TEXT NOT NULL,
      url TEXT NOT NULL,
      thumbnail TEXT,
      name TEXT,
      width INTEGER,
      height INTEGER,
      duration REAL,
      favorite INTEGER NOT NULL DEFAULT 0,
      caption TEXT DEFAULT '',
      created_at INTEGER NOT NULL,
      FOREIGN KEY (gallery_id) REFERENCES galleries(id) ON DELETE SET NULL
    )
  `)

  db.run(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    )
  `)

  createIndexes()
}

function createIndexes() {
  db.run('CREATE INDEX IF NOT EXISTS idx_categories_parent ON categories(parent_id)')
  db.run('CREATE INDEX IF NOT EXISTS idx_galleries_category ON galleries(category_id)')
  db.run('CREATE INDEX IF NOT EXISTS idx_media_gallery ON media(gallery_id)')
  db.run('CREATE INDEX IF NOT EXISTS idx_media_gallery_created ON media(gallery_id, created_at DESC, id DESC)')
}

/** 对已有数据库做增量迁移，不破坏现有数据 */
function migrateSchema() {
  createTables()
  ensureColumns('media', {
    width: 'INTEGER',
    height: 'INTEGER',
    duration: 'REAL',
    favorite: 'INTEGER NOT NULL DEFAULT 0',
    caption: 'TEXT DEFAULT \'\''
  })
  createIndexes()
}

function ensureColumns(table, columns) {
  const rows = all(`PRAGMA table_info(${table})`)
  const existing = new Set(rows.map(row => row[1]))
  for (const [name, type] of Object.entries(columns)) {
    if (!existing.has(name)) {
      db.run(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`)
    }
  }
}

/* ------------------------------------------------------------------ */
/* 兼容旧版 JSON 数据                                                  */
/* ------------------------------------------------------------------ */

function insertDefaultData() {
  const hashedPassword = bcrypt.hashSync('admin', 10)
  db.run(
    'INSERT INTO users (username, password, created_at) VALUES (?, ?, ?)',
    ['admin', hashedPassword, Date.now()]
  )
}

async function migrateFromJson() {
  if (!existsSync(jsonDbPath)) return false

  try {
    const jsonData = JSON.parse(readFileSync(jsonDbPath, 'utf-8'))

    tx(() => {
      if (jsonData.users?.length && count('SELECT COUNT(*) FROM users') === 0) {
        for (const user of jsonData.users) {
          db.run(
            'INSERT INTO users (id, username, password, created_at) VALUES (?, ?, ?, ?)',
            [user.id, user.username, user.password, user.created_at]
          )
        }
      }

      if (jsonData.categories?.length && count('SELECT COUNT(*) FROM categories') === 0) {
        for (const cat of jsonData.categories) {
          db.run(
            'INSERT INTO categories (id, name, parent_id, level, created_at) VALUES (?, ?, ?, ?, ?)',
            [cat.id, cat.name, cat.parent_id || null, cat.level, cat.created_at]
          )
        }
      }

      if (jsonData.galleries?.length && count('SELECT COUNT(*) FROM galleries') === 0) {
        for (const gal of jsonData.galleries) {
          db.run(
            'INSERT INTO galleries (id, name, description, cover, category_id, media_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [gal.id, gal.name, gal.description || '', gal.cover, gal.category_id || null, gal.media_type || null, gal.created_at]
          )
        }
      }

      if (jsonData.media?.length && count('SELECT COUNT(*) FROM media') === 0) {
        for (const m of jsonData.media) {
          db.run(
            'INSERT INTO media (id, gallery_id, type, url, thumbnail, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [m.id, m.gallery_id || null, m.type, m.url, m.thumbnail || null, m.name, m.created_at]
          )
        }
      }

      if (jsonData.settings && Object.keys(jsonData.settings).length > 0) {
        for (const [key, value] of Object.entries(jsonData.settings)) {
          db.run(
            'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
            [key, JSON.stringify(value)]
          )
        }
      }
    })

    return true
  } catch (error) {
    console.error('Migration error:', error)
    return false
  }
}

/* ------------------------------------------------------------------ */
/* 行映射                                                              */
/* ------------------------------------------------------------------ */

function mapCategoryRow(row) {
  return { id: row[0], name: row[1], parentId: row[2], level: row[3], createdAt: row[4] }
}

function mapGalleryRow(row) {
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

function mapMediaRow(row) {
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

const MEDIA_COLUMNS =
  'id, gallery_id, type, url, thumbnail, name, width, height, duration, favorite, caption, created_at'

const MEDIA_COLUMNS_PREFIXED = MEDIA_COLUMNS.split(', ')
  .map(column => `m.${column}`)
  .join(', ')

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

function encodeCursor(media) {
  return `${media.createdAt}:${media.id}`
}

function decodeCursor(cursor) {
  if (!cursor || typeof cursor !== 'string') return null
  const index = cursor.indexOf(':')
  if (index < 0) return null
  const createdAt = Number(cursor.slice(0, index))
  const id = cursor.slice(index + 1)
  if (!Number.isFinite(createdAt) || !id) return null
  return { createdAt, id }
}

/* ------------------------------------------------------------------ */
/* 用户                                                                */
/* ------------------------------------------------------------------ */

export async function getUser(username) {
  await initDatabase()
  const row = get('SELECT * FROM users WHERE username = ?', [username])
  return row ? { id: row[0], username: row[1], password: row[2], createdAt: row[3] } : null
}

export async function getUserById(id) {
  await initDatabase()
  const row = get('SELECT * FROM users WHERE id = ?', [id])
  return row ? { id: row[0], username: row[1], password: row[2], createdAt: row[3] } : null
}

export async function updateUserPassword(id, newPassword) {
  await initDatabase()
  const hashedPassword = bcrypt.hashSync(newPassword, 10)
  db.run('UPDATE users SET password = ? WHERE id = ?', [hashedPassword, id])
  saveNow()
  return true
}

/* ------------------------------------------------------------------ */
/* 分类                                                                */
/* ------------------------------------------------------------------ */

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
  await initDatabase()
  const now = Date.now()
  db.run(
    'INSERT INTO categories (id, name, parent_id, level, created_at) VALUES (?, ?, ?, ?, ?)',
    [data.id, data.name, data.parent_id || null, data.level || 1, now]
  )
  markDirty()
  return { id: data.id, name: data.name, parentId: data.parent_id || null, level: data.level || 1, createdAt: now }
}

export async function updateCategory(id, data) {
  await initDatabase()
  const row = get('SELECT id FROM categories WHERE id = ?', [id])
  if (!row) return null
  db.run('UPDATE categories SET name = ? WHERE id = ?', [data.name, id])
  markDirty()
  return { id, name: data.name }
}

export async function deleteCategory(id) {
  await initDatabase()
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

/* ------------------------------------------------------------------ */
/* 图库                                                                */
/* ------------------------------------------------------------------ */

const GALLERY_SORTS = {
  created_desc: 'g.created_at DESC, g.id DESC',
  created_asc: 'g.created_at ASC, g.id ASC',
  name_asc: 'g.name ASC, g.id ASC',
  name_desc: 'g.name DESC, g.id DESC'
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

export async function getGalleryMedia(galleryId, options = {}) {
  await initDatabase()
  const limit = Math.min(Math.max(Number(options.limit) || PAGE_SIZE, 1), 200)
  const cursor = decodeCursor(options.cursor)
  return fetchMediaPage(galleryId, cursor, limit)
}

export async function createGallery(data) {
  await initDatabase()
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
  await initDatabase()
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

function removeUploadFile(url) {
  if (!url || typeof url !== 'string' || !url.startsWith('/uploads/')) return
  const filePath = join(__dirname, '..', url)
  try {
    if (existsSync(filePath)) unlinkSync(filePath)
  } catch (error) {
    console.error('Failed to delete file:', filePath, error)
  }
}

export async function deleteGallery(id, deleteFiles = true) {
  await initDatabase()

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

/* ------------------------------------------------------------------ */
/* 媒体                                                                */
/* ------------------------------------------------------------------ */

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
  await initDatabase()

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
  await initDatabase()

  const row = get('SELECT url, thumbnail, gallery_id FROM media WHERE id = ?', [id])
  if (!row) return false

  const [url, thumbnail, galleryId] = row

  tx(() => {
    db.run('DELETE FROM media WHERE id = ?', [id])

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
  await initDatabase()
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

/* ------------------------------------------------------------------ */
/* 设置                                                                */
/* ------------------------------------------------------------------ */

export async function getSettings() {
  await initDatabase()
  const settings = {}
  for (const row of all('SELECT key, value FROM settings')) {
    try {
      settings[row[0]] = JSON.parse(row[1])
    } catch {
      settings[row[0]] = row[1]
    }
  }
  return settings
}

export async function updateSettings(patch) {
  await initDatabase()
  const entries = Object.entries(patch || {})
  if (!entries.length) return getSettings()

  tx(() => {
    for (const [key, value] of entries) {
      db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, JSON.stringify(value)])
    }
  })
  return getSettings()
}

export async function updateSetting(key, value) {
  await updateSettings({ [key]: value })
  return true
}

/* ------------------------------------------------------------------ */
/* 生命周期                                                            */
/* ------------------------------------------------------------------ */

export async function initApp() {
  await initDatabase()
  await migrateFromJson()
}

export function shutdown() {
  flush()
}

export default {
  initApp,
  shutdown,
  flush,
  getUser,
  getUserById,
  updateUserPassword,
  getCategories,
  getCategoryById,
  countGalleriesInCategory,
  createCategory,
  updateCategory,
  deleteCategory,
  getAllDescendantCategoryIds,
  getGalleries,
  getGallery,
  getGalleryMedia,
  createGallery,
  updateGallery,
  deleteGallery,
  addMedia,
  addMediaBatch,
  updateMedia,
  deleteMedia,
  getUncategorizedMedia,
  getFavoriteMedia,
  countUncategorizedMedia,
  getSettings,
  updateSettings,
  updateSetting
}
