import initSqlJs from 'sql.js'
import bcrypt from 'bcryptjs'
import { randomUUID } from 'crypto'
import { existsSync, readFileSync, writeFileSync, renameSync } from 'fs'
import {
  DB_PATH,
  TMP_DB_PATH,
  JSON_DB_PATH,
  ensureRuntimeDirs
} from '../config.js'
import { mapCategoryRow } from './mappers.js'
import { normalizeCategoryTree, planGalleryCategoryMigration } from '../lib/category-rules.js'

export const PAGE_SIZE = 60
const SAVE_DELAY = 120

let db = null
let SQL = null
let dirty = false
let saveTimer = null

/* ------------------------------------------------------------------ */
/* 初始化与持久化                                                      */
/* ------------------------------------------------------------------ */

export async function initDatabase() {
  if (db) return db

  ensureRuntimeDirs()
  SQL = await initSqlJs()

  if (existsSync(DB_PATH)) {
    const buffer = readFileSync(DB_PATH)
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
export function markDirty() {
  dirty = true
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    flush()
  }, SAVE_DELAY)
}

export function flush() {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  if (!dirty || !db) return
  try {
    ensureRuntimeDirs()
    const buffer = Buffer.from(db.export())
    // 先写临时文件再原子替换，避免进程中断留下半个数据库
    writeFileSync(TMP_DB_PATH, buffer)
    renameSync(TMP_DB_PATH, DB_PATH)
    dirty = false
  } catch (error) {
    console.error('Failed to persist database:', error)
  }
}

export function saveNow() {
  dirty = true
  flush()
}

export function shutdown() {
  flush()
}

export function tx(fn) {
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

export function all(sql, params = []) {
  const result = db.exec(sql, params)
  if (!result.length) return []
  return result[0].values
}

export function get(sql, params = []) {
  const rows = all(sql, params)
  return rows[0] ?? null
}

export function count(sql, params = []) {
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

  db.run(`
    CREATE TABLE IF NOT EXISTS media_progress (
      media_id TEXT PRIMARY KEY,
      position_sec REAL NOT NULL DEFAULT 0,
      duration_sec REAL NOT NULL DEFAULT 0,
      completed INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (media_id) REFERENCES media(id) ON DELETE CASCADE
    )
  `)

  createIndexes()
}

function createIndexes() {
  db.run('CREATE INDEX IF NOT EXISTS idx_categories_parent ON categories(parent_id)')
  db.run('CREATE INDEX IF NOT EXISTS idx_galleries_category ON galleries(category_id)')
  db.run('CREATE INDEX IF NOT EXISTS idx_media_gallery ON media(gallery_id)')
  db.run('CREATE INDEX IF NOT EXISTS idx_media_gallery_created ON media(gallery_id, created_at DESC, id DESC)')
  db.run('CREATE INDEX IF NOT EXISTS idx_progress_updated ON media_progress(updated_at DESC)')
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

function insertDefaultData() {
  const hashedPassword = bcrypt.hashSync('admin', 10)
  db.run(
    'INSERT INTO users (username, password, created_at) VALUES (?, ?, ?)',
    ['admin', hashedPassword, Date.now()]
  )
}

/* ------------------------------------------------------------------ */
/* 兼容旧版 JSON 数据                                                  */
/* ------------------------------------------------------------------ */

export async function migrateFromJson() {
  if (!existsSync(JSON_DB_PATH)) return false

  try {
    const jsonData = JSON.parse(readFileSync(JSON_DB_PATH, 'utf-8'))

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

