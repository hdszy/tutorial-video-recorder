// 成片核对：旁白起点 vs 分镜起点（应为一个很小的常量偏差，不许逐段变大）
// 用法：node scripts/verify-sync.mjs "<mp4>" "<segments.json>"
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { FFMPEG } from '../lib/recorder.mjs';

const [mp4, json] = process.argv.slice(2);
if (!mp4 || !json || !existsSync(mp4) || !existsSync(json)) {
  console.error('用法: node verify-sync.mjs "<mp4>" "<segments.json>"');
  process.exit(1);
}

const segs = JSON.parse(readFileSync(json, 'utf8'));
const r = spawnSync(FFMPEG, ['-hide_banner', '-i', mp4, '-af', 'silencedetect=noise=-40dB:d=0.30', '-f', 'null', '-'], { encoding: 'utf8' });
const onsets = [...((r.stderr || '') + (r.stdout || '')).matchAll(/silence_end: ([\d.]+)/g)].map((m) => parseFloat(m[1]));

const rows = segs.map((s) => {
  const near = onsets.length
    ? onsets.reduce((a, b) => (Math.abs(b - s.start) < Math.abs(a - s.start) ? b : a), onsets[0])
    : NaN;
  return { i: s.index, start: s.start, onset: near, delta: Numbers(near, s.start) };
});
function Numbers(a, b) { return Number.isFinite(a) ? a - b : NaN; }

const deltas = rows.map((x) => x.delta).filter((x) => Number.isFinite(x));
const spread = deltas.length > 1 ? Math.max(...deltas) - Math.min(...deltas) : 0;
rows.forEach((x) => console.log(`#${x.i} 分镜 ${x.start.toFixed(2)}s 起音 ${Number.isFinite(x.onset) ? x.onset.toFixed(2) : '-'}s 偏差 ${Number.isFinite(x.delta) ? (x.delta >= 0 ? '+' : '') + x.delta.toFixed(3) : '-'}s`));
const ok = deltas.length > 0 && spread <= 0.25 && Math.abs(deltas.reduce((a, b) => a + b, 0) / deltas.length) <= 0.35;
console.log(`\n段数 ${rows.length}｜偏差范围 ${spread.toFixed(3)}s（≤0.25 为合格，逐段变大＝音轨被压缩）`);
console.log(ok ? '✅ 音画时间轴一致' : '⚠️ 音画时间轴不一致，逐段复看');
process.exit(ok ? 0 : 2);
