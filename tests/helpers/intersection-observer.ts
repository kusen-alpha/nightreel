import { vi } from 'vitest'

type Callback = (entries: IntersectionObserverEntry[], observer: IntersectionObserver) => void

/** 可手动触发进/出视口的 IntersectionObserver 替身 */
export class MockIntersectionObserver {
  static instances: MockIntersectionObserver[] = []

  readonly root: Element | null = null
  readonly rootMargin: string
  readonly thresholds: ReadonlyArray<number> = []
  observe = vi.fn()
  unobserve = vi.fn()
  disconnect = vi.fn()
  takeRecords = vi.fn((): IntersectionObserverEntry[] => [])

  constructor(
    private readonly callback: Callback,
    options?: IntersectionObserverInit
  ) {
    this.rootMargin = options?.rootMargin ?? '0px'
    MockIntersectionObserver.instances.push(this)
  }

  trigger(isIntersecting: boolean) {
    this.callback(
      [{ isIntersecting } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver
    )
  }
}

export function installIntersectionObserver() {
  MockIntersectionObserver.instances = []
  vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)
}

export function latestObserver() {
  const observer = MockIntersectionObserver.instances[MockIntersectionObserver.instances.length - 1]
  if (!observer) throw new Error('IntersectionObserver 尚未创建')
  return observer
}
