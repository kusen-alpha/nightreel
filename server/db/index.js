import { flush, initDatabase, migrateFromJson, shutdown } from './connection.js'
import * as users from './users.js'
import * as categories from './categories.js'
import * as galleries from './galleries.js'
import * as media from './media.js'
import * as settings from './settings.js'
import * as progress from './progress.js'

export * from './users.js'
export * from './categories.js'
export * from './galleries.js'
export * from './media.js'
export * from './settings.js'
export * from './progress.js'
export { flush, shutdown } from './connection.js'

/** 服务启动：建表/迁移 + 兼容旧版 JSON 数据 */
export async function initApp() {
  await initDatabase()
  await migrateFromJson()
}

export default {
  initApp,
  shutdown,
  flush,
  ...users,
  ...categories,
  ...galleries,
  ...media,
  ...settings,
  ...progress
}
