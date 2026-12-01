---
name: tutorial-video-recorder
description: "给任意 Web 项目做教学视频/操作演示录屏时使用：Playwright 驱动真实浏览器录制，Edge TTS 旁白，DOM 教学层（光标/波纹/聚光/步骤徽标/章节卡），ffmpeg 合成 1080p25 MP4 + SRT。触发词：录教学视频、录操作演示、做一支操作片、录屏加配音、给系统做培训视频、重录某支视频、批量出视频、把操作流程录成视频。不适用：文生视频/AI 生成画面、真人配音、PR/剪映式非线性剪辑、纯截图文档。"
version: 2.1.0
platforms: [windows, macos, linux]
---

# 通用教学视频录制（任意 Web 项目可用）

把"某个网页系统怎么用"变成一支能交付的教学片。**画面是真实页面实时操作**，声音是 Edge TTS，节奏在录制时一次成型（没有剪辑环节）。

零业务依赖：本 skill 自带 `lib/`（录制/教学层）、`scripts/`（自检/质检）、`templates/`（分镜骨架）。
`node scripts/demo-record.mjs` 会用本地 `assets/demo.html` 录一支 22 秒自检片，证明链路可用（不连任何业务系统）。

## 何时用 / 不用

**用**：任意 Web 系统（Vue/React/Element/TDesign/原生）的操作演示、角色分片、系统总览、跨系统联动、改版后重录。
**不用**：虚拟数字人、真人配音、转场特效包装、"文字生成视频"。

## 一次性准备（3 分钟）

```bash
# 1) 进入 skill 目录
cd <skills>/tutorial-video-recorder

# 2) 装依赖（只需 4 个包）
npm i            # playwright-core / ffmpeg-static / ffprobe-static / msedge-tts

# 3) 环境自检（必须 ENV-OK）
node scripts/check-env.mjs

# 4) 跑自检片（22 秒，验证录屏+配音+合成）
node scripts/demo-record.mjs
```

> 依赖也可以复用已有 `node_modules`：设 `VIDEO_TOOL_ROOT=<含 node_modules 的目录>` 即可。
> ffmpeg/ffprobe 也可用 `FFMPEG_PATH` / `FFPROBE_PATH` 指定。

## 五步流程（每支片都走）

### 1. 探测页面（**不许跳**）

```js
// probe-xxx.mjs
import { launch, sleep } from '../lib/recorder.mjs';
const { browser, context, page } = await launch({ outDir: '../out/probe-xxx' });
await page.goto('http://localhost:3000/login', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('input[type="text"]', { timeout: 30000 });
// 登录：自己填账号密码（验证码见 references/porting.md）
await page.locator('input[type="text"]').first().fill('demo');
await page.locator('input[type="password"]').first().fill('demo123');
await page.locator('button:has-text("登录")').first().click();
await sleep(4000);
await page.goto('http://localhost:3000/orders', { waitUntil: 'domcontentloaded' });
await sleep(3000);
console.log(await page.evaluate(() => ({
  labels: [...document.querySelectorAll('label,.el-form-item__label,.t-form__label')].filter(n=>n.offsetWidth).map(n=>n.innerText.trim()),
  heads: [...document.querySelectorAll('th')].filter(n=>n.offsetWidth).map(n=>n.innerText.trim()),
  buttons: [...document.querySelectorAll('button')].filter(n=>n.offsetWidth).map(n=>n.innerText.trim()).filter(Boolean),
})));
await page.screenshot({ path: '../out/probe-xxx/page.png' });
await context.close(); await browser.close();
```
**选择器只从探测输出里抄，禁止猜**——同名文字常同时出现在菜单、正文、弹窗里。

### 2. 写分镜
复制 `templates/新片模板.mjs` → 你的项目里 `scripts/<片名>.mjs`，改：`BASE_URL` / `OUT` / `NARR` / 每段 `caption`+`run()` / `teach.step(i,total)` / 片尾 `chapter`。

### 3. 试录
`node scripts/<片名>.mjs`。看终端 `STEP end@…s narr=… elapsed=… target=…`；`elapsed ≫ narr` 说明该段等待过多，会留下静止画面。

### 4. 质检
`node scripts/qa.mjs "<mp4>"` + 抽 6~10 帧人工看（标准见 `references/acceptance.md`）。

### 5. 交付
`mp4` + `srt` 放你的交付目录；`segments.json` 留档（便于改字幕/补录）。

## 硬约束（违反必翻车）

| 约束 | 原因 |
| --- | --- |
| 页面有数据才录（等首卡非 0、表格有行） | 否则录到一片 0 / 骨架屏 |
| 转场放在两段之间，不放段首 | 否则每段开头 2–10 秒空白或上一页 |
| 导航：点菜单 → 校验 URL → 直连兜底 | 点击偶发不生效 |
| 旁白与画面一一对应 | 说 A 看 B 不合格 |
| **字幕只出 `.srt`，不烧进画面** | 烧一层 + 播放器加载 srt = 画面里两条字幕 |
| **段落时长必须用墙钟实测（`start/end`），不许用计划时长拼接音轨** | 每段多出的几十~几百毫秒会累积成片尾失步 |
| **裁头用「闪光起点 + 实测 lead」** | 写死 `+0.40s` 在不同机器/负载下会差 0.4~1.3 秒 |
| 日志出现 `SYNC-ESTIMATE` 必须抽帧核对 | 同步帧没检出，口型可能不对 |
| 交付前跑 `verify-sync.mjs`，偏差范围 ≤0.25s | 逐段变大＝音轨被压缩 |
| 不合格自己重录，同一支 ≤3 次 | 3 次仍不过写问题清单停手 |

## 字幕与音画同步（两条红线）

**字幕只有一条**：画面里不烧字幕，字幕由 `exportSegments` 出 `.srt`，播放器加载即得小字幕。
`teach.caption()` 默认什么都不画（只把文字写进 srt）；甲方明确要硬字幕时，录制开始前调一次 `await teach.burnCaption(page, true)`，并**不要**再把 srt 交给播放器。

**音画同源**：音频按每段的**实测墙钟**起点/终点拼，视频按墙钟录，裁头用「品红闪光起点 + 实测闪光到内容的间隔」。
只要照抄 `createSegmenter` + `flashMarker` 的用法，两支轨就是同一条时间轴；改代码时不要退回"按计划时长拼 + 写死 0.4s"。
交付前用 `node scripts/verify-sync.mjs "<mp4>" "<segments.json>"` 量化一次：各段起音偏差应为常量（约 +0.2s 的 TTS 起音留白），范围 ≤0.25s。

## 常用 API（`lib/recorder.mjs`）

```js
launch({ outDir, width=1920, height=1080, storageState, blockThirdParty, hide404Toasts })
prewarm(NARR)                                   // 预生成配音（必须先调）
const seg = createSegmenter(page); seg.markStart();
seg.step({ narration, caption, minHold, keepHighlight, run })
teach.chapter(page, kicker, title, subtitle)    // null,null,null 关闭
teach.stamp(page, VER); teach.step(page, i, total); teach.caption(page, html)
teach.burnCaption(page, true)                   // 仅在需要硬字幕时打开
highlightElement(page, locator, { label, pad, clip, fallback })
highlightScope(page, selector, [texts], { label })
highlightByText(page, text, { tag: 'UL', label })
clickHuman(page, locator); typeHuman(page, locator, text, { delay })
selectOption(page, select, text); scrollHuman(page, 320)
flashMarker(page); setStepAnchor()
finishRecording({ browser, context, page, outDir, audioSegments, name, timing })
```
细节：`references/api.md`；坑：`references/pitfalls.md`；移植到新项目：`references/porting.md`。

## 交付物

```
<输出目录>/<系统>-<角色>-<主题>.mp4    1920×1080 / 25fps / H.264 + AAC
<输出目录>/<同名>.srt
<输出目录>/<同名>.segments.json
```

## 目录

```
tutorial-video-recorder/
├── SKILL.md
├── package.json
├── lib/                recorder.mjs（录制/分段/TTS/同步/合成）、overlay.mjs（教学层）
├── scripts/            check-env.mjs（自检）、demo-record.mjs（22 秒样片）、qa.mjs（质检）、verify-sync.mjs（音画对齐核对）
├── templates/新片模板.mjs
├── assets/demo.html    自检用本地页面
└── references/         api.md、pitfalls.md、acceptance.md、porting.md
```
