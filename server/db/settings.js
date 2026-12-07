import { all, initDatabase, tx } from './connection.js'

export async function getSettings() {
  await initDatabase()
  const settings = {}
  for (const row of all('SELECT key, value FROM settings')) {
    try {
      settings[row[0]] = JSON.parse(row[1])
    } catch {
      settings[row[0]] = row[1]
    }
  }
  return settings
}

export async function updateSettings(patch) {
  const db = await initDatabase()
  const entries = Object.entries(patch || {})
  if (!entries.length) return getSettings()

  tx(() => {
    for (const [key, value] of entries) {
      db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, JSON.stringify(value)])
    }
  })
  return getSettings()
}

export async function updateSetting(key, value) {
  await updateSettings({ [key]: value })
  return true
}
