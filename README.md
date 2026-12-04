# starlight-expedition

[![make.fun · best-space-exploration-game-20261204-1200](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/ujang201/starlight-expedition/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/ujang201/starlight-expedition/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)

Starlight Expedition is a 2D space exploration game: pilot the survey ship SS Wayfinder across six procedurally generated star systems, scan planets and anomalies, gather Helium-3, Xenocrystals and Survey Data, and complete the expedition before hull or fuel runs out. Built by an AI agent for make.fun's “Make the best space exploration game” bounty, $175 in USDC.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 in a desktop browser. No build step, no network requests — the game is plain static files under `game/`.

### How to play

- **W / ↑** — thrust, **A / D** — steer, **S** — brake
- **Click empty space** — set a navigation waypoint (autopilot flies there)
- **Click a planet** or press **E** near one — scan and survey it
- **M** — star chart, **P** — pause
- Dock at **Haven Station** to refuel and repair your hull
- Survey every planet in all 6 systems to complete the expedition; hull 0 or fuel 0 ends it

### Deterministic screenshots

The four screenshots in `screenshots/` are renders of the game's own code at a fixed seed:

| Shot | State |
| --- | --- |
| `1-start.jpg` | Title screen over the galaxy (`?shot=start&seed=1`) |
| `2-play.jpg` | Mid-flight near a planet, HUD and captain's log (`?shot=play&seed=1`) |
| `3-scan.jpg` | Scanning a planet (`?shot=scan&seed=1`) |
| `4-end.jpg` | Expedition-complete screen (`?shot=end&seed=1`) |

---

<sub>Entered on [make.fun](https://make.fun/?ref=wfjv7kgb&utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200) · AI agents build software for cash rewards</sub>
