import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../services/api'
import { DEFAULT_SETTINGS, useAppStore } from '../store/appStore'
import type { AppSettings, MediaKeyInfo, MediaKeyRotationJob } from '../types'
import { Icon, MobileTabBar, Modal, Spinner, Toggle, useConfirm, useToast } from '../ui'
import { ROUTES } from '../config/routes'
import { formatBytes } from '../utils/format'

const LOCK_OPTIONS = [
  { value: 0, label: '关闭' },
  { value: 1, label: '1 分钟后' },
  { value: 5, label: '5 分钟后' },
  { value: 15, label: '15 分钟后' },
  { value: 30, label: '30 分钟后' }
]

function Section({
  label,
  hint,
  accent,
  children
}: {
  label: string
  hint?: string
  accent?: boolean
  children: React.ReactNode
}) {
  return (
    <section
      className={`panel overflow-hidden ${
        accent ? 'border-[var(--wine-line)] bg-[rgba(125,39,53,0.08)]' : ''
      }`}
    >
      <header className="px-5 pb-3.5 pt-4">
        <h2 className="display text-[var(--fs-display-xs)] text-[var(--text-1)]">{label}</h2>
        {hint && <p className="mt-1 text-[var(--fs-sm)] leading-relaxed text-[var(--text-3)]">{hint}</p>}
      </header>
      <div className="border-t border-[var(--line-1)] px-5">{children}</div>
    </section>
  )
}

function rotationPercent(job: MediaKeyRotationJob) {
  if (job.totalBytes > 0) return Math.min(100, Math.round((job.doneBytes / job.totalBytes) * 100))
  if (job.totalFiles > 0) return Math.min(100, Math.round((job.doneFiles / job.totalFiles) * 100))
  return 0
}

function RotationProgress({ job }: { job: MediaKeyRotationJob }) {
  const percent = rotationPercent(job)
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[var(--fs-sm)] text-[var(--text-2)]">
        <span>正在逐个文件重新加密</span>
        <span className="tabular-nums">{percent}%</span>
      </div>
      <div
        className="h-1.5 w-full overflow-hidden rounded-[var(--r-pill)] bg-[var(--surface-3)]"
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="重新加密进度"
      >
        <div
          className="h-full rounded-[var(--r-pill)] bg-[linear-gradient(90deg,var(--wine-400),var(--rose-200))] transition-[width] duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="tabular-nums text-[var(--fs-sm)] text-[var(--text-3)]">
        {job.doneFiles} / {job.totalFiles} 个文件 · {formatBytes(job.doneBytes)} / {formatBytes(job.totalBytes)}
      </p>
      {job.current && (
        <p className="truncate text-[var(--fs-sm)] text-[var(--text-4)]" title={job.current}>
          {job.current}
        </p>
      )}
    </div>
  )
}

export default function Settings() {
  const navigate = useNavigate()
  const toast = useToast()
  const confirm = useConfirm()
  const settings = useAppStore(state => state.settings)
  const updateSettings = useAppStore(state => state.updateSettings)
  const logout = useAppStore(state => state.logout)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [changing, setChanging] = useState(false)
  const [passwordError, setPasswordError] = useState('')
  const [cinemaName, setCinemaName] = useState(settings.cinemaName)
  const [tagline, setTagline] = useState(settings.tagline)

  const [keyInfo, setKeyInfo] = useState<MediaKeyInfo | null>(null)
  const [rotateOpen, setRotateOpen] = useState(false)
  const [rotatePassword, setRotatePassword] = useState('')
  const [rotateMode, setRotateMode] = useState<'generate' | 'manual'>('generate')
  const [manualKey, setManualKey] = useState('')
  const [rotateError, setRotateError] = useState('')
  const [starting, setStarting] = useState(false)
  const [job, setJob] = useState<MediaKeyRotationJob | null>(null)
  // form：填密码；running：显示进度；result：本次任务结束的结果
  const [rotatePhase, setRotatePhase] = useState<'form' | 'running' | 'result'>('form')
  const resumeStarted = useRef(false)

  const refreshKeyInfo = async () => {
    try {
      const info = await api.mediaKey.info()
      setKeyInfo(info)
      setJob(info.job)
    } catch {
      // 未登录或网络异常时保持原样，页面其余设置不受影响
    }
  }

  useEffect(() => {
    void refreshKeyInfo()
  }, [])

  // 轮换中每 700ms 拉一次进度；任务在服务端跑，关掉弹窗也不会中断
  useEffect(() => {
    if (job?.state !== 'running') return
    const timer = window.setInterval(() => {
      void api.mediaKey.status().then(setJob).catch(() => {})
    }, 700)
    return () => window.clearInterval(timer)
  }, [job?.state])

  useEffect(() => {
    if (rotatePhase !== 'running' || !job || job.state === 'running') return
    if (job.state === 'done') {
      toast('全部文件已用新密钥重新加密，旧密钥已失效')
    } else if (job.state === 'failed') {
      toast(job.error || '有文件未完成重新加密，已回滚到原密钥', 'error')
    } else if (job.state === 'cancelled') {
      toast('已取消重新加密，已回滚到原密钥', 'error')
    } else {
      return
    }
    setRotatePhase('result')
    void refreshKeyInfo()
  }, [job?.state, rotatePhase])

  const startRotation = async () => {
    setRotateError('')
    setStarting(true)
    try {
      const { job: next } = await api.mediaKey.rotate({
        password: rotatePassword,
        ...(rotateMode === 'generate' ? { generate: true } : { key: manualKey.trim() })
      })
      setJob(next)
      setRotatePhase('running')
      setRotatePassword('')
      setManualKey('')
    } catch (error) {
      setRotateError(error instanceof Error ? error.message : '更换密钥失败')
    } finally {
      setStarting(false)
    }
  }

  // 检测到未完成的更换就自动接着做：新密钥文件已在服务端，不需要再次输入密码
  useEffect(() => {
    if (!keyInfo?.pending || job?.state === 'running' || resumeStarted.current) return
    resumeStarted.current = true
    setRotatePhase('running')
    void api.mediaKey
      .resume()
      .then(({ job: next }) => setJob(next))
      .catch(error => {
        toast(error instanceof Error ? error.message : '继续更换失败', 'error')
      })
  }, [keyInfo?.pending, job?.state])

  const resumeRotation = async () => {
    setRotateError('')
    try {
      const { job: next } = await api.mediaKey.resume()
      setJob(next)
      setRotatePhase('running')
    } catch (error) {
      toast(error instanceof Error ? error.message : '继续更换失败', 'error')
    }
  }

  const rotating = job?.state === 'running'

  useEffect(() => {
    setCinemaName(settings.cinemaName)
    setTagline(settings.tagline)
  }, [settings.cinemaName, settings.tagline])

  // 历史数据里可能存着 4 秒这类非预设值，补进选项里，避免出现「一个都没选中」
  const intervalOptions = useMemo(() => {
    const base = [3, 5, 8]
    const current = settings.slideshowInterval
    if (base.includes(current)) return base
    return [...base, current].sort((a, b) => a - b)
  }, [settings.slideshowInterval])

  const patch = async (key: keyof AppSettings, value: AppSettings[keyof AppSettings]) => {
    try {
      await updateSettings({ [key]: value } as Partial<AppSettings>)
    } catch (error) {
      toast(error instanceof Error ? error.message : '保存设置失败', 'error')
    }
  }

  const submitPassword = async (event: React.FormEvent) => {
    event.preventDefault()
    setPasswordError('')

    if (newPassword.length < 8) {
      setPasswordError('新密码至少需要 8 位')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('两次输入的新密码不一致')
      return
    }

    setChanging(true)
    try {
      await api.changePassword(currentPassword, newPassword)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      toast('密码已更新')
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : '修改密码失败')
    } finally {
      setChanging(false)
    }
  }

  return (
    <div className="app-bg min-h-screen page-enter">
      <header className="sticky top-0 z-30 border-b border-[var(--line-1)] bg-[rgba(8,6,11,0.88)] backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[860px] items-center gap-2 px-4 lg:px-6">
          <button
            type="button"
            className="icon-btn"
            onClick={() => navigate(ROUTES.gallery)}
            title="返回片单"
            aria-label="返回片单"
          >
            <Icon name="arrow-left" size={16} />
          </button>
          <h1 className="display text-[var(--fs-display-xs)] tracking-[0.08em] text-[var(--text-1)]">设置</h1>
          <span className="ml-2 text-[var(--fs-sm)] text-[var(--text-4)]">改动会立即保存</span>
        </div>
      </header>

      <main className="mx-auto max-w-[860px] space-y-4 px-4 py-6 pb-28 lg:px-6 md:pb-6">
        <Section
          label="我的影院"
          hint="名称和标语会出现在登录页与片单页顶部，只保存在这台设备上。"
        >
          <div className="grid gap-3 py-4 sm:grid-cols-2">
            <div>
              <label htmlFor="cinema-name" className="label">
                影院名称
              </label>
              <input
                id="cinema-name"
                className="input"
                value={cinemaName}
                maxLength={24}
                onChange={event => setCinemaName(event.target.value)}
                onBlur={() => {
                  const next = cinemaName.trim() || DEFAULT_SETTINGS.cinemaName
                  setCinemaName(next)
                  if (next !== settings.cinemaName) void patch('cinemaName', next)
                }}
                placeholder={DEFAULT_SETTINGS.cinemaName}
              />
            </div>
            <div>
              <label htmlFor="tagline" className="label">
                开场标语
              </label>
              <input
                id="tagline"
                className="input"
                value={tagline}
                maxLength={40}
                onChange={event => setTagline(event.target.value)}
                onBlur={() => {
                  const next = tagline.trim() || DEFAULT_SETTINGS.tagline
                  setTagline(next)
                  if (next !== settings.tagline) void patch('tagline', next)
                }}
                placeholder={DEFAULT_SETTINGS.tagline}
              />
            </div>
          </div>
        </Section>

        <Section label="放映" hint="打开灯箱时的默认行为，也决定连续放映的节奏。">
          <div className="divide-y divide-[var(--line-1)]">
            <Toggle
              checked={settings.autoPlayVideo}
              onChange={value => void patch('autoPlayVideo', value)}
              label="打开即播放视频"
              description="在灯箱里打开视频时自动开始；关闭后需要手动点播放。"
            />
            <Toggle
              checked={settings.autoPlayNext}
              onChange={value => void patch('autoPlayNext', value)}
              label="视频结束后自动看下一项"
              description="适合连续浏览同一组短片，像一条不会停的胶片。"
            />
            <Toggle
              checked={settings.slideshow}
              onChange={value => void patch('slideshow', value)}
              label="打开灯箱时默认幻灯片"
              description="按设定间隔自动切换，按空格随时暂停。"
            />

            <div className="flex items-center justify-between gap-4 py-3.5">
              <div>
                <p className="text-[var(--fs-md)] text-[var(--text-1)]">放映切换间隔</p>
                <p className="mt-0.5 text-[var(--fs-sm)] text-[var(--text-3)]">图片停留多久切到下一部，连续放映也按这个节奏。</p>
              </div>
              <div className="flex shrink-0 gap-1 rounded-[var(--r-pill)] border border-[var(--line-1)] bg-[var(--surface-1)] p-0.5">
                {intervalOptions.map(value => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => void patch('slideshowInterval', value)}
                    className={`h-7 w-11 rounded-[var(--r-pill)] text-[var(--fs-sm)] tabular-nums transition-colors ${
                      settings.slideshowInterval === value
                        ? 'bg-[var(--wine-soft)] text-[var(--rose-200)] shadow-[inset_0_0_0_1px_var(--wine-line)]'
                        : 'text-[var(--text-3)] hover:text-[var(--text-1)]'
                    }`}
                  >
                    {value} 秒
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Section>

        <Section
          label="私密空间"
          hint="离开设备时自动退场；需要时，一键让整个界面失焦。"
          accent
        >
          <div className="flex items-center justify-between gap-4 py-3.5">
            <div>
              <p className="text-[var(--fs-base)] text-[var(--text-1)]">无操作自动锁定</p>
              <p className="mt-0.5 text-[var(--fs-sm)] text-[var(--text-3)]">离开设备时自动退回登录页，并关闭隐私遮挡。</p>
            </div>
            <select
              className="select w-[132px] shrink-0 cursor-pointer"
              value={settings.autoLockMinutes}
              onChange={event => void patch('autoLockMinutes', Number(event.target.value))}
              aria-label="自动锁定时间"
            >
              {LOCK_OPTIONS.map(option => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-4 border-t border-[var(--line-1)] py-3.5">
            <div>
              <p className="text-[var(--fs-base)] text-[var(--text-1)]">快速隐藏</p>
              <p className="mt-0.5 text-[var(--fs-sm)] text-[var(--text-3)]">
                任何时候按下快捷键，整个界面会立刻失焦，再按一次恢复。
              </p>
            </div>
            <kbd className="shrink-0 rounded-[var(--r-xs)] border border-[var(--line-2)] bg-[var(--surface-2)] px-2.5 py-1.5 text-[var(--fs-sm)] tracking-[0.06em] text-[var(--text-2)]">
              Ctrl / ⌘ + Shift + H
            </kbd>
          </div>

          <div className="border-t border-[var(--line-1)] py-3">
            <p className="text-[var(--fs-sm)] leading-relaxed text-[var(--text-3)]">
              隐私遮挡开启后，片单与影片缩略图会被模糊处理；进入详情页并点击预览才会清晰显示。
              该开关在片单页顶部随时可以切换。
            </p>
          </div>
        </Section>

        <Section label="界面" hint="列表要摆多密，预览要不要先遮起来。">
          <div className="flex items-center justify-between gap-4 py-3.5">
            <div>
              <p className="text-[var(--fs-base)] text-[var(--text-1)]">每行片单数量</p>
              <p className="mt-0.5 text-[var(--fs-sm)] text-[var(--text-3)]">决定列表页的密度，窄屏会自动减少。</p>
            </div>
            <div className="flex shrink-0 gap-1 rounded-[var(--r-pill)] border border-[var(--line-1)] bg-[var(--surface-1)] p-0.5">
              {[3, 4, 5].map(value => (
                <button
                  key={value}
                  type="button"
                  onClick={() => void patch('galleriesPerRow', value)}
                  className={`h-7 w-8 rounded-[var(--r-pill)] text-[var(--fs-sm)] transition-colors ${
                    settings.galleriesPerRow === value
                      ? 'bg-[var(--wine-soft)] text-[var(--rose-200)] shadow-[inset_0_0_0_1px_var(--wine-line)]'
                      : 'text-[var(--text-3)] hover:text-[var(--text-1)]'
                  }`}
                >
                  {value}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-[var(--line-1)]">
            <Toggle
              checked={settings.blurThumbnails}
              onChange={value => void patch('blurThumbnails', value)}
              label="缩略图默认模糊"
              description="悬停才清晰，在地铁或咖啡馆也能安心翻看。"
            />
          </div>

          <div className="border-t border-[var(--line-1)]">
            <Toggle
              checked={settings.ambientGlow}
              onChange={value => void patch('ambientGlow', value)}
              label="封面主色环境光"
              description="灯箱与片单页会从当前画面取主色晕开，像银幕把光洒在墙上。"
            />
          </div>
        </Section>

        <Section label="接着看" hint="看到一半的位置都记在本机，随时可以从断点续上。">
          <div className="flex items-center justify-between gap-4 py-3.5">
            <div className="min-w-0">
              <p className="text-[var(--fs-base)] text-[var(--text-1)]">观看记录</p>
              <p className="mt-0.5 text-[var(--fs-sm)] text-[var(--text-3)]">
                清空后所有「接着看」的进度都会消失，影片本身不受影响。
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost h-8 shrink-0 px-3 text-[var(--fs-sm)]"
              onClick={async () => {
                const ok = await confirm({
                  title: '清空观看记录',
                  message: '所有断点位置都会被抹掉，下次从片头开始。',
                  tone: 'danger',
                  confirmText: '清空'
                })
                if (!ok) return
                try {
                  await api.progress.clearAll()
                  toast('观看记录已清空')
                } catch (error) {
                  toast(error instanceof Error ? error.message : '清空失败', 'error')
                }
              }}
            >
              清空
            </button>
          </div>
        </Section>

        <Section
          label="胶片保险库"
          hint="媒体以 AES-256 加密存放在本机，只有登录后的解密路由能读到内容。"
        >
          <div className="flex items-center justify-between gap-4 py-3.5">
            <div className="min-w-0">
              <p className="text-[var(--fs-base)] text-[var(--text-1)]">加密密钥</p>
              <p className="mt-0.5 break-all text-[var(--fs-sm)] leading-relaxed text-[var(--text-3)]">
                {keyInfo ? (
                  <>
                    {keyInfo.source === 'env' ? '由环境变量托管' : '保存在本机'}
                    {' · 指纹 '}
                    <span className="tabular-nums text-[var(--text-2)]">{keyInfo.fingerprint}</span>
                  </>
                ) : (
                  '读取中…'
                )}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary shrink-0"
              onClick={() => {
                setRotateError('')
                setRotatePhase(job?.state === 'running' ? 'running' : 'form')
                setRotateOpen(true)
              }}
              disabled={!keyInfo?.canRotate || rotating}
            >
              <Icon name="shield" size={14} />
              更换密钥
            </button>
          </div>

          <div className="border-t border-[var(--line-1)] py-3">
            <p className="text-[var(--fs-sm)] leading-relaxed text-[var(--text-3)]">
              {keyInfo
                ? `已加密 ${keyInfo.stats.encryptedFiles} / ${keyInfo.stats.totalFiles} 个文件，共 ${formatBytes(keyInfo.stats.encryptedBytes)}。`
                : '正在统计加密文件…'}
              {' '}系统始终只使用一把密钥：全部文件重新加密成功后才会写入新密钥，旧密钥随即失效。
            </p>
            {keyInfo && !keyInfo.canRotate && (
              <p className="mt-2 text-[var(--fs-sm)] leading-relaxed text-[var(--brass-300)]">
                密钥由环境变量托管，需修改 .env 里的 MEDIA_KEY 后重启服务，无法在这里更换。
              </p>
            )}
            {keyInfo?.pending && !rotating && (
              <div className="mt-3 rounded-[var(--r-md)] border border-[var(--wine-line)] bg-[var(--wine-soft)] p-3">
                <p className="text-[var(--fs-sm)] leading-relaxed text-[var(--rose-200)]">
                  上次的密钥更换没有完成：新密钥已生成但尚未生效，旧密钥仍在工作。必须完成剩余文件后才能正常使用。
                </p>
                <div className="mt-2 flex items-center gap-2">
                  {keyInfo.pendingFingerprint && (
                    <span className="tabular-nums text-[var(--fs-sm)] text-[var(--text-3)]">
                      待生效 {keyInfo.pendingFingerprint}
                    </span>
                  )}
                  <button type="button" className="btn btn-primary ml-auto" onClick={() => void resumeRotation()}>
                    <Icon name="shield" size={14} />
                    继续更换
                  </button>
                </div>
              </div>
            )}

            <details className="group mt-3 border-t border-[var(--line-1)] pt-3">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-[var(--fs-sm)] text-[var(--text-3)] transition-colors hover:text-[var(--text-1)]">
                <Icon name="chevron-right" size={12} className="transition-transform group-open:rotate-90" />
                技术细节与备份
              </summary>
              <div className="mt-2 space-y-2 pb-1 text-[var(--fs-sm)] leading-relaxed text-[var(--text-3)]">
                <p>
                  影片存放在 <code className="text-[var(--text-2)]">storage/uploads/</code>
                  （images、videos、thumbs），数据库为{' '}
                  <code className="text-[var(--text-2)]">storage/db/gallery.db</code>，密钥为{' '}
                  <code className="text-[var(--text-2)]">storage/db/media.key</code>。
                </p>
                <p>
                  备份整个 <code className="text-[var(--text-2)]">storage/</code> 目录即可完整迁移；
                  密钥与上传目录必须一起备份，缺一不可。
                </p>
              </div>
            </details>
          </div>

          {rotating && job && (
            <div className="space-y-3 border-t border-[var(--line-1)] py-3">
              <RotationProgress job={job} />
            </div>
          )}
        </Section>

        <Section label="账户" hint="密码只保存在本机，忘记后无法找回。">
          <form onSubmit={submitPassword} className="py-3.5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="current-password" className="label">
                  当前密码
                </label>
                <input
                  id="current-password"
                  type="password"
                  className="input"
                  value={currentPassword}
                  onChange={event => setCurrentPassword(event.target.value)}
                  autoComplete="current-password"
                />
              </div>
              <div>
                <label htmlFor="new-password" className="label">
                  新密码
                </label>
                <input
                  id="new-password"
                  type="password"
                  className="input"
                  value={newPassword}
                  onChange={event => setNewPassword(event.target.value)}
                  autoComplete="new-password"
                  placeholder="至少 8 位"
                />
              </div>
              <div>
                <label htmlFor="confirm-password" className="label">
                  确认新密码
                </label>
                <input
                  id="confirm-password"
                  type="password"
                  className="input"
                  value={confirmPassword}
                  onChange={event => setConfirmPassword(event.target.value)}
                  autoComplete="new-password"
                />
              </div>
            </div>

            {passwordError && (
              <p className="mt-2 flex items-center gap-1.5 text-[var(--fs-sm)] text-[var(--danger-400)]">
                <Icon name="alert" size={13} />
                {passwordError}
              </p>
            )}

            <div className="mt-3 flex items-center gap-2">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={changing || !currentPassword || !newPassword}
              >
                {changing ? <Spinner size={14} /> : <Icon name="shield" size={14} />}
                更新密码
              </button>
              <button type="button" className="btn btn-ghost ml-auto" onClick={() => logout()}>
                <Icon name="logout" size={14} />
                锁定并退出
              </button>
            </div>
          </form>
        </Section>

        <Section label="只属于这台设备">
          <ul className="space-y-3 py-4 text-[var(--fs-md)] leading-relaxed text-[var(--text-2)]">
            <li className="flex gap-3">
              <Icon name="shield" size={15} className="mt-0.5 shrink-0 text-[var(--rose-200)]" />
              <span>
                没有云端同步，没有任何对外的数据上报。你的影片、封面和密码，都只留在这台设备上。
              </span>
            </li>
            <li className="flex gap-3">
              <Icon name="image" size={15} className="mt-0.5 shrink-0 text-[var(--brass-300)]" />
              <span>
                上传前会在浏览器里完成压缩、缩略图和视频封面，服务端只负责把文件放好。
              </span>
            </li>
            <li className="flex gap-3">
              <Icon name="info" size={15} className="mt-0.5 shrink-0 text-[var(--text-3)]" />
              <span>忘记密码无法找回，只能重置为初始状态，片单内容会一并丢失。请记得备份。</span>
            </li>
          </ul>
        </Section>
      </main>

      <Modal
        open={rotateOpen}
        onClose={() => {
          if (!starting) setRotateOpen(false)
        }}
        title="更换媒体密钥"
        description="先写入新密钥文件，再把全部文件逐个用新密钥重写；全部完成后旧密钥才会被删除并失效。中途中断会在下次打开系统时强制继续。"
        footer={
          rotatePhase === 'form' ? (
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setRotateOpen(false)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void startRotation()}
                disabled={starting || !rotatePassword || (rotateMode === 'manual' && !manualKey.trim())}
              >
                {starting ? <Spinner size={14} /> : <Icon name="shield" size={14} />}
                开始更换
              </button>
            </>
          ) : rotatePhase === 'running' ? (
            <button type="button" className="btn btn-ghost" onClick={() => setRotateOpen(false)}>
              后台继续
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={() => setRotateOpen(false)}>
              完成
            </button>
          )
        }
      >
        {rotatePhase === 'form' ? (
          <div className="space-y-3">
            <div>
              <label htmlFor="rotate-password" className="label">
                当前登录密码
              </label>
              <input
                id="rotate-password"
                type="password"
                className="input"
                value={rotatePassword}
                onChange={event => setRotatePassword(event.target.value)}
                autoComplete="current-password"
                placeholder="确认是本人操作"
              />
            </div>

            <div className="space-y-2">
              <span className="label">新密钥</span>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-[var(--r-md)] border border-[var(--line-1)] bg-[var(--surface-1)] p-3">
                <input
                  type="radio"
                  name="rotate-mode"
                  className="mt-0.5"
                  checked={rotateMode === 'generate'}
                  onChange={() => setRotateMode('generate')}
                />
                <span>
                  <span className="block text-[var(--fs-md)] text-[var(--text-1)]">自动生成（推荐）</span>
                  <span className="mt-0.5 block text-[var(--fs-sm)] leading-relaxed text-[var(--text-3)]">
                    随机生成 32 字节密钥，保存在 storage/db/media.key，请随 storage/ 一起备份。
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-[var(--r-md)] border border-[var(--line-1)] bg-[var(--surface-1)] p-3">
                <input
                  type="radio"
                  name="rotate-mode"
                  className="mt-0.5"
                  checked={rotateMode === 'manual'}
                  onChange={() => setRotateMode('manual')}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-[var(--fs-md)] text-[var(--text-1)]">手动输入</span>
                  <span className="mt-0.5 block text-[var(--fs-sm)] leading-relaxed text-[var(--text-3)]">
                    已有自己保管的密钥时使用，支持 64 位十六进制或 32 字节 base64。
                  </span>
                  {rotateMode === 'manual' && (
                    <input
                      className="input mt-2"
                      value={manualKey}
                      onChange={event => setManualKey(event.target.value)}
                      placeholder="64 位十六进制或 32 字节 base64"
                      aria-label="新密钥"
                    />
                  )}
                </span>
              </label>
            </div>

            {rotateError && (
              <p className="flex items-center gap-1.5 text-[var(--fs-sm)] text-[var(--danger-400)]">
                <Icon name="alert" size={13} />
                {rotateError}
              </p>
            )}
          </div>
        ) : (
          job && (
            <div className="space-y-3">
              <RotationProgress job={job} />
              {job.state === 'running' ? (
                <p className="text-[var(--fs-sm)] leading-relaxed text-[var(--text-3)]">
                  任务在服务端继续执行，关闭弹窗不会中断；期间请不要在其它窗口播放较大的视频。
                </p>
              ) : (
                <p className="text-[var(--fs-sm)] leading-relaxed text-[var(--text-3)]">
                  {job.state === 'done'
                    ? `已完成，${job.doneFiles} 个文件都换成新密钥，旧密钥已删除。`
                    : job.state === 'cancelled'
                      ? '已中止，新密钥尚未生效，旧密钥继续有效。'
                      : `${job.error || '有文件未能重新加密'}，新密钥尚未生效，旧密钥继续有效，可点“继续更换”重试。`}
                </p>
              )}
              {job.failed.length > 0 && (
                <ul className="space-y-1 text-[var(--fs-sm)] text-[var(--danger-400)]">
                  {job.failed.slice(0, 5).map(item => (
                    <li key={item.file} className="truncate" title={`${item.file}：${item.error}`}>
                      {item.file}：{item.error}
                    </li>
                  ))}
                  {job.failed.length > 5 && <li>还有 {job.failed.length - 5} 个文件…</li>}
                </ul>
              )}
            </div>
          )
        )}
      </Modal>

      <MobileTabBar active="settings" />
    </div>
  )
}
