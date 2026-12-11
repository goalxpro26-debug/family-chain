// Family Chain - full 12-level autoplay sweep, GamePix build (owner full-gameplay-test rule).
// U-unlocks all levels on the title screen, turns the autoplay bot on, then
// wins every level 1..12 in turn via the level-select grid, recording the
// result of each. Writes verify/sweep_results.json.
// Usage: node verify/gpx/sweep_gpx.js (writes verify/gpx/sweep_results.json)
const { chromium } = require('/home/hatch/workspace/tools/pw-shot/node_modules/playwright-core');
const fs = require('fs');
const path = require('path');

const OUT = __dirname;
const W = 1136, H = 640;
const url = 'file:///home/hatch/workspace/defold/projects/family-chain/dist/html5/Family%20Chain/index.html';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Screenshot helper: Playwright's screenshot waits for fonts to load,
// which can stall past the 30s default while the wasm engine hogs the
// main thread at ~0.25 FPS headless. Long timeout + retries; a failed
// screenshot is evidence loss, not a game failure, so never stumble.
async function shot(page, name, strict) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const buf = await page.screenshot({ path: path.join(OUT, name), timeout: 120000 });
      return buf;
    } catch (e) {
      console.log('SHOT RETRY ' + name + ' attempt ' + (attempt + 1) + ': ' + e.message.split('\n')[0]);
      await sleep(3000);
    }
  }
  if (strict) throw new Error('screenshot failed after retries: ' + name);
  console.log('SHOT FAILED (non-fatal): ' + name);
  return null;
}

const results = [];
function log(...a) { console.log(...a); }

// Expected bot scores: 100 per item, no tangles (the bot never
// tangles in the Python simulator in tools/gen_levels.py).
const EXPECTED = { 1: 600, 2: 600, 3: 600, 4: 700, 5: 700, 6: 800,
  7: 800, 8: 900, 9: 900, 10: 1000, 11: 1000, 12: 1200 };

async function heldClick(page, x, y, holdMs) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await sleep(holdMs || 3000);
  await page.mouse.up();
  await sleep(400);
}
async function guiClick(page, x, y, holdMs) { await heldClick(page, x, H - y, holdMs); }
async function heldKey(page, key, holdMs) {
  await page.keyboard.down(key);
  await sleep(holdMs || 2500);
  await page.keyboard.up(key);
  await sleep(300);
}
async function state(page) {
  const title = await page.title();
  const m = {};
  title.split('|').forEach((part) => {
    const kv = part.split('=');
    if (kv.length === 2) m[kv[0]] = kv[1];
  });
  return m;
}
async function waitState(page, pred, timeoutMs, label, quiet) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const s = await state(page);
    if (pred(s)) return s;
    await sleep(100);
  }
  const s = await state(page);
  if (!quiet) log('TIMEOUT waiting for:', label, JSON.stringify(s));
  return s;
}
async function tapKeyExpect(page, key, pred, timeoutMs, label, quiet) {
  // Long holds: headless SwiftShader runs ~0.25 fps; short taps fall
  // between engine frames. The game debounces key repeats, so a 2.5s
  // hold cannot double-fire a toggle.
  for (let attempt = 0; attempt < 4; attempt++) {
    await heldKey(page, key, 2500);
    const s = await waitState(page, pred, timeoutMs, label, true);
    if (pred(s)) return s;
  }
  return await state(page);
}
async function clickExpect(page, x, y, pred, timeoutMs, label) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await guiClick(page, x, y);
    const s = await waitState(page, pred, timeoutMs, label, true);
    if (pred(s)) return s;
  }
  return await state(page);
}
// Turn the bot off, but ONLY if it is actually on: pressing A with
// auto already 0 toggles it ON.
async function ensureBotOff(page) {
  const cur = await state(page);
  if (cur.auto === '0') return cur;
  return await tapKeyExpect(page, 'a', (x) => x.auto === '0', 30000, 'autoplay off', true);
}
function levelXY(n) {
  const col = (n - 1) % 4, row = Math.floor((n - 1) / 4);
  return [218 + col * 240, 460 - row * 150];
}
// Win panel buttons (GUI y): NEXT LEVEL 208, REPLAY 123, LEVELS 38.
// Lose panel: TRY AGAIN 250, LEVELS 160.
async function winToLevels(page) {
  let s = await clickExpect(page, 568, 38, (x) => x.screen === 'levels', 15000, 'win -> levels');
  if (s.screen !== 'levels') {
    s = await clickExpect(page, 568, 123, (x) => x.screen === 'levels', 15000, 'win12 -> levels');
  }
  return s;
}
// Get back to the title screen from win / lose / play / levels.
async function backToTitle(page) {
  let s = await state(page);
  for (let i = 0; i < 4 && s.screen !== 'title'; i++) {
    if (s.screen === 'win') {
      s = await winToLevels(page);
      if (s.screen === 'levels') {
        s = await clickExpect(page, 568, 70, (x) => x.screen === 'title', 15000, 'levels -> title');
      }
    } else if (s.screen === 'lose') {
      s = await clickExpect(page, 568, 160, (x) => x.screen === 'levels', 15000, 'lose -> levels');
      if (s.screen === 'levels') {
        s = await clickExpect(page, 568, 70, (x) => x.screen === 'title', 15000, 'levels -> title');
      }
    } else if (s.screen === 'play') {
      s = await clickExpect(page, 1090, 618, (x) => x.screen === 'title', 15000, 'play -> title');
    } else if (s.screen === 'levels') {
      s = await clickExpect(page, 568, 70, (x) => x.screen === 'title', 15000, 'levels -> title');
    } else {
      break;
    }
    s = await state(page);
  }
  return s;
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
  const page = await browser.newPage({
    viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => { log('PAGEERROR:', e.message.slice(0, 200)); });
  page.on('console', (m) => {
    if (m.type() === 'error') log('CONSOLE-ERROR:', m.text().slice(0, 200));
  });

  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await sleep(2000);
  await page.evaluate(() => {
    if (location.protocol !== 'file:') return;
    const w = document.getElementById('running-from-file-warning');
    if (w) w.style.display = 'none';
    EngineLoader.load('canvas', 'FamilyChain');
  });
  await sleep(9000); // wasm engine boot
  let s = await waitState(page, (x) => x.screen === 'title', 30000, 'title state', true);
  log('title:', JSON.stringify(s));

  // U unlocks all levels on the title screen.
  s = await tapKeyExpect(page, 'u', (x) => x.screen === 'title', 5000, 'U unlock', true);
  log('unlocked all levels');

  for (let n = 1; n <= 12; n++) {
    // Bot OFF while navigating: with the bot on, the level can be won
    // inside the clickExpect poll and the play-screen sample is missed.
    s = await ensureBotOff(page);
    s = await state(page);
    if (s.screen !== 'levels') {
      if (s.screen !== 'title') s = await backToTitle(page);
      await guiClick(page, 400, 95); // LEVELS
      s = await waitState(page, (x) => x.screen === 'levels', 15000, 'levels screen opens');
    }
    const xy = levelXY(n);
    s = await clickExpect(page, xy[0], xy[1],
      (x) => x.screen === 'play' && parseInt(x.level || '0') === n,
      20000, 'level ' + n + ' tile');
    if (s.screen !== 'play' || parseInt(s.level || '0') !== n) {
      log('L' + n + ' FAILED TO START:', JSON.stringify(s));
      results.push({ level: n, won: false, score: 0, stars: 0,
        missionok: false, rot: 0, par: 0, error: 'did not start' });
      s = await backToTitle(page);
      continue;
    }
    log('L' + n + ' started: target=' + s.target +
      ' time=' + s.time + ' mission=' + s.mission);
    // Bot on: BFS pathfinder, wall-clock steps, win at target.
    s = await tapKeyExpect(page, 'a', (x) => x.auto === '1', 30000, 'autoplay on L' + n, true);
    s = await waitState(page, (x) => x.screen === 'win' || x.screen === 'lose',
      120000, 'L' + n + ' ends', true);
    const won = s.screen === 'win';
    const score = parseInt(s.score || '0');
    log('L' + n + ' ' + (won ? 'WIN' : 'LOSE') + ': score=' + score +
      ' (expected ' + EXPECTED[n] + ')' + ' stars=' + s.stars +
      ' missionok=' + s.missionok + ' items=' + s.items + ' time=' + s.time);
    await shot(page, 'sweep-L' + n + '-win.png');
    results.push({ level: n, won, score, expected: EXPECTED[n],
      stars: parseInt(s.stars || '0'),
      missionok: s.missionok === '1', items: parseInt(s.items || '0'),
      target: parseInt(s.target || '0'), time: parseInt(s.time || '0'),
      mission: s.mission || '' });
    s = await backToTitle(page);
  }

  const wins = results.filter((r) => r.won).length;
  const scoreMatch = results.filter((r) => r.won && r.score === r.expected).length;
  log(`\nSWEEP: ${wins}/12 levels won by autoplay, ${scoreMatch}/12 scores match solver`);
  results.forEach((r) => log('L' + r.level + ' ' + (r.won ? 'WIN ' : 'LOSE') +
    ' score=' + r.score + ' expected=' + r.expected + ' stars=' + r.stars +
    ' missionok=' + r.missionok + ' items=' + r.items + '/' + r.target +
    ' time_left=' + r.time));
  fs.writeFileSync(path.join(OUT, 'sweep_results.json'),
    JSON.stringify(results, null, 2));
  await browser.close();
  // Set exitCode (do NOT call process.exit): it truncates buffered
  // stdout when piped to a file and loses the tail of the log.
  process.exitCode = wins === 12 && scoreMatch === 12 ? 0 : 1;
})().catch((e) => { console.error('SWEEP CRASH:', e); process.exit(2); });
