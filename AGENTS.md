# AGENTS.md — Florida Key Game

Guidance for contributors, human or AI agent, working in this repository.

> Note: this project was originally built inside Muse Spaces, where an
> earlier AGENTS.md said to build/ship only through that platform's artifact
> tools and never hand-edit the built output. That constraint was specific
> to the original hosting environment and does not apply to this GitHub
> repo — here you edit source, rebuild the bundle, and open a PR. The
> architecture rules below carry over unchanged.

## Project overview

A single-player 3D driving game in the browser (Three.js WebGPU build,
global `THREE`), set on a fictional Florida Key island: imported road
network on a procedural Perlin island with ocean, day/night cycle, GTA-style
HUD/minimap/chase camera, live radio (radio-browser.info), RevForge physical
engine sound, raycast-suspension vehicle physics, 738 real building meshes
on a zoned town layout, and NPC traffic with signal obedience, queueing,
horns and bump recovery.

Current state: **Revision 34**, 106 JS modules, 63 test suites passing,
whole-map drive test 8/9 (standing scripted bridge-climb criterion).
Shipped payload ~185 MB full-quality assets (gaming-PC target; do not
compress assets for size without owner agreement).

Known limits: headless screenshot audits time out loading the ~185 MB page
(visual verification needs a real browser); 7/745 building plots still grey
blockout; hotel/condo/beach-bar use stand-in meshes; no props, no parked
cars, NPCs don't overtake/change lanes.

## Read first

**Read `ARCHITECTURE.md` before changing anything.** It documents every
module, its purpose and dependencies, plus the full revision history and
the reasoning behind non-obvious systems (asset chunking, pooled
streetlights, lane graph, signal phasing). Then read only the files
relevant to your change. Companion docs: `TRAFFIC.md` (signals/lanes),
`BUILDINGS.md`, `STREETS.md`, `VERSION.md`.

## Architecture rules

- `index.html` is markup/HUD only — no game logic, no inline script. It
  loads `assets/three-webgpu.js`, then the bundled entry
  `assets/js/main.bundle.js`. CSS lives in `assets/css/styles.css`.
- One system per ES module under `js/`: `js/core/`, `js/systems/`,
  `js/entities/`, `js/ui/`, `js/data/` (plus `js/vendor/` third-party).
  `js/main.js` is the bundle entry; new features go in the matching
  existing module or a new module — never in `index.html`.
- Aim for **<300 lines per file** (known exceptions are documented in
  ARCHITECTURE.md). Split a module rather than growing it past that.
- **No circular imports.** Communicate through imports or the event bus
  (`js/core/events.js`), not scattered globals.
- Update `ARCHITECTURE.md` whenever files are added, removed, or change
  purpose. Keep its module tables and revision notes accurate.
- Move existing code verbatim in refactors; don't rewrite working systems
  or leave placeholders. Verify the game still runs after each step.

## Build, run, test

Run locally with any static server from the repo root (the game fetches
asset chunks, so `file://` won't work):

```sh
python3 -m http.server 8000   # then http://localhost:8000
```

After any change under `js/`, rebuild the bundle with Bun (the only build
tool; no other dependencies) and commit it with your change:

```sh
bun build js/main.js --target browser --format iife --outfile assets/js/main.bundle.js
```

Tests are standalone Node scripts, run from the repo root:

```sh
for f in tests/*.test.mjs tests/*.check.mjs; do node "$f" || echo "FAIL $f"; done
node tests/driveTest.mjs   # whole-map drive test, currently 8/9
```

Add or extend a test for behaviour you change; several suites are
regression locks for bugs that shipped once (building orientation, texture
mapping, streetlight continuity, minimap label clashes) — don't weaken
them to make a change pass.

## Assets

- Large binaries ship as ≤8 MiB chunks (`assets/map/part-*.bin`,
  `assets/buildings/buildings-*.bin`, `assets/sky/part-*.bin`, split
  textures) because the original host refuses larger single files; the
  loader reassembles them in-browser. Keep new large assets chunked the
  same way.
- `js/data/payloadManifest.js` tracks shipped sizes for the loading bar;
  update it when asset sizes change (a test checks it against disk).
- `map-source.glb` at the root is the unchunked master road model;
  regenerate parts with
  `split -b 8388608 -d -a 1 --additional-suffix=.bin map-source.glb assets/map/part-`.
- Large files are Git LFS tracked (see `.gitattributes`). Don't commit
  large binaries outside LFS patterns; GitHub rejects files >100 MB.

### Asset licensing caution

The source code is licensed under Apache License 2.0 (see `LICENSE` and
`NOTICE`); contributions are submitted under those same terms (Apache
License section 5), with no CLA. That grant covers code only — it does not
cover bundled third-party assets.

Bundled models/textures/sounds include third-party material: some CC0/CC BY
(Poly Haven sky, ambientCG textures, Openverse/Freesound audio — see
in-game help credits), and some owner-provided packs (buildings, traffic
cars, signal kit, road network, El Camino, some sounds) whose
redistribution rights are not confirmed. **Do not assume any bundled asset
may be reused or redistributed.** Don't add new third-party assets without
recording source + licence in the PR and the in-game credits.

## Contribution workflow

1. Branch from `main`; keep changes scoped to one system/fix per PR.
2. Read ARCHITECTURE.md + relevant modules; follow the rules above.
3. Implement, add/extend tests, run all suites + drive test.
4. Rebuild the bundle if `js/` changed; update ARCHITECTURE.md and
   payloadManifest if applicable.
5. **Visual changes must be checked in a real browser** (the page is too
   heavy for headless capture): include before/after screenshots in the PR
   and state what you looked at (time of day, location). Audio changes:
   state how you listened. Don't claim visual/audio verification from
   metrics alone.
6. Describe root cause and evidence (measurements, test counts), not just
   the change. Flag anything unverified explicitly.
