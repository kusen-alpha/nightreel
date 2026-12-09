import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../services/api'
import type { ProgressHistoryItem } from '../types'
import { EmptyState, Icon, Spinner, useConfirm, useToast } from '../ui'
import { galleryDetailPath, ROUTES } from '../config/routes'
import { formatDateTime, formatDuration } from '../utils/format'

/**
 * 观看记录：默认整页糊着（客厅里也不怕被看到），
 * 点「显示记录」才清晰，清空需要二次确认。
 */
export default function History() {
  const navigate = useNavigate()
  const toast = useToast()
  const confirm = useConfirm()

  const [items, setItems] = useState<ProgressHistoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [revealed, setRevealed] = useState(false)
  const [clearing, setClearing] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setItems(await api.progress.history())
    } catch (error) {
      toast(error instanceof Error ? error.message : '加载观看记录失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    void load()
  }, [load])

  const total = useMemo(() => items.length, [items])

  const clearAll = async () => {
    const ok = await confirm({
      title: '清空观看记录',
      message: '所有「接着看」的进度都会被抹掉，影片本身不受影响。',
      tone: 'danger',
      confirmText: '清空'
    })
    if (!ok) return

    setClearing(true)
    try {
      await api.progress.clearAll()
      setItems([])
      toast('观看记录已清空')
    } catch (error) {
      toast(error instanceof Error ? error.message : '清空失败', 'error')
    } finally {
      setClearing(false)
    }
  }

  const removeOne = async (item: ProgressHistoryItem) => {
    try {
      await api.progress.clear(item.mediaId)
      setItems(previous => previous.filter(entry => entry.mediaId !== item.mediaId))
    } catch (error) {
      toast(error instanceof Error ? error.message : '清除失败', 'error')
    }
  }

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
            <h1 className="truncate text-[var(--fs-md)] text-[var(--text-3)]">记录</h1>
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              className={`icon-btn ${revealed ? 'is-active' : ''}`}
              onClick={() => setRevealed(value => !value)}
              title={revealed ? '遮住记录' : '显示记录'}
              aria-label={revealed ? '遮住记录' : '显示记录'}
            >
              <Icon name={revealed ? 'eye' : 'eye-off'} size={16} />
            </button>
            <button
              type="button"
              className="icon-btn hidden hover:text-[var(--danger-400)] sm:inline-flex"
              onClick={clearAll}
              disabled={!total || clearing}
              title="清空记录"
              aria-label="清空记录"
            >
              <Icon name="trash" size={16} />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-6 pb-28 lg:px-6 md:pb-6">
        <div className="mb-5">
          <h2 className="headline-lg text-[var(--text-1)]">接着看</h2>
          <p className="mt-2 text-[var(--fs-sm)] text-[var(--text-3)]">
            {total ? `上次没看完的 ${total} 部影片，点开就从断点继续。` : '看过一半的影片会出现在这里。'}
          </p>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-16">
            <Spinner />
          </div>
        ) : total === 0 ? (
          <div className="panel">
            <EmptyState
              icon="clock"
              title="还没有没看完的影片"
              description="在灯箱里看到一半离开，下次回来会直接从断点续上。"
              action={
                <button type="button" className="btn btn-ghost" onClick={() => navigate(ROUTES.gallery)}>
                  去片单看看
                </button>
              }
            />
          </div>
        ) : (
          <div className={`panel overflow-hidden ${revealed ? '' : 'record-blurred'}`}>
            <ul>
              {items.map(item => {
                const percent = item.durationSec
                  ? Math.min(100, Math.round((item.positionSec / item.durationSec) * 100))
                  : 0
                return (
                  <li key={item.mediaId} className="border-b border-[var(--line-1)] last:border-b-0">
                    <div className="flex items-center gap-3 px-4 py-3">
                      <button
                        type="button"
                        onClick={() => navigate(galleryDetailPath(item.galleryId || '', item.mediaId))}
                        disabled={!item.galleryId}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <span className="relative block h-[54px] w-[72px] shrink-0 overflow-hidden rounded-[var(--r-sm)] border border-[var(--line-1)] bg-[var(--ink-850)]">
                          {item.thumbnail ? (
                            <img
                              src={item.thumbnail}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className="thumb-protected media-protected h-full w-full object-cover"
                            />
                          ) : (
                            <span className="flex h-full w-full items-center justify-center text-[var(--text-4)]">
                              <Icon name={item.type === 'video' ? 'video' : 'image'} size={16} />
                            </span>
                          )}
                          <span className="absolute inset-x-0 bottom-0 h-0.5 bg-black/50">
                            <span
                              className="block h-full bg-[var(--wine-400)]"
                              style={{ width: `${percent}%` }}
                            />
                          </span>
                        </span>

                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[var(--fs-md)] text-[var(--text-1)]">
                            {item.name}
                          </span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[var(--fs-sm)] text-[var(--text-3)]">
                            {item.galleryName && <span>{item.galleryName}</span>}
                            <span className="tabular-nums">
                              {formatDuration(item.positionSec)} / {formatDuration(item.durationSec)}
                            </span>
                          </span>
                          <span className="mt-0.5 block text-[var(--fs-xs)] text-[var(--text-4)]">
                            上次看到 {formatDateTime(item.updatedAt)}
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        className="btn btn-primary h-8 shrink-0 px-3 text-[var(--fs-sm)]"
                        onClick={() => navigate(galleryDetailPath(item.galleryId || '', item.mediaId))}
                        disabled={!item.galleryId}
                      >
                        接着看
                      </button>
                      <button
                        type="button"
                        className="icon-btn h-8 w-8 shrink-0 hover:text-[var(--danger-400)]"
                        onClick={() => void removeOne(item)}
                        title="从记录里移除"
                        aria-label="从记录里移除"
                      >
                        <Icon name="close" size={14} />
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </main>
    </div>
  )
}
