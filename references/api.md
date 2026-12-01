# API 速查与合成参数

## 1. `launch(options)`

```js
const { browser, context, page, contextCreated } = await launch({
  outDir,                 // 必填：录屏/产物目录
  width = 1920, height = 1080,
  storageState,           // 已登录态（Playwright storageState 文件路径）
  blockThirdParty = true, // 拦截 api.tianditu.gov.cn（同步脚本会拖死首屏）
  blockUrls = [],         // 额外要拦的地址：字符串按包含匹配，RegExp 原样使用
  hide404Toasts = true,   // 隐藏含 "404" 的英文错误 toast
  channel = 'msedge',     // 浏览器通道：msedge / chrome；无 Edge 时改 chrome
  executablePath,         // 指定浏览器可执行文件（优先于 channel）
});
```

`contextCreated` 是**录屏起点**的墙钟（context 创建后立刻取值），`finishRecording` 的 `timing.sessionStart` 必须传它，不要自己另取。

移动端竖屏：`launch({ outDir, width: 430, height: 932, storageState })`。
`overlay.mjs` 有 `@media (max-width:760px)` 适配（字幕 20px，隐藏步骤徽标/版本戳/高亮标签）。

## 2. 配音与时长

```js
await prewarm(NARR);                 // 批量合成，带 md5 缓存（out/cache）
synthesize(text) → mp3 路径          // 单句
probeDuration(file) → 秒
```
- 音色 `zh-CN-XiaoxiaoNeural`，语速 `-4%`，24kHz/48kbps 单声道。
- 每段时长**录完才知道**：`hold = max(旁白时长 + 0.45s, 实际操作耗时 + 0.9s)`，段的 `start/end` 取墙钟实测值。
  - 音频轨按实测 `start/end` 拼，**不按计划时长**：否则每段多出的几十~几百毫秒会累积（实测 100 秒的片子能差 1.5 秒）。
  - 操作慢不会吃掉旁白；但 `elapsed` 过大会让画面静止过久，要拆段或减等待。

## 3. 分段器

```js
const seg = createSegmenter(page);
seg.markStart();                        // 记录起点（内容开始处，紧跟 flashMarker 之后）
await seg.step({
  narration: '一句普通话',
  caption: '字幕（支持 <b>）',           // null = 用旁白原文；不传 = 同 null
  minHold: 0.9,                         // 该段最短停留
  keepHighlight: true,                  // 保留上一段高亮（菜单总览常用）
  run: async () => { /* 操作 */ },
});
seg.segments                            // 传给 finishRecording（带 .sync 元数据）
```

`step()` 内部：记录 `t0` → 写字幕 → `run()` → 等够 `hold` → 记录 `tEnd`；
`start=(t0-anchor)`、`end=(tEnd-anchor)`、`gap=start-上一段end`，**全部是墙钟实测**，音频按这三个数拼。
`caption` 只写进 `.srt`，默认不画到画面上（见下节）。

## 4. 教学层

```js
teach.chapter(page, '示例业务系统', '操作演示', '订单管理 · 管理员'); // 片头
teach.chapter(page, null, null, null);                                                // 关闭
teach.chapter(page, '系统名', '演示结束', '一句引导');                                // 片尾
teach.stamp(page, 'v2026-11-21-baseline');
teach.step(page, 3, 9);                // 右下角"步骤 3/9"
teach.caption(page, '文字 <b>强调</b>');   // 默认不画；文字仍会进 .srt
teach.burnCaption(page, true);         // 只有要硬字幕时才打开（打开后别再给播放器 srt）
teach.clearHighlight(page);
```

**为什么默认不烧字幕**：烧进画面的一层 + 播放器加载 `.srt` 的一层 = 画面里两条字幕，字号还不一样。
字幕交给 `.srt`（小字、可开关、可改），画面只留高亮、步骤徽标、章节卡。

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
await highlightByText(page, '菜单文字', { tag: 'UL', label: '示例：菜单数', pad: 6 });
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
await flashMarker(page);   // 内容开始前闪一屏品红 #ff00ff（480ms，无过渡，返回墙钟时刻）
await teach.chapter(page, ...); await teach.stamp(page, VER);
const contentStart = Date.now();
seg.markStart();           // 记下 contentStart，与 flashMarker 的墙钟一起算 lead
const result = await finishRecording({
  browser, context, page, outDir, audioSegments: seg.segments,
  name: '系统-角色-主题',
  timing: { sessionStart: contextCreated, contentStart, closeAt },
});
```

`finishRecording` 内部：
1. 关 context/browser，取 webm；
2. `buildAudioTrack` 按分段**实测** `gap/target` 拼 wav；
3. `detectFlash(webm)`：整帧 `signalstats` 找 `Y≈106/U≈202/V≈222` 的连续 ≥6 帧，取最长段起点；
4. `trim = 闪光起点 + lead`，`lead = (contentStart - flashMarker 墙钟)` **实测值**（旧版写死 0.40s，遇到页面忙会差到 1.3s）；
5. 片尾按 `contentWall + 0.3s` 截断（`-t`），避免把 close 之后多录的 1 秒乱画面留下；
6. ffmpeg 合成：

```
-ss <trim> -i webm -i wav
-c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -r 25
-c:a aac -b:a 192k -ar 48000
-af loudnorm=I=-16:TP=-1.5:LRA=11,apad=whole_dur=<视频时长>
-t <视频时长> -movflags +faststart
```

7. `exportSegments` 出 `.segments.json` 与 `.srt`（剥 HTML 标签；起点比段落晚 0.05s，终点比段落早 0.15s，且不越过下一段起点，避免两条字幕并存）；
8. 自检：首帧若仍是品红 → `SYNC-WARN`；音视频长度差 >1s → `SYNC-WARN`。

## 7.1 音画对齐核对

```bash
node scripts/verify-sync.mjs "out/<脚本>/<片名>.mp4" "out/<脚本>/<片名>.segments.json" [--window 0.9]
```

比对每段「分镜起点」与成片实测「起音点」：偏差应是一个**常量**（TTS 句首留白，约 +0.2s），范围 ≤0.25s、|均值| ≤0.35s。
匹配是**一对一**的（不会把段内停顿或相邻段的起音错配过来）；**任何一段找不到对应起音都判不合格**。
偏差逐段变大 = 音轨被压缩（旧版按计划时长拼接的典型症状，100 秒能差 1.5 秒）。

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

纯通用场景（任意站点）直接用 `templates/新片模板.mjs` 里的 `doLogin` / `nav` / `waitData` 三个函数即可。

## 9. 验证码（可选）

如果目标站点有图形/算术验证码：

1. **首选**：内网测试环境关掉验证码，或给录制账号开白名单；
2. **次选**：拦截验证码接口拿 `key/captchaId`，再从服务端缓存（如 Redis）读答案；
3. **兜底**：`page.pause()` 或 sleep 固定秒数，人工输入后继续（适合一次性录制）。

**不要用视觉模型识别**：慢且不稳定，还会把验证码识别错误当成登录失败反复重试。
