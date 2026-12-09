import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../services/api'
import { useAppStore } from '../store/appStore'
import type { Gallery, GalleryListItem, Media, MediaProgress } from '../types'
import { EmptyState, Icon, LazyVideo, OpeningRitual, Skeleton, Spinner, useConfirm, useToast } from '../ui'
import { useMasonryColumns } from '../hooks/useMasonryColumns'
import { useAmbientColor } from '../hooks/useAmbientColor'
import { formatDateTime, formatDuration, formatMonthLabel, toDate } from '../utils/format'
import { MIN_RECORD_SEC, isFinished, progressLabel, resumePosition } from '../utils/progress'
import { IMAGE_ACCEPT, VIDEO_ACCEPT, fileKind, uploadFiles } from '../utils/media'
import { ROUTES, MEDIA_FOCUS_PARAM, galleryDetailPath } from '../config/routes'

const PAGE_SIZE = 60
const VIEW_KEY = 'gallery-view'

/* -------------------------------------------------------------------------- */
/* 灯箱                                                                        */
/* -------------------------------------------------------------------------- */

interface LightboxProps {
  items: Media[]
  index: number
  cover: string | null
  autoPlayVideo: boolean
  autoPlayNext: boolean
  slideshowDefault: boolean
  interval: number
  queueMode: boolean
  onClose: () => void
  onIndex: (index: number) => void
  onDelete: (item: Media) => void
  onSetCover: (item: Media) => void
  onToggleFavorite: (item: Media) => void
  /** 封面主色环境光开关 */
  ambientGlow?: boolean
  /** 片单里已有的观看进度，用于续播与角标 */
  progressByMedia?: Record<string, MediaProgress>
  /** 播放中回报进度，由页面负责落库 */
  onProgress?: (mediaId: string, positionSec: number, durationSec: number, completed: boolean) => void
}

export function Lightbox({
  items,
  index,
  cover,
  autoPlayVideo,
  autoPlayNext,
  slideshowDefault,
  interval,
  queueMode,
  onClose,
  onIndex,
  onDelete,
  onSetCover,
  onToggleFavorite,
  ambientGlow = true,
  progressByMedia,
  onProgress
}: LightboxProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const hideTimer = useRef<number | null>(null)
  const uiVisibleRef = useRef(true)
  const suppressClickRef = useRef(false)

  const [slideshow, setSlideshow] = useState(slideshowDefault)
  const [repeat, setRepeat] = useState(false)
  const [shuffle, setShuffle] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [uiVisible, setUiVisible] = useState(true)
  const [moreOpen, setMoreOpen] = useState(false)
  const moreOpenRef = useRef(false)
  const shuffleOrder = useRef<string[]>([])

  const current = items[index]
  const total = items.length
  const isVideo = current?.type === 'video'

  // 主色环境光：从当前这部的缩略图取色，换一部就换一层光
  const ambientSource = current ? current.thumbnail || (current.type === 'image' ? current.url : null) : null
  const ambientChannels = useAmbientColor(ambientSource, ambientGlow)

  const [resumeHint, setResumeHint] = useState<string | null>(null)
  const pendingSeekRef = useRef<{ id: string; time: number } | null>(null)
  const latestPosition = useRef<{ id: string; position: number; duration: number } | null>(null)
  const lastSaveAt = useRef(0)
  const hintTimer = useRef<number | null>(null)
  const [cursorIdle, setCursorIdle] = useState(false)

  const videoRef = useRef<HTMLVideoElement>(null)
  // 渲染期同步最新值，切换时只在 effect 里读，避免更换设置就重新装载影片
  const shouldAutoPlayRef = useRef(false)
  shouldAutoPlayRef.current = autoPlayVideo || Boolean(slideshow && isVideo)

  // 进度与回调都用 ref 取，避免父组件每次渲染换了函数引用就把影片重新装载
  const progressRef = useRef(progressByMedia)
  progressRef.current = progressByMedia
  const onProgressRef = useRef(onProgress)
  onProgressRef.current = onProgress

  /** 拆管：暂停 → 清空 src → load，让浏览器立刻释放解码器与未完成的请求 */
  const unloadVideo = useCallback((node: HTMLVideoElement | null) => {
    if (!node) return
    node.pause()
    node.removeAttribute('src')
    node.load()
  }, [])

  /** 把当前位置写回去；暂停、切片、关闭灯箱时都走这一条 */
  const flushProgress = useCallback((target?: HTMLVideoElement | null) => {
    const node = target ?? videoRef.current
    const latest = latestPosition.current
    const report = onProgressRef.current
    if (!node || !latest || !report) return
    if (!Number.isFinite(node.duration) || node.duration <= 0) return
    report(latest.id, node.currentTime, node.duration, isFinished(node.currentTime, node.duration))
  }, [])

  // 影片始终复用同一个 video 元素，避免反复创建销毁把解码器堆积起来
  useEffect(() => {
    const node = videoRef.current
    if (!node) return
    if (!isVideo || !current) {
      if (node.hasAttribute('src')) unloadVideo(node)
      return
    }
    unloadVideo(node)
    node.src = current.url
    node.load()
    // 元素复用后 CSS 入场动画不会自动重播，手动重置一次
    node.style.animation = 'none'
    void node.offsetWidth
    node.style.animation = ''

    // 续播：上次看到一半的影片直接从断点开始，先在画面上说明一句
    const startAt = resumePosition(progressRef.current?.[current.id])
    pendingSeekRef.current = startAt ? { id: current.id, time: startAt } : null
    if (hintTimer.current) window.clearTimeout(hintTimer.current)
    if (startAt) {
      setResumeHint(`上次看到 ${formatDuration(startAt)}，接着放`)
      hintTimer.current = window.setTimeout(() => setResumeHint(null), 3200)
    } else {
      setResumeHint(null)
    }

    if (shouldAutoPlayRef.current) void node.play().catch(() => undefined)
  }, [current?.id, isVideo, unloadVideo])

  // 关闭灯箱或切走时同样拆管，顺手把最后的位置存下来
  useEffect(() => {
    const node = videoRef.current
    return () => {
      flushProgress(node)
      unloadVideo(node)
      if (hintTimer.current) window.clearTimeout(hintTimer.current)
    }
  }, [flushProgress, unloadVideo])

  // 鼠标静置一会儿连光标一起藏起来，只剩画面
  useEffect(() => {
    const root = containerRef.current
    if (!root) return
    let timer = window.setTimeout(() => setCursorIdle(true), 2400)
    const wakeCursor = () => {
      setCursorIdle(false)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setCursorIdle(true), 2400)
    }
    root.addEventListener('pointermove', wakeCursor)
    return () => {
      window.clearTimeout(timer)
      root.removeEventListener('pointermove', wakeCursor)
    }
  }, [])

  /** 随机模式下按打乱后的顺序前后切换；关闭时恢复片单顺序 */
  const step = useCallback((direction: 1 | -1) => {
    if (total < 2) return
    if (!shuffle) {
      onIndex((index + direction + total) % total)
      return
    }

    const ids = items.map(item => item.id)
    const ordered = shuffleOrder.current.filter(id => ids.includes(id))
    const missing = ids.filter(id => !ordered.includes(id))
    const order = [...ordered, ...missing]
    if (!order.length) return

    shuffleOrder.current = order
    const position = order.indexOf(current?.id ?? '')
    const nextId = order[(position + direction + order.length) % order.length]
    const nextIndex = items.findIndex(item => item.id === nextId)
    if (nextIndex >= 0) onIndex(nextIndex)
  }, [shuffle, total, index, items, current?.id, onIndex])

  const goPrev = useCallback(() => step(-1), [step])
  const goNext = useCallback(() => step(1), [step])

  const toggleRepeat = useCallback(() => {
    const next = !repeat
    setRepeat(next)
    // 图片没有单曲循环，开启后交给幻灯片持续放映
    if (next && !isVideo && !slideshow) setSlideshow(true)
  }, [repeat, isVideo, slideshow])

  const toggleShuffle = useCallback(() => {
    const next = !shuffle
    setShuffle(next)
    if (!next) return

    const rest = items.map(item => item.id).filter(id => id !== current?.id)
    for (let i = rest.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[rest[i], rest[j]] = [rest[j], rest[i]]
    }
    shuffleOrder.current = current ? [current.id, ...rest] : rest
  }, [shuffle, items, current?.id])

  const toggleFullscreen = useCallback(async () => {
    const node = containerRef.current
    if (!node) return
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await node.requestFullscreen()
    } catch {
      /* 浏览器拒绝时忽略 */
    }
  }, [])

  /** 沉浸式：鼠标停下几秒后收起所有控件，只剩画面 */
  const lastWake = useRef(0)
  const wake = useCallback(() => {
    if (!uiVisibleRef.current) {
      uiVisibleRef.current = true
      setUiVisible(true)
    }
    // 指针移动频率远高于刷新率，定时器最多每 120ms 重置一次
    const now = performance.now()
    if (now - lastWake.current < 120) return
    lastWake.current = now
    if (hideTimer.current) window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => {
      const active = document.activeElement as HTMLElement | null
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return
      // 更多菜单展开时保持控件可见，避免点开后又自己消失
      if (moreOpenRef.current) return
      uiVisibleRef.current = false
      setUiVisible(false)
    }, 3400)
  }, [])

  useEffect(() => {
    wake()
    return () => {
      if (hideTimer.current) window.clearTimeout(hideTimer.current)
    }
  }, [wake])

  const hideNow = useCallback(() => {
    if (hideTimer.current) window.clearTimeout(hideTimer.current)
    uiVisibleRef.current = false
    setUiVisible(false)
  }, [])

  /**
   * 全屏时画面必须是干净的：只有鼠标落在屏幕下方这一条才会唤出控件，
   * 在画面其它地方移动则立刻收起。
   */
  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!isFullscreen) {
        wake()
        return
      }
      if (event.clientY >= window.innerHeight * 0.74) wake()
      else if (uiVisibleRef.current) hideNow()
    },
    [isFullscreen, wake, hideNow]
  )

  // 进全屏立刻清屏；退出全屏把控件还回来
  useEffect(() => {
    if (isFullscreen) hideNow()
    else wake()
  }, [isFullscreen, hideNow, wake])

  const [playState, setPlayState] = useState({ position: 0, duration: 0, paused: true })
  const immersiveRef = useRef(false)
  immersiveRef.current = isFullscreen

  const togglePlay = useCallback(() => {
    const node = videoRef.current
    if (!node) return
    if (node.paused) void node.play().catch(() => undefined)
    else node.pause()
  }, [])

  // 打开期间锁定页面滚动，避免背景跟着滑动
  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [])

  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')

      if (event.key === 'Escape') {
        event.preventDefault()
        // 全屏时 Esc 先退出全屏，别把整个放映关掉
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => undefined)
          return
        }
        onClose()
      } else if (typing) {
        return
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        event.preventDefault()
        goPrev()
      } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        event.preventDefault()
        goNext()
      } else if (event.key === ' ') {
        event.preventDefault()
        // 影片上空格是播放/暂停，图片上才是幻灯片开关
        if (isVideo) togglePlay()
        else setSlideshow(value => !value)
      } else if (event.key.toLowerCase() === 'r') {
        event.preventDefault()
        toggleShuffle()
      } else if (event.key.toLowerCase() === 'l') {
        event.preventDefault()
        toggleRepeat()
      } else if (event.key.toLowerCase() === 'f') {
        void toggleFullscreen()
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [onClose, goPrev, goNext, toggleFullscreen, toggleShuffle, toggleRepeat, isVideo, togglePlay])

  useEffect(() => {
    const handle = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', handle)
    return () => document.removeEventListener('fullscreenchange', handle)
  }, [])

  useEffect(() => {
    // 影片不用固定秒数切换，交给播放结束事件，否则会播几秒就被切走
    if (!slideshow || total < 2 || isVideo) return
    const timer = window.setInterval(goNext, Math.max(2, interval) * 1000)
    return () => window.clearInterval(timer)
  }, [slideshow, total, goNext, interval, isVideo])

  // 切换时同步配文，并把当前缩略图滚进视线
  useEffect(() => {
    if (!current) return
    setMoreOpen(false)
    const node = stripRef.current?.querySelector<HTMLElement>('[data-active="true"]')
    node?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
  }, [current?.id])

  useEffect(() => {
    moreOpenRef.current = moreOpen
    if (moreOpen) wake()
  }, [moreOpen, wake])

  if (!current) return null

  const coverValue = current.thumbnail || current.url
  const isCover = cover === coverValue || cover === current.url
  const ambient = current.thumbnail || (current.type === 'image' ? current.url : null)

  const handleTouchStart = (event: React.TouchEvent) => {
    const touch = event.touches[0]
    touchStart.current = { x: touch.clientX, y: touch.clientY }
    wake()
  }

  const handleTouchEnd = (event: React.TouchEvent) => {
    const start = touchStart.current
    touchStart.current = null
    if (!start) return
    const touch = event.changedTouches[0]
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx > 0) goPrev()
      else goNext()
    }
  }

  const controlsClass = `transition-opacity duration-500 ${
    uiVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
  }`

  return createPortal(
    <div
      ref={containerRef}
      className={`fixed inset-0 z-[70] flex flex-col overflow-hidden bg-[#040306] fade-in ${
        cursorIdle ? 'hide-cursor' : ''
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="影片预览"
      onPointerMove={handlePointerMove}
      onPointerDown={event => {
        // 控件隐藏时第一次点击只负责唤醒，避免误触把灯箱关掉
        if (!uiVisibleRef.current) suppressClickRef.current = true
        // 全屏时点画面中部不算「唤出控件」，保持画面干净
        if (isFullscreen && event.clientY < window.innerHeight * 0.74) return
        wake()
      }}
    >
      {/* 环境光：从这一部的封面取主色晕开，取不到再退回模糊镜像 */}
      {ambientGlow && (ambientChannels || ambient) && (
        <div key={`${current.id}-glow`} className="pointer-events-none absolute inset-0" aria-hidden="true">
          {ambientChannels ? (
            <div
              className="absolute inset-0"
              style={{
                background: `radial-gradient(72% 62% at 50% 44%, rgb(${ambientChannels} / 0.34), transparent 72%), radial-gradient(52% 42% at 50% 100%, rgb(${ambientChannels} / 0.2), transparent 70%)`
              }}
            />
          ) : (
            <>
              <div
                className="absolute -inset-24 scale-110 bg-cover bg-center opacity-30 blur-[90px]"
                style={{ backgroundImage: `url(${ambient})` }}
              />
              <div className="absolute inset-0 bg-[#040306]/72" />
            </>
          )}
        </div>
      )}

      {/* 开场那一下的漏光，代替生硬的黑场切入 */}
      <div className="light-leak pointer-events-none absolute inset-0 z-[71]" aria-hidden="true" />

      {resumeHint && (
        <div className="pointer-events-none absolute inset-x-0 top-[72px] z-[73] flex justify-center">
          <span className="fade-in rounded-full border border-[var(--brass-line)] bg-black/70 px-3.5 py-1.5 text-[var(--fs-sm)] text-[var(--on-media-1)] backdrop-blur-sm">
            {resumeHint}
          </span>
        </div>
      )}

      {slideshow && total > 1 && !isVideo && (
        <div className="absolute inset-x-0 top-0 z-[75] h-[2px] bg-white/[0.06]">
          <div
            key={`${index}-${slideshow}`}
            className="slide-progress h-full bg-gradient-to-r from-[var(--wine-500)] via-[var(--wine-300)] to-[var(--rose-200)]"
            style={{ animationDuration: `${Math.max(2, interval)}s` }}
          />
        </div>
      )}

      <header
        className={`absolute inset-x-0 top-0 z-[72] flex shrink-0 items-center gap-2.5 bg-gradient-to-b from-black/85 via-black/45 to-transparent px-3 pb-10 pt-3 sm:gap-3 sm:px-4 ${
          isFullscreen ? 'pointer-events-none opacity-0' : controlsClass
        }`}
      >
        <span className="chip tabular-nums">
          第 {index + 1} 场 / 共 {total} 场
        </span>
        {queueMode && slideshow && (
          <span className="chip chip-wine hidden sm:inline-flex">连续放映</span>
        )}
        {current.caption ? (
          <span className="hidden min-w-0 flex-1 truncate text-[var(--fs-md)] text-[var(--on-media-2)] sm:block">
            {current.caption}
          </span>
        ) : (
          <span className="min-w-0 flex-1" />
        )}

        <div className="flex items-center gap-0.5 sm:gap-1">
          <button
            type="button"
            className={`icon-btn ${current.favorite ? 'is-active' : ''}`}
            onClick={() => onToggleFavorite(current)}
            title={current.favorite ? '取消收藏' : '标记收藏'}
            aria-label={current.favorite ? '取消收藏' : '标记收藏'}
          >
            <Icon name="bookmark" size={16} filled={Boolean(current.favorite)} />
          </button>
          <button
            type="button"
            className={`icon-btn ${slideshow ? 'is-active' : ''}`}
            onClick={() => setSlideshow(value => !value)}
            title="幻灯片播放"
            aria-label="幻灯片播放"
            aria-pressed={slideshow}
          >
            <Icon name="play" size={15} />
          </button>
          <button
            type="button"
            className={`icon-btn ${isFullscreen ? 'is-active' : ''}`}
            onClick={() => void toggleFullscreen()}
            title="全屏"
            aria-label="全屏"
          >
            <Icon name={isFullscreen ? 'minimize' : 'maximize'} size={16} />
          </button>

          {/* 设为封面 / 下载 / 删除都是低频动作，统一收进更多菜单，顶栏只留高频操作 */}
          <div className="relative">
            <button
              type="button"
              className={`icon-btn ${moreOpen ? 'is-active' : ''}`}
              onClick={() => setMoreOpen(value => !value)}
              title="更多操作"
              aria-label="更多操作"
            >
              <Icon name="more" size={16} />
            </button>
            {moreOpen && (
              <>
                <div className="fixed inset-0 z-0" onClick={() => setMoreOpen(false)} aria-hidden="true" />
                <div className="absolute right-0 top-11 z-10 w-[152px] overflow-hidden rounded-[var(--r-sm)] border border-white/10 bg-[rgba(14,11,19,0.97)] shadow-[var(--shadow-2)] backdrop-blur-xl">
                  <button
                    type="button"
                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-[var(--fs-md)] text-[var(--on-media-1)] hover:bg-white/5 disabled:opacity-40"
                    disabled={isCover}
                    onClick={() => {
                      setMoreOpen(false)
                      onSetCover(current)
                    }}
                  >
                    <Icon name="star" size={14} />
                    {isCover ? '已是封面' : '设为封面'}
                  </button>
                  <a
                    className="flex w-full items-center gap-2.5 border-t border-white/[0.07] px-3 py-2.5 text-left text-[var(--fs-md)] text-[var(--on-media-1)] hover:bg-white/5"
                    href={current.url}
                    download={current.name}
                    onClick={() => setMoreOpen(false)}
                  >
                    <Icon name="download" size={14} />
                    下载原文件
                  </a>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2.5 border-t border-white/[0.07] px-3 py-2.5 text-left text-[var(--fs-md)] text-[var(--danger-400)] hover:bg-white/5"
                    onClick={() => {
                      setMoreOpen(false)
                      onDelete(current)
                    }}
                  >
                    <Icon name="trash" size={14} />
                    删除
                  </button>
                </div>
              </>
            )}
          </div>

          <button type="button" className="icon-btn" onClick={onClose} title="关闭" aria-label="关闭">
            <Icon name="close" size={18} />
          </button>
        </div>
      </header>

      <div
        className={`relative flex min-h-0 flex-1 items-center justify-center ${
          isFullscreen ? 'p-0' : 'px-4 pb-[228px] pt-[68px] md:pb-[236px]'
        }`}
        onClick={() => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false
            return
          }
          onClose()
        }}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div
          className="flex h-full w-full items-center justify-center"
          onClick={event => event.stopPropagation()}
        >
          <video
            ref={videoRef}
            poster={isVideo ? current.thumbnail || undefined : undefined}
            controls={!isFullscreen}
            playsInline
            preload="metadata"
            loop={repeat}
            onClick={() => {
              // 全屏下没有原生控件，点画面就是播放/暂停
              if (isFullscreen && isVideo) togglePlay()
            }}
            className={`lightbox-media ${
              isFullscreen
                ? 'h-full w-full object-contain bg-black'
                : 'max-h-full max-w-full rounded-[var(--r-sm)] bg-black ring-1 ring-white/10 shadow-[0_30px_120px_rgba(0,0,0,0.85)]'
            } ${isVideo ? '' : 'hidden'}`}
            onLoadedMetadata={event => {
              const pending = pendingSeekRef.current
              const node = event.currentTarget
              if (!pending || !current || pending.id !== current.id) return
              const limit = Number.isFinite(node.duration) && node.duration > 0 ? node.duration - 1 : pending.time
              node.currentTime = Math.max(0, Math.min(pending.time, limit))
              pendingSeekRef.current = null
              setPlayState({ position: node.currentTime, duration: node.duration || 0, paused: node.paused })
            }}
            onTimeUpdate={event => {
              const node = event.currentTarget
              if (!current || node.duration <= 0) return
              if (immersiveRef.current) {
                setPlayState({ position: node.currentTime, duration: node.duration, paused: node.paused })
              }
              latestPosition.current = { id: current.id, position: node.currentTime, duration: node.duration }
              if (Date.now() - lastSaveAt.current < 5000) return
              lastSaveAt.current = Date.now()
              onProgressRef.current?.(
                current.id,
                node.currentTime,
                node.duration,
                isFinished(node.currentTime, node.duration)
              )
            }}
            onPause={() => {
              setPlayState(previous => ({ ...previous, paused: true }))
              flushProgress()
            }}
            onPlay={() => setPlayState(previous => ({ ...previous, paused: false }))}
            onEnded={event => {
              const node = event.currentTarget
              if (current) {
                flushProgress()
                onProgressRef.current?.(current.id, node.duration || 0, node.duration || 0, true)
              }
              if (!repeat && autoPlayNext) goNext()
            }}
          />
          {!isVideo && (
            <img
              key={current.id}
              src={current.url}
              alt={current.name}
              draggable={false}
              className={`lightbox-media select-none object-contain ${
                isFullscreen
                  ? 'h-full w-full'
                  : 'max-h-full max-w-full rounded-[var(--r-xs)] ring-1 ring-white/[0.06] drop-shadow-[0_30px_90px_rgba(0,0,0,0.8)]'
              }`}
            />
          )}
        </div>

      </div>

      <footer
        className={`absolute inset-x-0 bottom-0 z-[72] bg-gradient-to-t from-black/92 via-black/62 to-transparent px-4 pb-3 pt-12 ${controlsClass}`}
      >
        <div className="mx-auto max-w-[1180px]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--fs-sm)] text-[var(--text-3)]">
            <span>{formatDateTime(current.createdAt)}</span>
            {current.width && current.height ? (
              <span className="tabular-nums">
                {current.width} × {current.height}
              </span>
            ) : null}
            {current.duration ? <span className="tabular-nums">{formatDuration(current.duration)}</span> : null}
            <span className="ml-auto hidden md:inline">← → / ↑ ↓ 切换 · 空格 播放/暂停 · R 随机 · L 循环 · F 全屏 · Esc 退出</span>
          </div>

          {/* 全屏时原生控件会让位给这一条：进度 + 播放按钮都收在下方 */}
          {isFullscreen && isVideo && (
            <div className="mt-2 flex items-center gap-3">
              <span className="w-12 shrink-0 text-right text-[var(--fs-xs)] tabular-nums text-[var(--text-3)]">
                {formatDuration(playState.position)}
              </span>
              <input
                type="range"
                min={0}
                max={playState.duration || 0}
                step={0.1}
                value={Math.min(playState.position, playState.duration || 0)}
                onChange={event => {
                  const node = videoRef.current
                  if (!node) return
                  const next = Number(event.target.value)
                  node.currentTime = next
                  setPlayState(previous => ({ ...previous, position: next }))
                }}
                aria-label="播放进度"
                className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-white/20 accent-[var(--brass-300)]"
              />
              <span className="w-12 shrink-0 text-[var(--fs-xs)] tabular-nums text-[var(--text-3)]">
                {formatDuration(playState.duration)}
              </span>
            </div>
          )}

          {/* 播放控制放在页脚，避免遮住视频原生进度条 */}
          <div className="mt-2 flex justify-center">
            <div className="flex items-center gap-1 rounded-full border border-white/10 bg-black/45 px-1.5 py-1 backdrop-blur-xl">
              {isFullscreen && isVideo && (
                <button
                  type="button"
                  className="icon-btn h-9 w-9"
                  onClick={togglePlay}
                  title={playState.paused ? '播放' : '暂停'}
                  aria-label={playState.paused ? '播放' : '暂停'}
                >
                  <Icon name={playState.paused ? 'play' : 'pause'} size={16} />
                </button>
              )}
              <button
                type="button"
                className="icon-btn h-9 w-9 disabled:opacity-30"
                onClick={goPrev}
                disabled={total < 2}
                title="上一部"
                aria-label="上一张"
              >
                <Icon name="chevron-left" size={17} />
              </button>
              <button
                type="button"
                className={`icon-btn h-9 w-9 ${repeat ? 'is-active' : ''}`}
                onClick={toggleRepeat}
                title={isVideo ? '循环播放当前影片' : '循环放映图片'}
                aria-label="循环播放"
                aria-pressed={repeat}
              >
                <Icon name="repeat" size={16} />
              </button>
              <button
                type="button"
                className={`icon-btn h-9 w-9 ${shuffle ? 'is-active' : ''}`}
                onClick={toggleShuffle}
                title="随机播放"
                aria-label="随机播放"
                aria-pressed={shuffle}
              >
                <Icon name="shuffle" size={16} />
              </button>
              <button
                type="button"
                className="icon-btn h-9 w-9 disabled:opacity-30"
                onClick={goNext}
                disabled={total < 2}
                title="下一部"
                aria-label="下一张"
              >
                <Icon name="chevron-right" size={17} />
              </button>
              {isFullscreen && (
                <button
                  type="button"
                  className="icon-btn h-9 w-9"
                  onClick={() => void toggleFullscreen()}
                  title="退出全屏"
                  aria-label="退出全屏"
                >
                  <Icon name="minimize" size={16} />
                </button>
              )}
            </div>
          </div>

          {total > 1 && !isFullscreen && (
            <div
              ref={stripRef}
              className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto pb-1"
            >
              {items.map((item, itemIndex) => (
                <button
                  key={item.id}
                  type="button"
                  data-active={itemIndex === index}
                  onClick={() => onIndex(itemIndex)}
                  className={`filmstrip-thumb ${itemIndex === index ? 'is-active' : ''}`}
                  aria-label={`查看第 ${itemIndex + 1} 部`}
                >
                  {item.thumbnail ? (
                    <img
                      src={item.thumbnail}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    // 没有缩略图时不回退到原片，也不为每个缩略图各起一个 video 解码器
                    <span className="flex h-full w-full items-center justify-center bg-[var(--ink-800)] text-white/25">
                      <Icon name={item.type === 'video' ? 'video' : 'image'} size={15} />
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </footer>
    </div>,
    document.body
  )
}

/* -------------------------------------------------------------------------- */
/* 影片瓦片                                                                    */
/* -------------------------------------------------------------------------- */

interface MediaTileProps {
  item: Media
  active: boolean
  selectionMode: boolean
  ratio: string
  /** 上次看到的进度角标，没有进度就不显示 */
  resumeLabel?: string
  onOpen: () => void
  onSelect: () => void
  onToggleFavorite: () => void
}

function MediaTile({ item, active, selectionMode, ratio, resumeLabel, onOpen, onSelect, onToggleFavorite }: MediaTileProps) {
  const [videoBroken, setVideoBroken] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const previewRef = useRef<HTMLVideoElement>(null)
  const previewTimer = useRef<number | null>(null)

  useEffect(() => () => {
    if (previewTimer.current !== null) window.clearTimeout(previewTimer.current)
  }, [])

  // 悬停 220ms 再解码：鼠标扫过整列时不会同时拉起一堆视频
  const startPreview = () => {
    if (item.type !== 'video' || videoBroken || selectionMode) return
    if (!window.matchMedia('(hover: hover)').matches) return
    if (previewTimer.current !== null) return
    previewTimer.current = window.setTimeout(() => {
      previewTimer.current = null
      setPreviewing(true)
      const node = previewRef.current
      if (!node) return
      node.currentTime = 0
      void node.play().catch(() => undefined)
    }, 220)
  }

  const stopPreview = () => {
    if (previewTimer.current !== null) {
      window.clearTimeout(previewTimer.current)
      previewTimer.current = null
    }
    const node = previewRef.current
    if (node) {
      node.pause()
      node.currentTime = 0
      // 主动卸载已缓冲的数据，滚出后不残留解码器
      node.load()
    }
    setPreviewing(false)
  }

  return (
    <div
      className={`group relative overflow-hidden rounded-[var(--r-md)] border bg-[var(--ink-850)] transition-colors ${
        active
          ? 'border-[var(--wine-400)] ring-2 ring-[var(--wine-glow)]'
          : 'border-[var(--line-1)] hover:border-[var(--wine-edge)]'
      }`}
      style={{ aspectRatio: ratio }}
      onMouseEnter={startPreview}
      onMouseLeave={stopPreview}
    >
      <button
        type="button"
        data-media-tile="true"
        onClick={() => {
          if (selectionMode) {
            onSelect()
            return
          }
          stopPreview()
          onOpen()
        }}
        className="block h-full w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--brass-400)]"
        aria-label={item.caption || item.name}
      >
        {item.thumbnail || item.type === 'image' ? (
          <img
            src={item.thumbnail || item.url}
            alt={item.name}
            loading="lazy"
            decoding="async"
            className="thumb-protected media-protected h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
          />
        ) : !videoBroken ? (
          <LazyVideo
            src={`${item.url}#t=0.1`}
            muted
            playsInline
            preload="metadata"
            rootMargin="400px"
            onError={() => setVideoBroken(true)}
            className="thumb-protected media-protected h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-[var(--text-4)]">
            <Icon name="video" size={22} />
            <span className="text-[var(--fs-xs)]">视频</span>
          </div>
        )}

        {item.type === 'video' && !videoBroken && (
          <video
            ref={previewRef}
            src={item.url}
            poster={item.thumbnail || undefined}
            muted
            loop
            playsInline
            preload="none"
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
              previewing ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}

        {item.type === 'video' && (
          <>
            <span
              className={`absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-[var(--on-media-1)] backdrop-blur-sm transition-all duration-300 group-hover:scale-110 ${
                previewing ? 'opacity-0' : ''
              }`}
            >
              <Icon name="play" size={14} />
            </span>
            {item.duration ? (
              <span className="absolute bottom-1.5 right-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[var(--fs-xs)] tabular-nums text-[var(--on-media-1)]">
                {formatDuration(item.duration)}
              </span>
            ) : null}
          </>
        )}

        {resumeLabel && (
          <span className="absolute bottom-1.5 left-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[var(--fs-xs)] tabular-nums text-[var(--on-media-1)] backdrop-blur-sm">
            {resumeLabel}
          </span>
        )}

        {item.caption && (
          <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-2.5 pb-2 pt-8 text-[var(--fs-sm)] leading-snug text-[var(--on-media-1)] opacity-0 transition-opacity duration-300 group-hover:opacity-100">
            {item.caption}
          </span>
        )}

        <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/30 via-transparent to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
      </button>

      {!selectionMode && (
        <button
          type="button"
          onClick={event => {
            event.stopPropagation()
            onToggleFavorite()
          }}
          className={`absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full border backdrop-blur transition-all ${
            item.favorite
              ? 'border-[var(--wine-line)] bg-[rgba(125,39,53,0.55)] text-[var(--rose-200)]'
              : 'border-white/15 bg-black/35 text-[var(--on-media-3)] opacity-100 hover:text-[var(--on-media-1)] md:opacity-0 md:group-hover:opacity-100'
          }`}
          aria-label={item.favorite ? '取消收藏' : '标记收藏'}
          title={item.favorite ? '取消收藏' : '标记收藏'}
        >
          <Icon name="bookmark" size={13} filled={Boolean(item.favorite)} />
        </button>
      )}

      {selectionMode && (
        <span
          className={`pointer-events-none absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full border text-[var(--fs-xs)] ${
            active
              ? 'border-[var(--rose-200)] bg-[var(--wine-400)] text-white'
              : 'border-white/50 bg-black/40 text-transparent'
          }`}
        >
          <Icon name="check" size={11} />
        </span>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* 详情页                                                                      */
/* -------------------------------------------------------------------------- */

export default function GalleryDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const focusId = searchParams.get(MEDIA_FOCUS_PARAM)
  const toast = useToast()
  const confirm = useConfirm()

  const settings = useAppStore(state => state.settings)
  const privacyOn = useAppStore(state => state.privacyOn)
  const togglePrivacy = useAppStore(state => state.togglePrivacy)

  const [gallery, setGallery] = useState<Gallery | null>(null)
  const [media, setMedia] = useState<Media[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [cursor, setCursor] = useState<string | null>(null)

  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const [selectionMode, setSelectionMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [dragActive, setDragActive] = useState(false)
  const [uploading, setUploading] = useState<{ ratio: number; done: number; total: number } | null>(null)
  const [view, setView] = useState<'grid' | 'timeline'>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'timeline' ? 'timeline' : 'grid'
    } catch {
      return 'grid'
    }
  })
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const [queueMode, setQueueMode] = useState(false)

  // 观看进度：瓦片角标、灯箱续播与上报共用同一份
  const [progressByMedia, setProgressByMedia] = useState<Record<string, MediaProgress>>({})
  const [ritual, setRitual] = useState<{ name: string; count: number } | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const loadingMoreRef = useRef(false)
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const focusHandled = useRef(false)
  const focusLoadLength = useRef(-1)

  const displayMedia = useMemo(
    () => (onlyFavorites ? media.filter(item => item.favorite) : media),
    [media, onlyFavorites]
  )

  const { containerRef, columns } = useMasonryColumns(displayMedia, { maxCols: 5, minItemWidth: 220, gap: 10 })

  const indexById = useMemo(() => {
    const map = new Map<string, number>()
    displayMedia.forEach((item, index) => map.set(item.id, index))
    return map
  }, [displayMedia])

  const timelineGroups = useMemo(() => {
    const groups = new Map<string, Media[]>()
    displayMedia.forEach(item => {
      const key = formatMonthLabel(item.createdAt)
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(item)
    })
    return [...groups.entries()]
  }, [displayMedia])

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, view)
    } catch {
      /* 忽略 */
    }
  }, [view])

  // 收藏筛选会让列表变短，灯箱索引要跟着收敛，避免停在越界位置
  useEffect(() => {
    if (lightboxIndex === null) return
    if (displayMedia.length === 0) {
      setLightboxIndex(null)
    } else if (lightboxIndex > displayMedia.length - 1) {
      setLightboxIndex(displayMedia.length - 1)
    }
  }, [displayMedia.length, lightboxIndex])

  useEffect(() => {
    if (!id) return
    let cancelled = false
    setLoading(true)
    api.galleries
      .get(id, { limit: PAGE_SIZE })
      .then(data => {
        if (cancelled) return
        setGallery(data)
        setMedia(data.media)
        setCursor(data.nextCursor)
        setHasMore(data.hasMore)
      })
      .catch(error => {
        if (cancelled) return
        toast(error instanceof Error ? error.message : '加载片单失败', 'error')
        navigate(ROUTES.gallery, { replace: true })
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [id, toast, navigate])

  const [otherGalleries, setOtherGalleries] = useState<GalleryListItem[]>([])

  // 片单之间也要能横向换场，不必每次都退回列表页
  useEffect(() => {
    let cancelled = false
    api.galleries
      .list()
      .then(list => {
        if (!cancelled) setOtherGalleries(list)
      })
      .catch(() => {
        /* 取不到只影响推荐，不打断当前放映 */
      })
    return () => {
      cancelled = true
    }
  }, [])

  const siblings = useMemo(
    () => otherGalleries.filter(item => item.id !== id && item.mediaCount > 0).slice(0, 8),
    [otherGalleries, id]
  )

  // 进入片单时读出已有进度，用来做角标与续播
  useEffect(() => {
    let cancelled = false
    api.progress
      .history()
      .then(list => {
        if (cancelled) return
        const map: Record<string, MediaProgress> = {}
        list.forEach(item => {
          map[item.mediaId] = item
        })
        setProgressByMedia(map)
      })
      .catch(() => {
        /* 没有记录不影响放映 */
      })
    return () => {
      cancelled = true
    }
  }, [])

  /** 灯箱回报进度：先更新本地角标，再异步落库 */
  const reportProgress = useCallback(
    (mediaId: string, positionSec: number, durationSec: number, completed: boolean) => {
      setProgressByMedia(previous => {
        const next = { ...previous }
        if (completed) {
          delete next[mediaId]
        } else if (positionSec >= MIN_RECORD_SEC) {
          next[mediaId] = { mediaId, positionSec, durationSec, completed, updatedAt: Date.now() }
        } else {
          return previous
        }
        return next
      })
      if (!completed && positionSec < MIN_RECORD_SEC) return
      void api.progress.save(mediaId, { positionSec, durationSec, completed }).catch(() => undefined)
    },
    []
  )

  // 开场仪式：同一场放映只看一次，本次会话内再来就直接进场
  useEffect(() => {
    if (!gallery) return
    if (!gallery.mediaCount) {
      setRitual(null)
      return
    }
    const key = `ritual:${gallery.id}`
    try {
      if (sessionStorage.getItem(key) === '1') return
      sessionStorage.setItem(key, '1')
    } catch {
      /* 隐私模式下存不了，就每次都放一次 */
    }
    setRitual({ name: gallery.name, count: gallery.mediaCount })
  }, [gallery?.id, gallery?.mediaCount])

  const heroAmbient = useAmbientColor(gallery?.cover, settings.ambientGlow)

  const loadMore = useCallback(async () => {
    if (!id || !hasMore || !cursor || loadingMoreRef.current) return
    loadingMoreRef.current = true
    setLoadingMore(true)
    try {
      const page = await api.galleries.media(id, { limit: PAGE_SIZE, cursor })
      setMedia(previous => {
        const seen = new Set(previous.map(item => item.id))
        return [...previous, ...page.media.filter(item => !seen.has(item.id))]
      })
      setCursor(page.nextCursor)
      setHasMore(page.hasMore)
    } catch (error) {
      toast(error instanceof Error ? error.message : '加载更多失败', 'error')
    } finally {
      loadingMoreRef.current = false
      setLoadingMore(false)
    }
  }, [id, hasMore, cursor, toast])

  useEffect(() => {
    const node = sentinelRef.current
    if (!node) return
    const observer = new IntersectionObserver(
      entries => {
        if (entries[0]?.isIntersecting) void loadMore()
      },
      { rootMargin: '700px 0px' }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [loadMore])

  // 从「我的收藏」跳进来时，自动定位并打开指定的那部影片
  useEffect(() => {
    focusHandled.current = false
    focusLoadLength.current = -1
  }, [id])

  useEffect(() => {
    if (!focusId || focusHandled.current || !media.length || gallery?.id !== id) return
    const displayIndex = displayMedia.findIndex(item => item.id === focusId)
    if (displayIndex >= 0) {
      focusHandled.current = true
      setLightboxIndex(displayIndex)
      return
    }
    if (hasMore && !loadingMore) {
      // 每一页只触发一次加载：请求失败时 media 长度不变，避免无限重试
      if (focusLoadLength.current === media.length) return
      focusLoadLength.current = media.length
      void loadMore()
    } else if (!hasMore) {
      focusHandled.current = true
    }
  }, [focusId, media, displayMedia, hasMore, loadingMore, loadMore, gallery?.id, id])

  const handleFiles = useCallback(
    async (files: File[]) => {
      if (!id) return

      const accepted = files.filter(file => fileKind(file) !== null)
      if (accepted.length < files.length) {
        toast(`已忽略 ${files.length - accepted.length} 个不支持的文件`, 'info')
      }
      if (!accepted.length) return

      setUploading({ ratio: 0, done: 0, total: accepted.length })
      try {
        const outcome = await uploadFiles(accepted, {
          onState: state => setUploading({ ratio: state.ratio, done: state.done, total: state.total }),
          onError: message => toast(message, 'error')
        })

        if (!outcome.drafts.length) return

        const result = await api.galleries.addMediaBatch(id, outcome.drafts)
        const created = [...result.media].reverse()
        setMedia(previous => [...created, ...previous])
        setGallery(previous => {
          if (!previous) return previous
          const cover = previous.mediaCount === 0
            ? created[0]?.thumbnail || created[0]?.url || previous.cover
            : previous.cover
          return { ...previous, mediaCount: previous.mediaCount + created.length, cover }
        })
        toast(`已添加 ${created.length} 部影片`)
      } catch (error) {
        toast(error instanceof Error ? error.message : '上传失败', 'error')
      } finally {
        setUploading(null)
      }
    },
    [id, toast]
  )

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files || [])
      if (!files.length) return
      event.preventDefault()
      void handleFiles(files)
    }
    window.addEventListener('paste', handlePaste)
    return () => window.removeEventListener('paste', handlePaste)
  }, [handleFiles])

  const toggleSelect = (mediaId: string) => {
    setSelected(previous => {
      const next = new Set(previous)
      if (next.has(mediaId)) next.delete(mediaId)
      else next.add(mediaId)
      return next
    })
  }

  const toggleFavorite = useCallback(
    async (item: Media) => {
      const next = !item.favorite
      setMedia(previous => previous.map(entry => (entry.id === item.id ? { ...entry, favorite: next } : entry)))
      try {
        const saved = await api.media.update(item.id, { favorite: next })
        setMedia(previous => previous.map(entry => (entry.id === saved.id ? { ...entry, ...saved } : entry)))
      } catch (error) {
        setMedia(previous =>
          previous.map(entry => (entry.id === item.id ? { ...entry, favorite: !next } : entry))
        )
        toast(error instanceof Error ? error.message : '更新收藏失败', 'error')
      }
    },
    [toast]
  )

  const removeMedia = useCallback(
    async (item: Media) => {
      const ok = await confirm({
        title: '删除这部影片',
        message: `「${item.name}」将被永久删除，无法恢复。`,
        tone: 'danger',
        confirmText: '删除'
      })
      if (!ok) return false

      try {
        await api.media.remove(item.id)
        setMedia(previous => previous.filter(entry => entry.id !== item.id))
        setSelected(previous => {
          const next = new Set(previous)
          next.delete(item.id)
          return next
        })
        setGallery(previous =>
          previous ? { ...previous, mediaCount: Math.max(0, previous.mediaCount - 1) } : previous
        )
        toast('已删除')
        return true
      } catch (error) {
        toast(error instanceof Error ? error.message : '删除失败', 'error')
        return false
      }
    },
    [confirm, toast]
  )

  const deleteSelected = async () => {
    if (!selected.size) return
    const count = selected.size
    const ok = await confirm({
      title: '删除所选影片',
      message: `共 ${count} 个文件，操作不可恢复。`,
      tone: 'danger',
      confirmText: '删除'
    })
    if (!ok) return

    const ids = [...selected]
    const succeeded = new Set<string>()
    let failed = 0
    for (const mediaId of ids) {
      try {
        await api.media.remove(mediaId)
        succeeded.add(mediaId)
      } catch {
        failed += 1
      }
    }

    const removed = succeeded.size
    setMedia(previous => previous.filter(item => succeeded.has(item.id)))
    if (failed) {
      // 失败的留在选中态，用户可以直接再点一次删除
      setSelected(new Set(ids.filter(mediaId => !succeeded.has(mediaId))))
    } else {
      setSelected(new Set())
      setSelectionMode(false)
    }
    setGallery(previous =>
      previous ? { ...previous, mediaCount: Math.max(0, previous.mediaCount - removed) } : previous
    )
    toast(failed ? `已删除 ${removed} 部，${failed} 部失败` : `已删除 ${removed} 部`, failed ? 'error' : 'success')
  }

  const setCover = async (item: Media) => {
    if (!gallery) return
    const value = item.thumbnail || item.url
    try {
      await api.galleries.update(gallery.id, { cover: value })
      setGallery(previous => (previous ? { ...previous, cover: value } : previous))
      toast('已设为封面')
    } catch (error) {
      toast(error instanceof Error ? error.message : '设置封面失败', 'error')
    }
  }

  const handleDeleteFromLightbox = async (item: Media) => {
    const ok = await removeMedia(item)
    if (!ok) return
    const remaining = displayMedia.filter(entry => entry.id !== item.id)
    if (!remaining.length) {
      setLightboxIndex(null)
      return
    }
    setLightboxIndex(current => Math.min(current ?? 0, remaining.length - 1))
  }

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault()
    dragDepth.current = 0
    setDragActive(false)
    const files = Array.from(event.dataTransfer.files)
    if (files.length) void handleFiles(files)
  }

  const openItem = (item: Media) => {
    const index = indexById.get(item.id)
    if (index !== undefined) setLightboxIndex(index)
  }

  const playAll = () => {
    if (!displayMedia.length) return
    setQueueMode(true)
    setLightboxIndex(0)
  }

  const playRandom = () => {
    if (!displayMedia.length) return
    setQueueMode(false)
    setLightboxIndex(Math.floor(Math.random() * displayMedia.length))
  }

  if (loading) {
    return (
      <div className="app-bg min-h-screen">
        <div className="mx-auto max-w-[1440px] px-4 py-5 lg:px-6">
          <div className="mb-5 flex gap-4 rounded-[var(--r-xl)] border border-white/[0.06] bg-[var(--surface-1)] p-4 sm:gap-6 sm:p-6 md:p-7">
            <Skeleton className="aspect-[2/3] w-[74px] shrink-0 rounded-[var(--r-md)] sm:w-[104px] md:w-[118px]" />
            <div className="min-w-0 flex-1 py-1">
              <Skeleton className="h-2.5 w-28" />
              <Skeleton className="mt-3 h-8 w-2/3 max-w-[320px]" />
              <Skeleton className="mt-3 h-3 w-full max-w-[420px]" />
              <div className="mt-4 flex flex-wrap gap-2">
                <Skeleton className="h-9 w-28 rounded-[var(--r-sm)]" />
                <Skeleton className="h-9 w-24 rounded-[var(--r-sm)]" />
              </div>
            </div>
          </div>
          <div className="flex gap-2.5">
            {Array.from({ length: 4 }).map((_, column) => (
              <div key={column} className="flex flex-1 flex-col gap-2.5">
                {Array.from({ length: 4 }).map((__, row) => (
                  <Skeleton
                    key={row}
                    className="w-full"
                    style={{ aspectRatio: `${1 + ((column + row) % 3) * 0.35}` } as React.CSSProperties}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (!gallery) {
    return (
      <div className="app-bg flex min-h-screen items-center justify-center px-4">
        <EmptyState
          icon="alert"
          title="这张片单不见了"
          description="它可能已经被删除。"
          action={
            <button type="button" className="btn btn-primary" onClick={() => navigate(ROUTES.gallery)}>
              返回片单列表
            </button>
          }
        />
      </div>
    )
  }

  return (
    <div
      className="app-bg min-h-screen page-enter"
      onDragEnter={event => {
        event.preventDefault()
        dragDepth.current += 1
        setDragActive(true)
      }}
      onDragOver={event => {
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={event => {
        event.preventDefault()
        dragDepth.current -= 1
        if (dragDepth.current <= 0) {
          dragDepth.current = 0
          setDragActive(false)
        }
      }}
      onDrop={onDrop}
    >
      <header className="sticky top-0 z-30 border-b border-[var(--line-1)] bg-[rgba(8,6,11,0.88)] backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-2 px-4 lg:px-6">
          <button
            type="button"
            className="icon-btn"
            onClick={() => navigate(ROUTES.gallery)}
            title="返回片单"
            aria-label="返回片单"
          >
            <Icon name="arrow-left" size={16} />
          </button>

          <div className="min-w-0">
            <h1 className="truncate text-[var(--fs-md)] text-[var(--text-3)]">片单</h1>
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              className={`icon-btn hidden sm:inline-flex ${privacyOn ? 'is-active' : ''}`}
              onClick={togglePrivacy}
              title="隐私遮挡"
              aria-label="切换隐私遮挡"
            >
              <Icon name={privacyOn ? 'eye-off' : 'eye'} size={16} />
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={() => setView(value => (value === 'grid' ? 'timeline' : 'grid'))}
              title={view === 'grid' ? '切换到时间轴' : '切换到网格'}
              aria-label="切换视图"
            >
              <Icon name={view === 'grid' ? 'film' : 'layout-grid'} size={16} />
            </button>

            <button
              type="button"
              className={`icon-btn relative ${onlyFavorites ? 'is-active' : ''}`}
              onClick={() => setOnlyFavorites(value => !value)}
              title="只看收藏"
              aria-label="只看收藏"
            >
              <Icon name="bookmark" size={16} filled={onlyFavorites} />
            </button>

            <button
              type="button"
              className={`icon-btn hidden sm:inline-flex ${selectionMode ? 'is-active' : ''}`}
              onClick={() => {
                setSelectionMode(value => !value)
                setSelected(new Set())
              }}
              title="批量选择"
              aria-label="批量选择"
            >
              <Icon name="check" size={16} />
            </button>

            <button
              type="button"
              className="btn btn-primary h-9 px-3 sm:px-4"
              onClick={() => inputRef.current?.click()}
              disabled={!!uploading}
            >
              {uploading ? <Spinner size={14} /> : <Icon name="upload" size={14} />}
              <span className="hidden sm:inline">上传</span>
            </button>

            <button
              type="button"
              className="icon-btn hidden sm:inline-flex"
              onClick={() => navigate(ROUTES.settings)}
              title="设置"
              aria-label="设置"
            >
              <Icon name="settings" size={16} />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-5 lg:px-6">
        <section className="relative mb-5 overflow-hidden rounded-[var(--r-xl)] border border-white/[0.06] shadow-[0_40px_100px_-60px_rgba(0,0,0,0.9)]">
          {gallery.cover ? (
            <div className="pointer-events-none absolute inset-0" aria-hidden="true">
              {/\.(mp4|webm|ogg|mov)(\?|#|$)/i.test(gallery.cover) ? (
                // 背景只取一帧就够：整屏模糊视频持续解码，滚动时会明显掉帧
                <video
                  src={`${gallery.cover}#t=0.1`}
                  muted
                  playsInline
                  preload="metadata"
                  className="media-protected h-full w-full scale-110 object-cover opacity-30 blur-2xl"
                />
              ) : (
                <img
                  src={gallery.cover}
                  alt=""
                  className="media-protected h-full w-full scale-110 object-cover opacity-30 blur-2xl"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#070509] via-[#070509]/75 to-[#070509]/35" />
              <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[var(--brass-line)] to-transparent" />
              {/* 幕布顶光 + 海报背后的主色光晕：取不到封面主色时退回酒红 */}
              <div className="absolute inset-x-0 top-0 h-28 bg-[radial-gradient(80%_100%_at_50%_0%,rgba(247,232,206,0.07),transparent_72%)]" />
              <div
                className="absolute -left-12 top-1/2 h-[260px] w-[260px] -translate-y-1/2 rounded-full opacity-60 blur-[80px]"
                style={{ background: `rgb(${heroAmbient ?? '161 59 74'} / 0.5)` }}
              />
            </div>
          ) : (
            <div
              className="absolute inset-0"
              aria-hidden="true"
              style={{
                background:
                  'radial-gradient(800px 320px at 15% 120%, var(--wine-veil), transparent 60%), linear-gradient(160deg, #120e17 0%, #070509 75%)'
              }}
            />
          )}

          <div className="relative flex gap-4 p-4 sm:gap-6 sm:p-6 md:p-7">
            <div className="relative aspect-[2/3] w-[74px] shrink-0 overflow-hidden rounded-[var(--r-md)] border border-white/10 bg-[var(--ink-850)] shadow-[0_20px_50px_rgba(0,0,0,0.55)] sm:w-[104px] md:w-[118px]">
              {gallery.cover ? (
                /\.(mp4|webm|ogg|mov)(\?|#|$)/i.test(gallery.cover) ? (
                  <video
                    src={`${gallery.cover}#t=0.1`}
                    muted
                    playsInline
                    preload="metadata"
                    className="thumb-protected media-protected h-full w-full object-cover"
                  />
                ) : (
                  <img
                    src={gallery.cover}
                    alt={gallery.name}
                    className="thumb-protected media-protected h-full w-full object-cover"
                  />
                )
              ) : (
                <div className="flex h-full w-full items-center justify-center text-[var(--text-4)]">
                  <Icon name="film" size={24} />
                </div>
              )}
              <span className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/10" />
            </div>

            <div className="min-w-0 flex-1">
              <p className="eyebrow">正在放映</p>
              <h1 className="headline-lg mt-2 text-balance text-[var(--text-1)]">{gallery.name}</h1>

              {gallery.description && (
                <p className="mt-2 max-w-[62ch] text-[var(--fs-md)] leading-relaxed text-[var(--text-2)]">
                  {gallery.description}
                </p>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-2 text-[var(--fs-sm)] text-[var(--text-3)]">
                <span className="chip">{gallery.mediaCount} 部影片</span>
                {onlyFavorites && (
                  <span className="chip chip-wine">{displayMedia.length} 部收藏</span>
                )}
                <span>添加于 {toDate(gallery.createdAt)?.toLocaleDateString('zh-CN')}</span>
              </div>

              {media.length > 0 && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button type="button" className="btn btn-primary h-9 px-4" onClick={playAll}>
                    <Icon name="play" size={14} />
                    播放全部
                  </button>
                  <button type="button" className="btn h-9 px-3.5" onClick={playRandom}>
                    <Icon name="sparkles" size={14} />
                    随机一部
                  </button>
                  <span className="hidden text-[var(--fs-sm)] text-[var(--text-4)] sm:inline">
                    连续放映 · 图片每 {Math.max(2, settings.slideshowInterval)} 秒切换，影片播完续映
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* 银幕下沿：一条极细的黄铜反光，替代容易被读成剪裁虚线的齿孔 */}
          <div
            className="pointer-events-none absolute inset-x-10 bottom-0 h-px opacity-70"
            aria-hidden="true"
            style={{
              backgroundImage:
                'linear-gradient(90deg, transparent, var(--brass-line) 20%, var(--brass-line) 80%, transparent)'
            }}
          />
        </section>

        {/* 幕布落下来的光池：让栅格不是凭空压在黑底上 */}
        <div
          aria-hidden="true"
          className="pointer-events-none h-8"
          style={{ background: 'radial-gradient(62% 130% at 50% 0%, rgba(236,211,174,0.06), transparent 74%)' }}
        />

        {media.length === 0 ? (
          <div className="panel mt-2">
            <EmptyState
              icon="sparkles"
              title="这张片单还空着"
              description="把影片拖进来。压缩、封面和缩略图都会在本地完成，不会离开这台设备。"
              action={
                <button type="button" className="btn btn-primary" onClick={() => inputRef.current?.click()}>
                  <Icon name="upload" size={14} />
                  选择文件
                </button>
              }
            />
          </div>
        ) : onlyFavorites && displayMedia.length === 0 ? (
          <div className="panel mt-2">
            <EmptyState
              icon="bookmark"
              title="还没有收藏的影片"
              description="在灯箱里点一下书签图标，或在缩略图上标记，喜欢的就会留在这里。"
              action={
                <button type="button" className="btn btn-ghost" onClick={() => setOnlyFavorites(false)}>
                  查看全部
                </button>
              }
            />
          </div>
        ) : view === 'grid' ? (
          <div
            ref={containerRef}
            className="flex items-start gap-2.5"
            onKeyDown={event => {
              // 焦点只在片库里横向游走：← → ↑ ↓ 换一部，Enter 进场
              if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
              const tiles = Array.from(
                (event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[data-media-tile]')
              )
              const at = tiles.indexOf(document.activeElement as HTMLButtonElement)
              if (at < 0 || tiles.length < 2) return
              event.preventDefault()
              const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1
              tiles[(at + step + tiles.length) % tiles.length]?.focus()
            }}
          >
            {columns.map((column, columnIndex) => (
              <div key={columnIndex} className="flex min-w-0 flex-1 flex-col gap-2.5">
                {column.map(item => {
                  const active = selected.has(item.id)
                  const ratio = item.width && item.height ? `${item.width} / ${item.height}` : '4 / 5'
                  return (
                    <MediaTile
                      key={item.id}
                      item={item}
                      active={active}
                      selectionMode={selectionMode}
                      ratio={ratio}
                      resumeLabel={
                        progressByMedia[item.id]
                          ? progressLabel(progressByMedia[item.id].positionSec)
                          : undefined
                      }
                      onOpen={() => openItem(item)}
                      onSelect={() => toggleSelect(item.id)}
                      onToggleFavorite={() => void toggleFavorite(item)}
                    />
                  )
                })}
              </div>
            ))}
          </div>
        ) : (
          <div ref={containerRef} className="timeline-rail space-y-10">
            {timelineGroups.map(group => (
              <section key={group[0]} className="relative">
                <span
                  className="absolute -left-[27px] top-3 h-2 w-2 rounded-full bg-[var(--wine-400)] shadow-[0_0_14px_var(--wine-glow)]"
                  aria-hidden="true"
                />
                <div className="mb-4 flex items-end gap-4">
                  <h2 className="display text-[var(--fs-display-md)] leading-none text-[var(--text-1)]">{group[0]}</h2>
                  <span className="mb-1 text-[var(--fs-sm)] text-[var(--text-4)]">{group[1].length} 部影片</span>
                  <span className="mb-2 h-px flex-1 bg-gradient-to-r from-[var(--line-2)] to-transparent" />
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
                  {group[1].map(item => (
                    <MediaTile
                      key={item.id}
                      item={item}
                      active={selected.has(item.id)}
                      selectionMode={selectionMode}
                      ratio="4 / 5"
                      resumeLabel={
                        progressByMedia[item.id]
                          ? progressLabel(progressByMedia[item.id].positionSec)
                          : undefined
                      }
                      onOpen={() => openItem(item)}
                      onSelect={() => toggleSelect(item.id)}
                      onToggleFavorite={() => void toggleFavorite(item)}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        <div ref={sentinelRef} className="h-8" />
        {loadingMore && (
          <div className="flex items-center justify-center gap-2 py-3 text-[var(--fs-sm)] text-[var(--text-4)]">
            <Spinner size={15} />
            加载更多
          </div>
        )}
        {!hasMore && displayMedia.length > 0 && (
          <>
            {/* 片尾：栅格向下沉进黑场，再打一行场记 */}
            <div
              aria-hidden="true"
              className="pointer-events-none mt-6 h-24"
              style={{
                background: 'linear-gradient(180deg, transparent, rgba(7,5,9,0.82) 58%, #070509)'
              }}
            />
            <p className="pb-1 text-center text-[var(--fs-xs)] uppercase tracking-[0.3em] text-[var(--text-4)]">
              End of reel
            </p>
          </>
        )}

        {siblings.length > 0 && (
          <section className="mt-10 border-t border-[var(--line-1)] pt-6">
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 className="display text-[var(--fs-display-xs)] text-[var(--text-1)]">别的片单</h2>
              <button
                type="button"
                className="text-[var(--fs-sm)] text-[var(--text-3)] transition-colors hover:text-[var(--text-1)]"
                onClick={() => navigate(ROUTES.gallery)}
              >
                全部片单 →
              </button>
            </div>
            <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
              {siblings.map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(galleryDetailPath(item.id))}
                  className="group w-[104px] shrink-0 text-left"
                >
                  <span className="relative block aspect-[3/4] overflow-hidden rounded-[var(--r-md)] border border-[var(--line-1)] bg-[var(--ink-850)]">
                    {item.cover ? (
                      <img
                        src={item.cover}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="thumb-protected media-protected h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-[var(--text-4)]">
                        <Icon name="film" size={18} />
                      </span>
                    )}
                  </span>
                  <span className="mt-1.5 block truncate text-[var(--fs-sm)] text-[var(--text-2)]">
                    {item.name}
                  </span>
                  <span className="block text-[var(--fs-xs)] text-[var(--text-4)]">
                    {item.mediaCount} 部影片
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </main>

      <input
        ref={inputRef}
        type="file"
        multiple
        accept={`${IMAGE_ACCEPT},${VIDEO_ACCEPT}`}
        className="hidden"
        onChange={event => {
          const files = Array.from(event.target.files || [])
          event.target.value = ''
          if (files.length) void handleFiles(files)
        }}
      />

      {dragActive && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-[rgba(4,3,6,0.78)] backdrop-blur-sm">
          <div className="rounded-[var(--r-xl)] border border-dashed border-[var(--wine-line)] bg-[rgba(12,9,16,0.92)] px-12 py-10 text-center shadow-[var(--shadow-wine)]">
            <Icon name="upload" size={28} className="mx-auto mb-3 text-[var(--rose-200)]" />
            <p className="display text-[var(--fs-display-sm)] text-[var(--text-1)]">松手，加入片单</p>
            <p className="mt-1.5 text-[var(--fs-sm)] text-[var(--text-3)]">支持图片与视频，可一次拖入多个</p>
          </div>
        </div>
      )}

      {uploading && (
        <div className="fixed bottom-5 left-1/2 z-40 w-[min(420px,calc(100vw-32px))] -translate-x-1/2 rounded-[var(--r-md)] border border-[var(--line-2)] bg-[rgba(12,9,16,0.95)] px-4 py-3 shadow-[var(--shadow-2)] backdrop-blur">
          <div className="mb-2 flex items-center justify-between text-[var(--fs-sm)] text-[var(--text-2)]">
            <span>
              正在入库 {uploading.done} / {uploading.total}
            </span>
            <span className="tabular-nums text-[var(--text-3)]">{Math.round(uploading.ratio * 100)}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-3)]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[var(--wine-500)] via-[var(--wine-400)] to-[var(--rose-200)] transition-[width] duration-200"
              style={{ width: `${Math.max(2, uploading.ratio * 100)}%` }}
            />
          </div>
        </div>
      )}

      {selectionMode && (
        <div className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-[var(--r-pill)] border border-[var(--line-2)] bg-[rgba(12,9,16,0.95)] px-3 py-2 shadow-[var(--shadow-2)] backdrop-blur">
          <span className="px-2 text-[var(--fs-md)] text-[var(--text-2)]">已选 {selected.size} 部</span>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() =>
              setSelected(previous =>
                previous.size === displayMedia.length
                  ? new Set()
                  : new Set(displayMedia.map(item => item.id))
              )
            }
          >
            {selected.size === displayMedia.length ? '取消全选' : '全选'}
          </button>
          <button type="button" className="btn btn-sm btn-danger" onClick={deleteSelected} disabled={!selected.size}>
            <Icon name="trash" size={13} />
            删除
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => {
              setSelectionMode(false)
              setSelected(new Set())
            }}
          >
            退出
          </button>
        </div>
      )}

      {lightboxIndex !== null && displayMedia.length > 0 && (
        <Lightbox
          items={displayMedia}
          index={Math.min(lightboxIndex, displayMedia.length - 1)}
          cover={gallery.cover}
          autoPlayVideo={settings.autoPlayVideo}
          autoPlayNext={settings.autoPlayNext || queueMode}
          slideshowDefault={settings.slideshow || queueMode}
          interval={settings.slideshowInterval}
          queueMode={queueMode}
          onClose={() => {
            setLightboxIndex(null)
            setQueueMode(false)
          }}
          onIndex={setLightboxIndex}
          onDelete={item => void handleDeleteFromLightbox(item)}
          onSetCover={item => void setCover(item)}
          onToggleFavorite={item => void toggleFavorite(item)}
          ambientGlow={settings.ambientGlow}
          progressByMedia={progressByMedia}
          onProgress={reportProgress}
        />
      )}

      {ritual && (
        <OpeningRitual
          cinemaName={settings.cinemaName}
          galleryName={ritual.name}
          count={ritual.count}
          onDone={() => setRitual(null)}
        />
      )}
    </div>
  )
}
