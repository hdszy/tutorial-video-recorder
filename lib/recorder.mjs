// 录制核心库：启动、教学层、真人化操作、配音、合成
import { chromium } from 'playwright-core';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import {
  mkdirSync, existsSync, readFileSync, writeFileSync, createWriteStream, statSync,
  renameSync, unlinkSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { OVERLAY_INSTALL } from './overlay.mjs';
import { VIDEO_ROOT, FFMPEG, FFPROBE, CACHE } from './paths.mjs';

// 兼容旧引用：路径与二进制仍从 recorder 导出
export { VIDEO_ROOT, FFMPEG, FFPROBE, CACHE };
mkdirSync(`${CACHE}/tts`, { recursive: true });

export const VOICE = 'zh-CN-XiaoxiaoNeural';
export const RATE = '-4%';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 配音 ----------

export async function synthesize(text, { voice = VOICE, rate = RATE } = {}) {
  const key = createHash('md5').update(`${voice}|${rate}|${text}`).digest('hex').slice(0, 16);
  const file = `${CACHE}/tts/${key}.mp3`;
  if (existsSync(file) && statSync(file).size > 1000) return file;

  let lastErr = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 30000, synthesisTimeoutMs: 90000 });
    // 先写临时文件，成功后再改名：失败/超时留下的半截 mp3 不能被下次当成缓存命中
    const tmp = `${file}.${process.pid}-${attempt}.part`;
    try {
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
      const { audioStream } = tts.toStream(text, { rate });
      await new Promise((resolve, reject) => {
        const ws = createWriteStream(tmp);
        const timer = setTimeout(() => {
          try { ws.destroy(); } catch {}
          reject(new Error('tts timeout'));
        }, 90000);
        audioStream.on('error', (e) => { clearTimeout(timer); try { ws.destroy(); } catch {} reject(e); });
        ws.on('error', (e) => { clearTimeout(timer); reject(e); });
        ws.on('finish', () => { clearTimeout(timer); resolve(); });
        audioStream.pipe(ws);
      });
      if (existsSync(tmp) && statSync(tmp).size > 1000) {
        renameSync(tmp, file);
        return file;
      }
      throw new Error('TTS 返回内容过短');
    } catch (e) {
      lastErr = e;
      try { if (existsSync(tmp)) unlinkSync(tmp); } catch {}
      console.warn(`  TTS 第 ${attempt} 次失败：${String(e.message).slice(0, 80)}`);
      await sleep(1500 * attempt);
    } finally {
      try { tts.close(); } catch {}
    }
  }
  throw new Error('TTS 合成失败（4 次）：' + String(lastErr?.message || '') + ' | ' + text.slice(0, 30));
}

export function probeDuration(file) {
  const out = execFileSync(FFPROBE, [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file,
  ]).toString().trim();
  return parseFloat(out);
}

export function buildAudioTrack(segments, outFile) {
  // segments: [{ audio, gap, target }]
  if (!segments.length) throw new Error('buildAudioTrack：没有分段');
  const stamp = Date.now();
  const listFile = `${CACHE}/concat-${stamp}.txt`;
  const parts = [];
  try {
    segments.forEach((s, i) => {
      if (!s.audio || !existsSync(s.audio)) throw new Error(`buildAudioTrack：第 ${i + 1} 段配音不存在`);
      if (!Number.isFinite(s.target) || s.target <= 0) throw new Error(`buildAudioTrack：第 ${i + 1} 段时长非法（${s.target}）`);
      const part = `${CACHE}/part-${stamp}-${i}.wav`;
      const delayMs = Math.max(0, Math.round((s.gap || 0) * 1000));
      execFileSync(FFMPEG, [
        '-y', '-i', s.audio,
        '-af', `aresample=48000,adelay=${delayMs}:all=1,apad=whole_dur=${s.target.toFixed(3)}`,
        '-ac', '1', '-c:a', 'pcm_s16le', part,
      ], { stdio: 'pipe' });
      parts.push(part);
    });
    writeFileSync(listFile, parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
    execFileSync(FFMPEG, [
      '-y', '-f', 'concat', '-safe', '0', '-i', listFile,
      '-c:a', 'pcm_s16le', outFile,
    ], { stdio: 'pipe' });
  } finally {
    // 分段 wav 只是中间产物，不清理会随录制次数无限增长
    for (const p of parts) { try { if (existsSync(p)) unlinkSync(p); } catch {} }
    try { if (existsSync(listFile)) unlinkSync(listFile); } catch {}
  }
  return probeDuration(outFile);
}

// ---------- 浏览器 ----------
export async function launch({
  outDir, width = 1920, height = 1080, storageState,
  blockThirdParty = true, blockUrls = [], hide404Toasts = true,
  channel = 'msedge', executablePath,
} = {}) {
  mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({
    channel: executablePath ? undefined : channel,
    executablePath,
    headless: true,
    args: ['--hide-scrollbars', '--force-color-profile=srgb', '--font-render-hinting=none'],
  });
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    recordVideo: { dir: outDir + '/video', size: { width, height } },
    storageState,
  });
  // 录屏从 context 创建时开始，墙钟基准必须在这里取——放在 launch 之前会把浏览器启动耗时算进视频时长，
  // 导致「未检出同步帧」走估算分支时 trim 偏大（片头被多裁）
  const contextCreated = Date.now();
  await context.addInitScript(OVERLAY_INSTALL);
  if (hide404Toasts) {
    // 页面里有与本片无关的 404 提示时，录制时只隐藏含 404 的提示，其他提示保留
    await context.addInitScript(() => {
      const sweep = () => {
        // 兼容 Element Plus / TDesign / Ant Design 的全局提示
        document.querySelectorAll('.el-message,.t-message,.ant-message-notice').forEach((el) => {
          if ((el.textContent || '').includes('404')) el.style.display = 'none';
        });
      };
      setInterval(sweep, 150);
    });
  }
  if (blockThirdParty) {
    // 内置拦截：天地图脚本是同步加载的（index.html 里直接 <script>），录制时会把首屏拖死
    await context.route(/api\.tianditu\.gov\.cn/, (route) => route.abort().catch(() => {}));
  }
  for (const u of blockUrls) {
    // 额外要拦的地址：字符串按包含匹配转成正则，RegExp 原样使用
    const re = u instanceof RegExp ? u : new RegExp(String(u).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    await context.route(re, (route) => route.abort().catch(() => {}));
  }
  const page = await context.newPage();
  // 页面若弹出"确认离开/未保存"对话框，自动确认，否则导航会被取消
  page.on('dialog', async (d) => { try { await d.accept(); } catch {} });
  return { browser, context, page, contextCreated };
}

// ---------- 教学层 ----------
const t = (page, fn, ...args) => page.evaluate(fn, ...args);

export const teach = {  cursor: (page, x, y) => t(page, ([x, y]) => window.__teach._setCursor(x, y), [x, y]),
  press: (page, on) => t(page, (on) => window.__teach.press(on), on),
  ripple: (page, x, y) => t(page, ([x, y]) => window.__teach.ripple(x, y), [x, y]),
  highlight: (page, rect, label) => t(page, ([r, l]) => window.__teach.highlight(r, l), [rect, label]),
  highlightDescriptor: (page, desc, label, pad, clipDesc) => t(page, ([d, l, p, c]) => window.__teach.highlightDescriptor(d, l, p, c), [desc, label, pad, clipDesc]),
  highlightSelector: (page, sel, label, pad, clipSel) => t(page, ([s, l, p, c]) => window.__teach.highlightSelector(s, l, p, c), [sel, label, pad, clipSel]),
  clearHighlight: (page) => t(page, () => window.__teach.clearHighlight()),
  caption: (page, html) => t(page, (h) => window.__teach.caption(h), html),
  // 默认不烧字幕（只出 .srt）；确需硬字幕时打开
  burnCaption: (page, on) => t(page, (on) => window.__teach.burnCaption(on), on),
  step: (page, i, total) => t(page, ([i, n]) => window.__teach.step(i, n), [i, total]),
  chapter: (page, k, ti, s) => t(page, ([k, ti, s]) => window.__teach.chapter(k, ti, s), [k, ti, s]),
  stamp: (page, text) => t(page, (x) => window.__teach.stamp(x), text),
};

// 给元素打标记，返回选择器；高亮时框会跟随元素
export async function anchorOn(page, locator) {
  const id = 't' + Math.random().toString(36).slice(2, 9);
  await locator.evaluate((el, id) => { el.setAttribute('data-teach-hit', id); }, id);
  return `[data-teach-hit="${id}"]`;
}

// 按"容器文本"找元素并高亮（用于 ict-visit-section 这类无 id 的区块）
export async function highlightScope(page, containerSelector, texts, { label, pad = 6, settle = 0 } = {}) {
  const id = 's' + Math.random().toString(36).slice(2, 9);
  const list = Array.isArray(texts) ? texts : [texts];
  await page.evaluate(([sel, list, id]) => {
    const nodes = Array.from(document.querySelectorAll(sel))
      .filter((n) => n.offsetWidth > 0 && n.offsetHeight > 0)
      .filter((n) => {
        const t = n.innerText || '';
        return list.every((x) => t.includes(x));
      });
    nodes.sort((a, b) => a.offsetWidth * a.offsetHeight - b.offsetWidth * b.offsetHeight);
    if (nodes[0]) nodes[0].setAttribute('data-teach-hit', id);
  }, [containerSelector, list, id]);
  if (settle) await sleep(settle);
  await teach.highlightDescriptor(page, { selector: `[data-teach-hit="${id}"]`, fallbackSelector: containerSelector }, label, pad, null);
  return `[data-teach-hit="${id}"]`;
}

export async function highlightElement(page, locator, { label, pad = 6, settle = 260, clip = null, fallback = null } = {}) {
  const sel = await anchorOn(page, locator);
  const clipSel = clip ? await anchorOn(page, clip) : null;
  if (settle) await sleep(settle);
  await teach.highlightDescriptor(page, { selector: sel, fallbackSelector: fallback }, label, pad, clipSel ? { selector: clipSel } : null);
  return sel;
}

// 按文字找元素高亮（抗 Vue 重渲染），tag 默认 UL
export async function highlightByText(page, text, { tag = 'UL', label, pad = 6, settle = 0 } = {}) {
  if (settle) await sleep(settle);
  await teach.highlightDescriptor(page, { text, tag }, label, pad, null);
}

// 等元素位置稳定（连续两次测量一致）
export async function waitStable(locator, { timeout = 4000, interval = 120 } = {}) {
  const deadline = Date.now() + timeout;
  let prev = null;
  while (Date.now() < deadline) {
    const b = await locator.boundingBox().catch(() => null);
    if (!b) return null;
    const key = [b.x, b.y, b.width, b.height].map((n) => Math.round(n)).join(',');
    if (prev === key) return b;
    prev = key;
    await sleep(interval);
  }
  return prev;
}

// ---------- 真人化鼠标 ----------
function easeInOut(p) {
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
}

export async function moveHuman(page, x, y, ms = 700, curvature = 0.18) {
  const start = await t(page, () => ({ ...window.__teach.cursor }));
  const sx = start.x ?? 960;
  const sy = start.y ?? 540;
  const dx = x - sx;
  const dy = y - sy;
  const dist = Math.hypot(dx, dy);
  if (dist < 3) return;
  const nx = -dy / (dist || 1);
  const ny = dx / (dist || 1);
  const bend = Math.min(120, dist * curvature) * (Math.random() > 0.5 ? 1 : -1);
  const cx = sx + dx * 0.5 + nx * bend;
  const cy = sy + dy * 0.5 + ny * bend;

  const frames = Math.max(8, Math.round(ms / 16));
  for (let i = 1; i <= frames; i++) {
    const p = easeInOut(i / frames);
    const q = 1 - p;
    const px = q * q * sx + 2 * q * p * cx + p * p * x;
    const py = q * q * sy + 2 * q * p * cy + p * p * y;
    await page.mouse.move(px, py);
    await sleep(ms / frames);
  }
}

export async function hover(page, locator, { label, ms = 650, pad = 5 } = {}) {
  await waitStable(locator).catch(() => null);
  const box = await locator.boundingBox();
  if (!box) throw new Error('hover: 元素无边界 ' + label);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await moveHuman(page, cx, cy, 620);
  await highlightElement(page, locator, { label, pad, settle: 0 });
  await sleep(ms);
  return box;
}

export async function clickHuman(page, locator, { label, holdMs = 520 } = {}) {
  const box = await hover(page, locator, { label: undefined, ms: holdMs });
  // 悬停后元素可能因动画/重渲染移动，按下前再量一次，避免点空
  const fresh = await locator.boundingBox().catch(() => null);
  const target = fresh || box;
  const cx = target.x + target.width / 2;
  const cy = target.y + target.height / 2;
  if (Math.abs(cx - (box.x + box.width / 2)) > 2 || Math.abs(cy - (box.y + box.height / 2)) > 2) {
    await page.mouse.move(cx, cy);
  }
  await teach.press(page, true);
  await page.mouse.down();
  await sleep(90);
  await page.mouse.up();
  await teach.press(page, false);
  await teach.ripple(page, cx, cy);
  await sleep(260);
  return target;
}

// 下拉选择：点开 → 等面板 → 点选项；失败重试（Element Plus 常见"开了又关"）
// 兼容 Element Plus / TDesign / Ant Design 三种常见弹层
export async function selectOption(page, select, optionText, { retries = 4, settle = 500 } = {}) {
  const dropdowns = [
    '.el-select-dropdown:visible .el-select-dropdown__item',
    '.t-select__dropdown:visible .t-select-option',
    '.t-popup:visible .t-select-option',
    '.ant-select-dropdown:visible .ant-select-item-option',
    '.el-select-dropdown__item:visible',
  ];
  for (let i = 1; i <= retries; i++) {
    await clickHuman(page, select);
    await sleep(settle);
    for (const sel of dropdowns) {
      const option = page.locator(sel, { hasText: optionText }).first();
      if (await option.count()) {
        await clickHuman(page, option);
        await sleep(450);
        return true;
      }
    }
    await sleep(300);
  }
  throw new Error('下拉选择失败：' + optionText);
}

export async function typeHuman(page, locator, text, { delay = 90 } = {}) {
  await locator.click();
  await page.keyboard.press((process.platform === 'darwin' ? 'Meta' : 'Control') + '+A');
  await sleep(120);
  const isCJK = /[\u4e00-\u9fa5]/.test(text);
  if (isCJK) {
    for (const ch of text) {
      await page.keyboard.insertText(ch);
      await sleep(delay + Math.random() * 60);
    }
  } else {
    for (const ch of text) {
      await page.keyboard.type(ch);
      await sleep(delay + Math.random() * 50);
    }
  }
  await sleep(180);
}

export async function scrollHuman(page, deltaY, { ms = 900, x = 960, y = 620 } = {}) {
  const steps = Math.max(6, Math.round(ms / 40));
  const eased = [];
  for (let i = 1; i <= steps; i++) eased.push(easeInOut(i / steps));
  let prev = 0;
  for (const p of eased) {
    const cur = Math.round(deltaY * p);
    await page.mouse.wheel(0, cur - prev);
    prev = cur;
    await sleep(ms / steps);
  }
}

// ---------- 分段录制 ----------
export async function prewarm(texts) {
  const out = [];
  for (const text of texts) {
    const file = await synthesize(text);
    out.push({ text, file, duration: probeDuration(file) });
  }
  return out;
}

let stepAnchor = null;
export function setStepAnchor() { stepAnchor = Date.now(); }

// 段落计时全部以"墙钟实测"为准：
// 音频轨按 start/end 拼，视频轨按墙钟录，二者同源才能对齐；
// 用计划时长拼音频会因为每段多出的几十~几百毫秒累积成片尾失步。
export function createSegmenter(page) {
  const segments = [];
  let lastEndAt = null;
  let anchor = null;
  return {
    segments,
    markStart() {
      const now = Date.now();
      lastEndAt = now;
      anchor = now;
      segments.sync = { flashWall: lastFlashWall || null, contentStartWall: now };
    },
    async step({ narration, caption, minHold = 0.9, tail = 0.45, keepHighlight = false, run }) {
      const audio = await synthesize(narration);
      const narrDur = probeDuration(audio);
      await teach.clearHighlight(page);
      const t0 = Date.now();
      const start = anchor ? (t0 - anchor) / 1000 : 0;
      // 首段的 gap 就是 markStart → 本段开始的距离
      const gap = lastEndAt !== null ? Math.max(0, (t0 - lastEndAt) / 1000) : start;
      if (caption !== null) await teach.caption(page, caption ?? narration);
      const t1 = Date.now();
      if (run) await run();
      const elapsed = (Date.now() - t1) / 1000;
      // 本段至少撑到：旁白播完 + tail，或动作做完 + minHold（都从 t0 起算）
      const hold = Math.max(narrDur + tail, elapsed + minHold, minHold);
      const wait = t0 + hold * 1000 - Date.now();
      if (wait > 0) await sleep(wait);
      const tEnd = Date.now();
      if (!keepHighlight) await teach.clearHighlight(page);
      const end = (tEnd - anchor) / 1000;
      const duration = Math.max(0.2, end - start);
      segments.push({
        audio, gap, target: gap + duration, start, end: start + duration,
        narration, caption: caption ?? narration,
      });
      lastEndAt = tEnd;                 // 与音频 part 的结束严格对齐（不含 clearHighlight）
      if (stepAnchor) {
        console.log(`STEP end@${((tEnd - stepAnchor) / 1000).toFixed(2)}s narr=${narrDur.toFixed(2)} gap=${gap.toFixed(2)} elapsed=${elapsed.toFixed(2)} dur=${duration.toFixed(2)}`);
      }
      return { narrDur, elapsed, target: gap + duration, gap, duration };
    },
  };
}

// 导出分段元数据 + SRT 字幕
export function exportSegments(segments, outDir, name) {
  const meta = segments.map((s, i) => ({
    index: i + 1,
    start: +s.start.toFixed(3),
    end: +s.end.toFixed(3),
    narration: s.narration,
    caption: s.caption,
  }));
  writeFileSync(`${outDir}/${name}.segments.json`, JSON.stringify(meta, null, 2), 'utf8');

  const fmt = (t) => {
    // 注意：先整体取毫秒再拆分，避免四舍五入把毫秒写成 1000
    const totalMs = Math.max(0, Math.round(t * 1000));
    const h = Math.floor(totalMs / 3600000);
    const m = Math.floor((totalMs % 3600000) / 60000);
    const sec = Math.floor((totalMs % 60000) / 1000);
    const ms = totalMs % 1000;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
  };
  const clean = (s) => String(s)
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
  let srt = '';
  let n = 0;
  segments.forEach((s, i) => {
    const text = clean(s.caption || '');
    if (!text) return;
    // 起点略晚、终点略早，读起来更贴画面；终点不能越过下一段起点，否则会出现两条字幕并存
    const start = Math.max(0, s.start + 0.05);
    let end = Math.max(start + 0.4, s.end - 0.15);
    const next = segments[i + 1];
    if (next && Number.isFinite(next.start)) end = Math.min(end, next.start - 0.06);
    if (end <= start + 0.05) end = start + 0.3;
    n += 1;
    srt += `${n}\n${fmt(start)} --> ${fmt(end)}\n${text}\n\n`;
  });
  writeFileSync(`${outDir}/${name}.srt`, srt, 'utf8');
  return { json: `${outDir}/${name}.segments.json`, srt: `${outDir}/${name}.srt` };
}

// ---------- 同步标记与合成 ----------
// 品红同步帧：整屏纯色、无过渡、保持 480ms（≥12 帧，掉帧也能检出）
// 检出后按「闪光起点 + 实测闪光到内容起点的墙钟间隔」裁头，不再用写死的 0.40s
let lastFlashWall = 0;

export async function flashMarker(page, { color = '#ff00ff', ms = 480 } = {}) {
  // 用页面里真正开始闪的时刻做墙钟基准：在 Node 侧先取时间会把 evaluate 排队耗时也算进 lead
  lastFlashWall = await page.evaluate(([c, ms]) => {
    let el = document.getElementById('__t_flash');
    if (!el) {
      el = document.createElement('div');
      el.id = '__t_flash';
      el.style.cssText = 'position:fixed;inset:0;z-index:2147483500;pointer-events:none';
      document.body.appendChild(el);
    }
    el.style.transition = 'none';       // 不能淡入淡出：首帧必须是纯色，否则检出点漂移
    el.style.display = 'block';
    el.style.background = c;
    el.style.opacity = '1';
    setTimeout(() => { el.style.opacity = '0'; }, ms);
    setTimeout(() => { el.style.display = 'none'; }, ms + 80);
    return Date.now();
  }, [color, ms]);
  await sleep(ms + 160);
  return lastFlashWall;
}

// 全帧平均色检同步帧：纯品红解码后约为 Y=106 / U=202 / V=222（BT.601）
// 要求连续 ≥6 帧（240ms）命中，避免 UI 里零星的紫红色被误判成闪光
export function detectFlash(file, { minFrames = 6 } = {}) {
  let out = '';
  try {
    out = execFileSync(FFMPEG, [
      '-hide_banner', '-i', file,
      '-vf', 'signalstats,metadata=print:file=-',
      '-f', 'null', '-',
    ], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 512 * 1024 * 1024 }).toString();
  } catch {
    return null;
  }
  const isMagenta = (y, u, v) => y > 92 && y < 122 && u > 186 && u < 218 && v > 206 && v < 240;
  const hits = [];
  let pts = null; let y = null; let u = null; let v = null;
  const flush = () => {
    if (pts !== null && isMagenta(y, u, v)) hits.push(pts);
    y = u = v = null;
  };
  for (const line of out.split(/\r?\n/)) {
    const mPts = line.match(/pts_time:([\d.]+)/);
    if (mPts) { flush(); pts = parseFloat(mPts[1]); continue; }
    const m = line.match(/signalstats\.(YAVG|UAVG|VAVG)=([\d.]+)/);
    if (m) {
      const val = parseFloat(m[2]);
      if (m[1] === 'YAVG') y = val; else if (m[1] === 'UAVG') u = val; else v = val;
    }
  }
  flush();

  const runs = [];
  for (const t of hits) {
    const last = runs[runs.length - 1];
    if (last && t - last.end <= 0.08) { last.end = t; last.frames += 1; } else runs.push({ start: t, end: t, frames: 1 });
  }
  const good = runs.filter((r) => r.frames >= minFrames);
  if (!good.length) return null;
  // 取持续最长的一段（同样长取最早），避免页面里偶发的品红区块盖过真正的同步帧
  good.sort((a, b) => b.frames - a.frames || a.start - b.start);
  return good[0];
}

// 兼容旧接口：只要起点秒数
export function detectFlashStart(file) {
  const hit = detectFlash(file);
  return hit ? hit.start : null;
}

// 取某一时刻的整帧平均色，用来复核裁头是否把同步帧裁干净
export function sampleFrameStats(file, at) {
  let out = '';
  try {
    out = execFileSync(FFMPEG, [
      '-hide_banner', '-ss', Math.max(0, at).toFixed(3), '-i', file, '-frames:v', '1',
      '-vf', 'signalstats,metadata=print:file=-', '-f', 'null', '-',
    ], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  } catch {
    return null;
  }
  const g = (k) => {
    const m = out.match(new RegExp('signalstats\\.' + k + '=([\\d.]+)'));
    return m ? parseFloat(m[1]) : null;
  };
  const y = g('YAVG'); const u = g('UAVG'); const v = g('VAVG');
  return y === null ? null : { y, u, v };
}

export async function finishRecording({ browser, context, page, outDir, audioSegments, name, timing }) {
  const video = page.video();
  await context.close();
  await browser.close();
  const webm = await video.path();

  const wav = `${outDir}/${name}.wav`;
  const total = buildAudioTrack(audioSegments, wav);

  // 音频时间轴 = 段落实测起点/终点；这里把两边长度对一下，差太多说明录制或拼接有问题
  const sync = audioSegments.sync || {};
  const leadWall = (sync.flashWall && sync.contentStartWall)
    ? (sync.contentStartWall - sync.flashWall) / 1000
    : null;
  const lastSeg = audioSegments[audioSegments.length - 1];

  let trim = 0;
  let webmDur = 0;
  try { webmDur = probeDuration(webm); } catch {}
  if (!(webmDur > 0)) throw new Error('录制文件时长读取失败，无法合成：' + webm);
  const wall = timing?.sessionStart ? (timing.closeAt - timing.sessionStart) / 1000 : 0;
  const contentWall = timing?.contentStart && timing?.closeAt ? (timing.closeAt - timing.contentStart) / 1000 : 0;
  console.log('TIMING wall=' + wall.toFixed(2) + ' webm=' + webmDur.toFixed(2)
    + ' contentStartOffset=' + (timing?.contentStart ? ((timing.contentStart - timing.sessionStart) / 1000).toFixed(2) : '?')
    + ' contentWall=' + contentWall.toFixed(2)
    + ' audio=' + total.toFixed(2)
    + (lastSeg ? ' audioEndOfContent=' + (audioSegments[audioSegments.length - 1].end || 0).toFixed(2) : ''));

  const hit = detectFlash(webm);
  if (hit) {
    const lead = leadWall ?? 0.40;
    trim = Math.max(0, hit.start + lead);
    console.log('SYNC-FLASH at', hit.start.toFixed(3), `(${hit.frames}帧)`, '+ lead', lead.toFixed(3), '→ trim', trim.toFixed(3));
  } else if (timing?.sessionStart && timing?.contentStart && webmDur > 0) {
    const delta = Math.max(0, wall - webmDur);
    trim = Math.max(0, (timing.contentStart - timing.sessionStart) / 1000 - delta);
    console.log('SYNC-ESTIMATE → trim', trim.toFixed(3));
  } else {
    console.warn('SYNC-WARN 未检出同步帧且没有 timing，trim=0：片头会带品红闪光，需人工核对');
  }
  // 裁头不能吃掉整支片（多半是页面里的品红区块被误判成同步帧）
  if (trim > webmDur - 1.0) {
    throw new Error(`同步帧位置异常：trim=${trim.toFixed(2)}s / 录制 ${webmDur.toFixed(2)}s，请检查页面是否有大面积品红色块`);
  }
  // 片尾也裁一下：closeAt 之后浏览器 flush 还会多录 1s 左右，留着只是定格画面
  const tailLimit = contentWall > 0 ? contentWall + 0.30 : Infinity;
  const videoDur = Math.max(0.2, Math.min(webmDur - trim, tailLimit));

  const mp4 = `${outDir}/${name}.mp4`;
  const args = ['-y'];
  if (trim > 0.05) args.push('-ss', trim.toFixed(3));
  args.push(
    '-i', webm, '-i', wav,
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18',
    '-pix_fmt', 'yuv420p', '-r', '25',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
    '-af', `loudnorm=I=-16:TP=-1.5:LRA=11,apad=whole_dur=${videoDur.toFixed(3)}`,
    '-movflags', '+faststart',
    '-t', videoDur.toFixed(3),
    '-shortest', mp4,
  );
  execFileSync(FFMPEG, args, { stdio: 'pipe' });

  // 裁完的第一帧不该是品红（说明同步帧残留 = 裁少了）
  const first = sampleFrameStats(mp4, 0.02);
  if (first && first.y > 92 && first.y < 122 && first.u > 186 && first.u < 218 && first.v > 206 && first.v < 240) {
    console.warn('SYNC-WARN 首帧仍是同步帧，裁头偏短：', JSON.stringify(first));
  }
  const drift = Math.abs(videoDur - total);
  if (drift > 1.0) console.warn(`SYNC-WARN 音视频长度差 ${drift.toFixed(2)}s（video=${videoDur.toFixed(2)} audio=${total.toFixed(2)}）`);

  const exported = exportSegments(audioSegments, outDir, name);
  return { mp4, webm, wav, audioDuration: total, trim, flashAt: hit ? hit.start : null, lead: leadWall, ...exported };
}

export { sleep };
