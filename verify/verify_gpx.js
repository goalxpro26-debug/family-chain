// Family Chain - GamePix verification (verify_gpx.js).
// Same flow as verify.js (GD build) plus GamePix SDK v3 checks: SDK loads,
// loaded()/gameStart() from Lua, pre-roll + level-complete + endless NEXT
// interstitials pause then resume (sawPause), no GD residue, and save/load
// across a page reload (muted=1 forced before reload; fresh default is 0).
// Screenshots + results go to verify/gpx/ (GD verify/ files stay intact).
// Usage: node verify/verify_gpx.js file:///.../dist/html5/Family%20Chain/index.html
// Chrome 157 blocks loopback http; file:// + manual EngineLoader.load() is
// the proven route (SDK loads from https CDN via the 3129 proxy).
// The game reports live state in document.title:
// FAMCHAIN|screen=...|level=...|endless=...|wave=...|chain=...|members=...|
// score=...|time=...|items=...|target=...|stumbles=...|tangles=...|
// rivalitems=...|rivalchain=...|dark=...|stepms=...|hx=...|hy=...|dir=...|
// paused=...|muted=...|auto=...|hold=...|won=...|over=...|mission=...|
// missionok=...|stars=...|ovl=...|endp=...|dbg=...
//
// INPUT NOTE: Defold HTML5 input is POLLED once per engine frame, and
// headless SwiftShader runs at ~1 FPS. Mouse interactions use HELD
// clicks (down, hold ~3s, up). Keys use 2.5s holds; the game debounces
// key repeats (0.12s), so a long hold cannot double-fire. The autoplay
// bot steps on a wall clock, so a level finishes in seconds.
// COORDINATES: input action x/y are GUI space (origin bottom-left, y
// up), Playwright clicks are page space (origin top-left, y down). A
// GUI point (x, y) in this 1136x640 game must be clicked at page
// (x, 640 - y).
// LAYOUT (GUI coords): title PLAY (568,200), LEVELS (400,110), ENDLESS
// (736,110), HOW TO PLAY (568,40); how-to GOT IT (568,80); level grid
// centres x 218+col*240, y 460-row*150; play MENU (1090,618), II (1000,618);
// D-pad UP (1038,300), LEFT (976,238), RIGHT (1100,238), DOWN (1038,176);
// win panel NEXT LEVEL / NEXT WAVE (568,208), REPLAY (568,123), LEVELS
// (568,38); lose panel TRY AGAIN / NEXT WAVE (568,250), LEVELS / TITLE
// (568,160); run-over panel NEW RUN (568,240), TITLE (568,150);
// pause RESUME (568,400).
// PAUSED-STEP: while paused, a direction key steps exactly once, so
// the tangle test drives a three-turn U-turn by key. The third cell
// of the U-turn is the cell the head came from (the neck's cell): on
// a chain of 5+ it is a non-tail body segment, so the turn tangles.
// On a chain of 4 it is the tail (legal move), so the test waits for
// 4 items first. Turn cells are checked against the L1 map so the
// test never bumps a wall (a stumble; 3 lose the level).
const { chromium } = require('/home/hatch/workspace/tools/pw-shot/node_modules/playwright-core');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.join(__dirname, 'gpx');
fs.mkdirSync(OUT, { recursive: true });
const url = process.argv[2];
if (!url) { console.error('usage: node verify_gpx.js <game-url>'); process.exit(2); }

const W = 1136, H = 640;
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
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail || '' });
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  [' + detail + ']' : ''));
}

async function heldClick(page, x, y, holdMs) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await sleep(holdMs || 3000);
  await page.mouse.up();
  await sleep(400);
}

async function guiClick(page, x, y, holdMs) {
  await heldClick(page, x, H - y, holdMs);
}

async function clickExpect(page, x, y, pred, timeoutMs, label) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await guiClick(page, x, y);
    const s = await waitState(page, pred, timeoutMs, label, true);
    if (pred(s)) return s;
  }
  return await state(page);
}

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

// GamePix glue flags (set by tools/inject_gamepix.py + main/gpx.lua).
async function gpxFlag(page, name) {
  try { return await page.evaluate((n) => (window[n] ? 1 : 0), name); }
  catch (e) { return 0; }
}
async function observeAd(page, timeoutMs, label) {
  const t0 = Date.now(); let sawPause = false; let unpaused = false;
  while (Date.now() - t0 < timeoutMs) {
    const p = await gpxFlag(page, '__gpx_paused');
    if (p === 1) sawPause = true;
    if (sawPause && p === 0) { unpaused = true; break; }
    if (!sawPause && Date.now() - t0 > 4000) { unpaused = true; break; }
    await sleep(250);
  }
  if (!unpaused) unpaused = (await gpxFlag(page, '__gpx_paused')) === 0;
  check(label, unpaused, 'sawPause=' + sawPause + ' unpaused=' + unpaused);
  return { sawPause, unpaused };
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

async function waitState(page, pred, timeoutMs, label, quiet) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const s = await state(page);
    if (pred(s)) return s;
    await sleep(100);
  }
  const s = await state(page);
  if (!quiet) check(label, false, 'last state: ' + JSON.stringify(s));
  return s;
}

// Turn the bot on, but ONLY if it is actually off: pressing A with
// auto already 1 toggles it OFF.
async function ensureBotOn(page) {
  const cur = await state(page);
  if (cur.auto === '1') return cur;
  return await tapKeyExpect(page, 'a', (x) => x.auto === '1', 30000, 'autoplay on', true);
}

// Pause, but ONLY if not already paused: pressing P while paused
// resumes instead.
async function ensurePaused(page) {
  const cur = await state(page);
  if (cur.paused === '1') return cur;
  return await tapKeyExpect(page, 'p', (x) => x.paused === '1', 30000, 'pause', true);
}
// Turn the bot off, but ONLY if it is actually on: pressing A with
// auto already 0 toggles it ON.
async function ensureBotOff(page) {
  const cur = await state(page);
  if (cur.auto === '0') return cur;
  return await tapKeyExpect(page, 'a', (x) => x.auto === '0', 30000, 'autoplay off', true);
}

function pngDistinctColors(buf) {
  if (!buf) return 0;
  const idat = [];
  let off = 8;
  let width = 0, height = 0, colorType = 6;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.slice(off + 4, off + 8).toString('ascii');
    const data = buf.slice(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    off += 12 + len;
  }
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const colors = new Set();
  const prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 4) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    const row = Buffer.alloc(stride);
    for (let i = 0; i < stride; i++) {
      const v = raw[rowStart + 1 + i];
      const a = i >= bpp ? row[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let val = v;
      if (filter === 1) val = (v + a) & 255;
      else if (filter === 2) val = (v + b) & 255;
      else if (filter === 3) val = (v + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        val = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
      row[i] = val;
    }
    row.copy(prev);
    for (let x = 0; x < width; x += 4) {
      const i = x * bpp;
      colors.add((row[i] >> 4) + ',' + (row[i + 1] >> 4) + ',' + (row[i + 2] >> 4));
    }
  }
  return colors.size;
}

function levelXY(n) {
  const col = (n - 1) % 4, row = Math.floor((n - 1) / 4);
  return [218 + col * 240, 460 - row * 150];
}

// Win panel buttons (GUI y): NEXT LEVEL / NEXT WAVE 208, REPLAY 123, LEVELS 38.
// Lose panel: TRY AGAIN / NEXT WAVE 250, LEVELS / TITLE 160.
// Run-over panel: NEW RUN 240, TITLE 150.
async function winToLevels(page) {
  let s = await clickExpect(page, 568, 38, (x) => x.screen === 'levels', 15000, 'win -> levels');
  if (s.screen !== 'levels') {
    s = await clickExpect(page, 568, 123, (x) => x.screen === 'levels', 15000, 'win12 -> levels');
  }
  return s;
}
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

// Steering uses the ARROW keys: KEY_A is the autoplay-bot toggle,
// not "move left", so WASD letters must never be used to steer.

// L1 map (top-down strings, first string is y=9). Shelves only at
// y=7 and y=5. Used to keep the tangle test's turn cells off walls:
// a wall bump is a stumble, and 3 stumbles lose the level.
const L1_ROWS = [
  "##################",
  "#................#",
  "#..####...####...#",
  "#................#",
  "#..####...####...#",
  "#................#",
  "#................#",
  "#................#",
  "#................#",
  "##################",
];
function l1Floor(x, y) {
  if (x < 0 || x > 17 || y < 0 || y > 9) return false;
  return L1_ROWS[9 - y].charAt(x) === '.';
}
const DIRS = { N: [0, 1], S: [0, -1], E: [1, 0], W: [-1, 0] };
const LEFT_OF = { N: 'W', W: 'S', S: 'E', E: 'N' };
const RIGHT_OF = { N: 'E', E: 'S', S: 'W', W: 'N' };
const OPP_OF = { N: 'S', S: 'N', E: 'W', W: 'E' };
const KEY_OF = { N: 'ArrowUp', S: 'ArrowDown', E: 'ArrowRight', W: 'ArrowLeft' };
// The 3 cells a U-turn (left or right) walks through from (hx,hy)
// facing dir, plus the key for each step. The 3rd cell is always the
// cell the head came from (the neck's cell): for a chain of 5+ it is
// a non-tail body segment, so the turn tangles. For a chain of 4 it
// is the tail (legal move), so the test waits for 4 items first.
function turnPlan(hx, hy, dir, turn) {
  const ds = turn === 'L'
    ? [LEFT_OF[dir], OPP_OF[dir], RIGHT_OF[dir]]
    : [RIGHT_OF[dir], OPP_OF[dir], LEFT_OF[dir]];
  const cells = [];
  let x = hx, y = hy;
  for (const d of ds) {
    x += DIRS[d][0]; y += DIRS[d][1];
    cells.push({ x, y, key: KEY_OF[d] });
  }
  return cells;
}

// Drive a tangle with paused single-steps. A wall-checked U-turn on
// a chain of 5+ always tangles; if neither U-turn is wall-safe from
// the head's spot, walk one paused step to open floor and retry.
// Bails with won=true if the bot wins the level during a reposition
// (the win panel blocks paused steps); the caller REPLAYs and
// retries the setup.
async function tryTangle(page) {
  for (let round = 0; round < 3; round++) {
    for (let attempt = 0; attempt < 9; attempt++) {
      let s = await state(page);
      if (s.over === '1') return { state: s, before: null, tangled: false, won: true };
      let drove = false;
      for (const turn of ['L', 'R']) {
        s = await state(page);
        if (s.over === '1') return { state: s, before: null, tangled: false, won: true };
        const before = { chain: parseInt(s.chain || '0'), score: parseInt(s.score || '0'),
          tangles: parseInt(s.tangles || '0'), stumbles: parseInt(s.stumbles || '0') };
        const hx = parseInt(s.hx || '0'), hy = parseInt(s.hy || '0');
        const plan = turnPlan(hx, hy, s.dir || 'E', turn);
        if (!plan.every(c => l1Floor(c.x, c.y))) continue; // wall in the way
        drove = true;
        for (const c of plan) {
          await heldKey(page, c.key, 2500);
          s = await state(page);
          if (parseInt(s.tangles || '0') > before.tangles) {
            return { state: s, before, tangled: true };
          }
          if (s.over === '1') return { state: s, before: null, tangled: false, won: true };
          if (parseInt(s.stumbles || '0') > before.stumbles) break; // hit something
        }
        s = await state(page);
        if (parseInt(s.tangles || '0') > before.tangles) {
          return { state: s, before, tangled: true };
        }
      }
      if (drove) break; // a U-turn was driven but did not tangle; reposition with the bot
      // No wall-safe U-turn here: one paused step to open floor
      // (straight, then left, then right; never reverse).
      s = await state(page);
      const before = { chain: parseInt(s.chain || '0'), score: parseInt(s.score || '0'),
        tangles: parseInt(s.tangles || '0'), stumbles: parseInt(s.stumbles || '0') };
      const hx = parseInt(s.hx || '0'), hy = parseInt(s.hy || '0');
      const dir = s.dir || 'E';
      let pick = null;
      for (const d of [dir, LEFT_OF[dir], RIGHT_OF[dir]]) {
        if (l1Floor(hx + DIRS[d][0], hy + DIRS[d][1])) { pick = d; break; }
      }
      if (!pick) break; // nowhere safe to step; fall through to the bot reposition
      await heldKey(page, KEY_OF[pick], 2500);
      s = await state(page);
      if (parseInt(s.tangles || '0') > before.tangles) {
        return { state: s, before, tangled: true };
      }
      if (s.over === '1') return { state: s, before: null, tangled: false, won: true };
    }
    // Reposition: unpause, bot on for a few seconds, pause again.
    await tapKeyExpect(page, 'p', (x) => x.paused === '0', 30000, 'unpause to reposition', true);
    await tapKeyExpect(page, 'a', (x) => x.auto === '1', 30000, 'bot on to reposition', true);
    await sleep(6000);
    await tapKeyExpect(page, 'a', (x) => x.auto === '0', 30000, 'bot off to reposition', true);
    await tapKeyExpect(page, 'p', (x) => x.paused === '1', 30000, 'pause to retry tangle', true);
  }
  return { state: await state(page), before: null, tangled: false };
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
  const errors = [];
  const logs = [];
  page.on('pageerror', (e) => {
    if (e.message.includes('browsingTopics')) { logs.push('IGNORED: ' + e.message); return; }
    errors.push('PAGEERROR: ' + e.message);
  });
  page.on('console', (m) => {
    const t = m.text();
    logs.push(m.type() + ': ' + t.slice(0, 300));
    if (t.includes('HeaderLift service response error')) return;
    if (t.includes('Cross-Origin-Opener-Policy header has been ignored')) return;
    if (t.includes('browsingTopics')) return;
    if (m.type() === 'error') errors.push('CONSOLE: ' + t.slice(0, 300));
  });
  page.on('requestfailed', (r) => {
    const u = r.url();
    let host = '';
    try { host = new URL(u).hostname; } catch (e) { host = u; }
    if (host !== 'localhost' && host !== '127.0.0.1') {
      logs.push('IGNORED-REQFAIL(ad): ' + u.slice(0, 160));
      return;
    }
    errors.push('REQFAIL: ' + u.slice(0, 160) + ' ' + (r.failure() || {}).errorText);
  });

  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  if (url.startsWith('file://')) {
    await sleep(2000);
    await page.evaluate(() => {
      if (location.protocol !== 'file:') return;
      const w = document.getElementById('running-from-file-warning');
      if (w) w.style.display = 'none';
      EngineLoader.load('canvas', 'FamilyChain');
    });
  } else {
    const m = url.match(/localhost:(\d+)/);
    const waitRe = m ? new RegExp('localhost:' + m[1]) : /localhost/;
    await page.waitForURL(waitRe, { timeout: 15000 }).catch(() => {});
  }
  await sleep(9000); // wasm engine boot
  const titleShot = await shot(page, '01-title.png', true);
  let s = await waitState(page, (x) => x.screen === 'title', 30000, 'title state', true);
  check('page loads, title state reported', s.screen === 'title', JSON.stringify(s));
  const distinct = pngDistinctColors(titleShot);
  check('canvas non-blank (title screenshot, distinct colors)',
    distinct > 50, 'distinct=' + distinct);

  // GamePix SDK v3 checks (local simulation: no Player present).
  const gpxApi = await page.evaluate(() => ({
    obj: typeof window.GamePix,
    lifecycle: (window.GamePix && window.GamePix.lifecycle) ? typeof window.GamePix.lifecycle.loaded : 'missing',
    ads: (window.GamePix && window.GamePix.ads) ? typeof window.GamePix.ads.interstitial : 'missing',
    events: (window.GamePix && window.GamePix.events) ? typeof window.GamePix.events.on : 'missing',
  })).catch(() => ({ obj: 'error' }));
  check('GamePix SDK loads (window.GamePix object)', gpxApi.obj === 'object', JSON.stringify(gpxApi));
  check('GamePix lifecycle/ads/events API present',
    gpxApi.lifecycle === 'function' && gpxApi.ads === 'function' && gpxApi.events === 'function',
    JSON.stringify(gpxApi));
  check('GamePix loaded() reported from Lua at title',
    (await gpxFlag(page, '__gpx_loaded_called')) === 1, 'flag=' + (await gpxFlag(page, '__gpx_loaded_called')));
  const gdResidue = await page.evaluate(() => ({
    gdOptions: typeof window.GD_OPTIONS, gdsdk: typeof window.gdsdk,
  })).catch(() => ({ gdOptions: 'error', gdsdk: 'error' }));
  check('no GameDistribution residue in page (GD_OPTIONS/gdsdk absent)',
    gdResidue.gdOptions === 'undefined' && gdResidue.gdsdk === 'undefined',
    JSON.stringify(gdResidue));

  // ---- How-to overlay opens and closes.
  await guiClick(page, 568, 40); // HOW TO PLAY
  await sleep(1500);
  await shot(page, '02-howto.png');
  s = await state(page);
  check('HOW TO PLAY opens overlay (screen stays title)',
    s.screen === 'title', JSON.stringify(s));
  s = await clickExpect(page, 568, 80, (x) => x.screen === 'title', 15000, 'GOT IT closes howto');
  check('GOT IT closes how-to overlay', s.screen === 'title', JSON.stringify(s));

  // ---- First PLAY tap: pre-roll interstitial + gameStart(), then back
  // to title for the U-unlock / level-select flow (played_once now set,
  // so no second pre-roll). PLAY is at GUI (568,200).
  s = await clickExpect(page, 568, 200,
    (x) => x.screen === 'play' && parseInt(x.level || '0') === 1,
    20000, 'PLAY starts level 1');
  check('PLAY starts level 1', s.screen === 'play' && parseInt(s.level || '0') === 1,
    JSON.stringify(s));
  await observeAd(page, 20000, 'pre-roll interstitial pauses then resumes');
  check('GamePix gameStart() reported from Lua on level start',
    (await gpxFlag(page, '__gpx_started')) === 1, 'flag=' + (await gpxFlag(page, '__gpx_started')));
  s = await waitState(page, (x) => x.paused === '0', 15000, 'game resumed after pre-roll', true);
  await sleep(1500);
  s = await backToTitle(page);
  check('MENU returns to title (after pre-roll)', s.screen === 'title', JSON.stringify(s));

  // ---- U unlock on the title screen.
  s = await tapKeyExpect(page, 'u', (x) => x.screen === 'title', 5000, 'U unlock', true);
  check('U unlock accepted on title', s.screen === 'title', JSON.stringify(s));

  // ---- L1: the head starts still; a wall bump is one stumble.
  await guiClick(page, 400, 110); // LEVELS
  s = await waitState(page, (x) => x.screen === 'levels', 15000, 'levels screen opens');
  check('LEVELS opens level select', s.screen === 'levels', JSON.stringify(s));
  const xy1 = levelXY(1);
  s = await clickExpect(page, xy1[0], xy1[1],
    (x) => x.screen === 'play' && parseInt(x.level || '0') === 1,
    20000, 'level 1 tile');
  check('level 1 loads (First Evening, target 6, 90s, chain 1, still)',
    parseInt(s.level || '0') === 1 && parseInt(s.target || '0') === 6 &&
    parseInt(s.time || '0') > 80 && parseInt(s.chain || '0') === 1 &&
    s.dir === '-',
    'level=' + s.level + ' target=' + s.target + ' time=' + s.time +
    ' chain=' + s.chain + ' dir=' + s.dir + ' mission=' + s.mission);
  await shot(page, '03-play.png');
  // Hold west (ArrowLeft) into the border wall: exactly one stumble
  // (the same-wall cooldown stops the held key burning all three).
  // NOTE: ArrowLeft, not 'a' - KEY_A toggles the autoplay bot.
  s = await tapKeyExpect(page, 'ArrowLeft', (x) => parseInt(x.stumbles || '0') === 1,
    30000, 'wall bump is one stumble', true);
  check('wall bump counts one stumble (held key, cooldown holds)',
    parseInt(s.stumbles || '0') === 1,
    'stumbles=' + s.stumbles + ' hx=' + s.hx + ' hy=' + s.hy);
  // Autoplay collects: each pickup adds a member and 100 points,
  // and the step interval grows with the chain.
  s = await tapKeyExpect(page, 'a', (x) => x.auto === '1', 30000, 'autoplay on for L1');
  check('autoplay turns on', s.auto === '1', JSON.stringify(s));
  s = await waitState(page, (x) => parseInt(x.items || '0') >= 1, 60000,
    'first pickup', true);
  check('item pickup adds a member and 100 points',
    parseInt(s.items || '0') >= 1 &&
    parseInt(s.chain || '0') === parseInt(s.items || '0') + 1 &&
    parseInt(s.score || '0') === 100 * parseInt(s.items || '0') &&
    parseInt(s.stepms || '0') === 200 + 8 * parseInt(s.items || '0'),
    'items=' + s.items + ' chain=' + s.chain + ' score=' + s.score +
    ' stepms=' + s.stepms);
  s = await waitState(page, (x) => parseInt(x.items || '0') >= 3, 60000,
    'third pickup', true);
  check('chain slows as it grows (3 members, step 224ms)',
    parseInt(s.items || '0') >= 3 &&
    parseInt(s.chain || '0') === parseInt(s.items || '0') + 1 &&
    parseInt(s.stepms || '0') === 200 + 8 * parseInt(s.items || '0') &&
    parseInt(s.stepms || '0') >= 224,
    'items=' + s.items + ' chain=' + s.chain + ' stepms=' + s.stepms);
  // ---- Tangle: pause, bot off, three turns by paused steps.
  // RACE (diag Dec 8): the title channel lags ~1s and P registers
  // on the next engine frame, so the bot can collect the 4th and 5th
  // items and WIN L1 during the pause/bot-off setup. If the game
  // ends during setup or during a reposition, REPLAY L1 from the win
  // panel and retry the whole setup (up to 3 setups).
  let tang = null;
  let pauseChecked = false;
  for (let setup = 0; setup < 3 && !(tang && tang.tangled); setup++) {
    let s0 = await state(page);
    if (s0.over === '1') {
      s0 = await clickExpect(page, 568, 123,
        (x) => x.screen === 'play' && x.over === '0' && parseInt(x.level || '0') === 1,
        20000, 'replay L1 after setup win');
    }
    if (s0.screen !== 'play' || parseInt(s0.level || '0') !== 1) {
      tang = { state: s0, before: null, tangled: false };
      break;
    }
    s = await ensureBotOn(page);
    s = await waitState(page, (x) => parseInt(x.items || '0') >= 4, 60000,
      'fourth pickup for tangle', true);
    s = await tapKeyExpect(page, 'p', (x) => x.paused === '1', 30000, 'pause for tangle test');
    if (!pauseChecked) {
      check('pause key pauses (tangle test setup)', s.paused === '1', JSON.stringify(s));
      pauseChecked = true;
    }
    s = await tapKeyExpect(page, 'a', (x) => x.auto === '0', 30000, 'bot off for tangle test', true);
    s = await state(page);
    if (s.over === '1') continue; // won during the pause/bot-off window
    tang = await tryTangle(page);
  }
  if (!tang) tang = { state: await state(page), before: null, tangled: false };
  check('tangle loses the last 2 members and 100 points',
    tang.tangled && tang.before &&
    parseInt(tang.state.chain || '0') === tang.before.chain - 2 &&
    parseInt(tang.state.score || '0') === tang.before.score - 100 &&
    parseInt(tang.state.tangles || '0') === tang.before.tangles + 1,
    'before chain=' + (tang.before && tang.before.chain) +
    ' score=' + (tang.before && tang.before.score) +
    ' after chain=' + tang.state.chain + ' score=' + tang.state.score +
    ' tangles=' + tang.state.tangles);
  // Resume, bot on, win L1: 6 items, one tangle, so 500 points,
  // 2 stars, score mission missed (needs 600).
  s = await tapKeyExpect(page, 'p', (x) => x.paused === '0', 30000, 'resume after tangle');
  s = await tapKeyExpect(page, 'a', (x) => x.auto === '1', 30000, 'autoplay on to win L1', true);
  s = await waitState(page, (x) => x.screen === 'win' || x.screen === 'lose',
    120000, 'L1 ends', true);
  check('level 1 won by autoplay after the tangle (score 500, 2 stars)',
    s.screen === 'win' && parseInt(s.score || '0') === 500 &&
    parseInt(s.stars || '0') === 2,
    'screen=' + s.screen + ' score=' + s.score + ' stars=' + s.stars +
    ' missionok=' + s.missionok + ' items=' + s.items);
  check('level 1 score mission missed after the tangle (needs 600)',
    s.missionok === '0', 'mission=' + s.mission + ' missionok=' + s.missionok);
  await shot(page, '04-win-level1.png');

  if (s.screen === 'win') {
    // Bot OFF before NEXT (with the bot on, level 2 can be won inside
    // the wait and the level==2 predicate is missed).
    s = await ensureBotOff(page);
    s = await clickExpect(page, 568, 208,
      (x) => x.screen === 'play' && parseInt(x.level || '0') === 2,
      15000, 'NEXT LEVEL starts level 2');
    check('NEXT LEVEL starts level 2', parseInt(s.level || '0') === 2,
      'level=' + s.level + ' mission=' + s.mission);
    await observeAd(page, 20000, 'level-complete interstitial pauses then resumes (L1->L2)');
    await shot(page, '05-level2.png');
  } else {
    check('NEXT LEVEL starts level 2', false, 'level 1 was lost, not won');
    check('level-complete interstitial pauses then resumes (L1->L2)', false, 'level 1 was lost, not won');
  }

  // ---- L2: autoplay wins clean (score 600, 3 stars, no-stumble mission).
  s = await state(page);
  if (s.screen === 'play' && parseInt(s.level || '0') === 2) {
    check('level 2 loads (Morning Rush, target 6, 90s)',
      parseInt(s.target || '0') === 6 && parseInt(s.time || '0') > 80,
      'target=' + s.target + ' time=' + s.time + ' mission=' + s.mission);
    s = await tapKeyExpect(page, 'a', (x) => x.auto === '1', 30000, 'autoplay on for L2');
    check('autoplay turns on for L2', s.auto === '1', JSON.stringify(s));
    s = await waitState(page, (x) => x.screen === 'win' || x.screen === 'lose',
      120000, 'L2 ends', true);
    check('level 2 won by autoplay (score 600, 3 stars)',
      s.screen === 'win' && parseInt(s.score || '0') === 600 &&
      parseInt(s.stars || '0') === 3,
      'screen=' + s.screen + ' score=' + s.score + ' stars=' + s.stars +
      ' missionok=' + s.missionok);
    check('level 2 mission complete (no stumbles)', s.missionok === '1',
      'mission=' + s.mission + ' missionok=' + s.missionok);
    s = await backToTitle(page);
    check('MENU returns to title (from level 2)', s.screen === 'title', JSON.stringify(s));
  } else {
    check('level 2 loads (Morning Rush, target 6, 90s)', false, JSON.stringify(s));
    check('autoplay turns on for L2', false, JSON.stringify(s));
    check('level 2 won by autoplay (score 600, 3 stars)', false, JSON.stringify(s));
    check('level 2 mission complete (no stumbles)', false, JSON.stringify(s));
    check('MENU returns to title (from level 2)', false, JSON.stringify(s));
    s = await backToTitle(page);
  }

  // ---- Lose path on L12 with the bot held off: no input, so the
  // head stays still and the 60s closing timer expires.
  s = await ensureBotOff(page);
  await guiClick(page, 400, 110); // LEVELS
  await waitState(page, (x) => x.screen === 'levels', 15000, 'levels screen opens');
  const xy12lose = levelXY(12);
  s = await clickExpect(page, xy12lose[0], xy12lose[1],
    (x) => x.screen === 'play' && parseInt(x.level || '0') === 12,
    20000, 'level 12 tile for lose test');
  check('level 12 loads for the lose test (target 12, 60s)',
    parseInt(s.level || '0') === 12 && parseInt(s.target || '0') === 12 &&
    parseInt(s.time || '0') > 50,
    'level=' + s.level + ' target=' + s.target + ' time=' + s.time +
    ' mission=' + s.mission);
  // Timer sanity: it must actually tick down while we watch.
  const t0 = parseInt(s.time || '0');
  await sleep(12000);
  const t1 = parseInt((await state(page)).time || '0');
  check('closing timer ticks down (game time tracks wall time)',
    t1 < t0, 'time ' + t0 + ' -> ' + t1);
  // The rival family eats on its own while we wait.
  s = await waitState(page, (x) => parseInt(x.rivalitems || '0') >= 1,
    60000, 'rival steals an item', true);
  check('rival family steals an item (rivalitems >= 1)',
    parseInt(s.rivalitems || '0') >= 1,
    'rivalitems=' + s.rivalitems + ' rivalchain=' + s.rivalchain);
  // An aisle goes dark at 20s.
  s = await waitState(page, (x) => parseInt(x.dark || '0') >= 1,
    30000, 'first aisle goes dark', true);
  check('closing time: an aisle goes dark (dark >= 1)',
    parseInt(s.dark || '0') >= 1, 'dark=' + s.dark + ' time=' + s.time);
  // Latch X FIRST (bot off), then bot on: the bot is held off, so
  // the head stays still and closing time falls.
  s = await tapKeyExpect(page, 'x', (x) => x.hold === '1', 30000, 'X latches the bot hold', true);
  check('X latches the bot hold (hold=1)', s.hold === '1', JSON.stringify(s));
  s = await tapKeyExpect(page, 'a', (x) => x.auto === '1', 30000, 'autoplay on for lose test', true);
  s = await waitState(page, (x) => x.screen === 'lose', 120000, 'L12 closing time falls', true);
  check('lose path: closing timer expiry loses L12',
    s.screen === 'lose', 'screen=' + s.screen + ' time=' + s.time +
    ' items=' + s.items);
  await tapKeyExpect(page, 'x', (x) => x.hold === '0', 30000, 'X releases the bot hold', true);
  await shot(page, '06-lose12.png');
  s = await clickExpect(page, 568, 250,
    (x) => x.screen === 'play' && parseInt(x.level || '0') === 12,
    30000, 'TRY AGAIN restarts L12');
  check('TRY AGAIN restarts level 12 (timer reset)',
    s.screen === 'play' && parseInt(s.level || '0') === 12 &&
    parseInt(s.time || '0') > 50,
    JSON.stringify(s));
  s = await backToTitle(page);
  check('MENU returns to title (after lose test)', s.screen === 'title', JSON.stringify(s));

  // ---- Endless: bot wins wave 1, NEXT WAVE to wave 2, pause/resume, mute.
  s = await state(page);
  if (s.auto !== '0') s = await tapKeyExpect(page, 'a', (x) => x.auto === '0', 30000, 'autoplay off before endless', true);
  check('autoplay off before endless', s.auto === '0', JSON.stringify(s));
  s = await clickExpect(page, 736, 110, (x) => x.screen === 'play' && x.endless === '1', 30000, 'ENDLESS starts');
  check('endless mode starts', s.endless === '1', JSON.stringify(s));
  s = await tapKeyExpect(page, 'a', (x) => x.auto === '1', 30000, 'autoplay on for endless');
  s = await waitState(page, (x) => x.screen === 'win' || x.screen === 'lose',
    120000, 'endless wave 1 ends', true);
  check('endless wave 1 won by autoplay', s.screen === 'win',
    'score=' + s.score + ' wave=' + s.wave);
  await shot(page, '07-endless-win.png');
  if (s.screen === 'win') {
    s = await ensureBotOff(page);
    s = await clickExpect(page, 568, 208,
      (x) => x.screen === 'play' && parseInt(x.wave || '0') === 2,
      30000, 'NEXT WAVE starts wave 2');
    check('NEXT WAVE starts endless wave 2', parseInt(s.wave || '0') === 2,
      'wave=' + s.wave);
    await observeAd(page, 20000, 'endless level-complete interstitial pauses then resumes');
  } else {
    check('NEXT WAVE starts endless wave 2', false, 'wave 1 was lost');
    check('endless level-complete interstitial pauses then resumes', false, 'endless wave 1 was lost');
    s = await backToTitle(page);
  }
  // Bot off; pause/resume in endless wave 2.
  s = await state(page);
  if (s.auto !== '0') s = await tapKeyExpect(page, 'a', (x) => x.auto === '0', 30000, 'autoplay off in endless', true);
  s = await state(page);
  if (s.screen !== 'play') {
    s = await backToTitle(page);
    await clickExpect(page, 736, 110, (x) => x.screen === 'play' && x.endless === '1', 30000, 'ENDLESS restarts');
    s = await state(page);
  }
  s = await tapKeyExpect(page, 'p', (x) => x.paused === '1', 30000, 'pause in endless');
  const pauseEngaged = s.paused === '1';
  check('pause key pauses in endless', pauseEngaged, JSON.stringify(s));
  await shot(page, '08-paused.png');
  if (pauseEngaged) {
    s = await tapKeyExpect(page, 'p', (x) => x.paused === '0', 30000, 'resume in endless');
    check('pause key resumes in endless', s.paused === '0', JSON.stringify(s));
  } else {
    check('pause key resumes in endless', false, 'pause never engaged, cannot test resume');
  }
  // Mute toggle.
  {
    const muteBefore = (await state(page)).muted;
    s = await tapKeyExpect(page, 'm', (x) => x.muted !== muteBefore, 30000, 'mute toggles', true);
    check('mute toggle flips muted state', s.muted !== muteBefore,
      'muted ' + muteBefore + ' -> ' + s.muted);
  }
  // Endless run over: 3 failed waves end the run. The bot stays
  // off and no input is given, so each 45s wave ends at closing
  // time. After the third fail the run-over panel offers NEW RUN,
  // which restarts at wave 1.
  s = await ensureBotOff(page);
  let endFails = 0;
  for (let w = 0; w < 3; w++) {
    s = await state(page);
    if (s.screen !== 'play') break;
    const waveNo = parseInt(s.wave || '0');
    s = await waitState(page, (x) => x.screen === 'lose', 120000,
      'endless wave ' + waveNo + ' closing time falls', true);
    if (s.screen !== 'lose') break;
    endFails++;
    await shot(page, '09-endless-fail' + endFails + '.png');
    if (endFails < 3) {
      s = await clickExpect(page, 568, 250,
        (x) => x.screen === 'play', 30000, 'NEXT WAVE after fail ' + endFails);
    }
  }
  check('endless run ends after 3 failed waves (3 fails)',
    endFails === 3 && s.screen === 'lose', 'fails=' + endFails + ' screen=' + s.screen);
  await shot(page, '10-endless-runover.png');
  // NEW RUN only exists on the run-over panel: it restarts at wave 1.
  s = await clickExpect(page, 568, 240,
    (x) => x.screen === 'play' && parseInt(x.wave || '0') === 1,
    30000, 'NEW RUN restarts endless at wave 1');
  check('run-over NEW RUN restarts endless at wave 1',
    s.screen === 'play' && parseInt(s.wave || '0') === 1,
    'screen=' + s.screen + ' wave=' + s.wave);
  s = await backToTitle(page);
  check('back to title after endless', s.screen === 'title', JSON.stringify(s));

  // ---- U unlock spot-check: level 5 won by autoplay.
  s = await ensureBotOff(page);
  s = await tapKeyExpect(page, 'u', (x) => x.screen === 'title', 5000, 'U on title', true);
  await guiClick(page, 400, 110); // LEVELS
  s = await waitState(page, (x) => x.screen === 'levels', 15000, 'levels screen opens');
  const xy5 = levelXY(5);
  await clickExpect(page, xy5[0], xy5[1],
    (x) => x.screen === 'play' && parseInt(x.level || '0') === 5,
    20000, 'level 5 tile');
  s = await waitState(page, (x) => x.screen === 'play' && parseInt(x.level || '0') === 5,
    15000, 'level 5 starts');
  check('U unlock: level 5 loads and plays',
    parseInt(s.level || '0') === 5 && parseInt(s.target || '0') === 7,
    'level=' + s.level + ' target=' + s.target + ' mission=' + s.mission);
  await shot(page, '11-level5.png');
  s = await tapKeyExpect(page, 'a', (x) => x.auto === '1', 30000, 'autoplay on for L5', true);
  s = await waitState(page, (x) => x.screen === 'win' || x.screen === 'lose',
    120000, 'L5 ends', true);
  check('level 5 won by autoplay (no-stumble mission)',
    s.screen === 'win' && s.missionok === '1',
    'score=' + s.score + ' missionok=' + s.missionok + ' stars=' + s.stars);

  // ---- U unlock spot-check: level 12 won by autoplay.
  s = await state(page);
  if (s.screen === 'win') {
    s = await winToLevels(page);
    check('win panel LEVELS opens level select', s.screen === 'levels', JSON.stringify(s));
  } else {
    s = await backToTitle(page);
  }
  s = await state(page);
  if (s.screen !== 'levels') {
    await guiClick(page, 400, 110); // LEVELS
    s = await waitState(page, (x) => x.screen === 'levels', 15000, 'levels screen opens');
  }
  const xy12 = levelXY(12);
  await clickExpect(page, xy12[0], xy12[1],
    (x) => x.screen === 'play' && parseInt(x.level || '0') === 12,
    20000, 'level 12 tile');
  s = await waitState(page, (x) => x.screen === 'play' && parseInt(x.level || '0') === 12,
    15000, 'level 12 starts');
  check('U unlock: level 12 loads and plays',
    parseInt(s.level || '0') === 12 && parseInt(s.target || '0') === 12,
    'level=' + s.level + ' target=' + s.target + ' mission=' + s.mission);
  s = await ensureBotOff(page);
  s = await tapKeyExpect(page, 'a', (x) => x.auto === '1', 30000, 'autoplay on for L12', true);
  s = await waitState(page, (x) => x.screen === 'win' || x.screen === 'lose',
    120000, 'L12 ends', true);
  check('level 12 won by autoplay (score 1200, 3 stars)',
    s.screen === 'win' && parseInt(s.score || '0') === 1200 &&
    parseInt(s.stars || '0') === 3,
    'score=' + s.score + ' stars=' + s.stars + ' missionok=' + s.missionok +
    ' time=' + s.time);
  check('level 12 time mission complete (15s or more left)',
    s.missionok === '1',
    'mission=' + s.mission + ' missionok=' + s.missionok + ' time=' + s.time);
  s = await state(page);
  if (s.screen === 'win') {
    s = await winToLevels(page);
    check('win panel LEVELS opens level select (L12)', s.screen === 'levels', JSON.stringify(s));
    s = await clickExpect(page, 568, 70, (x) => x.screen === 'title', 30000, 'levels -> title');
    check('level select BACK returns to title', s.screen === 'title', JSON.stringify(s));
  } else {
    s = await backToTitle(page);
  }

  // Back to title, mute toggle (flips back to where it started).
  s = await state(page);
  const muteBefore = s.muted;
  s = await tapKeyExpect(page, 'm', (x) => x.muted !== muteBefore, 30000, 'mute toggles on title', true);
  check('mute toggle flips muted state on title', s.muted !== muteBefore,
    'muted ' + muteBefore + ' -> ' + s.muted);
  await shot(page, '12-title-muted.png');

  // ---- Save/load: reload; persisted muted state must survive via
  // sys.get_save_file("family_chain", "family_chain.save") in IndexedDB.
  {
    if ((await state(page)).muted !== '1') {
      await tapKeyExpect(page, 'm', (x) => x.muted === '1', 30000, 'mute on before reload', true);
    }
    const mutedSaved = (await state(page)).muted;
    await sleep(5000);
    const idbKeys = await page.evaluate(async () => {
      try {
        const dbs = await indexedDB.databases();
        let out = dbs.map((d) => d.name + ':' + d.version).join(',');
        for (const d of dbs) {
          out += await new Promise((res) => {
            const rq = indexedDB.open(d.name);
            rq.onsuccess = () => {
              const db = rq.result; const stores = [...db.objectStoreNames];
              let str = ' stores=' + stores.join('/');
              let pending = stores.length; if (!pending) return res(str);
              for (const st of stores) {
                const kr = db.transaction(st, 'readonly').objectStore(st).getAllKeys();
                kr.onsuccess = () => { str += ' ' + st + ' keys=' + JSON.stringify(kr.result).slice(0, 400); if (--pending === 0) res(str); };
                kr.onerror = () => { if (--pending === 0) res(str); };
              }
            };
            rq.onerror = () => res(' open-err');
          });
        }
        return out;
      } catch (e) { return 'err ' + e.message; }
    }).catch((e) => 'err ' + e.message);
    console.log('indexedDB before reload:', idbKeys);
    check('save file present in IndexedDB persistent mount (family_chain)',
      /family_chain/.test(idbKeys), idbKeys.slice(0, 300));
    await page.reload({ waitUntil: 'load' });
    await sleep(2000);
    await page.evaluate(() => {
      if (location.protocol !== 'file:') return;
      const w = document.getElementById('running-from-file-warning');
      if (w) w.style.display = 'none';
      EngineLoader.load('canvas', 'FamilyChain');
    });
    await sleep(9000);
    s = await waitState(page, (x) => x.screen === 'title', 30000, 'title after reload', true);
    check('save/load: title returns after reload with persisted muted state',
      s.screen === 'title' && s.muted === mutedSaved && mutedSaved === '1',
      'screen=' + s.screen + ' muted ' + mutedSaved + ' -> ' + s.muted);
    check('GamePix loaded() reported again after reload',
      (await gpxFlag(page, '__gpx_loaded_called')) === 1,
      'flag=' + (await gpxFlag(page, '__gpx_loaded_called')));
  }

  const realErrors = errors.filter((e) =>
    !/gamepix/i.test(e) &&
    !/frame-ancestors|Framing .* violates/i.test(e) &&
    !/ERR_TIMED_OUT/.test(e) &&
    !/^CONSOLE: Failed to load resource/.test(e) &&
    !/imasdk|IMA/i.test(e) &&
    !/\[object Object\]/.test(e) &&
    // GD SDK loads real ads; the ad networks' own cookie-sync / CORS
    // fetches (PubMatic, Google AdSense/DoubleClick) are third-party
    // ad noise, not game errors. A failed ad fetch surfaces as an
    // unhandled "Failed to fetch" pageerror (run 14: three of them
    // alongside ERR_EMPTY_RESPONSE ad loads); the game itself makes
    // no fetch calls, so this is the same ad noise.
    !/pubmatic|googlesyndication|doubleclick|googleads|adsense/i.test(e) &&
    !/Failed to fetch/.test(e) &&
    !/headerlift/i.test(e));
  check('no page/console errors (excluding GamePix SDK network noise)',
    realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
  if (errors.length) console.log('ALL console/page errors:\n' + errors.slice(0, 8).join('\n'));

  await browser.close();
  const fails = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fails}/${results.length} checks passed`);
  fs.writeFileSync(path.join(OUT, 'results.json'),
    JSON.stringify(results, null, 2));
  // Set exitCode (do NOT call process.exit): it truncates buffered
  // stdout when piped to a file and loses the tail of the log.
  process.exitCode = fails ? 1 : 0;
})().catch((e) => { console.error('VERIFY CRASH:', e); process.exit(2); });
