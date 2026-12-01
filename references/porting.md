# 移植到任意 Web 项目（10 分钟）

本 skill 不含任何业务假设。`lib/recorder.mjs` 只做"起浏览器 + 录屏 + 配音 + 合成"，页面怎么点由你写。
下面按"最常卡住的 8 件事"给方案。

## 1. 目录与依赖

```
your-project/
├─ tools/video/                 # 把 skill 的 lib/ templates/ scripts/ 放这（或直接用 skill 目录）
│  ├─ lib/recorder.mjs
│  ├─ templates/新片模板.mjs
│  └─ scripts/*.mjs
└─ node_modules/                # playwright-core / ffmpeg-static / ffprobe-static / msedge-tts
```

- 依赖装在**工具目录**即可；`VIDEO_TOOL_ROOT=<该目录>` 可让 skill 的 lib 复用别处的 `node_modules`。
- ffmpeg/ffprobe 按「`FFMPEG_PATH`/`FFPROBE_PATH` → 本地 `node_modules` → PATH」自动解析，Windows/macOS/Linux 都不用改代码或改名二进制。

## 2. 登录：三种常见形态

| 形态 | 做法 |
| --- | --- |
| 账号密码 | `fill` + 点登录 + **等登录后才有的元素**（导航/侧边栏/用户名），不要等 URL |
| 图形验证码 | ①内网可关就关；②不能关则：拦截 `/captcha` 响应拿 key → 从服务端缓存（Redis）读答案；③都不行就人工输入（脚本 `page.pause()` 或 sleep 后手动） |
| SSO / 单点 | 用 `launch({ storageState })`：先手工登录一次导出 state（`context.storageState({path})`），之后直接以登录态开场 |

**推荐**：能拿到 storageState 就别演登录；片头从首页开始更紧凑。

## 3. 选择器：按框架对照

| 框架 | 表格行 | 表头 | 按钮 | 下拉选项 |
| --- | --- | --- | --- | --- |
| Element Plus | `.el-table__body tr` | `.el-table th` | `button:has-text("查询")` | `.el-select-dropdown:visible .el-select-dropdown__item` |
| TDesign | `.t-table tbody tr` | `.t-table th` | `button:has-text("查询")` | `.t-select-option`（在 `body` 下的弹层） |
| Ant Design | `.ant-table-tbody tr` | `.ant-table-thead th` | `button:has-text("查询")` | `.ant-select-item-option` |
| 原生 | `table tbody tr` | `th` | `button` | `select option` |

**通用原则**：先用 `page.evaluate` 打印 `innerText` 列表确认，再写选择器；同名元素用容器限定（`#pane-task`、`.query-card__form`）。

## 4. 页面加载慢 / 骨架屏

```js
// 等"真数据"而不是等"元素存在"
await page.waitForFunction(() => {
  const c = document.querySelector('.stat-card, .el-card');
  if (!c) return false;
  const m = (c.innerText || '').match(/\d+/);
  return m && Number(m[0]) > 0;
}, null, { timeout: 30000 }).catch(() => {});
```

## 5. 弹窗 / 浮层干扰

- 业务提醒弹层：页面内 `setInterval` 自动点"稍后查看/知道了"（只在录制期间注入）。
- 客服/AI 浮层：导航后点一次关闭按钮；或 `page.addStyleTag` 临时隐藏（仅录制用，需在说明里注明）。
- 遮罩会拦截点击：先关弹层再操作，不要用 `force: true` 硬点（会点错位置）。

## 6. 端口与地址

- 所有地址写成常量集中在脚本顶部（`BASE_URL`），不要散落。
- 录屏前确认服务已起：`node scripts/check-env.mjs` 只查工具链，业务端口自己 `fetch` 一次探活。

## 7. 一页多端（PC + 手机同屏）

```html
<!-- assets/split.html：左右两个 iframe -->
<iframe src="http://localhost:3000" style="width:430px;height:932px;border:0"></iframe>
<iframe src="http://localhost:3000/admin" style="width:100%;height:932px;border:0"></iframe>
```
Playwright 用 `page.frames()` 拿到子 frame 后照常操作；注意 iframe 容器要给 `width:100%`（flex 纵向里 `flex:1` 只管高度）。

## 8. 交付前对照

- 规格/音量/流：`node scripts/qa.mjs "<mp4>"`（竖屏自动按 430×932 校验）
- 音画对齐：`node scripts/verify-sync.mjs "<mp4>" "<segments.json>"`（每段都要匹配上，范围 ≤0.25s）
- 人工：`references/acceptance.md` 的 8 项抽帧检查 + 9 维度挑刺
