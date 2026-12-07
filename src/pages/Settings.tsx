import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../services/api'
import { useAppStore } from '../store/appStore'
import type { AppSettings } from '../types'
import { Icon, MobileTabBar, Spinner, Toggle, useToast } from '../ui'

const LOCK_OPTIONS = [
  { value: 0, label: '关闭' },
  { value: 1, label: '1 分钟后' },
  { value: 5, label: '5 分钟后' },
  { value: 15, label: '15 分钟后' },
  { value: 30, label: '30 分钟后' }
]

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="panel overflow-hidden px-4 py-1">
      <div className="border-b border-[var(--line-1)] py-3">
        <span className="section-label">{label}</span>
      </div>
      {children}
    </section>
  )
}

export default function Settings() {
  const navigate = useNavigate()
  const toast = useToast()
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
            onClick={() => navigate('/gallery')}
            title="返回片单"
            aria-label="返回片单"
          >
            <Icon name="arrow-left" size={16} />
          </button>
          <h1 className="display text-[16px] tracking-[0.08em] text-[var(--text-1)]">设置</h1>
          <span className="ml-2 text-[11px] text-[var(--text-4)]">改动会立即保存</span>
        </div>
      </header>

      <main className="mx-auto max-w-[860px] space-y-4 px-4 py-6 pb-28 lg:px-6 md:pb-6">
        <Section label="我的影院">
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
                  const next = cinemaName.trim() || '私密影院'
                  setCinemaName(next)
                  if (next !== settings.cinemaName) void patch('cinemaName', next)
                }}
                placeholder="私密影院"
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
                  const next = tagline.trim() || '今晚，只为你放映'
                  setTagline(next)
                  if (next !== settings.tagline) void patch('tagline', next)
                }}
                placeholder="今晚，只为你放映"
              />
            </div>
          </div>
          <p className="border-t border-[var(--line-1)] py-3 text-[12px] leading-relaxed text-[var(--text-3)]">
            名称和标语会出现在登录页与片单页顶部，只保存在这台设备上。
          </p>
        </Section>

        <Section label="播放与预览">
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
                <p className="text-[13px] text-[var(--text-1)]">放映切换间隔</p>
                <p className="mt-0.5 text-[12px] text-[var(--text-3)]">图片停留多久切到下一部，连续放映也按这个节奏。</p>
              </div>
              <div className="flex shrink-0 gap-1 rounded-[var(--r-pill)] border border-[var(--line-1)] bg-[var(--surface-1)] p-0.5">
                {intervalOptions.map(value => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => void patch('slideshowInterval', value)}
                    className={`h-7 w-11 rounded-[var(--r-pill)] text-[11.5px] tabular-nums transition-colors ${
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

        <Section label="界面">
          <div className="flex items-center justify-between gap-4 py-3.5">
            <div>
              <p className="text-[13px] text-[var(--text-1)]">每行片单数量</p>
              <p className="mt-0.5 text-[12px] text-[var(--text-3)]">决定列表页的密度，窄屏会自动减少。</p>
            </div>
            <div className="flex shrink-0 gap-1 rounded-[var(--r-pill)] border border-[var(--line-1)] bg-[var(--surface-1)] p-0.5">
              {[3, 4, 5].map(value => (
                <button
                  key={value}
                  type="button"
                  onClick={() => void patch('galleriesPerRow', value)}
                  className={`h-7 w-8 rounded-[var(--r-pill)] text-[12px] transition-colors ${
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
        </Section>

        <Section label="私密空间">
          <div className="flex items-center justify-between gap-4 py-3.5">
            <div>
              <p className="text-[13px] text-[var(--text-1)]">无操作自动锁定</p>
              <p className="mt-0.5 text-[12px] text-[var(--text-3)]">离开设备时自动退回登录页，并关闭隐私遮挡。</p>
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
              <p className="text-[13px] text-[var(--text-1)]">快速隐藏</p>
              <p className="mt-0.5 text-[12px] text-[var(--text-3)]">
                任何时候按下快捷键，整个界面会立刻失焦，再按一次恢复。
              </p>
            </div>
            <kbd className="shrink-0 rounded-[var(--r-xs)] border border-[var(--line-2)] bg-[var(--surface-2)] px-2.5 py-1.5 text-[11px] tracking-[0.06em] text-[var(--text-2)]">
              Ctrl / ⌘ + Shift + H
            </kbd>
          </div>

          <div className="border-t border-[var(--line-1)] py-3">
            <p className="text-[12px] leading-relaxed text-[var(--text-3)]">
              隐私遮挡开启后，片单与影片缩略图会被模糊处理；进入详情页并点击预览才会清晰显示。
              该开关在片单页顶部随时可以切换。
            </p>
          </div>
        </Section>

        <Section label="账户">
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
              <p className="mt-2 flex items-center gap-1.5 text-[12px] text-[var(--danger-400)]">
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
          <ul className="space-y-3 py-4 text-[12.5px] leading-relaxed text-[var(--text-2)]">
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

          <details className="group border-t border-[var(--line-1)] py-3">
            <summary className="flex cursor-pointer list-none items-center gap-2 text-[12px] text-[var(--text-3)] transition-colors hover:text-[var(--text-1)]">
              <Icon name="chevron-right" size={12} className="transition-transform group-open:rotate-90" />
              技术细节与备份
            </summary>
            <div className="mt-3 space-y-2 text-[12px] leading-relaxed text-[var(--text-3)]">
              <p>
                影片文件存放在项目目录下的 <code className="text-[var(--text-2)]">uploads/</code>
                （images、videos、thumbs），数据库为 <code className="text-[var(--text-2)]">data/gallery.db</code>。
              </p>
              <p>
                定期备份 <code className="text-[var(--text-2)]">data/</code> 与{' '}
                <code className="text-[var(--text-2)]">uploads/</code> 两个目录即可完整迁移。
              </p>
            </div>
          </details>
        </Section>
      </main>

      <MobileTabBar active="settings" />
    </div>
  )
}
