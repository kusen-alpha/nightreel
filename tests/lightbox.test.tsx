import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Lightbox } from '../src/pages/GalleryDetail'
import type { Media } from '../src/types'

function media(overrides: Partial<Media> & Pick<Media, 'id' | 'type' | 'url' | 'name'>): Media {
  return {
    galleryId: 'g1',
    thumbnail: null,
    favorite: false,
    caption: '',
    createdAt: 1774198532568,
    ...overrides
  }
}

const videoA = media({
  id: 'a',
  type: 'video',
  url: '/uploads/videos/a.mp4',
  name: '影片 A',
  thumbnail: '/uploads/thumbs/a.jpg'
})
const videoB = media({ id: 'b', type: 'video', url: '/uploads/videos/b.mp4', name: '影片 B' })
const imageA = media({ id: 'i1', type: 'image', url: '/uploads/images/a.jpg', name: '照片 A' })
const imageB = media({ id: 'i2', type: 'image', url: '/uploads/images/b.jpg', name: '照片 B' })

interface HarnessProps {
  items: Media[]
  autoPlayVideo?: boolean
  autoPlayNext?: boolean
  slideshowDefault?: boolean
  interval?: number
}

function Harness({
  items,
  autoPlayVideo = true,
  autoPlayNext = false,
  slideshowDefault = false,
  interval = 4
}: HarnessProps) {
  const [index, setIndex] = useState(0)
  return (
    <Lightbox
      items={items}
      index={index}
      cover={null}
      autoPlayVideo={autoPlayVideo}
      autoPlayNext={autoPlayNext}
      slideshowDefault={slideshowDefault}
      interval={interval}
      queueMode={false}
      onClose={() => undefined}
      onIndex={setIndex}
      onDelete={() => undefined}
      onSetCover={() => undefined}
      onToggleFavorite={() => undefined}
    />
  )
}

function dialogVideo() {
  const video = document.querySelector('[role="dialog"] video')
  if (!(video instanceof HTMLVideoElement)) throw new Error('灯箱里没有 video')
  return video
}

function dialogImage() {
  const image = document.querySelector('[role="dialog"] img')
  if (!(image instanceof HTMLImageElement)) throw new Error('灯箱里没有 img')
  return image
}

describe('Lightbox 视频生命周期', () => {
  it('打开影片时挂上地址并自动播放', () => {
    render(<Harness items={[videoA, videoB]} />)

    expect(dialogVideo().getAttribute('src')).toBe(videoA.url)
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled()
  })

  it('切换影片时复用同一个 video 元素，只替换地址', () => {
    render(<Harness items={[videoA, videoB]} />)
    const before = dialogVideo()

    fireEvent.click(screen.getByLabelText('下一张'))

    expect(dialogVideo()).toBe(before)
    expect(before.getAttribute('src')).toBe(videoB.url)
  })

  it('图片项隐藏 video 元素并清空其地址', () => {
    render(<Harness items={[imageA]} />)
    const video = dialogVideo()

    expect(video.className).toContain('hidden')
    expect(video.hasAttribute('src')).toBe(false)
    expect(dialogImage().getAttribute('src')).toBe(imageA.url)
  })

  it('关闭灯箱时卸载视频地址并暂停', () => {
    const { unmount } = render(<Harness items={[videoA]} />)
    const video = dialogVideo()
    expect(video.hasAttribute('src')).toBe(true)

    unmount()

    expect(video.hasAttribute('src')).toBe(false)
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled()
  })

  it('影片播完且开启自动续映时切到下一部', () => {
    render(<Harness items={[videoA, videoB]} autoPlayNext />)

    fireEvent(dialogVideo(), new Event('ended'))

    expect(dialogVideo().getAttribute('src')).toBe(videoB.url)
  })

  it('关闭自动续映时影片播完停留在当前部', () => {
    render(<Harness items={[videoA, videoB]} autoPlayNext={false} />)

    fireEvent(dialogVideo(), new Event('ended'))

    expect(dialogVideo().getAttribute('src')).toBe(videoA.url)
  })
})

describe('Lightbox 播放控制', () => {
  it('循环播放按钮让影片单曲循环，再点恢复', () => {
    render(<Harness items={[videoA, videoB]} />)
    const button = screen.getByLabelText('循环播放')

    expect(dialogVideo().loop).toBe(false)
    fireEvent.click(button)
    expect(dialogVideo().loop).toBe(true)
    expect(button.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(button)
    expect(dialogVideo().loop).toBe(false)
  })

  it('随机播放开启后仍能切到另一部，且不重复当前影片', () => {
    render(<Harness items={[videoA, videoB, imageA]} />)
    const button = screen.getByLabelText('随机播放')

    fireEvent.click(button)
    expect(button.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByLabelText('下一张'))
    expect(screen.queryByText('1 / 3')).toBeNull()
  })

  it('方向键上下也能切换影片', () => {
    render(<Harness items={[videoA, videoB]} />)

    fireEvent.keyDown(window, { key: 'ArrowDown' })
    expect(dialogVideo().getAttribute('src')).toBe(videoB.url)

    fireEvent.keyDown(window, { key: 'ArrowUp' })
    expect(dialogVideo().getAttribute('src')).toBe(videoA.url)
  })
})

describe('Lightbox 幻灯片轮播', () => {
  it('幻灯片模式下影片不会被固定秒数切走', () => {
    vi.useFakeTimers()
    try {
      render(<Harness items={[videoA, videoB]} slideshowDefault interval={2} />)

      act(() => {
        vi.advanceTimersByTime(8000)
      })

      expect(dialogVideo().getAttribute('src')).toBe(videoA.url)
    } finally {
      vi.useRealTimers()
    }
  })

  it('幻灯片模式下图片按设定间隔切换', () => {
    vi.useFakeTimers()
    try {
      render(<Harness items={[imageA, imageB]} slideshowDefault interval={2} />)

      act(() => {
        vi.advanceTimersByTime(2100)
      })

      expect(dialogImage().getAttribute('src')).toBe(imageB.url)
    } finally {
      vi.useRealTimers()
    }
  })
})
