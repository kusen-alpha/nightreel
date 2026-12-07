import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider, useToast } from '../src/ui/ToastProvider'

function Trigger() {
  const toast = useToast()
  return (
    <>
      <button type="button" onClick={() => toast('已加入收藏')}>
        收藏
      </button>
      <button type="button" onClick={() => toast('保存失败', 'error')}>
        保存
      </button>
    </>
  )
}

function setup() {
  render(
    <ToastProvider>
      <Trigger />
    </ToastProvider>
  )
}

afterEach(() => {
  vi.useRealTimers()
})

describe('ToastProvider', () => {
  it('调用 toast 后展示消息', () => {
    setup()

    fireEvent.click(screen.getByRole('button', { name: '收藏' }))

    expect(screen.getByRole('status')).toHaveTextContent('已加入收藏')
  })

  it('支持错误语气', () => {
    setup()

    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    expect(screen.getByRole('status')).toHaveTextContent('保存失败')
  })

  it('3.2 秒后自动消失', () => {
    vi.useFakeTimers()
    setup()

    fireEvent.click(screen.getByRole('button', { name: '收藏' }))
    expect(screen.getByRole('status')).toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(3200)
    })

    expect(screen.queryByRole('status')).toBeNull()
  })

  it('最多同时保留 3 条提示', () => {
    setup()

    const collect = screen.getByRole('button', { name: '收藏' })
    const save = screen.getByRole('button', { name: '保存' })
    fireEvent.click(collect)
    fireEvent.click(save)
    fireEvent.click(collect)
    fireEvent.click(save)

    expect(screen.getAllByRole('status')).toHaveLength(3)
  })

  it('可以手动关闭单条提示', () => {
    setup()

    fireEvent.click(screen.getByRole('button', { name: '收藏' }))
    fireEvent.click(screen.getByRole('button', { name: '关闭提示' }))

    expect(screen.queryByRole('status')).toBeNull()
  })
})
