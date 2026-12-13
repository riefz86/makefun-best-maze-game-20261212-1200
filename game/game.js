"use strict";
/* Lantern Labyrinth — an original procedural maze game.
   Grow a fresh stone maze from a seed, gather 3 sun shards to wake the
   sealed gate, dodge the pale wisps, and escape against the clock.
   The lantern reveals the halls around you; the map fills as you explore. */

const board = document.getElementById("board");
const ctx = board.getContext("2d");
const mini = document.getElementById("minimap");
const mctx = mini.getContext("2d");
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SHOT = params.get("shot") || "";
const SIZES = [13, 17, 21];
const DIRS = [
  { dx: 0, dy: -1, wall: "N", opp: "S", name: "up" },
  { dx: 1, dy: 0, wall: "E", opp: "W", name: "right" },
  { dx: 0, dy: 1, wall: "S", opp: "N", name: "down" },
  { dx: -1, dy: 0, wall: "W", opp: "E", name: "left" },
];

/* ---------- seeded randomness: same seed, same stone ---------- */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash2(x, y) {
  let h = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/* ---------- state ---------- */
let diff = 1, level = 1, seed = Number(params.get("seed")) || (Date.now() % 1000000000);
let n = SIZES[diff], cells = [], rng = mulberry32(seed);
let player, gate, shards, wisps, explored, trail, particles;
let state = "menu";           // menu | playing | paused | won | shot
let elapsed = 0, penalty = 0, steps = 0, got = 0, lastCell = "";
let waypoints = [], keys = {}, facing = 1, invulnUntil = 0, gateWarned = false;
let soundOn = true, audio = null, startedAt = 0, toastTimer = 0;

const key = (x, y) => x + "," + y;
const inGrid = (x, y) => x >= 0 && y >= 0 && x < n && y < n;
const cellAt = (x, y) => cells[y * n + x];

/* ---------- maze growing: recursive backtracker, then braid a few loops ---------- */
function growMaze(size, rand) {
  n = size;
  cells = [];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      cells.push({ x, y, N: true, E: true, S: true, W: true, seen: false });
  const stack = [cellAt(0, n - 1)];
  stack[0].seen = true;
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const opts = DIRS.filter((d) => {
      const nx = cur.x + d.dx, ny = cur.y + d.dy;
      return inGrid(nx, ny) && !cellAt(nx, ny).seen;
    });
    if (!opts.length) { stack.pop(); continue; }
    const d = opts[Math.floor(rand() * opts.length)];
    const nxt = cellAt(cur.x + d.dx, cur.y + d.dy);
    cur[d.wall] = false; nxt[d.opp] = false; nxt.seen = true;
    stack.push(nxt);
  }
  // Knock through a handful of extra walls so the halls loop a little:
  // dead ends stay, but a wrong turn is rarely a total loss.
  let loops = Math.floor(n * 0.9);
  while (loops-- > 0) {
    const c = cells[Math.floor(rand() * cells.length)];
    const d = DIRS[Math.floor(rand() * 4)];
    const nx = c.x + d.dx, ny = c.y + d.dy;
    if (inGrid(nx, ny) && c[d.wall]) { c[d.wall] = false; cellAt(nx, ny)[d.opp] = false; }
  }
}

function bfs(fromX, fromY) {
  const dist = new Map([[key(fromX, fromY), 0]]);
  const prev = new Map();
  const queue = [[fromX, fromY]];
  while (queue.length) {
    const [x, y] = queue.shift();
    for (const d of DIRS) {
      const nx = x + d.dx, ny = y + d.dy;
      if (!inGrid(nx, ny) || cellAt(x, y)[d.wall] || dist.has(key(nx, ny))) continue;
      dist.set(key(nx, ny), dist.get(key(x, y)) + 1);
      prev.set(key(nx, ny), [x, y]);
      queue.push([nx, ny]);
    }
  }
  return { dist, prev };
}
function pathTo(prev, x, y) {
  const path = [[x, y]];
  while (prev.has(key(x, y))) { [x, y] = prev.get(key(x, y)); path.unshift([x, y]); }
  return path;
}

function newRun(keepLevel) {
  if (!keepLevel) level = 1;
  rng = mulberry32(seed + level * 7919);
  growMaze(Math.min(25, SIZES[diff] + (level - 1) * 2), rng);
  const start = { x: 0, y: n - 1 };
  const { dist } = bfs(start.x, start.y);
  // The gate stands in the farthest hall from where you enter.
  gate = { x: n - 1, y: 0, open: false };
  let best = -1;
  for (const c of cells) {
    const d = dist.get(key(c.x, c.y)) || 0;
    if (d > best) { best = d; gate = { x: c.x, y: c.y, open: false }; }
  }
  // Three sun shards, far from the start and spread away from each other.
  const far = cells
    .filter((c) => (dist.get(key(c.x, c.y)) || 0) > n * 0.55 &&
                   !(c.x === gate.x && c.y === gate.y))
    .sort((a, b) => (dist.get(key(b.x, b.y)) - dist.get(key(a.x, a.y))));
  shards = [];
  for (const c of far) {
    if (shards.length >= 3) break;
    if (shards.every((s) => Math.abs(s.x - c.x) + Math.abs(s.y - c.y) > n * 0.45))
      shards.push({ x: c.x, y: c.y, taken: false });
  }
  while (shards.length < 3 && far.length)
    shards.push({ ...far[shards.length * 7 % far.length], taken: false });
  player = { x: start.x + 0.5, y: start.y + 0.5, vx: 0, vy: 0, bob: 0 };
  wisps = [];
  const wispCount = Math.min(2 + level - 1, 5);
  for (let i = 0; i < wispCount; i++) {
    const c = far[Math.floor(rng() * Math.max(1, far.length))] || { x: n - 1, y: 0 };
    wisps.push({ x: c.x + 0.5, y: c.y + 0.5, path: [], phase: rng() * 6.28 });
  }
  explored = new Set(); trail = []; particles = [];
  elapsed = 0; penalty = 0; steps = 0; got = 0; waypoints = [];
  gateWarned = false; lastCell = key(start.x, start.y);
  reveal();
  updateHud();
}

function reveal() {
  const px = Math.floor(player.x), py = Math.floor(player.y);
  for (let y = py - 4; y <= py + 4; y++)
    for (let x = px - 4; x <= px + 4; x++) {
      if (!inGrid(x, y)) continue;
      const d = Math.hypot(x + 0.5 - player.x, y + 0.5 - player.y);
      if (d < 3.7) explored.add(key(x, y));
    }
}

/* ---------- movement & collision (circle against wall segments) ---------- */
function wallSegmentsAround(x, y) {
  const segs = [];
  for (let cy = Math.floor(y) - 1; cy <= Math.floor(y) + 1; cy++)
    for (let cx = Math.floor(x) - 1; cx <= Math.floor(x) + 1; cx++) {
      if (!inGrid(cx, cy)) continue;
      const c = cellAt(cx, cy);
      if (c.N) segs.push([cx, cy, cx + 1, cy]);
      if (c.S) segs.push([cx, cy + 1, cx + 1, cy + 1]);
      if (c.W) segs.push([cx, cy, cx, cy + 1]);
      if (c.E) segs.push([cx + 1, cy, cx + 1, cy + 1]);
    }
  return segs;
}
function canStand(x, y) {
  const r = 0.30;
  if (x < r || y < r || x > n - r || y > n - r) return false;
  for (const [x1, y1, x2, y2] of wallSegmentsAround(x, y)) {
    const dx = x2 - x1, dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
    if (Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)) < r) return false;
  }
  return true;
}

function movePlayer(dt) {
  let mx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  let my = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
  if (mx || my) waypoints = [];
  else if (waypoints.length) {
    const [wx, wy] = waypoints[0];
    const dx = wx + 0.5 - player.x, dy = wy + 0.5 - player.y;
    if (Math.hypot(dx, dy) < 0.08) waypoints.shift();
    else { mx = dx; my = dy; }
  }
  const len = Math.hypot(mx, my);
  if (!len) { player.vx = player.vy = 0; return; }
  mx /= len; my /= len;
  if (mx) facing = Math.sign(mx);
  const speed = 4.7, step = speed * dt;
  if (canStand(player.x + mx * step, player.y)) player.x += mx * step;
  if (canStand(player.x, player.y + my * step)) player.y += my * step;
  player.vx = mx; player.vy = my; player.bob += dt * 11;
  if (Math.random() < 0.35) spawnEmber();
  const here = key(Math.floor(player.x), Math.floor(player.y));
  if (here !== lastCell) {
    lastCell = here; steps++;
    trail.push([player.x, player.y]);
    if (trail.length > 400) trail.shift();
    reveal(); checkPickups();
  }
}

function checkPickups() {
  const px = Math.floor(player.x), py = Math.floor(player.y);
  for (const s of shards) {
    if (!s.taken && s.x === px && s.y === py) {
      s.taken = true; got++;
      burst(s.x + 0.5, s.y + 0.5, "#ffc94d", 26);
      chime(660 + got * 180);
      if (got >= 3) {
        gate.open = true;
        toast("☀ The gate wakes! Run for the arch of light!");
        chord();
      } else toast("☀ Sun shard " + got + " of 3 — the stone hums warmer.");
      updateHud();
    }
  }
  if (px === gate.x && py === gate.y) {
    if (gate.open) win();
    else if (!gateWarned) {
      gateWarned = true;
      toast("🔒 Sealed. The gate wants " + (3 - got) + " more sun shard" + (3 - got > 1 ? "s" : "") + ".");
      thud();
    }
  }
}

/* ---------- wisps: pale drifters who steal time ---------- */
function moveWisps(dt, now) {
  for (const w of wisps) {
    if (!w.path.length) {
      const tx = Math.floor(rng() * n), ty = Math.floor(rng() * n);
      const { prev } = bfs(Math.floor(w.x), Math.floor(w.y));
      w.path = pathTo(prev, tx, ty).slice(1);
    }
    const target = w.path[0];
    if (target) {
      const dx = target[0] + 0.5 - w.x, dy = target[1] + 0.5 - w.y;
      const d = Math.hypot(dx, dy), step = 1.65 * dt;
      if (d < step) { w.x = target[0] + 0.5; w.y = target[1] + 0.5; w.path.shift(); }
      else { w.x += (dx / d) * step; w.y += (dy / d) * step; }
    }
    if (state === "playing" && now > invulnUntil &&
        Math.hypot(w.x - player.x, w.y - player.y) < 0.55) {
      penalty += 5; invulnUntil = now + 2200;
      burst(player.x, player.y, "#b7a8e8", 20);
      toast("👻 A wisp brushes past — 5 seconds stolen!");
      sting();
      w.x = gate.x + 0.5; w.y = gate.y + 0.5; w.path = [];
    }
  }
}

/* ---------- particles ---------- */
function burst(x, y, color, count) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * 6.28, v = 0.6 + Math.random() * 2.2;
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.6,
                     life: 1, color, size: 2 + Math.random() * 3 });
  }
}
function spawnEmber() {
  particles.push({ x: player.x + facing * 0.34, y: player.y + 0.12,
                   vx: (Math.random() - 0.5) * 0.3, vy: -0.55 - Math.random() * 0.4,
                   life: 0.8, color: "#ffb84d", size: 1.6 + Math.random() * 1.8 });
}
function stepParticles(dt) {
  for (const p of particles) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 1.1 * dt; p.life -= dt * 0.9;
  }
  particles = particles.filter((p) => p.life > 0);
}

/* ---------- sound: tiny synthesized chimes, no audio files ---------- */
function tone(freq, at, dur, type, gain) {
  if (!soundOn) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type || "sine"; o.frequency.value = freq;
    g.gain.setValueAtTime(gain || 0.12, audio.currentTime + at);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + at + dur);
    o.connect(g).connect(audio.destination);
    o.start(audio.currentTime + at); o.stop(audio.currentTime + at + dur);
  } catch (e) { /* sound is a garnish, never a blocker */ }
}
const chime = (f) => { tone(f, 0, 0.5, "triangle", 0.14); tone(f * 1.5, 0.09, 0.5, "sine", 0.08); };
const chord = () => [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.11, 0.9, "triangle", 0.12));
const sting = () => { tone(220, 0, 0.4, "sawtooth", 0.05); tone(174, 0.12, 0.5, "sawtooth", 0.05); };
const thud = () => tone(92, 0, 0.3, "sine", 0.16);
const fanfare = () => [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => tone(f, i * 0.14, 0.8, "triangle", 0.13));

/* ---------- HUD ---------- */
function fmt(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ":" + (s < 10 ? "0" : "") + s.toFixed(1);
}
function totalTime() { return elapsed + penalty; }
function updateHud() {
  $("hLevel").textContent = level;
  $("hTime").textContent = fmt(totalTime());
  $("hSteps").textContent = steps;
  $("hShards").textContent = [0, 1, 2].map((i) => (i < got ? "◆" : "◇")).join(" ");
  $("hGate").textContent = gate.open ? "OPEN ☀" : "sealed";
  $("hGate").style.color = gate.open ? "#9fe870" : "";
  const best = Number(localStorage.getItem("lantern-best") || 0);
  $("hBest").textContent = best ? fmt(best) : "—";
  const target = gate.open ? gate : shards.find((s) => !s.taken) || gate;
  const ang = Math.atan2(target.y + 0.5 - player.y, target.x + 0.5 - player.x);
  const names = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"];
  const dirName = names[Math.round(((ang * 180 / Math.PI) + 360) / 45) % 8];
  $("compass").textContent = gate.open
    ? "🧭 The gate's light pulls you " + dirName + "…"
    : "🧭 The lantern leans " + dirName + ", toward a shard…";
}
function toast(msg) {
  const t = $("toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3400);
}

/* ---------- drawing ---------- */
function draw(now) {
  const cs = board.width / n;
  ctx.fillStyle = "#0d0920";
  ctx.fillRect(0, 0, board.width, board.height);

  // Stone floors: bright near the lantern, dim where explored, dark beyond.
  for (const c of cells) {
    const d = Math.hypot(c.x + 0.5 - player.x, c.y + 0.5 - player.y);
    const seen = explored.has(key(c.x, c.y));
    const vary = hash2(c.x, c.y) * 14;
    if (d < 4.4) ctx.fillStyle = `rgb(${58 + vary},${44 + vary * 0.7},${74 + vary})`;
    else if (seen) ctx.fillStyle = `rgb(${34 + vary * 0.6},${27 + vary * 0.4},${52 + vary * 0.6})`;
    else ctx.fillStyle = `rgb(${15 + vary * 0.3},${12 + vary * 0.2},${30 + vary * 0.3})`;
    ctx.fillRect(c.x * cs, c.y * cs, cs + 1, cs + 1);
    if (!seen && hash2(c.y, c.x) > 0.86) {           // dust motes in the dark
      ctx.fillStyle = "rgba(190,175,255,.35)";
      ctx.fillRect(c.x * cs + cs * hash2(c.x, c.y + 9), c.y * cs + cs * hash2(c.x + 9, c.y), 2, 2);
    }
  }

  // The way you came: a fading thread of footprints.
  ctx.fillStyle = "rgba(255,205,110,.4)";
  for (const [tx, ty] of trail) {
    ctx.beginPath(); ctx.arc(tx * cs, ty * cs, Math.max(1.6, cs * 0.055), 0, 6.29); ctx.fill();
  }

  drawGate(cs, now);
  for (const s of shards) if (!s.taken) drawShard(s, cs, now);

  // Walls, two passes: shadowed stone, then a lit top edge.
  for (const pass of [0, 1]) {
    ctx.lineCap = "round";
    for (const c of cells) {
      const d = Math.hypot(c.x + 0.5 - player.x, c.y + 0.5 - player.y);
      const seen = explored.has(key(c.x, c.y));
      ctx.strokeStyle = pass === 0
        ? (d < 4.4 ? "#241a38" : seen ? "#1d1538" : "#140f2e")
        : (d < 4.4 ? "#c08c46" : seen ? "#77619e" : "#372b5c");
      ctx.lineWidth = cs * (pass === 0 ? 0.30 : 0.19);
      const o = pass === 0 ? cs * 0.045 : 0;
      ctx.beginPath();
      if (c.N) { ctx.moveTo(c.x * cs, c.y * cs + o); ctx.lineTo((c.x + 1) * cs, c.y * cs + o); }
      if (c.W) { ctx.moveTo(c.x * cs + o, c.y * cs); ctx.lineTo(c.x * cs + o, (c.y + 1) * cs); }
      if (c.y === n - 1 && c.S) { ctx.moveTo(c.x * cs, (c.y + 1) * cs + o); ctx.lineTo((c.x + 1) * cs, (c.y + 1) * cs + o); }
      if (c.x === n - 1 && c.E) { ctx.moveTo((c.x + 1) * cs + o, c.y * cs); ctx.lineTo((c.x + 1) * cs + o, (c.y + 1) * cs); }
      ctx.stroke();
    }
  }

  for (const w of wisps) drawWisp(w, cs, now);
  drawPlayer(cs, now);

  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x * cs, p.y * cs, p.size, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Lantern light and the dark pressing in around it.
  const flicker = 1 + Math.sin(now / 130) * 0.02 + Math.sin(now / 47) * 0.012;
  const glow = ctx.createRadialGradient(player.x * cs, player.y * cs, cs * 0.4,
                                        player.x * cs, player.y * cs, cs * 5.4 * flicker);
  glow.addColorStop(0, "rgba(255,190,80,.20)");
  glow.addColorStop(0.55, "rgba(255,150,50,.06)");
  glow.addColorStop(1, "rgba(4,2,12,.62)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, board.width, board.height);
  drawMinimap();
}

function drawShard(s, cs, now) {
  const cx = (s.x + 0.5) * cs, cy = (s.y + 0.5) * cs + Math.sin(now / 420 + s.x) * cs * 0.07;
  const r = cs * 0.30, seen = explored.has(key(s.x, s.y));
  const halo = ctx.createRadialGradient(cx, cy, 2, cx, cy, cs * 0.85);
  halo.addColorStop(0, seen ? "rgba(255,201,77,.55)" : "rgba(255,201,77,.16)");
  halo.addColorStop(1, "rgba(255,201,77,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(cx - cs, cy - cs, cs * 2, cs * 2);
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(now / 900);
  ctx.fillStyle = "#ffc94d"; ctx.strokeStyle = "#fff3c4"; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -r); ctx.lineTo(r * 0.62, 0); ctx.lineTo(0, r); ctx.lineTo(-r * 0.62, 0);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}

function drawGate(cs, now) {
  const x = gate.x * cs, y = gate.y * cs;
  const open = gate.open, seen = explored.has(key(gate.x, gate.y));
  const pulse = 0.5 + Math.sin(now / 380) * 0.18;
  const halo = ctx.createRadialGradient(x + cs / 2, y + cs / 2, 2, x + cs / 2, y + cs / 2, cs * 1.15);
  halo.addColorStop(0, open ? `rgba(159,232,112,${pulse})` : seen ? "rgba(255,110,90,.30)" : "rgba(255,110,90,.10)");
  halo.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(x - cs, y - cs, cs * 3, cs * 3);
  // Arch and door.
  ctx.fillStyle = open ? "#dff5c8" : "#3a2c50";
  ctx.strokeStyle = open ? "#9fe870" : "#c98f1e";
  ctx.lineWidth = Math.max(2, cs * 0.07);
  ctx.beginPath();
  ctx.moveTo(x + cs * 0.18, y + cs * 0.92);
  ctx.lineTo(x + cs * 0.18, y + cs * 0.42);
  ctx.quadraticCurveTo(x + cs * 0.5, y + cs * 0.02, x + cs * 0.82, y + cs * 0.42);
  ctx.lineTo(x + cs * 0.82, y + cs * 0.92);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = open ? "#7fae4c" : "#ffd98a";
  ctx.font = `bold ${Math.max(11, cs * 0.34)}px Georgia`;
  ctx.textAlign = "center";
  ctx.fillText(open ? "EXIT" : "🔒", x + cs * 0.5, y + cs * 0.66);
}

function drawWisp(w, cs, now) {
  const cx = w.x * cs, cy = w.y * cs + Math.sin(now / 300 + w.phase) * cs * 0.08;
  const r = cs * 0.30;
  const halo = ctx.createRadialGradient(cx, cy, 2, cx, cy, cs * 0.8);
  halo.addColorStop(0, "rgba(167,180,255,.5)");
  halo.addColorStop(1, "rgba(167,180,255,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(cx - cs, cy - cs, cs * 2, cs * 2);
  ctx.fillStyle = "rgba(214,222,255,.92)";
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.25, r, Math.PI, 0);
  for (let i = 0; i <= 4; i++)
    ctx.lineTo(cx + r - (i * r) / 2, cy + r * (i % 2 ? 0.55 : 1.0));
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#241a4d";
  ctx.beginPath();
  ctx.arc(cx - r * 0.36, cy - r * 0.3, r * 0.16, 0, 6.29);
  ctx.arc(cx + r * 0.36, cy - r * 0.3, r * 0.16, 0, 6.29);
  ctx.fill();
}

function drawPlayer(cs, now) {
  const cx = player.x * cs;
  const cy = player.y * cs + Math.sin(player.bob) * cs * 0.035;
  const r = cs * 0.34;
  const blink = state === "playing" && now < invulnUntil && Math.floor(now / 110) % 2 === 0;
  ctx.globalAlpha = blink ? 0.45 : 1;
  ctx.fillStyle = "rgba(0,0,0,.4)";                       // shadow
  ctx.beginPath(); ctx.ellipse(cx, cy + r * 0.95, r * 0.8, r * 0.3, 0, 0, 6.29); ctx.fill();
  ctx.fillStyle = "#b03a44";                              // cloak
  ctx.strokeStyle = "#ffd98a"; ctx.lineWidth = Math.max(1.4, cs * 0.04);
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 1.15);
  ctx.quadraticCurveTo(cx + r * 1.05, cy - r * 0.2, cx + r * 0.82, cy + r * 0.95);
  ctx.quadraticCurveTo(cx, cy + r * 0.62, cx - r * 0.82, cy + r * 0.95);
  ctx.quadraticCurveTo(cx - r * 1.05, cy - r * 0.2, cx, cy - r * 1.15);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#f2c99a";                              // face in the hood
  ctx.beginPath(); ctx.arc(cx + facing * r * 0.12, cy - r * 0.55, r * 0.42, 0, 6.29); ctx.fill();
  ctx.fillStyle = "#3a2418";
  ctx.beginPath(); ctx.arc(cx + facing * r * 0.30, cy - r * 0.58, r * 0.09, 0, 6.29); ctx.fill();
  // The lantern itself, swung out ahead.
  const lx = cx + facing * r * 1.25, ly = cy + r * 0.25 + Math.sin(player.bob * 0.9) * r * 0.12;
  const halo = ctx.createRadialGradient(lx, ly, 1, lx, ly, cs * 0.95);
  halo.addColorStop(0, "rgba(255,220,130,.95)");
  halo.addColorStop(0.35, "rgba(255,170,60,.45)");
  halo.addColorStop(1, "rgba(255,150,40,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(lx - cs, ly - cs, cs * 2, cs * 2);
  ctx.strokeStyle = "#2a1c05"; ctx.lineWidth = Math.max(1.6, cs * 0.045);
  ctx.strokeRect(lx - r * 0.30, ly - r * 0.42, r * 0.60, r * 0.84);
  ctx.fillStyle = "#ffe9a8";
  ctx.fillRect(lx - r * 0.20, ly - r * 0.30, r * 0.40, r * 0.60);
  ctx.globalAlpha = 1;
}

function drawMinimap() {
  const s = mini.width / n;
  mctx.fillStyle = "#0e0a1e";
  mctx.fillRect(0, 0, mini.width, mini.height);
  for (const c of cells) {
    if (!explored.has(key(c.x, c.y))) continue;
    mctx.fillStyle = "#4a3a68";
    mctx.fillRect(c.x * s, c.y * s, s + 0.5, s + 0.5);
    mctx.strokeStyle = "#c9a24d";
    mctx.lineWidth = Math.max(1, s * 0.16);
    mctx.beginPath();
    if (c.N) { mctx.moveTo(c.x * s, c.y * s); mctx.lineTo((c.x + 1) * s, c.y * s); }
    if (c.W) { mctx.moveTo(c.x * s, c.y * s); mctx.lineTo(c.x * s, (c.y + 1) * s); }
    if (c.y === n - 1 && c.S) { mctx.moveTo(c.x * s, (c.y + 1) * s); mctx.lineTo((c.x + 1) * s, (c.y + 1) * s); }
    if (c.x === n - 1 && c.E) { mctx.moveTo((c.x + 1) * s, c.y * s); mctx.lineTo((c.x + 1) * s, (c.y + 1) * s); }
    mctx.stroke();
  }
  for (const sh of shards)
    if (!sh.taken && explored.has(key(sh.x, sh.y))) {
      mctx.fillStyle = "#ffc94d";
      mctx.beginPath(); mctx.arc((sh.x + 0.5) * s, (sh.y + 0.5) * s, s * 0.3, 0, 6.29); mctx.fill();
    }
  if (explored.has(key(gate.x, gate.y))) {
    mctx.fillStyle = gate.open ? "#9fe870" : "#ff8a70";
    mctx.fillRect(gate.x * s + s * 0.15, gate.y * s + s * 0.15, s * 0.7, s * 0.7);
  }
  mctx.fillStyle = "#fff2d4";
  mctx.strokeStyle = "#c98f1e"; mctx.lineWidth = 2;
  mctx.beginPath(); mctx.arc(player.x * s, player.y * s, Math.max(3, s * 0.34), 0, 6.29);
  mctx.fill(); mctx.stroke();
}

/* ---------- flow ---------- */
function startGame() {
  $("overlay").hidden = true;
  state = "playing";
  startedAt = performance.now();
  tone(392, 0, 0.4, "triangle", 0.1); tone(587, 0.12, 0.5, "triangle", 0.1);
  toast("☀ Find 3 sun shards, then reach the gate.");
}
function win() {
  state = "won";
  fanfare();
  burst(gate.x + 0.5, gate.y + 0.5, "#9fe870", 60);
  burst(player.x, player.y, "#ffc94d", 40);
  const t = totalTime();
  const best = Number(localStorage.getItem("lantern-best") || 0);
  if (!best || t < best) localStorage.setItem("lantern-best", String(t));
  const exploredPct = Math.round((explored.size / (n * n)) * 100);
  const card = $("card");
  card.querySelector("h1").textContent = "You escaped! ☀";
  card.querySelector(".tag").innerHTML =
    "Level " + level + " cleared in <b>" + fmt(t) + "</b> · " + steps + " steps<br>" +
    "You mapped " + exploredPct + "% of the labyrinth" +
    (penalty ? " · wisps stole " + penalty + "s" : " · untouched by wisps!") +
    "<br>Deeper halls wait below — bigger maze, more wisps.";
  card.querySelector(".diff").style.display = "none";
  card.querySelector(".keys").textContent = "Tip: click any corridor you can see and the lantern-bearer will walk the path.";
  card.querySelector(".warn").textContent = "";
  $("startBtn").textContent = "Descend to level " + (level + 1);
  $("overlay").hidden = false;
  updateHud();
}
function nextLevel() {
  level++;
  seed = (seed * 31 + level * 101) % 1000000000;
  newRun(true);
  startGame();
}

/* ---------- input: keyboard, mouse pathfinding, touch swipe & pad ---------- */
const KEYMAP = { ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down",
                 ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right" };
addEventListener("keydown", (e) => {
  if (KEYMAP[e.code]) { keys[KEYMAP[e.code]] = true; e.preventDefault(); }
  if (e.code === "KeyP" && (state === "playing" || state === "paused")) togglePause();
  if (e.code === "KeyR" && state !== "menu") { seed = Date.now() % 1000000000; newRun(true); if (state === "won") $("overlay").hidden = true; state = "playing"; }
  if (e.code === "Enter" && state === "menu") startGame();
  if (e.code === "Enter" && state === "won") nextLevel();
});
addEventListener("keyup", (e) => { if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false; });

board.addEventListener("pointerdown", (e) => {
  if (state !== "playing") return;
  const rect = board.getBoundingClientRect();
  const cx = Math.floor(((e.clientX - rect.left) / rect.width) * n);
  const cy = Math.floor(((e.clientY - rect.top) / rect.height) * n);
  if (!inGrid(cx, cy)) return;
  const { prev } = bfs(Math.floor(player.x), Math.floor(player.y));
  waypoints = pathTo(prev, cx, cy).slice(1);
  burst(cx + 0.5, cy + 0.5, "#ffd98a", 8);
  tone(880, 0, 0.18, "sine", 0.05);
});
let touchStart = null;
board.addEventListener("touchstart", (e) => {
  touchStart = [e.touches[0].clientX, e.touches[0].clientY];
}, { passive: true });
board.addEventListener("touchmove", (e) => {
  if (!touchStart || state !== "playing") return;
  const dx = e.touches[0].clientX - touchStart[0];
  const dy = e.touches[0].clientY - touchStart[1];
  if (Math.hypot(dx, dy) < 24) return;
  keys = {};
  keys[Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up")] = true;
  touchStart = [e.touches[0].clientX, e.touches[0].clientY];
  e.preventDefault();
}, { passive: false });
board.addEventListener("touchend", () => { keys = {}; touchStart = null; });
document.querySelectorAll("#pad button").forEach((b) => {
  const dir = b.dataset.dir;
  b.addEventListener("pointerdown", (e) => { e.preventDefault(); keys[dir] = true; });
  b.addEventListener("pointerup", () => { keys[dir] = false; });
  b.addEventListener("pointerleave", () => { keys[dir] = false; });
});

function togglePause() {
  if (state === "playing") { state = "paused"; $("pauseBtn").textContent = "Resume"; toast("⏸ Paused — the lantern waits."); }
  else if (state === "paused") { state = "playing"; $("pauseBtn").textContent = "Pause"; }
}
$("pauseBtn").addEventListener("click", togglePause);
$("newBtn").addEventListener("click", () => {
  seed = Date.now() % 1000000000; newRun(true);
  $("overlay").hidden = true; state = "playing";
  toast("A new labyrinth grows from seed " + seed + ".");
});
$("soundBtn").addEventListener("click", () => {
  soundOn = !soundOn;
  $("soundBtn").textContent = "Sound: " + (soundOn ? "on" : "off");
});
document.querySelectorAll(".diff button").forEach((b) => {
  b.addEventListener("click", () => {
    document.querySelectorAll(".diff button").forEach((x) => x.classList.remove("on"));
    b.classList.add("on");
    diff = Number(b.dataset.diff);
    newRun(false);
  });
});
$("startBtn").addEventListener("click", () => {
  if (state === "won") nextLevel(); else startGame();
});

/* ---------- main loop ---------- */
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state === "playing") {
    elapsed += dt;
    movePlayer(dt);
    moveWisps(dt, now);
    updateHud();
  } else if (state === "menu" || state === "won") {
    moveWisps(dt * 0.6, now);
  }
  stepParticles(dt);
  draw(now);
  requestAnimationFrame(frame);
}

/* ---------- screenshot staging (?shot=start|play|end&seed=1) ---------- */
function stageShot() {
  newRun(false);
  if (SHOT === "start") { state = "menu"; return; }
  const { prev } = bfs(0, n - 1);
  const solution = pathTo(prev, gate.x, gate.y);
  if (SHOT === "play") {
    const at = solution[Math.floor(solution.length * 0.52)];
    player.x = at[0] + 0.5; player.y = at[1] + 0.5;
    for (const [x, y] of solution.slice(0, Math.floor(solution.length * 0.72))) {
      player.x = x + 0.5; player.y = y + 0.5; reveal();
      trail.push([x + 0.5, y + 0.5]);
    }
    player.x = at[0] + 0.5; player.y = at[1] + 0.5;
    explored.add(key(gate.x, gate.y));
    shards[0].taken = shards[1].taken = true; got = 2;
    elapsed = 83.4; steps = 148; facing = 1;
    if (wisps[0]) { const w = solution[Math.floor(solution.length * 0.62)]; wisps[0].x = w[0] + 0.5; wisps[0].y = w[1] + 0.5; }
    burst(player.x, player.y, "#ffc94d", 14);
    $("overlay").hidden = true;
    state = "shot";
    toast("☀ Sun shard 2 of 3 — the stone hums warmer.");
  } else if (SHOT === "end") {
    for (const c of cells) explored.add(key(c.x, c.y));
    shards.forEach((s) => { s.taken = true; });
    got = 3; gate.open = true;
    player.x = gate.x + 0.5; player.y = gate.y + 0.5;
    elapsed = 126.7; steps = 231; penalty = 5;
    for (const [x, y] of solution) trail.push([x + 0.5, y + 0.5]);
    state = "shot";
    win(); state = "shot";
  }
  updateHud();
}

newRun(false);
if (SHOT) stageShot();
requestAnimationFrame(frame);
