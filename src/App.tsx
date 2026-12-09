import { lazy, Suspense, useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { ConfirmProvider, Icon, ToastProvider } from './ui'
import { useAppStore } from './store/appStore'
import { useIdleLock } from './hooks/useIdleLock'
import { useGlobalKeys } from './hooks/useGlobalKeys'
import { api } from './services/api'
import { ROUTES } from './config/routes'

const Login = lazy(() => import('./pages/Login'))
const GalleryList = lazy(() => import('./pages/GalleryList'))
const GalleryDetail = lazy(() => import('./pages/GalleryDetail'))
const Favorites = lazy(() => import('./pages/Favorites'))
const History = lazy(() => import('./pages/History'))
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

/** 密钥更换没做完时强制回到设置页继续，避免系统长期停在半新半旧的状态 */
function KeyRotationGuard() {
  const location = useLocation()
  const navigate = useNavigate()
  const [pending, setPending] = useState(false)

  useEffect(() => {
    let alive = true
    api.mediaKey
      .info()
      .then(info => {
        if (alive) setPending(Boolean(info.pending))
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  // 更换期间每隔一会儿复查一次，完成后自动解除限制
  useEffect(() => {
    if (!pending) return
    const timer = window.setInterval(() => {
      void api.mediaKey
        .status()
        .then(job => {
          if (!job.pending) setPending(false)
        })
        .catch(() => {})
    }, 2000)
    return () => window.clearInterval(timer)
  }, [pending])

  useEffect(() => {
    if (pending && location.pathname !== ROUTES.settings) {
      navigate(ROUTES.settings, { replace: true })
    }
  }, [pending, location.pathname, navigate])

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

  useGlobalKeys()

  if (!authChecked) return <BootScreen />

  if (!isAuthenticated) {
    return <Navigate to={ROUTES.login} replace state={{ from: location.pathname }} />
  }

  return (
    <>
      <KeyRotationGuard />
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
            <Route path={ROUTES.login} element={<Login />} />
            <Route element={<AuthGate />}>
              <Route path={ROUTES.gallery} element={<GalleryList />} />
              <Route path={ROUTES.galleryPattern} element={<GalleryDetail />} />
              <Route path={ROUTES.favorites} element={<Favorites />} />
              <Route path={ROUTES.history} element={<History />} />
              <Route path={ROUTES.settings} element={<Settings />} />
            </Route>
            <Route path="*" element={<Navigate to={ROUTES.login} replace />} />
          </Routes>
        </Suspense>
      </div>

      {emergency && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-[rgba(4,3,6,0.82)] px-6 backdrop-blur-2xl fade-in">
          <div className="text-center">
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full border border-[var(--wine-line)] bg-[var(--wine-soft)] text-[var(--rose-200)]">
              <Icon name="lock" size={22} />
            </div>
            <p className="display text-[var(--fs-display-sm)] text-[var(--text-1)]">已经藏好了</p>
            <p className="mt-2 text-[var(--fs-md)] text-[var(--text-3)]">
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
