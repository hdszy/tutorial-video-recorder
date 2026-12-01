// 成片核对：旁白起点 vs 分镜起点（应为一个很小的常量偏差，不许逐段变大）
// 用法：node scripts/verify-sync.mjs "<mp4>" "<segments.json>" [--window 0.9]
//
// 判据：
//   1) 每一段分镜都能在成片里找到对应起音（缺段直接不合格）；
//   2) 各段偏差的范围 ≤ 0.25s（逐段变大 = 音轨被压缩/错位）；
//   3) 偏差均值 |mean| ≤ 0.35s（整体偏移过大 = 裁头方向不对）。
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { FFMPEG } from '../lib/paths.mjs';

const argv = process.argv.slice(2);
const files = argv.filter((a) => !a.startsWith('--'));
const winArg = argv.indexOf('--window');
const WINDOW = winArg >= 0 && Number(argv[winArg + 1]) > 0 ? Number(argv[winArg + 1]) : 0.9;
const [mp4, json] = files;
if (!mp4 || !json || !existsSync(mp4) || !existsSync(json)) {
  console.error('用法: node verify-sync.mjs "<mp4>" "<segments.json>" [--window 0.9]');
  process.exit(1);
}

let segs;
try {
  segs = JSON.parse(readFileSync(json, 'utf8'));
} catch (e) {
  console.error('分镜 JSON 读取失败：' + e.message);
  process.exit(1);
}
if (!Array.isArray(segs) || !segs.length) {
  console.error('分镜 JSON 不是非空数组：' + json);
  process.exit(1);
}
const starts = segs.map((s) => Number(s.start));
if (starts.some((v) => !Number.isFinite(v))) {
  console.error('分镜 JSON 里有缺失/非法的 start 字段');
  process.exit(1);
}

const r = spawnSync(FFMPEG, ['-hide_banner', '-i', mp4, '-af', 'silencedetect=noise=-40dB:d=0.30', '-f', 'null', '-'], { encoding: 'utf8' });
const onsets = [...((r.stderr || '') + (r.stdout || '')).matchAll(/silence_end: ([\d.]+)/g)].map((m) => parseFloat(m[1]));
if (!onsets.length) {
  console.error('成片里没有检出任何起音点（全片静音？）');
  process.exit(2);
}

// 一对一匹配：分镜按顺序、起音按顺序，允许跳过段内停顿产生的多余起音；
// 用动态规划取「匹配段数最多、偏差绝对值最小」的方案，避免拿最近的起音错配到相邻段。
const n = segs.length;
const m = onsets.length;
const MISS = 5;        // 漏配一段的代价（远大于窗口内任何偏差）
const SKIP_ONSET = 0.02;
const INF = 1e9;
const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(INF));
const from = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(null));
dp[0][0] = 0;
for (let i = 0; i <= n; i++) {
  for (let j = 0; j <= m; j++) {
    const cur = dp[i][j];
    if (cur >= INF) continue;
    if (j < m && cur + SKIP_ONSET < dp[i][j + 1]) {
      dp[i][j + 1] = cur + SKIP_ONSET;
      from[i][j + 1] = { i, j, kind: 'skipOnset' };
    }
    if (i < n && cur + MISS < dp[i + 1][j]) {
      dp[i + 1][j] = cur + MISS;
      from[i + 1][j] = { i, j, kind: 'missSeg' };
    }
    if (i < n && j < m) {
      const delta = onsets[j] - starts[i];
      if (Math.abs(delta) <= WINDOW) {
        const cost = cur + Math.abs(delta);
        if (cost < dp[i + 1][j + 1]) {
          dp[i + 1][j + 1] = cost;
          from[i + 1][j + 1] = { i, j, kind: 'match' };
        }
      }
    }
  }
}

const matched = new Map();
let ci = n;
let cj = m;
while (ci > 0 || cj > 0) {
  const f = from[ci][cj];
  if (!f) break;
  if (f.kind === 'match') matched.set(f.i, f.j);
  ci = f.i;
  cj = f.j;
}

const rows = segs.map((s, i) => {
  const j = matched.get(i);
  const onset = j === undefined ? NaN : onsets[j];
  return {
    i: s.index ?? i + 1,
    start: starts[i],
    onset,
    delta: Number.isFinite(onset) ? onset - starts[i] : NaN,
  };
});
const missing = rows.filter((x) => !Number.isFinite(x.delta));
const deltas = rows.filter((x) => Number.isFinite(x.delta)).map((x) => x.delta);
const spread = deltas.length > 1 ? Math.max(...deltas) - Math.min(...deltas) : 0;
const mean = deltas.length ? deltas.reduce((a, b) => a + b, 0) / deltas.length : NaN;

rows.forEach((x) => console.log(`#${x.i} 分镜 ${x.start.toFixed(2)}s 起音 ${Number.isFinite(x.onset) ? x.onset.toFixed(2) : '-'}s 偏差 ${Number.isFinite(x.delta) ? (x.delta >= 0 ? '+' : '') + x.delta.toFixed(3) : '未匹配'}s`));

const complete = missing.length === 0;
const ok = complete && spread <= 0.25 && Math.abs(mean) <= 0.35;
console.log(`\n匹配 ${deltas.length}/${rows.length} 段｜偏差范围 ${spread.toFixed(3)}s（≤0.25 为合格，逐段变大＝音轨被压缩）｜均值 ${Number.isFinite(mean) ? (mean >= 0 ? '+' : '') + mean.toFixed(3) : '-'}s（|均值| ≤0.35）`);
if (!complete) console.log(`⚠️ 有 ${missing.length} 段找不到对应起音（${missing.map((x) => '#' + x.i).join('、')}）：成片与分镜不是同一条时间轴，或段内停顿被误判，先抽帧复看`);
console.log(ok ? '✅ 音画时间轴一致' : '⚠️ 音画时间轴不一致，逐段复看');
process.exit(ok ? 0 : 2);
