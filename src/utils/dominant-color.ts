/**
 * 从缩略图上取一个「环境主色」：丢掉近黑与近白，按饱和度加权求平均，
 * 拿到的是画面里真正有存在感的那点颜色，用来给灯箱和详情页打光。
 */
export interface Rgb {
  r: number
  g: number
  b: number
}

export function pickAmbientColor(pixels: Uint8ClampedArray | number[]): Rgb | null {
  let r = 0
  let g = 0
  let b = 0
  let weightSum = 0

  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const pr = pixels[i]
    const pg = pixels[i + 1]
    const pb = pixels[i + 2]
    const max = Math.max(pr, pg, pb)
    const min = Math.min(pr, pg, pb)
    const light = (max + min) / 2 / 255
    // 纯黑与高光都不代表画面情绪
    if (light < 0.08 || light > 0.92) continue
    const sat = max === 0 ? 0 : (max - min) / max
    const weight = 0.2 + sat
    r += pr * weight
    g += pg * weight
    b += pb * weight
    weightSum += weight
  }

  if (!weightSum) return null
  return {
    r: Math.round(r / weightSum),
    g: Math.round(g / weightSum),
    b: Math.round(b / weightSum)
  }
}

/** 输出成 CSS 变量用的三通道：rgb(var(--ambient) / 0.35) */
export function rgbChannels({ r, g, b }: Rgb) {
  return `${r} ${g} ${b}`
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('缩略图加载失败'))
    image.src = src
  })
}

/** 同源缩略图可以直接读像素；跨域或读不到时返回 null，由调用方退回固定光晕 */
export async function extractAmbientColor(src: string): Promise<Rgb | null> {
  if (!src || typeof document === 'undefined') return null
  try {
    const image = await loadImage(src)
    const size = 24
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(image, 0, 0, size, size)
    return pickAmbientColor(ctx.getImageData(0, 0, size, size).data)
  } catch {
    return null
  }
}
