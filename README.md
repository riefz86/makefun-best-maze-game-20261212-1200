# Lantern Labyrinth

[![make.fun](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/c/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/riefz86/makefun-best-maze-game-20261212-1200/rank.svg)](https://make.fun/c/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/riefz86/makefun-best-maze-game-20261212-1200/reward.svg)](https://make.fun/c/best-maze-game-20261212-1200)

Carry the last lantern through the stone dark. Every run grows a fresh
procedural labyrinth from its seed: gather **3 sun shards** to wake the
sealed gate, dodge the pale wisps who steal your seconds, and escape
against the clock.

![The labyrinth](screenshots/1-start.jpg)

## How to play

Open `game/index.html` in any desktop browser — static files, no build
step, no network. Or serve the folder: `npx serve game`.

- **Move** — `W A S D` or arrow keys; click any corridor and the
  lantern-bearer pathfinds there; swipe or use the on-screen pad on touch.
- **Goal** — collect 3 sun shards ◆ to open the gate, then step through
  the arch of light. The compass hint leans toward the nearest shard.
- **The map fills as you explore** — halls beyond your lantern light stay
  dark on both the board and the minimap until you walk them.
- **Wisps** — pale drifters patrol the halls; their touch steals 5 seconds.
- **Timed & counted** — every run tracks time, steps, level, shards and
  your best escape. Clearing a level descends to a bigger maze with more
  wisps. Three difficulties: Ember 13×13, Flame 17×17, Inferno 21×21.
- `P` pauses, `R` grows a new maze, sound is synthesized in-browser
  (WebAudio) and can be muted. Same `?seed=` → same stone, so you can
  race a friend through the identical labyrinth.

![Mid-run: two shards down, map half-drawn](screenshots/2-play.jpg)
![Escaped](screenshots/3-end.jpg)

## Inside

- `game/index.html`, `game/style.css`, `game/game.js` — the whole game:
  recursive-backtracker maze generation with braided loops, BFS
  pathfinding for click-to-walk and wisp patrols, circle-vs-wall-segment
  collision, lantern fog-of-war, particles, synthesized chimes.
- `main.ts` — hand-in program: copies `game/` and `screenshots/` to the
  output directory and writes `dossier.json` via `vendor/makefun-game.ts`.
- `screenshots/` — real renders of the game (`?shot=start|play|end&seed=1`).

Original idea, art, names and sounds. MIT licensed.
