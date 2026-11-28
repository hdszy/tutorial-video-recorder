// 录制核心库：启动、教学层、真人化操作、配音、合成
import { chromium } from 'playwright-core';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import {
  mkdirSync, existsSync, readFileSync, writeFileSync, createWriteStream, statSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OVERLAY_INSTALL } from './overlay.mjs';

// 通用化：工具根目录 = 本文件上一级（skill/lib -> skill），可用环境变量覆盖
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const VIDEO_ROOT = process.env.VIDEO_TOOL_ROOT || path.resolve(HERE, '..');

// ffmpeg/ffprobe：优先环境变量，其次本地 node_modules，最后常见安装路径
const firstExisting = (cands) => cands.find((p) => p && existsSync(p)) || cands[0];
export const FFMPEG = firstExisting([
  process.env.FFMPEG_PATH,
  path.join(VIDEO_ROOT, 'node_modules/ffmpeg-static/ffmpeg.exe'),
  path.join(VIDEO_ROOT, 'node_modules/ffmpeg-static/ffmpeg'),
  'ffmpeg',
]);
export const FFPROBE = firstExisting([
  process.env.FFPROBE_PATH,
  path.join(VIDEO_ROOT, 'node_modules/ffprobe-static/bin/win32/x64/ffprobe.exe'),
  path.join(VIDEO_ROOT, 'node_modules/ffprobe-static/bin/linux/x64/ffprobe'),
  'ffprobe',
]);
export const CACHE = path.join(VIDEO_ROOT, 'out/cache');
mkdirSync(CACHE + '/tts', { recursive: true });

export const VOICE = 'zh-CN-XiaoxiaoNeural';
export const RATE = '-4%';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 配音 ----------
const ttsCache = new Map();

export async function synthesize(text, { voice = VOICE, rate = RATE } = {}) {
  const key = createHash('md5').update(`${voice}|${rate}|${text}`).digest('hex').slice(0, 16);
  const file = `${CACHE}/tts/${key}.mp3`;
  if (existsSync(file) && statSync(file).size > 1000) return file;

  let lastErr = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 30000, synthesisTimeoutMs: 90000 });
    try {
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
      const { audioStream } = tts.toStream(text, { rate });
      await new Promise((resolve, reject) => {
        const ws = createWriteStream(file);
        audioStream.pipe(ws);
        audioStream.on('error', reject);
        ws.on('finish', resolve);
        ws.on('error', reject);
        setTimeout(() => reject(new Error('tts timeout')), 90000);
      });
    } catch (e) {
      lastErr = e;
      console.warn(`  TTS 第 ${attempt} 次失败：${String(e.message).slice(0, 80)}`);
      await sleep(1500 * attempt);
    } finally {
      try { tts.close(); } catch {}
    }
    if (existsSync(file) && statSync(file).size > 1000) return file;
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
  const stamp = Date.now();
  const listFile = `${CACHE}/concat-${stamp}.txt`;
  const parts = [];
  segments.forEach((s, i) => {
    const part = `${CACHE}/part-${stamp}-${i}.wav`;
    const delayMs = Math.max(0, Math.round((s.gap || 0) * 1000));
    execFileSync(FFMPEG, [
      '-y', '-i', s.audio,
      '-af', `aresample=48000,adelay=${delayMs}:all=1,apad=whole_dur=${s.target.toFixed(3)}`,
      '-ac', '1', '-c:a', 'pcm_s16le', part,
    ], { stdio: 'pipe' });
    parts.push(part);
  });
  writeFileSync(listFile, parts.map((p) => `file '${p}'`).join('\n'), 'utf8');
  execFileSync(FFMPEG, [
    '-y', '-f', 'concat', '-safe', '0', '-i', listFile,
    '-c:a', 'pcm_s16le', outFile,
  ], { stdio: 'pipe' });
  return probeDuration(outFile);
}

// ---------- 浏览器 ----------
export async function launch({ outDir, width = 1920, height = 1080, storageState, blockThirdParty = true, hide404Toasts = true } = {}) {
  mkdirSync(outDir, { recursive: true });
  const contextCreated = Date.now();
  const browser = await chromium.launch({
    channel: 'msedge',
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
  await context.addInitScript(OVERLAY_INSTALL);
  if (hide404Toasts) {
    // 应用里有与本片无关的 404 提示（工作台路由缺失），录制时只隐藏含 404 的提示，其他提示保留
    await context.addInitScript(() => {
      const sweep = () => {
        document.querySelectorAll('.el-message').forEach((el) => {
          if ((el.textContent || '').includes('404')) el.style.display = 'none';
        });
      };
      setInterval(sweep, 150);
    });
  }
  if (blockThirdParty) {
    // 外部天地图脚本常拖慢/卡死页面加载（index.html 里的同步 script），录制时一律拦掉
    await context.route(/api\.tianditu\.gov\.cn/, (route) => route.abort().catch(() => {}));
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
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await teach.press(page, true);
  await page.mouse.down();
  await sleep(90);
  await page.mouse.up();
  await teach.press(page, false);
  await teach.ripple(page, cx, cy);
  await sleep(260);
  return box;
}

// 下拉选择：点开 → 等面板 → 点选项；失败重试（Element Plus 常见"开了又关"）
export async function selectOption(page, select, optionText, { retries = 4, settle = 500 } = {}) {
  for (let i = 1; i <= retries; i++) {
    await clickHuman(page, select);
    await sleep(settle);
    const option = page.locator('.el-select-dropdown:visible .el-select-dropdown__item', { hasText: optionText }).first();
    if (await option.count()) {
      await clickHuman(page, option);
      await sleep(450);
      return true;
    }
    await sleep(300);
  }
  throw new Error('下拉选择失败：' + optionText);
}

export async function typeHuman(page, locator, text, { delay = 90 } = {}) {  await locator.click();
  await page.keyboard.press('Control+A');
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

export function createSegmenter(page) {
  const segments = [];
  let lastEndAt = null;
  let anchor = null;
  return {
    segments,
    markStart() { lastEndAt = Date.now(); anchor = Date.now(); },
    async step({ narration, caption, minHold = 0.9, tail = 0.45, keepHighlight = false, run }) {
      const audio = await synthesize(narration);
      const narrDur = probeDuration(audio);
      await teach.clearHighlight(page);
      const t0 = Date.now();
      const segStart = anchor ? (t0 - anchor) / 1000 : 0;
      const gap = lastEndAt ? Math.max(0, (t0 - lastEndAt) / 1000) : 0;
      if (caption !== null) await teach.caption(page, caption ?? narration);
      const t1 = Date.now();
      if (run) await run();
      const elapsed = (Date.now() - t1) / 1000;
      const body = Math.max(narrDur + tail, elapsed + minHold, minHold);
      const target = gap + body;
      const wait = target - gap - elapsed;
      if (wait > 0) await sleep(wait * 1000);
      if (!keepHighlight) await teach.clearHighlight(page);
      segments.push({
        audio, gap, target, start: segStart, end: segStart + target,
        narration, caption: caption ?? narration,
      });
      lastEndAt = Date.now();
      if (stepAnchor) {
        console.log(`STEP end@${((Date.now() - stepAnchor) / 1000).toFixed(2)}s narr=${narrDur.toFixed(2)} gap=${gap.toFixed(2)} elapsed=${elapsed.toFixed(2)} target=${target.toFixed(2)}`);
      }
      return { narrDur, elapsed, target, gap };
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
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const sec = Math.floor(t % 60);
    const ms = Math.round((t - Math.floor(t)) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
  };
  let srt = '';
  let n = 0;
  for (const s of segments) {
    const text = (s.caption || '').replace(/<[^>]+>/g, '').trim();
    if (!text) continue;
    n += 1;
    srt += `${n}\n${fmt(s.start + 0.05)} --> ${fmt(Math.max(s.start + 0.2, s.end - 0.15))}\n${text}\n\n`;
  }
  writeFileSync(`${outDir}/${name}.srt`, srt, 'utf8');
  return { json: `${outDir}/${name}.segments.json`, srt: `${outDir}/${name}.srt` };
}

// ---------- 合成 ----------
// ---------- 同步标记与合成 ----------
export async function flashMarker(page, { color = '#ff00ff', ms = 240 } = {}) {
  await page.evaluate(([c, ms]) => {
    let el = document.getElementById('__t_flash');
    if (!el) {
      el = document.createElement('div');
      el.id = '__t_flash';
      el.style.cssText = 'position:fixed;inset:0;z-index:2147483500;pointer-events:none;transition:opacity .12s linear';
      document.body.appendChild(el);
    }
    el.style.background = c;
    el.style.opacity = '1';
    setTimeout(() => { el.style.opacity = '0'; }, ms);
  }, [color, ms]);
  await sleep(ms + 140);
}

export function detectFlashStart(file) {
  let out = '';
  try {
    out = execFileSync(FFMPEG, [
      '-hide_banner', '-i', file,
      '-vf', 'crop=64:64:900:500,signalstats,metadata=print:file=-',
      '-f', 'null', '-',
    ], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 128 * 1024 * 1024 }).toString();
  } catch (e) {
    return null;
  }
  const lines = out.split(/\r?\n/);
  let pts = null; let y = null; let u = null; let v = null; let pushed = false;
  const hits = [];
  for (const line of lines) {
    const mPts = line.match(/pts_time:([\d.]+)/);
    if (mPts) { pts = parseFloat(mPts[1]); y = u = v = null; pushed = false; continue; }
    const mY = line.match(/signalstats\.YAVG=([\d.]+)/);
    if (mY) { y = parseFloat(mY[1]); continue; }
    const mU = line.match(/signalstats\.UAVG=([\d.]+)/);
    if (mU) { u = parseFloat(mU[1]); continue; }
    const mV = line.match(/signalstats\.VAVG=([\d.]+)/);
    if (mV) { v = parseFloat(mV[1]); }
    if (!pushed && pts !== null && y !== null && u !== null && v !== null) {
      pushed = true;
      if (y > 96 && y < 116 && u > 190 && u < 212 && v > 210 && v < 232) hits.push(pts);
    }
  }
  return hits.length ? Math.min(...hits) : null;
}

export async function finishRecording({ browser, context, page, outDir, audioSegments, name, timing }) {
  const video = page.video();
  await context.close();
  await browser.close();
  const webm = await video.path();

  const wav = `${outDir}/${name}.wav`;
  const total = buildAudioTrack(audioSegments, wav);

  let trim = 0;
  let webmDur = 0;
  try { webmDur = probeDuration(webm); } catch {}
  const wall = timing?.sessionStart ? (timing.closeAt - timing.sessionStart) / 1000 : 0;
  console.log('TIMING wall=' + wall.toFixed(2) + ' webm=' + webmDur.toFixed(2) + ' contentStartOffset=' + (timing?.contentStart ? ((timing.contentStart - timing.sessionStart) / 1000).toFixed(2) : '?'));

  const flashAt = detectFlashStart(webm);
  if (flashAt !== null) {
    trim = Math.max(0, flashAt + 0.40);
    console.log('SYNC-FLASH at', flashAt.toFixed(3), '→ trim', trim.toFixed(3));
  } else if (timing?.sessionStart && timing?.contentStart && webmDur > 0) {
    const delta = Math.max(0, wall - webmDur);
    trim = Math.max(0, (timing.contentStart - timing.sessionStart) / 1000 - delta);
    console.log('SYNC-ESTIMATE → trim', trim.toFixed(3));
  }
  const videoDur = Math.max(0.2, webmDur - trim);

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
    '-shortest', mp4,
  );
  execFileSync(FFMPEG, args, { stdio: 'pipe' });
  const exported = exportSegments(audioSegments, outDir, name);
  return { mp4, webm, wav, audioDuration: total, trim, flashAt, ...exported };
}

export { sleep };
