import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useIdleLock } from '../src/hooks/useIdleLock'

function Harness({ minutes, onLock }: { minutes: number; onLock: () => void }) {
  useIdleLock(minutes, onLock)
  return null
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 0, 1, 12, 0, 0))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useIdleLock', () => {
  it('minutes 为 0 时不启用自动锁定', () => {
    const onLock = vi.fn()
    render(<Harness minutes={0} onLock={onLock} />)

    act(() => {
      vi.advanceTimersByTime(30 * 60 * 1000)
    })

    expect(onLock).not.toHaveBeenCalled()
  })

  it('到达设定时长后触发锁定', () => {
    const onLock = vi.fn()
    render(<Harness minutes={1} onLock={onLock} />)

    act(() => {
      vi.advanceTimersByTime(59_000)
    })
    expect(onLock).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    expect(onLock).toHaveBeenCalledTimes(1)
  })

  it('有操作时重新计时', () => {
    const onLock = vi.fn()
    render(<Harness minutes={1} onLock={onLock} />)

    act(() => {
      vi.advanceTimersByTime(30_000)
      window.dispatchEvent(new Event('mousemove'))
    })

    act(() => {
      vi.advanceTimersByTime(59_000)
    })
    expect(onLock).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    expect(onLock).toHaveBeenCalledTimes(1)
  })

  it('两秒内的高频操作不会重置完整的计时周期', () => {
    const onLock = vi.fn()
    render(<Harness minutes={1} onLock={onLock} />)

    act(() => {
      vi.advanceTimersByTime(1_000)
      window.dispatchEvent(new Event('scroll'))
    })

    act(() => {
      vi.advanceTimersByTime(59_000)
    })
    expect(onLock).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    expect(onLock).toHaveBeenCalledTimes(1)
  })

  it('卸载后清除计时器，不再触发锁定', () => {
    const onLock = vi.fn()
    const { unmount } = render(<Harness minutes={1} onLock={onLock} />)

    unmount()

    act(() => {
      vi.advanceTimersByTime(10 * 60 * 1000)
    })

    expect(onLock).not.toHaveBeenCalled()
  })
})
