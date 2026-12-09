import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../services/api'
import { DEFAULT_SETTINGS, useAppStore } from '../store/appStore'
import type { Category, GalleryListItem, GallerySort, Media } from '../types'
import { EmptyState, Icon, LazyVideo, MobileTabBar, Modal, Skeleton, Spinner, useConfirm, useToast } from '../ui'
import { formatDuration } from '../utils/format'
import { ROUTES, galleryDetailPath } from '../config/routes'

const SORT_OPTIONS: { value: GallerySort; label: string }[] = [
  { value: 'created_desc', label: '最近添加' },
  { value: 'created_asc', label: '最早添加' },
  { value: 'name_asc', label: '名称 A → Z' },
  { value: 'name_desc', label: '名称 Z → A' }
]

const GRID_CLASS: Record<number, string> = {
  3: 'grid-cols-2 md:grid-cols-3',
  4: 'grid-cols-2 md:grid-cols-3 xl:grid-cols-4',
  5: 'grid-cols-2 md:grid-cols-4 xl:grid-cols-5'
}

function sortGalleries(list: GalleryListItem[], sort: GallerySort): GalleryListItem[] {
  const copy = [...list]
  switch (sort) {
    case 'created_asc':
      return copy.sort((a, b) => a.createdAt - b.createdAt)
    case 'name_asc':
      return copy.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
    case 'name_desc':
      return copy.sort((a, b) => b.name.localeCompare(a.name, 'zh-Hans-CN'))
    default:
      return copy.sort((a, b) => b.createdAt - a.createdAt)
  }
}

/* -------------------------------------------------------------------------- */
/* 两级分类选择器                                                              */
/* -------------------------------------------------------------------------- */

interface CategoryPickerProps {
  categories: Category[]
  value: string | null
  onChange: (value: string | null) => void
}

function CategoryPicker({ categories, value, onChange }: CategoryPickerProps) {
  const byId = useMemo(() => new Map(categories.map(item => [item.id, item])), [categories])

  // value 只保存二级分类，一级选择留在组件内部，避免表单里出现「只绑一级」的中间态
  const parentOfValue = useMemo(() => {
    const node = value ? byId.get(value) : undefined
    return node?.parentId ?? null
  }, [value, byId])

  const [rootId, setRootId] = useState<string | null>(parentOfValue)

  useEffect(() => {
    setRootId(parentOfValue)
  }, [parentOfValue])

  const roots = categories.filter(item => !item.parentId)
  const children = rootId ? categories.filter(item => item.parentId === rootId) : []

  return (
    <div className="grid grid-cols-2 gap-2">
      <select
        className="select cursor-pointer"
        value={rootId ?? ''}
        onChange={event => {
          setRootId(event.target.value || null)
          onChange(null)
        }}
        aria-label="一级分类"
      >
        <option value="">请选择一级分类</option>
        {roots.map(option => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
      <select
        className="select cursor-pointer"
        value={value ?? ''}
        disabled={!rootId}
        onChange={event => onChange(event.target.value || null)}
        aria-label="二级分类"
      >
        <option value="">{rootId ? '请选择二级分类' : '先选一级分类'}</option>
        {children.map(option => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* 拼贴封面                                                                    */
/* -------------------------------------------------------------------------- */

function isVideoUrl(url: string) {
  return /\.(mp4|webm|ogg|mov)(\?|#|$)/i.test(url)
}

function CoverCell({ src, alt }: { src: string; alt: string }) {
  const [broken, setBroken] = useState(false)
  if (!src || broken) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[var(--ink-850)] text-[var(--text-4)]">
        <Icon name="image" size={18} />
      </div>
    )
  }
  if (isVideoUrl(src)) {
    return (
      <LazyVideo
        src={`${src}#t=0.1`}
        muted
        playsInline
        preload="metadata"
        onError={() => setBroken(true)}
        className="thumb-protected media-protected h-full w-full object-cover"
      />
    )
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setBroken(true)}
      className="thumb-protected media-protected h-full w-full object-cover"
    />
  )
}

function CoverCollage({ covers, name }: { covers: string[]; name: string }) {
  if (!covers.length) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[var(--ink-850)] text-[var(--text-4)]">
        <Icon name="image" size={26} />
      </div>
    )
  }

  if (covers.length === 1) {
    return (
      <div className="h-full w-full transition-transform duration-700 group-hover:scale-[1.05]">
        <CoverCell src={covers[0]} alt={name} />
      </div>
    )
  }

  if (covers.length < 4) {
    return (
      <div className="grid h-full w-full grid-cols-2 gap-[2px] transition-transform duration-700 group-hover:scale-[1.05]">
        {covers.slice(0, 2).map((src, index) => (
          <CoverCell key={index} src={src} alt={`${name} ${index + 1}`} />
        ))}
      </div>
    )
  }

  return (
    <div className="grid h-full w-full grid-cols-2 grid-rows-2 gap-[2px] transition-transform duration-700 group-hover:scale-[1.05]">
      {covers.slice(0, 4).map((src, index) => (
        <CoverCell key={index} src={src} alt={`${name} ${index + 1}`} />
      ))}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* 片单卡片                                                                    */
/* -------------------------------------------------------------------------- */

interface GalleryCardProps {
  gallery: GalleryListItem
  index: number
  onOpen: () => void
  onEdit: () => void
  onDelete: () => void
}

function GalleryCard({ gallery, index, onOpen, onEdit, onDelete }: GalleryCardProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const previewTimer = useRef<number | null>(null)

  const covers = gallery.covers?.length
    ? gallery.covers
    : gallery.cover
      ? [gallery.cover]
      : []
  const preview = gallery.previewVideo || null

  const clearPreviewTimer = () => {
    if (previewTimer.current === null) return
    window.clearTimeout(previewTimer.current)
    previewTimer.current = null
  }

  // 悬停 220ms 再开始解码：鼠标扫过整排卡片时不会同时拉起一堆视频
  const startPreview = () => {
    const node = videoRef.current
    if (!node || previewTimer.current !== null) return
    previewTimer.current = window.setTimeout(() => {
      previewTimer.current = null
      node.currentTime = 0
      void node.play().catch(() => {})
    }, 220)
  }

  const stopPreview = () => {
    clearPreviewTimer()
    const node = videoRef.current
    if (!node) return
    node.pause()
    node.currentTime = 0
  }

  useEffect(() => clearPreviewTimer, [])

  return (
    <article
      className="group stagger relative overflow-hidden rounded-[var(--r-lg)] border border-[var(--line-1)] bg-[var(--ink-850)] card-lift"
      style={{ animationDelay: `${Math.min(index, 11) * 42}ms` }}
      onMouseEnter={startPreview}
      onMouseLeave={stopPreview}
    >
      <button type="button" onClick={onOpen} className="block w-full text-left" aria-label={`打开 ${gallery.name}`}>
        <div className="relative aspect-[3/4] w-full overflow-hidden">
          <CoverCollage covers={covers} name={gallery.name} />

          {preview && (
            <video
              ref={videoRef}
              src={preview}
              muted
              loop
              playsInline
              preload="none"
              poster={covers[0] || undefined}
              className="thumb-protected media-protected pointer-events-none absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-500 group-hover:opacity-100"
            />
          )}

          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#050407] via-[#050407]/25 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/45 to-transparent" />
          <span className="pointer-events-none absolute inset-2 rounded-[10px] border border-white/0 transition-colors duration-500 group-hover:border-white/[0.13]" />

          <div className="pointer-events-none absolute inset-x-0 bottom-0 px-4 pb-4 pt-16">
            <h3 className="display line-clamp-1 text-[var(--fs-display-sm)] text-[var(--on-media-1)] drop-shadow-[0_2px_12px_rgba(0,0,0,0.55)]">
              {gallery.name}
            </h3>
            <div className="mt-1.5 flex items-center gap-2 pr-16 text-[var(--fs-sm)] text-[var(--on-media-2)]">
              <span className="tabular-nums">{gallery.mediaCount} 部影片</span>
              {gallery.description && (
                <>
                  <span className="h-2.5 w-px bg-white/20" />
                  <span className="line-clamp-1 opacity-0 transition-opacity duration-300 group-hover:opacity-100">
                    {gallery.description}
                  </span>
                </>
              )}
            </div>
          </div>

          <span className="pointer-events-none absolute bottom-4 right-4 flex translate-x-1 items-center gap-1 text-[var(--fs-sm)] text-[var(--on-media-2)] opacity-0 transition-all duration-300 group-hover:translate-x-0 group-hover:opacity-100">
            放映
            <Icon name="arrow-right" size={13} />
          </span>
        </div>
      </button>

      {/* 桌面端：悬停出现 */}
      <div className="absolute right-2.5 top-2.5 hidden gap-1 opacity-0 transition-opacity duration-200 group-hover:opacity-100 focus-within:opacity-100 md:flex">
        <button
          type="button"
          className="icon-btn h-7 w-7 border border-white/10 bg-black/45 backdrop-blur"
          onClick={onEdit}
          aria-label="编辑片单"
          title="编辑"
        >
          <Icon name="edit" size={13} />
        </button>
        <button
          type="button"
          className="icon-btn h-7 w-7 border border-white/10 bg-black/45 backdrop-blur hover:text-[var(--danger-400)]"
          onClick={onDelete}
          aria-label="删除片单"
          title="删除"
        >
          <Icon name="trash" size={13} />
        </button>
      </div>

      {/* 移动端：常驻更多菜单 */}
      <div className="absolute right-2.5 top-2.5 md:hidden">
        <button
          type="button"
          className="icon-btn h-8 w-8 border border-white/10 bg-black/45 backdrop-blur"
          onClick={event => {
            event.stopPropagation()
            setMenuOpen(value => !value)
          }}
          aria-label="更多操作"
        >
          <Icon name="more" size={15} />
        </button>
        {menuOpen && (
          <div className="absolute right-0 top-9 w-28 overflow-hidden rounded-[var(--r-sm)] border border-[var(--line-2)] bg-[var(--ink-900)] shadow-[var(--shadow-2)]">
            <button
              type="button"
              className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-[var(--fs-md)] text-[var(--text-2)] active:bg-white/5"
              onClick={() => {
                setMenuOpen(false)
                onEdit()
              }}
            >
              <Icon name="edit" size={13} />
              编辑
            </button>
            <button
              type="button"
              className="flex w-full items-center gap-2 border-t border-[var(--line-1)] px-3 py-2.5 text-left text-[var(--fs-md)] text-[var(--danger-400)] active:bg-white/5"
              onClick={() => {
                setMenuOpen(false)
                onDelete()
              }}
            >
              <Icon name="trash" size={13} />
              删除
            </button>
          </div>
        )}
      </div>
    </article>
  )
}

/* -------------------------------------------------------------------------- */
/* 正在放映                                                                    */
/* -------------------------------------------------------------------------- */

interface TonightRailProps {
  items: GalleryListItem[]
  tagline: string
  totalGalleries: number
  totalMedia: number
  onPick: (id: string) => void
  /** 把第 index 张换成另一张片单 */
  onSwap: (index: number) => void
  onShuffle: () => void
  onCreate: () => void
}

/**
 * 今晚放映：不再用一整块空 hero 占住首屏，
 * 改成一条横向胶片，一次摆五部，每张都能单独「换一部」。
 */
function TonightRail({ items, tagline, totalGalleries, totalMedia, onPick, onSwap, onShuffle, onCreate }: TonightRailProps) {
  return (
    <section className="relative mt-5">
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--wine-400)] opacity-70" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[var(--wine-300)]" />
            </span>
            <p className="eyebrow">今晚放映 · Now Showing</p>
          </div>
          <p className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[var(--fs-md)] text-[var(--text-2)]">
            <span className="text-[var(--rose-200)]">{tagline}</span>
            <span className="h-3 w-px bg-white/15" />
            <span>{totalGalleries} 张片单</span>
            <span className="h-3 w-px bg-white/15" />
            <span className="tabular-nums">{totalMedia} 部影片</span>
          </p>
        </div>

        <div className="ml-auto flex items-center gap-2">
          {items.length > 0 ? (
            <button type="button" className="btn h-9 px-3 text-[var(--fs-sm)]" onClick={onShuffle}>
              <Icon name="sparkles" size={13} />
              随便看一部
            </button>
          ) : (
            <button type="button" className="btn btn-primary h-9 px-4" onClick={onCreate}>
              <Icon name="plus" size={14} />
              创建第一张片单
            </button>
          )}
        </div>
      </div>

      <div className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
        {items.map((item, index) => (
          <div key={item.id} className="group relative w-[128px] shrink-0 sm:w-[148px]">
            <button
              type="button"
              onClick={() => onPick(item.id)}
              className="block w-full text-left"
              aria-label={`放映 ${item.name}`}
            >
              <span className="relative block aspect-[3/4] overflow-hidden rounded-[var(--r-md)] border border-[var(--line-1)] bg-[var(--ink-850)] shadow-[0_24px_60px_-36px_rgba(0,0,0,0.95)]">
                {item.cover ? (
                  <img
                    src={item.cover}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="thumb-protected media-protected h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.05]"
                  />
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-[var(--text-4)]">
                    <Icon name="film" size={20} />
                  </span>
                )}
                <span className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 to-transparent" />
                <span className="pointer-events-none absolute inset-x-2 bottom-2">
                  <span className="block truncate text-[var(--fs-sm)] text-[var(--on-media-1)]">{item.name}</span>
                  <span className="block text-[var(--fs-xs)] text-[var(--on-media-2)]">
                    {item.mediaCount} 部影片
                  </span>
                </span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSwap(index)}
              className="absolute right-1.5 top-1.5 rounded-full border border-white/15 bg-black/50 px-2 py-1 text-[var(--fs-xs)] text-[var(--on-media-2)] opacity-100 backdrop-blur-sm transition-all hover:text-[var(--on-media-1)] md:opacity-0 md:group-hover:opacity-100"
              title="换一部"
              aria-label={`换掉 ${item.name}`}
            >
              换一部
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* 未归档影片                                                                  */
/* -------------------------------------------------------------------------- */

interface UncategorizedModalProps {
  open: boolean
  onClose: () => void
  onChanged: () => void
}

function UncategorizedModal({ open, onClose, onChanged }: UncategorizedModalProps) {
  const toast = useToast()
  const confirm = useConfirm()
  const [items, setItems] = useState<Media[]>([])
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setSelected(new Set())
    api.media
      .uncategorized()
      .then(list => {
        if (!cancelled) setItems(list)
      })
      .catch(error => {
        if (!cancelled) toast(error instanceof Error ? error.message : '加载失败', 'error')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, toast])

  const toggle = (id: string) => {
    setSelected(previous => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const removeSelected = async () => {
    if (!selected.size || busy) return
    const ok = await confirm({
      title: '删除所选影片',
      message: `将永久删除 ${selected.size} 部影片，无法恢复。`,
      tone: 'danger',
      confirmText: '删除'
    })
    if (!ok) return

    setBusy(true)
    const ids = [...selected]
    const succeeded = new Set<string>()
    let failed = 0
    for (const id of ids) {
      try {
        await api.media.remove(id)
        succeeded.add(id)
      } catch {
        failed += 1
      }
    }
    setItems(previous => previous.filter(item => succeeded.has(item.id)))
    // 删除失败的保留选中，方便用户直接重试
    setSelected(new Set(ids.filter(id => !succeeded.has(id))))
    setBusy(false)
    onChanged()
    toast(
      failed ? `已移除 ${succeeded.size} 部，${failed} 部失败` : `已移除 ${succeeded.size} 部影片`,
      failed ? 'error' : 'success'
    )
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="未归档影片"
      description="删除片单时选择「保留文件」，影片会归到这里"
      size="lg"
      footer={
        <>
          <button
            type="button"
            className="btn btn-ghost mr-auto btn-sm"
            onClick={() =>
              setSelected(previous =>
                previous.size === items.length ? new Set() : new Set(items.map(item => item.id))
              )
            }
            disabled={!items.length}
          >
            {selected.size === items.length && items.length ? '取消全选' : '全选'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            关闭
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={removeSelected}
            disabled={!selected.size || busy}
          >
            {busy ? <Spinner size={14} /> : <Icon name="trash" size={14} />}
            删除所选{selected.size ? `（${selected.size}）` : ''}
          </button>
        </>
      }
    >
      {loading ? (
        <div className="flex items-center justify-center py-14">
          <Spinner />
        </div>
      ) : items.length ? (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
          {items.map(item => {
            const active = selected.has(item.id)
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => toggle(item.id)}
                className={`group relative aspect-square overflow-hidden rounded-[var(--r-sm)] border transition-colors ${
                  active ? 'border-[var(--wine-400)]' : 'border-[var(--line-1)] hover:border-[var(--line-3)]'
                }`}
              >
                {item.thumbnail ? (
                  <img
                    src={item.thumbnail}
                    alt={item.name}
                    loading="lazy"
                    decoding="async"
                    className="thumb-protected media-protected h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-[var(--ink-850)] text-[var(--text-4)]">
                    <Icon name={item.type === 'video' ? 'video' : 'image'} size={18} />
                  </div>
                )}
                {item.type === 'video' && (
                  <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[var(--fs-xs)] text-[var(--on-media-1)]">
                    {formatDuration(item.duration) || '视频'}
                  </span>
                )}
                <span
                  className={`absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full border text-[var(--fs-xs)] ${
                    active
                      ? 'border-[var(--rose-200)] bg-[var(--wine-400)] text-white'
                      : 'border-white/40 bg-black/40 text-transparent'
                  }`}
                >
                  <Icon name="check" size={10} />
                </span>
              </button>
            )
          })}
        </div>
      ) : (
        <EmptyState icon="sparkles" title="这里很干净" description="所有影片都已经归档到片单里" />
      )}
    </Modal>
  )
}

/* -------------------------------------------------------------------------- */
/* 列表页                                                                      */
/* -------------------------------------------------------------------------- */

export default function GalleryList() {
  const navigate = useNavigate()
  const toast = useToast()
  const confirm = useConfirm()
  const logout = useAppStore(state => state.logout)
  const privacyOn = useAppStore(state => state.privacyOn)
  const togglePrivacy = useAppStore(state => state.togglePrivacy)
  const settings = useAppStore(state => state.settings)

  const [categories, setCategories] = useState<Category[]>([])
  const [galleries, setGalleries] = useState<GalleryListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<GallerySort>('created_desc')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [uncategorizedCount, setUncategorizedCount] = useState(0)
  const [navOpen, setNavOpen] = useState(false)

  const [galleryForm, setGalleryForm] = useState<{
    mode: 'create' | 'edit'
    id: string | null
    name: string
    description: string
    categoryId: string | null
    saving: boolean
  } | null>(null)

  const [categoryForm, setCategoryForm] = useState<{
    mode: 'create' | 'rename'
    id: string | null
    parentId: string | null
    name: string
    saving: boolean
  } | null>(null)

  const [deleteTarget, setDeleteTarget] = useState<GalleryListItem | null>(null)
  const [deleteFiles, setDeleteFiles] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [uncategorizedOpen, setUncategorizedOpen] = useState(false)

  const initialExpandDone = useRef(false)

  const childrenMap = useMemo(() => {
    const map = new Map<string, Category[]>()
    categories.forEach(category => {
      const key = category.parentId || '__root__'
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(category)
    })
    return map
  }, [categories])

  const countMap = useMemo(() => {
    const direct = new Map<string, number>()
    galleries.forEach(gallery => {
      if (!gallery.categoryId) return
      direct.set(gallery.categoryId, (direct.get(gallery.categoryId) || 0) + 1)
    })

    const totals = new Map<string, number>()
    const walk = (id: string): number => {
      const cached = totals.get(id)
      if (cached !== undefined) return cached
      const total =
        (direct.get(id) || 0) +
        (childrenMap.get(id) || []).reduce((sum, child) => sum + walk(child.id), 0)
      totals.set(id, total)
      return total
    }
    categories.forEach(category => walk(category.id))
    return totals
  }, [galleries, categories, childrenMap])

  const visibleGalleries = useMemo(() => {
    const keyword = search.trim().toLowerCase()
    let list = galleries

    if (selectedCategory) {
      const ids = new Set<string>()
      const stack = [selectedCategory]
      while (stack.length) {
        const current = stack.pop()!
        if (ids.has(current)) continue
        ids.add(current)
        ;(childrenMap.get(current) || []).forEach(child => stack.push(child.id))
      }
      list = list.filter(gallery => gallery.categoryId && ids.has(gallery.categoryId))
    }

    if (keyword) {
      list = list.filter(
        gallery =>
          gallery.name.toLowerCase().includes(keyword) ||
          gallery.description.toLowerCase().includes(keyword)
      )
    }

    return sortGalleries(list, sort)
  }, [galleries, selectedCategory, search, sort, childrenMap])

  const selectedCategoryName = selectedCategory
    ? categories.find(category => category.id === selectedCategory)?.name || '全部片单'
    : '全部片单'

  const tonightPool = useMemo(
    () => galleries.filter(gallery => gallery.mediaCount > 0 && (gallery.cover || gallery.covers?.length)),
    [galleries]
  )
  const [tonightIds, setTonightIds] = useState<string[]>([])

  // 用当天日期做种子排出今晚的五张：同一晚稳定，隔天自动换场
  useEffect(() => {
    if (!tonightPool.length) {
      setTonightIds([])
      return
    }
    const today = new Date()
    const seed = today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate()
    const rotation = seed % tonightPool.length
    const ordered = [...tonightPool.slice(rotation), ...tonightPool.slice(0, rotation)]

    setTonightIds(previous => {
      const kept = previous.filter(id => tonightPool.some(gallery => gallery.id === id)).slice(0, 5)
      for (const gallery of ordered) {
        if (kept.length >= 5) break
        if (!kept.includes(gallery.id)) kept.push(gallery.id)
      }
      return kept
    })
  }, [tonightPool])

  const tonightItems = useMemo(
    () =>
      tonightIds
        .map(id => galleries.find(gallery => gallery.id === id))
        .filter((item): item is GalleryListItem => Boolean(item)),
    [tonightIds, galleries]
  )

  /** 单独换掉这一格：从没上场的片单里随机取一张 */
  const swapTonight = (index: number) => {
    const candidates = tonightPool.filter(gallery => !tonightIds.includes(gallery.id))
    if (!candidates.length) return
    const pick = candidates[Math.floor(Math.random() * candidates.length)]
    setTonightIds(previous => previous.map((id, at) => (at === index ? pick.id : id)))
  }

  const totalMedia = useMemo(
    () => galleries.reduce((sum, gallery) => sum + gallery.mediaCount, 0),
    [galleries]
  )

  const fetchGalleries = useCallback(async () => {
    try {
      const list = await api.galleries.list({})
      setGalleries(list)
    } catch (error) {
      toast(error instanceof Error ? error.message : '加载片单失败', 'error')
    }
  }, [toast])

  const fetchCategories = useCallback(async () => {
    try {
      const list = await api.categories.list()
      setCategories(list)
      if (!initialExpandDone.current && list.length) {
        initialExpandDone.current = true
        setExpanded(new Set(list.filter(item => !item.parentId).map(item => item.id)))
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : '加载分类失败', 'error')
    }
  }, [toast])

  const fetchUncategorizedCount = useCallback(async () => {
    try {
      const { count } = await api.media.uncategorizedCount()
      setUncategorizedCount(count)
    } catch {
      /* 数量失败不影响主流程 */
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.all([fetchGalleries(), fetchCategories(), fetchUncategorizedCount()]).finally(() => {
      if (!cancelled) setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [fetchGalleries, fetchCategories, fetchUncategorizedCount])

  const toggleExpanded = (id: string) => {
    setExpanded(previous => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const openCreateGallery = () => {
    const selected = selectedCategory
      ? categories.find(category => category.id === selectedCategory)
      : null
    setGalleryForm({
      mode: 'create',
      id: null,
      name: '',
      description: '',
      // 只有选中的是二级分类时才带入，选中一级时交给用户自己选全
      categoryId: selected?.parentId ? selected.id : null,
      saving: false
    })
  }

  const shuffle = () => {
    const pool = galleries.filter(item => item.mediaCount > 0)
    if (!pool.length) {
      openCreateGallery()
      return
    }
    const pick = pool[Math.floor(Math.random() * pool.length)]
    navigate(galleryDetailPath(pick.id))
  }

  const openEditGallery = (gallery: GalleryListItem) => {
    setGalleryForm({
      mode: 'edit',
      id: gallery.id,
      name: gallery.name,
      description: gallery.description,
      categoryId: gallery.categoryId,
      saving: false
    })
  }

  const submitGallery = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!galleryForm || !galleryForm.name.trim() || galleryForm.saving) return
    if (!galleryForm.categoryId) {
      toast('请先把片单绑定到二级分类', 'error')
      return
    }

    const payload = {
      name: galleryForm.name.trim(),
      description: galleryForm.description.trim(),
      category_id: galleryForm.categoryId
    }

    setGalleryForm(current => (current ? { ...current, saving: true } : current))
    try {
      if (galleryForm.mode === 'create') {
        const created = await api.galleries.create(payload)
        setGalleries(previous => [created, ...previous])
        if (created.categoryId) {
          const byId = new Map(categories.map(item => [item.id, item]))
          const ancestors: string[] = []
          let parentId = byId.get(created.categoryId)?.parentId ?? null
          while (parentId) {
            ancestors.push(parentId)
            parentId = byId.get(parentId)?.parentId ?? null
          }
          if (ancestors.length) {
            setExpanded(previous => {
              const next = new Set(previous)
              ancestors.forEach(id => next.add(id))
              return next
            })
          }
        }
        toast('片单已创建')
      } else if (galleryForm.id) {
        const updated = await api.galleries.update(galleryForm.id, payload)
        setGalleries(previous =>
          previous.map(item => (item.id === updated.id ? { ...item, ...updated, covers: item.covers } : item))
        )
        toast('片单已更新')
      }
      setGalleryForm(null)
    } catch (error) {
      toast(error instanceof Error ? error.message : '保存失败', 'error')
      setGalleryForm(current => (current ? { ...current, saving: false } : current))
    }
  }

  const confirmDeleteGallery = async () => {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    try {
      await api.galleries.remove(deleteTarget.id, deleteFiles)
      setGalleries(previous => previous.filter(item => item.id !== deleteTarget.id))
      if (!deleteFiles) void fetchUncategorizedCount()
      toast(deleteFiles ? '片单与影片已删除' : '片单已删除，影片已保留')
      setDeleteTarget(null)
      setDeleteFiles(false)
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败', 'error')
    } finally {
      setDeleting(false)
    }
  }

  const openCreateCategory = (parentId: string | null) => {
    setCategoryForm({ mode: 'create', id: null, parentId, name: '', saving: false })
  }

  const openRenameCategory = (category: Category) => {
    setCategoryForm({ mode: 'rename', id: category.id, parentId: category.parentId, name: category.name, saving: false })
  }

  const submitCategory = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!categoryForm || !categoryForm.name.trim() || categoryForm.saving) return

    setCategoryForm(current => (current ? { ...current, saving: true } : current))
    try {
      if (categoryForm.mode === 'create') {
        const parent = categoryForm.parentId
          ? categories.find(category => category.id === categoryForm.parentId)
          : null
        if (parent?.parentId) throw new Error('最多支持两级分类')

        const created = await api.categories.create({
          name: categoryForm.name.trim(),
          parent_id: categoryForm.parentId
        })
        setCategories(previous => [...previous, created])
        if (parent) setExpanded(previous => new Set(previous).add(parent.id))
        toast('分类已创建')
      } else if (categoryForm.id) {
        const original = categories.find(item => item.id === categoryForm.id)
        const nextParentId = original?.parentId ? categoryForm.parentId : undefined
        const moved = Boolean(original?.parentId) && nextParentId !== original?.parentId

        const updated = await api.categories.update(categoryForm.id, {
          name: categoryForm.name.trim(),
          ...(nextParentId !== undefined ? { parent_id: nextParentId } : {})
        })
        setCategories(previous => previous.map(item => (item.id === updated.id ? updated : item)))
        if (moved && categoryForm.parentId) {
          setExpanded(previous => new Set(previous).add(categoryForm.parentId!))
        }
        toast(moved ? '分类已移动到新的一级分类' : '分类已重命名')
      }
      setCategoryForm(null)
    } catch (error) {
      toast(error instanceof Error ? error.message : '保存失败', 'error')
      setCategoryForm(current => (current ? { ...current, saving: false } : current))
    }
  }

  const deleteCategory = async (category: Category) => {
    const childCount = (childrenMap.get(category.id) || []).length
    if (childCount) {
      toast(`「${category.name}」下还有 ${childCount} 个二级分类，请先处理`, 'error')
      return
    }
    const galleryCount = countMap.get(category.id) || 0
    if (galleryCount) {
      toast(`「${category.name}」下还有 ${galleryCount} 张片单，请先移到其他二级分类`, 'error')
      return
    }

    const ok = await confirm({
      title: `删除分类「${category.name}」`,
      message: '该分类下没有片单与子分类。',
      tone: 'danger',
      confirmText: '删除'
    })
    if (!ok) return

    try {
      await api.categories.remove(category.id)
      setCategories(previous => previous.filter(item => item.id !== category.id))
      if (selectedCategory === category.id) setSelectedCategory(null)
      toast('分类已删除')
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败', 'error')
    }
  }

  const renderCategoryNode = (category: Category, depth: number, autoClose: boolean) => {
    const children = childrenMap.get(category.id) || []
    const hasChildren = children.length > 0
    const isOpen = expanded.has(category.id)
    const isActive = selectedCategory === category.id
    const count = countMap.get(category.id) || 0

    return (
      <li key={category.id}>
        <div
          className={`group relative flex items-center rounded-[var(--r-sm)] transition-colors ${
            isActive
              ? 'bg-[linear-gradient(90deg,var(--wine-veil),var(--wine-faint))] shadow-[inset_0_0_0_1px_var(--wine-line)]'
              : 'hover:bg-[var(--surface-2)]'
          }`}
          style={{ marginLeft: depth * 10 }}
        >
          <button
            type="button"
            onClick={() => toggleExpanded(category.id)}
            className={`ml-1 flex h-6 w-4 shrink-0 items-center justify-center text-[var(--text-4)] transition-colors hover:text-[var(--text-1)] ${
              hasChildren ? '' : 'pointer-events-none opacity-0'
            }`}
            aria-label={isOpen ? '收起分类' : '展开分类'}
          >
            <Icon name="chevron-right" size={11} className={isOpen ? 'rotate-90' : ''} />
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedCategory(category.id)
              if (autoClose) setNavOpen(false)
            }}
            className="flex min-w-0 flex-1 items-center gap-2 py-[7px] text-left text-[var(--fs-md)]"
            style={{ color: isActive ? 'var(--rose-200)' : 'var(--text-2)' }}
          >
            <Icon
              name="folder"
              size={13}
              className={`shrink-0 ${isActive ? 'text-[var(--wine-300)]' : 'text-[var(--text-3)]'}`}
            />
            <span className="truncate">{category.name}</span>
          </button>

          <span
            className={`shrink-0 pr-1.5 text-[var(--fs-xs)] tabular-nums transition-opacity group-hover:opacity-0 ${
              count ? 'text-[var(--text-4)]' : 'text-transparent'
            }`}
          >
            {count}
          </span>

          <div className="absolute right-0.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5 rounded-[var(--r-sm)] bg-[var(--ink-850)] px-0.5 opacity-0 shadow-[0_0_0_1px_var(--line-1)] transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            {!category.parentId && (
              <button
                type="button"
                className="icon-btn h-6 w-6"
                onClick={() => openCreateCategory(category.id)}
                title="新建子分类"
                aria-label="新建子分类"
              >
                <Icon name="plus" size={12} />
              </button>
            )}
            <button
              type="button"
              className="icon-btn h-6 w-6"
              onClick={() => openRenameCategory(category)}
              title="编辑分类"
              aria-label="编辑分类"
            >
              <Icon name="edit" size={12} />
            </button>
            <button
              type="button"
              className="icon-btn h-6 w-6 hover:text-[var(--danger-400)]"
              onClick={() => void deleteCategory(category)}
              title="删除分类"
              aria-label="删除分类"
            >
              <Icon name="trash" size={12} />
            </button>
          </div>
        </div>

        {hasChildren && isOpen && (
          <ul className="mt-0.5 space-y-0.5">
            {children.map(child => renderCategoryNode(child, depth + 1, autoClose))}
          </ul>
        )}
      </li>
    )
  }

  const rootCategories = childrenMap.get('__root__') || []
  const gridColumns = GRID_CLASS[Math.min(5, Math.max(3, settings.galleriesPerRow))] || GRID_CLASS[4]
  const isFiltering = Boolean(search.trim()) || Boolean(selectedCategory)

  const renderNav = (autoClose: boolean) => (
    <>
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="section-label">片单分类</span>
        <button
          type="button"
          className="icon-btn h-6 w-6"
          onClick={() => openCreateCategory(null)}
          title="新建一级分类"
          aria-label="新建一级分类"
        >
          <Icon name="folder-plus" size={13} />
        </button>
      </div>

      <button
        type="button"
        className={`nav-item mb-0.5 w-full ${selectedCategory === null ? 'is-active' : ''}`}
        onClick={() => {
          setSelectedCategory(null)
          if (autoClose) setNavOpen(false)
        }}
      >
        <Icon name="image" size={13} />
        <span className="flex-1 text-left">全部片单</span>
        <span className="text-[var(--fs-xs)] tabular-nums text-[var(--text-4)]">{galleries.length}</span>
      </button>

      <button
        type="button"
        className="nav-item mb-0.5 w-full"
        onClick={() => {
          navigate(ROUTES.favorites)
          if (autoClose) setNavOpen(false)
        }}
      >
        <Icon name="bookmark" size={13} />
        <span className="flex-1 text-left">我的收藏</span>
      </button>

      <button
        type="button"
        className="nav-item mb-0.5 w-full"
        onClick={() => {
          navigate(ROUTES.history)
          if (autoClose) setNavOpen(false)
        }}
      >
        <Icon name="clock" size={13} />
        <span className="flex-1 text-left">接着看</span>
      </button>

      <button
        type="button"
        className="nav-item mb-1.5 w-full"
        onClick={() => {
          setUncategorizedOpen(true)
          if (autoClose) setNavOpen(false)
        }}
      >
        <Icon name="sparkles" size={13} />
        <span className="flex-1 text-left">未归档影片</span>
        {uncategorizedCount > 0 && <span className="chip chip-wine h-[19px] !px-1.5">{uncategorizedCount}</span>}
      </button>

      <div className="divider mb-1.5" />

      <ul className="space-y-0.5">
        {rootCategories.map(category => renderCategoryNode(category, 0, autoClose))}
      </ul>

      {!rootCategories.length && !loading && (
        <p className="px-1 py-3 text-[var(--fs-sm)] leading-relaxed text-[var(--text-4)]">
          还没有分类。分类分两级，片单需要归到二级分类下。
        </p>
      )}
    </>
  )

  return (
    <div className="app-bg min-h-screen page-enter">
      <header className="sticky top-0 z-30 border-b border-[var(--line-1)] bg-[rgba(8,6,11,0.88)] backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-2 px-4 lg:px-6">
          <button
            type="button"
            onClick={() => navigate(ROUTES.gallery)}
            className="flex min-w-0 items-center gap-2.5 text-[var(--text-1)]"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--wine-line)] bg-[var(--wine-soft)] text-[var(--rose-200)] shadow-[0_0_24px_var(--wine-glow)]">
              <Icon name="film" size={14} />
            </span>
            <span className="min-w-0 leading-tight">
              <span className="display block max-w-[150px] truncate text-[var(--fs-lg)] tracking-[0.14em] sm:max-w-[220px]">
                {settings.cinemaName || DEFAULT_SETTINGS.cinemaName}
              </span>
              <span className="hidden text-[8.5px] uppercase tracking-[0.32em] text-[var(--text-4)] sm:block">
                Private Cinema
              </span>
            </span>
          </button>

          <button
            type="button"
            className="icon-btn ml-1 lg:hidden"
            onClick={() => setNavOpen(true)}
            title="分类"
            aria-label="打开分类"
          >
            <Icon name="folder" size={16} />
          </button>

          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              className="icon-btn hidden sm:inline-flex"
              onClick={() => navigate(ROUTES.favorites)}
              title="我的收藏"
              aria-label="我的收藏"
            >
              <Icon name="bookmark" size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => navigate(ROUTES.history)}
              title="接着看"
              aria-label="接着看"
            >
              <Icon name="clock" size={16} />
            </button>
            <button
              type="button"
              className={`icon-btn ${privacyOn ? 'is-active' : ''}`}
              onClick={() => {
                togglePrivacy()
                toast(privacyOn ? '已关闭隐私遮挡' : '已开启隐私遮挡', 'info')
              }}
              title="隐私遮挡：模糊预览，悬停或关闭后查看"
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
            <button
              type="button"
              className="icon-btn hidden hover:text-[var(--danger-400)] sm:inline-flex"
              onClick={() => logout()}
              title="锁定并退出"
              aria-label="锁定并退出"
            >
              <Icon name="logout" size={16} />
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1440px] px-4 pb-28 lg:px-6 md:pb-16">
        <TonightRail
          items={tonightItems}
          tagline={settings.tagline}
          totalGalleries={galleries.length}
          totalMedia={totalMedia}
          onPick={id => navigate(galleryDetailPath(id))}
          onSwap={swapTonight}
          onShuffle={shuffle}
          onCreate={openCreateGallery}
        />

        <div className="flex flex-col gap-6 pt-6 lg:flex-row">
          <aside className="hidden w-[238px] shrink-0 lg:block">
            <div className="panel sticky top-[76px] p-3.5">{renderNav(false)}</div>
          </aside>

          <main className="min-w-0 flex-1">
            <div className="mb-5 flex flex-wrap items-end gap-3">
              <div className="min-w-0">
                <h1 className="display text-[var(--fs-display-md)] text-[var(--text-1)]">{selectedCategoryName}</h1>
                <p className="mt-1.5 text-[var(--fs-sm)] text-[var(--text-3)]">
                  {loading
                    ? '正在整理片库…'
                    : `${visibleGalleries.length} 张片单 · ${visibleGalleries.reduce((sum, item) => sum + item.mediaCount, 0)} 部影片`}
                </p>
              </div>

              <div className="ml-auto flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Icon
                    name="search"
                    size={14}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-4)]"
                  />
                  <input
                    type="search"
                    value={search}
                    onChange={event => setSearch(event.target.value)}
                    placeholder="搜索片单"
                    className="input h-9 w-[168px] rounded-[var(--r-sm)] border-white/[0.08] bg-white/[0.04] pl-9 pr-7 text-[var(--fs-md)] sm:w-[204px]"
                    aria-label="搜索片单"
                  />
                  {search && (
                    <button
                      type="button"
                      className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-4)] hover:text-[var(--text-1)]"
                      onClick={() => setSearch('')}
                      aria-label="清空搜索"
                    >
                      <Icon name="close" size={12} />
                    </button>
                  )}
                </div>

                <select
                  className="select h-9 w-[122px] cursor-pointer rounded-[var(--r-sm)] border-white/[0.08] bg-white/[0.04] text-[var(--fs-md)]"
                  value={sort}
                  onChange={event => setSort(event.target.value as GallerySort)}
                  aria-label="排序方式"
                >
                  {SORT_OPTIONS.map(option => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>

                {/* 窄屏只留图标，让搜索 / 排序 / 新建挤进同一行，首屏能露出一行卡片 */}
                <button
                  type="button"
                  className="btn btn-primary h-9 w-9 px-0 sm:w-auto sm:px-4"
                  onClick={openCreateGallery}
                  aria-label="新建片单"
                  title="新建片单"
                >
                  <Icon name="plus" size={14} />
                  <span className="hidden sm:inline">新建片单</span>
                </button>
              </div>
            </div>

            {loading ? (
              <div className={`grid gap-4 ${gridColumns}`}>
                {Array.from({ length: 8 }).map((_, index) => (
                  <Skeleton
                    key={index}
                    className="aspect-[3/4] w-full rounded-[var(--r-lg)]"
                    style={{ animationDelay: `${index * 60}ms` }}
                  />
                ))}
              </div>
            ) : visibleGalleries.length ? (
              <div className={`grid gap-4 ${gridColumns}`}>
                {visibleGalleries.map((gallery, index) => (
                  <GalleryCard
                    key={gallery.id}
                    index={index}
                    gallery={gallery}
                    onOpen={() => navigate(galleryDetailPath(gallery.id))}
                    onEdit={() => openEditGallery(gallery)}
                    onDelete={() => {
                      setDeleteFiles(false)
                      setDeleteTarget(gallery)
                    }}
                  />
                ))}
              </div>
            ) : (
              <div className="panel">
                <EmptyState
                  icon={isFiltering ? 'search' : 'sparkles'}
                  title={isFiltering ? '没有找到这张片单' : '片单还是空的'}
                  description={
                    isFiltering
                      ? '换个关键词，或者回到全部片单看看。'
                      : '先建一张片单，把影片放进去。它们只会留在这台设备里。'
                  }
                  action={
                    isFiltering ? (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => {
                          setSearch('')
                          setSelectedCategory(null)
                        }}
                      >
                        清除筛选
                      </button>
                    ) : (
                      <button type="button" className="btn btn-primary" onClick={openCreateGallery}>
                        <Icon name="plus" size={14} />
                        新建片单
                      </button>
                    )
                  }
                />
              </div>
            )}
          </main>
        </div>
      </div>

      {/* 移动端分类抽屉 */}
      {navOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-black/70 backdrop-blur-sm fade-in"
            onClick={() => setNavOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 w-[302px] max-w-[88vw] overflow-y-auto border-r border-[var(--line-2)] bg-[#0a080d] px-4 py-4 shadow-[var(--shadow-3)] rise-in">
            <div className="mb-4 flex items-center justify-between">
              <p className="display text-[var(--fs-display-sm)]">分类</p>
              <button type="button" className="icon-btn" onClick={() => setNavOpen(false)} aria-label="关闭分类">
                <Icon name="close" size={16} />
              </button>
            </div>
            {renderNav(true)}
          </div>
        </div>
      )}

      {/* 新建 / 编辑片单 */}
      <Modal
        open={!!galleryForm}
        onClose={() => setGalleryForm(null)}
        title={galleryForm?.mode === 'create' ? '新建片单' : '编辑片单'}
        description="封面会自动取片单里的第一部影片，之后可在详情页更换"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setGalleryForm(null)}>
              取消
            </button>
            <button
              type="submit"
              form="gallery-form"
              className="btn btn-primary"
              disabled={!galleryForm?.name.trim() || !galleryForm?.categoryId || galleryForm?.saving}
            >
              {galleryForm?.saving ? <Spinner size={14} /> : null}
              {galleryForm?.mode === 'create' ? '创建' : '保存'}
            </button>
          </>
        }
      >
        {galleryForm && (
          <form id="gallery-form" onSubmit={submitGallery} className="space-y-4">
            <div>
              <label htmlFor="gallery-name" className="label">
                名称
              </label>
              <input
                id="gallery-name"
                className="input"
                value={galleryForm.name}
                onChange={event =>
                  setGalleryForm(current => (current ? { ...current, name: event.target.value } : current))
                }
                placeholder="例如：午夜场 / 周末片单"
                maxLength={80}
                autoFocus
              />
            </div>

            <div>
              <label htmlFor="gallery-desc" className="label">
                描述（可选）
              </label>
              <textarea
                id="gallery-desc"
                className="textarea"
                value={galleryForm.description}
                onChange={event =>
                  setGalleryForm(current =>
                    current ? { ...current, description: event.target.value } : current
                  )
                }
                placeholder="写一句这张片单的氛围"
                maxLength={400}
              />
            </div>

            <div>
              <span className="label">所属分类</span>
              <CategoryPicker
                categories={categories}
                value={galleryForm.categoryId}
                onChange={categoryId =>
                  setGalleryForm(current => (current ? { ...current, categoryId } : current))
                }
              />
              <p className="mt-1.5 text-[var(--fs-sm)] text-[var(--text-4)]">
                片单必须绑定到二级分类，先选一级再选二级。
              </p>
            </div>
          </form>
        )}
      </Modal>

      {/* 新建 / 编辑分类 */}
      <Modal
        open={!!categoryForm}
        onClose={() => setCategoryForm(null)}
        title={categoryForm?.mode === 'create' ? '新建分类' : '编辑分类'}
        description={
          categoryForm?.mode === 'create'
            ? categoryForm.parentId
              ? '将作为该一级分类下的二级分类'
              : '将创建为一级分类'
            : categoryForm?.parentId
              ? '可修改名称，或移动到其他一级分类'
              : '一级分类暂不支持移动'
        }
        size="sm"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setCategoryForm(null)}>
              取消
            </button>
            <button
              type="submit"
              form="category-form"
              className="btn btn-primary"
              disabled={!categoryForm?.name.trim() || categoryForm?.saving}
            >
              {categoryForm?.saving ? <Spinner size={14} /> : null}
              保存
            </button>
          </>
        }
      >
        {categoryForm && (
          <form id="category-form" onSubmit={submitCategory}>
            <label htmlFor="category-name" className="label">
              分类名称
            </label>
            <input
              id="category-name"
              className="input"
              value={categoryForm.name}
              onChange={event =>
                setCategoryForm(current => (current ? { ...current, name: event.target.value } : current))
              }
              placeholder="例如：旅行"
              maxLength={40}
              autoFocus
            />
            {categoryForm.mode === 'rename' && categoryForm.parentId && (
              <div className="mt-4">
                <label htmlFor="category-parent" className="label">
                  所属一级分类
                </label>
                <select
                  id="category-parent"
                  className="select w-full cursor-pointer"
                  value={categoryForm.parentId}
                  onChange={event =>
                    setCategoryForm(current =>
                      current ? { ...current, parentId: event.target.value } : current
                    )
                  }
                >
                  {categories.filter(item => !item.parentId).map(root => (
                    <option key={root.id} value={root.id}>
                      {root.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </form>
        )}
      </Modal>

      {/* 删除片单 */}
      <Modal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="删除片单"
        description={deleteTarget ? `「${deleteTarget.name}」包含 ${deleteTarget.mediaCount} 部影片` : undefined}
        size="sm"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setDeleteTarget(null)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={confirmDeleteGallery}
              disabled={deleting}
            >
              {deleting ? <Spinner size={14} /> : <Icon name="trash" size={14} />}
              删除
            </button>
          </>
        }
      >
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setDeleteFiles(false)}
            className={`w-full rounded-[var(--r-md)] border px-3.5 py-3 text-left transition-colors ${
              !deleteFiles
                ? 'border-[var(--brass-line)] bg-[var(--brass-soft)]'
                : 'border-[var(--line-1)] hover:border-[var(--line-3)]'
            }`}
          >
            <span className="flex items-center gap-2 text-[var(--fs-md)] text-[var(--text-1)]">
              <Icon name="shield" size={14} />
              保留文件（推荐）
            </span>
            <span className="mt-1 block text-[var(--fs-sm)] leading-relaxed text-[var(--text-3)]">
              只删除片单结构，影片会移到「未归档影片」，不会丢数据。
            </span>
          </button>

          <button
            type="button"
            onClick={() => setDeleteFiles(true)}
            className={`w-full rounded-[var(--r-md)] border px-3.5 py-3 text-left transition-colors ${
              deleteFiles
                ? 'border-[var(--danger-line)] bg-[var(--danger-soft)]'
                : 'border-[var(--line-1)] hover:border-[var(--line-3)]'
            }`}
          >
            <span className="flex items-center gap-2 text-[var(--fs-md)] text-[var(--danger-400)]">
              <Icon name="alert" size={14} />
              连同文件彻底删除
            </span>
            <span className="mt-1 block text-[var(--fs-sm)] leading-relaxed text-[var(--text-3)]">
              移除原片与封面，操作不可恢复。
            </span>
          </button>
        </div>
      </Modal>

      <MobileTabBar active="gallery" />

      <UncategorizedModal
        open={uncategorizedOpen}
        onClose={() => setUncategorizedOpen(false)}
        onChanged={fetchUncategorizedCount}
      />
    </div>
  )
}
