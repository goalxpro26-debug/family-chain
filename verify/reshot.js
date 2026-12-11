// Family Chain - recapture clean title + L1 play screenshots from
// the final bundle (for thumbnails). The play shot is taken after
// the mission banner expires (2.5s) and the bot has grown the chain
// to 4, so the board shows the family chain, groceries and rival.
// Usage: node verify/reshot.js
const { chromium } = require('/home/hatch/workspace/tools/pw-shot/node_modules/playwright-core');
const path = require('path');
const OUT = __dirname;
const W = 1136, H = 640;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function shot(page, name) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await page.screenshot({ path: path.join(OUT, name), timeout: 120000 }); }
    catch (e) { console.log('SHOT RETRY', name, attempt + 1); await sleep(3000); }
  }
  console.log('SHOT FAILED (non-fatal):', name);
  return null;
}
async function heldClick(page, x, y, holdMs) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await sleep(holdMs || 3000);
  await page.mouse.up();
  await sleep(400);
}
async function guiClick(page, x, y) { await heldClick(page, x, H - y); }
async function heldKey(page, key, holdMs) {
  await page.keyboard.down(key);
  await sleep(holdMs || 2500);
  await page.keyboard.up(key);
  await sleep(300);
}
async function state(page) {
  const t = await page.title();
  const m = {};
  t.split('|').forEach((part) => {
    const kv = part.split('=');
    if (kv.length === 2) m[kv[0]] = kv[1];
  });
  return m;
}
async function waitState(page, pred, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const s = await state(page);
    if (pred(s)) return s;
    await sleep(100);
  }
  return await state(page);
}
(async () => {
  const browser = await chromium.launch({
    executablePath: '/opt/meta-chromium/chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage',
      '--allow-file-access-from-files',
      '--use-gl=angle', '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--hatch-webgl-allowed-domains-file=' + path.join(OUT, 'webgl-policy-all.txt'),
      '--hatch-webgl-allowed-domains-sha256=8097045f0459c96c4cdc76e3a1af4e0f43f640b4b59c43d6db35e3641c0264c6',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,local-network-access-check',
      '--proxy-server=http://127.0.0.1:3129',
      '--proxy-bypass-list=localhost,127.0.0.1',
      '--single-process',
      '--js-flags=--max-old-space-size=1024',
      '--ignore-certificate-errors'],
  });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await page.goto('file:///home/hatch/workspace/defold/projects/family-chain/verify/redirect.html',
    { waitUntil: 'load', timeout: 120000 });
  await sleep(15000);
  let s = await waitState(page, (x) => x.screen === 'title', 30000);
  console.log('title:', s.screen);
  await shot(page, '01-title.png');
  await guiClick(page, 568, 200); // PLAY
  s = await waitState(page, (x) => x.screen === 'play', 30000);
  console.log('L1:', s.screen, 'level=' + s.level, 'time=' + s.time);
  await heldKey(page, 'a', 2500); // bot on
  // Shoot at 2 items: the mission banner (2.5s) is already gone by
  // then, and the bot still needs 4 more items to win, so the win
  // panel cannot appear before the shot.
  s = await waitState(page, (x) => parseInt(x.items || '0') >= 2, 90000);
  console.log('chain grown: items=' + s.items + ' chain=' + s.chain);
  await shot(page, '03-play.png');
  await browser.close();
  console.log('RESHOT DONE');
})().catch((e) => { console.error('RESHOT CRASH:', e); process.exit(2); });
