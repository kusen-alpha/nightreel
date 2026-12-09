import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

interface OpeningRitualProps {
  cinemaName: string
  galleryName: string
  count: number
  onDone: () => void
}

/**
 * 片单开场：进门那 2.6 秒的仪式。
 * 黑场 → 影院名 → 片单名 → 「共 N 部 · 今晚放映」→ 银幕亮起。
 * 任意按键或点击都能立刻进场；系统开了 reduced-motion 时直接跳过。
 */
export function OpeningRitual({ cinemaName, galleryName, count, onDone }: OpeningRitualProps) {
  const finished = useRef(false)

  useEffect(() => {
    const finish = () => {
      if (finished.current) return
      finished.current = true
      onDone()
    }

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      finish()
      return
    }

    const timer = window.setTimeout(finish, 2600)
    const skip = (event: Event) => {
      // Tab 是留给键盘用户的，不当成跳过
      if (event instanceof KeyboardEvent && event.key === 'Tab') return
      finish()
    }

    window.addEventListener('keydown', skip)
    window.addEventListener('pointerdown', skip)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', skip)
      window.removeEventListener('pointerdown', skip)
    }
  }, [onDone])

  return createPortal(
    <div
      className="ritual-out fixed inset-0 z-[86] flex flex-col items-center justify-center bg-[#040306]"
      role="presentation"
    >
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(60% 50% at 50% 46%, rgba(161,59,74,0.16), transparent 70%), radial-gradient(40% 40% at 50% 60%, rgba(236,211,174,0.06), transparent 72%)'
        }}
      />

      <p className="ritual-line eyebrow mb-6">{cinemaName}</p>
      <h2 className="ritual-name display text-center text-[clamp(38px,6vw,68px)] text-[var(--text-1)] drop-shadow-[0_0_40px_var(--wine-halo)]">
        {galleryName}
      </h2>

      <div className="ritual-count mt-6 flex items-center gap-3">
        <span className="h-px w-10 bg-gradient-to-r from-transparent to-[var(--brass-line)]" />
        <span className="text-[var(--fs-sm)] tracking-[0.22em] text-[var(--text-3)]">
          共 {count} 部 · 今晚放映
        </span>
        <span className="h-px w-10 bg-gradient-to-l from-transparent to-[var(--brass-line)]" />
      </div>
    </div>,
    document.body
  )
}
