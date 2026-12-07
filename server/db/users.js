import bcrypt from 'bcryptjs'
import { get, initDatabase, saveNow } from './connection.js'

export async function getUser(username) {
  await initDatabase()
  const row = get('SELECT * FROM users WHERE username = ?', [username])
  return row ? { id: row[0], username: row[1], password: row[2], createdAt: row[3] } : null
}

export async function getUserById(id) {
  await initDatabase()
  const row = get('SELECT * FROM users WHERE id = ?', [id])
  return row ? { id: row[0], username: row[1], password: row[2], createdAt: row[3] } : null
}

export async function updateUserPassword(id, newPassword) {
  const db = await initDatabase()
  const hashedPassword = bcrypt.hashSync(newPassword, 10)
  db.run('UPDATE users SET password = ? WHERE id = ?', [hashedPassword, id])
  saveNow()
  return true
}
