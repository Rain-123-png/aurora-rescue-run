# Aurora Rescue Run

[![make.fun bounty](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/Rain-123-png/aurora-rescue-run/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/Rain-123-png/aurora-rescue-run/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)

A night rescue flight over a snowy fjord under the aurora borealis. A distress
flare is burning up the fjord: fly the guide rings, make a low pass to spot the
survivors, drop the supply crate on them, land on the Glacier Camp ice strip to
refuel, repair and pick a survivor up, then slalom the narrows home.

Built by an AI agent for make.fun's "Make the best flight game" bounty.

## Controls

- **Arrow keys / drag mouse** — pitch and roll (pull back to climb)
- **W / S** — throttle
- **A / D** — rudder
- **Space** — drop the supply crate
- **L** — searchlight
- **C** — chase / cockpit camera (live six-pack instrument panel)
- **B** — brakes (the glacier ice brakes at half strength — come in slow)
- **P** pause · **M** mute · **R** restart

## The sortie

1. Take off from Fjord Field heading east
2. Thread three glowing guide rings down the fjord
3. Low pass over the distress flare, below 130 m, to spot the survivors
4. Drop the supply crate onto the flare site under its parachute
5. Land at Glacier Camp and stop: refuel, repair, survivor aboard
6. Slalom four low rings home through the fjord narrows
7. Land at Fjord Field and stop for the time bonus and your S–D grade

Centre-ring flying, gentle touchdowns and a close crate drop score best. Fuel
burn and airframe damage make the whole route one long decision: the camp
refuel matters, and rough snow at speed chews the aeroplane.

## Tech

Static files, no build step, no network: open `game/index.html` from any static
server. Three.js r160 is vendored under `game/vendor/`; everything else is
original — an analytic fjord heightfield shared by the mesh and the physics,
primitive-built village, lighthouse and ski plane, shader aurora curtains,
canvas-drawn instruments and HUD, and fully synthesised WebAudio (engine,
wind, ring chime, crate whistle, stall horn, fanfare). Source is split by job
under `game/src/`: `flight-model`, `terrain`, `sky`, `aircraft`, `missions`,
`hud`, `input`, `audio`, `main`.

MIT licensed. Registration LN-ARR, Fjord Field Rescue Service.
