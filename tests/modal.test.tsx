import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Modal } from '../src/ui/Modal'
import { ConfirmProvider, useConfirm } from '../src/ui/ConfirmProvider'

function backdropOf(dialog: HTMLElement) {
  const backdrop = dialog.previousElementSibling
  if (!(backdrop instanceof HTMLElement)) throw new Error('找不到遮罩层')
  return backdrop
}

describe('Modal', () => {
  it('关闭状态不渲染任何内容', () => {
    render(<Modal open={false} onClose={vi.fn()} title="新建片单" />)

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('打开时渲染标题、描述、内容与底部操作', () => {
    render(
      <Modal
        open
        onClose={vi.fn()}
        title="新建片单"
        description="给今晚的放映起个名字"
        footer={<button type="button">保存</button>}
      >
        <p>表单区域</p>
      </Modal>
    )

    expect(screen.getByRole('dialog', { name: '新建片单' })).toBeInTheDocument()
    expect(screen.getByText('给今晚的放映起个名字')).toBeInTheDocument()
    expect(screen.getByText('表单区域')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '保存' })).toBeInTheDocument()
  })

  it('关闭按钮与遮罩都能触发关闭', () => {
    const onClose = vi.fn()
    render(
      <Modal open onClose={onClose} title="设置">
        <p>内容</p>
      </Modal>
    )

    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    fireEvent.click(backdropOf(screen.getByRole('dialog')))

    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('closeOnBackdrop 关闭时点击遮罩不关闭', () => {
    const onClose = vi.fn()
    render(
      <Modal open onClose={onClose} title="设置" closeOnBackdrop={false}>
        <p>内容</p>
      </Modal>
    )

    fireEvent.click(backdropOf(screen.getByRole('dialog')))

    expect(onClose).not.toHaveBeenCalled()
  })

  it('按 Esc 关闭', () => {
    const onClose = vi.fn()
    render(
      <Modal open onClose={onClose} title="设置">
        <p>内容</p>
      </Modal>
    )

    fireEvent.keyDown(document, { key: 'Escape' })

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('打开时锁定页面滚动，卸载后恢复', () => {
    const { unmount } = render(
      <Modal open onClose={vi.fn()} title="设置">
        <p>内容</p>
      </Modal>
    )
    expect(document.body.style.overflow).toBe('hidden')

    unmount()

    expect(document.body.style.overflow).toBe('')
  })

  it('打开后自动聚焦首个可交互元素', () => {
    vi.useFakeTimers()
    try {
      render(
        <Modal open onClose={vi.fn()}>
          <button type="button">确定</button>
        </Modal>
      )

      act(() => {
        vi.advanceTimersByTime(50)
      })

      expect(screen.getByRole('button', { name: '确定' })).toHaveFocus()
    } finally {
      vi.useRealTimers()
    }
  })

  it('重新渲染不会把焦点从正在输入的控件抢走', () => {
    vi.useFakeTimers()
    try {
      const { rerender } = render(
        <Modal open onClose={vi.fn()}>
          <input aria-label="名称" />
          <textarea aria-label="描述" />
        </Modal>
      )

      const textarea = screen.getByLabelText('描述')
      textarea.focus()

      // 父组件重新渲染会传入新的 onClose，旧实现会在 40ms 后把焦点拽回第一个输入框
      rerender(
        <Modal open onClose={vi.fn()}>
          <input aria-label="名称" />
          <textarea aria-label="描述" />
        </Modal>
      )
      act(() => {
        vi.advanceTimersByTime(60)
      })

      expect(textarea).toHaveFocus()
    } finally {
      vi.useRealTimers()
    }
  })
})

function ConfirmTrigger({ onResult }: { onResult: (value: boolean) => void }) {
  const confirm = useConfirm()
  return (
    <button
      type="button"
      onClick={() => {
        void confirm({ title: '删除这段影像？', message: '删除后无法恢复' }).then(onResult)
      }}
    >
      触发确认
    </button>
  )
}

describe('ConfirmProvider', () => {
  function setup() {
    const onResult = vi.fn()
    render(
      <ConfirmProvider>
        <ConfirmTrigger onResult={onResult} />
      </ConfirmProvider>
    )
    return onResult
  }

  it('点击确认返回 true', async () => {
    const onResult = setup()

    fireEvent.click(screen.getByRole('button', { name: '触发确认' }))
    expect(screen.getByRole('dialog', { name: '删除这段影像？' })).toBeInTheDocument()
    expect(screen.getByText('删除后无法恢复')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '确认' }))

    await waitFor(() => expect(onResult).toHaveBeenCalledWith(true))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('点击取消返回 false', async () => {
    const onResult = setup()

    fireEvent.click(screen.getByRole('button', { name: '触发确认' }))
    fireEvent.click(screen.getByRole('button', { name: '取消' }))

    await waitFor(() => expect(onResult).toHaveBeenCalledWith(false))
  })

  it('按 Esc 视为取消', async () => {
    const onResult = setup()

    fireEvent.click(screen.getByRole('button', { name: '触发确认' }))
    fireEvent.keyDown(document, { key: 'Escape' })

    await waitFor(() => expect(onResult).toHaveBeenCalledWith(false))
  })
})
