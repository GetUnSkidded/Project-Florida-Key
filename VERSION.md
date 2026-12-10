# Florida Key Game — Version History

## Version 1.3.0 Checkpoint

- **Version:** 1.3.0
- **Date:** 2026-12-09
- **Revisions:** 28–32 (five integrations on top of v1.2.0, culminating in Revision 32)
- **Status:** User-requested checkpoint. The user directed two corrections — the streetlight "radius" ask was about the scene-brightening system, not the ground pool decal (Rev 31's enlarged pools had washed the road solid orange), and the minimap street labels should stand still OpenStreetMap-style — and asked for this state to be checkpointed as v1.3.0 once both were in. This checkpoint pass made **zero gameplay, visual, audio, physics, HUD, or content changes** — documentation/manifest only.
- **Commit:** `5f787ea638cfea8f7d20f66f5c08b15ef85649f7` (branch `main`)
- **Tag:** `v1.3.0` (annotated: "Florida Key Game v1.3.0 — Revision 32, user-requested checkpoint, 2026-12-09"), pointing at the commit above. This manifest entry itself was added in a documentation-only follow-up commit directly on top of the tagged commit (same flow as v1.0, v1.1.0 and v1.2.0), so the tag stays on the exact approved game state; `git diff v1.3.0..HEAD` after this pass touches `VERSION.md` and `ARCHITECTURE.md` only.
- **Modules:** 94 bundle modules.
- **Payload size:** `assets/` = 162,835,023 bytes (~155.3 MiB); shipped bundle `assets/js/main.bundle.js` = 801,319 bytes.

### What changed since v1.2.0

- **Streetlights — orange floor undone, scene radius up (Rev 32):** ground pool decals reverted past Rev 30 to 13 m, opacity 0.18, tight-core falloff (centreline summed alpha under a lamp 0.344 → **0.060**, midway 0.303 → **0.000**), halo 2.8 m / 0.62. The pooled real lights — the system that actually brightens the scene as you approach lamps — got the radius increase instead: decay 0.5, cutoff 200 m, consideration range 160 m, intensity 3.0, desaturated colour 0xffd9b3; single-lamp illuminance 30 m 0.39 → **0.55**, 60 m 0.23 → **0.38**; lamp-row midway sum 2.45, min/max 0.86. Pool stays 4 lights; night eye-adaptation untouched.
- **Minimap labels, OpenStreetMap-style (Rev 32):** the minimap is now **north-up** — the map pans only, the player arrow rotates, N stays fixed — and street labels are laid out **once in world space** (47 labels covering all 24 streets, road-class priority declutter, ≥210 m same-street spacing), so they stand still instead of swimming/reselecting as you drive. Type is smaller (22.8 → **16.9 backing px**), haloed, along-road; views show 3–6 nearby streets by importance, not just the street you're on; the current street is only bold pink at the same size. The lower-right 2-second street announcement is unchanged.
- **Driving feel (Rev 28–31):** traffic lanes narrowed to fit the El Camino (laneWidth 2.8 m, offsets [1.4, 4.2]); handbrake reworked to slide instead of stop (slip-aware decel 2.0 → 0.25 in a drift; 2 s drift speed retention 28% → 56% off-throttle; straight stop and parked hold unchanged); slower boat-like steering; static-friction parked hold to ~28.8°.
- **Performance (Rev 30–31):** the lag-over-time root cause found and fixed — brake/creak/crash audio nodes were stopped but never disconnected, stacking forever (soak: brake graph 125 → 3 nodes); look-direction hitch fixed by removing the double per-frame glare refresh and per-frame lens material churn (instance writes 2,452 → 754/frame).
- **Traffic signals (Rev 29):** protected-left-first phasing — turn heads green alone → yellow → red → only then through/right green; far-right pole head reclassified to the through group (111 turn / 121 through). Twelve signal poles that stood in driving lanes were relocated to corners ≥4.5 m from lane centrelines (Rev 31).
- **Road markings (Rev 31):** the model's baked solid crosswalk slabs hidden and replaced with 129 striped ladder crosswalks (2.4 m band, bars parallel to traffic flow); lane paint extended along all 65 road links (12,414 decals, one merged mesh).
- **Street names (Rev 29–30):** all 65 links named across 24 streets; names drawn on the minimap roads; speedometer removed for sense of speed (handbrake chip kept).
- **Audio (Rev 28–30):** engine 2× louder (0.22 → 0.44) ducking to 2/3 of that with the radio on; radio tuning sound quartered to 0.1625 after overshooting; creaks rebalanced; night tyre smoke dimmed (alpha 0.22, tint halved, day unchanged).

### Test / drive results (tagged build)

- All **56 suite files pass**, including nightGlare 42/42, nightAdaptation 41/41, minimapLabels 1367/1367, minimapNight, streetNameHud 45/45, handbrake 23/23, lookDirectionLag 9/9, signalPolePlacement 7/7, roadMarkings 27/27, trafficPaths 202/202.
- Whole-map drive test: **8/9 routes PASS, no permanent stuck anywhere** (long drive PASS 943 m, tyre gap 0 cm, maxStuck 0.22 s; mid-ramp stop→restart PASS, crest 13.8 m; reverse-to-crest PASS, 13.9 m). The one FAIL is the standing scripted-driver bridge-climb completion criterion (unchanged since Rev 22 — the car itself crests via the mid-ramp and reverse routes).

### SHA-256 hashes (tagged build, `5f787ea`)

```
9ee7fdf4d1b2e272e36b9a3c6dabc012c95b771da6f41fcccd1bbba1f6ff93e5  index.html
792fdaea2fd7bc59705c5403540fdfa0b26f9ba5f25a8b41134217c1e15dc2f6  assets/js/main.bundle.js
6836d861b30463bd21e01f278af60c09e71dfb6f9bdf30a87dc9adaa1d273dd0  assets/css/styles.css
e0ac25e0056df500ffe2ba713dfa4f11d2b452f1d98009aebfe48cef760d653d  assets/three-webgpu.js
```

Hashes were taken immediately before this checkpoint pass and re-verified after it: `index.html` and the shipped bundle are byte-identical before vs after (only this manifest and a one-line entry in `ARCHITECTURE.md` were added).

### Restore

- Git: `git checkout v1.3.0` in this directory restores the complete checkpointed source (see the git tag `v1.3.0`).
- Rebuild the bundle from source if needed: `bun build js/main.js --target browser --format iife --outfile assets/js/main.bundle.js` (see ARCHITECTURE.md).
- Verify a restored build by comparing the SHA-256 hashes above.

---

## Version 1.2.0 Checkpoint

- **Version:** 1.2.0
- **Date:** 2026-12-09
- **Revisions:** 15–27 (thirteen integrations on top of v1.1.0, culminating in Revision 27)
- **Status:** User-approved checkpoint. The user played Revision 27 and confirmed the long-running radio-tuning bug is finally fixed — the tune is clearly audible and the radio stations play loud ("that bug finially fixed that tune i can forsure hear it now aswell as the radio") — and requested this state be saved as v1.2.0. This checkpoint pass made **zero gameplay, visual, audio, physics, HUD, or content changes** — documentation/manifest only.
- **Commit:** `258f10b69cc84f077de0054f6f97c91a04b08329` (branch `main`)
- **Tag:** `v1.2.0` (annotated: "Florida Key Game v1.2.0 — Revisions 15–27, user-approved checkpoint, 2026-12-09"), pointing at the commit above. This manifest entry itself was added in a documentation-only follow-up commit directly on top of the tagged commit (same flow as v1.0 and v1.1.0), so the tag stays on the exact approved game state; `git diff v1.2.0..HEAD` after this pass touches `VERSION.md` and `ARCHITECTURE.md` only.
- **Modules:** 90 bundle modules; 98 source files under `js/`.
- **Payload size:** `assets/` = 162,808,951 bytes (~155.3 MiB); shipped bundle `assets/js/main.bundle.js` = 776,423 bytes.

### What changed since v1.1.0

- **Radio / tune — finally fixed and user-confirmed:** after four rounds of fixes (louder asset → playback hardening → sidechain mix), the decisive Rev 27 change moved the tuning sound off the pre-gesture `HTMLAudioElement` onto the gesture-unlocked WebAudio path — decoded buffer, looped BufferSource, gain 1.6, effective RMS ≈ −7.5 dBFS over an engine sidechain-ducked to ≈ −33 dBFS. Stations up to **0.9** vs engine `outputGain` **0.22** (cruise station ~+5 dB over engine); tuning static loops until a station connects, with the dramatic hold and crossfade-in. The user confirms both the tune and the stations are now clearly audible.
- **Traffic signals (user's California kit):** 39 intersections classified — 17 signalized / 22 stop-controlled — with 232 heads, stop bars and lane arrows as flat deck-hugging paint, step-aware junction patches (pad lift 0.025 m), and pooled spotlights that throw the live phase colour onto the road and car. Turn heads carry stacked red/yellow/green arrow lenses with turn + through green synced (turn yellow drops first); outer supplemental heads are **turn repeaters** changing in the same frame as the arrow head (the Rev 27 resync fix). All **133 poles grounded** on exact surfaces with −0.05 m embed — the worst floater had been +12.36 m in mid-air; 18 relocated to sidewalk corners, 9 grass poles on concrete plinths.
- **Traffic lane-path graph (no AI cars yet):** invisible AAA-style node graph built from the real road geometry — **520 nodes, 260 directed lane edges** (right-hand traffic, 2 lanes/direction), **420 curved Bézier connectors** (left/through/right) at all 39 intersections, 554 conflict points, signal/stop state per connector, A* routing to building access anchors; **F2** toggles the debug lines. This is the graph future AI traffic will drive on.
- **Building blockout:** grey Apple-Maps-style massing per the zoning mockup, refactored in Rev 26 to **778 buildings** with sampled coast margin (0 hanging off the island), 2.5–3.4 m sidewalks, a reserved driveway/access corridor per building, and 33 parking lots + 195 front pads — all collidable, all off-road by construction.
- **Driving feel:** heavy boat car (0–50 mph in 14.3 s, slope-compensated braking, throttle tip-in ramp), GTA V-style endless gearing (asymptotic 54.1 mph top speed), handbrake drift retune, static-friction parked hold (holds sideways/up/down to ~28.8° on asphalt; brake+handbrake is a hold, not reverse), airtime, camera incline tilt, FOV 70 at speed, and a 1.5× faster day cycle (full day 10m40s).
- **Effects:** GTA burnout with tyre smoke + skid trails (smoke cut hard — opacityScale 0.26), horizon depth of field, crash FX (sparks, chase-camera shake, CC0 crash/scrape samples), auto car lights, and night work: truly black sky, warmer/larger lamp glare, street-light pools out to 360 m with 4 pooled real point lights, brighter headlights (115 cd / 74 m), and **directional eye adaptation** (lit road ahead reads ~+13% brighter; looking into a light darkens surroundings ~22%, smooth ~1 s adaptation).
- **Audio (user's own Drive sounds):** 9 suspension creaks (threshold 0.50, no-repeat random), 7 collision sounds + derived scrape loop, the user's RadioTune as the seamless tuning loop, worn brake squeal (CC BY samples), RevForge engine rebalanced down (0.5 → 0.22 across revisions) so radio/tune sit on top.
- **Loading screen:** bar, MB readout, and % now share one honest denominator (156 MB, lazy audio excluded), ending at a true 100% at Ready; the unreferenced legacy `blueprint.png` was deleted.
- El Camino paint set to #7196a5; carousel icon scale tweens on all transitions (reduced-motion gating removed per user direction).

### Test / drive results (tagged build)

- All **50 suite files pass** (49 test suites + combinedBoat check), including trafficPaths 189/189, signalResync, signalGrounding, tunePlayback 23/23, audioBalance, blockout, and nightAdaptation.
- Whole-map drive test: **8/9 routes PASS, no permanent stuck anywhere** (long drive 5,907 m, tyre gap 0 cm, recoveries 0; mid-ramp stop→restart PASS, crest 13.8 m; reverse-to-crest PASS, 13.9 m). The one FAIL is the standing scripted-driver bridge-climb completion criterion (driver loops at the causeway junction; unchanged since Rev 22 — the car itself crests via the mid-ramp and reverse routes).

### SHA-256 hashes (tagged build, `258f10b`)

```
1eb5a5c5b615cba429e946557f4d9273f5061c8f1922bd7c89faf671bca13e1d  index.html
4b10b881953a23a77de0babfa4ec8596319d3dc6d46814d66bbd766d5bea970e  assets/js/main.bundle.js
6d9c484da9b0238a2a0d55d0fe9a810558d3e9c40a8c488c0d8eb591f751eab3  assets/css/styles.css
e0ac25e0056df500ffe2ba713dfa4f11d2b452f1d98009aebfe48cef760d653d  assets/three-webgpu.js
```

Hashes were taken immediately before this checkpoint pass and re-verified after it: `index.html` and the shipped bundle are byte-identical before vs after (only this manifest and a one-line entry in `ARCHITECTURE.md` were added).

### Restore

- Git: `git checkout v1.2.0` in this directory restores the complete checkpointed source (see the git tag `v1.2.0`).
- Rebuild the bundle from source if needed: `bun build js/main.js --target browser --format iife --outfile assets/js/main.bundle.js` (see ARCHITECTURE.md).
- Verify a restored build by comparing the SHA-256 hashes above.

---

## Version 1.1.0 Checkpoint

- **Version:** 1.1.0
- **Date:** 2026-12-08
- **Revisions:** 13 + 14 (Revision 13 — six-task integration, commit `261a83c`; Revision 14 — four-task integration, commit `8a01e91`, plus the chassis tune pass, commit `ddb0d19`)
- **Status:** User-approved checkpoint. The user played Revision 14 and declared it good, requesting it be saved as v1.1.0. This checkpoint pass made **zero gameplay, visual, audio, physics, HUD, or content changes** — documentation/manifest only.
- **Commit:** `ddb0d190452a6e61a4840a89abff648a873cb658` (branch `main`)
- **Tag:** `v1.1.0` (annotated: "Florida Key Game v1.1.0 — Revisions 13+14, user-approved checkpoint, 2026-12-08"), pointing at the commit above. This manifest entry itself was added in a documentation-only follow-up commit directly on top of the tagged commit (same flow as v1.0), so the tag stays on the exact approved game state; `git diff v1.1.0..HEAD` after this pass touches `VERSION.md` and `ARCHITECTURE.md` only.

### What changed since v1.0

- **Radio UI dedupe + sync fixes:** the duplicate front "NOW PLAYING" card deleted — the GTA radio strip is the single radio layer, with genre/bitrate folded in as a sub-line. Runtime station refresh is downgrade-guarded (no more poisoned low-bitrate/broken URLs cached), stale `play()` races fixed so the strip always matches what's playing, dead streams skip within 7 s, and the wheel cycle now includes a blank **Radio Off** slot (`index === -1`; R returns to the last station).
- **Camera:** pitched down further (Rev 13: rest pitch 14.2°), then lowered to **1.55 m** high / 4.5 m behind (Rev 14) so the roof reads as a thin sliver in GTA framing; speed FOV 42° → 56°; subtle peripheral motion blur at speed.
- **Ramp orientation latch fixed:** the support band is now measured against the expected body plane at each wheel instead of the body centre — grades over 21.8° no longer latch the car nose-up across flat tops; it levels to 0.000° over crests.
- **Suspension feel:** visual boat-suspension layer stiffened and damped to ζ ≈ 0.6 (settles in ~0.6 s instead of wallowing) over a **softer physical chassis** (final tune: springK 130, springDamp 21, wheel travel 0.22/0.20 m) — bump-strip pitch jolt 1.8 °/s (was 11.3 °/s stiff), kerb accel spike ~33 m/s² (was 2,304 m/s²).
- **El Camino:** the user's own mesh (their Google Drive GLB, shipped unmodified) is the main car — a costume over the unchanged chassis at the exact 1.39 × 3.45 m footprint; only the bedliner, black trim, and tyres recoloured black; wheels spin and the front wheels steer; the red box car remains as load-failure fallback.
- **Engine sound:** RevForge straight-pipe configuration (no muffler/cat/resonator, 5.7 L cross-plane V8, strong lift-off pops), master gain up with soft-clip limiting — measured +7 to +10 dB louder, radio ducks deeper under throttle.
- **Night light glare:** warm halo billboards + faint ground pools on all **1,226** street lamps, fading in with the same dusk factor as the lamp lenses; off in daytime.
- **Crosswalk collision removed:** crossing paint is excluded from the ground index, so tyres rest on the asphalt beneath — no more bump or step driving over crosswalks (collider count unchanged at 11,993).

### Test / drive results (tagged build)

- All **20 test files pass** (full suite battery green, including ramp orientation, combined boat, chassis stiffness, radio, night glare, and ground raycast suites).
- Whole-map drive test: **no permanent stuck** (worst pause 1.2 s, recovered); worst transient tyre gap **5.4 cm** on the long drive, **1.7 cm** on the bridge climb.

### SHA-256 hashes (tagged build, `ddb0d19`)

```
974bf06e54f615e64ccc917edfb78fa23a2a78f9ef69239fc1c780fb23e70490  index.html
4e3176581e4ee76854db663cceb5afd75183101041ac41dea17c9a11e1b7f14b  assets/js/main.bundle.js
```

Hashes were taken immediately before this checkpoint pass and re-verified after it: `index.html` and the shipped bundle are byte-identical before vs after (only this manifest and a one-line entry in `ARCHITECTURE.md` were added).

### Restore

- Git: `git checkout v1.1.0` in this directory restores the complete checkpointed source (see the git tag `v1.1.0`).
- Rebuild the bundle from source if needed: `bun build js/main.js --target browser --format iife --outfile assets/js/main.bundle.js` (see ARCHITECTURE.md).
- Verify a restored build by comparing the SHA-256 hashes above.

---

## Version 1.0 Checkpoint

- **Version:** 1.0
- **Date:** 2026-12-08
- **Revision:** 12 (Revision 12 — six-task integration)
- **Status:** User-approved "perfect" checkpoint. The user played Revision 12 and declared it perfect, requesting it be saved as Version 1. This file records that exact state so it is identifiable and restorable. This checkpoint pass made **zero gameplay, visual, audio, physics, HUD, or content changes** — documentation/manifest only.
- **Modules:** 39 bundle modules (per ARCHITECTURE.md Revision 12); 47 source files under `js/` at checkpoint (`js/main.js` + `js/core/` 4 + `js/data/` 5 + `js/systems/` 31 + `js/entities/` 1 + `js/ui/` 4 + `js/vendor/` 1).
- **Payload size:** `assets/` = 161,018,359 bytes (153.6 MiB, 52 files); `assets/` + `index.html` = 161,023,348 bytes. Shipped bundle `assets/js/main.bundle.js` = 515,887 bytes.

## Key features at this checkpoint

- Imported Alphaland "City infrastructure base map" road network, scaled ×1.25 and raised +1.6 m, on a procedural Perlin-noise island (green base removed; gradual wet-sand → dry-sand → grass blend; ocean around it).
- Raycast ground contact: per-wheel downward rays against the actual drivable triangles, body pose fitted to the four contact points, per-wheel visual suspension — tyres touch on inclines, declines, crests, and cambers.
- Precise colliders: 11,993 total (concrete deck colliders 26,761 → 0 after the incline-stuck fix; poles block, railings/bridge supports height-banded so under-bridge stays drivable, kerbs mount slowly / deflect at speed).
- Car at 0.75× scale (1.39 × 3.45 m) from a single config constant.
- Poly Haven "Belfast Sunset (Pure Sky)" 4K HDRI sky with fixed orientation (`FIXED_HDRI_ROTATION_Y`) — the sky never spins when shifting into night; PMREM environment lighting.
- GTA 6-style sunset lighting (sun at 7.5° elevation, ~5.8:1 shadow contrast, ACES tone mapping) plus a full time cycle: 24 h in 16 real minutes, starting 18:33 at sunset (T skips an hour, Shift+T pauses); dim blue moonlight and street lights at night.
- ambientCG CC0 PBR textures throughout: Asphalt 033 roads, Concrete 047A pavement, Concrete 034 supports/kerbs, Metal 027 railings/poles, Grass 004 / Ground 101 / Ground 003 terrain — world-space projected UVs at true metres-per-tile.
- Ocean with two scrolling normal layers, fresnel, shallows transparency, shoreline foam band, and time-of-day look (teal noon → pink sunset glint → near-black night).
- GTA-style HUD: heading-up minimap bottom-left, MPH + gear, compass strip top-centre, radio strip, clock top-right, card toasts, controls/credits in the Esc/H help overlay. No giant panels.
- Live car radio via radio-browser.info: 14 verified stations, mouse scroll wheel changes station, R toggles on/off, dead streams auto-skip, favicons or generated disc icons, baked-in fallback lineup.
- RevForge (MIT, Wasabules) physical engine sound — cross-plane V8 preset, driven live by RPM/load/gear/speed/tyre-slip; bundled loading path (worklet → main-thread fallback), no dynamic `import()` of blob URLs.
- Ambient CC0 sounds (Openverse/Freesound): ocean waves, beach wind, seagulls by day, crickets fading in after sunset and out at dawn; N mutes all audio.
- No stars in the sky (starfield deleted entirely).
- Close GTA chase camera: 5.6 m behind, 2.45 m high, 42° FOV at rest; +/− zoom; wheel is radio-only.

## Drive-test results (shipped build, real model colliders + raycast)

- Long network drive: 7,019 m through ~169 intersections — no permanent stuck (worst pause 1.2 s against real poles, recovered by reversing).
- Bridge climb to the 13.9 m crest and across; mid-ramp stop → restart reached the crest; reverse up the ramp clean.
- Under-bridge crossing, grass-slope restart, beach sand, kerb exits slow/fast — all clean.
- Tyres: 0 cm gap sustained on deck over the full 7 km; worst transient 7.8 cm on-road, only when straddling a deck edge.

## SHA-256 hashes (this exact build)

```
a1919aab384bd6412a76c586a07fd4b246bb320c532d2fc960be51c605bdfd39  index.html
ca5eaaab2522f9ae2d0c5f69c88c7e7e45cca9a761cb7d68525119ac7f0f602b  assets/js/main.bundle.js
f7bd6b666937b33153096a60a88b8751f9a0ae12acfcca4710675bbbed9f80bf  assets/css/styles.css
e0ac25e0056df500ffe2ba713dfa4f11d2b452f1d98009aebfe48cef760d653d  assets/three-webgpu.js
```

Hashes were taken immediately before this checkpoint pass and re-verified after it: `index.html` and the shipped bundle are byte-identical before vs after (only this manifest and a one-line entry in `ARCHITECTURE.md` were added).

## Git checkpoint

- **Commit:** `445af7873f392b4e801c8c2e33dd00f4e7a5be33` (branch `main`, 119 files — complete game source, assets, and tests)
- **Tag:** `v1.0` (annotated: "Florida Key Game v1.0 — Revision 12, user-approved perfect checkpoint, 2026-12-08"), pointing at the commit above.
- This hash line itself was added in a follow-up documentation-only commit directly on top of the tagged commit; the tag stays on the exact game-state commit.

## Restore

- Git: `git checkout v1.0` in this directory restores the complete checkpointed source (see the git tag `v1.0`).
- Rebuild the bundle from source if needed: `bun build js/main.js --target browser --format iife --outfile assets/js/main.bundle.js` (see ARCHITECTURE.md).
- Verify a restored build by comparing the SHA-256 hashes above.
