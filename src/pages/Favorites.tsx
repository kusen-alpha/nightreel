import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../services/api'
import { useAppStore } from '../store/appStore'
import type { Media } from '../types'
import { EmptyState, Icon, LazyVideo, MobileTabBar, Skeleton, useToast } from '../ui'
import { useMasonryColumns } from '../hooks/useMasonryColumns'
import { formatDuration } from '../utils/format'
import { ROUTES, galleryDetailPath } from '../config/routes'

const FILTERS: { key: 'all' | 'video' | 'image'; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'video', label: '视频' },
  { key: 'image', label: '图片' }
]

export default function Favorites() {
  const navigate = useNavigate()
  const toast = useToast()
  const privacyOn = useAppStore(state => state.privacyOn)
  const togglePrivacy = useAppStore(state => state.togglePrivacy)

  const [items, setItems] = useState<Media[]>([])
  const [loading, setLoading] = useState(true)
  const [preview, setPreview] = useState<Media | null>(null)
  const [filter, setFilter] = useState<'all' | 'video' | 'image'>('all')

  const filtered = useMemo(
    () => (filter === 'all' ? items : items.filter(item => item.type === filter)),
    [items, filter]
  )

  const counts = useMemo(
    () => ({
      all: items.length,
      video: items.filter(item => item.type === 'video').length,
      image: items.filter(item => item.type === 'image').length
    }),
    [items]
  )

  const { containerRef, columns } = useMasonryColumns(filtered, { maxCols: 5, minItemWidth: 220, gap: 10 })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setItems(await api.media.favorites())
    } catch (error) {
      toast(error instanceof Error ? error.message : '加载收藏失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!preview) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [preview])

  const remove = async (item: Media) => {
    setItems(previous => previous.filter(entry => entry.id !== item.id))
    try {
      await api.media.update(item.id, { favorite: false })
      toast('已从收藏移除')
    } catch (error) {
      setItems(previous => [item, ...previous])
      toast(error instanceof Error ? error.message : '移除失败', 'error')
    }
  }

  const open = (item: Media) => {
    if (item.galleryId) {
      navigate(galleryDetailPath(item.galleryId, item.id))
    } else {
      setPreview(item)
    }
  }

  const total = useMemo(() => items.length, [items])

  return (
    <div className="app-bg min-h-screen page-enter">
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
            <h1 className="display truncate text-[16px] text-[var(--text-1)]">我的收藏</h1>
            <p className="text-[11px] text-[var(--text-4)]">{total} 部影片 · 来自所有片单</p>
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              className={`icon-btn ${privacyOn ? 'is-active' : ''}`}
              onClick={togglePrivacy}
              title="隐私遮挡"
              aria-label="切换隐私遮挡"
            >
              <Icon name={privacyOn ? 'eye-off' : 'eye'} size={16} />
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

      <main className="mx-auto max-w-[1440px] px-4 py-6 pb-28 lg:px-6 md:pb-6">
        <div className="mb-5">
          <p className="eyebrow mb-1.5">Saved Films</p>
          <h2 className="headline-lg text-[var(--text-1)]">收藏的影片</h2>
          <p className="mt-2 text-[12px] text-[var(--text-3)]">
            点开任意一部会回到它所在的片单，并直接从这一部开始放映。
          </p>

          {!loading && items.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-1.5">
              {FILTERS.map(option => {
                const active = filter === option.key
                return (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => setFilter(option.key)}
                    className={`flex h-7 items-center gap-1.5 rounded-full border px-3 text-[11.5px] transition-colors ${
                      active
                        ? 'border-[var(--wine-line)] bg-[var(--wine-soft)] text-[var(--rose-200)]'
                        : 'border-[var(--line-1)] text-[var(--text-3)] hover:border-[var(--line-2)] hover:text-[var(--text-1)]'
                    }`}
                    aria-pressed={active}
                  >
                    {option.label}
                    <span className={`text-[10px] tabular-nums ${active ? 'text-[var(--rose-200)]/70' : 'text-[var(--text-4)]'}`}>
                      {counts[option.key]}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {loading ? (
          <div className="flex items-start gap-2.5">
            {Array.from({ length: 4 }).map((_, column) => (
              <div key={column} className="flex flex-1 flex-col gap-2.5">
                {Array.from({ length: 3 }).map((__, row) => (
                  <Skeleton
                    key={row}
                    className="w-full"
                    style={{ aspectRatio: `${1 + ((column + row) % 3) * 0.3}` } as React.CSSProperties}
                  />
                ))}
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="panel">
            <EmptyState
              icon="bookmark"
              title="还没有收藏的影片"
              description="在灯箱里点一下书签图标，喜欢的影片就会出现在这里。"
              action={
                <button type="button" className="btn btn-primary" onClick={() => navigate(ROUTES.gallery)}>
                  去片单看看
                </button>
              }
            />
          </div>
        ) : filtered.length === 0 ? (
          <div className="panel">
            <EmptyState
              icon="search"
              title="这一类还没有收藏"
              description={`收藏里暂时没有${filter === 'video' ? '视频' : '图片'}，换个类型看看。`}
              action={
                <button type="button" className="btn btn-ghost" onClick={() => setFilter('all')}>
                  查看全部
                </button>
              }
            />
          </div>
        ) : (
          <div ref={containerRef} className="flex items-start gap-2.5">
            {columns.map((column, columnIndex) => (
              <div key={columnIndex} className="flex min-w-0 flex-1 flex-col gap-2.5">
                {column.map((item, rowIndex) => {
                  const ratio = item.width && item.height ? `${item.width} / ${item.height}` : '4 / 5'
                  const hasImage = Boolean(item.thumbnail) || item.type === 'image'
                  return (
                    <div
                      key={item.id}
                      className="group stagger relative overflow-hidden rounded-[var(--r-md)] border border-[var(--line-1)] bg-[var(--ink-850)] transition-colors hover:border-[rgba(161,59,74,0.5)]"
                      style={{
                        aspectRatio: ratio,
                        animationDelay: `${Math.min(columnIndex * 3 + rowIndex, 10) * 40}ms`
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => open(item)}
                        className="block h-full w-full text-left"
                        aria-label={item.caption || item.name}
                      >
                        {hasImage ? (
                          <img
                            src={item.thumbnail || item.url}
                            alt={item.name}
                            loading="lazy"
                            decoding="async"
                            className="thumb-protected media-protected h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
                          />
                        ) : (
                          <LazyVideo
                            src={`${item.url}#t=0.1`}
                            muted
                            playsInline
                            preload="metadata"
                            rootMargin="400px"
                            className="thumb-protected media-protected h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
                          />
                        )}

                        <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-70 transition-opacity group-hover:opacity-100" />

                        {item.type === 'video' && (
                          <>
                            <span className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white/90 backdrop-blur-sm">
                              <Icon name="play" size={14} />
                            </span>
                            {item.duration ? (
                              <span className="absolute bottom-1.5 right-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] tabular-nums text-white/85">
                                {formatDuration(item.duration)}
                              </span>
                            ) : null}
                          </>
                        )}

                        <div className="pointer-events-none absolute inset-x-0 bottom-0 px-2.5 pb-2.5">
                          {item.caption ? (
                            <p className="line-clamp-2 text-[11.5px] leading-snug text-white/85">{item.caption}</p>
                          ) : (
                            <p className="line-clamp-1 text-[11.5px] text-white/70">{item.name}</p>
                          )}
                          <p className="mt-1 flex items-center gap-1 text-[10px] text-white/45">
                            <Icon name="film" size={10} />
                            {item.galleryName || '未归档'}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={event => {
                          event.stopPropagation()
                          void remove(item)
                        }}
                        className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full border border-[var(--wine-line)] bg-[rgba(125,39,53,0.55)] text-[var(--rose-200)] backdrop-blur transition-colors hover:text-white"
                        title="取消收藏"
                        aria-label="取消收藏"
                      >
                        <Icon name="bookmark" size={13} filled />
                      </button>
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        )}

        {!loading && filtered.length > 0 && (
          <p className="py-6 text-center text-[10.5px] uppercase tracking-[0.3em] text-[var(--text-4)]">
            End of reel
          </p>
        )}
      </main>

      <MobileTabBar active="favorites" />

      {preview && (
        <div
          className="fixed inset-0 z-[70] flex flex-col bg-[rgba(4,3,6,0.96)] fade-in"
          role="dialog"
          aria-modal="true"
          onClick={() => setPreview(null)}
        >
          <div className="flex items-center justify-between px-4 py-3">
            <span className="chip chip-wine">未归档</span>
            <button
              type="button"
              className="icon-btn text-white/70"
              onClick={() => setPreview(null)}
              aria-label="关闭"
            >
              <Icon name="close" size={18} />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center px-4 pb-6" onClick={event => event.stopPropagation()}>
            {preview.type === 'video' ? (
              <video
                src={preview.url}
                poster={preview.thumbnail || undefined}
                controls
                autoPlay
                playsInline
                className="lightbox-media max-h-full max-w-full rounded-[var(--r-sm)] bg-black"
              />
            ) : (
              <img
                src={preview.url}
                alt={preview.name}
                className="lightbox-media max-h-full max-w-full select-none object-contain"
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}
