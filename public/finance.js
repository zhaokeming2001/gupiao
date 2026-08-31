const $ = (sel) => document.querySelector(sel)

let currentData = null

const fmtYi = (v, digits = 2) => (v == null ? '—' : (v / 1e8).toFixed(digits))
const fmtPct = (v) => (v == null ? '—' : v.toFixed(2) + '%')
const fmtPrice = (v) => (v == null ? '—' : v.toFixed(2))

function showToast(msg) {
  const t = $('#toast')
  t.textContent = msg
  t.hidden = false
  clearTimeout(showToast._t)
  showToast._t = setTimeout(() => { t.hidden = true }, 2600)
}

function tableHtml(d) {
  const rows = d.years.map((r) => `
    <tr>
      <td class="year-cell">${r.year}</td>
      <td>${fmtYi(r.revenue)}</td>
      <td>${fmtYi(r.mainRevenue)}</td>
      <td>${fmtYi(r.ocf)}</td>
      <td>${fmtYi(r.netProfit)}</td>
      <td>${fmtPct(r.netMargin)}</td>
      <td>${fmtPct(r.grossMargin)}</td>
      <td>${fmtYi(r.yearEndMv)}</td>
      <td>${fmtPrice(r.yearEndClose)}</td>
    </tr>`).join('')
  return `
    <div class="card fresh finance-card">
      <div class="finance-head">
        <div>
          <div class="stock-name">${d.name}（${d.code}.${d.market}）</div>
          <div class="stock-code">共 ${d.years.length} 个年度 · ${d.years[d.years.length - 1].year} ~ ${d.years[0].year} · 单位：亿元</div>
        </div>
        <button id="csv-btn" class="csv-btn">导出 CSV</button>
      </div>
      <div class="chips">
        <span class="chip"><b>最新营收</b>${fmtYi(d.years[0].revenue)}</span>
        <span class="chip"><b>最新净利率</b>${fmtPct(d.years[0].netMargin)}</span>
        <span class="chip"><b>最新经营现金流</b>${fmtYi(d.years[0].ocf)}</span>
        <span class="chip"><b>年末总市值</b>${fmtYi(d.years[0].yearEndMv)}</span>
      </div>
      ${chartsHtml(d)}
      <div class="table-wrap">
        <table class="fin-table">
          <thead>
            <tr>
              <th>年份</th><th>营业总收入</th><th>主营收入</th><th>经营现金流</th>
              <th>归母净利润</th><th>净利率</th><th>毛利率</th><th>年末总市值</th><th>年末收盘价</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="footnote">数据来源：东方财富年报（按报告期归属年份）。年末总市值优先取东财历史总市值（2018 年起），此前年份按“年末收盘价 × 当年年报股本”估算；银行等无股本数据的年份显示 —。</p>
    </div>`
}

function chartsHtml(d) {
  const asc = [...d.years].reverse()
  const rev = asc.map((r) => r.revenue || 0)
  const net = asc.map((r) => r.netMargin ?? 0)
  const gross = asc.map((r) => r.grossMargin ?? 0)
  return `
    <div class="charts">
      <div class="chart-box">
        <div class="chart-title">营业总收入趋势（亿元）</div>
        ${barSvg(rev, asc.map((r) => r.year))}
      </div>
      <div class="chart-box">
        <div class="chart-title">利润率趋势（%）</div>
        ${lineSvg(net, gross, asc.map((r) => r.year))}
      </div>
    </div>`
}

function barSvg(values, labels) {
  const W = 320, H = 110, P = 6
  const max = Math.max(...values, 1)
  const bw = (W - P * 2) / values.length
  const bars = values.map((v, i) => {
    const h = Math.max(2, (v / max) * (H - 30))
    return `<rect x="${(P + i * bw + bw * 0.18).toFixed(1)}" y="${(H - 26 - h).toFixed(1)}" width="${(bw * 0.64).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="#1d4ed8" opacity="0.88"/>`
  }).join('')
  const lbl = labels.map((y, i) =>
    i % Math.ceil(labels.length / 6) === 0 || i === labels.length - 1
      ? `<text x="${(P + i * bw + bw / 2).toFixed(1)}" y="${H - 8}" font-size="8" fill="#9ca3af" text-anchor="middle">${String(y).slice(2)}</text>`
      : ''
  ).join('')
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="none">${bars}${lbl}</svg>`
}

function lineSvg(net, gross, labels) {
  const W = 320, H = 110, P = 6
  const max = Math.max(...net, ...gross, 1)
  const min = Math.min(...net, ...gross, 0)
  const range = max - min || 1
  const x = (i) => P + (i / (net.length - 1 || 1)) * (W - P * 2)
  const y = (v) => H - 22 - ((v - min) / range) * (H - 42)
  const path = (vals) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const lbl = labels.map((yr, i) =>
    i % Math.ceil(labels.length / 6) === 0 || i === labels.length - 1
      ? `<text x="${x(i).toFixed(1)}" y="${H - 8}" font-size="8" fill="#9ca3af" text-anchor="middle">${String(yr).slice(2)}</text>`
      : ''
  ).join('')
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="none">
    <path d="${path(net)}" fill="none" stroke="#1d4ed8" stroke-width="2"/>
    <path d="${path(gross)}" fill="none" stroke="#e8590c" stroke-width="2" stroke-dasharray="4 3"/>
    ${net.map((v, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="2" fill="#1d4ed8"/>`).join('')}
    ${lbl}
  </svg>`
}

async function search() {
  const code = $('#code-input').value.trim()
  if (!/^\d{6}$/.test(code.replace(/^[a-zA-Z]{2}/, '').replace(/\.(SH|SZ|BJ)$/i, ''))) {
    showToast('请输入 6 位股票代码')
    return
  }
  const area = $('#result-area')
  area.innerHTML = '<div class="error-card">正在获取财务数据，请稍候…</div>'
  try {
    const [res, quoteRes] = await Promise.all([
      fetch('/api/finance?code=' + encodeURIComponent(code)),
      fetch('/api/stock?code=' + encodeURIComponent(code)).catch(() => null)
    ])
    const j = await res.json()
    if (!j.ok) throw new Error(j.error || '查询失败')
    currentData = j
    let quoteHtml = ''
    if (quoteRes) {
      const qj = await quoteRes.json()
      if (qj.ok && qj.stock && qj.stock.ok) quoteHtml = quoteCardHtml(qj.stock)
    }
    area.innerHTML = quoteHtml + tableHtml(j)
    $('#csv-btn').addEventListener('click', exportCsv)
  } catch (err) {
    area.innerHTML = `<div class="error-card">查询失败：${err.message}</div>`
  }
}

function quoteCardHtml(s) {
  const chgCls = s.changePct > 0 ? 'up' : s.changePct < 0 ? 'down' : 'flat'
  const chgSign = s.changePct > 0 ? '+' : ''
  const level = s.yieldPct >= 10 ? 10 : s.yieldPct >= 7 ? 7 : s.yieldPct >= 5 ? 5 : 0
  const badges = [5, 7, 10]
    .map((t) => `<span class="badge t${t} ${s.yieldPct >= t ? 'hit' : ''}">${s.yieldPct >= t ? '✓' : ''}${t}%</span>`)
    .join('')
  const divInfo = s.dividendSource === 'none'
    ? '分红数据暂不可用'
    : `近12月分红 <span class="strong">¥${s.ttmDps.toFixed(4)}</span>`
  const exDate = s.latestDividend?.exDate ? `最近除权 ${s.latestDividend.exDate.slice(5)}` : s.latestDividend?.plan || ''
  const targets = [5, 7, 10]
    .map((t) => s.ttmDps > 0 ? `<span class="target t${t}">${t}% ¥${(s.ttmDps / (t / 100)).toFixed(2)}</span>` : '')
    .join('')
  return `
    <div class="card fresh quote-card">
      <div class="card-top">
        <div>
          <div class="stock-name">${s.name}</div>
          <div class="stock-code">${s.code} · 实时行情</div>
          <div class="badges">${badges}</div>
        </div>
        <div class="price-box">
          <div class="price ${chgCls}">¥${s.price.toFixed(2)}</div>
          <span class="chg ${chgCls}">${chgSign}${s.changePct.toFixed(2)}%</span>
        </div>
      </div>
      <div class="yield-box">
        <span class="yield-label">TTM 股息率</span>
        <span class="yield-value ${level >= 5 ? 'yield-' + level : ''}">${s.yieldPct.toFixed(2)}<span class="unit">%</span></span>
      </div>
      ${targets ? `<div class="target-row"><span class="target-label">提醒价位</span>${targets}</div>` : ''}
      <div class="meta-row">
        <span>${divInfo}</span>
        <span>${exDate}</span>
      </div>
    </div>`
}

function exportCsv() {
  if (!currentData) return
  const head = '年份,营业总收入(元),主营收入(元),经营现金流(元),归母净利润(元),净利率(%),毛利率(%),年末总市值(元),年末收盘价(元)'
  const rows = currentData.years.map((r) =>
    [r.year, r.revenue ?? '', r.mainRevenue ?? '', r.ocf ?? '', r.netProfit ?? '', r.netMargin ?? '', r.grossMargin ?? '', r.yearEndMv ?? '', r.yearEndClose ?? ''].join(',')
  )
  const blob = new Blob(['\ufeff' + [head, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${currentData.name}_${currentData.code}_财务数据.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}

$('#search-btn').addEventListener('click', search)
$('#code-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') search() })
