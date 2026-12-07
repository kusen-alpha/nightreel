import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CINEMA_NAME_KEY, CINEMA_TAGLINE_KEY, DEFAULT_SETTINGS, useAppStore } from '../store/appStore'
import { Icon } from '../ui'
import { ROUTES } from '../config/routes'

export default function Login() {
  const navigate = useNavigate()
  const login = useAppStore(state => state.login)
  const isAuthenticated = useAppStore(state => state.isAuthenticated)
  const notice = useAppStore(state => state.authNotice)

  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [shaking, setShaking] = useState(false)
  const [unlocking, setUnlocking] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const cinema = useMemo(() => {
    try {
      return {
        name: localStorage.getItem(CINEMA_NAME_KEY) || DEFAULT_SETTINGS.cinemaName,
        tagline: localStorage.getItem(CINEMA_TAGLINE_KEY) || DEFAULT_SETTINGS.tagline
      }
    } catch {
      return { name: DEFAULT_SETTINGS.cinemaName, tagline: DEFAULT_SETTINGS.tagline }
    }
  }, [])

  useEffect(() => {
    if (isAuthenticated && !unlocking) navigate(ROUTES.gallery, { replace: true })
  }, [isAuthenticated, unlocking, navigate])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!password.trim() || loading) return

    setLoading(true)
    setError('')
    try {
      await login(password)
      setUnlocking(true)
      window.setTimeout(() => navigate(ROUTES.gallery, { replace: true }), 880)
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请重试')
      setPassword('')
      setShaking(true)
      window.setTimeout(() => setShaking(false), 460)
      inputRef.current?.focus()
      setLoading(false)
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-14">
      {/* 放映厅氛围：银幕红光与暖金在黑暗里缓慢游移 */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div
          className="ambient-orb drift-a h-[46vw] w-[46vw] min-w-[320px]"
          style={{ background: 'rgba(161,59,74,0.34)', left: '-8vw', top: '-10vw' }}
        />
        <div
          className="ambient-orb drift-b h-[40vw] w-[40vw] min-w-[280px]"
          style={{ background: 'rgba(92,26,36,0.4)', right: '-6vw', bottom: '-12vw' }}
        />
        <div
          className="ambient-orb drift-a h-[26vw] w-[26vw] min-w-[220px]"
          style={{ background: 'rgba(236,211,174,0.12)', right: '18vw', top: '10vh', animationDelay: '-8s' }}
        />
        <div className="absolute inset-x-0 top-0 h-[54px] bg-gradient-to-b from-black/90 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-[54px] bg-gradient-to-t from-black/90 to-transparent" />
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[var(--wine-line)] to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[var(--brass-line)] to-transparent" />
        <div className="absolute inset-y-0 left-6 w-px bg-gradient-to-b from-transparent via-white/[0.05] to-transparent md:left-12" />
        <div className="absolute inset-y-0 right-6 w-px bg-gradient-to-b from-transparent via-white/[0.05] to-transparent md:right-12" />
      </div>

      {unlocking && (
        <div className="pointer-events-none fixed inset-0 z-[80] flex items-center justify-center" aria-hidden="true">
          <span
            className="unlock-burst h-[52vmin] w-[52vmin] rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(255,240,224,0.32) 0%, rgba(161,59,74,0.32) 38%, transparent 68%)'
            }}
          />
        </div>
      )}

      <div className={`relative w-full max-w-[420px] ${unlocking ? 'login-exit' : 'page-enter'}`}>
        <div className="mb-9 text-center">
          <div className="pulse-ring mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full border border-[var(--wine-line)] bg-[rgba(161,59,74,0.12)] text-[var(--rose-200)] shadow-[0_0_60px_rgba(161,59,74,0.28)]">
            <Icon name="film" size={25} strokeWidth={1.4} />
          </div>

          <p className="eyebrow mb-3">Private Cinema · After Hours</p>
          <h1 className="headline-xl text-[var(--text-1)] drop-shadow-[0_0_38px_rgba(161,59,74,0.35)]">
            {cinema.name}
          </h1>

          <div className="mx-auto mt-5 flex items-center justify-center gap-3">
            <span className="h-px w-10 bg-gradient-to-r from-transparent to-[var(--brass-line)]" />
            <span className="h-1 w-1 rotate-45 bg-[var(--brass-400)]" />
            <span className="h-px w-10 bg-gradient-to-l from-transparent to-[var(--brass-line)]" />
          </div>

          <p className="mt-5 text-[12.5px] leading-relaxed tracking-[0.14em] text-[var(--text-3)]">
            {cinema.tagline}
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className={`relative overflow-hidden rounded-[var(--r-xl)] border border-white/[0.07] bg-[rgba(12,9,16,0.62)] px-7 py-8 shadow-[0_40px_90px_-40px_rgba(0,0,0,0.9)] backdrop-blur-2xl ${
            shaking ? 'shake' : ''
          }`}
        >
          <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-[var(--brass-line)] to-transparent" />

          <label htmlFor="password" className="eyebrow mb-3 block !tracking-[0.28em]">
            影院密码
          </label>
          <div className="relative">
            <input
              id="password"
              ref={inputRef}
              type={visible ? 'text' : 'password'}
              className="input-line pr-12"
              placeholder="输入放映密码"
              value={password}
              autoComplete="current-password"
              onChange={event => {
                setPassword(event.target.value)
                if (error) setError('')
              }}
            />
            <button
              type="button"
              className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center text-[var(--text-3)] transition-colors hover:text-[var(--rose-200)]"
              onClick={() => setVisible(value => !value)}
              aria-label={visible ? '隐藏密码' : '显示密码'}
            >
              <Icon name={visible ? 'eye-off' : 'eye'} size={16} />
            </button>
          </div>

          <div className="mt-3 min-h-[22px]">
            {error ? (
              <p className="flex items-center gap-1.5 text-[12px] text-[var(--danger-400)]">
                <Icon name="alert" size={13} />
                {error}
              </p>
            ) : notice ? (
              <p className="flex items-center gap-1.5 text-[12px] text-[var(--brass-300)]">
                <Icon name="clock" size={13} />
                {notice}
              </p>
            ) : (
              <p className="text-[11px] tracking-[0.06em] text-[var(--text-4)]">
                按 Enter 入场 · 片库不会离开这台设备
              </p>
            )}
          </div>

          <button
            type="submit"
            className="btn btn-wine mt-3 h-[46px] w-full text-[13.5px] tracking-[0.14em]"
            disabled={!password.trim() || loading}
          >
            {loading ? (
              <>
                <span className="spinner" style={{ width: 15, height: 15, borderWidth: 2 }} />
                {unlocking ? '正在开场' : '正在验证'}
              </>
            ) : (
              <>
                <Icon name="unlock" size={16} />
                进入放映厅
              </>
            )}
          </button>
        </form>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[11px] text-[var(--text-4)]">
          <span className="flex items-center gap-1.5">
            <Icon name="shield" size={12} />
            片库只在本机
          </span>
          <span className="h-3 w-px bg-white/10" />
          <span className="flex items-center gap-1.5">
            <Icon name="eye-off" size={12} />
            无云端同步
          </span>
          <span className="h-3 w-px bg-white/10" />
          <span className="flex items-center gap-1.5">
            <Icon name="clock" size={12} />
            可自动锁定
          </span>
        </div>
      </div>
    </div>
  )
}
