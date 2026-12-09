import { createContext, useCallback, useContext, useState } from 'react'
import type { ReactNode } from 'react'
import { Modal } from './Modal'

export interface ConfirmOptions {
  title: string
  message?: string
  confirmText?: string
  cancelText?: string
  tone?: 'default' | 'danger'
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>

const ConfirmContext = createContext<ConfirmFn | null>(null)

interface ConfirmState {
  options: ConfirmOptions
  resolve: (value: boolean) => void
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ConfirmState | null>(null)

  const confirm = useCallback<ConfirmFn>(
    options => new Promise<boolean>(resolve => setState({ options, resolve })),
    []
  )

  const settle = (value: boolean) => {
    state?.resolve(value)
    setState(null)
  }

  const tone = state?.options.tone === 'danger'

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal
        open={!!state}
        onClose={() => settle(false)}
        title={state?.options.title}
        size="sm"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => settle(false)}>
              {state?.options.cancelText || '取消'}
            </button>
            <button
              type="button"
              className={`btn ${tone ? 'btn-danger' : 'btn-primary'}`}
              onClick={() => settle(true)}
              data-autofocus
            >
              {state?.options.confirmText || '确认'}
            </button>
          </>
        }
      >
        {state?.options.message && (
          <p className="text-[var(--fs-md)] leading-relaxed text-[var(--text-2)]">{state.options.message}</p>
        )}
      </Modal>
    </ConfirmContext.Provider>
  )
}

export function useConfirm(): ConfirmFn {
  const context = useContext(ConfirmContext)
  if (!context) throw new Error('useConfirm 需要在 ConfirmProvider 内使用')
  return context
}
