import { Router } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import db from '../db/index.js'
import { JWT_SECRET } from '../config.js'
import { authMiddleware } from '../middleware/auth.js'
import { MEDIA_COOKIE } from './files.js'
import { checkLoginRate, recordLoginFailure, resetLoginRate } from '../middleware/login-rate-limit.js'

const router = Router()

function setMediaCookie(res, token) {
  res.cookie(MEDIA_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000
  })
}

router.post('/login', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown'
    const rate = checkLoginRate(ip)
    if (rate.blocked) {
      return res.status(429).json({ error: `尝试次数过多，请 ${rate.retryAfter} 秒后再试` })
    }

    const { password } = req.body || {}
    if (!password) return res.status(400).json({ error: '请输入密码' })

    const user = await db.getUser('admin')
    if (!user) return res.status(401).json({ error: '用户不存在' })

    if (!bcrypt.compareSync(password, user.password)) {
      recordLoginFailure(ip)
      return res.status(401).json({ error: '密码错误' })
    }

    resetLoginRate(ip)
    const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: '7d' })
    setMediaCookie(res, token)
    res.json({ token })
  } catch (error) {
    console.error('Login error:', error)
    res.status(500).json({ error: '服务器错误' })
  }
})

router.post('/verify-token', authMiddleware, (req, res) => {
  // 老会话只有 localStorage token，这里补发媒体 Cookie，避免图片/视频 401
  const token = req.headers.authorization?.replace('Bearer ', '')
  if (token) setMediaCookie(res, token)
  res.json({ valid: true })
})

router.post('/logout', (req, res) => {
  res.clearCookie(MEDIA_COOKIE, { path: '/' })
  res.json({ success: true })
})

router.post('/change-password', authMiddleware, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {}
    const user = await db.getUserById(req.userId)
    if (!user) return res.status(404).json({ error: '用户不存在' })

    if (!bcrypt.compareSync(String(currentPassword || ''), user.password)) {
      return res.status(400).json({ error: '当前密码不正确' })
    }
    if (String(newPassword || '').length < 8) {
      return res.status(400).json({ error: '新密码至少需要 8 位' })
    }

    await db.updateUserPassword(req.userId, String(newPassword))
    res.json({ success: true })
  } catch (error) {
    console.error('Change password error:', error)
    res.status(500).json({ error: '修改密码失败' })
  }
})

export default router
