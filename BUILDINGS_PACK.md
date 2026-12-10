# Florida Key — Building Pack Shopping List & Technical Spec

Investigation only (staging 88, Revision 30 round). No game code
was changed. Purpose: tell the user exactly what building meshes
to get in a pack, in what quantity/variety, and what technical
properties the pack must have to drop into this game.

**How the numbers were obtained:** ran the shipped
`generateBlockout()` (seed 20261208, real terrain/road deps, same
as `tests/blockout.test.mjs`) in Node and tabulated the resulting
registry — 778 placements in ~2.0 s, counts identical to
`BUILDINGS.md`. All counts/footprints/heights below are measured
from that output, not estimated. Pack-variant counts, poly/texture
budgets and file-size targets are engineering recommendations
derived from those measurements (labelled as such).

Scale reference throughout: **1 unit = 1 m**, car 1.39 × 3.45 m
(~1.07 m tall), 1 storey ≈ 3 m.

---

## 1. Inventory — what is actually placed today

778 placements = **745 buildings** (all with box colliders) +
**33 parking lots** (flat slabs, no collider, no mesh needed —
sitework already renders them with stall lines). Total building
footprint 0.114 km² (0.124 km² including parking lots).

### 1.1 By zone

| Zone | Placements | Buildings | Median footprint (buildings) | Median height | Height IQR |
|---|---:|---:|---|---:|---|
| R-2 North Key Estates | 198 (25%) | 198 | 11.3 × 11.4 m | 6.5 m | 5.5–7.6 |
| R-1 Coral Gardens | 156 (20%) | 156 | 9.4 × 10.3 m | 5.2 m | 4.5–6.3 |
| C-1 Downtown | 120 (15%) | 116 | 10.0 × 14.7 m | 10.3 m | 8.5–12.5 |
| M-1 Marina | 100 (13%) | 96 | 10.7 × 6.5 m | 3.7 m | 3.4–6.3 |
| R-B Beachfront | 75 (10%) | 66 | 14.1 × 13.3 m | 7.0 m | 5.8–15.5 |
| MU Overseas corridor | 46 (6%) | 42 | 14.5 × 12.6 m | 6.5 m | 5.5–8.1 |
| CV Civic | 46 (6%) | 43 | 16.2 × 15.2 m | 9.1 m | 8.2–9.9 |
| I-1 Industrial | 37 (5%) | 28 | 17.0 × 14.2 m | 7.8 m | 6.4–9.9 |
| P-1 Conservation | 0 | 0 | — | — | no-build, verified |

Residential (R-1 + R-2) is **354 placements, 45% of the town**.
That single fact drives the shopping list: house variety matters
more than everything else combined. Downtown + marina are the
next biggest visual surfaces. Industrial/civic/corridor are small
counts but large footprints (median 180–240 m² vs ~100–127 m²
for houses), so each one is individually conspicuous.

### 1.2 By type (all 33 types, grouped for shopping)

| Group | Count | Share | Median w × d | Median h | Width range | Height range |
|---|---:|---:|---|---:|---|---|
| House + cottage | 225 | 29% | 9.3 × 10.5 | 5.2 | 5.2–13.0 | 3.6–7.0 |
| Shopfront/café/retail/corner-store | 103 | 13% | 9.6 × 13.6 | 8.7 | 5.2–17.1 | 5.0–13.8 |
| Duplex | 87 | 11% | 11.9 × 10.9 | 7.2 | 7.7–15.8 | 6.1–8.3 |
| Trailer (marina) | 62 | 8% | 9.6 × 5.9 | 3.5 | 5.8–11.9 | 3.0–3.9 |
| Apartments + apartment-court | 56 | 7% | 16.2 × 14.3 | 9.5 | 8.1–23.8 | 7.0–14.0 |
| Civic + school + clinic | 42 | 5% | 16.2 × 15.2 | 9.3 | 9.4–27.6 | 7.2–12.2 |
| Beach bar | 34 | 4% | 11.2 × 10.7 | 5.9 | 7.2–14.8 | 4.5–7.0 |
| Marina sheds/boat-storage/fish-market/office | 34 | 4% | 15.4 × 13.6 | 6.8 | 9.9–21.2 | 5.1–10.0 |
| Hotel + condo | 32 | 4% | 21.0 × 17.2 | 16.0 | 11.1–38.0 | 11.7–20.0 |
| Industrial (warehouse/workshop/utility/storage) | 28 | 4% | 17.3 × 14.4 | 7.5 | 9.2–23.3 | 5.2–10.6 |
| Office | 13 | 2% | 12.3 × 16.9 | 11.4 | 8.8–16.8 | 9.5–13.9 |
| Motel | 11 | 1% | 18.5 × 12.4 | 7.3 | 13.2–23.2 | 6.2–8.8 |
| Diner | 8 | 1% | 10.4 × 10.7 | 5.5 | 8.9–12.9 | 4.7–5.8 |
| Market | 5 | <1% | 17.9 × 16.6 | 7.6 | 15.6–22.3 | 7.1–8.8 |
| Landmarks (town hall, fire station, water tower, 2× gas station) | 5 | <1% | — | — | 10–24 | 5–24 |
| Parking lots | 33 | 4% | 17.7 × 15.6 | slab | — | — |

Raw type counts for reference: house 192, duplex 87, trailer 62,
shopfront 56, beach-bar 34, cottage 33, apartment-court 32,
civic 27, apartments 24, cafe-bar 24, hotel 17, marina-shed 15,
condo 15, office 13, retail 13, motel 11, warehouse 11, school
11, corner-store 10, fish-market 9, boat-storage 9, workshop 9,
diner 8, utility 7, market 5, clinic 4, gas-station 2, town-hall
1, fire-station 1, water-tower 1, marina-office 1, storage 1.

Surprises worth knowing before shopping:

- **Trailers are the #3 type in town (62)** — all in M-1. The
  marina currently reads as a trailer park with sheds. A pack
  with good mobile-home/trailer variants (or a decision to
  re-weight M-1 toward sheds/fish houses) matters more than
  industrial variety.
- **Beach bars (34) outnumber hotels+condos (32)** in R-B,
  despite lower placement weight — small footprints pack in
  where big slabs get rejected. R-B is half low tiki-bar
  frontage, half tall slabs; it needs both mesh families.
- **11 schools and 27 generic "civic"** is far more civic
  massing than a town this size needs. In mesh terms: don't buy
  11 schools — buy 1 school, 1 clinic, 1 fire, 1 police, 1
  library/church and let the generic civic slots take those
  identities (see §2.3). Church and police have **zero**
  placements today; they would be re-skins of civic slots, not
  new plots.
- Height profile (745 buildings): <4 m: 72 · 4–6 m: 215 ·
  6–9 m: 288 · 9–12 m: 103 · 12–16 m: 51 · 16 m+: 16. This is a
  **1–3 storey town**; only the beachfront slabs (and the 24 m
  water tower) break 12 m. No skyscraper/tower pack needed —
  "tall buildings" here means 4–6 storey hotel/condo slabs.
- Footprint area: <100 m²: 220 · 100–200: 372 · 200–350: 126 ·
  350–550: 22 · 550+: 5. Median aspect ratio w/d = 1.0
  (IQR 0.8–1.2) — mostly near-square lots, **not** long thin
  terraces. Packs built around narrow row-house modules
  (5 × 15 m) will fit badly; packs of detached square-ish
  buildings fit well.
- Roofs: 380 pitched (49%), 395 flat (51%, incl. parking),
  2 canopy, 1 tower. Pitched ≈ residential + marina sheds;
  flat ≈ downtown/commercial/hotels.
- 92.5% of buildings sit at cardinal angles (grid zones snap);
  the rest at 15° steps. Fronts face the street
  (`angle` = facing heading, forward = (sin, cos)).

### 1.3 Lot / access constraints a mesh must respect

From `blockoutData.js` + `blockoutAccess.js` (these are already
machine-checked for the grey boxes; a replacement mesh inherits
them only if it stays inside the same footprint):

- **Footprint is the contract.** Each placement is an oriented
  rectangle `w × d` (w = street frontage) with a reserved
  access corridor no other building may block: 416 side
  driveways (3.2 m wide, in the 3.2 m lot gap beside houses),
  213 commercial parking aprons, 116 downtown shared-lot
  entries, 33 parking-lot entries. **Anything on the mesh that
  sticks out sideways** (porch wrap, garage, fence, AC unit,
  stairs) **eats the driveway** on residential lots. Overhang
  budget: eaves/awnings ≤ ~0.5 m, nothing at ground level
  outside the rectangle.
- Front setbacks already rendered as sitework: downtown street
  wall behind a 3.4 m sidewalk; commercial/hotel/civic/marina/
  industrial front parking pads (195) + aprons between sidewalk
  and façade; houses behind a 7.5 m front (sidewalk + yard).
  Meshes should **not** include their own sidewalk, driveway,
  parking pad, lawn plane or road — sitework slabs (1,483 of
  them) already draw those and have no colliders.
- Coast rule: footprint + 3 m margin sampled, terrain ≥0.65 m
  (R-B 0.8 m), 0 hanging buildings. A mesh that exactly fills
  its rectangle inherits this; a mesh with a big deck/terrace
  extension does not.
- Ground slope: terrain height range across the footprint is
  median 0.5 m, p75 0.9 m, max ~2.0 m; 154 buildings sit on
  >1 m of slope. `baseY` = lowest corner − 0.45 m sink, so
  nothing floats, but the uphill side can bury up to ~2.4 m of
  ground floor on the worst lots. Meshes need a **foundation/
  skirt/plinth that extends ≥0.6 m below the floor line**
  (or stilt/pier construction, very Keys-appropriate) and
  doors/windows should not start at ground level on the
  assumption of flat lots.
- Junction sightlines ≥27 m, spawn ≥34 m, causeway wedge
  no-build: already enforced by placement; irrelevant to mesh
  choice except that corner lots are set back — corner
  buildings are seen from two streets, so **all four sides must
  be finished** (no blank back wall / missing side texture).
  Interior-row buildings are also visible over/through gaps
  from the chase camera and top-down mode: **roofs must be
  modelled/textured**, not open shells.

---

## 2. Mesh shopping list — how many distinct variants

### 2.1 Reuse maths

745 buildings. Repetition is hidden by four cheap multipliers
that don't need extra meshes: (a) per-instance **tint** (pastel
palette — instance colour already used by the blockout),
(b) **mirror** (negative X scale, free), (c) ±10–15% **uniform
scale** jitter, (d) different **signage/awning texture** on
commercial fronts. With those, one house mesh reads as ~4
different houses at driving speed. The rule of thumb used below:
**no variant should appear more than ~15–25 times** in its
category, and high-count categories get variants roughly
proportional to √count. That lands at:

- **Minimum viable pack: ~48–55 distinct building meshes.**
  Town looks dressed; repetition noticeable on a slow cruise
  through R-2, acceptable at speed.
- **Comfortable pack: ~70–85 distinct meshes.** Repetition
  mostly invisible with tint/mirror/scale.
- Beyond ~90 variants the cost is draw calls and download size,
  not looks (see §3.4) — spend remaining budget on props
  (palms, signs, docks) instead.

### 2.2 Per-category variants (priority order)

Priority = placements × street visibility. Get P0 first; a pack
that nails P0 and is thin on P2 is a good pack for this town.

**P0 — the town's face (must be good)**

| Category | Placements | Variants (min → comfortable) | Notes |
|---|---:|---|---|
| Single-family house | 192 | 10 → 14 | Mix: 1-storey ranch, 2-storey, stilt house, conch-style porch house, L-shaped. Pitched metal/shingle roofs. Footprint ~9×11 m |
| Cottage | 33 | 3 → 4 | Small ~8×8.5 m, can be scaled-down house variants if pack is short |
| Duplex | 87 | 5 → 7 | Two-door fronts, mirrored pairs; ~12×11 m, 2 storeys |
| Downtown shopfront | 56 | 6 → 9 | 2–4 storey, awning + sign band + big ground-floor glass; sign texture variants count double |
| Café-bar / retail / corner store | 47 | 4 → 6 | Can share shopfront family with different signs/awnings; corner store needs finished corner |
| Hotel | 17 | 3 → 4 | 4–6 storey slabs, balcony rows, ~23×19 m; one hero (see landmarks) |
| Condo | 15 | 2 → 3 | Similar slab, residential balconies, ~18×16 m |
| Beach bar | 34 | 3 → 4 | Low, open-sided tiki/pavilion look, pitched/thatch-look roof; ~11×11 m |
| Trailer / mobile home | 62 | 4 → 6 | Long thin ~10×6 m, skirting, small porch/steps; pastel/white |
| Apartment court / apartments | 56 | 4 → 6 | 3–4 storey walk-up blocks, exterior stairs/balconies; ~16×14 m |

P0 subtotal: **48 → 67 variants** covering 559 placements (75%).

**P1 — needed for zone identity**

| Category | Placements | Variants | Notes |
|---|---:|---|---|
| Marina shed / boat storage | 24 | 3–4 | Big-door sheds, metal cladding, pitched; boat-storage taller (h ~9) |
| Fish market / marina office | 10 | 2 | Shopfront-like with dockside character |
| Motel | 11 | 2–3 | 2-storey exterior-corridor block, office end, sign pole separate |
| Diner / restaurant | 8 | 2 | Low, big windows, roof sign band |
| Warehouse / workshop / utility / storage | 28 | 4–5 | Roll-up doors, vents, flat/pitched metal; one utility plant look |
| Civic generic (library/clinic/offices) | 31 | 3–4 | Slightly formal stucco, flag pole separate prop |
| School | 11 | 1–2 | One is enough — re-skin other school slots as civic (see §2.3) |
| Market / grocery | 5 | 2 | Wide frontage, sign band, loading side |

P1 subtotal: **19 → 25 variants**, 128 placements (17%).

**P2 — landmarks & one-offs (1 mesh each, high value)**

| Landmark | Placements | Notes |
|---|---:|---|
| Town hall (+ clock tower if available) | 1 | Downtown, 24×18 m, h 15 — tallest downtown building; zoning reserves Conch × Harbor |
| Fire station | 1 | 24×18 m, apparatus bays facing street |
| Police station | 0 today | Re-skin one civic slot; pairs with fire station |
| Church / chapel | 0 today | Re-skin one civic/school slot; white Keys chapel with steeple reads instantly |
| Water tower | 1 | 10×10 m footprint, 24 m tall — town silhouette landmark |
| Gas station | 2 | Canopy + pumps + kiosk as **separate named parts** (canopy overhangs the footprint toward street by design: current blockout canopy is 1.5×w × 11 m, offset in front) |
| Marina office | 1 | Already counted in P1; make it the nicest shed |
| Hero hotel | 1 of 17 | 38×22 m, h 20, mid-Atlantic Ave — the one 6-storey resort |
| Lighthouse / lookout | 0 today | Zoning reserves SE point (R-B/M-1 edge); optional, needs a new plot decision |

P2 subtotal: **~8–10 one-off meshes**, 5–8 placements.

**Grand total: ~75–100 distinct meshes comfortable, ~55–65
minimum** (P0-min + P1-min + P2 ≈ 48+19+8 = 75 at the counts
above; a 55-mesh pack works if shopfront/café/retail share one
family and cottages reuse houses — the table's "min" column
already assumes some sharing, so treat ~60 as the realistic
floor for a pack that covers every category).

### 2.3 Placement tweaks the pack may force (decisions, not code yet)

- School 11 → keep 1–2 as school, reassign the rest of CV
  generic slots to police/library/church/clinic identities.
  Pure type relabel; footprints already fit (16×15 m median).
- Trailer 62: if the pack has no trailers, re-weight M-1
  (trailer weight 3 → 1) and let sheds/fish-markets fill —
  but that changes the marina's character and the count
  balance; better to get trailers.
- If the pack's houses are systematically bigger/smaller than
  9×11 m, **re-tune `blockoutData.js` type ranges to the pack
  catalogue and regenerate placement** (deterministic, ~2 s)
  rather than squashing meshes into wrong lots (§4).

### 2.4 Props worth getting in the same pack (separate meshes)

Not buildings, but they sell the Keys look and are cheap to
instance. In rough value order: **palm trees** (2–3 variants —
the island currently has none in the blockout), street trees,
**signage** (blank sign boards/poles we can texture
procedurally — motel, diner, marina, shop names), awnings,
fences/hedges, docks/piers + pilings, small boats on stands,
dumpsters, AC units, propane tanks, pool + deck (hotel),
flag poles, bus-stop shelter, lifeguard stand (beachfront).
Props must be **separate named meshes**, never baked into a
building footprint.

---

## 3. Technical spec — what the pack must look like on disk

### 3.1 Format & loader reality (checked in code)

- **GLB (binary glTF 2.0) is the format to get.** The game has
  two hand-written GLB parsers and no GLTFLoader in the vendor
  Three.js bundle: `js/systems/modelLoader.js` (map + signal
  kit) and `js/entities/elCaminoGlb.js` (car). FBX/OBJ/Blend/
  Unity/Unreal packages all need an offline conversion step
  (Blender) before they can ship — possible, but GLB-native
  packs skip that risk. If a pack is FBX-only, budget a
  conversion pass and check textures survive it.
- **Current parser limits** (a pack that violates these needs
  loader work at integration — flag it, don't discover it):
  `parseGLB` reads only `primitives[0]` per mesh, ignores node
  transforms/hierarchy, skins and animations, reads only
  `baseColorTexture` (no normal/roughness/metallic/emissive
  maps, no material factors, no alpha modes), and assumes
  non-interleaved, non-quantized accessors. The El Camino
  parser reads node names + baseColorFactor/metallic/roughness
  factors but also only `primitives[0]`, no textures, no node
  transforms.
  - Ideal pack for today's loader: **one mesh per building,
    one primitive, transforms baked into vertices, one
    embedded baseColor texture (atlas), no Draco/meshopt/KTX2
    compression, no external texture files.**
  - Realistically, integration will extend the loader
    (multi-primitive, node transforms, PBR + emissive maps) —
    that's a known, bounded job. But **Draco/meshopt/KTX2
    still need decoder libraries the bundle doesn't have**, so
    prefer uncompressed GLB; if the pack only ships compressed,
    we decompress offline during conversion.
- **File-size cap:** the host refuses single files somewhere
  between 8–20 MiB (proven: 44 MB map GLB failed, 8 MiB parts
  succeed; map ships as six ≤8 MiB chunks, sky/textures
  similarly chunked). Spec: **every shipped file ≤6 MiB** to be
  safe, chunking anything bigger. Individual building GLBs
  should be far under this (see §3.5); a single 100 MB
  "whole town" GLB would need splitting anyway (§5).
- **Total payload:** already **156.2 MB fetched by Ready**
  (162.8 MB shipped; `payloadManifest.js`, test-guarded).
  Buildings are the last big addition. Recommendation:
  **added fetched payload ≤ ~30–40 MB** (geometry + textures),
  i.e. town total ≲195 MB. The user plays on a gaming PC and
  has directed full quality/no compression for the map, but
  loading time is already the game's weakest point — every
  10 MB is real seconds on first load. A pack that needs
  150 MB of 4K textures to look right is the wrong pack.

### 3.2 Scale, pivot, facing

- **Real-world metres** (1 unit = 1 m). A house should measure
  ~9–12 m wide in the file, door ~2.1 m, storey ~3 m. Packs
  authored in centimetres or "game units" are convertible if
  consistent — inconsistent per-building scale is a reject.
- **Pivot at footprint centre, ground level** (x/z centred on
  the rectangle, y=0 at floor/foundation top), so placement is
  `position = (x, baseY, z)`, `rotationY = angle`.
- **Front façade facing +Z**, width along X, depth along Z
  (matches blockout: front at +forward·d/2, forward=(sin,cos)).
  If the pack faces +X or −Z, that's a fixed rotation offset
  per pack — fine if consistent, painful if mixed.
- **Foundation skirt ≥0.6 m below y=0** (sink + slope, §1.3),
  or stilt/piers. No floating slab edge.
- **Nothing outside the footprint rectangle at ground level**
  (driveways live in the 3.2 m side gap); eaves/awning
  overhang ≤0.5 m. Declared bounding box should equal the
  lot rectangle the building was authored for.
- Separate named parts for anything we may toggle/recolour:
  `sign`, `awning`, `canopy`, `pumps`, `windows_emissive`,
  `roof`, `props`. Named meshes are how the signal kit and
  El Camino already work (part-name → material mapping).

### 3.3 Poly budget (recommendation, from instance counts)

Current scene anchors: imported map 503,828 tris, blockout
~3 draw calls of boxes (negligible), shadows up to 8192² map
over a 520 m extent on ultra, pixel ratio capped 1.5. Buildings
will become the second-largest geometry load. With
`InstancedMesh` per variant and **no per-instance LOD**, every
instance draws every frame (current blockout/traffic set
`frustumCulled=false`), and shadow-casting doubles the vertex
work. Budget accordingly:

| Building class | Tris per mesh (LOD0) | Instances | Class total |
|---|---:|---:|---:|
| House/cottage/duplex/trailer/beach-bar | 1,500–3,000 | 380 | ~0.6–1.1 M |
| Shopfront/café/retail/office/apartment | 2,500–4,500 | 172 | ~0.4–0.8 M |
| Hotel/condo/motel/civic/school/market | 4,000–8,000 | 96 | ~0.4–0.8 M |
| Sheds/warehouse/industrial | 1,000–2,500 | 62 | ~0.1 M |
| Landmarks | ≤10,000 | 5 | negligible |

That naive sum (1.5–2.8 M tris) is **too much to draw
unconditionally** on top of the map in a browser, even on a
gaming PC, once shadows double it. Two ways to make it fit,
both planned at integration (§4), and the pack should support
at least one:

1. **Spatial chunking + culling:** split instances into
   district/grid cells (e.g. 8–12 cells), frustum-cull whole
   cells, shadow-cast only near cells. Visible building tris
   from the chase camera then stay ≲400–600 k.
2. **LODs in the pack:** LOD1 at 30–40% of LOD0 tris for
   >120–150 m, LOD2 as textured box/prism silhouette for
   >350 m / top-down mode (fog starts 2,600 m, island is
   ~1,500 m long, so distant buildings are always visible in
   top view — silhouettes must hold up, detail needn't).

Practical shopping rule: **"game-ready / mobile-ready low-poly"
packs (1–5 k tris/building) fit; "archviz / high-poly"
(50 k–500 k/building) do not**, no matter how pretty. Ask for
tri counts (§5). Interiors roughly double tris and are never
seen — **exteriors only**.

### 3.4 Draw calls & materials

Today buildings = 3 draw calls. Naive pack integration =
variants × materials (60 variants × 3 materials = 180 calls,
×2 with shadows). Target: **≤ ~80 building draw calls**
before shadow pass. That means:

- **One material per building variant** (single atlas texture),
  or at most two (body + emissive windows/sign).
- **Shared texture atlas(es)** across the pack — ideally
  2–4 atlases total (residential, commercial, roofs/trim,
  signs), not one texture set per building.
- Per-instance tint via instance colour (already proven in
  blockout/traffic) for pastel variety — pack should author
  walls in **near-white/light neutral** so tinting works, or
  provide a mask channel for tintable areas. Fully baked
  saturated colours per building kill the tint multiplier.

### 3.5 Textures / PBR

The imported map arrived with materials stripped and had to be
recoloured by part type — the lesson is baked into this spec:
**demand the maps, in the file, embedded.**

- **BaseColor: required**, embedded PNG/JPG in the GLB (or
  loose files we can embed at conversion). Atlas 2048² per
  family is the sweet spot; 1024² acceptable for houses/
  trailers; 4096² only for hero hotel/town hall.
  VRAM maths: one 2048² RGBA atlas ≈ 21 MB with mips; four
  atlases ≈ 85 MB. Sixty unique 1024² textures ≈ 320 MB —
  reject per-building texture sets at that scale.
- **Normal + roughness (or packed ORM): wanted, not required.**
  The game runs PBR road/terrain materials and HDRI sunset
  lighting, so flat-shaded buildings will look pasted-on next
  to it. But today's parser ignores these maps (§3.1) —
  integration extends it, or we accept baseColor + authored
  roughness/metallic **factors** per material. Either way,
  having the maps in the pack keeps options open; a pack with
  only flat vertex colours will clash with the textured roads.
- **Emissive windows: required for night.** The town has a
  full time cycle, street-light factor, night adaptation and
  lit signal/street glare. Unlit black windows at 22:51 will
  read as abandoned. Spec: separate `windows_emissive` mesh
  or emissive map with warm lit windows (~30–50% of windows
  lit, varied), driven by the existing street-light factor.
  Bonus: 2–3 emissive variants so neighbours don't share a
  lit-window pattern. Same for shopfront glass + sign bands
  (downtown should glow).
- **Alpha:** avoid alpha-blended foliage/glass cards where
  possible (sorting + shadow cost); alpha-test (cutout) is
  fine. No transparent building shells.
- UVs must exist and be sane (the map's 0..1-per-part atlas
  UVs were unusable for tiling and needed world-space
  reprojection — building UVs just need to map the atlas
  correctly, no tiling requirement).

### 3.6 Collision, shadows, style

- **Collision: reuse existing OBB colliders** (745 boxes,
  `blockoutColliders`). No mesh collision needed or wanted.
  Exceptions to model as separate parts so colliders can be
  special-cased: gas canopy + pumps (drive-under), stilt
  houses (drive-under porch?), beach-bar open sides. If a
  mesh's visual footprint is much smaller than its rectangle
  (deep porch), the invisible wall will be felt — keep visual
  mass near the rectangle edges.
- **Shadows:** cast + receive, like the blockout. Avoid
  double-sided thin shells that shadow-acne; solid roofs.
- **Style — Florida Keys / coastal, not generic suburb:**
  pastel stucco (conch pink, key lime, sky, butter, white),
  standing-seam metal roofs (silver/teal/rust), shutters,
  wraparound porches, stilt/pier houses, flat parapet roofs
  downtown with awnings and sign bands, balcony-slab hotels,
  tiki/thatch-look beach bars, corrugated marina sheds.
  **Avoid:** brick colonial, alpine/snow roofs, medieval/
  Tudor, desert adobe (wrong coast), glass skyscrapers,
  McMansion suburbia, heavy grunge/dystopia. Slight stylisation
  is fine and probably desirable next to the clean road model;
  photoreal archviz will clash and blow the poly budget.
- **Signage:** blank sign bands/boards with clean UVs we can
  texture procedurally (shop/motel/diner names in the town's
  voice). Baked real-world brand logos are a licence/look
  problem — avoid packs with trademarked signage.

---

## 4. Integration plan sketch (for later, not this round)

1. **Catalogue first:** measure every pack mesh (footprint,
   height, tris, materials, texture set) into a data table
   (`js/data/buildingCatalog.js`): `{id, type, w, d, h, file,
   tintable, emissive}`. This table, not the pack's marketing
   categories, drives assignment.
2. **Fit rule:** assign variant → placement by type, choosing
   the variant whose aspect (w/d) and height are closest;
   **uniform scale only, clamped 0.85–1.18**, mirror + tint +
   ±0.3 m position jitter for variety. Never non-uniform
   squash (doors/windows distort visibly at ±20%). Placements
   with no variant inside the clamp keep the grey box
   (fallback) or trigger a placement regen.
3. **Preferred path — regenerate around the pack:** retune
   `blockoutData.js` type w/d/h ranges to the catalogue's real
   dimensions and re-run deterministic placement. Access
   corridors, coast check, sightlines and sitework all
   re-verify automatically (`tests/blockout.test.mjs`, 40
   checks). Counts will shift a little; that's fine and
   preferable to forcing meshes into wrong rectangles.
   Landmarks stay hand-placed; their plots resize to the mesh.
4. **Rendering:** new `js/systems/buildingMesh.js` beside
   `blockoutMesh.js` (which keeps sitework slabs + fallback
   boxes): one `InstancedMesh` per variant × material,
   instance colour = pastel tint, spatial cells for culling/
   shadow control (§3.3), emissive intensity fed from the
   same street-light factor as lamps/glare. Loader extension
   in `modelLoader.js` (multi-primitive, node transforms,
   PBR/emissive maps) or a dedicated building loader module —
   files ≤300 lines, no cycles, per standing rules.
5. **Loading/payload:** building GLBs + atlases chunked
   ≤6 MiB/file under `assets/buildings/`, added to
   `payloadManifest.js` buckets with progress in the loading
   screen; grey blockout renders first so the town is never
   empty if a chunk fails (same fallback philosophy as the
   El Camino red box and signal-kit lenses-only mode).
6. **Colliders/registry unchanged:** OBB colliders, access
   entries and `window.__blockout` registry keep working;
   future traffic trip-ends unaffected. Canopy/stilt
   exceptions special-cased by type.
7. **Rollout order by zone** (each step shippable): R-1/R-2
   houses → C-1 shopfronts → R-B hotels/beach bars → M-1
   trailers/sheds → MU/CV/I-1 → landmarks. Grey boxes remain
   wherever a category isn't covered yet, so a partial pack
   is still useful.
8. **Risks:** payload/loading time (§3.1), draw calls (§3.4),
   texture VRAM (§3.5), shadow cost at ultra 8192², parser
   gaps (§3.1), style clash with road PBR/HDRI, repetition in
   R-2 if house variants <10, buried ground floors on sloped
   lots (§1.3), licence terms (§5).

## 5. Questions / checklist for the user while shopping

Copy-paste checklist for any pack listing or seller:

- [ ] **Licence:** can it be used in a published web game?
  Commercial use? Redistribution of the raw meshes is *not*
  needed, but the meshes will be served to every player's
  browser as game assets — check that "use in a game" covers
  web delivery, and whether credit is required. (CC0 / royalty-
  free game licence = ideal; "editorial only" / no-derivatives
  = reject.)
- [ ] **Format:** GLB/glTF included? If FBX/OBJ/Blend/Unity/
  Unreal only, are textures loose files (PNG/JPG) alongside?
  Any Draco/meshopt/KTX2 compression (we'd need to
  decompress)?
- [ ] **Separate meshes?** Is each building its own mesh/file
  with a sensible name, or one merged "town" scene? (Merged
  scene = major surgery; separate = drop-in.) Are props/signs/
  roofs separate named parts?
- [ ] **Counts:** how many *distinct* buildings, by type
  (houses / shops / hotels / industrial…)? Compare against
  §2.2 — houses and shopfronts are where variety counts.
- [ ] **Poly counts:** tris per building, typical and max?
  (Want 1–5 k typical, ≤10 k hero; reject 50 k+ archviz.)
  LODs included?
- [ ] **Scale/units:** real-world metres? Door height ~2.1 m?
  Consistent across all buildings? Pivot at ground centre?
  Which way does the front face?
- [ ] **Textures:** embedded or loose? Resolution per building
  or shared atlas? BaseColor only, or normal/roughness too?
  **Emissive/night windows?** (Screenshot at night, if any.)
- [ ] **Interiors:** exteriors only (wanted), or interiors
  included (wasted tris — can they be deleted)?
- [ ] **Style check against §3.6:** coastal/Keys pastel,
  porches, metal roofs — or brick/alpine/desert? Baked brand
  logos/signage text?
- [ ] **Total download size** and largest single file (we
  chunk >6 MiB, but a 2 GB pack means most of it gets thrown
  away — check what's actually in it: 4K textures? interiors?
  terrain?).
- [ ] **Demo/sample:** free sample building or wireframe/
  texture-sheet screenshots to verify topology and UVs before
  committing?

**What to search for** (generic terms; no specific product is
endorsed or priced here): "low poly coastal town building
pack", "stylized florida keys house pack", "game ready motel
hotel building pack gltf", "modular shopfront storefront pack
low poly", "mobile game ready city buildings atlas",
"conch house / beach house low poly", "marina harbor buildings
low poly", "trailer park mobile home pack low poly". Marketplaces
that commonly carry game-ready packs include itch.io, Fab
(Unreal), Unity Asset Store, Sketchfab, CGTrader and
TurboSquid — filter for **low-poly, game-ready, PBR, GLB/glTF**
and check the licence line on each.

**Red flags:** "high poly / subdivision", "archviz",
"photorealistic 8K", interiors as a headline feature, single
merged scene, no tri counts listed, textures not included,
"for renders only" licence.

## 6. TL;DR for the parent/user

- Town = 745 buildings + 33 parking lots; 45% residential,
  median house 9.3×10.5 m / 5.2 m tall; tallest real buildings
  are 17 hotels (h 12–20 m). Trailers (62) and beach bars (34)
  are bigger categories than expected.
- Get **~60–85 distinct exterior meshes**: 10–14 houses,
  5–7 duplexes, 6–9 shopfronts, 3–4 hotels + 2–3 condos,
  3–4 beach bars, 4–6 trailers, 4–6 apartments, plus marina/
  industrial/civic/motel/diner families and ~8 landmark
  one-offs (town hall, fire, police, church, water tower,
  gas station, hero hotel).
- Spec: **GLB, metres, pivot ground-centre, front +Z, one
  atlas material per building, baseColor embedded (+normal/
  roughness and emissive windows wanted), 1–5 k tris/building,
  exteriors only, ≤6 MiB/file, ≤~30–40 MB added payload** on
  top of today's 156 MB.
- Integration reuses placement/access/colliders/sitework;
  regenerate lots around the pack's real dimensions rather
  than squashing meshes.
