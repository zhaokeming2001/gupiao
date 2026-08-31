# 股息率盯盘（gupiao）

一个面向手机（iPhone/Android 均适配）的 A 股股息率监控 Web 应用：

- **实时盯盘**：7 只默认高股息股票 + 自选股，展示实时股价、涨跌、TTM 股息率
- **阈值提醒**：股息率达到 5% / 7% / 10% 时自动发送邮件提醒（支持可选短信网关）
- **财务查询**：输入任意 A 股代码，查询上市以来（通常 20 年以上）的年度财务数据

## 功能一览

### 1. 盯盘页（首页）

- 实时行情：腾讯行情接口，15 秒自动刷新，支持下拉刷新
- TTM 股息率 = 近 12 个月已实施每股分红 ÷ 最新价（东财分红数据，缓存 6 小时）
- 股息率标尺：0% / 5% / 7% / 10% 刻度，命中阈值自动高亮
- 自选股管理：顶部输入 6 位代码添加（支持 `601006`、`sh601006`、`601006.SH` 格式），卡片底部可移除
- 列表始终按 TTM 股息率从高到低排序
- 默认股票：大秦铁路、长江电力、陕西煤业、山东高速、宁波港、中国电信、中国石油

### 2. 阈值提醒

- 服务运行期间每 60 秒检查一次自选列表
- 股息率达到 5%、7%、10% 任一档，自动发送邮件（同一分钟多只股票触发会合并为一封）
- 同一股票同一阈值不会重复轰炸：股息率回落到“阈值 − 0.5%”以下再升破才会再次提醒
- 提醒状态保存在 `.data/alert-state.json`，服务重启不重发
- 新添加的自选股同样参与提醒

### 3. 财务数据页

- 输入股票代码，查询年度财务数据：
  - 营业总收入、主营收入
  - 经营活动现金流净额
  - 归母净利润、净利率、毛利率
  - 年末收盘价、年末总市值
- 数据覆盖上市以来最早可查年份（多数股票 20 年以上）
- 自带营收趋势柱状图、利润率折线图、CSV 导出
- 查询结果顶部显示该股票实时行情卡片（独立接口，不会改动盯盘自选）

## 技术栈

- Node.js >= 18（无数据库、无构建步骤）
- Express 4：静态资源 + JSON API
- 原生 HTML / CSS / JavaScript：PWA、深色模式、安全区适配、下拉刷新
- 数据源：腾讯行情接口、东方财富分红/年报/估值接口
- 邮件：nodemailer（SMTP）
- 进程管理：pm2（服务器部署）

## 目录结构

```text
gupiao/
├── server.js            # 服务入口：静态页 + API + 告警循环
├── config.js            # 配置（股票池、阈值、邮件/SMS）——已加入 .gitignore，不提交
├── lib/
│   ├── quote.js         # 腾讯实时行情
│   ├── dividend.js      # 东财分红数据（TTM 每股分红）
│   ├── finance.js       # 东财年度财务数据聚合
│   ├── notifier.js      # 邮件/SMS 通知与阈值状态机
│   └── watchlist.js     # 自选股持久化
├── public/
│   ├── index.html       # 盯盘页
│   ├── finance.html     # 财务数据页
│   ├── app.js           # 盯盘页逻辑
│   ├── finance.js       # 财务页逻辑
│   ├── styles.css       # 样式
│   └── manifest.webmanifest / icon.svg
├── scripts/
│   └── test-alert.js    # 邮件通道测试
└── .data/               # 运行数据（watchlist/alert-state，自动生成，不提交）
```

## 本地运行

```bash
npm install
npm start
```

- 本机访问：http://localhost:3000
- 手机访问：http://<电脑局域网IP>:3000（启动日志会打印）
- 手机 Safari 打开后“添加到主屏幕”，可全屏使用

## 配置说明

### 首次运行向导（推荐）

邮箱配置不再需要手动改代码：**首次启动且未配置邮箱时，打开页面会自动跳转到 `/setup.html`**，
填写以下信息即可：

- SMTP 服务器与端口（QQ 邮箱默认 `smtp.qq.com:465`）
- 发件邮箱、SMTP 授权码（QQ 邮箱：设置 → 账户 → 开启 SMTP → 生成授权码）
- 收件邮箱（多个用逗号分隔）
- 管理口令（可选，建议设置：之后修改邮箱配置需要输入，防止公网上的他人篡改）

点击“保存并发送测试邮件”：授权码验证成功才会保存，并会立即向收件邮箱发一封测试邮件。
配置保存在 `.data/settings.json`（已 `.gitignore`，不会进入代码仓库）。
已配置后仍可随时通过页面右上角 ⚙ 进入设置页修改（授权码留空则沿用原配置）。

### 手动编辑 config.js（可选）

高级配置（股票池、提醒阈值等）编辑 `config.js`（该文件含敏感信息，已被 `.gitignore` 排除）：

| 配置项 | 说明 |
| --- | --- |
| `stocks` | 默认股票池 |
| `thresholds` | 提醒阈值，默认 `[5, 7, 10]`（%） |
| `email` | SMTP 邮件：发件邮箱、授权码、收件人（QQ 邮箱用 `smtp.qq.com:465`） |
| `sms` | 可选短信网关：POST `{phone, subject, content}` 到 `sms.url` |
| `adminKey` | 远程测试提醒接口的密钥 |

验证邮件通道：

```bash
node scripts/test-alert.js
```

远程测试：`GET /api/test-alert?key=<adminKey>`

## API 一览

| 接口 | 说明 |
| --- | --- |
| `GET /api/stocks` | 盯盘列表（自选股，按股息率降序） |
| `GET /api/stock?code=601398` | 单只股票实时行情 + 股息率（不改自选） |
| `GET/POST/DELETE /api/watchlist` | 自选股查询 / 添加 / 移除 |
| `GET /api/finance?code=601398` | 年度财务数据 |
| `GET /api/config` | 前端配置（阈值、刷新间隔） |
| `GET /api/test-alert?key=...` | 发送测试提醒 |
| `GET /api/health` | 健康检查 |

## 服务器部署

以阿里云 ECS（Alibaba Cloud Linux）为例：

```bash
# 1. 安装 Node.js 与 pm2
dnf install -y nodejs
npm install -g pm2

# 2. 上传项目（本地打包 → scp），并确认 config.js 已上传
# 3. 安装依赖
cd /home/stock/gupiao
npm install --registry=https://registry.npmmirror.com

# 4. 启动并设置开机自启
pm2 start server.js --name gupiao
pm2 save
pm2 startup
```

阿里云控制台安全组需放行 TCP 3000（如使用 Nginx 反代则放行 80/443）。

更新版本：

```bash
pm2 restart gupiao
```

## 数据口径说明

- 股息率为税前 TTM：近 12 个月已实施分红之和 ÷ 现价
- 年末总市值：优先取东财历史总市值（2018 年起）；此前按“年末收盘价 × 当年年报股本”估算
- 银行等无历史股本数据的年份，年末总市值显示“—”
- 所有金额单位为人民币，年度财务数据按报告期归属年份

## 安全提示

- `config.js` 含邮箱授权码，已加入 `.gitignore`，请勿提交或外传
- 服务器建议：修改默认密码、使用 SSH 密钥登录、安装 fail2ban
- 定期执行 `dnf upgrade-minimal --security` 打安全补丁

## 免责声明

本项目仅用于个人学习与投资参考，数据来自公开接口，可能存在延迟或错误；
不构成任何投资建议。股市有风险，投资需谨慎。
