import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  api,
  getToken,
  setToken,
  setUnauthorizedHandler
} from '../src/services/api'

function jsonResponse(data: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(data)
  } as Response
}

function textResponse(text: string, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text
  } as Response
}

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  localStorage.clear()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  setUnauthorizedHandler(null)
  vi.unstubAllGlobals()
})

describe('token 存取', () => {
  it('写入与清除登录令牌', () => {
    setToken('abc')
    expect(getToken()).toBe('abc')
    expect(localStorage.getItem('gallery-token')).toBe('abc')

    setToken(null)
    expect(getToken()).toBeNull()
  })
})

describe('request', () => {
  it('登录请求携带 JSON 头并解析响应', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ token: 'jwt-token' }))

    await expect(api.login('secret')).resolves.toEqual({ token: 'jwt-token' })

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/login')
    expect(init.method).toBe('POST')
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' })
    expect(init.body).toBe('{"password":"secret"}')
  })

  it('已登录时自动附加 Authorization 头', async () => {
    setToken('jwt-token')
    fetchMock.mockResolvedValue(jsonResponse([]))

    await api.categories.list()

    const [, init] = fetchMock.mock.calls[0]
    expect(init.headers).toMatchObject({ Authorization: 'Bearer jwt-token' })
  })

  it('非 2xx 响应抛出带状态码的 ApiError', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: '密码错误' }, 400))

    await expect(api.login('wrong')).rejects.toMatchObject({
      name: 'ApiError',
      message: '密码错误',
      status: 400
    })
  })

  it('401 时触发全局未授权回调', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    fetchMock.mockResolvedValue(jsonResponse({ error: '未登录' }, 401))

    await expect(api.categories.list()).rejects.toBeInstanceOf(ApiError)
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('响应不是 JSON 时用原文作为错误信息', async () => {
    fetchMock.mockResolvedValue(textResponse('网关异常', 502))

    await expect(api.categories.list()).rejects.toMatchObject({
      message: '网关异常',
      status: 502
    })
  })

  it('无响应体时返回 null', async () => {
    fetchMock.mockResolvedValue(textResponse('', 200))

    await expect(api.media.remove('m1')).resolves.toBeNull()
  })
})

describe('GET 去重', () => {
  it('同一时刻相同的 GET 只发一次请求', async () => {
    let release: (value: Response) => void = () => undefined
    fetchMock.mockReturnValue(new Promise<Response>(resolve => {
      release = resolve
    }))

    const first = api.categories.list()
    const second = api.categories.list()

    expect(fetchMock).toHaveBeenCalledTimes(1)

    release(jsonResponse([{ id: 'c1' }]))
    const [a, b] = await Promise.all([first, second])

    expect(a).toEqual([{ id: 'c1' }])
    expect(b).toEqual(a)
  })

  it('请求结束后可以再次发起相同 GET', async () => {
    fetchMock.mockResolvedValue(jsonResponse([]))

    await api.categories.list()
    await api.categories.list()

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('查询串拼装', () => {
  it('空参数不写进 URL', async () => {
    fetchMock.mockResolvedValue(jsonResponse([]))

    await api.galleries.list()

    expect(fetchMock.mock.calls[0][0]).toBe('/api/galleries')
  })

  it('只拼接有值的参数', async () => {
    fetchMock.mockResolvedValue(jsonResponse([]))

    await api.galleries.list({ categoryId: 'c1', search: '', sort: 'name_asc' })

    expect(fetchMock.mock.calls[0][0]).toBe('/api/galleries?category_id=c1&sort=name_asc')
  })
})

class FakeXHR {
  static last: FakeXHR | null = null

  uploadHandlers: Record<string, (event: ProgressEvent) => void> = {}
  handlers: Record<string, () => void> = {}
  headers: Record<string, string> = {}
  body: FormData | null = null
  status = 200
  responseText = ''

  upload = {
    addEventListener: (type: string, callback: (event: ProgressEvent) => void) => {
      this.uploadHandlers[type] = callback
    }
  }

  open = vi.fn()

  setRequestHeader = (key: string, value: string) => {
    this.headers[key] = value
  }

  addEventListener = (type: string, callback: () => void) => {
    this.handlers[type] = callback
  }

  send = (body: FormData) => {
    this.body = body
    this.uploadHandlers.progress?.({ lengthComputable: true, loaded: 5, total: 10 } as ProgressEvent)
  }

  respond(status: number, payload: unknown) {
    this.status = status
    this.responseText = typeof payload === 'string' ? payload : JSON.stringify(payload)
    this.handlers.load?.()
  }

  fail() {
    this.handlers.error?.()
  }

  constructor() {
    FakeXHR.last = this
  }
}

describe('uploadOne', () => {
  const file = new File(['abc'], 'a.jpg', { type: 'image/jpeg' })
  const thumb = new File(['t'], 'a-thumb.jpg', { type: 'image/jpeg' })

  beforeEach(() => {
    vi.stubGlobal('XMLHttpRequest', FakeXHR)
  })

  it('以 multipart 提交原文件、缩略图与元数据，并回调进度', async () => {
    setToken('jwt-token')
    const onProgress = vi.fn()
    const task = api.uploadOne(file, thumb, { width: 800, height: 1200, duration: null }, onProgress)

    const xhr = FakeXHR.last!
    xhr.respond(200, { file: { url: '/uploads/images/a.jpg' } })

    await expect(task).resolves.toEqual({ url: '/uploads/images/a.jpg' })

    expect(xhr.open).toHaveBeenCalledWith('POST', '/api/upload')
    expect(xhr.headers.Authorization).toBe('Bearer jwt-token')
    expect(xhr.body?.get('file')).toBeInstanceOf(File)
    expect(xhr.body?.get('thumb')).toBeInstanceOf(File)
    expect(xhr.body?.get('width')).toBe('800')
    expect(xhr.body?.get('height')).toBe('1200')
    expect(xhr.body?.get('duration')).toBeNull()
    expect(onProgress).toHaveBeenNthCalledWith(1, 5, 10)
    expect(onProgress).toHaveBeenLastCalledWith(file.size, file.size)
  })

  it('上传 401 时触发未授权回调并抛错', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)

    const task = api.uploadOne(file, null, { width: null, height: null, duration: null })
    const xhr = FakeXHR.last!
    xhr.respond(401, { error: '未登录' })

    await expect(task).rejects.toMatchObject({ message: '未登录', status: 401 })
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('上传响应解析失败时报错', async () => {
    const task = api.uploadOne(file, null, { width: null, height: null, duration: null })
    const xhr = FakeXHR.last!
    xhr.respond(200, '<html>oops</html>')

    await expect(task).rejects.toMatchObject({ message: '上传响应解析失败', status: 200 })
  })

  it('网络中断时给出明确提示', async () => {
    const task = api.uploadOne(file, null, { width: null, height: null, duration: null })

    FakeXHR.last!.fail()

    await expect(task).rejects.toMatchObject({ message: '网络错误，上传中断' })
  })
})
