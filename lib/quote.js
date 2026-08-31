const config = require('../config')

const QUOTE_URL = 'https://qt.gtimg.cn/q='

/**
 * 腾讯行情字段（按 ~ 分割）：
 *   1 名称 | 2 代码 | 3 现价 | 4 昨收 | 5 今开 | 6 成交量(手)
 *   30 时间(yyyyMMddHHmmss) | 31 涨跌额 | 32 涨跌幅% | 33 最高 | 34 最低
 *   37 成交额(万) | 38 换手率% | 39 市盈率 | 45 总市值(亿) | 46 市净率
 */
function parseQuoteLine(line) {
  const m = line.match(/v_(\w+)="(.*)"/)
  if (!m) return null
  const p = m[2].split('~')
  if (p.length < 40) return null
  return {
    symbol: m[1],
    name: p[1],
    code: p[2],
    price: Number(p[3]),
    prevClose: Number(p[4]),
    open: Number(p[5]),
    volume: Number(p[6]),
    time: p[30] || '',
    change: Number(p[31]),
    changePct: Number(p[32]),
    high: Number(p[33]),
    low: Number(p[34]),
    amountWan: Number(p[37]),
    turnoverRate: Number(p[38]),
    pe: Number(p[39]),
    totalMv: Number(p[45]),
    pb: Number(p[46])
  }
}

async function fetchQuotes(codes) {
  const symbols = codes.map(({ mkt, code }) => `${mkt}${code}`)
  const res = await fetch(QUOTE_URL + symbols.join(','), {
    headers: { 'User-Agent': 'Mozilla/5.0' }
  })
  const buf = await res.arrayBuffer()
  const text = new TextDecoder('gbk').decode(buf)
  const quotes = {}
  for (const line of text.split('\n')) {
    const q = parseQuoteLine(line.trim())
    if (q) quotes[q.code] = q
  }
  return quotes
}

/** 对外统一入口：返回传入股票列表对应的行情快照 */
async function getQuotes(stocks = config.stocks) {
  const quotes = await fetchQuotes(stocks)
  return stocks.map((s) => {
    const q = quotes[s.code]
    if (!q) {
      return { code: s.code, name: s.name, ok: false }
    }
    return {
      ok: true,
      code: q.code,
      name: s.name && s.name !== s.code ? s.name : q.name,
      price: q.price,
      prevClose: q.prevClose,
      change: q.change,
      changePct: q.changePct,
      high: q.high,
      low: q.low,
      open: q.open,
      volume: q.volume,
      amountWan: q.amountWan,
      turnoverRate: q.turnoverRate,
      pe: q.pe,
      pb: q.pb,
      totalMv: q.totalMv,
      quoteTime: q.time,
      fetchedAt: new Date().toISOString()
    }
  })
}

module.exports = { getQuotes }
