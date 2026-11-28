// ============================================================
// 通用新片模板：复制到你的项目后，只改 4 个地方
//   1) BASE_URL / OUT / VER / LOGIN
//   2) NARR（旁白，一句一段）
//   3) 每个 seg.step 的 caption 与 run()
//   4) teach.step 的 i/total 与片尾 chapter
// 运行：node scripts/<片名>.mjs
// 依赖：../lib/recorder.mjs（skill 自带）
// ============================================================
import {
  launch, createSegmenter, prewarm, teach, finishRecording, sleep,
  flashMarker, setStepAnchor, highlightElement, highlightScope, highlightByText,
  clickHuman, typeHuman,
} from '../lib/recorder.mjs';
import { mkdirSync } from 'node:fs';

// ---------- 1) 改成你的项目 ----------
const BASE_URL = 'http://localhost:3000/';          // 你的系统入口
const OUT = './out/TODO-片名';                        // 产物目录
const VER = 'v2026-11-28-baseline';                  // 版本戳（建议带日期）
const LOGIN = {
  user: 'demo',
  pass: 'demo123',
  userSel: 'input[type="text"]',                     // ← 从 probe 结果抄
  passSel: 'input[type="password"]',
  submitSel: 'button:has-text("登录")',
};

// ---------- 2) 旁白（一句一段，与下面 seg.step 一一对应） ----------
const NARR = [
  '本片演示……（开场一句，说清这片讲什么）。',
  '先登录，输入账号和密码。',
  '登录后看左侧菜单，这个角色有几个菜单。',
  '进入目标页面，看列表和筛选。',
  '本片到此结束。',
];

// ---------- 3) 启动 ----------
mkdirSync(OUT, { recursive: true });
console.log('PREWARM...');
await prewarm(NARR);

const { browser, context, page, contextCreated } = await launch({ outDir: OUT });
const seg = createSegmenter(page);
const btn = (name) => page.getByRole('button', { name, exact: true }).first();

// 登录（通用版：填表 + 点登录 + 等一个登录后才有的元素）
const doLogin = async () => {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector(LOGIN.userSel, { timeout: 30000 });
  await sleep(1500);
  await typeHuman(page, page.locator(LOGIN.userSel).first(), LOGIN.user);
  await typeHuman(page, page.locator(LOGIN.passSel).first(), LOGIN.pass);
  await sleep(300);
  await clickHuman(page, page.locator(LOGIN.submitSel).first());
  // 等"登录后才出现的元素"：改成你系统里登录后一定有的东西
  await page.waitForSelector('nav, .sidebar, .layout, [class*=menu]', { timeout: 30000 }).catch(() => {});
  await sleep(3000);
};

// 导航（通用版：先点菜单，URL 不变再直连）
const nav = async (menuText, url) => {
  const item = page.locator('a, li, .menu-item', { hasText: menuText }).first();
  if (await item.count()) { await clickHuman(page, item).catch(() => {}); await sleep(1500); }
  if (url && !page.url().includes(url)) { await page.goto(url, { waitUntil: 'domcontentloaded' }); await sleep(1500); }
  await sleep(800);
};

// 等数据（通用版：等表格有行；有统计卡时再加一条"首卡数字>0"）
const waitData = async () => {
  await page.waitForSelector('table tbody tr, .el-table__body tr, .t-table tbody tr', { timeout: 25000 }).catch(() => {});
  await sleep(1000);
};

try {
  // ---------- 4) 开场 ----------
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector(LOGIN.userSel, { timeout: 30000 });
  await sleep(2000);

  await flashMarker(page);                             // 品红同步帧
  await teach.chapter(page, 'TODO-系统名', '操作演示', 'TODO-片名');
  await teach.stamp(page, VER);

  const contentStart = Date.now();
  seg.markStart();
  setStepAnchor();
  await sleep(420);

  await seg.step({ narration: NARR[0], caption: null, minHold: 3.0, run: async () => {} });
  await teach.chapter(page, null, null, null);
  await sleep(200);

  // ---------- 5) 逐段录制 ----------
  await teach.step(page, 1, 4);
  await seg.step({
    narration: NARR[1],
    caption: `账号 <b>${LOGIN.user}</b>`,
    run: async () => { await doLogin(); },
  });

  await teach.step(page, 2, 4);
  await seg.step({
    narration: NARR[2],
    caption: 'TODO：菜单数量',
    keepHighlight: true,
    run: async () => {
      // 菜单容器按 probe 结果改
      await highlightByText(page, 'TODO-菜单文字', { tag: 'UL', label: 'TODO-菜单数', pad: 6 });
      await sleep(1800);
    },
  });

  await teach.step(page, 3, 4);
  await seg.step({
    narration: NARR[3],
    caption: 'TODO：页面要点',
    run: async () => {
      await nav('TODO-菜单项', BASE_URL + 'TODO-路径');
      await waitData();
      await highlightElement(page, page.locator('table').first(), { label: 'TODO-列表', pad: 6, settle: 200, fallback: 'table' });
      await sleep(2200);
      await teach.clearHighlight(page);
    },
  });

  // ---------- 6) 片尾 ----------
  await seg.step({
    narration: NARR[4],
    caption: null,
    run: async () => {
      await teach.chapter(page, 'TODO-系统名', '演示结束', 'TODO-一句引导');
      await sleep(200);
    },
  });

  // ---------- 7) 合成 ----------
  const closeAt = Date.now();
  const result = await finishRecording({
    browser, context, page, outDir: OUT, audioSegments: seg.segments,
    name: 'TODO-片名', timing: { sessionStart: contextCreated, contentStart, closeAt },
  });
  console.log('DONE', JSON.stringify(result));
} catch (e) {
  console.error('ERROR', e);
  try { await page.screenshot({ path: OUT + '/error.png' }); } catch {}
  try { await context.close(); } catch {}
  try { await browser.close(); } catch {}
  process.exit(1);
}
