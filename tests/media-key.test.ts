import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { MediaKeyRotationJob } from '../src/types'

// 密钥与轮换会读写 storage 目录，这里整体指向临时目录，避免动到真实数据
const storageDir = mkdtempSync(join(tmpdir(), 'nocturne-rekey-'))
process.env.GALLERY_STORAGE_DIR = storageDir
delete process.env.MEDIA_KEY
mkdirSync(join(storageDir, 'data'), { recursive: true })
mkdirSync(join(storageDir, 'uploads', 'images'), { recursive: true })
mkdirSync(join(storageDir, 'uploads', 'thumbs'), { recursive: true })

const cryptoLib = await import('../server/lib/media-crypto.js')
const rotation = await import('../server/lib/key-rotation.js')

const {
  beginRotation,
  closeMedia,
  encryptBuffer,
  getKeyInfo,
  getMasterKey,
  keyFingerprint,
  openMedia,
  readChunk,
  reencryptFile,
  resetKeyCache
} = cryptoLib
const { getRotationJob, resumeRotation, startRotation } = rotation

const KEY_FILE = join(storageDir, 'data', 'media.key')
const NEW_KEY_FILE = `${KEY_FILE}.new`
const IMAGES = join(storageDir, 'uploads', 'images')

async function waitForJob(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const job = getRotationJob() as MediaKeyRotationJob
    if (job.state !== 'running') return job
    if (Date.now() > deadline) throw new Error('等待轮换任务超时')
    await new Promise(resolve => setTimeout(resolve, 50))
  }
}

async function decryptFile(path: string, masterKey?: Buffer) {
  const meta = await openMedia(path, masterKey)
  if (!meta) throw new Error('不是加密文件')
  try {
    const parts = []
    for (let index = 0; index < meta.chunks; index += 1) parts.push(await readChunk(meta, index))
    return Buffer.concat(parts)
  } finally {
    await closeMedia(meta)
  }
}

let oldKey: Buffer

beforeAll(() => {
  oldKey = Buffer.alloc(32, 5)
  writeFileSync(KEY_FILE, oldKey)
  resetKeyCache()
})

afterAll(() => {
  rmSync(storageDir, { recursive: true, force: true })
})

describe('唯一密钥', () => {
  it('磁盘上只有一把 32 字节密钥', () => {
    const info = getKeyInfo()
    expect(info.source).toBe('file')
    expect(info.canRotate).toBe(true)
    expect(info.pending).toBe(false)
    expect(getMasterKey().equals(oldKey)).toBe(true)
    expect(readFileSync(KEY_FILE).length).toBe(32)
  })

  it('旧密钥解不开用新密钥加密的文件', async () => {
    const newKey = Buffer.alloc(32, 66)
    // 放在 uploads 之外，避免影响后面的更换用例
    const target = join(storageDir, 'data', 'only-new.bin')
    writeFileSync(target, await encryptBuffer(Buffer.from('new-key-file'), newKey))

    await expect(openMedia(target, oldKey)).rejects.toThrow('媒体密钥不匹配')
    expect((await decryptFile(target, newKey)).toString()).toBe('new-key-file')
  })

  it('明文历史文件会被就地加密', async () => {
    const target = join(IMAGES, 'plain.txt')
    writeFileSync(target, 'plain-legacy-file')
    await reencryptFile(target)
    expect(await cryptoLib.isEncryptedFile(target)).toBe(true)
    expect((await decryptFile(target)).toString()).toBe('plain-legacy-file')
  })
})

describe('可续传的密钥更换', () => {
  it('先生成新密钥文件，中断后已转换的文件仍可读，续传完成后旧密钥失效', async () => {
    const fileA = join(IMAGES, 'aa-a.jpg.yy')
    const fileB = join(IMAGES, 'ab-b.jpg.yy')
    const plainA = Buffer.alloc(4096, 1)
    const plainB = Buffer.from('thumb-bytes')
    writeFileSync(fileA, await encryptBuffer(plainA, oldKey))
    writeFileSync(fileB, await encryptBuffer(plainB, oldKey))

    const newKey = Buffer.alloc(32, 21)
    // 模拟“新密钥已生成 + 只转换了一个文件就被中断”
    beginRotation(newKey)
    await reencryptFile(fileA, { sourceKey: oldKey, targetKey: newKey })

    let info = getKeyInfo()
    expect(info.pending).toBe(true)
    expect(info.fingerprint).toBe(keyFingerprint(oldKey))
    expect(readFileSync(KEY_FILE).equals(oldKey)).toBe(true)
    expect(readFileSync(NEW_KEY_FILE).equals(newKey)).toBe(true)

    // 中断期间：已转换的文件靠待生效密钥能读，旧文件靠旧密钥能读
    expect((await decryptFile(fileA)).equals(plainA)).toBe(true)
    expect((await decryptFile(fileB)).equals(plainB)).toBe(true)

    resumeRotation()
    const job = await waitForJob()

    expect(job.state).toBe('done')
    expect(job.failed).toEqual([])
    expect(existsSync(NEW_KEY_FILE)).toBe(false)
    expect(readFileSync(KEY_FILE).equals(newKey)).toBe(true)
    expect(readFileSync(KEY_FILE).length).toBe(32)

    info = getKeyInfo()
    expect(info.pending).toBe(false)
    expect(info.fingerprint).toBe(keyFingerprint(newKey))
    expect(getMasterKey().equals(newKey)).toBe(true)

    expect((await decryptFile(fileA)).equals(plainA)).toBe(true)
    expect((await decryptFile(fileB)).equals(plainB)).toBe(true)
    // 旧密钥彻底失效
    await expect(openMedia(fileA, oldKey)).rejects.toThrow('媒体密钥不匹配')
    oldKey = newKey
  })

  it('文件失败时保留待续状态，修好后可继续完成', async () => {
    const good = join(IMAGES, 'aa-good.jpg.yy')
    const broken = join(IMAGES, 'zz-broken.jpg.yy')
    const plainGood = Buffer.alloc(2048, 3)
    writeFileSync(good, await encryptBuffer(plainGood, oldKey))
    const brokenBytes = await encryptBuffer(Buffer.from('broken-file'), oldKey)
    brokenBytes[brokenBytes.length - 1] ^= 0xff
    writeFileSync(broken, brokenBytes)

    startRotation(Buffer.alloc(32, 33))
    const failedJob = await waitForJob()
    expect(failedJob.state).toBe('failed')
    expect(failedJob.failed.length).toBeGreaterThan(0)

    // 新密钥未生效，旧密钥仍是唯一正式密钥
    expect(getKeyInfo().pending).toBe(true)
    expect(readFileSync(KEY_FILE).equals(oldKey)).toBe(true)
    expect((await decryptFile(good)).equals(plainGood)).toBe(true)

    // 处理掉坏文件后继续，剩余步骤应该能完成
    rmSync(broken, { force: true })
    resumeRotation()
    const job = await waitForJob()
    expect(job.state).toBe('done')
    expect(existsSync(NEW_KEY_FILE)).toBe(false)
    expect((await decryptFile(good)).equals(plainGood)).toBe(true)
    oldKey = Buffer.from(getMasterKey())
  })

  it('没有待续任务时不能继续', () => {
    expect(() => resumeRotation()).toThrow('没有待继续的密钥更换')
  })

  it('不能同时启动两个更换任务', async () => {
    startRotation(Buffer.alloc(32, 71))
    expect(() => startRotation(Buffer.alloc(32, 72))).toThrow()
    await waitForJob()
  })

  it('拒绝与当前密钥相同的新密钥', () => {
    expect(() => startRotation(Buffer.from(getMasterKey()))).toThrow('新密钥与当前密钥相同')
    expect(getKeyInfo().pending).toBe(false)
  })
})
