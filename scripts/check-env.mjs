// 环境自检：录屏教学视频工具链是否可用
// 用法：node scripts/check-env.mjs [工具根目录]
// 默认工具根目录 = 本 skill 根目录（也可用环境变量 VIDEO_TOOL_ROOT 指定）
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const HERE = import.meta.dirname;                       // .../tutorial-video-recorder/scripts
const argRoot = process.argv[2];
const root = resolve(argRoot || process.env.VIDEO_TOOL_ROOT || resolve(HERE, '..')); // skill 根

const checks = [];
const add = (name, ok, detail = '') => checks.push({ name, ok, detail });

// 1 Node
const major = Number(process.versions.node.split('.')[0]);
add('Node >= 18', major >= 18, 'v' + process.versions.node);

// 2 Edge（Playwright 用 channel: msedge）
const edgePaths = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
];
const edge = edgePaths.find((p) => existsSync(p));
add('Microsoft Edge', !!edge, edge || '未找到（可改用 playwright 自带 chromium：删掉 launch 里的 channel）');

// 3 依赖：优先本 skill 的 node_modules，其次同级 video/node_modules
const depRoots = [root, resolve(root, '..', 'video')];
const hasPkg = (p) => depRoots.find((d) => existsSync(resolve(d, 'node_modules', p)));
add('playwright-core', !!hasPkg('playwright-core'), hasPkg('playwright-core') || '未安装');
add('msedge-tts', !!hasPkg('msedge-tts'), hasPkg('msedge-tts') || '未安装');

const ffCands = [
  resolve(root, 'node_modules/ffmpeg-static/ffmpeg.exe'),
  resolve(root, 'node_modules/ffmpeg-static/ffmpeg'),
  resolve(root, '..', 'video', 'node_modules/ffmpeg-static/ffmpeg.exe'),
];
const ff = ffCands.find((p) => existsSync(p));
add('ffmpeg-static', !!ff, ff || '未安装（也可用 FFMPEG_PATH 指定）');

const fpCands = [
  resolve(root, 'node_modules/ffprobe-static/bin/win32/x64/ffprobe.exe'),
  resolve(root, 'node_modules/ffprobe-static/bin/linux/x64/ffprobe'),
  resolve(root, '..', 'video', 'node_modules/ffprobe-static/bin/win32/x64/ffprobe.exe'),
];
const fp = fpCands.find((p) => existsSync(p));
add('ffprobe-static', !!fp, fp || '未安装（也可用 FFPROBE_PATH 指定）');

// 4 核心文件
for (const f of ['lib/recorder.mjs', 'lib/overlay.mjs', 'scripts/qa.mjs', 'templates/新片模板.mjs', 'assets/demo.html']) {
  add(f, existsSync(resolve(root, f)), resolve(root, f));
}

// 5 VIDEO_ROOT 默认值是否等于本 skill 根目录
try {
  const rec = readFileSync(resolve(root, 'lib/recorder.mjs'), 'utf8');
  const m = rec.match(/export const VIDEO_ROOT = process\.env\.VIDEO_TOOL_ROOT \|\| path\.resolve\(HERE, '([^']+)'\)/);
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
