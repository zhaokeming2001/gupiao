const express = require('express')
const path = require('path')
const os = require('os')
const config = require('./config')
const { getQuotes } = require('./lib/quote')
const { getDividendInfo } = require('./lib/dividend')
const { runCheck, sendTestAlert } = require('./lib/notifier')
const { getFinance } = require('./lib/finance')
const watchlist = require('./lib/watchlist')
const settings = require('./lib/settings')

const app = express()
app.use(express.json())

// ---------- 数据缓存 ----------
const quoteCache = new Map()
const dividendCache = new Map()
const QUOTE_TTL = Math.max(5000, config.refreshIntervalMs || 15000)
const DIVIDEND_TTL = 6 * 60 * 60 * 1000 // 分红数据 6 小时缓存

async function getQuoteData(stock, force = false) {
  const c = quoteCache.get(stock.code)
  if (c && !force && Date.now() - c.at < QUOTE_TTL) return c.data
  const [q] = await getQuotes([stock])
  quoteCache.set(stock.code, { at: Date.now(), data: q })
  return q
}

async function getDividendData(stock, force = false) {
  const c = dividendCache.get(stock.code)
  if (c && !force && Date.now() - c.at < DIVIDEND_TTL) return c.data
  const d = await getDividendInfo([stock])
  dividendCache.set(stock.code, { at: Date.now(), data: d[stock.code] })
  return d[stock.code]
}

async function getSnapshot(forceQuote = false) {
  const stocks = watchlist.list()
  const rows = await Promise.all(
    stocks.map(async (s) => {
      const [q, d] = await Promise.all([getQuoteData(s, forceQuote), getDividendData(s)])
      const price = q.ok ? q.price : 0
      const ttmDps = Number(d.ttmDps) || 0
      return {
        ...q,
        name: s.name && s.name !== s.code ? s.name : q.name || s.code,
        ttmDps,
        dividendCount: d.count || 0,
        dividendSource: d.source,
        latestDividend: d.latest || null,
        yieldPct: price > 0 && ttmDps > 0 ? round2((ttmDps / price) * 100) : 0
      }
    })
  )
  // 股息率从高到低排序，无行情数据的排最后
  rows.sort((a, b) => {
    const ay = a.ok ? a.yieldPct : -1
    const by = b.ok ? b.yieldPct : -1
    return by - ay
  })
  return rows
}

function round2(v) {
  return Math.round(v * 100) / 100
}

// ---------- 告警循环 ----------
let alerting = false
async function alertTick() {
  if (alerting) return
  alerting = true
  try {
    const snap = await getSnapshot(true)
    const triggered = await runCheck(snap)
    if (triggered.length) {
      console.log(`[alert] 触发 ${triggered.length} 条提醒:`, triggered.map((t) => `${t.name}@${t.yieldPct}%`).join(', '))
    }
  } catch (err) {
    console.error('[alert] 检查失败:', err.message)
  } finally {
    alerting = false
  }
}

setInterval(alertTick, config.alertCheckIntervalMs || 60000)

// ---------- 首次运行：未配置邮箱时跳转设置页 ----------
app.get(['/', '/index.html', '/finance.html'], (req, res, next) => {
  if (!settings.isConfigured()) return res.redirect('/setup.html')
  next()
})

// ---------- HTTP 接口 ----------
app.use(express.static(path.join(__dirname, 'public')))

app.get('/api/stocks', async (_req, res) => {
  try {
    res.json({ ok: true, updatedAt: new Date().toISOString(), stocks: await getSnapshot() })
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message })
  }
})

app.get('/api/watchlist', (_req, res) => {
  res.json({ ok: true, stocks: watchlist.list() })
})

app.post('/api/watchlist', async (req, res) => {
  const n = watchlist.normalize(req.body && req.body.code)
  if (!n) return res.status(400).json({ ok: false, error: '股票代码格式不正确，请输入 6 位代码，如 601006' })
  try {
    const [q] = await getQuotes([{ code: n.code, mkt: n.mkt }])
    if (!q || !q.ok) return res.status(404).json({ ok: false, error: '未找到该股票代码，请检查后重试' })
    watchlist.add(n.code)
    const stocks = await getSnapshot(true)
    res.json({ ok: true, added: n.code, stocks })
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message })
  }
})

app.delete('/api/watchlist', async (req, res) => {
  const r = watchlist.remove(req.query.code)
  if (!r.ok) return res.status(400).json({ ok: false, error: r.error })
  const stocks = await getSnapshot(true)
  res.json({ ok: true, removed: r.code, stocks })
})

app.get('/api/finance', async (req, res) => {
  try {
    const code = String(req.query.code || '').trim()
    if (!code) return res.status(400).json({ ok: false, error: '请输入股票代码，如 601006' })
    const data = await getFinance(code)
    res.json({ ok: true, ...data })
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message })
  }
})

/** 单只股票的实时行情 + 股息率（不加入盯盘自选，仅供财务页展示） */
app.get('/api/stock', async (req, res) => {
  try {
    const n = watchlist.normalize(req.query.code)
    if (!n) return res.status(400).json({ ok: false, error: '股票代码格式不正确，请输入 6 位代码，如 601398' })
    const [q, d] = await Promise.all([
      getQuoteData({ code: n.code, mkt: n.mkt, name: n.code }, true),
      getDividendData({ code: n.code, mkt: n.mkt, name: n.code })
    ])
    const price = q.ok ? q.price : 0
    const ttmDps = Number(d.ttmDps) || 0
    res.json({
      ok: true,
      stock: {
        ...q,
        ttmDps,
        dividendCount: d.count || 0,
        dividendSource: d.source,
        latestDividend: d.latest || null,
        yieldPct: price > 0 && ttmDps > 0 ? round2((ttmDps / price) * 100) : 0
      }
    })
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message })
  }
})

app.get('/api/config', (_req, res) => {
  res.json({
    ok: true,
    thresholds: config.thresholds,
    refreshIntervalMs: QUOTE_TTL,
    adminKeySet: !!settings.effectiveAdminKey()
  })
})

app.get('/api/settings/status', (_req, res) => {
  res.json({ ok: true, ...settings.status() })
})

app.post('/api/settings/email', async (req, res) => {
  try {
    const adminKey = settings.effectiveAdminKey()
    if (adminKey && req.body.key !== adminKey) {
      return res.status(403).json({ ok: false, error: '管理口令不正确' })
    }
    const b = req.body || {}
    const user = String(b.user || '').trim()
    const to = String(b.to || '').trim()
    // 授权码留空且已配置过时，保留原授权码（便于只改收件人）
    const pass = String(b.pass || '').trim() || settings.effectiveEmail().pass || ''
    const ep = {
      host: String(b.host || '').trim() || 'smtp.qq.com',
      port: Number(b.port) || 465,
      user,
      pass,
      to
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(user)) {
      return res.status(400).json({ ok: false, error: '发件邮箱格式不正确' })
    }
    if (!to.split(',').map((s) => s.trim()).filter(Boolean).every((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s))) {
      return res.status(400).json({ ok: false, error: '收件邮箱格式不正确' })
    }
    // 保存前先发测试邮件验证授权码
    const t = await require('./lib/notifier').sendTestWith(ep)
    if (!t.ok) return res.status(400).json({ ok: false, error: '测试邮件发送失败，请检查邮箱和授权码：' + t.error })
    settings.saveEmail({ ...ep, enabled: true }, String(b.adminKey || '').trim())
    res.json({ ok: true, message: '配置成功，测试邮件已发送到 ' + to })
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message })
  }
})

app.get('/api/test-alert', async (req, res) => {
  if (!config.adminKey || config.adminKey === 'change-me-to-a-random-string') {
    return res.status(400).json({ ok: false, error: '请先在 config.js 中设置 adminKey' })
  }
  if (req.query.key !== config.adminKey) {
    return res.status(403).json({ ok: false, error: 'key 不正确' })
  }
  const result = await sendTestAlert()
  res.json({ ok: result.mail || result.sms, ...result })
})

app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }))

// ---------- 启动 ----------
app.listen(config.port, '0.0.0.0', () => {
  console.log(`\n股息率盯盘已启动`)
  console.log(`  本机访问:   http://localhost:${config.port}`)
  for (const iface of Object.values(os.networkInterfaces())) {
    for (const net of iface || []) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`  手机访问:   http://${net.address}:${config.port}`)
      }
    }
  }
  console.log('')
  alertTick()
})
