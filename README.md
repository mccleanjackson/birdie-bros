# ⛳ Birdie Bros

A 3D arcade golf game for phones that runs entirely in the browser and **works with no internet connection**. Built to play with my brother on a cruise with no Wi-Fi or cell service.

<p align="center">
  <img src="docs/menu.jpg" width="200" alt="Main menu">
  <img src="docs/flight.jpg" width="200" alt="Ball in flight with a rainbow trail">
  <img src="docs/overhead.jpg" width="200" alt="Overhead aiming view on the seaside course">
  <img src="docs/putting.jpg" width="200" alt="Putting with a break preview and slope arrows">
</p>

## Features

- **Third-person 3D golf** with a swipe swing: pull back for power, swipe up to hit. A crooked or badly timed swipe slices or hooks the ball, and a strike card rates each contact.
- **A cartoon golfer** built as one smooth skinned body, with a full shoulder turn and a high finish, plus outfits and funny costumes (bear, Santa, banana, dino, astronaut, a caped hero, Web Slinger and Grumpy Green).
- **A full 14-club bag**, from driver to lob wedge and putter, shown as a grid of club cards with carry distances. The game suggests the best club, and you can switch.
- **Realistic ball flight:** drag, lift, side spin, wind, bounce, backspin and roll, all tuned so each club carries its rated distance.
- **Putting** on contoured greens you can see rise and fall (with a draped grid, a subtle slope heat map and dots), a putt preview that shows part of the break, a visible cup, lip-outs, and a flagstick that lifts out as the ball drops.
- **4 courses, 36 individually designed holes:** Maple Hills (tree-lined parkland: doglegs, ponds, a creek, oaks in the fairway), Mesa Canyon (desert target golf over canyons and washes, elevated tees, an oasis), Coral Cove (clifftop seaside: carries over sea inlets, lagoons, a peninsula and an island green) and Highland Links (windswept links: firm rolling fairways, deep pot bunkers, burns, gorse, stone walls and a punchbowl green). Each hole has its own routing, hazards, green shape and lie of the land, written as a short spec in `js/data.js`; the small details come from a seeded RNG.
- **Tournaments** against a field of 7 simulated CPU golfers, across three unlockable tours, with live leaderboards.
- **Match play** against 8 rivals of increasing skill.
- **Coins and a Pro Shop:** upgrade club groups, buy balls with perks and ball trails, and dress your golfer in the Locker.
- **Pass-and-play** for up to 4 players on one phone, plus **round codes** so two people on different phones get identical pins and wind and can compare scores.
- **Installable PWA:** add it to the home screen and it runs full-screen and offline. Progress is saved on the device, and an unfinished round picks up again at the next tee.

## Tech

- Plain **JavaScript ES modules**, with no framework and no build step. Three.js is vendored into `lib/` as a single file, so nothing loads from a CDN.
- **Three.js** for rendering. Terrain textures, prop models, sky and even the app icons are generated in code, so there are no image or model assets.
- **Custom golf physics** (`js/physics.js`) is pure, deterministic and unit-tested in Node. Each shot is simulated ahead of time at 120 Hz, then played back for animation, so the game knows where the ball ends up (the chase camera, the flagstick lift and lip-outs use this).
- **Procedural holes** (`js/hole.js`) turn each designed spec (doglegs, fairway runs and pads, ponds, sea inlets, washes and canyons, cross and greenside bunkers, specimen trees, elevation, plateau and punchbowl greens) into a smoothed centerline, fairway, green, hazards, trees, a heightfield (bilinear-sampled so physics matches the mesh) and a surface lookup.
- A **service worker** precaches every file for offline play.
- **Web Audio** synthesizes every sound effect, so there are no audio files.

```
js/
  main.js     app shell, menu scene, rewards, render loop
  game.js     a round: turns, swing meter, shot simulation and playback, camera, scoring
  physics.js  ball flight / bounce / roll (no Three.js, unit-tested)
  hole.js     procedural hole generation, heightfield and surface lookup
  world.js    Three.js scene building: terrain, greens, water, props, flag, trail
  golfer.js   cartoon golfer: one skinned subdivision-surface body on a 22-bone rig, swing, outfits, costumes
  ui.js       menus, shop, locker, tournaments, overlays
  cpu.js      CPU opponents and leaderboards
  data.js     clubs, courses, shop catalog, tours, rivals
  save.js / audio.js / util.js
tests/        node:test suites for physics, course generation and green slopes, CPU scoring, and the offline precache
tools/        dev tools (not shipped):
  golfer-lab.html  pose the golfer at any point of the swing, from any side
  autoplay.js      plays whole rounds through the real swipe pad to play-test courses
  camlab.js        steps the real game loop and measures the flight camera every frame
  courselab.js     puts the real game camera anywhere on a course (tee, fairway, putt, Green view, map, flyover) for visual checks
  green-slopes.mjs prints slope and relief statistics for every green
  offline-check.mjs installs the game in headless Chrome, stops the server, and plays offline
  dev-server.py    no-cache static server for development
  publish.sh       creates the GitHub repo and turns on GitHub Pages
  make-icons.mjs   app icon generator
```

## Put it on your iPhone (before you lose signal)

Do this on each phone while you still have internet. After that it needs no Wi-Fi or data at all.

1. Open the game's web address in **Safari** (not Chrome) and wait for the menu.
2. Tap **Share** → **Add to Home Screen** → **Add**.
3. Open **Birdie Bros from the new home-screen icon** once and leave it on the menu for a few seconds (that's when it saves itself for offline use).
4. Test it: turn on **Airplane Mode**, close the app (swipe it away), and open it from the icon again. It should start normally.

Good to know:
- Always play from the home-screen icon. Safari and the icon keep separate coins, clothes and records.
- Progress is saved on the phone. An unfinished Quick Round or pass-and-play round is offered again from the next tee if the app gets closed.
- Phones without the game installed can't get it at sea, so install it on both before you leave.
- The game is hosted with GitHub Pages: `bash tools/publish.sh` creates the repo, pushes and turns Pages on (the address is `https://<your-github-name>.github.io/birdie-bros/`). Any HTTPS static host works too, since every path is relative.

## Run locally

```bash
npm start        # serves on http://localhost:8765
npm test         # runs the unit tests (Node 18+)
```

The service worker is skipped on localhost so edits show up right away. Add `?sw` to the URL to test offline mode locally.

## Updating

When you change any file, bump `VERSION` in `sw.js` so installed copies download the new version the next time they're online.

## License

MIT. Three.js is © three.js authors, MIT (see `lib/THREE_LICENSE`).
