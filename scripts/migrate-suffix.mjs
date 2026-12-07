import { existsSync, renameSync } from 'fs'
import { join } from 'path'
import { UPLOAD_DIR, UPLOAD_SUFFIX } from '../server/config.js'
import { all, flush, initDatabase, shutdown, tx } from '../server/db/connection.js'

/**
 * 把历史媒体文件重命名为「原文件名 + 伪装后缀」并同步数据库引用。
 * 用法：
 *   node scripts/migrate-suffix.mjs          只打印计划（dry-run）
 *   node scripts/migrate-suffix.mjs --apply  执行重命名并更新数据库
 * 执行前请先停止服务，避免内存数据库回写覆盖本次修改。
 */

const PREFIX = '/uploads/'
const apply = process.argv.includes('--apply')

const database = await initDatabase()

const mediaRows = all('SELECT id, url, thumbnail FROM media')
const galleryRows = all('SELECT id, cover FROM galleries')

const mapping = new Map()
const renames = []
const skipped = []

function planUrl(url) {
  if (typeof url !== 'string' || !url.startsWith(PREFIX)) return url
  if (UPLOAD_SUFFIX && url.endsWith(UPLOAD_SUFFIX)) return url
  const oldPath = join(UPLOAD_DIR, url.slice(PREFIX.length))
  if (!existsSync(oldPath)) {
    skipped.push(`${url}（文件不存在）`)
    return url
  }
  const newUrl = `${url}${UPLOAD_SUFFIX}`
  const newPath = `${oldPath}${UPLOAD_SUFFIX}`
  if (!mapping.has(url)) {
    if (existsSync(newPath)) {
      skipped.push(`${url}（目标已存在）`)
      return url
    }
    mapping.set(url, newUrl)
    renames.push({ oldPath, newPath })
  }
  return newUrl
}

for (const [id, url, thumbnail] of mediaRows) {
  void id
  planUrl(url)
  planUrl(thumbnail)
}
for (const [id, cover] of galleryRows) {
  void id
  planUrl(cover)
}

console.log(`待重命名文件：${renames.length}`)
for (const item of renames) console.log(`  ${item.oldPath} -> ${item.newPath}`)
if (skipped.length) {
  console.log(`跳过：${skipped.length}`)
  for (const item of skipped) console.log(`  ${item}`)
}

if (!apply) {
  console.log('dry-run 结束，加 --apply 执行')
  shutdown()
  process.exit(0)
}

if (!renames.length) {
  console.log('没有需要迁移的文件')
  shutdown()
  process.exit(0)
}

const mapUrl = url => (typeof url === 'string' && mapping.get(url)) || url

// 先改名，失败则回滚已改的文件，避免数据库与磁盘不一致
const done = []
try {
  for (const item of renames) {
    renameSync(item.oldPath, item.newPath)
    done.push(item)
  }
} catch (error) {
  for (const item of done.reverse()) {
    try {
      renameSync(item.newPath, item.oldPath)
    } catch (rollbackError) {
      console.error('回滚失败:', item.newPath, rollbackError)
    }
  }
  console.error('重命名失败，已回滚:', error.message)
  shutdown()
  process.exit(1)
}

try {
  tx(() => {
    for (const [id, url, thumbnail] of mediaRows) {
      const nextUrl = mapUrl(url)
      const nextThumb = thumbnail ? mapUrl(thumbnail) : null
      if (nextUrl !== url || nextThumb !== thumbnail) {
        database.run('UPDATE media SET url = ?, thumbnail = ? WHERE id = ?', [nextUrl, nextThumb, id])
      }
    }
    for (const [id, cover] of galleryRows) {
      const nextCover = cover ? mapUrl(cover) : null
      if (nextCover !== cover) {
        database.run('UPDATE galleries SET cover = ? WHERE id = ?', [nextCover, id])
      }
    }
  })
} catch (error) {
  console.error('数据库更新失败，已改名的文件需要手动回滚:', error)
  console.error(done.map(item => `  ${item.newPath} -> ${item.oldPath}`).join('\n'))
  shutdown()
  process.exit(1)
}

flush()
console.log(`已迁移 ${renames.length} 个文件，并更新数据库引用`)
shutdown()
