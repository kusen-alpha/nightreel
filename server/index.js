import { createApp } from './app.js'
import { PORT } from './config.js'
import db from './db/index.js'

if (!process.env.JWT_SECRET) {
  console.warn('[security] 未设置 JWT_SECRET，本次启动使用临时密钥（重启后所有登录态失效）')
}

const app = createApp()
let server = null

async function startServer() {
  try {
    await db.initApp()
    server = app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`)
    })
  } catch (error) {
    console.error('Failed to start server:', error)
    process.exit(1)
  }
}

function gracefulShutdown(signal) {
  console.log(`\n${signal} received, flushing database...`)
  try {
    db.shutdown()
  } finally {
    if (server) {
      server.close(() => process.exit(0))
      setTimeout(() => process.exit(0), 3000).unref()
    } else {
      process.exit(0)
    }
  }
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'))
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
process.on('exit', () => db.shutdown())

startServer()
