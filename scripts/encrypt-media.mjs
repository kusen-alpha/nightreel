import { createHash } from 'crypto'
import {
  closeSync,
  copyFileSync,
  createReadStream,
  openSync,
  readSync,
  readdirSync,
  statSync,
  unlinkSync
} from 'fs'
import { dirname, join } from 'path'
import { IMAGES_DIR, THUMBS_DIR, UPLOAD_DIR, VIDEOS_DIR } from '../server/config.js'
import {
  closeMedia,
  encryptFileToFile,
  getMasterKey,
  openMedia,
  readChunk
} from '../server/lib/media-crypto.js'

/**
 * 把 storage/uploads 下未加密的历史文件就地加密（文件名与数据库地址都不变）。
 * 用法：
 *   node scripts/encrypt-media.mjs          只打印计划（dry-run）
 *   node scripts/encrypt-media.mjs --apply  执行加密
 * 执行前请先停止服务。MEDIA_KEY 或 storage/data/media.key 丢失将无法解密。
 */

const apply = process.argv.includes('--apply')
const MAGIC = 'NOCT1'

function walk(dir) {
  const files = []
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return files
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...walk(full))
    else if (entry.isFile()) files.push(full)
  }
  return files
}

function isEncrypted(file) {
  const fd = openSync(file, 'r')
  try {
    const head = Buffer.alloc(MAGIC.length)
    const bytes = readSync(fd, head, 0, MAGIC.length, 0)
    return bytes === MAGIC.length && head.toString() === MAGIC
  } catch {
    return false
  } finally {
    closeSync(fd)
  }
}

async function hashFile(file) {
  const hash = createHash('sha256')
  await new Promise((resolve, reject) => {
    const stream = createReadStream(file)
    stream.on('data', chunk => hash.update(chunk))
    stream.on('end', resolve)
    stream.on('error', reject)
  })
  return hash.digest('hex')
}

async function hashDecrypted(file) {
  const meta = await openMedia(file)
  if (!meta) throw new Error('加密校验失败：无法识别加密头')
  try {
    const hash = createHash('sha256')
    for (let index = 0; index < meta.chunks; index += 1) {
      hash.update(await readChunk(meta, index))
    }
    return hash.digest('hex')
  } finally {
    await closeMedia(meta)
  }
}

const targets = walk(UPLOAD_DIR).filter(file => !isEncrypted(file))

console.log(`待加密文件：${targets.length}`)
for (const file of targets) {
  console.log(`  ${file} (${statSync(file).size} bytes)`)
}

if (!apply) {
  console.log('dry-run 结束，加 --apply 执行')
  process.exit(0)
}
if (!targets.length) {
  console.log('没有需要加密的文件')
  process.exit(0)
}

const key = getMasterKey()
void key
let done = 0
for (const file of targets) {
  const before = await hashFile(file)
  const temp = join(dirname(file), `${process.pid}-${Date.now()}.enc`)
  try {
    await encryptFileToFile(file, temp)
    const after = await hashDecrypted(temp)
    if (before !== after) throw new Error('解密校验与原文件哈希不一致')
    // copyFileSync 覆盖原文件，避免整文件读入内存；随后删除临时密文
    copyFileSync(temp, file)
    unlinkSync(temp)
    done += 1
    console.log(`已加密 ${file}`)
  } catch (error) {
    try { unlinkSync(temp) } catch { /* ignore */ }
    console.error(`加密失败，已停止：${file}`, error)
    process.exit(1)
  }
}

console.log(`完成：${done} 个文件已加密。请妥善备份 storage/data/media.key（或 MEDIA_KEY）。`)
