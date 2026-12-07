import { describe, expect, it, vi } from 'vitest'
import { api } from '../src/services/api'
import { fileKind, mediaRatio, uploadFiles } from '../src/utils/media'
import type { UploadedFile } from '../src/types'

vi.mock('../src/services/api', () => ({
  api: { uploadOne: vi.fn() }
}))

const uploadOne = vi.mocked(api.uploadOne)

function imageFile(name: string) {
  return new File(['x'.repeat(64)], name, { type: 'image/jpeg' })
}

function uploaded(name: string, overrides: Partial<UploadedFile> = {}): UploadedFile {
  return {
    url: `/uploads/images/${name}`,
    thumbnail: `/uploads/thumbs/${name}`,
    type: 'image',
    name,
    size: 1024,
    mime: 'image/jpeg',
    width: 800,
    height: 1200,
    duration: null,
    ...overrides
  }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

describe('fileKind', () => {
  it('按 MIME 识别图片与视频', () => {
    expect(fileKind(new File([''], 'a.bin', { type: 'image/png' }))).toBe('image')
    expect(fileKind(new File([''], 'a.bin', { type: 'video/mp4' }))).toBe('video')
  })

  it('MIME 缺失时按扩展名兜底', () => {
    expect(fileKind(new File([''], 'poster.JPG', { type: '' }))).toBe('image')
    expect(fileKind(new File([''], 'clip.mov', { type: '' }))).toBe('video')
  })

  it('无法识别的类型返回 null', () => {
    expect(fileKind(new File([''], 'notes.txt', { type: 'text/plain' }))).toBeNull()
    expect(fileKind(new File([''], 'archive', { type: '' }))).toBeNull()
  })
})

describe('mediaRatio', () => {
  it('有宽高时返回高宽比', () => {
    expect(mediaRatio({ width: 100, height: 200 })).toBe(2)
    expect(mediaRatio({ width: 400, height: 300 })).toBe(0.75)
  })

  it('宽高缺失或非法时按 4:5 竖图估算', () => {
    expect(mediaRatio({})).toBe(1.25)
    expect(mediaRatio({ width: 0, height: 300 })).toBe(1.25)
    expect(mediaRatio({ width: null, height: null })).toBe(1.25)
  })
})

describe('uploadFiles', () => {
  it('空文件列表直接返回空结果', async () => {
    await expect(uploadFiles([])).resolves.toEqual({ drafts: [], failures: [] })
    expect(uploadOne).not.toHaveBeenCalled()
  })

  it('不支持的文件类型记为失败并回报进度', async () => {
    const onError = vi.fn()
    const onState = vi.fn()
    const file = new File(['x'], 'notes.txt', { type: 'text/plain' })

    const result = await uploadFiles([file], { onError, onState })

    expect(result.drafts).toHaveLength(0)
    expect(result.failures).toEqual([{ file, message: '不支持的文件类型' }])
    expect(onError).toHaveBeenCalledWith('不支持的文件类型', file)
    expect(onState.mock.lastCall?.[0]).toMatchObject({ ratio: 1, done: 1, total: 1 })
  })

  it('浏览器无法压缩时退回原文件上传，并产出草稿', async () => {
    const file = imageFile('a.jpg')
    uploadOne.mockResolvedValue(uploaded('a.jpg'))
    const onItem = vi.fn()

    const result = await uploadFiles([file], { onItem })

    expect(uploadOne).toHaveBeenCalledTimes(1)
    const [sentFile, sentThumb, sentMeta] = uploadOne.mock.calls[0]
    expect(sentFile).toBe(file)
    expect(sentThumb).toBeNull()
    expect(sentMeta).toEqual({ width: null, height: null, duration: null })
    expect(result.drafts).toEqual([
      {
        type: 'image',
        url: '/uploads/images/a.jpg',
        thumbnail: '/uploads/thumbs/a.jpg',
        name: 'a.jpg',
        width: 800,
        height: 1200,
        duration: null
      }
    ])
    expect(onItem).toHaveBeenCalledWith(result.drafts[0], file)
  })

  it('单个文件上传失败不影响其他文件', async () => {
    const files = [imageFile('ok.jpg'), imageFile('bad.jpg')]
    uploadOne
      .mockResolvedValueOnce(uploaded('ok.jpg'))
      .mockRejectedValueOnce(new Error('网络错误'))
    const onError = vi.fn()
    const onItem = vi.fn()

    const result = await uploadFiles(files, { onError, onItem })

    expect(result.drafts).toHaveLength(1)
    expect(result.failures).toEqual([{ file: files[1], message: '网络错误' }])
    expect(onItem).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith('网络错误', files[1])
  })

  it('并发上传数不超过 3，且进度最终收敛到 100%', async () => {
    const files = Array.from({ length: 6 }, (_, index) => imageFile(`${index}.jpg`))
    const pending: Array<() => void> = []
    let active = 0
    let maxActive = 0

    uploadOne.mockImplementation(
      file =>
        new Promise(resolve => {
          active += 1
          maxActive = Math.max(maxActive, active)
          pending.push(() => {
            active -= 1
            resolve(uploaded(file.name))
          })
        })
    )

    const onState = vi.fn()
    const task = uploadFiles(files, { onState })

    await vi.waitFor(() => expect(uploadOne).toHaveBeenCalledTimes(3))

    for (let guard = 0; guard < 30 && pending.length; guard += 1) {
      pending.shift()?.()
      await flush()
    }

    const result = await task

    expect(maxActive).toBe(3)
    expect(result.drafts).toHaveLength(6)
    expect(result.failures).toHaveLength(0)
    expect(onState.mock.lastCall?.[0]).toMatchObject({ ratio: 1, done: 6, total: 6 })
  })
})
