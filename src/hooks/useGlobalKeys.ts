import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { ROUTES } from '../config/routes'

/** 全站快捷键：g 片单 / f 收藏 / h 记录 / s 设置 */
const SHORTCUTS: Record<string, string> = {
  g: ROUTES.gallery,
  f: ROUTES.favorites,
  h: ROUTES.history,
  s: ROUTES.settings
}

/**
 * 只在片库这一层生效：输入框里打字、开着灯箱/弹窗时都不拦，
 * 免得看片时按 h 被跳出放映。
 */
export function useGlobalKeys() {
  const navigate = useNavigate()

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return
      if (event.key.length !== 1) return

      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('[role="dialog"]')) return

      const to = SHORTCUTS[event.key.toLowerCase()]
      if (!to) return
      event.preventDefault()
      navigate(to)
    }

    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [navigate])
}
