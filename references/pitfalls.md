# 16 条实战坑与解法

> 全部来自 23 支片的真实重录。遇到"录出来不对"，先在这里找。

| # | 现象 | 根因 | 解法 |
| --- | --- | --- | --- |
| 1 | 登录第一次卡 20 秒、接口 500 | 后端连接池（Redis/DB）首连超时 | 录制前先 `fetch` 一次登录接口预热（`warmupAuth`）；不要用"重试登录"掩盖 |
| 2 | 页面加载超时/白屏很久 | 首屏同步加载第三方脚本（地图/统计 SDK） | `launch({blockThirdParty:true})` 默认拦截已知阻塞域名；也可自己 `context.route` 拦 |
| 3 | 画面里出现 `Request failed with status code 404` | 系统级错误直接弹英文 toast | `launch` 默认 `hide404Toasts`（只隐藏含 404 的） |
| 4 | 登录后 URL 闪 `/login?redirect=...` | 登录后路由回跳 | 等"登录后才有的元素"（导航/用户名），**不要等 URL** |
| 5 | 统计卡一片 0 | 接口未返回时先渲染 0 | `waitStatData(page, '.stat-card-pretty')` 等首卡数字 > 0；否则先别录 |
| 6 | 表格首屏 0 条 | 同上 | 等 `#pane-task .el-table__body tr` 出现再高亮 |
| 7 | 筛选输入后按回车没反应 | 部分页面只认"查询"按钮 | 统一 `fill → press('Enter') → 点查询 → 等首行命中目标值` |
| 8 | 点"去处理"偶发不跳转 | 移动端点击热区/事件冒泡 | 点击后校验 URL；未跳转则直连详情 URL（片子里表现为一次跳转） |
| 9 | 详情抽屉触发 AI 助手，挡住操作列 | 右下角浮层抢点击 | 每次导航后 `killAI()`；抽屉内优先 `Escape` 或"关闭"按钮 |
| 10 | "工单临期提醒"弹窗随机遮挡 | 业务提醒弹层 | 页面内 `setInterval` 自动点「稍后查看」；或录制前清掉临期测试数据 |
| 11 | 段首 2–10 秒是空白/上一页 | 导航写在段首 | 把导航放在**上一段 run 的末尾**（两段之间），下一段开场即目标页 |
| 12 | 小屏字幕溢出、徽标压住底部 tab | overlay 基础规则覆盖了媒体查询 | 小屏规则必须带 `!important`；`#__t_spot_label` 在小屏直接隐藏 |
| 13 | 双 iframe 同屏，右侧 PC 被压成 300px | flex 纵向布局里 `flex:1` 只作用于高度 | iframe 容器给 `width:100%` |
| 14 | 录到一半跳登录页 | 重新部署/超时导致会话失效 | 重新跑登录脚本刷新 `storageState`，整支重录 |
| 15 | 画面里两条字幕，一大一小 | 烧进画面的字幕条 + 播放器加载 `.srt` | 默认不烧字幕（`teach.caption` 只写 srt）；要硬字幕就 `burnCaption(page,true)` 且不再给播放器 srt，二者只留一个 |
| 16 | 越到后面声画越不对，片尾能差 1~2 秒 | 音频按"计划时长"拼，实际每段都比计划长几十~几百毫秒，误差累积；裁头又写死 `+0.40s` | 段落 `start/end` 用墙钟实测（`createSegmenter` 已内置）；裁头用「闪光起点 + 实测 lead」；交付前跑 `verify-sync.mjs` 看偏差范围 |

## 追加经验

- **菜单文字重复**：`.el-menu-item:visible` 可能同时匹配正文里的同名文字，优先限定容器（`#pane-task`、`.query-card__form`）。
- **两个页签同存 DOM**：如检查任务页的"检查任务/检查模板"，必须限定 `#pane-task` / `#pane-template`，否则表头/行数会算成两倍。
- **同名按钮**：新建任务弹窗有"保存/保存并新增/保存并分发"，`getByRole('button',{name:'保存',exact:true})` 才唯一。
- **中文输入**：`page.keyboard.type` 打不出中文，必须 `insertText`（`typeHuman` 已处理）。
- **下拉开合抖动**：`selectOption` 自带重试；仍失败时先 `clickHuman` 点开、`sleep(900)`、再点选项。
- **高亮错位**：页面滚动/重渲染时用 `highlightElement`（每 60ms 重测），不要用一次性 rect。
