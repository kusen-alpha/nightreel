import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { mediaRatio } from '../utils/media'

interface RatioItem {
  width?: number | null
  height?: number | null
}

interface Options {
  maxCols?: number
  minItemWidth?: number
  gap?: number
}

/**
 * 真实宽高比瀑布流：把下一张放进当前最矮的列，
 * 比按序轮流分配更接近「视觉等高」，长图也不会把整列拉长。
 */
export function useMasonryColumns<T extends RatioItem>(items: T[], options: Options = {}) {
  const { maxCols = 4, minItemWidth = 240, gap = 12 } = options
  const [width, setWidth] = useState(0)
  const observerRef = useRef<ResizeObserver | null>(null)
  const listenerRef = useRef<(() => void) | null>(null)

  // 用回调 ref 而不是 useRef + effect：容器可能是条件渲染的，
  // 挂载的瞬间就要测量宽度，否则会一直停在单列。
  const containerRef = useCallback((node: HTMLDivElement | null) => {
    observerRef.current?.disconnect()
    observerRef.current = null
    if (listenerRef.current) {
      window.removeEventListener('resize', listenerRef.current)
      listenerRef.current = null
    }
    if (!node) return

    const measure = () => setWidth(node.clientWidth)
    measure()

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      listenerRef.current = measure
      return
    }

    const observer = new ResizeObserver(measure)
    observer.observe(node)
    observerRef.current = observer
  }, [])

  useEffect(() => {
    return () => {
      observerRef.current?.disconnect()
      if (listenerRef.current) window.removeEventListener('resize', listenerRef.current)
    }
  }, [])

  const { columns, columnCount } = useMemo(() => {
    // 窄屏强制单列，保证按时间倒序阅读的连贯性
    const count = width < 620
      ? 1
      : Math.max(1, Math.min(maxCols, Math.floor((width + gap) / (minItemWidth + gap))))

    const columnWidth = width > 0 ? (width - gap * (count - 1)) / count : 0
    const heights = new Array<number>(count).fill(0)
    const buckets: T[][] = Array.from({ length: count }, () => [])

    for (const item of items) {
      let target = 0
      for (let index = 1; index < count; index += 1) {
        if (heights[index] < heights[target]) target = index
      }
      buckets[target].push(item)
      heights[target] += (columnWidth || 1) * mediaRatio(item) + gap
    }

    return { columns: buckets, columnCount: count }
  }, [items, width, maxCols, minItemWidth, gap])

  return { containerRef, columns, columnCount }
}
