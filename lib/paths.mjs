// 路径与二进制解析：只做环境定位，不加载浏览器/TTS
// 供 recorder.mjs 与 qa.mjs / verify-sync.mjs 等离线脚本共用，避免质检脚本被迫加载 playwright
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 工具根目录 = 本文件上一级（skill/lib -> skill），可用环境变量覆盖
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const VIDEO_ROOT = process.env.VIDEO_TOOL_ROOT || path.resolve(HERE, '..');

const EXE = process.platform === 'win32' ? '.exe' : '';
const firstExisting = (cands, fallback) => cands.filter(Boolean).find((p) => existsSync(p)) || fallback;

// ffmpeg/ffprobe：环境变量 → 本地 node_modules → PATH 里的命令
// 注意：找不到任何本地文件时必须回退到命令名，不能返回 undefined（否则 execFileSync 直接崩）
export const FFMPEG = firstExisting([
  process.env.FFMPEG_PATH,
  path.join(VIDEO_ROOT, `node_modules/ffmpeg-static/ffmpeg${EXE}`),
], 'ffmpeg');
// ffprobe-static 各平台目录：win32/darwin/linux × ia32/x64/arm64。
// 只认「本机平台 + 本机架构」；Windows ARM64 可用 x64 版（系统自带模拟），
// 其它组合（如 Linux ARM64）没有对应二进制时宁可回退 PATH，也不要拿到跑不起来的 x64 文件。
const exactProbe = path.join(VIDEO_ROOT, `node_modules/ffprobe-static/bin/${process.platform}/${process.arch}/ffprobe${EXE}`);
const x64Probe = process.platform === 'win32'
  ? path.join(VIDEO_ROOT, `node_modules/ffprobe-static/bin/win32/x64/ffprobe${EXE}`)
  : null;
export const FFPROBE = firstExisting([
  process.env.FFPROBE_PATH,
  exactProbe,
  x64Probe,
], 'ffprobe');

export const CACHE = path.join(VIDEO_ROOT, 'out/cache');
