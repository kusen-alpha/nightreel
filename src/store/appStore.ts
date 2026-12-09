import { create } from 'zustand'
import { api, setToken, getToken, setUnauthorizedHandler } from '../services/api'
import type { AppSettings } from '../types'

export const DEFAULT_SETTINGS: AppSettings = {
  autoPlayVideo: true,
  autoPlayNext: false,
  slideshow: false,
  slideshowInterval: 4,
  galleriesPerRow: 4,
  blurThumbnails: false,
  autoLockMinutes: 0,
  cinemaName: '夜映',
  tagline: '夜色落下，银幕亮起',
  ambientGlow: true
}

/** 登录页在未授权状态下需要读取影院名与标语，用 localStorage 做一份镜像 */
export const CINEMA_NAME_KEY = 'cinema-name'
export const CINEMA_TAGLINE_KEY = 'cinema-tagline'

function mirror(key: string, value: string) {
  try {
    if (value) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
  } catch {
    /* 隐私模式下忽略 */
  }
}

function syncSettingsToLocal(data: Partial<AppSettings>) {
  if (data.cinemaName !== undefined) mirror(CINEMA_NAME_KEY, data.cinemaName)
  if (data.tagline !== undefined) mirror(CINEMA_TAGLINE_KEY, data.tagline)
}

interface AppState {
  isAuthenticated: boolean
  authChecked: boolean
  authNotice: string
  settings: AppSettings
  settingsLoaded: boolean
  privacyOn: boolean
  login: (password: string) => Promise<void>
  logout: (notice?: string) => void
  checkAuth: () => Promise<void>
  loadSettings: () => Promise<void>
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>
  setPrivacyOn: (value: boolean) => void
  togglePrivacy: () => void
}

export const useAppStore = create<AppState>((set, get) => ({
  isAuthenticated: false,
  authChecked: false,
  authNotice: '',
  settings: DEFAULT_SETTINGS,
  settingsLoaded: false,
  privacyOn: false,

  login: async (password) => {
    const { token } = await api.login(password)
    setToken(token)
    set({ isAuthenticated: true, authChecked: true, authNotice: '', privacyOn: false })
    await get().loadSettings()
  },

  logout: (notice = '') => {
    setToken(null)
    set({
      isAuthenticated: false,
      authChecked: true,
      authNotice: notice,
      settingsLoaded: false,
      settings: DEFAULT_SETTINGS,
      privacyOn: false
    })
  },

  checkAuth: async () => {
    if (!getToken()) {
      set({ isAuthenticated: false, authChecked: true })
      return
    }
    try {
      await api.verifyToken()
      set({ isAuthenticated: true, authChecked: true })
      await get().loadSettings()
    } catch {
      setToken(null)
      set({ isAuthenticated: false, authChecked: true })
    }
  },

  loadSettings: async () => {
    try {
      const data = await api.settings.get()
      set({
        settings: { ...DEFAULT_SETTINGS, ...data },
        settingsLoaded: true
      })
      syncSettingsToLocal(data)
    } catch {
      set({ settingsLoaded: true })
    }
  },

  updateSettings: async (patch) => {
    const previous = get().settings
    const next = { ...previous, ...patch }
    set({ settings: next })
    try {
      const saved = await api.settings.update(patch)
      set({ settings: { ...DEFAULT_SETTINGS, ...saved } })
      syncSettingsToLocal(patch)
    } catch (error) {
      set({ settings: previous })
      throw error
    }
  },

  setPrivacyOn: (value) => set({ privacyOn: value }),
  togglePrivacy: () => set(state => ({ privacyOn: !state.privacyOn }))
}))

setUnauthorizedHandler(() => {
  const state = useAppStore.getState()
  if (state.isAuthenticated) {
    state.logout('登录已过期，请重新输入密码')
  }
})
