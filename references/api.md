# API 速查与合成参数

## 1. `launch(options)`

```js
const { browser, context, page, contextCreated } = await launch({
  outDir,                 // 必填：录屏/产物目录
  width = 1920, height = 1080,
  storageState,           // 已登录态（Playwright storageState 文件路径）
  blockThirdParty = true, // 拦截 api.tianditu.gov.cn（同步脚本会拖死首屏）
  hide404Toasts = true,   // 隐藏含 "404" 的英文错误 toast
});
```

移动端竖屏：`launch({ outDir, width: 430, height: 932, storageState })`。
`overlay.mjs` 有 `@media (max-width:760px)` 适配（字幕 20px，隐藏步骤徽标/版本戳/高亮标签）。

## 2. 配音与时长

```js
await prewarm(NARR);                 // 批量合成，带 md5 缓存（out/cache）
synthesize(text) → mp3 路径          // 单句
probeDuration(file) → 秒
```
- 音色 `zh-CN-XiaoxiaoNeural`，语速 `-4%`，24kHz/48kbps 单声道。
- 每段目标时长：`target = gap + max(旁白时长 + 0.45s, 实际操作耗时 + 0.9s)`。
  - 操作慢不会吃掉旁白；但 `elapsed` 过大会让画面静止过久，要拆段或减等待。

## 3. 分段器

```js
const seg = createSegmenter(page);
seg.markStart();                        // 记录起点（内容开始处）
await seg.step({
  narration: '一句普通话',
  caption: '字幕（支持 <b>）',           // null = 用旁白原文；不传 = 同 null
  minHold: 0.9,                         // 该段最短停留
  keepHighlight: true,                  // 保留上一段高亮（菜单总览常用）
  run: async () => { /* 操作 */ },
});
seg.segments                            // 传给 finishRecording
```

## 4. 教学层

```js
teach.chapter(page, '示例业务系统', '操作演示', '订单管理 · 管理员'); // 片头
teach.chapter(page, null, null, null);                                                // 关闭
teach.chapter(page, '系统名', '演示结束', '一句引导');                                // 片尾
teach.stamp(page, 'v2026-11-21-baseline');
teach.step(page, 3, 9);                // 右下角"步骤 3/9"
teach.caption(page, '文字 <b>强调</b>');
teach.clearHighlight(page);
```

## 5. 高亮

```js
// 元素（跟随重渲染，最稳）
await highlightElement(page, page.locator('.el-table').first(), {
  label: '任务列表', pad: 6, settle: 200,
  clip: page.locator('.el-table__body-wrapper').first(),  // 表格内部裁剪
  fallback: '.el-table',                                  // 选择器兜底
});

// 区块（按容器 + 必须同时含有的文字；比逐个元素稳）
await highlightScope(page, '.visit-stat-grid', ['任务总量', '已完成'], { label: '任务指标', pad: 6 });

// 按标签 + 文字（菜单最常用；tag 默认 UL，会选面积最小的那个）
await highlightByText(page, '联合执法检查', { tag: 'UL', label: '9 个菜单', pad: 6 });
```

## 6. 拟人操作

```js
await clickHuman(page, locator);            // 移动→悬停→按下 90ms→松开→波纹（同时高亮该元素）
await typeHuman(page, locator, '中文文本', { delay: 55 });  // 中文走 insertText
await selectOption(page, select, '选项文字');               // 含 4 次重试（Element Plus 下拉常"开了又关"）
await scrollHuman(page, 320);                                // 拟人滚动
```

## 7. 同步与合成

```js
await flashMarker(page);   // 内容开始前闪一帧品红 #ff00ff（240ms）
const result = await finishRecording({
  browser, context, page, outDir, audioSegments: seg.segments,
  name: '系统-角色-主题',
  timing: { sessionStart: contextCreated, contentStart, closeAt },
});
```

`finishRecording` 内部：
1. 关 context/browser，取 webm；
2. `buildAudioTrack` 按分段拼 wav（含 gap）；
3. `detectFlashStart(webm)` 用 `crop=64:64:900:500,signalstats` 找品红帧；
4. `trim = flashAt + 0.40s`（检不到则按墙钟估算，日志打 `SYNC-ESTIMATE`）；
5. ffmpeg 合成：

```
-c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -r 25
-c:a aac -b:a 192k -ar 48000
-af loudnorm=I=-16:TP=-1.5:LRA=11,apad=whole_dur=<视频时长>
-movflags +faststart
```

6. `exportSegments` 出 `.segments.json` 与 `.srt`（剥 HTML 标签，起止各留 0.05/0.15s）。

## 8. 可选：项目专用适配层

本 skill 的 `lib/` 不含任何业务代码。若你的项目有固定登录/菜单结构，建议自己写一个 `lib/yourproject.mjs`，只放三件事：

```js
// 1) 预热（规避首次请求慢）
export async function warmupAuth(baseUrl, user, pass) { /* fetch 一次登录接口 */ }
// 2) 登录（等"登录后才有的元素"，不要等 URL）
export async function login(page, { baseUrl, user, pass }) { /* ... */ }
// 3) 导航（点菜单 → 校验 URL → 直连兜底）
export async function nav(page, { menuText, url }) { /* ... */ }
```

参考本项目实现：`临时/工具/video/lib/scene.mjs`（登录/导航/关浮层/等统计卡）。
纯通用场景（任意站点）直接用 `templates/新片模板.mjs` 里的 `doLogin` / `nav` / `waitData` 三个函数即可。

## 9. 验证码（可选）

如果目标站点有图形/算术验证码：

1. **首选**：内网测试环境关掉验证码，或给录制账号开白名单；
2. **次选**：拦截验证码接口拿 `key/captchaId`，再从服务端缓存（如 Redis）读答案；
3. **兜底**：`page.pause()` 或 sleep 固定秒数，人工输入后继续（适合一次性录制）。

参考实现：`临时/工具/video/lib/redis.mjs`（极简 RESP 客户端）+ `wb-login-auto.mjs`。
**不要用视觉模型识别**：慢且不稳定。## 9. 验证码（`lib/redis.mjs`）

```js
await findCaptchaAnswer(verifyCodeKey);   // 扫 Redis 0-15 库，按 key 后缀取值，自动剥 JSON 引号
```
工作台/门户/移动端验证码答案缓存在服务端 Redis（1 分钟 TTL），所以"拦截响应拿 key → 读 Redis"是稳定路径。
