# Button & Broom — Curling

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/bromack241-ctrl/button-and-broom/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/bromack241-ctrl/button-and-broom/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

A four-end curling duel in the browser. You throw the red stones; the teal
skip answers every one — drawing, guarding, freezing and peeling based on
simulated candidate throws.

## Play

Open `game/index.html` in a desktop browser, or run `node serve.ts` and visit
http://localhost:8080. No network, no build step, no dependencies.

- **Aim** — mouse sets the line; the dotted preview shows the first part of the slide.
- **Curl** — Q / E chooses the rotation.
- **Throw** — hold mouse or Space to charge weight (guard / draw / hit / peel zones), release to deliver.
- **Sweep** — while your stone runs, hold the mouse and scrub in front of it. Sweeping carries the stone farther and straightens its curl; the brooms leave a glossy trail on the ice.
- **Score** — real curling scoring: only the team with the closest stone scores, one point per counter. Hammer passes to the team that did not score. Hog-line and back-line rules are enforced.

Eight stones per team per end, four ends, an extra end if tied. Three
difficulty levels change how steady the teal skip's hand is. A broadcast-style
house cam, per-end scoreboard, hammer and stones-remaining pips stay on
screen, and all sound (stone rumble, granite clack, broom swish) is
synthesised with WebAudio.

## Layout

- `game/index.html`, `game/style.css` — page and panels
- `game/js/main.js` — match flow, input, rendering, HUD
- `game/js/physics.js` — sheet geometry, friction, curl, collisions, scoring
- `game/js/ai.js` — the teal skip's shot selection
- `game/js/audio.js` — synthesised rink sounds
- `main.ts` — packs `game/` and `screenshots/` into `/output` with a dossier
- `screenshots/` — 3–4 real renders (`?shot=title|aim|sweep|house` scenes)

MIT licensed.
