# tutorial-video-recorder

> 通用教学视频录制工具包：**Playwright 驱动真实浏览器录屏 + Edge TTS 旁白 + DOM 教学增强层 + ffmpeg 合成**，产出 1080p25 MP4 + SRT（移动端 430×932 竖屏）。
> 不依赖任何业务系统，可用于任意 Web 项目的操作演示、角色培训、系统总览。

![screenshot](docs/screenshot.png)

[![Node](https://img.shields.io/badge/node-%3E%3D18-brightgreen)]()
[![License](https://img.shields.io/badge/license-MIT-blue)]()

## 它解决什么问题

给网页系统做培训视频，通常要么"人工录屏 + 配音 + 剪辑"（慢、难复用），要么用文生视频（画面和真实系统不一致）。
这个工具走第三条路：**脚本驱动真实页面操作并实时录制**，所以画面永远和系统一致，同时能批量复现。

产出效果：

- 光标移动、点击波纹、聚光高亮（跟随元素，滚动/重渲染不错位）
- 字幕只出 `.srt`（**默认不烧进画面**，避免与播放器字幕叠成"双字幕"；需要硬字幕时用 `teach.burnCaption`）、右下步骤徽标、片头/片尾章节卡、版本戳
- 中文旁白（Edge TTS，`zh-CN-XiaoxiaoNeural`，语速 -4%）
- 自动音画同步（品红同步帧 + 段落墙钟实测 + ffmpeg 检测；`scripts/verify-sync.mjs` 可量化核对）
- 输出 `H.264 1920×1080 25fps + AAC`（移动端 `430×932`），附 `.srt` 与分镜 `.segments.json`

## 快速开始

```bash
git clone <this-repo> tutorial-video-recorder
cd tutorial-video-recorder
npm install                 # playwright-core / ffmpeg-static / ffprobe-static / msedge-tts

node scripts/check-env.mjs  # 必须输出 ENV-OK
node scripts/demo-record.mjs  # 录一支 22 秒自检片（不连任何业务系统）
node scripts/verify-sync.mjs "out/demo/skill-selfcheck.mp4" "out/demo/skill-selfcheck.segments.json"  # 音画对齐核对
```

自检片输出在 `out/demo/skill-selfcheck.mp4`，可以直接打开确认真能出片。

> 需要本机安装 Microsoft Edge（Playwright 用 `channel: 'msedge'`）。
> 用 Chrome 时改为 `launch({ channel: 'chrome' })`，或用 `executablePath` 指定浏览器。

## 作为 Agent Skill 使用

本仓库根目录就是 skill 结构（`SKILL.md` + `lib/` + `scripts/` + `templates/` + `references/`），
把它放到你的 skills 目录即可被 AI 自动加载，例如：

```
<skills-root>/tutorial-video-recorder/SKILL.md
```

触发词：「录教学视频」「录操作演示」「给系统做培训视频」「重录某支片」「批量出视频」「把操作流程录成视频」。

不适用：文生视频/AI 生成画面、真人或克隆配音、PR/剪映式后期剪辑与特效包装、纯截图图文、浏览器之外的原生 App 或桌面软件。
产出固定三件套：`.mp4`（1920×1080 25fps H.264+AAC）、同名 `.srt`、同名 `.segments.json`（分镜与时间轴）。

## 写一支自己的片（4 步）

1. **探测页面**（不许猜选择器）：用 `page.evaluate` 打印菜单/表头/按钮文字并截图。
2. **复制模板**：`templates/新片模板.mjs` → 你的 `scripts/<name>.mjs`，改 `BASE_URL` / `NARR` / 每段 `run()`。
3. **试录**：`node scripts/<name>.mjs`，看 `STEP end@… narr=… elapsed=…` 判断节奏。
4. **质检**：`node scripts/qa.mjs "out/<name>/<file>.mp4"` + 抽帧人工看（见 `references/acceptance.md`）。

## 目录

```
SKILL.md                 Agent Skill 定义（何时用/流程/硬约束）
lib/paths.mjs            工具根目录与 ffmpeg/ffprobe 解析（离线脚本共用）
lib/recorder.mjs         录制核心：启动、分段、TTS、同步帧、ffmpeg 合成
lib/overlay.mjs          教学层：光标/波纹/聚光/字幕条/步骤徽标/章节卡/版本戳
scripts/check-env.mjs    环境自检
scripts/demo-record.mjs  约 22 秒自检片（本地 demo.html，无业务依赖，含同步核对）
scripts/qa.mjs           自动质检（编码/分辨率/帧率/字幕流/时长/音量 + 抽帧）
scripts/verify-sync.mjs  音画对齐核对（逐段一对一匹配，偏差范围 ≤0.25s）
templates/新片模板.mjs    通用分镜骨架
assets/demo.html         自检用本地页面
references/api.md        API、参数、合成命令、时长公式
references/pitfalls.md   16 条实战坑与解法
references/acceptance.md 质检标准、交付清单、失败恢复
references/porting.md    移植到任意 Web 项目（框架选择器/登录/验证码/iframe）
```

## 已知边界

- 画面是**真实页面**，所以页面慢、弹窗、接口抖动都会录进去 → 需要等待/兜底（见 pitfalls）。
- 配音是 TTS，不是真人；情感和断句不如真人。
- 没有非线性剪辑：节奏靠"分段时长控制 + 段间转场"一次成型。
- 仅支持 Chromium 系（Edge/Chrome）；不支持 Firefox/Safari 录制。
- 只录浏览器页面（含移动端 H5 竖屏）；原生 App、桌面软件、终端不在范围内。
- 录制是实时的、一支一支串行；并行会抢 CPU/GPU，导致掉帧、TTS 超时与音画失步。

## 许可

MIT，见 [LICENSE](LICENSE)。
