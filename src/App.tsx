import { lazy, Suspense, useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { ConfirmProvider, Icon, ToastProvider } from './ui'
import { useAppStore } from './store/appStore'
import { useIdleLock } from './hooks/useIdleLock'

const Login = lazy(() => import('./pages/Login'))
const GalleryList = lazy(() => import('./pages/GalleryList'))
const GalleryDetail = lazy(() => import('./pages/GalleryDetail'))
const Favorites = lazy(() => import('./pages/Favorites'))
const Settings = lazy(() => import('./pages/Settings'))

function BootScreen({ label = '正在启动放映机' }: { label?: string }) {
  return (
    <div className="app-bg flex min-h-screen flex-col items-center justify-center gap-4">
      <span className="spinner" />
      <p className="section-label">{label}</p>
    </div>
  )
}

/** 把隐私状态映射到 body class，让 CSS 统一控制模糊效果 */
function BodyEffects() {
  const privacyOn = useAppStore(state => state.privacyOn)
  const blurThumbnails = useAppStore(state => state.settings.blurThumbnails)

  useEffect(() => {
    document.body.classList.toggle('privacy-on', privacyOn)
    document.body.classList.toggle('blur-thumbs', blurThumbnails)
  }, [privacyOn, blurThumbnails])

  return null
}

function AutoLock() {
  const minutes = useAppStore(state => state.settings.autoLockMinutes)
  const logout = useAppStore(state => state.logout)

  useIdleLock(minutes, () => logout('长时间未操作，已自动锁定'))
  return null
}

function AuthGate() {
  const authChecked = useAppStore(state => state.authChecked)
  const isAuthenticated = useAppStore(state => state.isAuthenticated)
  const checkAuth = useAppStore(state => state.checkAuth)
  const location = useLocation()

  useEffect(() => {
    if (!authChecked) void checkAuth()
  }, [authChecked, checkAuth])

  if (!authChecked) return <BootScreen />

  if (!isAuthenticated) {
    return <Navigate to="/" replace state={{ from: location.pathname }} />
  }

  return (
    <>
      <AutoLock />
      <Suspense fallback={<BootScreen />}>
        <Outlet />
      </Suspense>
    </>
  )
}

/** 紧急隐藏：Ctrl / ⌘ + Shift + H 一键让整个界面失焦 */
function Shell() {
  const [emergency, setEmergency] = useState(false)
  const setPrivacyOn = useAppStore(state => state.setPrivacyOn)

  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'h') {
        event.preventDefault()
        setEmergency(previous => {
          const next = !previous
          document.body.classList.toggle('emergency-hide', next)
          if (next) setPrivacyOn(true)
          return next
        })
      }
    }
    window.addEventListener('keydown', handle)
    return () => {
      window.removeEventListener('keydown', handle)
      document.body.classList.remove('emergency-hide')
    }
  }, [setPrivacyOn])

  return (
    <>
      <div className="app-scope">
        <Suspense fallback={<BootScreen />}>
          <Routes>
            <Route path="/" element={<Login />} />
            <Route element={<AuthGate />}>
              <Route path="/gallery" element={<GalleryList />} />
              <Route path="/gallery/:id" element={<GalleryDetail />} />
              <Route path="/favorites" element={<Favorites />} />
              <Route path="/settings" element={<Settings />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </div>

      {emergency && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-[rgba(4,3,6,0.82)] px-6 backdrop-blur-2xl fade-in">
          <div className="text-center">
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full border border-[var(--wine-line)] bg-[var(--wine-soft)] text-[var(--rose-200)]">
              <Icon name="lock" size={22} />
            </div>
            <p className="display text-[24px] text-[var(--text-1)]">已经藏好了</p>
            <p className="mt-2 text-[12.5px] text-[var(--text-3)]">
              按 Ctrl / ⌘ + Shift + H 恢复界面
            </p>
            <button
              type="button"
              className="btn btn-ghost mt-6 border-white/15"
              onClick={() => {
                setEmergency(false)
                document.body.classList.remove('emergency-hide')
              }}
            >
              恢复
            </button>
          </div>
        </div>
      )}
    </>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <ConfirmProvider>
          <BodyEffects />
          <Shell />
        </ConfirmProvider>
      </ToastProvider>
    </BrowserRouter>
  )
}
