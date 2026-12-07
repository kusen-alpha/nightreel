const LOGIN_WINDOW = 10 * 60 * 1000
const LOGIN_MAX_ATTEMPTS = 8
const LOGIN_BLOCK = 5 * 60 * 1000

const attempts = new Map()

export function checkLoginRate(ip) {
  const now = Date.now()
  const record = attempts.get(ip)
  if (!record) return { blocked: false }
  if (record.blockedUntil && record.blockedUntil > now) {
    return { blocked: true, retryAfter: Math.ceil((record.blockedUntil - now) / 1000) }
  }
  if (now - record.first > LOGIN_WINDOW) {
    attempts.delete(ip)
    return { blocked: false }
  }
  if (record.count >= LOGIN_MAX_ATTEMPTS) {
    record.blockedUntil = now + LOGIN_BLOCK
    return { blocked: true, retryAfter: Math.ceil(LOGIN_BLOCK / 1000) }
  }
  return { blocked: false }
}

export function recordLoginFailure(ip) {
  const now = Date.now()
  const record = attempts.get(ip)
  if (!record || now - record.first > LOGIN_WINDOW) {
    attempts.set(ip, { count: 1, first: now, blockedUntil: 0 })
  } else {
    record.count += 1
  }
}

export function resetLoginRate(ip) {
  attempts.delete(ip)
}
