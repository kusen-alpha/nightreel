import { readdir } from 'fs/promises'
import { join, relative } from 'path'
import { UPLOAD_DIR } from '../config.js'
import {
  beginRotation,
  closeMedia,
  completeRotation,
  discardPendingKey,
  getKeyInfo,
  getMasterKey,
  getPendingKey,
  openMedia,
  probeMediaFile,
  reencryptFile
} from './media-crypto.js'

/**
 * 媒体密钥更换任务（可续传）：
 * 1. 先把新密钥写成独立的 storage/data/media.key.new，旧密钥不动；
 * 2. 逐个文件用旧密钥解密、新密钥重写；
 * 3. 全部完成才把 media.key.new 改名成 media.key，旧密钥就此删除并失效。
 * 中途中断（关服务/断电）时 .new 仍在，重启后会提示继续，
 * 已转换的文件按“能否用新密钥解开”自动跳过。
 */

const TEMP_SUFFIX = '.rekey'

let job = idleJob()
// 更换期间两把密钥都在内存里
let previousKey = null
let nextKey = null

function idleJob() {
  return {
    state: 'idle',
    totalFiles: 0,
    doneFiles: 0,
    totalBytes: 0,
    doneBytes: 0,
    current: null,
    failed: [],
    startedAt: null,
    finishedAt: null,
    error: null
  }
}

export function getRotationJob() {
  return { ...job, failed: job.failed.map(item => ({ ...item })) }
}

export function isRotating() {
  return job.state === 'running'
}

/** 统计上传目录里的文件数、已加密数与字节数 */
export async function collectMediaStats() {
  const files = await collectFiles()
  let encryptedFiles = 0
  let totalBytes = 0
  let encryptedBytes = 0
  for (const file of files) {
    totalBytes += file.plainSize
    if (file.encrypted) {
      encryptedFiles += 1
      encryptedBytes += file.plainSize
    }
  }
  return { totalFiles: files.length, encryptedFiles, totalBytes, encryptedBytes }
}

async function collectFiles() {
  const files = []
  const walk = async dir => {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full)
      } else if (entry.isFile() && !entry.name.endsWith(TEMP_SUFFIX)) {
        const probe = await probeMediaFile(full)
        if (probe.size > 0) files.push({ path: full, ...probe })
      }
    }
  }
  await walk(UPLOAD_DIR)
  return files.sort((a, b) => a.path.localeCompare(b.path))
}

function relativePath(path) {
  return relative(UPLOAD_DIR, path).replace(/\\/g, '/')
}

function finish(state, error = null) {
  job.state = state
  job.finishedAt = Date.now()
  job.current = null
  job.error = error
  previousKey = null
  nextKey = null
}

/** 开始更换：先把新密钥落成独立文件，再在后台逐个重新加密 */
export function startRotation(material) {
  if (job.state === 'running') throw new Error('已有一个重新加密任务在进行')
  const info = getKeyInfo()
  if (!info.canRotate) throw new Error('当前密钥来自环境变量 MEDIA_KEY，无法在系统内更换')
  if (info.pending) throw new Error('上一次密钥更换还没完成，请先继续完成')

  nextKey = beginRotation(material)
  if (nextKey.equals(getMasterKey())) {
    // 新密钥与旧密钥相同就撤销，避免无意义的长任务
    discardPendingKey()
    throw new Error('新密钥与当前密钥相同，请换一个')
  }

  previousKey = Buffer.from(getMasterKey())
  job = { ...idleJob(), state: 'running', startedAt: Date.now() }
  void runRotation().catch(error => {
    console.error('密钥更换任务异常:', error)
    finish('failed', error instanceof Error ? error.message : String(error))
  })

  return { ...getRotationJob(), pending: true, previousFingerprint: info.fingerprint }
}

/** 继续上次未完成的更换（重启后由前端强制进入密钥页调用） */
export function resumeRotation() {
  if (job.state === 'running') return getRotationJob()
  const pending = getPendingKey()
  if (!pending) throw new Error('没有待继续的密钥更换')

  previousKey = Buffer.from(getMasterKey())
  nextKey = pending
  job = { ...idleJob(), state: 'running', startedAt: Date.now() }
  void runRotation().catch(error => {
    console.error('密钥更换任务异常:', error)
    finish('failed', error instanceof Error ? error.message : String(error))
  })

  return getRotationJob()
}

/** 文件是否已经用新密钥重写过（用于续传时跳过） */
async function convertedTo(path, key) {
  try {
    const meta = await openMedia(path, key)
    if (!meta) return false
    await closeMedia(meta)
    return true
  } catch {
    return false
  }
}

async function runRotation() {
  const files = await collectFiles()
  job.totalFiles = files.length
  job.totalBytes = files.reduce((sum, file) => sum + file.plainSize, 0)

  for (const file of files) {
    const name = relativePath(file.path)
    job.current = name

    // 续传时已转换的文件直接跳过，进度照常推进
    if (await convertedTo(file.path, nextKey)) {
      job.doneFiles += 1
      job.doneBytes = Math.min(job.totalBytes, job.doneBytes + file.plainSize)
      continue
    }

    try {
      await reencryptFile(file.path, {
        sourceKey: previousKey,
        targetKey: nextKey,
        onChunk: bytes => {
          job.doneBytes = Math.min(job.totalBytes, job.doneBytes + bytes)
        }
      })
    } catch (error) {
      // 保留 .new 文件，修好问题后可以继续；旧密钥仍然可用
      const message = error instanceof Error ? error.message : String(error)
      job.failed.push({ file: name, error: message })
      finish('failed', `「${name}」未能重新加密：${message}`)
      return
    }
    job.doneFiles += 1
  }

  // 全部完成：新密钥转正，旧密钥被删除并彻底失效
  completeRotation()
  finish('done')
}
