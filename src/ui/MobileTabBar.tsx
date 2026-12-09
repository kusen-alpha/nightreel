import { useNavigate } from 'react-router-dom'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import { ROUTES } from '../config/routes'

type TabKey = 'gallery' | 'favorites' | 'settings'

const TABS: { key: TabKey; label: string; icon: IconName; path: string }[] = [
  { key: 'gallery', label: '片单', icon: 'film', path: ROUTES.gallery },
  { key: 'favorites', label: '收藏', icon: 'bookmark', path: ROUTES.favorites },
  { key: 'settings', label: '设置', icon: 'settings', path: ROUTES.settings }
]

/** 移动端底部导航：让它在手机上更像一个应用，而不是网页 */
export function MobileTabBar({ active }: { active: TabKey }) {
  const navigate = useNavigate()

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--line-1)] bg-[rgba(8,6,11,0.94)] backdrop-blur-md md:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      aria-label="主导航"
    >
      <div className="mx-auto flex max-w-[520px] items-stretch">
        {TABS.map(tab => {
          const isActive = tab.key === active
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => navigate(tab.path)}
              className={`relative flex flex-1 flex-col items-center justify-center gap-1 py-2.5 text-[var(--fs-xs)] transition-colors ${
                isActive ? 'text-[var(--rose-200)]' : 'text-[var(--text-3)]'
              }`}
              aria-current={isActive ? 'page' : undefined}
            >
              {isActive && (
                <span className="absolute top-0 h-[2px] w-8 rounded-full bg-gradient-to-r from-[var(--wine-500)] to-[var(--rose-200)] shadow-[0_0_12px_var(--wine-glow)]" />
              )}
              <Icon
                name={tab.icon}
                size={18}
                strokeWidth={isActive ? 1.9 : 1.6}
                filled={isActive && tab.icon === 'bookmark'}
              />
              <span className="tracking-[0.08em]">{tab.label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
