import { useEffect, useRef } from 'react'

const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'wheel', 'scroll'] as const

/**
 * 空闲自动锁定：minutes <= 0 表示关闭。
 * 用「到期时再核对最后活动时间」的方式，避免每次鼠标移动都重设定时器带来的抖动。
 */
export function useIdleLock(minutes: number, onLock: () => void) {
  const onLockRef = useRef(onLock)
  onLockRef.current = onLock

  useEffect(() => {
    if (!minutes || minutes <= 0) return

    const timeout = minutes * 60 * 1000
    let timer = 0
    let lastActive = Date.now()

    const schedule = (delay: number) => {
      window.clearTimeout(timer)
      timer = window.setTimeout(check, Math.max(1000, delay))
    }

    const check = () => {
      const idle = Date.now() - lastActive
      if (idle >= timeout) {
        onLockRef.current()
      } else {
        schedule(timeout - idle)
      }
    }

    const markActive = () => {
      const now = Date.now()
      // 距上次记录超过 2 秒才重排，减少高频事件开销
      if (now - lastActive < 2000) {
        lastActive = now
        return
      }
      lastActive = now
      schedule(timeout)
    }

    ACTIVITY_EVENTS.forEach(name => window.addEventListener(name, markActive, { passive: true }))
    schedule(timeout)

    return () => {
      window.clearTimeout(timer)
      ACTIVITY_EVENTS.forEach(name => window.removeEventListener(name, markActive))
    }
  }, [minutes])
}
