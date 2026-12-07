import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/services/api', () => ({
  api: {
    login: vi.fn(),
    verifyToken: vi.fn(),
    settings: { get: vi.fn(), update: vi.fn() }
  },
  setToken: vi.fn(),
  getToken: vi.fn(),
  setUnauthorizedHandler: vi.fn()
}))

import {
  CINEMA_NAME_KEY,
  DEFAULT_SETTINGS,
  useAppStore
} from '../src/store/appStore'
import { api, getToken, setToken, setUnauthorizedHandler } from '../src/services/api'

const login = vi.mocked(api.login)
const verifyToken = vi.mocked(api.verifyToken)
const getSettings = vi.mocked(api.settings.get)
const updateSettingsApi = vi.mocked(api.settings.update)
const mockedSetToken = vi.mocked(setToken)
const mockedGetToken = vi.mocked(getToken)
/** 模块加载时注册的全局 401 回调，需在任何 mock 重置前取出 */
const unauthorizedHandler = vi.mocked(setUnauthorizedHandler).mock.calls[0]?.[0]

function resetStore() {
  useAppStore.setState({
    isAuthenticated: false,
    authChecked: false,
    authNotice: '',
    settings: DEFAULT_SETTINGS,
    settingsLoaded: false,
    privacyOn: false
  })
}

beforeEach(() => {
  localStorage.clear()
  vi.resetAllMocks()
  resetStore()
})

describe('login', () => {
  it('登录成功后保存令牌、拉取设置并清空隐私状态', async () => {
    login.mockResolvedValue({ token: 'jwt-token' })
    getSettings.mockResolvedValue({ cinemaName: '夜场影院' })

    await useAppStore.getState().login('secret')

    const state = useAppStore.getState()
    expect(mockedSetToken).toHaveBeenCalledWith('jwt-token')
    expect(state.isAuthenticated).toBe(true)
    expect(state.authChecked).toBe(true)
    expect(state.authNotice).toBe('')
    expect(state.privacyOn).toBe(false)
    expect(state.settings.cinemaName).toBe('夜场影院')
    expect(state.settingsLoaded).toBe(true)
    expect(localStorage.getItem(CINEMA_NAME_KEY)).toBe('夜场影院')
  })

  it('登录失败时抛错且不改变登录状态', async () => {
    login.mockRejectedValue(new Error('密码错误'))

    await expect(useAppStore.getState().login('wrong')).rejects.toThrow('密码错误')

    expect(useAppStore.getState().isAuthenticated).toBe(false)
    expect(mockedSetToken).not.toHaveBeenCalled()
  })
})

describe('logout', () => {
  it('清除令牌与设置并记录提示', () => {
    useAppStore.setState({
      isAuthenticated: true,
      settingsLoaded: true,
      privacyOn: true,
      settings: { ...DEFAULT_SETTINGS, cinemaName: '夜场影院' }
    })

    useAppStore.getState().logout('登录已过期')

    const state = useAppStore.getState()
    expect(mockedSetToken).toHaveBeenCalledWith(null)
    expect(state.isAuthenticated).toBe(false)
    expect(state.authNotice).toBe('登录已过期')
    expect(state.settingsLoaded).toBe(false)
    expect(state.settings).toEqual(DEFAULT_SETTINGS)
    expect(state.privacyOn).toBe(false)
  })
})

describe('checkAuth', () => {
  it('没有本地令牌时直接判定未登录', async () => {
    mockedGetToken.mockReturnValue(null)

    await useAppStore.getState().checkAuth()

    expect(verifyToken).not.toHaveBeenCalled()
    expect(useAppStore.getState()).toMatchObject({ isAuthenticated: false, authChecked: true })
  })

  it('令牌有效时恢复登录态', async () => {
    mockedGetToken.mockReturnValue('jwt-token')
    verifyToken.mockResolvedValue({ valid: true })
    getSettings.mockResolvedValue({})

    await useAppStore.getState().checkAuth()

    expect(useAppStore.getState().isAuthenticated).toBe(true)
    expect(useAppStore.getState().settingsLoaded).toBe(true)
  })

  it('令牌失效时清除令牌', async () => {
    mockedGetToken.mockReturnValue('expired')
    verifyToken.mockRejectedValue(new Error('登录已过期'))

    await useAppStore.getState().checkAuth()

    expect(mockedSetToken).toHaveBeenCalledWith(null)
    expect(useAppStore.getState()).toMatchObject({ isAuthenticated: false, authChecked: true })
  })
})

describe('loadSettings', () => {
  it('服务端设置覆盖默认值', async () => {
    getSettings.mockResolvedValue({ slideshowInterval: 9, autoPlayNext: true })

    await useAppStore.getState().loadSettings()

    const { settings } = useAppStore.getState()
    expect(settings.slideshowInterval).toBe(9)
    expect(settings.autoPlayNext).toBe(true)
    expect(settings.cinemaName).toBe(DEFAULT_SETTINGS.cinemaName)
  })

  it('拉取失败时仍标记为已加载，沿用默认值', async () => {
    getSettings.mockRejectedValue(new Error('网络错误'))

    await useAppStore.getState().loadSettings()

    expect(useAppStore.getState().settingsLoaded).toBe(true)
    expect(useAppStore.getState().settings).toEqual(DEFAULT_SETTINGS)
  })
})

describe('updateSettings', () => {
  it('先本地乐观更新，再用服务端结果兜底', async () => {
    updateSettingsApi.mockResolvedValue({ ...DEFAULT_SETTINGS, galleriesPerRow: 3 })

    await useAppStore.getState().updateSettings({ galleriesPerRow: 3 })

    expect(updateSettingsApi).toHaveBeenCalledWith({ galleriesPerRow: 3 })
    expect(useAppStore.getState().settings.galleriesPerRow).toBe(3)
  })

  it('保存失败时回滚到修改前的设置', async () => {
    useAppStore.setState({ settings: { ...DEFAULT_SETTINGS, autoPlayNext: true } })
    updateSettingsApi.mockRejectedValue(new Error('保存失败'))

    await expect(
      useAppStore.getState().updateSettings({ autoPlayNext: false })
    ).rejects.toThrow('保存失败')

    expect(useAppStore.getState().settings.autoPlayNext).toBe(true)
  })

  it('影院名变化会同步到本地镜像', async () => {
    updateSettingsApi.mockResolvedValue({ ...DEFAULT_SETTINGS, cinemaName: '暗夜放映室' })

    await useAppStore.getState().updateSettings({ cinemaName: '暗夜放映室' })

    expect(localStorage.getItem(CINEMA_NAME_KEY)).toBe('暗夜放映室')
  })
})

describe('隐私开关', () => {
  it('可以显式设置与切换', () => {
    useAppStore.getState().setPrivacyOn(true)
    expect(useAppStore.getState().privacyOn).toBe(true)

    useAppStore.getState().togglePrivacy()
    expect(useAppStore.getState().privacyOn).toBe(false)
  })
})

describe('未授权回调', () => {
  it('已登录状态下收到 401 会带提示登出', () => {
    expect(unauthorizedHandler).toBeTypeOf('function')

    useAppStore.setState({ isAuthenticated: true })
    unauthorizedHandler?.()

    expect(useAppStore.getState().isAuthenticated).toBe(false)
    expect(useAppStore.getState().authNotice).toBe('登录已过期，请重新输入密码')
  })

  it('未登录状态收到 401 不会覆盖提示', () => {
    useAppStore.setState({ isAuthenticated: false, authNotice: '' })
    unauthorizedHandler?.()

    expect(useAppStore.getState().authNotice).toBe('')
  })
})
