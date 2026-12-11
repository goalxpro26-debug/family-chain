# Family Chain

An original casual puzzle game for GameDistribution (HTML5), built with
Defold 1.14.0. Game 22 of the GD factory queue. Landscape 1136x640.
Category: Casual.

## The game

Toko Senja, a supermarket in Java at closing time. You steer the parent
at the head of a conga line of shoppers through the aisles.

- **The mechanic**: every grocery you pick up adds a family member to
  the tail and scores 100. **The reward is the cost**: a longer chain
  steps slower (base 200ms + 8ms per member, capped 450ms) and tangles
  more easily. Run into your own chain and you tangle: lose the last
  2 members, -100 points. Bump a shelf and you stumble; 3 stumbles
  fail the level. **Win**: collect the target item count before closing
  time. **Lose**: the timer ends below target, or 3 stumbles.
- **The rival**: a second family chain works the same shelves with a
  greedy eye; anything it reaches first is gone. It does not collide
  with you, it only competes for items.
- **Closing time**: the level timer runs on the wall clock. Every ~20s
  an aisle's lights go out and items stop spawning there.
- **12 shop floors**, from 6 groceries (First Evening, 90s) to 12
  (Last Light, 60s), with the rival family getting faster. Every level
  was validated winnable by a Python bot simulator
  (`tools/gen_levels.py`): 10/10 seeds, 0 tangles, worst time left
  L1 82.2s, L12 28.1s.
- **Missions rotate**: a score target, a clean run with no stumbles,
  or finishing with 15s or more left. Stars are earned by score: 3 at
  92% of the level's full score, 2 at 75%, 1 otherwise. A missed
  mission still wins the level; it just shows as missed.
- **Endless mode**: waves keep coming, 45s each, target 6; 3 failed
  waves end the run.
- **Controls**: arrow keys / WASD / on-screen D-pad; P pause, M mute,
  R restart. Hidden verification aids: quick-tap **A** to toggle an
  autoplay bot (BFS pathfinder with flood-fill survivability, wins
  every level); **U** on the title screen unlocks all levels.
- **Audio**: 11 synthesized SFX + 2 music loops, all generated locally
  by `tools/synth_audio.py` (numpy, no AI audio, no downloads).
- **Art**: all sprites drawn in code by `tools/make_art.py` (PIL, no AI
  images, no copied assets). Woodcut flat art, ONLY earth colours
  (terracotta, ochre, deep green, cream, brown): store floor tiles,
  shelves with goods, the parent and family members in varied clothes,
  a rival family in green, groceries, a trolley, dusk light pools.
- **Animations**: button squash, mission banner slide-in, item pickup
  pop, member-join pop, tangle scatter, win confetti, star pop-in on
  the win panel.

## Antialgorithm rationale

The seed was: verb "lose", constraint "the reward is also the cost",
scale "a family", pressure "a rival", setting "a post office", region
"Sicily", anchor "tent"; visual seed: woodcut, only earth colors, one
detail very close, stacked words, verb "follow", scale "a single room",
setting "a supermarket at closing time", region "Java", anchor "no
single object, build it from a pattern of the place". The DEFAULT (a
supermarket shopping dash: run the aisles, grab groceries from a list,
race the rival family to the checkout) was REJECTED. The move kept the
supermarket at closing time, the family, the rival and "follow", and
dropped list-collecting and racing to checkout. The game IS the family
chain: steer the parent at the head of a conga line of shoppers; every
item picked up adds a family member to the tail. The reward IS the cost:
a longer chain scores more but steps slower and tangles more easily.
Lights go out aisle by aisle at closing time. The rival family chain
races for the same shelves. Store name: "Toko Senja" (dusk shop,
Indonesian, for the Java setting). Look: woodcut flat art, ONLY earth
colors, stacked-words title "FAMILY / CHAIN".

## Build

```sh
export JAVA_TOOL_OPTIONS="-Djava.net.preferIPv4Stack=true -Djavax.net.ssl.trustStore=$HOME/workspace/tools/egress-truststore.jks -Djavax.net.ssl.trustStorePassword=changeit -Dhttp.proxyHost=127.0.0.1 -Dhttp.proxyPort=3129 -Dhttps.proxyHost=127.0.0.1 -Dhttps.proxyPort=3129 -Dhttp.nonProxyHosts=localhost|127.0.0.1"
~/workspace/defold/run-bob.sh --build-server http://127.0.0.1:8080 \
  --platform wasm-web --variant release --archive \
  --bundle-output dist/html5 resolve build bundle
```

## Verify

```sh
# serve the bundle on 8909 from inside dist/html5/Family Chain/, then:
node verify/verify.js file://$PWD/verify/redirect.html
node verify/sweep_levels.js file://$PWD/verify/redirect.html
```

## Verification results (Dec 8, 2026)
- verify.js: **53/53 checks passed** on the shipped build (run 15).
  Full log: verify/verify-run15.log, results in verify/results.json.
- sweep_levels.js: **12/12 levels won by autoplay, 12/12 scores match
  the solver, all 3 stars, all missions complete** (run 4, shipped
  build). Scores: L1 600, L2 600, L3 600, L4 700, L5 700, L6 800,
  L7 800, L8 900, L9 900, L10 1000, L11 1000, L12 1200. Log:
  verify/sweep-run4.log, results in verify/sweep_results.json.

## Pack (dist/gd-upload/)
- FamilyChain-gd-upload.zip (3,608,276 bytes, 12 entries, index.html at
  ZIP ROOT, testzip clean).
- 5 thumbnails (512x384, 512x512, 200x120, 1280x720, 1280x550 JPGs)
  from real gameplay screenshots, exact sizes.
- description.txt (440 chars), description-long.txt (316 words),
  instructions.txt (404 chars), tags.txt
  (arcade, logic, thinking, relaxing, matching), activation.txt.
- Listing copy: docs/gd-listing.md. GD notes: docs/gamedistribution.md.
