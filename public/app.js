const $ = (sel) => document.querySelector(sel)

let CONFIG = { thresholds: [5, 7, 10], refreshIntervalMs: 15000 }
let timer = null
let countdown = 0
let lastCountdownAt = 0

const yieldLevel = (y) => {
  if (y >= 10) return 10
  if (y >= 7) return 7
  if (y >= 5) return 5
  return 0
}

function fmtTime(iso) {
  if (!iso) return '--'
  return new Date(iso).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function shNow() {
  const parts = {}
  for (const p of new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    hour12: false,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit'
  }).formatToParts(new Date())) {
    parts[p.type] = p.value
  }
  return {
    day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday),
    hm: Number(parts.hour) * 60 + Number(parts.minute)
  }
}

function marketStatus() {
  const now = shNow()
  const day = now.day
  if (day === 0 || day === 6) return { open: false, label: '休市' }
  const hm = now.hm
  const inMorning = hm >= 570 && hm <= 690      // 9:30 - 11:30
  const inAfternoon = hm >= 780 && hm <= 900    // 13:00 - 15:00
  const inCall = hm >= 555 && hm < 570          // 9:15 - 9:30 集合竞价
  return inMorning || inAfternoon
    ? { open: true, label: inMorning ? '交易中' : '交易中' }
    : inCall
      ? { open: false, label: '集合竞价' }
      : { open: false, label: hm < 555 || (hm > 690 && hm < 780) ? '午间休市' : '已收盘' }
}

function renderLegend() {
  const el = $('#legend')
  el.innerHTML = CONFIG.thresholds
    .map((t) => `<span class="tag t${t}">≥${t}% 提醒</span>`)
    .join('')
}

function cardHtml(s, animate) {
  const level = yieldLevel(s.yieldPct)
  const barPct = Math.min(100, (s.yieldPct / 10) * 100)
  const chgCls = s.changePct > 0 ? 'up' : s.changePct < 0 ? 'down' : 'flat'
  const chgSign = s.changePct > 0 ? '+' : ''
  const badges = CONFIG.thresholds
    .map((t) => {
      const hit = s.yieldPct >= t
      return `<span class="badge t${t} ${hit ? 'hit' : ''}">${hit ? '✓' : ''}${t}%</span>`
    })
    .join('')
  const marks = [5, 7, 10].map((m) => `<span class="bar-mark" style="left:${m * 10}%"></span>`).join('')
  const divInfo = s.dividendSource === 'none'
    ? '分红数据暂不可用'
    : `近12月分红 <span class="strong">¥${s.ttmDps.toFixed(4)}</span>`
  const exDate = s.latestDividend?.exDate
    ? `最近除权 ${s.latestDividend.exDate.slice(5)}`
    : s.latestDividend?.plan || ''
  const removeBtn = `
    <button class="remove-btn" data-code="${s.code}" data-name="${s.name}">移除自选</button>`
  const targets = CONFIG.thresholds
    .map((t) => s.ttmDps > 0 ? `<span class="target t${t}">${t}% ¥${(s.ttmDps / (t / 100)).toFixed(2)}</span>` : '')
    .join('')

  return `
    <article class="card${animate ? ' fresh' : ''}">
      <div class="card-top">
        <div>
          <div class="stock-name">${s.name}</div>
          <div class="stock-code">${s.code} · 沪A</div>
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
      <div class="bar-wrap">
        <div class="bar-fill" style="width:${barPct}%"></div>
        ${marks}
      </div>
      <div class="bar-labels"><span>0%</span><span>5%</span><span>7%</span><span>10%</span></div>
      <div class="meta-row">
        <span>${divInfo}</span>
        <span>${exDate}</span>
      </div>
      <div class="card-actions">${removeBtn}</div>
    </article>`
}

function render(stocks, animate = false) {
  const list = $('#stock-list')
  if (!stocks.length) {
    list.innerHTML = '<div class="error-card">暂无行情数据</div>'
    return
  }
  const html = stocks.map((s) => cardHtml(s, animate)).join('')
  if (animate || list.innerHTML !== html) {
    list.innerHTML = html
  }
  list.querySelectorAll('.remove-btn').forEach((btn) => {
    btn.addEventListener('click', () => removeStock(btn.dataset.code, btn.dataset.name))
  })
}

async function load(manual = false) {
  if (manual) $('#refresh-btn').classList.add('spinning')
  try {
    const [confRes, stockRes] = await Promise.all([
      fetch('/api/config').then((r) => r.json()),
      fetch('/api/stocks').then((r) => r.json())
    ])
    if (confRes.ok) {
      CONFIG = { ...CONFIG, ...confRes }
      renderLegend()
    }
    if (!stockRes.ok) throw new Error(stockRes.error || '接口异常')
    render(stockRes.stocks, manual || !$('#stock-list').children.length)
    const st = marketStatus()
    const pill = $('#market-status')
    pill.textContent = st.label
    pill.className = `pill ${st.open ? 'open' : 'closed'}`
    $('#last-updated').textContent = `更新于 ${fmtTime(stockRes.updatedAt)}`
  } catch (err) {
    showToast('加载失败：' + err.message)
  } finally {
    $('#refresh-btn').classList.remove('spinning')
    startTimer()
  }
}

function startTimer() {
  clearInterval(timer)
  countdown = Math.ceil(CONFIG.refreshIntervalMs / 1000)
  lastCountdownAt = Date.now()
  timer = setInterval(() => {
    const elapsed = Date.now() - lastCountdownAt
    countdown = Math.max(0, Math.ceil(CONFIG.refreshIntervalMs / 1000 - elapsed / 1000))
    if (countdown <= 0) load()
  }, 1000)
}

let toastTimer = null
function showToast(msg) {
  const t = $('#toast')
  t.textContent = msg
  t.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { t.hidden = true }, 2600)
}

// ---------- 下拉刷新 ----------
let touchStartY = 0
let pulling = false
const hint = document.createElement('div')
hint.className = 'pull-hint'

document.addEventListener('touchstart', (e) => {
  if (window.scrollY <= 0) {
    touchStartY = e.touches[0].clientY
    pulling = true
    if (!document.body.contains(hint)) document.body.prepend(hint)
  }
}, { passive: true })

document.addEventListener('touchmove', (e) => {
  if (!pulling) return
  const d = e.touches[0].clientY - touchStartY
  if (d > 10 && window.scrollY <= 0) {
    hint.textContent = d > 70 ? '松开刷新' : '下拉刷新'
  }
}, { passive: true })

document.addEventListener('touchend', (e) => {
  if (!pulling) return
  const d = e.changedTouches[0].clientY - touchStartY
  pulling = false
  hint.textContent = ''
  if (d > 70) load(true)
}, { passive: true })

$('#refresh-btn').addEventListener('click', () => load(true))
$('#add-btn').addEventListener('click', addStock)
$('#add-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') addStock() })

async function addStock() {
  const code = $('#add-code').value.trim()
  if (!code) { showToast('请输入股票代码'); return }
  if (!/^(sh|sz|bj)?\d{6}(\.(SH|SZ|BJ))?$/i.test(code)) {
    showToast('请输入正确的 6 位股票代码')
    return
  }
  try {
    const res = await fetch('/api/watchlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code })
    })
    const j = await res.json()
    if (!j.ok) throw new Error(j.error || '添加失败')
    $('#add-code').value = ''
    render(j.stocks, true)
    showToast(`已添加 ${j.added}，列表已按股息率排序`)
    refreshStatus(j.stocks)
  } catch (err) {
    showToast('添加失败：' + err.message)
  }
}

async function removeStock(code, name) {
  if (!confirm(`确定从盯盘列表移除 ${name}（${code}）吗？`)) return
  try {
    const res = await fetch('/api/watchlist?code=' + code, { method: 'DELETE' })
    const j = await res.json()
    if (!j.ok) throw new Error(j.error || '移除失败')
    render(j.stocks, true)
    showToast(`已移除 ${name}`)
    refreshStatus(j.stocks)
  } catch (err) {
    showToast('移除失败：' + err.message)
  }
}

function refreshStatus(stocks) {
  const st = marketStatus()
  const pill = $('#market-status')
  pill.textContent = st.label
  pill.className = `pill ${st.open ? 'open' : 'closed'}`
  $('#last-updated').textContent = `更新于 ${fmtTime(new Date().toISOString())}`
  startTimer()
}

load()
