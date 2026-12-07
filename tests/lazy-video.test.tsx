import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LazyVideo } from '../src/ui/primitives'
import { installIntersectionObserver, latestObserver } from './helpers/intersection-observer'

const SRC = '/uploads/videos/a.mp4#t=0.1'

function getVideo(container: HTMLElement) {
  const video = container.querySelector('video')
  if (!video) throw new Error('未渲染 video')
  return video
}

describe('LazyVideo', () => {
  beforeEach(() => {
    installIntersectionObserver()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('未进入视口时不挂载 src', () => {
    const { container } = render(<LazyVideo src={SRC} />)
    const video = getVideo(container)

    expect(video.hasAttribute('src')).toBe(false)
    expect(latestObserver().observe).toHaveBeenCalledWith(video)
  })

  it('进入视口后挂载 src', () => {
    const { container } = render(<LazyVideo src={SRC} />)
    const video = getVideo(container)

    act(() => latestObserver().trigger(true))

    expect(video.getAttribute('src')).toBe(SRC)
  })

  it('滚出视口后卸载 src，并暂停、重新 load 释放解码器', () => {
    const { container } = render(<LazyVideo src={SRC} />)
    const video = getVideo(container)

    act(() => latestObserver().trigger(true))

    act(() => latestObserver().trigger(false))

    expect(video.hasAttribute('src')).toBe(false)
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalledTimes(1)
    expect(HTMLMediaElement.prototype.load).toHaveBeenCalledTimes(1)
  })

  it('滚回视口后重新挂载 src', () => {
    const { container } = render(<LazyVideo src={SRC} />)
    const video = getVideo(container)

    act(() => latestObserver().trigger(true))
    act(() => latestObserver().trigger(false))
    act(() => latestObserver().trigger(true))

    expect(video.getAttribute('src')).toBe(SRC)
  })

  it('unloadOnExit 关闭时离开视口不卸载', () => {
    const { container } = render(<LazyVideo src={SRC} unloadOnExit={false} />)
    const video = getVideo(container)

    act(() => latestObserver().trigger(true))
    act(() => latestObserver().trigger(false))

    expect(video.getAttribute('src')).toBe(SRC)
  })

  it('src 变化时更新已挂载的地址', () => {
    const { container, rerender } = render(<LazyVideo src={SRC} />)
    const video = getVideo(container)

    act(() => latestObserver().trigger(true))
    rerender(<LazyVideo src="/uploads/videos/b.mp4#t=0.1" />)

    expect(video.getAttribute('src')).toBe('/uploads/videos/b.mp4#t=0.1')
  })
})
