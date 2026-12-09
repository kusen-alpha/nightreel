import { describe, expect, it } from 'vitest'
import {
  FINISHED_RATIO,
  MIN_RECORD_SEC,
  isFinished,
  progressLabel,
  resumePosition,
  shouldRecord
} from '../src/utils/progress'
import { pickAmbientColor, rgbChannels } from '../src/utils/dominant-color'

describe('续播阈值', () => {
  it('不到 15 秒不算看过', () => {
    expect(shouldRecord(MIN_RECORD_SEC - 1, 120)).toBe(false)
    expect(shouldRecord(MIN_RECORD_SEC, 120)).toBe(true)
  })

  it('看到九成二以上算放完', () => {
    expect(isFinished(120 * FINISHED_RATIO, 120)).toBe(true)
    expect(isFinished(60, 120)).toBe(false)
    // 片尾只剩十秒也算看完，不用再从断点拖回去
    expect(isFinished(111, 120)).toBe(true)
  })

  it('没有时长的媒体不做判断', () => {
    expect(isFinished(30, 0)).toBe(false)
    expect(shouldRecord(30, 0)).toBe(false)
  })

  it('续播位置：看完的、太短的、没有进度的都返回 null', () => {
    expect(resumePosition(null)).toBeNull()
    expect(resumePosition({ positionSec: 60, durationSec: 120, completed: true })).toBeNull()
    expect(resumePosition({ positionSec: 5, durationSec: 120, completed: false })).toBeNull()
    expect(resumePosition({ positionSec: 60, durationSec: 120, completed: false })).toBe(60)
  })

  it('角标文案', () => {
    expect(progressLabel(754)).toBe('上次看到 12:34')
  })
})

describe('封面主色提取', () => {
  it('跳过纯黑与高光，取画面里真正的主色', () => {
    const pixels = [
      0, 0, 0, 255, // 纯黑，丢掉
      255, 255, 255, 255, // 纯白，丢掉
      200, 40, 50, 255, // 酒红
      190, 45, 55, 255 // 酒红
    ]
    const color = pickAmbientColor(pixels)
    expect(color).not.toBeNull()
    expect(color!.r).toBeGreaterThan(180)
    expect(color!.g).toBeLessThan(60)
    expect(rgbChannels(color!)).toBe(`${color!.r} ${color!.g} ${color!.b}`)
  })

  it('全是黑场时返回 null，交给调用方退回固定光晕', () => {
    expect(pickAmbientColor([0, 0, 0, 255, 2, 2, 2, 255])).toBeNull()
  })
})
