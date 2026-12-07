import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { EmptyState, Skeleton, Spinner, Toggle } from '../src/ui/primitives'

describe('Spinner', () => {
  it('以 status 角色暴露加载状态', () => {
    render(<Spinner />)

    const spinner = screen.getByRole('status', { name: '加载中' })
    expect(spinner).toHaveClass('spinner')
  })

  it('可以自定义尺寸', () => {
    render(<Spinner size={32} />)

    expect(screen.getByRole('status')).toHaveStyle({ width: '32px', height: '32px' })
  })
})

describe('Skeleton', () => {
  it('对读屏器隐藏并保留自定义类名', () => {
    render(<Skeleton className="h-4 w-24" />)

    const skeleton = document.querySelector('.skeleton')
    expect(skeleton).toHaveAttribute('aria-hidden', 'true')
    expect(skeleton).toHaveClass('h-4', 'w-24')
  })
})

describe('Toggle', () => {
  it('渲染为开关并按当前值标记状态', () => {
    render(<Toggle checked={false} onChange={vi.fn()} label="自动连播" description="播完自动下一部" />)

    const toggle = screen.getByRole('switch', { name: '自动连播' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByText('播完自动下一部')).toBeInTheDocument()
  })

  it('点击时把取反后的值回调出去', () => {
    const onChange = vi.fn()
    render(<Toggle checked={false} onChange={onChange} label="幻灯片" />)

    fireEvent.click(screen.getByRole('switch'))

    expect(onChange).toHaveBeenCalledWith(true)
  })

  it('已开启时点击回传 false', () => {
    const onChange = vi.fn()
    render(<Toggle checked onChange={onChange} label="幻灯片" />)

    fireEvent.click(screen.getByRole('switch'))

    expect(onChange).toHaveBeenCalledWith(false)
  })

  it('禁用状态不响应点击', () => {
    const onChange = vi.fn()
    render(<Toggle checked={false} onChange={onChange} label="需要权限" disabled />)

    fireEvent.click(screen.getByRole('switch'))

    expect(screen.getByRole('switch')).toBeDisabled()
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('EmptyState', () => {
  it('展示标题、说明与操作区', () => {
    render(
      <EmptyState
        title="还没有影片"
        description="上传第一段影像，开始今晚的放映"
        action={<button type="button">上传</button>}
      />
    )

    expect(screen.getByText('还没有影片')).toBeInTheDocument()
    expect(screen.getByText('上传第一段影像，开始今晚的放映')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '上传' })).toBeInTheDocument()
  })

  it('没有说明与操作时只保留标题', () => {
    render(<EmptyState title="空片单" />)

    expect(screen.getByText('空片单')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
