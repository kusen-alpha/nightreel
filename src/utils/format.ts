/** 兼容秒级与毫秒级时间戳的历史数据 */
export function toDate(value: number | null | undefined): Date | null {
  if (!value) return null
  const ms = value > 1e12 ? value : value * 1000
  return new Date(ms)
}

export function formatDate(value: number | null | undefined): string {
  const date = toDate(value)
  if (!date) return ''
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
}

export function formatDateTime(value: number | null | undefined): string {
  const date = toDate(value)
  if (!date) return ''
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return ''
  const total = Math.round(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / Math.pow(1024, index)).toFixed(index === 0 ? 0 : 1)} ${units[index]}`
}

/** 时间轴用的年月标签，例如 2026.12 */
export function formatMonthLabel(value: number | null | undefined): string {
  const date = toDate(value)
  if (!date) return '未知时间'
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}`
}

