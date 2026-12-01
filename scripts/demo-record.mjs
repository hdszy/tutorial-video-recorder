// 自检：不依赖任何业务系统，录一支约 22 秒的 demo 片，证明整条链路可用
// 用法：node scripts/demo-record.mjs
import {
  launch, createSegmenter, prewarm, teach, finishRecording, sleep,
  flashMarker, setStepAnchor, highlightElement, highlightScope, clickHuman,
} from '../lib/recorder.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const OUT = path.join(ROOT, 'out', 'demo');
const PAGE = 'file:///' + path.join(ROOT, 'assets', 'demo.html').replace(/\\/g, '/');
const VER = 'v' + JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

const NARR = [
  '这是一支自检片，用来验证录屏、配音、字幕和合成是否正常。',
  '上面三张卡是工单指标，下面是业务列表。',
  '点处理按钮，数字会变化。',
  '自检完成。',
];

mkdirSync(OUT, { recursive: true });
console.log('PREWARM...');
await prewarm(NARR);

const { browser, context, page, contextCreated } = await launch({ outDir: OUT });
const seg = createSegmenter(page);

try {
  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await sleep(800);

  await flashMarker(page);
  await teach.chapter(page, '通用录屏 Skill', '自检', '不依赖业务系统');
  await teach.stamp(page, VER);
  const contentStart = Date.now();
  seg.markStart();
  setStepAnchor();
  await sleep(420);
  await seg.step({ narration: NARR[0], caption: null, minHold: 2.6, run: async () => {} });
  await teach.chapter(page, null, null, null);
  await sleep(200);

  await teach.step(page, 1, 3);
  await seg.step({
    narration: NARR[1],
    caption: '指标卡 + 列表',
    run: async () => {
      await highlightScope(page, 'div', ['本月工单', '办结率'], { label: '指标卡', pad: 6 });
      await sleep(1800);
      await teach.clearHighlight(page);
      await highlightElement(page, page.locator('table').first(), { label: '业务列表', pad: 6, settle: 200, fallback: 'table' });
      await sleep(1600);
      await teach.clearHighlight(page);
    },
  });

  await teach.step(page, 2, 3);
  await seg.step({
    narration: NARR[2],
    caption: '点击后数字变化',
    run: async () => {
      const btn = page.getByRole('button', { name: '处理', exact: true }).first();
      await clickHuman(page, btn);
      await sleep(1200);
      const n = await page.locator('#n1').innerText();
      console.log('N1-AFTER-CLICK', n);
      await highlightElement(page, page.locator('#n1'), { label: '已更新为 ' + n, pad: 8, settle: 200 });
      await sleep(1600);
      await teach.clearHighlight(page);
    },
  });

  await teach.step(page, 3, 3);
  await seg.step({
    narration: NARR[3],
    caption: null,
    run: async () => {
      await teach.chapter(page, '通用录屏 Skill', '自检通过', 'mp4 + srt 已生成');
      await sleep(200);
    },
  });

  const closeAt = Date.now();
  const result = await finishRecording({
    browser, context, page, outDir: OUT, audioSegments: seg.segments,
    name: 'skill-selfcheck', timing: { sessionStart: contextCreated, contentStart, closeAt },
  });
  console.log('DONE', JSON.stringify(result));
  // 自检必须连音画同步一起过，避免"能出片但声画不对"被当成通过
  const vs = spawnSync(process.execPath, [path.join(HERE, 'verify-sync.mjs'), result.mp4, result.json], { stdio: 'inherit' });
  if (vs.status !== 0) {
    console.error('自检失败：音画同步核对未通过');
    process.exit(2);
  }
} catch (e) {
  console.error('ERROR', e);
  try { await page.screenshot({ path: OUT + '/error.png' }); } catch {}
  try { await context.close(); } catch {}
  try { await browser.close(); } catch {}
  process.exit(1);
}
