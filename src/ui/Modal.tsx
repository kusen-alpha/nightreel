import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icon'

interface ModalProps {
  open: boolean
  onClose: () => void
  title?: string
  description?: string
  children?: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg'
  closeOnBackdrop?: boolean
}

const SIZES: Record<NonNullable<ModalProps['size']>, string> = {
  sm: 'max-w-[400px]',
  md: 'max-w-[520px]',
  lg: 'max-w-[720px]'
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  closeOnBackdrop = true
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  // 用 ref 持有最新回调，避免父组件每次渲染都重建副作用、抢走输入框焦点
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return

    const previous = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onCloseRef.current()
      }
    }
    document.addEventListener('keydown', handleKey)

    const timer = window.setTimeout(() => {
      const panel = panelRef.current
      if (!panel) return
      // 用户已经在弹窗里操作时不要再把焦点拽回第一个控件
      if (panel.contains(document.activeElement)) return
      panel.querySelector<HTMLElement>('[data-autofocus], input, textarea, select, button')?.focus()
    }, 40)

    return () => {
      document.removeEventListener('keydown', handleKey)
      document.body.style.overflow = previousOverflow
      window.clearTimeout(timer)
      previous?.focus?.()
    }
  }, [open])

  if (!open) return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-[3px] fade-in"
        onClick={closeOnBackdrop ? onClose : undefined}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`panel-strong relative flex max-h-[calc(100vh-48px)] w-full flex-col ${SIZES[size]} rise-in`}
      >
        {title && (
          <header className="flex items-start justify-between gap-4 border-b border-[var(--line-1)] px-5 py-4">
            <div>
              <h2 className="title-serif text-[var(--fs-display-xs)] font-medium text-[var(--text-1)]">{title}</h2>
              {description && (
                <p className="mt-1 text-[var(--fs-sm)] leading-relaxed text-[var(--text-3)]">{description}</p>
              )}
            </div>
            <button type="button" className="icon-btn -mr-1 -mt-1" onClick={onClose} aria-label="关闭">
              <Icon name="close" size={16} />
            </button>
          </header>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer && (
          <footer className="flex items-center justify-end gap-2 border-t border-[var(--line-1)] px-5 py-3.5">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body
  )
}
