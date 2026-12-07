import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'crypto'
import {
  createReadStream,
  createWriteStream,
  existsSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'fs'
import { open } from 'fs/promises'
import { Readable, Transform } from 'stream'
import { pipeline } from 'stream/promises'
import { DATA_DIR, ensureRuntimeDirs } from '../config.js'

/**
 * 媒体文件加密：1MB 分块 AES-256-GCM，支持按 Range 只解密需要的块。
 * 文件布局：
 *   NOCT1(5) | 版本(1) | 块大小(4) | 盐(16) | nonce 前缀(8)
 *   块: 明文长度(4) | nonce(12) | 密文 | GCM Tag(16)
 *
 * 密钥始终只有一把：storage/db/media.key 保存 32 字节裸密钥。
 * 更换密钥时新密钥只放内存，全部文件重新加密成功后才落盘替换，
 * 旧密钥随即失效；中途取消或失败会回滚，原密钥继续有效。
 */

const MAGIC = Buffer.from('NOCT1')
const VERSION = 1
const SALT_SIZE = 16
const NONCE_PREFIX_SIZE = 8
const TAG_SIZE = 16
const LENGTH_SIZE = 4
const NONCE_SIZE = 12
const OVERHEAD = LENGTH_SIZE + NONCE_SIZE + TAG_SIZE
export const CHUNK_SIZE = 1024 * 1024
const HEADER_SIZE = MAGIC.length + 1 + 4 + SALT_SIZE + NONCE_PREFIX_SIZE
const KEY_FILE = DATA_DIR + '/media.key'
const PENDING_KEY_FILE = `${KEY_FILE}.new`

let cachedKey = null

/** 待生效的新密钥：更换过程中才存在，完成后会被改名成正式密钥 */
export function getPendingKey() {
  if (process.env.MEDIA_KEY) return null
  if (!existsSync(PENDING_KEY_FILE)) return null
  const raw = readFileSync(PENDING_KEY_FILE)
  if (raw.length !== 32) throw new Error('待生效的密钥文件损坏，请检查 storage/db/media.key.new')
  return Buffer.from(raw)
}

/** 第一步：先把新密钥写成独立文件，旧密钥原封不动继续用 */
export function beginRotation(material) {
  if (process.env.MEDIA_KEY) throw new Error('当前密钥来自环境变量 MEDIA_KEY，无法在系统内更换')
  const key = parseKeyMaterial(material)
  ensureRuntimeDirs()
  const temp = `${PENDING_KEY_FILE}.tmp`
  writeFileSync(temp, key, { mode: 0o600 })
  renameSync(temp, PENDING_KEY_FILE)
  return key
}

/** 最后一步：全部文件都已用新密钥重写，用新密钥替换旧密钥文件 */
export function completeRotation() {
  ensureRuntimeDirs()
  if (!existsSync(PENDING_KEY_FILE)) throw new Error('没有待生效的新密钥')
  renameSync(PENDING_KEY_FILE, KEY_FILE)
  cachedKey = Buffer.from(readFileSync(KEY_FILE))
  return cachedKey
}

/** 丢弃待生效的新密钥（仅测试或手工恢复时使用） */
export function discardPendingKey() {
  if (existsSync(PENDING_KEY_FILE)) unlinkSync(PENDING_KEY_FILE)
}

/** 把 hex / base64 / 32 字节裸密钥统一解析成 Buffer */
export function parseKeyMaterial(input) {
  if (Buffer.isBuffer(input)) {
    if (input.length !== 32) throw new Error('密钥长度必须是 32 字节')
    return Buffer.from(input)
  }
  const text = String(input || '').trim()
  if (!text) throw new Error('请输入新密钥')
  if (/^[0-9a-f]{64}$/i.test(text)) return Buffer.from(text, 'hex')
  const decoded = Buffer.from(text, 'base64')
  if (decoded.length === 32) return decoded
  throw new Error('密钥格式不正确：需要 64 位十六进制或 32 字节 base64')
}

/** 原子写入唯一的密钥文件（先写临时文件再整体替换） */
function writeKeyFile(key) {
  ensureRuntimeDirs()
  const temp = `${KEY_FILE}.tmp`
  writeFileSync(temp, key, { mode: 0o600 })
  renameSync(temp, KEY_FILE)
}

function readKeyFile() {
  ensureRuntimeDirs()
  if (!existsSync(KEY_FILE)) return null
  const raw = readFileSync(KEY_FILE)
  if (raw.length === 32) return Buffer.from(raw)
  // 兼容曾经写过的 JSON 密钥环：只取主密钥，其余密钥一律丢弃
  try {
    const data = JSON.parse(raw.toString('utf8'))
    const primary = Array.isArray(data?.keys)
      ? data.keys.find(item => item.id === data.primary) || data.keys[0]
      : null
    if (primary?.key) return parseKeyMaterial(primary.key)
  } catch {
    // 落到下面统一报错
  }
  throw new Error('媒体密钥文件格式不正确，请检查 storage/db/media.key')
}

/** 当前唯一的主密钥：优先 MEDIA_KEY，否则读取 storage/db/media.key，首次自动生成 */
export function getMasterKey() {
  if (cachedKey) return cachedKey

  const envKey = process.env.MEDIA_KEY
  if (envKey) {
    cachedKey = parseKeyMaterial(envKey)
    return cachedKey
  }

  const existing = readKeyFile()
  if (existing) {
    cachedKey = existing
    return cachedKey
  }

  const key = randomBytes(32)
  writeKeyFile(key)
  cachedKey = key
  return key
}

/** 密钥指纹只用于人工核对，不可反推密钥 */
export function keyFingerprint(key) {
  const hex = createHash('sha256').update(key).digest('hex').slice(0, 16)
  return (hex.match(/.{4}/g) || [hex]).join('-')
}

export function getKeyInfo() {
  const key = getMasterKey()
  const pending = getPendingKey()
  return {
    source: process.env.MEDIA_KEY ? 'env' : 'file',
    canRotate: !process.env.MEDIA_KEY,
    fingerprint: keyFingerprint(key),
    pending: Boolean(pending),
    pendingFingerprint: pending ? keyFingerprint(pending) : null,
    file: KEY_FILE
  }
}

/** 用新密钥整体替换旧密钥：写完这一份，旧密钥就再也解不开任何文件 */
export function replaceMasterKey(material) {
  if (process.env.MEDIA_KEY) throw new Error('当前密钥来自环境变量 MEDIA_KEY，无法在系统内更换')
  const key = parseKeyMaterial(material)
  writeKeyFile(key)
  cachedKey = key
  return key
}

/** 测试与工具脚本重新读取磁盘密钥用 */
export function resetKeyCache() {
  cachedKey = null
}

// 这里的 'nocturne-media-v1' 参与密钥派生，改名会导致所有已加密文件无法解密，勿改
function deriveKey(masterKey, salt) {
  return Buffer.from(hkdfSync('sha256', masterKey, salt, 'nocturne-media-v1', 32))
}

function chunkNonce(prefix, index) {
  const nonce = Buffer.alloc(NONCE_SIZE)
  prefix.copy(nonce, 0)
  nonce.writeUInt32BE(index >>> 0, 8)
  return nonce
}

function chunkAad(index) {
  const aad = Buffer.alloc(4)
  aad.writeUInt32BE(index >>> 0)
  return aad
}

function buildHeader(salt, noncePrefix) {
  const header = Buffer.alloc(HEADER_SIZE)
  MAGIC.copy(header, 0)
  header.writeUInt8(VERSION, MAGIC.length)
  header.writeUInt32BE(CHUNK_SIZE, MAGIC.length + 1)
  salt.copy(header, MAGIC.length + 5)
  noncePrefix.copy(header, MAGIC.length + 5 + SALT_SIZE)
  return header
}

/** 流式加密器：边收边加密，不落明文；state.plainSize 记录原始字节数 */
export function createEncryptStream(masterKey = getMasterKey()) {
  const salt = randomBytes(SALT_SIZE)
  const noncePrefix = randomBytes(NONCE_PREFIX_SIZE)
  const key = deriveKey(masterKey, salt)
  const state = { plainSize: 0 }
  let index = 0
  let buffered = Buffer.alloc(0)
  let headerSent = false

  const sendHeader = target => {
    if (headerSent) return
    headerSent = true
    target.push(buildHeader(salt, noncePrefix))
  }

  const sealChunk = plain => {
    const nonce = chunkNonce(noncePrefix, index)
    const cipher = createCipheriv('aes-256-gcm', key, nonce)
    cipher.setAAD(chunkAad(index))
    const encrypted = Buffer.concat([cipher.update(plain), cipher.final()])
    const tag = cipher.getAuthTag()
    const length = Buffer.alloc(LENGTH_SIZE)
    length.writeUInt32BE(plain.length)
    index += 1
    return Buffer.concat([length, nonce, encrypted, tag])
  }

  const stream = new Transform({
    transform(chunk, _encoding, callback) {
      try {
        sendHeader(this)
        state.plainSize += chunk.length
        buffered = buffered.length ? Buffer.concat([buffered, chunk]) : chunk
        while (buffered.length >= CHUNK_SIZE) {
          const plain = buffered.subarray(0, CHUNK_SIZE)
          buffered = Buffer.from(buffered.subarray(CHUNK_SIZE))
          this.push(sealChunk(plain))
        }
        callback()
      } catch (error) {
        callback(error)
      }
    },
    flush(callback) {
      try {
        sendHeader(this)
        if (buffered.length) this.push(sealChunk(buffered))
        buffered = Buffer.alloc(0)
        callback()
      } catch (error) {
        callback(error)
      }
    }
  })

  return { stream, state }
}

/** 从密文长度反推原始长度：plain = 密文总长 - 头部 - 32 * 块数 */
export function computePlainSize(fileSize) {
  if (fileSize < HEADER_SIZE) return 0
  const body = fileSize - HEADER_SIZE
  if (body === 0) return 0
  let chunks = Math.ceil(body / (CHUNK_SIZE + OVERHEAD))
  for (let i = 0; i < 4; i += 1) {
    const plain = body - chunks * OVERHEAD
    if (plain < 0) return 0
    const next = Math.ceil(plain / CHUNK_SIZE)
    if (next === chunks) return plain
    chunks = next
  }
  return 0
}

/** 是否是本系统的加密文件（只看文件头，很快） */
export async function isEncryptedFile(filePath) {
  return (await probeMediaFile(filePath)).encrypted
}

/** 只读文件头，返回是否加密、落盘大小与明文大小，用于统计与进度 */
export async function probeMediaFile(filePath) {
  let handle
  try {
    handle = await open(filePath, 'r')
    const stat = await handle.stat()
    if (stat.size < HEADER_SIZE) return { encrypted: false, size: stat.size, plainSize: stat.size }
    const head = Buffer.alloc(MAGIC.length)
    await handle.read(head, 0, MAGIC.length, 0)
    if (!head.equals(MAGIC)) return { encrypted: false, size: stat.size, plainSize: stat.size }
    return { encrypted: true, size: stat.size, plainSize: computePlainSize(stat.size) }
  } catch {
    return { encrypted: false, size: 0, plainSize: 0 }
  } finally {
    if (handle) await handle.close().catch(() => {})
  }
}

/**
 * 打开加密媒体并读取头部；不是加密文件时返回 null。
 * 默认依次尝试正式密钥与待生效的新密钥（只在更换过程中存在），
 * 这样更换到一半中断，已转换和未转换的文件都还能正常播放。
 */
export async function openMedia(filePath, masterKey = null) {
  const handle = await open(filePath, 'r')
  let keepOpen = false
  try {
    const stat = await handle.stat()
    if (stat.size < HEADER_SIZE) return null
    const header = Buffer.alloc(HEADER_SIZE)
    await handle.read(header, 0, HEADER_SIZE, 0)
    if (!header.subarray(0, MAGIC.length).equals(MAGIC)) return null
    if (header.readUInt8(MAGIC.length) !== VERSION) throw new Error('不支持的媒体加密版本')
    const chunkSize = header.readUInt32BE(MAGIC.length + 1)
    if (chunkSize <= 0 || chunkSize > 16 * CHUNK_SIZE) throw new Error('媒体分块大小异常')
    const salt = Buffer.from(header.subarray(MAGIC.length + 5, MAGIC.length + 5 + SALT_SIZE))
    const noncePrefix = Buffer.from(header.subarray(MAGIC.length + 5 + SALT_SIZE, HEADER_SIZE))
    const plainSize = computePlainSize(stat.size)
    const chunks = plainSize === 0 ? 0 : Math.ceil(plainSize / chunkSize)

    const base = { handle, fileSize: stat.size, chunkSize, plainSize, chunks, noncePrefix }
    const candidates = masterKey
      ? [masterKey]
      : [getMasterKey(), getPendingKey()].filter(Boolean)

    for (const candidate of candidates) {
      const key = deriveKey(candidate, salt)
      if (chunks > 0) {
        // 用第 0 块验证这把钥匙确实能解开该文件
        try {
          await readChunk({ ...base, key }, 0)
        } catch {
          continue
        }
      }
      keepOpen = true
      return { ...base, key }
    }

    throw new Error('媒体密钥不匹配，无法解密该文件')
  } finally {
    // 普通文件或解析失败时及时释放句柄，否则 Windows 下覆盖文件会报 EPERM
    if (!keepOpen) await handle.close().catch(() => {})
  }
}

export async function closeMedia(meta) {
  await meta.handle.close()
}

/** 解密指定分块并校验完整性 */
export async function readChunk(meta, index) {
  if (index < 0 || index >= meta.chunks) return Buffer.alloc(0)
  const plainLength = index === meta.chunks - 1
    ? meta.plainSize - index * meta.chunkSize
    : meta.chunkSize
  if (plainLength <= 0) return Buffer.alloc(0)

  const offset = HEADER_SIZE + index * (OVERHEAD + meta.chunkSize)
  const record = Buffer.alloc(LENGTH_SIZE + NONCE_SIZE + plainLength + TAG_SIZE)
  const { bytesRead } = await meta.handle.read(record, 0, record.length, offset)
  if (bytesRead !== record.length) throw new Error('媒体文件不完整')
  if (record.readUInt32BE(0) !== plainLength) throw new Error('媒体文件损坏')

  const nonce = record.subarray(LENGTH_SIZE, LENGTH_SIZE + NONCE_SIZE)
  const ciphertext = record.subarray(LENGTH_SIZE + NONCE_SIZE, LENGTH_SIZE + NONCE_SIZE + plainLength)
  const tag = record.subarray(record.length - TAG_SIZE)
  const decipher = createDecipheriv('aes-256-gcm', meta.key, nonce)
  decipher.setAAD(chunkAad(index))
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()])
}

/** 流式加密文件（迁移与测试用） */
export async function encryptFileToFile(sourcePath, targetPath, masterKey = getMasterKey()) {
  const { stream } = createEncryptStream(masterKey)
  await pipeline(createReadStream(sourcePath), stream, createWriteStream(targetPath))
}

/** 加密内存数据（小文件与测试用） */
export async function encryptBuffer(buffer, masterKey = getMasterKey()) {
  const chunks = []
  const { stream } = createEncryptStream(masterKey)
  stream.on('data', chunk => chunks.push(chunk))
  await pipeline(Readable.from([buffer]), stream)
  return Buffer.concat(chunks)
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/** Windows 下文件可能被杀毒或播放占用，重试几次再放弃 */
async function replaceFile(tempPath, targetPath) {
  let lastError = null
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      renameSync(tempPath, targetPath)
      return
    } catch (error) {
      lastError = error
      await delay(300)
    }
  }
  throw lastError || new Error('覆盖原文件失败')
}

/**
 * 用当前主密钥把一个文件重新加密（密文变、文件名不变）。
 * 明文先在内存里分块流转，不整文件读入；写完后解密校验哈希，再覆盖原文件。
 */
export async function reencryptFile(filePath, options = {}) {
  const {
    sourceKey = getMasterKey(),
    targetKey = getMasterKey(),
    verify = true,
    onChunk = null
  } = options
  const tempPath = `${filePath}.rekey`
  const sourceHash = createHash('sha256')
  const meta = await openMedia(filePath, sourceKey)
  let expectedSize = 0

  try {
    const { stream, state } = createEncryptStream(targetKey)
    const out = createWriteStream(tempPath)
    const stages = []

    if (meta) {
      expectedSize = meta.plainSize
      stages.push(Readable.from((async function* generate() {
        for (let index = 0; index < meta.chunks; index += 1) {
          const plain = await readChunk(meta, index)
          sourceHash.update(plain)
          onChunk?.(plain.length)
          yield plain
        }
      })()))
    } else {
      // 历史明文文件也一并加密，保证轮换后所有文件都是密文
      expectedSize = statSync(filePath).size
      const tap = new Transform({
        transform(chunk, _encoding, callback) {
          sourceHash.update(chunk)
          onChunk?.(chunk.length)
          callback(null, chunk)
        }
      })
      stages.push(createReadStream(filePath), tap)
    }

    stages.push(stream, out)
    await pipeline(...stages)

    if (state.plainSize !== expectedSize) throw new Error('重新加密后长度不一致')
    const digest = sourceHash.digest('hex')

    if (verify) {
      const check = await openMedia(tempPath, targetKey)
      if (!check) throw new Error('新文件不是有效的加密格式')
      try {
        const hash = createHash('sha256')
        for (let index = 0; index < check.chunks; index += 1) {
          hash.update(await readChunk(check, index))
        }
        if (check.plainSize !== expectedSize) throw new Error('校验大小不一致')
        if (hash.digest('hex') !== digest) throw new Error('校验哈希不一致')
      } finally {
        await closeMedia(check)
      }
    }
  } catch (error) {
    try {
      unlinkSync(tempPath)
    } catch {
      // 临时文件可能还没创建
    }
    throw error
  } finally {
    if (meta) await closeMedia(meta)
  }

  await replaceFile(tempPath, filePath)
}
