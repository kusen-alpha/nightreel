import { useEffect, useRef, useState } from 'react'
import { extractAmbientColor, rgbChannels } from '../utils/dominant-color'

// 同一张缩略图只算一次；超出上限就从头丢，避免长时间浏览把内存堆起来
const cache = new Map<string, string | null>()
const CACHE_LIMIT = 80

function remember(src: string, value: string | null) {
  cache.set(src, value)
  if (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value
    if (oldest) cache.delete(oldest)
  }
}

/**
 * 取当前画面的环境主色，返回可直接塞进 style 的 `--ambient` 通道值。
 * 关掉环境光或取色失败时返回 null，调用方退回固定酒红光晕。
 */
export function useAmbientColor(src: string | null | undefined, enabled = true): string | null {
  const [channels, setChannels] = useState<string | null>(() =>
    src && enabled && cache.has(src) ? cache.get(src) ?? null : null
  )
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    if (!src || !enabled) {
      setChannels(null)
      return
    }
    if (cache.has(src)) {
      setChannels(cache.get(src) ?? null)
      return
    }

    let cancelled = false
    void extractAmbientColor(src).then(color => {
      const value = color ? rgbChannels(color) : null
      remember(src, value)
      if (!cancelled) setChannels(value)
    })
    return () => {
      cancelled = true
    }
  }, [src, enabled])

  return channels
}
