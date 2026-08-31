/**
 * 自选股列表：首次启动从 config.stocks 初始化，后续增删持久化到 .data/watchlist.json
 */
const fs = require('fs')
const path = require('path')
const config = require('../config')

const FILE = path.join(__dirname, '..', '.data', 'watchlist.json')
const cache = new Map()

/** 归一化：601006 / sh601006 / 601006.SH → {code, mkt, name} */
function normalize(input) {
  const s = String(input || '').trim().toLowerCase().replace(/\s+/g, '')
  const m = s.match(/^(sh|sz|bj)?(\d{6})(?:\.(sh|sz|bj))?$/)
  if (!m) return null
  let mkt = m[1] || m[3] || ''
  const code = m[2]
  if (!mkt) mkt = /^6/.test(code) ? 'sh' : /^(0|3)/.test(code) ? 'sz' : /^(4|8|9)/.test(code) ? 'bj' : ''
  if (!mkt) return null
  return { code, mkt, name: code }
}

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'))
    if (Array.isArray(raw)) return raw
  } catch { /* 首次运行 */ }
  return config.stocks.map((s) => ({ code: s.code, mkt: s.mkt || 'sh', name: s.name || s.code }))
}

function save(list) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true })
  fs.writeFileSync(FILE, JSON.stringify(list, null, 2))
}

function list() {
  if (!cache.has('list')) cache.set('list', load())
  return cache.get('list')
}

function add(input) {
  const n = normalize(input)
  if (!n) return { error: '股票代码格式不正确，请输入 6 位代码，如 601006' }
  const cur = list()
  if (cur.some((s) => s.code === n.code)) return { ok: true, item: n, exists: true }
  cur.push(n)
  save(cur)
  cache.set('list', cur)
  return { ok: true, item: n, exists: false }
}

function remove(code) {
  const c = String(code || '').replace(/\D/g, '')
  if (!/^\d{6}$/.test(c)) return { error: '股票代码格式不正确' }
  const cur = list().filter((s) => s.code !== c)
  save(cur)
  cache.set('list', cur)
  return { ok: true, code: c }
}

module.exports = { list, add, remove, normalize }
