/** 统一兜底错误处理：把 multer 的常见错误翻译成可读信息 */
export function errorHandler(err, req, res, next) {
  console.error('Server error:', err.message)
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: '文件大小超过限制（最大 5GB）' })
  }
  if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ error: '上传字段不合法' })
  }
  if (err.message?.includes('不支持的文件类型')) {
    return res.status(400).json({ error: err.message })
  }
  res.status(500).json({ error: err.message || '服务器错误' })
}
