/**
 * 股票年度财务数据（东方财富）：
 *   营业总收入 / 主营收入 / 经营活动现金流净额 / 归母净利润 /
 *   净利率 / 毛利率 / 年末总市值（年末收盘价 × 当年年报股本）
 * 数据源缓存 6 小时。
 */
const F10_BASE = 'https://datacenter.eastmoney.com/securities/api/data/v1/get'
const DC_BASE = 'https://datacenter-web.eastmoney.com/api/data/v1/get'
const KLINE_URL = 'https://push2his.eastmoney.com/api/qt/stock/kline/get'
const TTL = 6 * 60 * 60 * 1000
const cache = new Map()

/** 归一化股票代码：支持 601006 / sh601006 / 601006.SH */
function normalizeCode(input) {
  const s = String(input || '').trim().toLowerCase().replace(/\s+/g, '')
  let m = s.match(/^(sh|sz|bj)?(\d{6})(?:\.(sh|sz|bj))?$/)
  if (!m) return null
  let mkt = m[1] || m[3] || ''
  const code = m[2]
  if (!mkt) mkt = /^6/.test(code) ? 'sh' : /^(0|3)/.test(code) ? 'sz' : /^(4|8|9)/.test(code) ? 'bj' : ''
  if (!mkt) return null
  return { code, mkt, secu: `${code}.${mkt.toUpperCase()}`, secid: mkt === 'sh' ? `1.${code}` : `0.${code}` }
}

async function f10(reportName, filter) {
  const url =
    F10_BASE +
    '?reportName=' + reportName +
    '&columns=ALL&pageNumber=1&pageSize=40&sortTypes=-1&sortColumns=REPORT_DATE&source=HSF10&client=PC&filter=' +
    encodeURIComponent(filter)
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://data.eastmoney.com/' }
  })
  if (!res.ok) throw new Error(`f10 ${reportName} ${res.status}`)
  const j = await res.json()
  if (!j.result || !Array.isArray(j.result.data)) throw new Error(`f10 ${reportName} 无数据`)
  return j.result.data
}

async function yearEndCloses(secid) {
  const url =
    KLINE_URL +
    `?secid=${secid}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f53&klt=101&fqt=0&beg=19900101&end=21000101&lmt=8000`
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })
  const j = await res.json()
  const klines = j.data && j.data.klines
  if (!Array.isArray(klines) || !klines.length) throw new Error('K线无数据')
  const byYear = {}
  for (const row of klines) {
    const [date, close] = row.split(',')
    byYear[date.slice(0, 4)] = Number(close)
  }
  return byYear
}

/**
 * 东财每日估值历史（2018 年起）：取每年最后一个交易日的总市值与总股本。
 * 银行等资产负债表接口无股本数据的股票，用这里的数据补年末总市值。
 */
async function valueAnalysisYears(code) {
  const url =
    DC_BASE +
    '?reportName=RPT_VALUEANALYSIS_DET' +
    '&columns=SECURITY_CODE,TRADE_DATE,TOTAL_MARKET_CAP,TOTAL_SHARES' +
    '&pageSize=6000&pageNumber=1&sortTypes=-1&sortColumns=TRADE_DATE&filter=' +
    encodeURIComponent(`(SECURITY_CODE="${code}")`)
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://data.eastmoney.com/' } })
  const j = await res.json()
  const rows = j.result && j.result.data
  if (!Array.isArray(rows) || !rows.length) return {}
  const byYear = {}
  for (const r of rows) {
    const y = r.TRADE_DATE.slice(0, 4)
    if (!byYear[y]) {
      byYear[y] = {
        mv: r.TOTAL_MARKET_CAP != null ? Number(r.TOTAL_MARKET_CAP) : null,
        shares: r.TOTAL_SHARES != null ? Number(r.TOTAL_SHARES) : null
      }
    }
  }
  return byYear
}

/** 取某年的年末股本：优先当年年报，缺失时向前取最近一年 */
function sharesByYear(balanceRows) {
  const byYear = {}
  for (const r of balanceRows) {
    const y = r.REPORT_DATE.slice(0, 4)
    if (r.SHARE_CAPITAL) byYear[y] = Number(r.SHARE_CAPITAL)
  }
  return byYear
}

async function getFinance(input) {
  const norm = normalizeCode(input)
  if (!norm) throw new Error('股票代码格式不正确，请输入 6 位代码，如 601006')

  const cached = cache.get(norm.code)
  if (cached && Date.now() - cached.at < TTL) return cached.data

  const yearFilter = `(SECUCODE="${norm.secu}")(REPORT_TYPE="年报")`
  const [mainRows, incomeRows, cashRows, balanceRows, closes, valueMv] = await Promise.all([
    f10('RPT_F10_FINANCE_MAINFINADATA', yearFilter).catch(() => []),
    f10('RPT_F10_FINANCE_GINCOME', yearFilter).catch(() => []),
    f10('RPT_F10_FINANCE_GCASHFLOW', yearFilter).catch(() => []),
    f10('RPT_F10_FINANCE_GBALANCE', yearFilter).catch(() => []),
    yearEndCloses(norm.secid).catch(() => ({})),
    valueAnalysisYears(norm.code).catch(() => ({}))
  ])

  if (!mainRows.length && !incomeRows.length) {
    throw new Error(`未找到 ${norm.secu} 的财务数据`)
  }

  const shares = sharesByYear(balanceRows)
  const byYear = {}

  const put = (year, key, value) => {
    if (value == null || !Number.isFinite(Number(value))) return
    if (!byYear[year]) byYear[year] = { year: Number(year) }
    byYear[year][key] = Number(value)
  }

  for (const r of mainRows) {
    const y = r.REPORT_DATE.slice(0, 4)
    put(y, 'revenue', r.TOTALOPERATEREVE)
    put(y, 'netProfit', r.PARENTNETPROFIT)
    put(y, 'netMargin', r.XSJLL)
    put(y, 'grossMargin', r.XSMLL)
    put(y, 'epsOcf', r.MGJYXJJE)
  }
  for (const r of incomeRows) {
    const y = r.REPORT_DATE.slice(0, 4)
    put(y, 'revenue', r.TOTAL_OPERATE_INCOME)
    put(y, 'mainRevenue', r.OPERATE_INCOME)
  }
  for (const r of cashRows) {
    const y = r.REPORT_DATE.slice(0, 4)
    put(y, 'ocf', r.NETCASH_OPERATE)
  }
  for (const y of Object.keys(shares)) put(y, 'shares', shares[y])

  const years = Object.values(byYear).map((r) => {
    // 缺失年份的股本：用最近一年的股本兜底
    if (!r.shares) {
      const y = r.year
      for (let i = y - 1; i >= y - 5; i--) {
        if (shares[i]) { r.shares = shares[i]; break }
      }
    }
    // 经营现金流缺失时用 每股经营现金流 × 股本 估算
    if (!r.ocf && r.epsOcf && r.shares) r.ocf = r.epsOcf * r.shares
    // 净利率缺失时计算
    if (r.netMargin == null && r.netProfit && r.revenue) r.netMargin = (r.netProfit / r.revenue) * 100
    const close = closes[r.year]
    const va = valueMv[r.year]
    // 股本缺失时用东财估值历史里的股本兜底
    if (!r.shares && va && va.shares) r.shares = va.shares
    // 总市值：优先东财历史总市值，其次 年末收盘价 × 年末股本
    const mv = va && va.mv ? va.mv : r.shares && close ? r.shares * close : null
    return {
      year: r.year,
      revenue: r.revenue != null ? Math.round(r.revenue) : null,
      mainRevenue: r.mainRevenue != null ? Math.round(r.mainRevenue) : null,
      ocf: r.ocf != null ? Math.round(r.ocf) : null,
      netProfit: r.netProfit != null ? Math.round(r.netProfit) : null,
      netMargin: r.netMargin != null ? round2(r.netMargin) : null,
      grossMargin: r.grossMargin != null ? round2(r.grossMargin) : null,
      yearEndClose: close != null ? round2(close) : null,
      yearEndMv: mv != null ? Math.round(mv) : null,
      mvSource: va && va.mv ? 'em' : r.shares && close ? 'calc' : null
    }
  }).sort((a, b) => b.year - a.year)

  const data = {
    code: norm.code,
    market: norm.mkt.toUpperCase(),
    name: (mainRows[0] || incomeRows[0] || {}).SECURITY_NAME_ABBR || norm.code,
    years,
    generatedAt: new Date().toISOString()
  }
  cache.set(norm.code, { at: Date.now(), data })
  return data
}

function round2(v) {
  return Math.round(v * 100) / 100
}

module.exports = { getFinance, normalizeCode }
