import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 开发代理目标默认指向本地后端；需要时用 VITE_PROXY_TARGET 覆盖
const DEV_SERVER = process.env.VITE_PROXY_TARGET || 'http://localhost:3001'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: DEV_SERVER,
        changeOrigin: true
      },
      '/uploads': {
        target: DEV_SERVER,
        changeOrigin: true
      }
    }
  }
})
