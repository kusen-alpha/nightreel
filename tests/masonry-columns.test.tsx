import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useMasonryColumns } from '../src/hooks/useMasonryColumns'

interface Item {
  id: string
  width?: number | null
  height?: number | null
}

interface Options {
  maxCols?: number
  minItemWidth?: number
  gap?: number
}

function Grid({ items, options }: { items: Item[]; options?: Options }) {
  const { containerRef, columns, columnCount } = useMasonryColumns(items, options)
  return (
    <div ref={containerRef} data-testid="grid" data-columns={columnCount}>
      {columns.map((column, columnIndex) =>
        column.map(item => <span key={item.id} data-col={columnIndex} data-id={item.id} />)
      )}
    </div>
  )
}

function mockContainerWidth(value: number) {
  return vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(value)
}

function columnOf(id: string) {
  return document.querySelector(`[data-id="${id}"]`)?.getAttribute('data-col')
}

function idsInColumn(index: number) {
  return Array.from(document.querySelectorAll(`[data-col="${index}"]`)).map(node =>
    node.getAttribute('data-id')
  )
}

/** 高宽比 2 的竖图，方便验证高度累加 */
function tall(id: string): Item {
  return { id, width: 100, height: 200 }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useMasonryColumns', () => {
  it('宽屏按最小列宽均分列数', () => {
    mockContainerWidth(1000)

    render(<Grid items={[tall('a'), tall('b'), tall('c'), tall('d')]} />)

    expect(screen.getByTestId('grid').getAttribute('data-columns')).toBe('4')
  })

  it('窄屏强制单列，保证时间倒序阅读连贯', () => {
    mockContainerWidth(500)

    render(<Grid items={[tall('a'), tall('b')]} />)

    expect(screen.getByTestId('grid').getAttribute('data-columns')).toBe('1')
    expect(idsInColumn(0)).toEqual(['a', 'b'])
  })

  it('maxCols 限制列数上限', () => {
    mockContainerWidth(2000)

    render(<Grid items={[tall('a')]} options={{ maxCols: 2 }} />)

    expect(screen.getByTestId('grid').getAttribute('data-columns')).toBe('2')
  })

  it('每张图放进当前最矮的列', () => {
    mockContainerWidth(700)

    render(
      <Grid
        items={[
          { id: 'tall', width: 100, height: 500 },
          { id: 'b', width: 100, height: 100 },
          { id: 'c', width: 100, height: 100 }
        ]}
      />
    )

    expect(screen.getByTestId('grid').getAttribute('data-columns')).toBe('2')
    expect(columnOf('tall')).toBe('0')
    expect(columnOf('b')).toBe('1')
    expect(columnOf('c')).toBe('1')
  })

  it('容器尺寸变化后重新分配列数', () => {
    const width = mockContainerWidth(1000)

    render(<Grid items={[tall('a')]} />)
    expect(screen.getByTestId('grid').getAttribute('data-columns')).toBe('4')

    width.mockReturnValue(500)
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })

    expect(screen.getByTestId('grid').getAttribute('data-columns')).toBe('1')
  })

  it('空列表仍然返回完整列结构', () => {
    mockContainerWidth(1000)

    render(<Grid items={[]} />)

    expect(screen.getByTestId('grid').getAttribute('data-columns')).toBe('4')
    expect(document.querySelectorAll('[data-id]')).toHaveLength(0)
  })
})
