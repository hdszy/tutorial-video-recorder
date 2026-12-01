---
name: tutorial-video-recorder
description: "把任意 Web 系统的真实操作录成可交付教学视频：Playwright 驱动 Edge/Chrome 实时录屏，Edge TTS 生成中文旁白，DOM 教学层叠加光标/点击波纹/聚光高亮/步骤徽标/章节卡/版本戳，ffmpeg 按墙钟实测时间轴合成 H.264+AAC（横屏 1920×1080 25fps / 移动端 430×932），并输出 .srt 字幕与 .segments.json 分镜元数据。适合系统总览、角色操作培训、跨系统/跨端联动、改版后批量重录、移动端 H5 竖屏演示。触发词：录教学视频、录操作演示、做培训/说明视频、录屏加配音、给系统做演示片、重录某支视频、批量出视频、把操作流程录成视频。不适用：文生视频或 AI 生成画面、真人与克隆配音、PR/剪映式后期剪辑与特效包装、纯截图图文文档、浏览器之外的原生 App 或桌面软件。"
version: 2.3.0
platforms: [windows, macos, linux]
---

# 通用教学视频录制（任意 Web 项目可用）

把"某个网页系统怎么用"变成一支能交付的教学片。**画面是真实页面实时操作**，声音是 Edge TTS，节奏在录制时一次成型（没有剪辑环节）。

零业务依赖：本 skill 自带 `lib/`（录制/教学层）、`scripts/`（自检/质检/同步核对）、`templates/`（分镜骨架）。
`node scripts/demo-record.mjs` 会用本地 `assets/demo.html` 录一支 22 秒自检片，证明链路可用（不连任何业务系统）。

## 能力与边界

| 维度 | 说明 |
| --- | --- |
| 能做 | 系统总览（定位/菜单/核心页面/角色分工）；角色操作全流程（登录 → 列表 → 新增/编辑 → 状态流转 → 导出）；跨系统与双端同屏（左手机右 PC 的双 iframe）；改版后按同一批脚本批量重录；移动端 H5 竖屏（430×932） |
| 产出 | `<名称>.mp4`（H.264 + AAC，横屏 1920×1080 / 移动端 430×932，25fps）、同名 `.srt`、同名 `.segments.json`（分镜、字幕、时间轴） |
| 不做 | 文生视频与 AI 生成画面；真人/克隆配音；PR、剪映式非线性剪辑、转场特效、花字包装；纯截图图文文档；浏览器之外的原生 App、桌面软件、终端录屏 |
| 并发 | 同一时间只录一支——多支并行会抢 CPU/GPU，导致掉帧、TTS 超时与音画失步 |

## 前置条件与成本

| 项 | 要求 |
| --- | --- |
| Node | ≥ 18（实测 26.x 也可） |
| 浏览器 | 本机安装 Microsoft Edge（默认 `channel: 'msedge'`）；用 Chrome 时 `channel: 'chrome'`，或传 `executablePath` 指定 |
| 账号与数据 | 被录系统可访问，有可用测试账号；页面必须有数据（空列表、全 0 卡片录不出内容） |
| 网络 | 能访问 Edge TTS 在线服务；能访问被录系统及其接口 |
| 时间 | 实时录制：成片 1 分钟 ≈ 1.5~3 分钟（TTS 命中缓存后更快） |
| 体积 | 1080p 成片约 5~10 MB/分钟（静态页面偏小、动画多偏大），录制过程另占临时空间（webm/wav） |
| 磁盘 | 预留 ≥ 3 倍成片体积的临时空间；`out/cache/tts` 会长期累积配音缓存 |

## 典型场景

- **系统总览**：3~5 分钟讲清系统定位、菜单结构、核心页面与角色分工，适合培训开场。
- **角色分片**：一个岗位一支（管理员 / 经办人 / 审核人），按真实业务链路走完整流程。
- **联动片**：两个系统或 PC + 移动端同屏，演示同一单据在两端的状态与流转。
- **批量重录**：系统改版后按同一批脚本重录，产出与旧片同名同结构，可直接替换交付。
- **什么时候不要用**：需要人出镜讲解、需要电影感转场与包装、想用一句话生成画面、要录的不是浏览器页面。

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
再跑 `node scripts/verify-sync.mjs "<mp4>" "<segments.json>"`：偏差范围必须 ≤0.25s。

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
launch({ outDir, width=1920, height=1080, storageState,
         blockThirdParty, blockUrls, hide404Toasts, channel, executablePath })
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

## 出片不对，先看哪里

| 现象 | 先查 |
| --- | --- |
| 画面里两层字幕 | 是否同时开了 `burnCaption` 又外挂 `.srt`（只留一个） |
| 越到片尾越不同步 | 是否退回"计划时长拼音轨 / 写死裁头"；跑 `verify-sync.mjs` 看偏差是否逐段变大 |
| 片头一片品红 | 同步帧没裁干净：核对 `detectFlash` 的 `lead` 与 `trim` |
| 页面空白、骨架屏、0 数据 | 第 1 步探测不足；等首卡非 0 或表格有行再开录 |
| 抽帧有红框、404、错误 toast | 接口报错被录进去：先修系统，或确认 `hide404Toasts` |
| 旁白断句别扭 | 拆短旁白句；改文本会重新合成（缓存按文本 md5） |
| 配音整段缺失 | 检查 `prewarm` 是否在录制前调用、Edge TTS 网络是否可达 |

## 交付物

```
<输出目录>/<系统>-<角色>-<主题>.mp4    1920×1080（移动端 430×932）/ 25fps / H.264 + AAC
<输出目录>/<同名>.srt
<输出目录>/<同名>.segments.json
```

## 目录

```
tutorial-video-recorder/
├── SKILL.md            本文件：能力边界、前置条件、流程、红线、排障
├── package.json        依赖与 npm scripts（check / demo）
├── lib/
│   ├── paths.mjs       工具根目录与 ffmpeg/ffprobe 解析（离线脚本共用）
│   ├── recorder.mjs    启动/分段/TTS/同步帧/ffmpeg 合成（核心）
│   └── overlay.mjs     教学层：光标/波纹/聚光/步骤徽标/章节卡/版本戳（字幕默认不画）
├── scripts/
│   ├── check-env.mjs   环境自检（必须 ENV-OK）
│   ├── demo-record.mjs 约 22 秒自检片（本地页面，零业务依赖，含音画同步核对）
│   ├── qa.mjs          规格/流/音量/时长一致性 + 关键抽帧
│   └── verify-sync.mjs 音画对齐核对（逐段一对一匹配，偏差范围 ≤0.25s）
├── templates/新片模板.mjs
├── assets/demo.html    自检用本地页面
└── references/
    ├── api.md          API、参数、合成命令、时长公式
    ├── pitfalls.md     16 条实战坑与解法
    ├── acceptance.md   质检标准、交付清单、失败恢复
    └── porting.md      移植到任意 Web 项目（框架选择器/登录/验证码/iframe）
```

## 变更记录

- **2.3.0** 全面审计修复：`paths.mjs` 统一解析 ffmpeg/ffprobe（win/mac/linux、arm64，找不到回退 PATH）；TTS 半截文件不再当缓存、临时 wav 自动清理；SRT 修毫秒进位与跨段重叠；同步帧改取"最长连续段"；录屏墙钟改从 context 创建时起算；`selectOption` 兼容 Element Plus/TDesign/AntD；`qa.mjs` 增查分辨率/帧率/字幕流/音视频时长一致性；`verify-sync.mjs` 改一对一匹配、缺段判失败；`check-env.mjs` 适配 Node 18 与多平台；文档去项目化并对齐质检口径。
- **2.2.0** 完善 skill 描述：补齐能力边界、前置条件与成本、典型场景、排障索引；统一本文件与 README 的口径（`pitfalls` 16 条、补齐 `verify-sync`）。
- **2.1.0** 字幕默认不烧进画面（避免与播放器字幕叠成双字幕）；段落计时与裁头改用墙钟实测（修累计失步）；新增 `scripts/verify-sync.mjs`。
- **2.0.0** 首个公开版：录制核心、教学层、自检片、质检脚本、移植指南。
