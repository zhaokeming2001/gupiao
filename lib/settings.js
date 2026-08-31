/**
 * 运行期设置（首次运行向导写入）：.data/settings.json
 * 优先级：settings.json > config.js；邮箱未配置时首次访问会跳转设置页。
 */
const fs = require('fs')
const path = require('path')
const config = require('../config')

const FILE = process.env.GUPIAO_SETTINGS_FILE || path.join(__dirname, '..', '.data', 'settings.json')
let cache = null

function load() {
  if (cache) return cache
  try {
    cache = JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}
  } catch {
    cache = {}
  }
  return cache
}

function effectiveEmail() {
  return { ...config.email, ...(load().email || {}) }
}

function effectiveAdminKey() {
  const k = load().adminKey || config.adminKey
  return k && k !== 'change-me-to-a-random-string' ? k : ''
}

function isConfigured() {
  const e = effectiveEmail()
  return !!(e.enabled !== false && e.user && e.pass && e.to)
}

function saveEmail(email, adminKey) {
  const s = load()
  s.email = email
  if (adminKey) s.adminKey = adminKey
  fs.mkdirSync(path.dirname(FILE), { recursive: true })
  fs.writeFileSync(FILE, JSON.stringify(s, null, 2))
  cache = s
}

function mask(v) {
  if (!v) return ''
  return v.length <= 4 ? '****' : v.slice(0, 2) + '****' + v.slice(-2)
}

function status() {
  const e = effectiveEmail()
  return {
    configured: isConfigured(),
    adminKeySet: !!effectiveAdminKey(),
    email: {
      host: e.host || '',
      port: e.port || 465,
      secure: e.secure !== false,
      user: e.user || '',
      to: e.to || '',
      passMasked: mask(e.pass)
    }
  }
}

module.exports = { load, effectiveEmail, effectiveAdminKey, isConfigured, saveEmail, status }
