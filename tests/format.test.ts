import { describe, expect, it } from 'vitest'
import {
  formatBytes,
  formatDate,
  formatDateTime,
  formatDuration,
  formatMonthLabel,
  toDate
} from '../src/utils/format'

/** 固定成 2026-12-07 15:04:05，避免依赖运行机器的当前时间 */
const DEC_7_2026 = new Date(2026, 11, 7, 15, 4, 5).getTime()

describe('toDate', () => {
  it('空值统一返回 null', () => {
    expect(toDate(null)).toBeNull()
    expect(toDate(undefined)).toBeNull()
    expect(toDate(0)).toBeNull()
  })

  it('秒级时间戳换算成毫秒', () => {
    expect(toDate(1774198532)?.getTime()).toBe(1774198532000)
  })

  it('毫秒时间戳原样使用', () => {
    expect(toDate(DEC_7_2026)?.getTime()).toBe(DEC_7_2026)
  })
})

describe('formatDate', () => {
  it('按年月日格式输出', () => {
    expect(formatDate(DEC_7_2026)).toBe('2026/12/07')
  })

  it('没有时间时返回空串', () => {
    expect(formatDate(null)).toBe('')
  })
})

describe('formatDateTime', () => {
  it('按年月日时分格式输出', () => {
    expect(formatDateTime(DEC_7_2026)).toBe('2026/12/07 15:04')
  })

  it('没有时间时返回空串', () => {
    expect(formatDateTime(undefined)).toBe('')
  })
})

describe('formatDuration', () => {
  it('缺省或非正数不显示时长', () => {
    expect(formatDuration(null)).toBe('')
    expect(formatDuration(0)).toBe('')
    expect(formatDuration(-3)).toBe('')
  })

  it('不足一小时只显示分秒', () => {
    expect(formatDuration(65)).toBe('1:05')
  })

  it('超过一小时显示时分秒', () => {
    expect(formatDuration(3725)).toBe('1:02:05')
  })

  it('秒数四舍五入后再进位', () => {
    expect(formatDuration(59.6)).toBe('1:00')
  })
})

describe('formatBytes', () => {
  it('零字节显示 0 B', () => {
    expect(formatBytes(0)).toBe('0 B')
  })

  it('字节数不带小数', () => {
    expect(formatBytes(512)).toBe('512 B')
  })

  it('按 1024 进制进位并保留一位小数', () => {
    expect(formatBytes(1024)).toBe('1.0 KB')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB')
    expect(formatBytes(5 * 1024 ** 3)).toBe('5.0 GB')
  })

  it('超大体积最多停留在 GB', () => {
    expect(formatBytes(1024 ** 4)).toBe('1024.0 GB')
  })
})

describe('formatMonthLabel', () => {
  it('输出年.月标签', () => {
    expect(formatMonthLabel(DEC_7_2026)).toBe('2026.12')
  })

  it('月份补足两位', () => {
    expect(formatMonthLabel(new Date(2026, 0, 15).getTime())).toBe('2026.01')
  })

  it('没有时间时显示未知时间', () => {
    expect(formatMonthLabel(null)).toBe('未知时间')
  })
})
