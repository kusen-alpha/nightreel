import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/services/api', () => ({
  api: {
    login: vi.fn(),
    verifyToken: vi.fn(),
    settings: { get: vi.fn(), update: vi.fn() }
  },
  setToken: vi.fn(),
  getToken: vi.fn(() => null),
  setUnauthorizedHandler: vi.fn()
}))

import Login from '../src/pages/Login'
import { DEFAULT_SETTINGS, useAppStore } from '../src/store/appStore'
import { api, setToken } from '../src/services/api'

const login = vi.mocked(api.login)
const mockedSetToken = vi.mocked(setToken)

function renderLogin() {
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Login />
    </MemoryRouter>
  )
}

function submitButton() {
  return screen.getByRole('button', { name: /进入放映厅|正在验证|正在开场/ })
}

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  vi.mocked(api.settings.get).mockResolvedValue({})
  useAppStore.setState({
    isAuthenticated: false,
    authChecked: true,
    authNotice: '',
    settings: DEFAULT_SETTINGS,
    settingsLoaded: false,
    privacyOn: false
  })
})

describe('Login', () => {
  it('密码为空时不能提交', () => {
    renderLogin()

    expect(submitButton()).toBeDisabled()
    expect(screen.getByLabelText('影院密码')).toHaveFocus()
  })

  it('输入密码后可以提交，并可切换明文', () => {
    renderLogin()
    const input = screen.getByLabelText('影院密码')

    fireEvent.change(input, { target: { value: 'secret' } })
    expect(submitButton()).toBeEnabled()
    expect(input).toHaveAttribute('type', 'password')

    fireEvent.click(screen.getByRole('button', { name: '显示密码' }))
    expect(input).toHaveAttribute('type', 'text')
  })

  it('登录成功保存令牌并进入开场状态', async () => {
    vi.useFakeTimers()
    login.mockResolvedValue({ token: 'jwt-token' })
    try {
      renderLogin()
      fireEvent.change(screen.getByLabelText('影院密码'), { target: { value: 'secret' } })
      fireEvent.click(submitButton())

      await act(async () => {
        await Promise.resolve()
        await Promise.resolve()
        await Promise.resolve()
      })

      expect(login).toHaveBeenCalledWith('secret')
      expect(mockedSetToken).toHaveBeenCalledWith('jwt-token')
      expect(screen.getByRole('button', { name: /正在开场/ })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('登录失败展示错误并清空密码', async () => {
    login.mockRejectedValue(new Error('密码错误'))
    renderLogin()
    const input = screen.getByLabelText('影院密码')

    fireEvent.change(input, { target: { value: 'wrong' } })
    fireEvent.click(submitButton())

    await waitFor(() => expect(screen.getByText('密码错误')).toBeInTheDocument())
    expect(input).toHaveValue('')
    expect(screen.getByRole('button', { name: /进入放映厅/ })).toBeInTheDocument()
  })

  it('展示自动锁定留下的提示', () => {
    useAppStore.setState({ authNotice: '长时间未操作，已自动锁定' })
    renderLogin()

    expect(screen.getByText('长时间未操作，已自动锁定')).toBeInTheDocument()
  })
})
