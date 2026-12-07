/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 后端 API 前缀，默认同源 /api；前后端分离部署时可指向完整地址 */
  readonly VITE_API_BASE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
