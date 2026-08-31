const config = require('../config')

const API =
  'https://datacenter-web.eastmoney.com/api/data/v1/get?sortColumns=EX_DIVIDEND_DATE&sortTypes=-1&pageSize=30&pageNumber=1&reportName=RPT_SHAREBONUS_DET&columns=ALL&filter='

/** 东方财富分红记录 → 每股派息（元）。PRETAX_BONUS_RMB 为“每 10 股派 X 元”。 */
function dpsOf(record) {
  const v = Number(record.PRETAX_BONUS_RMB)
  return Number.isFinite(v) ? v / 10 : 0
}

async function fetchDividendHistory(code) {
  const filter = `(SECURITY_CODE="${code}")`
  const res = await fetch(API + encodeURIComponent(filter), {
    headers: {
      'User-Agent': 'Mozilla/5.0',
      Referer: 'https://data.eastmoney.com/'
    }
  })
  if (!res.ok) throw new Error(`dividend api ${res.status}`)
  const json = await res.json()
  if (!json.result || !Array.isArray(json.result.data)) return []
  return json.result.data
}

/** 计算近 12 个月（按除权除息日）累计每股分红与最新分红信息 */
function summarize(records, now = new Date()) {
  const cutoff = new Date(now)
  cutoff.setFullYear(cutoff.getFullYear() - 1)

  const withExDate = records
    .map((r) => ({ ...r, dps: dpsOf(r) }))
    .filter((r) => r.dps > 0)

  const recent = withExDate
    .filter((r) => r.EX_DIVIDEND_DATE)
    .sort((a, b) => new Date(b.EX_DIVIDEND_DATE) - new Date(a.EX_DIVIDEND_DATE))

  const ttmDps = recent
    .filter((r) => new Date(r.EX_DIVIDEND_DATE) >= cutoff)
    .reduce((sum, r) => sum + r.dps, 0)

  const latest = recent[0] || null
  return {
    ttmDps: round4(ttmDps),
    count: recent.filter((r) => new Date(r.EX_DIVIDEND_DATE) >= cutoff).length,
    latest: latest
      ? {
          reportDate: latest.REPORT_DATE ? latest.REPORT_DATE.slice(0, 10) : null,
          exDate: latest.EX_DIVIDEND_DATE ? latest.EX_DIVIDEND_DATE.slice(0, 10) : null,
          dps: round4(latest.dps),
          plan: latest.IMPL_PLAN_PROFILE || null
        }
      : null
  }
}

/** 供服务层使用：返回每只股票的 TTM 每股分红 */
async function getDividendInfo(stocks, now = new Date()) {
  const out = {}
  await Promise.all(
    stocks.map(async (s) => {
      try {
        const records = await fetchDividendHistory(s.code)
        out[s.code] = { source: 'auto', ...summarize(records, now) }
      } catch (err) {
        console.error(`[dividend] ${s.code} 获取失败:`, err.message)
        if (s.dpsOverride) {
          out[s.code] = {
            source: 'override',
            ttmDps: round4(Number(s.dpsOverride)),
            count: 1,
            latest: { dps: round4(Number(s.dpsOverride)), exDate: null, reportDate: null, plan: null }
          }
        } else {
          out[s.code] = { source: 'none', ttmDps: 0, count: 0, latest: null }
        }
      }
    })
  )
  return out
}

function round4(v) {
  return Math.round(v * 10000) / 10000
}

module.exports = { getDividendInfo }
