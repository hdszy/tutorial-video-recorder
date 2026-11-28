// 一键质检：规格 / 音量 / 关键抽帧
// 用法：node qa.mjs "路径\片子.mp4"
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, existsSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { FFMPEG, FFPROBE } from '../lib/recorder.mjs';

const file = process.argv[2];
if (!file || !existsSync(file)) {
  console.error('用法: node qa.mjs "<mp4路径>"');
  process.exit(1);
}

const name = basename(file, '.mp4');
const outDir = join(dirname(file), 'qa-' + Date.now().toString(36));
mkdirSync(outDir, { recursive: true });

const probe = execFileSync(FFPROBE, [
  '-v', 'error',
  '-show_entries', 'format=duration,size',
  '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate',
  '-of', 'default=nw=1', file,
]).toString().trim();

const durLine = probe.match(/duration=([\d.]+)/);
const dur = durLine ? parseFloat(durLine[1]) : 0;

let vol = '';
{
  const r = spawnSync(FFMPEG, ['-hide_banner', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  vol = (r.stderr || '') + (r.stdout || '');
}
const mean = (vol.match(/mean_volume:\s*(-?[\d.]+)/) || [])[1] || '?';
const max = (vol.match(/max_volume:\s*(-?[\d.]+)/) || [])[1] || '?';

const points = [0.1, 0.3, 0.5, 0.7, 0.9].map((p) => Math.max(0, dur * p));
points.forEach((t, i) => {
  execFileSync(FFMPEG, ['-y', '-v', 'error', '-ss', t.toFixed(2), '-i', file, '-frames:v', '1',
    join(outDir, `f${i}-${Math.round(t)}s.png`)], { stdio: 'pipe' });
});

const sizeMB = (statSync(file).size / 1024 / 1024).toFixed(1);
const pass = /H264|h264/.test(probe) && /AAC|aac/.test(probe) && dur > 5
  && parseFloat(mean) < -14 && parseFloat(mean) > -24 && parseFloat(max) <= -1.0;

console.log('=== QA:', name, '===');
console.log(probe);
console.log(`时长: ${dur.toFixed(1)}s  体积: ${sizeMB}MB  均值: ${mean}dB  峰值: ${max}dB`);
console.log('抽帧目录:', outDir);
console.log(pass ? '✅ 自动项通过（仍需人工看抽帧：无红框/无404/字幕不挡控件/高亮贴合）' : '⚠️ 自动项不达标，逐项核对');
process.exit(pass ? 0 : 2);
