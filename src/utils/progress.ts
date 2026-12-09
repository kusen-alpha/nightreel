import { formatDuration } from './format'

/** 看完的比例：到这里就算这一场放完了，不再续播 */
export const FINISHED_RATIO = 0.92
/** 少于这个秒数不记录，避免刚点开就被当成看过 */
export const MIN_RECORD_SEC = 15
/** 只剩这么多秒时也没必要续播，直接当作看完 */
export const TAIL_SEC = 10

/** 真正「看完」而不是中途退出 */
export function isFinished(positionSec: number, durationSec: number) {
  if (!durationSec || durationSec <= 0) return false
  return positionSec / durationSec >= FINISHED_RATIO || durationSec - positionSec <= TAIL_SEC
}

/** 要不要落一条观看记录 */
export function shouldRecord(positionSec: number, durationSec: number) {
  if (!durationSec || durationSec <= 0) return false
  return positionSec >= MIN_RECORD_SEC && !isFinished(positionSec, durationSec)
}

/**
 * 续播位置：没有进度、已看完、或只看了开头几秒都返回 null，
 * 让灯箱从片头开始放，而不是莫名其妙跳到中途。
 */
export function resumePosition(progress?: { positionSec: number; durationSec: number; completed: boolean } | null) {
  if (!progress || progress.completed) return null
  const { positionSec, durationSec } = progress
  if (!shouldRecord(positionSec, durationSec)) return null
  return positionSec
}

/** 卡片上的角标文案：上次看到 12:34 */
export function progressLabel(positionSec: number) {
  const text = formatDuration(positionSec)
  return text ? `上次看到 ${text}` : ''
}
