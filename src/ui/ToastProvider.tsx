import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Icon } from './Icon'
import type { IconName } from './Icon'

export type ToastTone = 'success' | 'error' | 'info'

interface ToastItem {
  id: number
  message: string
  tone: ToastTone
}

type ToastFn = (message: string, tone?: ToastTone) => void

const ToastContext = createContext<ToastFn | null>(null)

const TONE_META: Record<ToastTone, { icon: IconName; className: string }> = {
  success: { icon: 'check', className: 'text-[var(--sage-400)] border-[rgba(134,169,146,0.34)]' },
  error: { icon: 'alert', className: 'text-[var(--danger-400)] border-[var(--danger-line)]' },
  info: { icon: 'info', className: 'text-[var(--brass-300)] border-[var(--brass-line)]' }
}

let seed = 0

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const timers = useRef<number[]>([])

  const remove = useCallback((id: number) => {
    setItems(current => current.filter(item => item.id !== id))
  }, [])

  const toast = useCallback<ToastFn>((message, tone = 'success') => {
    const id = ++seed
    setItems(current => [...current.slice(-2), { id, message, tone }])
    const timer = window.setTimeout(() => remove(id), 3200)
    timers.current.push(timer)
  }, [remove])

  useEffect(() => {
    const list = timers.current
    return () => list.forEach(timer => window.clearTimeout(timer))
  }, [])

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex w-[min(360px,calc(100vw-40px))] flex-col gap-2">
        {items.map(item => (
          <div
            key={item.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2.5 rounded-[var(--r-md)] border bg-[rgba(13,16,19,0.94)] px-3.5 py-3 text-[var(--fs-md)] text-[var(--text-1)] shadow-[var(--shadow-2)] backdrop-blur-md ${TONE_META[item.tone].className}`}
          >
            <Icon name={TONE_META[item.tone].icon} size={16} className="mt-0.5 shrink-0" />
            <span className="min-w-0 flex-1 leading-relaxed">{item.message}</span>
            <button
              type="button"
              className="shrink-0 text-[var(--text-4)] transition-colors hover:text-[var(--text-1)]"
              onClick={() => remove(item.id)}
              aria-label="关闭提示"
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastFn {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast 需要在 ToastProvider 内使用')
  return context
}
