# Florida Key — Traffic Control System (Revision 22 + protected-left-first 80 + pole relocation 92)

Signals, stop signs and lane markings, built to be consumed by
**future working traffic**. This file is the contract: where
everything is, how the controllers behave, and exactly what a
traffic-AI car should query. Placement map:
`screenshots/placement-map.png` in staging 56 (regenerate from
`js/data/trafficData.js` if data changes).

## Counts

- **39 controlled intersections** derived from the imported
  model's 72 LaneMarking intersection pads (merged pairs).
- **17 signalized** (63 approaches), **22 stop-controlled**
  (two-way stop: sign + stop bar on the stem approach only,
  through road flows free).
- Furniture: 58 long mast-arm + 5 short mast-arm (signalized-T
  stems) + 48 supplemental pole-mount assemblies = **232 signal
  heads**, 22 STOP signs, 133 pole colliders (tag `pole`).
- Markings (Rev 31, task 93): 85 stop bars, 266 turn/through
  arrows, 129 painted ladder crosswalks, double-yellow + lane
  dashes + edge lines on approach stubs AND along all 65 link
  centrelines — 12,414 decals in 1 merged mesh. The model's
  baked Crossing slabs (260 solid 2.5×7.5 m quads) are hidden
  (`partMaterials` `hidden: true`); painted crosswalks are
  2.4 m striped ladder bands centred 14.8 m out, bars parallel
  to traffic flow, on every approach leg (63 signal + 66 stop).
- 3 pad sites are bends/road-end (no control): (422,-714),
  (-107,409), (66,548).

## How intersections were classified (vision + geometry)

Approach headings were derived programmatically from road
occupancy in an annulus around each pad centre, then checked
against top-down renders of the real geometry. Classification:
every 4-way junction signalized; plus 5 major Ts on the
diagonal/arterial/bridge routes (T15, T17, T18, T20, T26);
remaining Ts are minor → stop. One hand override: T31's north
leg is the ascending bridge ramp (deck rises +2..+12 m across
the sampling ring, so the height filter rejected it) — added
manually as a 4th approach, signalized. Elevated junctions:
T22 (y 7.0, bridge crossing), T24 (y 8.4), T25 (y 13.8, bridge
crest junction) — signals sit on the deck there.

## Signal model (kit) + scale

User-provided kit `xbox-360-era-traffic-lights-california`
(Drive folder 1PXTFRB…): one GLB, 452 nodes, 18 assemblies —
long/short California mast arms (2 arm heads + pole head + ped
head + street-name sign + luminaire arm), pole-mount heads,
loose heads, ped signals. **No stop-sign model** — STOP signs
are procedural (octagon + canvas texture). Extracted
assemblies ship as `assets/traffic/signal-kit.glb` (2.14 MB,
single file under the host cap; steel + housing-atlas textures
embedded; baked emission planes dropped — runtime lens discs
replace them). Kit scale **0.85** vs the 1.39×3.45 m car and
19 m asphalt: head 0.99 m tall, lens Ø0.23 m, arm-head bottom
≈5.3 m, pole ≈8.3 m, arm reach ≈9.1 m. Head centres in
kit-local space are in `trafficFurniture.js` KIT_HEADS.

Placement (US/California style): mast pole far-right corner
(16.5 m past centre, 11.5 m right of centreline), arm over the
entry lanes; supplemental pole-mount far-left at 4-ways;
short mast on signalized-T stems. STOP sign near-side right at
the stop line (17.5 m out, 10.8 m right), 0.78 m octagon at
2.15 m. Lane model: **2 lanes/direction × 4.35 m** centred in
the 0..8.7 m carriageway on ~19 m asphalt (offsets 2.175 /
6.525 m; Rev34 task 102 — supersedes the Rev28 2.8 m lanes
that hugged the divider); stop bar 0.45 m deep across the
entry half at 17.5 m, before the painted crosswalk band
(13.6–16.0 m, centred 14.8 m).

## Controller behaviour

Each signalized junction: independent two-group controller.
Group 0 = through-road pair, group 1 = cross/stem. **Within
each group the PROTECTED LEFT goes FIRST, alone** (staging 80,
user screenshot: red-circled turn heads green while
blue-circled through/right heads stay red), then
through/right. No synced turn+through green (Rev 26/27
model rejected):

```
g0 turn green (through red) -> turn yellow 2.5 s ->
turn all-red 1.0 s -> g0 through/right green (turn red) ->
yellow 3.5 s -> all-red 1.5 s ->
g1 turn green (through red) -> turn yellow 2.5 s ->
turn all-red 1.0 s -> g1 through/right green (turn red) ->
yellow 3.5 s -> all-red 1.5 s
```

- Both opposing approaches of the group run together; only
  the cross group is red. This IS a protected left —
  opposing through is held red during the turn stage, so
  left-turners do not yield. At signalized Ts one opposing
  left is geometrically absent (no arm to turn into); the
  stage still runs and serves the existing left — movement
  states are signal permissions, route existence comes from
  the registry approaches.
- Protected turn green per group = 22% of that group's
  Rev 22 green, clamped g0 6–9 s / g1 5–8 s (actual
  g0 7–9 s / g1 5–8 s), rounded to 0.5 s, at the head of
  the group's green. Turn yellow 2.5 s + turn all-red
  1.0 s clearance, then through green for the remainder of
  the group's Rev 22 green (actual g0 20.2–34.9 s /
  g1 9.5–25.6 s; table below). Cycle length (62–90 s) and
  offset are unchanged and the network stays **not
  synchronized**, never all-green. A group with no turn
  lane on any approach would skip its turn stage (none
  currently: every signalized approach has the painted
  inner left-turn lane).
- **No two movements are ever green/yellow together** —
  cross-group or same-group left vs through (movement-level
  test sweep). Left green/yellow only while through is red;
  left red for the whole through stage.
- Display (65, resync 73, reclass 80): one **primary** head
  per approach carries **three stacked arrow lenses — red
  arrow TOP, yellow MIDDLE, green BOTTOM** (same spacing as
  round heads; only the active section lit, others dim).
  Head classes match the screenshot circles: **RED-circled
  = TURN** (far-left poleMount supplemental, round lenses
  driven by `movements.left`, + leftmost overhead primary
  arrow); **BLUE-circled = THROUGH/right** (overhead arm
  head over the through lane + far-right mast pole head,
  round lenses driven by `movements.through`). The
  far-right pole head was previously a turn repeater
  (yellow in the shot while through was green) — fixed in
  80. Mapping: mastLong inner arm head (over the left-turn
  lane, lateral +2.45 m) = primary arrow, outer arm head =
  through, mast pole head (far right) = through; mastShort
  arm head is over the through lane so its pole head =
  primary arrow (T-stem exception: no far-left poleMount
  at 3-ways, its only supplemental carries the arrow);
  far-left poleMount supplemental = turn repeater. 63
  primary arrow heads (189 arrow lenses), **111 turn-class
  heads, 121 through heads** (was 169/63). Per approach:
  4-way 2 turn + 2 through, T mastLong 1 + 2, T stem
  1 + 1. **Turn stage: green arrow + far-left repeater,
  blue heads red.** Turn yellow: yellow arrow + repeater,
  blue still red; turn all-red: all red 1.0 s. Through
  stage: red arrow + repeater red, blue heads green, then
  through yellow with turn class still red. All-red: all
  red. No head lags a stage: every turn-class head shows
  `movements.left` and every through head
  `movements.through` at every instant (sweep-tested over
  all 232 heads). Glare colour and `signalLights` emission
  follow each head's displayed movement, aimed at lane
  centres. `getState().phase` is the through/right display
  phase (red during the turn stage); **future AI must obey
  `movements`**.
- Right turns follow through (`movements.right` = through
  phase: red during turn stage, green in through stage,
  then yellow).
- Ped heads present but not driven (future: ped phase
  parallel to group through green). Glare: additive halo per
  lit lens, directional — day 1.5 m/0.30, night 1.3 m/0.42,
  cone full <=38 deg fading to zero at 75 deg (visible at a
  slight/moderate angle incl. turn heads across the junction,
  nothing from side/behind), far fade 140->320 m. Halos sit
  **0.35 m in front of the housing** along the facing normal
  at the lit lens height, so they never clash with it.
- **Light emission** (`signalLights.js`): lit signals throw
  real light onto the ground and cars. A fixed pool of 6
  SpotLights (no shadows) is assigned to the nearest signal
  approaches to the camera (one per approach, not per head;
  90 m range, incumbent hysteresis, fade in/out on
  reassignment so pools never pop). Each spot sits at the
  approach's mast-arm head and aims back toward the entry
  lane centre at the stop line; clusters are per movement
  (turn emits `movements.left` colour, through emits
  `movements.through` — never both green) with a
  ~0.15 s colour crossfade. Intensity
  5 by day (subtle) -> 55 at night (headlight order),
  phase-scaled yellow x1.15 / green x0.9, driven by the
  street-light factor. Approaches beyond the pool/range get
  glare + lens only. Live instance: `window.__signalLights`.

## OUTPUT API — what future traffic consumes

`js/systems/trafficSignals.js`, pure logic, no THREE.
Wired in main via `trafficWiring.js`; live instance at
`window.__traffic`.

```js
const ts = createTrafficSignals();
ts.update(dt);                    // advance all clocks
ts.getState('T7', 0)              // id + approach index
// -> { phase:'green'|'yellow'|'red'|'stop'|'free', // THROUGH display
//       timeRemaining,   // s until display leaves phase
//       group, control:'signal'|'stop', stopSign,
//       turnLane,        // approach has a left-turn lane
//       turnPhase,       // own group in turn stage now
//       stage:{group,movement:'turn'|'through'|null,phase,
//              throughPhase,  // legacy, always null
//              timeRemaining},   // stage running junction-wide
//       movements:{      // OBEY THESE, not display phase
//         left:   {phase, timeRemaining},  // protected first: green->yellow->red
//         through:{phase, timeRemaining},  // red in turn stage, then green
//         right:  {phase, timeRemaining} } } // follows through
ts.getState('T7', 0, 'left')      // phase/timeRemaining = left's
ts.getStateAt(x, z, headingRad)   // nearest approach a car is on
// -> { id, approach, distance, state } | null
ts.registry()  // [{id,x,z,y,control,cycle,offset,
//   timing:{turnGreen:[g0,g1], throughGreen:[g0,g1],
//           turnYellow, turnAllRed:1.0, yellow, allRed},
//   approaches:[{bearingDeg, group, stopSign, turnLane,
//     travelHeading, entry:{x,z},      // 30 m out, entry lanes
//     stopLine:{x,z},                  // queue head point
//     laneCentres:[{x,z},{x,z}] }]}]   // inner=left, outer=thr
ts.counts()
```

Movement `timeRemaining`: seconds until that movement leaves
its current phase; when red, until its next green. Also
exported for tooling/tests: `buildTimeline(inter)` (ordered
cycle segments), `stageAt(inter, t)`,
`movementPhaseAt(inter, group, 'left'|'through'|'right', t)`,
`groupPhaseAt(inter, group, t)` (display phase, Rev 22
shape), `TRAFFIC_TIMING`.

Future traffic recipe: route cars approach-to-approach using
`entry`/`laneCentres` as lane anchors (inner lane centre =
left-turn queue, outer = through/right); at `stopLine`, obey
the movement you intend: left-turners go on `movements.left`
green (protected — opposing through held red),
through/right on `movements.through` green. Yellow = stop
unless too close
(timeRemaining helps). `getStateAt` is the per-car query
(position + heading); its `state.movements` carries the same
movement states. Stop-controlled: stem cars yield to through
traffic (no controller state — gap acceptance is the AI's
job); movements there report `stop`/`free`.

## Placement table

Bearing = direction from centre toward the approach
(0°=+z south, 90°=+x east). g0/g1 = phase group.
Timing = protected turn green + through green per group
(turn yellow 2.5 + turn all-red 1.0 between them; through
yellow 3.5 + all-red 1.5 after each group; all included in
cycle). Cycle/offset unchanged from Rev 22.

| ID | x, z | deckY | control | cycle | offset | turn+through g0 / g1 | approaches |
|---|---|---|---|---|---|---|---|
| T1 | 327, -711 | 1.6 | stop (2-way) | — | — | — | S 357° g1 STOP; W 93° g0; E 267° g0 |
| T2 | -8, -622 | 1.6 | stop (2-way) | — | — | — | S 0° g0; N 163° g0; E 261° g1 STOP |
| T3 | 243, -620 | 1.6 | stop (2-way) | — | — | — | S 356° g1 STOP; W 90° g0; E 264° g0 |
| T4 | 320, -618 | 1.6 | stop (2-way) | — | — | — | S 9° g0; N 175° g0; E 268° g1 STOP |
| T5 | -249, -592 | 1.6 | stop (2-way) | — | — | — | S 13° g0; N 180° g0; E 273° g1 STOP |
| T6 | 54, -523 | 1.6 | stop (2-way) | — | — | — | S 354° g0; W 79° g1 STOP; N 170° g0 |
| T7 | 233, -522 | 1.6 | SIGNAL | 82s | 0s | turn 9+thr 32.9 / turn 6+thr 17.1 | S 360° g0; W 84° g1; N 173° g0; E 280° g1 |
| T8 | 331, -516 | 1.6 | stop (2-way) | — | — | — | S 2° g0; N 175° g0; E 269° g1 STOP |
| T9 | -219, -447 | 1.6 | stop (2-way) | — | — | — | S 8° g0; W 93° g1 STOP; N 190° g0 |
| T10 | -44, -423 | 1.6 | stop (2-way) | — | — | — | S 10° g0; N 165° g0; E 264° g1 STOP |
| T11 | -217, -401 | 1.6 | stop (2-way) | — | — | — | S 12° g0; N 182° g0; E 275° g1 STOP |
| T12 | 324, -344 | 1.6 | stop (2-way) | — | — | — | S 3° g0; N 176° g0; E 270° g1 STOP |
| T13 | 221, -343 | 1.6 | SIGNAL | 75s | 39s | turn 8+thr 24.9 / turn 6.5+thr 18.6 | S 3° g0; W 90° g1; N 180° g0; E 261° g1 |
| T14 | -320, -325 | 1.6 | stop (2-way) | — | — | — | S 357° g0; NW 150° g0; E 249° g1 STOP |
| T15 | -196, -284 | 1.6 | SIGNAL | 63s | 55s | turn 7.5+thr 24 / turn 5+thr 9.5 | S 4° g1; SW 53° g0; NE 212° g0 |
| T16 | 95, -226 | 1.6 | stop (2-way) | — | — | — | S 12° g1 STOP; W 91° g0; E 266° g0 |
| T17 | 301, -184 | 1.6 | SIGNAL | 71s | 41s | turn 8.5+thr 25.8 / turn 5+thr 14.7 | S 16° g0; N 166° g0; E 289° g1 |
| T18 | -35, -142 | 1.6 | SIGNAL | 89s | 42s | turn 9+thr 29.4 / turn 8+thr 25.6 | S 356° g1; W 70° g0; NE 225° g0 |
| T19 | 158, -135 | 1.6 | SIGNAL | 83s | 37s | turn 8.5+thr 27.4 / turn 7.5+thr 22.6 | S 20° g0; W 110° g1; N 201° g0; E 288° g1 |
| T20 | 52, -100 | 1.6 | SIGNAL | 75s | 74s | turn 7.5+thr 23.5 / turn 6.5+thr 20.5 | S 7° g1; W 106° g0; NE 243° g0 |
| T21 | -143, 69 | 1.6 | SIGNAL | 85s | 43s | turn 9+thr 29.5 / turn 7.5+thr 22 | S 13° g1; W 100° g0; N 192° g1; E 280° g0 |
| T22 | -62, 70 | 7.0 | SIGNAL | 79s | 46s | turn 9+thr 32.4 / turn 5.5+thr 15.1 | SW 63° g1; N 159° g0; E 255° g1; S 338° g0 |
| T23 | 328, 80 | 1.6 | stop (2-way) | — | — | — | S 13° g0; N 182° g0; E 276° g1 STOP |
| T24 | 176, 105 | 8.4 | SIGNAL | 84s | 25s | turn 9+thr 34.9 / turn 6+thr 17.1 | S 13° g1; W 101° g0; N 192° g1; E 281° g0 |
| T25 | 45, 110 | 13.8 | SIGNAL | 75s | 33s | turn 9+thr 28.5 / turn 5.5+thr 15 | S 13° g1; W 84° g0; N 167° g1; E 259° g0 |
| T26 | -253, 126 | 1.6 | SIGNAL | 68s | 44s | turn 8+thr 24.5 / turn 5+thr 13.5 | NW 135° g0; NE 210° g1; SE 337° g0 |
| T27 | -105, 286 | 1.6 | stop (2-way) | — | — | — | S 4° g0; W 89° g1 STOP; N 191° g0 |
| T28 | -44, 287 | 1.6 | stop (2-way) | — | — | — | W 82° g0; N 178° g1 STOP; E 268° g0 |
| T29 | 348, 288 | 1.6 | stop (2-way) | — | — | — | S 8° g0; N 182° g0; E 271° g1 STOP |
| T30 | 194, 292 | 1.6 | SIGNAL | 63s | 0s | turn 7+thr 20.2 / turn 5+thr 13.8 | S 6° g1; W 96° g0; N 176° g1; E 266° g0 |
| T31 | 41, 294 | 1.6 | SIGNAL | 77s | 38s | turn 8.5+thr 25.5 / turn 6.5+thr 19.5 | S 7° g1; W 89° g0; E 270° g0; N 182° g1 |
| T32 | -69, 414 | 1.6 | stop (2-way) | — | — | — | S 4° g1 STOP; W 88° g0; E 262° g0 |
| T33 | 47, 418 | 1.6 | SIGNAL | 62s | 51s | turn 7+thr 21.2 / turn 5+thr 11.8 | S 7° g1; W 86° g0; N 181° g1; E 270° g0 |
| T34 | 182, 422 | 1.6 | SIGNAL | 71s | 33s | turn 7+thr 21.2 / turn 6.5+thr 19.3 | S 5° g1; W 89° g0; N 175° g1; E 271° g0 |
| T35 | 340, 426 | 1.6 | stop (2-way) | — | — | — | S 1° g0; N 174° g0; E 263° g1 STOP |
| T36 | 178, 549 | 1.6 | SIGNAL | 63s | 56s | turn 7+thr 22.4 / turn 5+thr 11.6 | S 6° g1; W 87° g0; N 178° g1; E 271° g0 |
| T37 | 319, 554 | 1.6 | stop (2-way) | — | — | — | S 8° g0; N 168° g0; E 264° g1 STOP |
| T38 | -99, 658 | 1.6 | stop (2-way) | — | — | — | W 85° g0; N 174° g1 STOP; E 265° g0 |
| T39 | 172, 677 | 1.6 | stop (2-way) | — | — | — | W 74° g0; N 176° g1 STOP; E 266° g0 |

## Files

| File | Purpose |
|---|---|
| `js/data/trafficData.js` | placement registry data + geometry constants |
| `js/systems/trafficSignals.js` | controllers + output API (pure) |
| `js/systems/trafficFurniture.js` | instanced kit/signs/lenses/glare + colliders |
| `js/systems/signalLights.js` | pooled spotlights: signals emit onto ground/car |
| `js/systems/turnDisplay.js` | turn/through head mapping + stacked arrow order/texture |
| `js/systems/laneMarkings.js` | merged paint mesh (deck-following) |
| `js/systems/trafficWiring.js` | main.js glue (300-line rule) |
| `assets/traffic/signal-kit.glb` | extracted kit assemblies (2.14 MB) |
| `tests/trafficSignals.test.mjs` | conflict/offset/registry/API tests |

## Known limits

- Approach stubs are straight: on strongly curved approaches
  paint segments that leave the asphalt are skipped (795
  segments), so some dashes/arrows end early.
- Pedestrian heads not driven; no flashing/night mode;
  signals don't react to the player (fixed-time).
- Arrow lenses are procedural overlays stacked at the turn
  head's three lens positions (kit has no arrow section);
  round lenses on turn heads stay dark.
- Synced turn stage runs at every signalized junction/group (all
  approaches have painted left lanes), including Ts where one
  opposing left has no arm to turn into.
- Pole base height samples the baked deck grid; on sidewalk
  corners it falls back to junction deck height.
- In-game look/feel unverified headlessly (154 MB page);
  geometry verified by renders from real model data.

## Lane-path graph (Rev 27, task 72) — invisible traffic nodes

AAA-style traffic line nodes: directed lane paths along every road +
curved connectors through every junction. Invisible in normal play;
**F2** toggles the debug lines (cyan/blue lanes, green=left,
yellow=through, red=right, magenta=U-turn, green stop nodes).
Live graph at `window.__trafficPaths`, debug at `window.__trafficDebug`.

### Topology (derived from the model, not hand-drawn)

Severing the 1 m asphalt deck grid with r=24 m discs at the 39
junction centres splits the asphalt into one component per road
link: **63 approach pairs + short T9–T11 + T1 east terminus = 65
links covering all 129 approaches exactly once**. Centrelines are
centre-preferring A* traces on the deck grid, perpendicular-span
recentered, simplified to 318 points in `js/data/trafficPathData.js`
(generator: staging `tools/gen-traffic-paths.py`). Everything else
is built at runtime by `js/systems/trafficPaths.js` (pure, no THREE)
from those centrelines + this registry; deck height sampled via
`deckAt` (bridge links follow the elevated deck).

### Counts

| Thing | Count |
|---|---|
| Links (road segments) | 65 |
| Nodes (entry stop + exit, 2 lanes × 129 approaches + terminus) | 520 |
| Directed lane edges (65 × 2 directions × 2 lanes) | 260 |
| Junction connectors (cubic Bezier) | 420 (97 left / 224 through / 97 right / 2 terminus U-turn) |
| Connector conflict points | 556 (Rev34 wider lanes; was 545) |

### Lane model

Right-hand traffic, **2 lanes/direction everywhere** (Rev34
task 102): **4.35 m lanes centred in each direction's
carriageway** (painted centreline..edge-line 0..8.7 m) — lane 0
= inner (**2.175 m** offset, left + through), lane 1 = outer
(**6.525 m**, through + right). This supersedes the Rev28/task-76
2.8 m lanes (1.4 / 4.2 m) that parked both lanes against the
double-yellow and left a 3.6 m empty band outside them: the
widest NPC (1.745 m) had only 0.20 m from body to yellow paint
while pursuit wander measures p99 0.41 m, so wide cars rode the
divider. At 4.35 m: widest-NPC body-to-yellow **0.97 m**,
balanced **1.30 m** to centreline and to edge line, side-by-side
/ opposing body gap **2.61 m**, 2.10 m from outer body edge to
the 9.5 m asphalt edge; painted arrows, lane dashes, stop bars
and registry `laneCentres` all derive from the same
`TRAFFIC_GEOMETRY.laneWidth`, so paint and node lines agree.
Swept widest-NPC footprint 100% on asphalt (lanes + all
connector movements); connector conflict points 545 → 556 at
the wider spacing. Guarded by `tests/laneCentering.test.mjs`.
Exports: `TRAFFIC_CAR`, `LANE_WIDTH`, `LANE_OFFSETS`, `LANE_FIT`
(clearances) from `trafficPaths.js`. Lane edges run exit node → stop
node (both 17.5 m from junction centres, matching stop bars),
following road curvature, densified ~6 m. Speed limit by class:
bridge 45 mph, arterial (signal↔signal or >220 m) 35, local 25;
connector speeds left 12 / right 10 / through 20 mph.

### Connectors + control mapping

Each entry lane connects by cubic Bezier (tangents along travel at
both ends) to its legal exit lanes: inner→left/through (receiving
inner), outer→through/right (receiving outer). **No U-turns at
junctions**; the only U-turns are at the T1 east terminus (also the
despawn point). Every connector carries `inter`, `approach`,
`movement`, `control` and `conflicts[]` (crossing points with other
connectors in the same junction, for gap/yield logic).
`paths.connectorState(connector, signals)` returns the movement-
level `getState` for that connector — AI obeys that, including
protected-left-first phases (left green alone, then
through/right alone) and stop-sign stems (`phase:'stop'`).

### Graph API (`createTrafficPaths({deckAt})`)

```js
paths.counts()                 // {links,nodes,laneEdges,connectors,conflicts}
paths.nodes                    // Map id -> {id,kind:'stop'|'exit',x,y,z,inter,approach,lane,link}
paths.laneEdges / .connectors  // {id,from,to,points[{x,y,z}],length,speedMph,speedLimit,...}
paths.links                    // {id,a,b,centreline,length,speedMph,roadClass,lanesPerDirection}
paths.nextEdges(nodeId)        // outgoing lane edges/connectors
paths.connectorsFrom(stopId)   // legal movements from a stop node
paths.route(fromNode, toNode)  // A* (time cost) -> {edges,length,time} | null
paths.routePoints(a, b)        // world points / building access {entryX,entryZ}
paths.nearestNode(x, z, kind)  // snap to graph
paths.connectorState(c, signals)
```

Node ids: `T7.0.entry0` (stop line, approach 0, inner lane),
`T7.0.exit1`, `TERM.entry0`. Route edges chain lane→connector→lane;
an AI car follows `edge.points`, at a stop node picks a connector,
waits for `connectorState` green (or gap at stop signs), then
follows the connector into the next lane edge. Building trips:
`routePoints(buildingA.access, buildingB.access)`.

### Validation (tests/trafficPaths.test.mjs, 202 checks)

65 links / 129 approaches each with entry+exit nodes; deterministic
rebuild; all lanes right-hand (no wrong-way); lane discipline
(left inner only, right outer only, no junction U-turns); lane and
connector points **100% on asphalt** sampled on the baked deck
grid, and the **swept El Camino footprint** (4 corners + side
midpoints oriented to path tangent, every lane pose and every
left/through/right/U-turn connector pose) **100% on asphalt**;
lane-fit clearances and registry-`laneCentres`/node-offset
agreement asserted; BFS from one exit reaches every stop node; A* spawn→north,
cross-island and access-anchor routes chain correctly; every
connector maps to a control state. Debug render evidence in
staging `screenshots/` (island + junction zoom).

### Signal pole grounding (Rev 27, task 75; relocation 92)

Pole XZ = corner formula + `js/data/signalGrounding.js` dx/dz; baseY
from the same generated table (exact raycast/terrain surface, 0.05 m
embed) — replacing coarse `deckAt` bases that floated bridge-corner
poles up to 12.4 m. Surfaces: 22 pavement/sidewalk, 101 pad/deck
corner, 10 grass verge with concrete footing plinths, 0 floating
over air. Colliders follow the grounded XZ/Y.

**Pole-in-street fix (92):** auditing all 133 poles against the
lane-path graph found 12 poles standing in driving lanes at skewed
junctions (far-corner formula lands inside the adjacent leg; worst
T17:0 mast 0.04 m from a lane centreline, T15:1 0.12 m). Those 12
(T7:1 poleMount, T7:3, T15:1, T15:2, T17:0, T18:1, T20:1, T25:0,
T25:2 poleMount, T26:1 mastShort, T26:2, T30:0) moved to
corners/verges >= 4.5 m from every lane/connector centreline
(network min now 3.25 m, an untouched corner pole). Seven masts
that moved outward carry `armScale` (grounding row[4], local-X
stretch 1.20-1.45, applied in `trafficFurniture.js` to both the
instanced kit and head positions) so heads stay over the entry
lanes; classification unchanged (111 turn / 121 through). T15:2's
far-right quadrant is the south leg itself, so it sits on the
grass verge east of that leg with a plinth. Guarded by
`tests/signalPolePlacement.test.mjs`; regenerate via staging 92
`tools/relocate-signal-poles.mjs`.
