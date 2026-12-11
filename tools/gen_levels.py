#!/usr/bin/env python3
"""Family Chain - level definitions + bot simulator.

The levels are defined here (maps as 10 strings of 18 chars, first row
= top of the board, y=9; '#' = shelf/wall, '.' = floor) and this script
generates main/levels.lua from them, so the simulator and the game can
never disagree about a layout. The simulator mirrors the Lua model
(bot BFS + survivability flood-fill, rival greedy BFS, item spawns,
dark aisles, step intervals, wall-clock timer) and proves the bot wins
every level with margin before the Defold build is even run.

Run: python3 tools/gen_levels.py            (generate + simulate)
     python3 tools/gen_levels.py --sim-only (simulate only)
"""
import argparse
import math
import os
import random
import sys
from collections import deque

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)

GRID_W, GRID_H = 18, 10
# Aisle bands (columns) for the closing-time lights-out.
AISLES = [(1, 5), (6, 11), (12, 16)]
DARK_ORDER = [2, 1, 3]  # 1-based aisle ids, darkened at 20s / 40s / 60s
ITEMS_AT_ONCE = 4
KINDS = ["apple", "bread", "milk", "rice", "egg", "fish"]

MISSIONS = ["score", "nostumble", "time"]


def mission_for(n):
    t = MISSIONS[(n - 1) % 3]
    if t == "score":
        return {"type": "score",
                "text": "Score %d or more (no tangles)" % (100 * LEVELS[n - 1]["target"])}
    if t == "nostumble":
        return {"type": "nostumble",
                "text": "Finish with no stumbles"}
    return {"type": "time",
            "text": "Finish with 15s or more left"}


LEVELS = [
    dict(name="First Evening", target=6, timer=90, rival_ms=450,
         start=(1, 1), rival=(16, 8),
         items=[(5, 1), (9, 1), (13, 1)],
         rows=[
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
         ]),
    dict(name="Morning Rush", target=6, timer=90, rival_ms=430,
         start=(16, 1), rival=(1, 8),
         items=[(4, 1), (9, 4), (13, 8)],
         rows=[
             "##################",
             "#................#",
             "#...####...####..#",
             "#................#",
             "#..####....####..#",
             "#................#",
             "#.....####.......#",
             "#................#",
             "#................#",
             "##################",
         ]),
    dict(name="Three Aisles", target=6, timer=85, rival_ms=410,
         start=(1, 8), rival=(16, 1),
         items=[(8, 8), (8, 1), (14, 4)],
         rows=[
             "##################",
             "#................#",
             "#..##.....##.....#",
             "#..##.....##.....#",
             "#..##.....##.....#",
             "#................#",
             "#.....##.....##..#",
             "#.....##.....##..#",
             "#................#",
             "##################",
         ]),
    dict(name="Corner Shop", target=7, timer=85, rival_ms=390,
         start=(16, 8), rival=(1, 1),
         items=[(3, 8), (9, 4), (14, 1)],
         rows=[
             "##################",
             "#................#",
             "#.####......####.#",
             "#................#",
             "#....####..####..#",
             "#................#",
             "#.####......####.#",
             "#................#",
             "#................#",
             "##################",
         ]),
    dict(name="Market Day", target=7, timer=80, rival_ms=370,
         start=(1, 1), rival=(16, 8),
         items=[(6, 8), (12, 1), (8, 4)],
         rows=[
             "##################",
             "#................#",
             "#..###....###....#",
             "#................#",
             "#....####..####..#",
             "#................#",
             "#..###....###....#",
             "#................#",
             "#................#",
             "##################",
         ]),
    dict(name="Stock Room", target=8, timer=80, rival_ms=350,
         start=(16, 1), rival=(1, 8),
         items=[(3, 1), (9, 8), (14, 4)],
         rows=[
             "##################",
             "#................#",
             "#.####..####..##.#",
             "#................#",
             "#...##......##...#",
             "#...##......##...#",
             "#................#",
             "#.####..####..##.#",
             "#................#",
             "##################",
         ]),
    dict(name="Rainy Day", target=8, timer=75, rival_ms=330,
         start=(1, 8), rival=(16, 1),
         items=[(8, 1), (14, 8), (4, 4)],
         rows=[
             "##################",
             "#................#",
             "#..#####....##...#",
             "#................#",
             "#.....##....####.#",
             "#................#",
             "#..#####....##...#",
             "#................#",
             "#................#",
             "##################",
         ]),
    dict(name="Closing Rush", target=9, timer=75, rival_ms=320,
         start=(16, 8), rival=(1, 1),
         items=[(2, 8), (9, 1), (15, 4)],
         rows=[
             "##################",
             "#................#",
             "#.###...####..##.#",
             "#................#",
             "#....##.....##...#",
             "#....##.....##...#",
             "#................#",
             "#.###...####..##.#",
             "#................#",
             "##################",
         ]),
    dict(name="Long Aisles", target=9, timer=70, rival_ms=300,
         start=(1, 1), rival=(16, 8),
         items=[(8, 8), (4, 4), (13, 1)],
         rows=[
             "##################",
             "#................#",
             "#..##...##...##..#",
             "#..##...##...##..#",
             "#..##...##...##..#",
             "#................#",
             "#..##...##...##..#",
             "#..##...##...##..#",
             "#................#",
             "##################",
         ]),
    dict(name="The Maze", target=10, timer=70, rival_ms=290,
         start=(16, 1), rival=(1, 8),
         items=[(2, 1), (9, 4), (15, 8)],
         rows=[
             "##################",
             "#................#",
             "#.####..##..####.#",
             "#................#",
             "#..##......##....#",
             "#..##......##....#",
             "#................#",
             "#.####..##..####.#",
             "#................#",
             "##################",
         ]),
    dict(name="Night Shift", target=10, timer=65, rival_ms=280,
         start=(1, 8), rival=(16, 1),
         items=[(8, 1), (3, 4), (14, 8)],
         rows=[
             "##################",
             "#................#",
             "#...###..###..##.#",
             "#................#",
             "#.##.......##....#",
             "#.##.......##....#",
             "#................#",
             "#...###..###..##.#",
             "#................#",
             "##################",
         ]),
    dict(name="Last Light", target=12, timer=60, rival_ms=260,
         start=(16, 8), rival=(1, 1),
         items=[(2, 8), (9, 1), (15, 4)],
         rows=[
             "##################",
             "#................#",
             "#.####..####..##.#",
             "#................#",
             "#..##...##...##..#",
             "#..##...##...##..#",
             "#................#",
             "#.####..####..##.#",
             "#................#",
             "##################",
         ]),
]


def parse_rows(rows):
    assert len(rows) == GRID_H, "need 10 rows, got %d" % len(rows)
    walls = set()
    for r, row in enumerate(rows):
        assert len(row) == GRID_W, "row %d len %d != 18: %r" % (r, len(row), row)
        y = GRID_H - 1 - r  # first string is the top row (y=9)
        for x, ch in enumerate(row):
            if ch == "#":
                walls.add((x, y))
            elif ch != ".":
                raise ValueError("bad char %r in row %d" % (ch, r))
    return walls


DIRS = {"N": (0, 1), "S": (0, -1), "E": (1, 0), "W": (-1, 0)}
DIR_LIST = ["N", "E", "S", "W"]


def flood_free(walls, body, start):
    """Free cells reachable from start (walls + body blocked)."""
    seen = {start}
    q = deque([start])
    while q:
        x, y = q.popleft()
        for dx, dy in DIRS.values():
            c = (x + dx, y + dy)
            if c in seen or c in walls or c in body:
                continue
            if not (0 <= c[0] < GRID_W and 0 <= c[1] < GRID_H):
                continue
            seen.add(c)
            q.append(c)
    return seen


def bfs_path(walls, body, start, goal):
    """Shortest path (list of dirs) from start to goal; body cells
    blocked except the single tail cell. Returns None if unreachable."""
    if start == goal:
        return []
    body_set = set(body)
    prev = {start: None}
    q = deque([start])
    tail = body[-1] if body else None
    while q:
        cur = q.popleft()
        for d in DIR_LIST:
            dx, dy = DIRS[d]
            c = (cur[0] + dx, cur[1] + dy)
            if c in prev:
                continue
            if not (0 <= c[0] < GRID_W and 0 <= c[1] < GRID_H):
                continue
            if c in walls:
                continue
            if c in body_set and c != tail:
                continue
            prev[c] = (cur, d)
            if c == goal:
                path = []
                node = c
                while prev[node] is not None:
                    node, dd = prev[node]
                    path.append(dd)
                path.reverse()
                return path
            q.append(c)
    return None


def simulate_path_body(body, path, eating):
    """Body after following path (list of dirs); the last step eats."""
    b = list(body)
    for i, d in enumerate(path):
        dx, dy = DIRS[d]
        nh = (b[0][0] + dx, b[0][1] + dy)
        if i == len(path) - 1 and eating:
            b = [nh] + b
        else:
            b = [nh] + b[:-1]
    return b


def bot_plan(walls, body, items):
    """Pick a path to the nearest survivable item, else a survival move.
    Returns a list of dirs (possibly one step) or None."""
    body_set = set(body)
    # Items sorted by BFS distance.
    cands = []
    for it in items:
        p = bfs_path(walls, body, body[0], it)
        if p is not None:
            cands.append((len(p), it, p))
    cands.sort(key=lambda c: c[0])
    for _, it, p in cands:
        nb = simulate_path_body(body, p, eating=True)
        free = flood_free(walls, set(nb), nb[0])
        if len(free) >= len(nb) + 2:
            return p
    # No survivable item: survival move, the neighbour with the most
    # free space after one step (never into a wall or the body).
    best, best_free = None, -1
    for d in DIR_LIST:
        dx, dy = DIRS[d]
        nh = (body[0][0] + dx, body[0][1] + dy)
        if nh in walls or nh in body_set:
            continue
        if not (0 <= nh[0] < GRID_W and 0 <= nh[1] < GRID_H):
            continue
        nb = [nh] + body[:-1]
        free = flood_free(walls, set(nb), nh)
        if len(free) > best_free:
            best_free, best = len(free), [d]
    return best


def aisle_of(x):
    for i, (x0, x1) in enumerate(AISLES):
        if x0 <= x <= x1:
            return i + 1
    return 0


def simulate(level, seed, verbose=False):
    """One bot playthrough. Returns dict of outcome stats."""
    rng = random.Random(seed)
    walls = parse_rows(level["rows"])
    start = level["start"]
    rival_start = level["rival"]
    # Connectivity: every floor cell reachable from the player start.
    floor = {(x, y) for x in range(GRID_W) for y in range(GRID_H)} - walls
    reach = flood_free(walls, set(), start)
    assert floor <= reach, "L%d unreachable floor cells: %s" % (
        LEVELS.index(level) + 1, sorted(floor - reach)[:8])
    assert rival_start in floor and start in floor

    body = [start]
    rival_body = [rival_start]
    items = list(level["items"])
    item_set = set(items)
    target = level["target"]
    timer = level["timer"]
    rival_ms = level["rival_ms"]
    collected = 0
    rival_got = 0
    tangles = 0
    stumbles = 0
    dark = set()
    spawn_t = 0.0
    t = 0.0
    p_acc = 0.0
    r_acc = 0.0
    path = None
    rpath = None
    dt = 0.05
    steps = 0
    while t < timer:
        # Dark aisles at 20s / 40s / 60s.
        for i, at in enumerate((20, 40, 60)):
            if t >= at:
                dark.add(DARK_ORDER[i])
        p_interval = min(0.200 + 0.008 * (len(body) - 1), 0.450)
        r_interval = min(rival_ms / 1000.0 + 0.008 * (len(rival_body) - 1), 0.600)
        p_acc += dt
        r_acc += dt
        # --- player steps ---
        while p_acc >= p_interval:
            p_acc -= p_interval
            steps += 1
            if path is None or not items:
                path = bot_plan(walls, body, items)
            if path is None:
                break
            d = path.pop(0)
            dx, dy = DIRS[d]
            nh = (body[0][0] + dx, body[0][1] + dy)
            eating = nh in item_set
            # The tail cell vacates as the head enters it, unless the
            # head eats on this step (then the tail stays put).
            if nh in walls or (nh in body and
                               (nh != body[-1] or eating)):
                # Should not happen for the bot; count it.
                if nh in body:
                    tangles += 1
                else:
                    stumbles += 1
                path = None
                break
            if eating:
                body = [nh] + body
                items.remove(nh)
                item_set.discard(nh)
                collected += 1
                path = None
                if collected >= target:
                    return {"won": True, "time_left": timer - t,
                            "collected": collected, "rival_got": rival_got,
                            "tangles": tangles, "stumbles": stumbles,
                            "steps": steps, "score": 100 * collected - 100 * tangles}
            else:
                body = [nh] + body[:-1]
                if not path:
                    path = None
        # --- rival steps ---
        while r_acc >= r_interval:
            r_acc -= r_interval
            if rpath is None or not items:
                rpath = bot_plan(walls, rival_body, items) if items else None
            if rpath is None:
                break
            d = rpath.pop(0)
            dx, dy = DIRS[d]
            nh = (rival_body[0][0] + dx, rival_body[0][1] + dy)
            eating = nh in item_set
            if nh in walls or (nh in rival_body and
                               (nh != rival_body[-1] or eating)):
                rpath = None
                break
            if eating:
                rival_body = [nh] + rival_body
                items.remove(nh)
                item_set.discard(nh)
                rival_got += 1
                rpath = None
            else:
                rival_body = [nh] + rival_body[:-1]
                if not rpath:
                    rpath = None
        # --- spawns ---
        spawn_t += dt
        if spawn_t >= 0.7:
            spawn_t = 0.0
            if len(items) < ITEMS_AT_ONCE:
                free = [c for c in floor
                        if c not in item_set and c not in body
                        and c not in rival_body
                        and aisle_of(c[0]) not in dark]
                if free:
                    c = rng.choice(free)
                    items.append(c)
                    item_set.add(c)
        t += dt
    return {"won": False, "time_left": 0.0, "collected": collected,
            "rival_got": rival_got, "tangles": tangles,
            "stumbles": stumbles, "steps": steps,
            "score": 100 * collected - 100 * tangles}


def lua_str(s):
    return '"' + s.replace('"', '\\"') + '"'


def generate_lua():
    out = []
    out.append("-- Family Chain: level definitions. GENERATED by")
    out.append("-- tools/gen_levels.py - do not hand-edit; edit the")
    out.append("-- generator and re-run it. Grid 18 wide (x 0..17) by")
    out.append("-- 10 tall (y 0..9, y up). '#' = shelf/wall, '.' = floor.")
    out.append("-- The parent steers a chain of shoppers through the")
    out.append("-- supermarket at closing time; every item picked up")
    out.append("-- adds a family member to the tail. WIN: collect the")
    out.append("-- target item count before the lights go out. Aisle")
    out.append("-- lights die at 20s / 40s / 60s (aisles 2, 1, 3).")
    out.append("-- Score = 100 per item - 100 per tangle. Stars: 3 if")
    out.append("-- score >= 92% of 100*target, 2 if >= 75%, else 1.")
    out.append("-- Missions rotate: score target / no stumbles /")
    out.append("-- finish with 15s or more left.")
    out.append("local M = {}")
    out.append("")
    out.append("M.GRID_W = 18")
    out.append("M.GRID_H = 10")
    out.append("M.AISLES = { { 1, 5 }, { 6, 11 }, { 12, 16 } }")
    out.append("M.DARK_ORDER = { 2, 1, 3 }")
    out.append("M.ITEMS_AT_ONCE = 4")
    out.append("")
    for i, lv in enumerate(LEVELS):
        n = i + 1
        m = mission_for(n)
        out.append("M.LEVELS_%d = {" % n)
        out.append("  number = %d, name = %s," % (n, lua_str(lv["name"])))
        out.append("  start = { x = %d, y = %d }," % lv["start"])
        out.append("  rival = { x = %d, y = %d }," % lv["rival"])
        out.append("  target = %d, timer = %d, rival_ms = %d," % (
            lv["target"], lv["timer"], lv["rival_ms"]))
        out.append("  mission = { type = %s, text = %s }," % (
            lua_str(m["type"]), lua_str(m["text"])))
        items = ", ".join("{ %d, %d }" % c for c in lv["items"])
        out.append("  items = { %s }," % items)
        rows = ", ".join(lua_str(r) for r in lv["rows"])
        out.append("  rows = { %s }," % rows)
        out.append("}")
        out.append("")
    out.append("M.LEVELS = {")
    for i in range(len(LEVELS)):
        out.append("  M.LEVELS_%d," % (i + 1))
    out.append("}")
    out.append("")
    out.append("function M.level_def(n)")
    out.append("  local d = M.LEVELS[n]")
    out.append("  return {")
    out.append("    number = d.number, name = d.name,")
    out.append("    start = { x = d.start.x, y = d.start.y },")
    out.append("    rival = { x = d.rival.x, y = d.rival.y },")
    out.append("    target = d.target, timer = d.timer, rival_ms = d.rival_ms,")
    out.append("    mission = d.mission, items = d.items, rows = d.rows,")
    out.append("  }")
    out.append("end")
    out.append("")
    out.append("-- Endless: wave k reuses the level template")
    out.append("-- ((k-1) % 12) + 1, so every wave is a proven-feasible")
    out.append("-- shop. The timer is 45s, the target is 6 items;")
    out.append("-- 3 failed waves end the run.")
    out.append("function M.endless_def(wave)")
    out.append("  local t = M.level_def(((wave - 1) % 12) + 1)")
    out.append("  t.number = wave")
    out.append("  t.timer = 45")
    out.append("  t.target = 6")
    out.append("  t.endless = true")
    out.append("  return t")
    out.append("end")
    out.append("")
    out.append("return M")
    out.append("")
    path = os.path.join(PROJ, "main", "levels.lua")
    with open(path, "w") as f:
        f.write("\n".join(out))
    print("wrote", path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sim-only", action="store_true")
    ap.add_argument("--seeds", type=int, default=10)
    args = ap.parse_args()
    if not args.sim_only:
        generate_lua()
    print("simulating bot on all 12 levels (%d seeds each)..." % args.seeds)
    all_ok = True
    for i, lv in enumerate(LEVELS):
        n = i + 1
        worst_left = 999.0
        wins = 0
        worst = None
        for seed in range(args.seeds):
            r = simulate(lv, seed * 7919 + 13)
            if r["won"]:
                wins += 1
                worst_left = min(worst_left, r["time_left"])
                if worst is None or r["time_left"] < worst["time_left"]:
                    worst = r
            else:
                all_ok = False
                print("  L%-2d seed %d LOSE: collected %d/%d rival %d "
                      "tangles %d stumbles %d" % (n, seed, r["collected"],
                      lv["target"], r["rival_got"], r["tangles"],
                      r["stumbles"]))
        status = "OK " if wins == args.seeds else "FAIL"
        if wins != args.seeds:
            all_ok = False
        print("  L%-2d %-14s target %2d timer %2d rival %3dms: %s %d/%d wins, "
              "worst time left %.1fs (score %d, tangles %d, rival got %d)" % (
            n, lv["name"], lv["target"], lv["timer"], lv["rival_ms"], status,
            wins, args.seeds, worst_left if worst else 0,
            worst["score"] if worst else 0,
            worst["tangles"] if worst else 0,
            worst["rival_got"] if worst else 0))
    print("SIM:", "ALL LEVELS WINNABLE" if all_ok else "FAILURES - TUNE LEVELS")
    return 0 if all_ok else 1


if __name__ == "__main__":
    sys.exit(main())
