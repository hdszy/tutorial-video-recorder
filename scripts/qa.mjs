// 一键质检：规格 / 流 / 音量 / 时长一致性 + 关键抽帧
// 用法：node qa.mjs "路径/片子.mp4" [--size 1920x1080] [--min-dur 5]
// 竖屏（高 > 宽）默认按 430x932 校验；其他尺寸用 --size 覆盖。
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { FFMPEG, FFPROBE } from '../lib/paths.mjs';

const argv = process.argv.slice(2);
const file = argv.find((a) => !a.startsWith('--'));
const optVal = (k, d) => {
  const i = argv.indexOf(k);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};
if (!file || !existsSync(file)) {
  console.error('用法: node qa.mjs "<mp4路径>" [--size 1920x1080] [--min-dur 5]');
  process.exit(1);
}
const minDur = Number(optVal('--min-dur', 5)) || 5;
const sizeArg = String(optVal('--size', '')).match(/^(\d+)x(\d+)$/);

const name = basename(file, '.mp4');
const outDir = join(dirname(file), 'qa-' + Date.now().toString(36));
mkdirSync(outDir, { recursive: true });

const probeJson = JSON.parse(execFileSync(FFPROBE, [
  '-v', 'error',
  '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate,duration:format=duration,size',
  '-of', 'json', file,
], { encoding: 'utf8' }));
const fmt = probeJson.format || {};
const streams = probeJson.streams || [];
const v = streams.find((s) => s.codec_type === 'video') || {};
const a = streams.find((s) => s.codec_type === 'audio') || {};
const subs = streams.filter((s) => s.codec_type === 'subtitle');
const dur = Number(fmt.duration) || 0;

const fpsOf = (s) => {
  const [n, d] = String(s || '0/1').split('/').map(Number);
  return d ? n / d : 0;
};
const fps = fpsOf(v.avg_frame_rate) || fpsOf(v.r_frame_rate);
const expect = sizeArg
  ? { w: Number(sizeArg[1]), h: Number(sizeArg[2]) }
  : (v.width < v.height ? { w: 430, h: 932 } : { w: 1920, h: 1080 });

let vol = '';
{
  const r = spawnSync(FFMPEG, ['-hide_banner', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  vol = (r.stderr || '') + (r.stdout || '');
}
const mean = (vol.match(/mean_volume:\s*(-?[\d.]+)/) || [])[1] || 'NaN';
const max = (vol.match(/max_volume:\s*(-?[\d.]+)/) || [])[1] || 'NaN';

// 有分镜时顺带核对时长（成片应比最后一段结束多 0.3~1.5s 的收尾）
let segDur = null;
const jsonPath = file.replace(/\.mp4$/i, '.segments.json');
if (existsSync(jsonPath)) {
  try {
    const segs = JSON.parse(readFileSync(jsonPath, 'utf8'));
    if (Array.isArray(segs) && segs.length) segDur = Number(segs[segs.length - 1].end) || null;
  } catch {}
}

const checks = [];
const add = (name, ok, detail) => checks.push({ name, ok, detail });
add('视频流 H.264', /h264/i.test(v.codec_name || ''), v.codec_name || '无');
add('音频流 AAC', /aac/i.test(a.codec_name || ''), a.codec_name || '无');
add('分辨率', v.width === expect.w && v.height === expect.h, `${v.width}x${v.height}（期望 ${expect.w}x${expect.h}）`);
add('帧率 25fps', Math.abs(fps - 25) <= 0.6, Number.isFinite(fps) ? fps.toFixed(2) + 'fps' : '读取失败');
add('无字幕流（字幕只出 .srt）', subs.length === 0, subs.length ? `发现 ${subs.length} 条字幕流` : '0 条');
add('音视频时长一致', (() => {
  const vd = Number(v.duration); const ad = Number(a.duration);
  if (!Number.isFinite(vd) || !Number.isFinite(ad)) return true;
  return Math.abs(vd - ad) <= 1.0;
})(), `video=${Number(v.duration || 0).toFixed(2)}s audio=${Number(a.duration || 0).toFixed(2)}s`);
add('时长下限', dur >= minDur, `${dur.toFixed(1)}s（≥${minDur}s）`);
if (segDur) add('与分镜时长一致', Math.abs(dur - segDur) <= 1.5, `成片 ${dur.toFixed(1)}s vs 末段 ${segDur.toFixed(1)}s`);
add('音量均值', parseFloat(mean) >= -24 && parseFloat(mean) <= -14, mean + 'dB（-24 ~ -14）');
add('音量峰值', parseFloat(max) <= -1.0, max + 'dB（≤ -1.0）');

const points = [0.1, 0.3, 0.5, 0.7, 0.9].map((p) => Math.max(0, dur * p));
points.forEach((t, i) => {
  execFileSync(FFMPEG, ['-y', '-v', 'error', '-ss', t.toFixed(2), '-i', file, '-frames:v', '1',
    join(outDir, `f${i}-${Math.round(t)}s.png`)], { stdio: 'pipe' });
});

const sizeMB = (statSync(file).size / 1024 / 1024).toFixed(1);
const srtOk = existsSync(file.replace(/\.mp4$/i, '.srt'));
const failed = checks.filter((c) => !c.ok);

console.log('=== QA:', name, '===');
for (const c of checks) console.log(`${c.ok ? 'OK  ' : 'FAIL'}  ${c.name}  — ${c.detail}`);
console.log(`时长: ${dur.toFixed(1)}s  体积: ${sizeMB}MB  字幕文件: ${srtOk ? '有 .srt' : '缺 .srt（如用硬字幕可忽略）'}`);
console.log('抽帧目录:', outDir);
console.log(failed.length === 0
  ? '✅ 自动项通过（仍需人工看抽帧：无红框/无404/无字幕条/高亮贴合）'
  : `⚠️ 自动项 ${failed.length} 项不达标，逐项核对`);
process.exit(failed.length === 0 ? 0 : 2);
