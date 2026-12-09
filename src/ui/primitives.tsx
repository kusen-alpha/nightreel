import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode, VideoHTMLAttributes } from 'react'
import { Icon } from './Icon'
import type { IconName } from './Icon'

/**
 * 视频首帧同样要解码。列表里几十个视频同时挂 src，会瞬间拉起几十个解码器，
 * 这里等元素接近视口再挂 src，滚动到哪解码到哪；滚出视口后再卸载，
 * 避免长列表滚动越久、残留的解码器越多。
 */
interface LazyVideoProps extends Omit<VideoHTMLAttributes<HTMLVideoElement>, 'src'> {
  src: string
  rootMargin?: string
  /** 滚出视口后卸载 src，释放解码器 */
  unloadOnExit?: boolean
}

export function LazyVideo({ src, rootMargin = '500px', unloadOnExit = true, ...rest }: LazyVideoProps) {
  const ref = useRef<HTMLVideoElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const node = ref.current
    if (!node) return
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      entries => setVisible(Boolean(entries[0]?.isIntersecting)),
      { rootMargin }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [rootMargin])

  useEffect(() => {
    const node = ref.current
    if (!node) return
    if (visible) {
      if (node.getAttribute('src') !== src) node.src = src
      return
    }
    if (!unloadOnExit || !node.hasAttribute('src')) return
    node.pause()
    node.removeAttribute('src')
    node.load()
  }, [visible, src, unloadOnExit])

  return <video ref={ref} {...rest} />
}

export function Spinner({ size = 22 }: { size?: number }) {
  return (
    <span
      className="spinner inline-block"
      style={{ width: size, height: size }}
      role="status"
      aria-label="加载中"
    />
  )
}

export function Skeleton({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return <div className={`skeleton ${className}`} style={style} aria-hidden="true" />
}

interface ToggleProps {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  description?: string
  disabled?: boolean
}

export function Toggle({ checked, onChange, label, description, disabled = false }: ToggleProps) {
  return (
    <label
      className={`flex items-start justify-between gap-4 py-3 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}
    >
      <span className="min-w-0">
        <span className="block text-[var(--fs-base)] text-[var(--text-1)]">{label}</span>
        {description && (
          <span className="mt-0.5 block text-[var(--fs-sm)] leading-relaxed text-[var(--text-3)]">{description}</span>
        )}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-[22px] w-[38px] shrink-0 rounded-full border transition-colors duration-150 ${
          checked
            ? 'border-[var(--wine-line)] bg-[rgba(125,39,53,0.62)]'
            : 'border-[var(--line-2)] bg-[var(--surface-2)]'
        } ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <span
          className={`absolute top-[2px] h-[16px] w-[16px] rounded-full transition-all duration-150 ${
            checked
              ? 'left-[18px] bg-[var(--rose-200)]'
              : 'left-[2px] bg-[var(--text-3)]'
          }`}
        />
      </button>
    </label>
  )
}

interface EmptyStateProps {
  icon?: IconName
  title: string
  description?: string
  action?: ReactNode
}

export function EmptyState({ icon = 'folder', title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="relative mb-5">
        <span
          className="pointer-events-none absolute -inset-4 rounded-full opacity-70 blur-2xl"
          style={{ background: 'radial-gradient(circle, var(--wine-line), transparent 68%)' }}
          aria-hidden="true"
        />
        <span className="relative flex h-14 w-14 items-center justify-center rounded-full border border-[var(--wine-line)] bg-[var(--wine-soft)] text-[var(--rose-200)] shadow-[0_0_30px_var(--wine-glow)]">
          <Icon name={icon} size={22} />
        </span>
      </div>
      <p className="title-serif text-[var(--fs-lg)] text-[var(--text-1)]">{title}</p>
      {description && (
        <p className="mt-1.5 max-w-[340px] text-[var(--fs-md)] leading-relaxed text-[var(--text-3)]">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}
