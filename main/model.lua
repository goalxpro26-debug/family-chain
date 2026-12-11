-- Family Chain: pure game model. No GUI, no Defold APIs - the GUI
-- and the autoplay bot both drive through this module.
--
-- You steer the parent at the head of a family chain of shoppers
-- through Toko Senja, a supermarket in Java at closing time. Every
-- grocery you pick up adds a family member to the tail. The reward
-- IS the cost: a longer chain scores more but steps slower (the
-- step interval grows 8ms per member) and tangles more easily.
-- Lights go out aisle by aisle as closing time nears; items stop
-- spawning in dark aisles. A rival family chain races for the same
-- shelves. WIN: collect the target item count before the timer ends.
-- LOSE: the timer ends below target, or 3 stumbles (wall bumps, or
-- a tangle with fewer than 2 members in the tail).
--
-- Grid: 18 wide (x 0..17) by 10 tall (y 0..9, y up). Walls come from
-- the level's rows strings ('#' = shelf/wall). The head steps on a
-- timer: base 200ms + 8ms per member, capped at 450ms. The rival
-- steps on its own timer (level rival_ms + 8ms per rival member).
--
-- The step clock is wall-clock driven (see update): headless
-- SwiftShader under-reports Defold dt ~10x, so a dt-only clock
-- would move the chain 10x too slowly there. Two credit counters
-- (dt-based and wall-based) are kept and the larger grant wins;
-- on a real device they agree, headless the wall one rules.
--
-- Score = 100 per item - 100 per tangle. Stars: 3 if score >= 92%
-- of 100*target, 2 if >= 75%, else 1. Missions rotate per level:
-- score target (no tangles) / no stumbles / finish with 15s left.
local levels = require("main.levels")

local M = {}

M.GRID_W = levels.GRID_W
M.GRID_H = levels.GRID_H
M.KINDS = { "apple", "bread", "milk", "rice", "egg", "fish" }

local DIRS = {
  N = { 0, 1 }, S = { 0, -1 }, E = { 1, 0 }, W = { -1, 0 },
}
local OPP = { N = "S", S = "N", E = "W", W = "E" }
local DIR_LIST = { "N", "E", "S", "W" }
local DARK_AT = { 20, 40, 60 }

local function key(x, y)
  return x .. "," .. y
end

local function parse_walls(def)
  local walls = {}
  for r, row in ipairs(def.rows) do
    local y = M.GRID_H - r -- first string is the top row (y = 9)
    for x = 1, #row do
      if row:sub(x, x) == "#" then walls[key(x - 1, y)] = true end
    end
  end
  return walls
end

local function aisle_of(x)
  for i, a in ipairs(levels.AISLES) do
    if x >= a[1] and x <= a[2] then return i end
  end
  return 0
end

function M.interval_ms(s)
  local members = #s.body - 1
  local ms = 200 + 8 * members
  if ms > 450 then ms = 450 end
  return ms
end

function M.rival_interval_ms(s)
  local members = #s.rival_body - 1
  local ms = (s.def.rival_ms or 300) + 8 * members
  if ms > 600 then ms = 600 end
  return ms
end

function M.score_for(s)
  return s.score or 0
end

function M.stars_for(s)
  local full = 100 * (s.def.target or 1)
  if s.score >= 0.92 * full then return 3 end
  if s.score >= 0.75 * full then return 2 end
  return 1
end

local function mission_met(s)
  local m = s.def.mission
  if not m then return true end
  if m.type == "score" then
    return s.score >= 100 * (s.def.target or 0)
  end
  if m.type == "nostumble" then return (s.stumbles or 0) == 0 end
  if m.type == "time" then return (s.time_left or 0) >= 15 end
  return true
end

-- BFS: shortest path (list of dirs) from start to goal. Body cells
-- are blocked except the single tail cell, which vacates as the head
-- enters it. Returns nil if unreachable.
local function bfs_path(s, body, start, goal)
  if start.x == goal.x and start.y == goal.y then return {} end
  local body_set = {}
  for _, c in ipairs(body) do body_set[key(c.x, c.y)] = true end
  local tail = body[#body]
  local prev = { [key(start.x, start.y)] = false }
  local queue = { start }
  local qi = 1
  while qi <= #queue do
    local cur = queue[qi]
    qi = qi + 1
    for _, d in ipairs(DIR_LIST) do
      local dd = DIRS[d]
      local nx, ny = cur.x + dd[1], cur.y + dd[2]
      if nx >= 0 and nx < M.GRID_W and ny >= 0 and ny < M.GRID_H then
        local k = key(nx, ny)
        if prev[k] == nil and not s.walls[k] then
          local is_tail = tail and nx == tail.x and ny == tail.y
          if not body_set[k] or is_tail then
            prev[k] = { x = cur.x, y = cur.y, d = d }
            if nx == goal.x and ny == goal.y then
              local path = {}
              local node = { x = nx, y = ny }
              while prev[key(node.x, node.y)] do
                local p = prev[key(node.x, node.y)]
                path[#path + 1] = p.d
                node = { x = p.x, y = p.y }
              end
              local rev = {}
              for i = #path, 1, -1 do rev[#rev + 1] = path[i] end
              return rev
            end
            queue[#queue + 1] = { x = nx, y = ny }
          end
        end
      end
    end
  end
  return nil
end

local function flood_free(s, body, start)
  local body_set = {}
  for _, c in ipairs(body) do body_set[key(c.x, c.y)] = true end
  local seen = { [key(start.x, start.y)] = true }
  local queue = { start }
  local qi = 1
  local n = 0
  while qi <= #queue do
    local cur = queue[qi]
    qi = qi + 1
    n = n + 1
    for _, d in ipairs(DIR_LIST) do
      local dd = DIRS[d]
      local nx, ny = cur.x + dd[1], cur.y + dd[2]
      if nx >= 0 and nx < M.GRID_W and ny >= 0 and ny < M.GRID_H then
        local k = key(nx, ny)
        if not seen[k] and not s.walls[k] and not body_set[k] then
          seen[k] = true
          queue[#queue + 1] = { x = nx, y = ny }
        end
      end
    end
  end
  return n
end

local function simulate_path_body(body, path, eating)
  local b = {}
  for i, c in ipairs(body) do b[i] = { x = c.x, y = c.y } end
  for i, d in ipairs(path) do
    local dd = DIRS[d]
    local nh = { x = b[1].x + dd[1], y = b[1].y + dd[2] }
    if i == #path and eating then
      table.insert(b, 1, nh)
    else
      table.insert(b, 1, nh)
      table.remove(b)
    end
  end
  return b
end

-- Pick a path to the nearest survivable item, else a survival move
-- (the neighbour with the most free space after one step). Returns
-- { target = {x,y}, dirs = {...} } or nil when fully trapped.
local function bot_plan(s, body)
  local cands = {}
  for _, it in ipairs(s.items) do
    local p = bfs_path(s, body, body[1], it)
    if p ~= nil then cands[#cands + 1] = { it, p } end
  end
  table.sort(cands, function(a, b) return #a[2] < #b[2] end)
  for _, c in ipairs(cands) do
    local it, p = c[1], c[2]
    local nb = simulate_path_body(body, p, true)
    local free = flood_free(s, nb, nb[1])
    if free >= #nb + 2 then
      return { target = { x = it.x, y = it.y }, dirs = p }
    end
  end
  -- No survivable item: survive. Never step into a wall or the body
  -- (the tail cell is allowed: it vacates as the head enters).
  local best, best_free = nil, -1
  local tail = body[#body]
  for _, d in ipairs(DIR_LIST) do
    local dd = DIRS[d]
    local nh = { x = body[1].x + dd[1], y = body[1].y + dd[2] }
    if nh.x >= 0 and nh.x < M.GRID_W and nh.y >= 0 and nh.y < M.GRID_H
        and not s.walls[key(nh.x, nh.y)] then
      local blocked = false
      for i, c in ipairs(body) do
        if c.x == nh.x and c.y == nh.y and
            not (i == #body and nh.x == tail.x and nh.y == tail.y) then
          blocked = true
          break
        end
      end
      if not blocked then
        local nb = { nh }
        for i = 1, #body - 1 do nb[#nb + 1] = body[i] end
        local free = flood_free(s, nb, nh)
        if free > best_free then
          best_free = free
          best = d
        end
      end
    end
  end
  if best then return { target = nil, dirs = { best } } end
  return nil
end

function M.new(def, wave)
  local walls = parse_walls(def)
  local s = {
    def = def,
    endless = def.endless or false,
    wave = wave or 0,
    walls = walls,
    body = { { x = def.start.x, y = def.start.y } },
    rival_body = { { x = def.rival.x, y = def.rival.y } },
    -- The head starts still: it only moves once a direction is
    -- chosen (by the player or the bot). This makes the lose path
    -- (timer expiry with no input) deterministic.
    dir = nil,
    pending_dir = nil,
    rival_dir = def.rival.x < 9 and "E" or "W",
    items = {},
    item_set = {},
    collected = 0,
    rival_got = 0,
    tangles = 0,
    stumbles = 0,
    score = 0,
    time_left = def.timer or 90,
    elapsed = 0,
    over = false,
    won = false,
    reason = nil,
    mission_ok = false,
    stars = 0,
    events = {},
    dark = {},
    spawn_t = 0,
    credit = 0,
    wall_due = 0,
    rcredit = 0,
    rwall_due = 0,
    last_wall = 0,
    stun_until = 0,
    bot_path = nil,
    rival_path = nil,
  }
  for i, it in ipairs(def.items) do
    local kind = M.KINDS[((i - 1) % #M.KINDS) + 1]
    s.items[#s.items + 1] = { x = it[1], y = it[2], kind = kind }
    s.item_set[key(it[1], it[2])] = true
  end
  return s
end

local function in_body(body, x, y)
  for _, c in ipairs(body) do
    if c.x == x and c.y == y then return true end
  end
  return false
end

local function do_stumble(s, reason)
  -- Holding into the same wall from the same cell counts once:
  -- without this, one held key would burn all 3 stumbles at once.
  if s.stumble_dir == s.dir and s.stumble_x == s.body[1].x
      and s.stumble_y == s.body[1].y then
    s.stun_until = s.elapsed + 0.2
    return
  end
  s.stumble_dir = s.dir
  s.stumble_x = s.body[1].x
  s.stumble_y = s.body[1].y
  s.stumbles = s.stumbles + 1
  s.stun_until = s.elapsed + 0.5
  s.events[#s.events + 1] = "stumble"
  if s.stumbles >= 3 then
    s.over = true
    s.won = false
    s.reason = reason or "Three stumbles - the family gave up."
    s.events[#s.events + 1] = "lose"
  end
end

-- One player step in the current (or pending) direction.
-- Returns "moved", "pickup", "stumble", "tangle", "blocked" or nil.
function M.step_player(s)
  if s.over then return nil end
  if s.elapsed < (s.stun_until or 0) then return "blocked" end
  if s.pending_dir then
    if not s.dir or (s.pending_dir ~= OPP[s.dir] or #s.body <= 1) then
      s.dir = s.pending_dir
    end
    s.pending_dir = nil
  end
  if not s.dir then return "blocked" end -- no direction chosen yet
  local dd = DIRS[s.dir]
  local hx, hy = s.body[1].x + dd[1], s.body[1].y + dd[2]
  if hx < 0 or hx >= M.GRID_W or hy < 0 or hy >= M.GRID_H
      or s.walls[key(hx, hy)] then
    do_stumble(s, "The chain bumped into the shelves three times.")
    return "stumble"
  end
  local eating = s.item_set[key(hx, hy)] or false
  local tail = s.body[#s.body]
  local hits_body = in_body(s.body, hx, hy)
  -- The tail cell vacates as the head enters it, unless the head
  -- eats on this step (then the tail stays put).
  local tail_step = hits_body and hx == tail.x and hy == tail.y and not eating
  if hits_body and not tail_step then
    -- TANGLE: lose the last 2 tail members, -100 points.
    if #s.body - 1 >= 2 then
      table.remove(s.body)
      table.remove(s.body)
      s.tangles = s.tangles + 1
      s.score = math.max(0, s.score - 100)
      s.stun_until = s.elapsed + 1.0
      s.events[#s.events + 1] = "tangle"
      return "tangle"
    end
    -- Too short a tail to tangle: it is a stumble instead.
    do_stumble(s, "The chain tangled with too few members to lose.")
    return "stumble"
  end
  if eating then
    s.stumble_dir = nil
    table.insert(s.body, 1, { x = hx, y = hy })
    s.item_set[key(hx, hy)] = nil
    for i, it in ipairs(s.items) do
      if it.x == hx and it.y == hy then
        table.remove(s.items, i)
        break
      end
    end
    s.collected = s.collected + 1
    s.score = s.score + 100
    s.events[#s.events + 1] = "pickup"
    s.events[#s.events + 1] = "join"
    M.check_win(s)
    return "pickup"
  end
  s.stumble_dir = nil
  table.insert(s.body, 1, { x = hx, y = hy })
  table.remove(s.body)
  return "moved"
end

-- One rival step. The rival never stumbles or fails: a blocked cell
-- just makes it replan, and a fully trapped rival waits.
function M.step_rival(s)
  if s.over then return nil end
  local target_gone = false
  if s.rival_path and s.rival_path.target then
    local t = s.rival_path.target
    if not s.item_set[key(t.x, t.y)] then target_gone = true end
  end
  if not s.rival_path or #s.rival_path.dirs == 0 or target_gone then
    s.rival_path = bot_plan(s, s.rival_body)
  end
  if not s.rival_path or #s.rival_path.dirs == 0 then return "blocked" end
  local d = table.remove(s.rival_path.dirs, 1)
  s.rival_dir = d
  local dd = DIRS[d]
  local hx, hy = s.rival_body[1].x + dd[1], s.rival_body[1].y + dd[2]
  if hx < 0 or hx >= M.GRID_W or hy < 0 or hy >= M.GRID_H
      or s.walls[key(hx, hy)] then
    s.rival_path = nil
    return "blocked"
  end
  local eating = s.item_set[key(hx, hy)] or false
  local tail = s.rival_body[#s.rival_body]
  local hits_body = in_body(s.rival_body, hx, hy)
  local tail_step = hits_body and hx == tail.x and hy == tail.y and not eating
  if hits_body and not tail_step then
    -- The rival tangles too: it loses its last 2 members.
    if #s.rival_body - 1 >= 2 then
      table.remove(s.rival_body)
      table.remove(s.rival_body)
    end
    s.rival_path = nil
    return "tangle"
  end
  if eating then
    table.insert(s.rival_body, 1, { x = hx, y = hy })
    s.item_set[key(hx, hy)] = nil
    for i, it in ipairs(s.items) do
      if it.x == hx and it.y == hy then
        table.remove(s.items, i)
        break
      end
    end
    s.rival_got = s.rival_got + 1
    s.rival_path = nil
    s.events[#s.events + 1] = "rival"
    return "pickup"
  end
  table.insert(s.rival_body, 1, { x = hx, y = hy })
  table.remove(s.rival_body)
  return "moved"
end

function M.check_win(s)
  if s.over then return end
  if s.collected >= (s.def.target or 0) then
    s.over = true
    s.won = true
    s.stars = M.stars_for(s)
    s.mission_ok = mission_met(s)
    s.events[#s.events + 1] = "win"
  end
end

local function spawn_item(s)
  if #s.items >= (levels.ITEMS_AT_ONCE or 4) then return end
  local free = {}
  for x = 0, M.GRID_W - 1 do
    for y = 0, M.GRID_H - 1 do
      if not s.walls[key(x, y)]
          and not s.item_set[key(x, y)]
          and not in_body(s.body, x, y)
          and not in_body(s.rival_body, x, y)
          and not s.dark[aisle_of(x)] then
        free[#free + 1] = { x = x, y = y }
      end
    end
  end
  if #free == 0 then return end
  local c = free[math.floor(math.random() * #free) + 1]
  local kind = M.KINDS[math.floor(math.random() * #M.KINDS) + 1]
  s.items[#s.items + 1] = { x = c.x, y = c.y, kind = kind }
  s.item_set[key(c.x, c.y)] = true
end

-- Advance the model. dt is the engine frame time (under-reports
-- headless); wall_elapsed is wall-clock seconds since level start.
-- autoplay: the bot picks the next direction before each step.
function M.update(s, dt, wall_elapsed, autoplay)
  if s.over then return end
  s.elapsed = wall_elapsed or s.elapsed or 0
  -- Closing time: one aisle's lights go out at 20s / 40s / 60s.
  for i, at in ipairs(DARK_AT) do
    if s.elapsed >= at then
      local a = levels.DARK_ORDER[i]
      if not s.dark[a] then
        s.dark[a] = true
        s.events[#s.events + 1] = "dark"
      end
    end
  end
  -- Wall-clock timer (never dt: dt under-reports ~10x headless).
  s.time_left = (s.def.timer or 90) - s.elapsed
  if s.time_left <= 0 then
    s.time_left = 0
    s.over = true
    s.won = false
    s.reason = "Closing time - " .. s.collected .. " of "
      .. (s.def.target or 0) .. " groceries collected."
    s.events[#s.events + 1] = "lose"
    return
  end
  local wall_dt = s.elapsed - (s.last_wall or 0)
  if wall_dt < 0 then wall_dt = 0 end
  if wall_dt > 5 then wall_dt = 5 end -- never burst after a long pause
  s.last_wall = s.elapsed
  -- Item spawns, paced on wall time (about one every 0.7s).
  s.spawn_t = (s.spawn_t or 0) + wall_dt
  while s.spawn_t >= 0.7 do
    s.spawn_t = s.spawn_t - 0.7
    spawn_item(s)
  end
  -- Player steps: dt credit and wall credit, the larger grant wins.
  local iv = M.interval_ms(s) / 1000
  s.credit = (s.credit or 0) + dt / iv
  s.wall_due = (s.wall_due or 0) + wall_dt / iv
  local steps = math.floor(s.credit)
  local wsteps = math.floor(s.wall_due)
  if wsteps > steps then steps = wsteps end
  if steps > 12 then steps = 12 end
  if steps > 0 then
    s.credit = s.credit - steps
    s.wall_due = s.wall_due - steps
    if s.credit < -10 then s.credit = -10 end
    if s.wall_due < -10 then s.wall_due = -10 end
  end
  for _ = 1, steps do
    if s.over then break end
    if autoplay then
      local target_gone = false
      if s.bot_path and s.bot_path.target then
        local t = s.bot_path.target
        if not s.item_set[key(t.x, t.y)] then target_gone = true end
      end
      if not s.bot_path or #s.bot_path.dirs == 0 or target_gone then
        s.bot_path = bot_plan(s, s.body)
      end
      if s.bot_path and #s.bot_path.dirs > 0 then
        local d = table.remove(s.bot_path.dirs, 1)
        -- SAFETY NET: a plan goes stale when the head eats an item
        -- mid-path (the tail then stays put, so a later planned step
        -- onto the tail cell is a body cell after all). Never step
        -- into a wall or a non-tail body cell on a stale plan:
        -- discard it and re-plan from the current body instead.
        -- (Stepping onto the tail is only safe when the head does
        -- not eat on this step.) Without this the bot tangled a
        -- second time on L1 in verify run 6 (score 400, not 500).
        local dd = DIRS[d]
        local nh = { x = s.body[1].x + dd[1], y = s.body[1].y + dd[2] }
        local eating = s.item_set[key(nh.x, nh.y)] ~= nil
        local bad = s.walls[key(nh.x, nh.y)] ~= nil
        if not bad then
          for i, c in ipairs(s.body) do
            if c.x == nh.x and c.y == nh.y then
              if not (i == #s.body and not eating) then bad = true end
              break
            end
          end
        end
        if bad then
          s.bot_path = bot_plan(s, s.body)
          if s.bot_path and #s.bot_path.dirs > 0 then
            s.pending_dir = table.remove(s.bot_path.dirs, 1)
          end
        else
          s.pending_dir = d
        end
      end
    end
    M.step_player(s)
  end
  -- Rival steps, same dual clock.
  local riv = M.rival_interval_ms(s) / 1000
  s.rcredit = (s.rcredit or 0) + dt / riv
  s.rwall_due = (s.rwall_due or 0) + wall_dt / riv
  local rsteps = math.floor(s.rcredit)
  local rwsteps = math.floor(s.rwall_due)
  if rwsteps > rsteps then rsteps = rwsteps end
  if rsteps > 12 then rsteps = 12 end
  if rsteps > 0 then
    s.rcredit = s.rcredit - rsteps
    s.rwall_due = s.rwall_due - rsteps
    if s.rcredit < -10 then s.rcredit = -10 end
    if s.rwall_due < -10 then s.rwall_due = -10 end
  end
  for _ = 1, rsteps do
    if s.over then break end
    M.step_rival(s)
  end
end

-- Autoplay bot (verification aid): kept for API symmetry; the bot
-- runs inside M.update via the autoplay flag.
function M.bot_act(s)
  if s.over then return nil end
  if not s.bot_path or #s.bot_path.dirs == 0 then
    s.bot_path = bot_plan(s, s.body)
  end
  if s.bot_path and #s.bot_path.dirs > 0 then
    s.pending_dir = table.remove(s.bot_path.dirs, 1)
    return "step"
  end
  return nil
end

return M
