import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  CHUNK_SIZE,
  closeMedia,
  computePlainSize,
  encryptBuffer,
  openMedia,
  readChunk
} from '../server/lib/media-crypto.js'

const KEY = Buffer.alloc(32, 7).toString('base64')
let dir = ''

beforeAll(() => {
  process.env.MEDIA_KEY = KEY
  dir = mkdtempSync(join(tmpdir(), 'nightreel-crypto-'))
})

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

async function writeEncrypted(name, buffer) {
  const target = join(dir, name)
  writeFileSync(target, await encryptBuffer(buffer, Buffer.from(KEY, 'base64')))
  return target
}

describe('media-crypto', () => {
  it('加密文件带有魔数，且不再是原始内容', async () => {
    const plain = Buffer.from('fake-image-bytes')
    const encrypted = await encryptBuffer(plain, Buffer.from(KEY, 'base64'))
    expect(encrypted.subarray(0, 5).toString()).toBe('NOCT1')
    expect(encrypted.includes(plain)).toBe(false)
    expect(encrypted.length).toBeGreaterThan(plain.length)
  })

  it('单块文件可完整解密', async () => {
    const plain = Buffer.from('hello nightreel')
    const target = await writeEncrypted('single.bin', plain)
    const meta = await openMedia(target)
    expect(meta).not.toBeNull()
    expect(meta.plainSize).toBe(plain.length)
    expect(meta.chunks).toBe(1)
    const chunk = await readChunk(meta, 0)
    expect(chunk.equals(plain)).toBe(true)
    await closeMedia(meta)
  })

  it('多块文件按块解密，末块长度正确', async () => {
    const plain = Buffer.alloc(CHUNK_SIZE * 2 + 12345, 9)
    const target = await writeEncrypted('multi.bin', plain)
    const meta = await openMedia(target)
    expect(meta.chunks).toBe(3)
    expect(meta.plainSize).toBe(plain.length)

    const first = await readChunk(meta, 0)
    const last = await readChunk(meta, 2)
    expect(first.length).toBe(CHUNK_SIZE)
    expect(last.length).toBe(12345)
    expect(first.equals(plain.subarray(0, CHUNK_SIZE))).toBe(true)
    await closeMedia(meta)
  })

  it('篡改任意字节会导致解密失败', async () => {
    const plain = Buffer.alloc(CHUNK_SIZE + 100, 3)
    const target = await writeEncrypted('tamper.bin', plain)
    const bytes = readFileSync(target)
    bytes[bytes.length - 1] ^= 0xff
    writeFileSync(target, bytes)

    const meta = await openMedia(target)
    await expect(readChunk(meta, 1)).rejects.toThrow()
    await closeMedia(meta)
  })

  it('空文件可以正常打开', async () => {
    const target = await writeEncrypted('empty.bin', Buffer.alloc(0))
    const meta = await openMedia(target)
    expect(meta.plainSize).toBe(0)
    expect(meta.chunks).toBe(0)
    await closeMedia(meta)
  })

  it('从密文长度反推明文长度', () => {
    expect(computePlainSize(0)).toBe(0)
    expect(computePlainSize(33)).toBe(0)
    expect(computePlainSize(34)).toBe(0)
    expect(computePlainSize(34 + 32 + 10)).toBe(10)
    expect(computePlainSize(34 + (32 + CHUNK_SIZE))).toBe(CHUNK_SIZE)
    expect(computePlainSize(34 + (32 + CHUNK_SIZE) * 2 + (32 + 5))).toBe(CHUNK_SIZE * 2 + 5)
  })

  it('未加密文件返回 null，按普通文件处理', async () => {
    const target = join(dir, 'plain.bin')
    writeFileSync(target, 'not-encrypted')
    expect(await openMedia(target)).toBeNull()
  })
})
