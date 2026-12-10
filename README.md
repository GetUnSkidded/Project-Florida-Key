# Florida Key Game

A playable 3D driving game set on a fictional Florida Key island: an imported
road network on a procedural island with ocean, a full day/night cycle,
GTA-style HUD and chase camera, live internet radio, a physically simulated
engine sound, real building meshes, and automatic NPC traffic that obeys
traffic lights.

<!-- Screenshot placeholder: add a screenshot here, e.g. docs/screenshot.png,
     and reference it with ![Florida Key at sunset](docs/screenshot.png) -->

## Status

- **Revision 34** (untagged; last checkpoint tag in the original repo: v1.3.0)
- 106 JavaScript modules, 63 test suites passing, whole-map drive test 8/9
  (one standing scripted bridge-climb criterion)
- Shipped payload is ~185 MB of full-quality assets — it is built for a
  gaming PC and a fast connection, not for quick loading.

Known gaps / limits:

- 7 of 745 building plots are still grey blockout; hotel, condo and
  beach-bar plots use stand-in meshes (no true mesh in the source packs).
- No props yet, no parked cars, NPC traffic does not overtake or change lanes.
- The page is too heavy (~185 MB) for headless screenshot audits, so visual
  changes need a real browser check (see CONTRIBUTING.md).

## Controls

| Key | Action |
| --- | --- |
| W A S D / arrow keys | Drive & steer |
| Space | Handbrake |
| Mouse wheel | Radio station |
| R | Radio on / off |
| + / − | Camera zoom |
| Backspace | Reset car |
| C | Orbit camera |
| M | Top-down map |
| T | Skip an hour |
| Shift + T | Pause time |
| N | Sound on / off (all audio) |
| H / Esc | Help menu |
| F2 | Traffic paths (debug) |

Touch drive-pad buttons are shown on touch devices.

## Running locally

The game is a static site: `index.html` plus everything under `assets/`.
Serve the folder over HTTP (opening `index.html` as a `file://` URL will not
work — the game fetches asset chunks):

```sh
# any static server works, e.g.
python3 -m http.server 8000
# then open http://localhost:8000
```

Live radio needs internet access (stations are looked up via
radio-browser.info); everything else runs offline once loaded.

## Building

Source lives in `js/` as ES modules. `index.html` loads the bundled entry
`assets/js/main.bundle.js`, which is committed to the repo, so you only need
to rebuild after changing anything under `js/`. The bundler is
[Bun](https://bun.sh) (no other dependencies):

```sh
bun build js/main.js --target browser --format iife --outfile assets/js/main.bundle.js
```

Commit the rebuilt bundle together with your source change.

### Asset chunking

Large binaries ship split into ≤8 MiB chunks (e.g. `assets/map/part-*.bin`,
`assets/buildings/buildings-*.bin`, `assets/sky/part-*.bin`) because the
original hosting surface refuses single files somewhere between 8 and 20 MiB.
The loader reassembles them in the browser. `js/data/payloadManifest.js`
tracks shipped sizes for the loading bar — update it when asset sizes change
(there is a test that checks it against disk). The unchunked master road
model is kept at the repo root as `map-source.glb`; regenerate its parts with:

```sh
split -b 8388608 -d -a 1 --additional-suffix=.bin map-source.glb assets/map/part-
```

## Tests

Each suite is a standalone Node script; run them from the repo root:

```sh
for f in tests/*.test.mjs tests/*.check.mjs; do node "$f" || echo "FAIL $f"; done
```

The whole-map drive test drives the shipped physics over scripted routes
against the real model data:

```sh
node tests/driveTest.mjs
```

It currently passes 8/9 routes; the one failure is a standing scripted-driver
bridge-climb criterion, not a stuck car.

## Project structure

```
index.html            Page markup + HUD only (no game logic)
assets/               Everything served: css, bundled js, models, textures, audio
  css/styles.css
  js/main.bundle.js   Built bundle (rebuild after js/ changes)
  map/ buildings/ sky/  Chunked large models (see above)
js/                   Source ES modules, one system per file
  core/  data/  entities/  systems/  ui/  vendor/
  main.js             Bundle entry point
tests/                Node test suites + driveTest.mjs
ARCHITECTURE.md       Full architecture + revision history — read this first
AGENTS.md             Rules for human and AI contributors
BUILDINGS.md  STREETS.md  TRAFFIC.md  VERSION.md  BUILDINGS_PACK.md
map-source.glb        Master road-network model (chunked copy ships in assets/)
space.json            Original hosting metadata (static runtime, entry index.html)
```

## Uploading / cloning with Git LFS

This repo is ~233 MB, and the largest file (`map-source.glb`, ~46 MB)
exceeds GitHub's 25 MB web-upload limit, so **do not use the GitHub web
uploader**. Large binaries are tracked with
[Git LFS](https://git-lfs.com) via `.gitattributes`. First push:

```sh
git init
git lfs install
git add .gitattributes
git add .
git commit -m "Florida Key Game, Revision 34"
git branch -M main
git remote add origin https://github.com/<you>/florida-key-game.git
git push -u origin main
```

Note GitHub's free LFS quota is 1 GB storage / 1 GB bandwidth per month —
clones of this repo use a noticeable chunk of that.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md). Short
version: read ARCHITECTURE.md first, keep one system per module under
300 lines, run the tests, rebuild the bundle, and visually check any
visual change in a real browser before opening a PR.

## Licence

The source code is licensed under the Apache License, Version 2.0 — see
[LICENSE](LICENSE) and [NOTICE](NOTICE).

Copyright 2026 Florida Key Game contributors

Bundled third-party assets are **not** covered by the Apache License 2.0
grant and remain under their respective owners' rights and licences (see
below and NOTICE).

### Third-party assets — read before making this repo public

This repo bundles third-party models, textures and sounds (see the credits
in the in-game help menu). Some are CC0/CC BY with attribution, but others
were provided by the project owner from commercial/ripped packs (building
and traffic-car packs, signal kit, road network, El Camino model, some
sounds), and their redistribution rights are **not confirmed**. The owner
should verify licences for those assets — or replace/remove them — before
making the repository public. Contributors must not assume any bundled
asset may be reused or redistributed elsewhere.
