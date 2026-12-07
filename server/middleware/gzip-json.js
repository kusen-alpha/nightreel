import zlib from 'zlib'

const MIN_SIZE = 1024

/**
 * 轻量 gzip：只压缩 JSON，文本类响应体积通常能降 70% 以上。
 * 不引入额外依赖，避免安装原生包。
 */
export function gzipJson(req, res, next) {
  if (!String(req.headers['accept-encoding'] || '').includes('gzip')) return next()

  const json = res.json.bind(res)
  res.json = body => {
    let payload
    try {
      payload = Buffer.from(JSON.stringify(body))
    } catch {
      return json(body)
    }
    if (payload.length < MIN_SIZE) return json(body)

    zlib.gzip(payload, (error, compressed) => {
      if (error) return json(body)
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Content-Encoding', 'gzip')
      res.setHeader('Vary', 'Accept-Encoding')
      res.setHeader('Content-Length', compressed.length)
      res.end(compressed)
    })
  }
  next()
}
