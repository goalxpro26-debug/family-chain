# Family Chain - GamePix conversion notes

GamePix build: `dist/html5/Family Chain/` + upload pack
`dist/gpx-upload/` (zip 3,603,995 bytes, cover 1360x850 243,074 bytes,
icon 256x256 28,633 bytes, description/instructions/tags). GamePix
SDK v3, manual lifecycle. Converted Dec 11, 2026 (owner go-ahead:
convert, build, verify, pack, create and push the repo; dashboard
submission is the parent's step, no portal touched here). Family
Chain has NO GameDistribution portal entry yet (game_id was
PLACEHOLDER; the GD pack in `dist/gd-upload/` is ready but unlisted),
so the GD lane for this game is just the local pack, untouched here
except that it still carries the save-path defect below.

## What the conversion changed (GamePix SDK v3, no native extension)

- New `main/gpx.lua` + `tools/inject_gamepix.py`, copied verbatim
  (diff-identical) from one-pan. Pure-Lua bridge over `html5.run`:
  `loaded()` (once, sets `window.__gpx_loaded_called`), `game_start()`
  (once, sets `window.__gpx_started`), `show_interstitial()`,
  `happy_moment(kind)` / `sad_moment(kind)`, `poll_paused()`. All
  calls pcall-guarded, so the game runs fully without the SDK.
- `main/game.script`: GD listener block (`gd_ads.init`) removed; NEW
  `update()` added (the game had none) polling `gpx.poll_paused()`
  once per frame and applying ad-pause transitions (mute +
  `ad_pause` / `ad_resume` GUI messages); pre-roll on first Play and
  the Next Level / Next Wave interstitial call
  `gpx.show_interstitial()`; `gpx.loaded()` in `show_title`;
  `gpx.game_start()` in `start_level`;
  `happy_moment("level_complete")` on `ui_level_won`;
  `sad_moment("game_over")` when an endless run ends (3 failed
  waves), else `sad_moment("level_failed")`, on `ui_level_lost`.
- `main/gd_ads.lua` deleted. The GUI already used
  `ad_pause` / `ad_resume` message names, so no GUI rename was needed.
- `game.project`: `[library] include_dirs = gamedistribution` and
  `[gamedistribution] game_id = PLACEHOLDER` removed.
- `gamedistribution/` folder moved OUT of the project to sibling
  backup `~/workspace/defold/projects/family-chain-gd-extension/`
  (Defold discovers extensions by scanning for `ext.manifest`;
  removing the game.project lines alone does NOT stop bob using it).
- Ads: pre-roll interstitial on first Play tap, interstitial on
  Next Level / Next Wave. Pause during ads is automatic (SDK calls
  our pause handler before the ad, resume after); the game also
  mutes audio while ad-paused. No rewarded ads (no reward flow).
- Colon-function audit: zero colon-defined functions in `main/`
  (only string `k:match` / `row:sub` library calls), so no
  missing-self call sites.

## Bug found + fixed: save path (critical)

`local SAVE_FILE = "familychain"` was a bare filename. On HTML5 a
bare name writes outside the IndexedDB persistent mount, so progress
(unlocked levels, stars, endless best, mute, played_once) never
survived a reload. Fixed to
`sys.get_save_file("family_chain", "family_chain.save")`. Proven by
the verify reload probe: IndexedDB keys before reload include
`/data/.family_chain/family_chain.save`, and after reload the title
returns with persisted `muted 1 -> 1` (fresh default is 0). THE GD
PACK STILL CARRIES THIS DEFECT; fix it before any GD upload (same
one-line change + rebuild + re-zip).

## Mission banner audit (already fixed, confirmed)

The banner node is tracked as `self.banner_node` and deleted
directly on timer expiry in `gui.gui_script` update, paused or not,
so a pre-roll ad in the first 2.5s cannot leave it covering the
board. No change needed. Note: headless SwiftShader runs at a low
frame rate and `dt` is capped, so in verify screenshots the banner
strip can still be visible well past 2.5 wall-clock seconds; that
is a headless timing artefact, not the stuck-banner bug (the timer
is frame-dt based and expires normally at real frame rates). The
cover/icon crop starts below the banner strip for this reason.

## Build (canonical, proven Dec 11, 2026)

From the project dir, with the egress truststore in JAVA_TOOL_OPTIONS:

```
export JAVA_TOOL_OPTIONS="-Djava.net.preferIPv4Stack=true -Djavax.net.ssl.trustStore=$HOME/workspace/tools/egress-truststore.jks -Djavax.net.ssl.trustStorePassword=changeit"
~/workspace/defold/run-bob.sh --platform wasm-web --variant release --archive --bundle-output dist/html5 resolve build bundle
python3 tools/inject_gamepix.py "dist/html5/Family Chain"
```

Clean `build/` and the bundle dir first after any extension/template
change. The injector verifies GamePix SDK present and no
GameDistribution residue in index.html. Start
`~/workspace/tools/egress-proxy-forward.py` if the SDK fails to load
in verify (it was already running for this conversion).

## Verify (file:// route, Chrome 157 LNA lesson)

Harness `verify/verify_gpx.js` (adapted from `verify/verify.js` +
offcut-alley's verify_gpx.js; screenshots/results in `verify/gpx/`),
manual `EngineLoader.load('canvas', 'FamilyChain')` (note: no space;
the GD harness's `'Family Chain'` only worked via the http
auto-boot). GamePix checks added: SDK object + lifecycle/ads/events
API, `__gpx_loaded_called`, `__gpx_started`, pre-roll +
level-complete (L1->L2) + endless NEXT WAVE interstitials pause then
resume with sawPause=true, no GD residue, save file in IndexedDB +
muted state survives reload, no console errors. Full gameplay
battery kept: how-to, U unlock, level select, L1 wall-bump stumble,
pickup adds member + 100, chain slows as it grows, pause-step
tangle loses 2 members + 100, L1 won after tangle (500, 2 stars,
mission missed), L2 clean win (600, 3 stars, mission complete),
L12 rival steals items, aisle goes dark, timer-expiry lose, TRY
AGAIN, endless wave win + NEXT WAVE, pause/resume + mute in endless,
3 failed waves end the run, NEW RUN, L5 and L12 spot-check wins,
mute on title.

Run 1: 50 PASS, 0 FAIL, then the headless browser was killed
(SIGTERM, "Target page, context or browser has been closed") during
the L5 spot-check; infrastructure kill, not a game defect.
Run 2: **62/62 PASS**, exit 0. See `verify/gpx/results.json` and
`verify/gpx/verify-run2.log`.

Full sweep `verify/gpx/sweep_gpx.js`: **12/12 levels won by
autoplay, 12/12 scores match the solver exactly**
(600/600/600/700/700/800/800/900/900/1000/1000/1200), all 3 stars,
all missions complete. See `verify/gpx/sweep_results.json`.

Headless gaps, honestly: real ad fill and the GamePix Player
environment are not testable headless (the SDK local simulation
answered every interstitial with pause/resume); audio audibility
is not proven (mute state transitions are); touch D-pad taps are
covered by held mouse clicks on the same buttons, not a real
touch device. Preview play-test in the dashboard player is owed
at submission.

## Assets (real GamePix-build gameplay, verify/gpx/)

- Hero capture `verify/gpx/capture_hero_gpx.js`: level 6 with the
  autoplay bot on until 3+ items (chain 4+, rival chain visible,
  +100 popups). Shot `verify/gpx/hero.png`.
- Cover 1360x850 (`dist/gpx-upload/cover_1360x850.jpg`, 243,074
  bytes) and icon 256x256 (`dist/gpx-upload/icon_256x256.jpg`,
  28,633 bytes): board-only crop (60,95,924,540) below the mission
  banner strip, avoiding the right HUD/D-pad panel, stacked
  FAMILY / CHAIN title. Built with
  `~/workspace/defold/projects/tools/make_gpx_assets.py family-chain`
  (scoped run; family-chain job appended to the tool).

## Listing (GamePix dashboard, parent step)

- Title: "Family Chain" (12 chars). FLAG: title-taken risk is
  unchecked (no portal access in this conversion); if taken,
  fallback e.g. "Family Chain Market", parent decides.
- Description: `dist/gpx-upload/description.txt` (440 chars, reused
  verbatim from the GD pack, no em-dashes). Instructions:
  `dist/gpx-upload/instructions.txt` (404 chars, verbatim from the
  GD pack; note docs/gd-listing.md prints "mutes" which is 405
  chars, the pack file's "mute" is the true 404). Tags:
  `dist/gpx-upload/tags.txt`, main `puzzle`, extra `casual`,
  `arcade`, `brain` (chain-routing/path-planning puzzle with
  arcade steering; all from the proven GamePix vocabulary).
- Category: Casual. Orientation: Landscape (1136x640). Engine:
  HTML5-JS. SDK integration: checked. Desktop + Mobile friendly:
  both checked. "Allow Distribution": ON.
- Pack zip `dist/gpx-upload/Family Chain-gpx-upload.zip`
  (3,603,995 bytes, 12 entries, index.html at ZIP ROOT, testzip
  clean, GamePix SDK in index.html, no GD residue).
- REVIEW LOCK: submit only this verified final build.

## Re-enable GameDistribution (GD lane, do NOT do this for GamePix)

1. Copy `~/workspace/defold/projects/family-chain-gd-extension/gamedistribution/`
   back into the project as `gamedistribution/`.
2. Restore `game.project` lines: `[library] include_dirs =
   gamedistribution` + `[gamedistribution] game_id = <real HEX ID
   from the portal Upload tab>` (PLACEHOLDER until an entry exists).
3. Restore the GD listener in `main/game.script` and
   `main/gd_ads.lua` from the GD pack era (the GamePix edit replaced
   them), KEEPING the `sys.get_save_file` save fix.
4. Rebuild with the extender reverse proxy + `--build-server
   http://127.0.0.1:8080`, verbs `resolve build bundle`, re-zip into
   `dist/gd-upload/`.
