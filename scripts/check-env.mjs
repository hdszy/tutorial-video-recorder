// 环境自检：录屏教学视频工具链是否可用
// 用法：node scripts/check-env.mjs [工具根目录]
// 默认工具根目录 = 本 skill 根目录（也可用环境变量 VIDEO_TOOL_ROOT 指定）
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { FFMPEG, FFPROBE } from '../lib/paths.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));   // .../tutorial-video-recorder/scripts
const argRoot = process.argv[2];
const root = resolve(argRoot || process.env.VIDEO_TOOL_ROOT || resolve(HERE, '..')); // skill 根

const checks = [];
const add = (name, ok, detail = '') => checks.push({ name, ok, detail });
const cmdOk = (cmd, args = ['-version']) => {
  try {
    return spawnSync(cmd, args, { stdio: 'ignore', timeout: 15000 }).status === 0;
  } catch {
    return false;
  }
};

// 1 Node
const major = Number(process.versions.node.split('.')[0]);
add('Node >= 18', major >= 18, 'v' + process.versions.node);

// 2 浏览器（Playwright 默认 channel: msedge；也可在 launch 里换 chrome 或 executablePath）
const edgePaths = [
  process.env.EDGE_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/microsoft-edge',
  '/usr/bin/microsoft-edge-stable',
];
const edge = edgePaths.filter(Boolean).find((p) => existsSync(p));
const chromePaths = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];
const chrome = chromePaths.find((p) => existsSync(p));
add('Chromium 系浏览器', !!edge || !!chrome, edge
  ? 'Edge ' + edge
  : (chrome ? `Chrome ${chrome}（launch 时用 channel:'chrome' 或 executablePath）` : '未找到（装 Edge/Chrome，或用 launch({executablePath})）'));

// 3 依赖：装在工具根目录的 node_modules
const hasPkg = (p) => existsSync(resolve(root, 'node_modules', p));
add('playwright-core', hasPkg('playwright-core'), resolve(root, 'node_modules/playwright-core'));
add('msedge-tts', hasPkg('msedge-tts'), resolve(root, 'node_modules/msedge-tts'));

// 4 ffmpeg / ffprobe：lib/paths.mjs 已按「环境变量 → 本地 node_modules → PATH」解析
add('ffmpeg 可执行', cmdOk(FFMPEG), FFMPEG);
add('ffprobe 可执行', cmdOk(FFPROBE), FFPROBE);

// 5 核心文件
for (const f of [
  'lib/paths.mjs', 'lib/recorder.mjs', 'lib/overlay.mjs',
  'scripts/qa.mjs', 'scripts/verify-sync.mjs',
  'templates/新片模板.mjs', 'assets/demo.html',
]) {
  add(f, existsSync(resolve(root, f)), resolve(root, f));
}

// 6 VIDEO_ROOT 默认值是否等于本工具根目录
try {
  const src = readFileSync(resolve(root, 'lib/paths.mjs'), 'utf8');
  const m = src.match(/export const VIDEO_ROOT = process\.env\.VIDEO_TOOL_ROOT \|\| path\.resolve\(HERE, '([^']+)'\)/);
  const rel = m ? m[1] : null;
  const effective = rel ? resolve(root, 'lib', rel).toLowerCase() : '';
  add('VIDEO_ROOT 解析正确', !!rel && effective === root.toLowerCase(), rel ? `${root}/lib/${rel} → ${effective}` : '未找到 VIDEO_ROOT 定义（旧版硬编码？）');
} catch (e) {
  add('VIDEO_ROOT 检查', false, String(e.message).slice(0, 80));
}

for (const c of checks) console.log(`${c.ok ? 'OK  ' : 'FAIL'}  ${c.name}${c.detail ? '  — ' + c.detail : ''}`);
const failed = checks.filter((c) => !c.ok).length;
console.log(`\n工具根目录: ${root}`);
console.log(failed === 0 ? 'ENV-OK 环境可用' : `ENV-FAIL ${failed} 项不满足`);
process.exit(failed === 0 ? 0 : 1);
