# Florida Key — Grey Building Blockout (Rev 26 refactor)

> **Rev 33 update (2026-12-09):** real meshes now fill most plots —
> see the Rev 33 section at the end of this file. The blockout
> below remains the placement/collider/sitework foundation.

Apple-Maps-style solid grey massing per the zoning mockup
(`~/workspace/florida-key-zoning/ZONING.md`), refactored after
user feedback: buildings hanging off the island, no way into
grid houses, no sidewalks/driveways/parking. Scale reference:
car 1.39 × 3.45 m, ~1.07 m tall; 1 storey ≈ 3 m. Deterministic
(seed 20261208), generated at runtime in ~1.6 s, no assets.

## Counts (778 total, 745 colliders, 1,483 sitework slabs)

Down from Rev 25's 1,264 buildings: land is now reserved for
sidewalks, driveways, parking pads/lots and access corridors,
and the coast margin rejects edge lots. Sitework (below) is
what fills the frontages instead.

| Zone | Count | Massing |
|---|---|---|
| C-1 Downtown | 120 | shopfronts/cafe-bars/offices/apartments, town hall, markets; street wall behind 3.4 m sidewalk, shared-lot entries |
| MU Overseas corridor | 46 | motels, diners, retail, **2 gas stations**, front parking pads |
| R-B Beachfront | 75 | hotels/condos **12–20 m** (tallest), beach bars, pulled in from coast |
| M-1 Marina | 100 | sheds, trailers, fish markets, boat storage, marina office |
| I-1 Industrial | 37 | warehouses, workshops, utilities, **water tower 24 m** |
| CV Civic | 46 | schools, clinics, civic, fire station, front parking |
| R-1 Coral Gardens | 156 | houses/duplexes/cottages, side driveways, pitched roofs |
| R-2 North Key Estates | 198 | houses/duplexes/apartment courts, side driveways |
| P-1 Conservation | 0 | no-build, verified |

Sitework: 416 driveway slabs, 362 aprons (commercial/downtown/
parking entries), 510 sidewalk strips, 195 front parking pads,
33 parking lots (stall lines rendered on lots + pads).

## Access model (every building, machine-checked)

- Each building reserves an **access corridor** in the placement
  hash; no later building may overlap it, and the corridor may
  not cross an existing building (sidewalk/verge/parking OK).
  Registry anchor: `access {kind,x,z,w,d,angle,entryX,entryZ,
  frontDist}` — entry point is at the road edge for future
  traffic/player entry. 90% of entries within 8 m of road cells
  (distToRoad gradient vs facing on diagonal streets).
- Houses/duplexes/cottages: **side driveway** (3.2 m wide, in
  the 3.2 m lot gap beside the house, road → mid-house), dark
  slab rendered. Lot gap is the driveway; houses are no longer
  shoulder-to-shoulder grid.
- Commercial/hotel/civic/marina/industrial: **parking apron**
  (≤7 m, 3.2 m alley width for interior rows) + **front parking
  pad** with stall lines between sidewalk and facade where the
  setback allows (front setback 9–10 m).
- Downtown: street wall behind sidewalk, **shared-lot entry**
  corridor per building; parking lots are their own placements
  with 7 m entries + stall lines.
- **Sidewalks:** front setback leaves a 2.5–3.4 m band; light
  grey strip rendered across every front-row frontage (510).
  Driveway/apron slabs cross it (slightly higher slab).
- Interior buildings whose access cannot thread the front row
  are rejected — deep interiors become parking lots instead of
  inaccessible buildings. Access reach capped at 42 m.

## Island edge (no hanging buildings)

Rev 25 checked only 4 corners at zone minH 0.5–0.85; audit
(sampled footprint + margin, 2 m grid): 43 buildings had
terrain <0.45 m within 2 m of the footprint, 86 within 4 m,
253 below 0.85 m within 2 m — edges over beach/slope.
Rev 26 samples **footprint + 3 m margin** (~3.5 m grid) and
requires terrain ≥0.65 m (R-B 0.8) everywhere, footprint slope
≤2.0 m. Test audit (2 m grid, +3 m margin, ≥0.6 m): **0
hanging**. Beachfront/marina rows are pulled in by this check
plus larger road clearance (5–5.5 m).

## Placement rules (tests/blockout.test.mjs, 40 checks)

- Frontage-first passes (commercial step 4.5 m, residential
  6.5 m), interior infill, parking-lot pass; row snap to zone
  front setback (sidewalk + yard/pad), alley band between rows.
- Every corner ≥ zone clearance (3.4–5.5 m) from road cells,
  never on deck; causeway wedge, junction sightlines ≥27 m,
  spawn ≥34 m, OBB non-overlap incl. access corridors.
- Terrain/distToRoad sampled through 1 m-quantised caches
  (generation 1.6 s vs 0.45 s Rev 25 — coast/access checks).

## Rendering / perf

Still 3 draw calls: instanced boxes now also carry sitework
slabs (sidewalk light grey, driveway/apron/pad dark) and stall
lines (thin light strips, 2.6 m bays on lots + pads); roof
prisms; water-tower cylinders. Sitework has **no colliders**
(drive over driveways/sidewalks/parking). Colliders 745
building boxes (was 1,190). Modules: blockoutData 130,
blockoutAccess 87 (new), blockoutPlacement 299, blockoutMesh
179 — all ≤300.

## Registry

`window.__blockout` + `createBlockout().registry()`:
`{id, zone, type, x, z, baseY, w, d, h, angle, access}`.
`createBlockout()` also returns `sitework` slabs with
`buildingId`. Future traffic: use `access.entryX/entryZ` as
trip ends; parking lots/pads are the parking supply.

## Unverified

In-game look on user PC (no pictures this round, per user):
sidewalk/driveway slab heights on slopes, stall-line
visibility, congestion feel at 778 vs 1,264, generation time
in browser, coast edge at beachfront/marina.

## Rev 33 — Real buildings fill (staging 98)

User's `Buildings.zip` packs (Islide 15-building + modular-24 +
3-warehouse, kanistra motel/industrial/gas station, Desertsage
retro motel, l4z0rr0b0tz mobile home, PetrDostal wood house,
JosBaltazar water tower, Portuguese chapel, fire-station-no-1,
police station, diner) converted with Blender headless:
ground planes, interiors and props stripped; missing textures
reapplied by material/object name (the packs ship without MTLs
or with collapsed FBX material names); concrete roof caps added
to roofless shells. Shipped as one 15,954,392-byte GLB in 3
chunks (`assets/buildings/buildings-0..2.bin`, ≤5.1 MB each,
map-style reassembly); per-mesh dims/tris in
`assets/buildings/manifest.json` and `js/data/buildingData.js`.

- **738 of 745 plots filled**, 36 distinct meshes: houses
  192/192, duplex 87/87, cottage 33/33, trailer 60/62,
  shopfront 53/56, apartments 24/24, apartment-court 32/32,
  hotel 17/17, condo 14/15, beach-bar 34/34, motel 10/11,
  diner 8/8, gas 2/2, warehouse/workshop/utility/storage/marina
  all filled, civic 27/27, school 11/11, clinic 4/4, landmarks
  exact (town hall, fire station, water tower). 7 plots stay
  grey (shopfront 3, trailer 2, motel 1, condo 1 — aspect/height
  fit rejects). 33 parking lots stay sitework.
- **Placement:** every mesh normalised to footprint-centre
  pivot, ground y=0, front +Z; fit fills the plot footprint
  exactly (X/Z), so the existing 745 plot colliders and all
  sitework (416 house driveways, 195 parking pads/aprons,
  downtown shared lots, 33 lots) are unchanged — parking and
  driveways exist only where the blockout already put them.
  Front faces the street (facing checked against each plot's
  access entry for all assignments). Muted pastel instance
  tints + mirroring only for house/building/industrial/trailer
  families; signage/livery meshes (police, fire, gas, diner,
  motels, chapel, water tower) stay fixed-colour.
- **Gaps:** no true hotel/condo slab or beach-bar mesh exists
  in the packs — tall Islide/modular blocks stand in for
  hotels/condos, small pitched houses for beach bars; no
  duplex-specific two-door front or second diner.
- **Rendering:** 114 draw calls (one InstancedMesh per GLB
  primitive), 5.04 M instanced tris, cast+receive shadows.
  Loads async after boot — grey blockout shows until the fill
  lands, then `blockout.setFilled()` hides grey under filled
  plots. Modules: `buildingData.js` (112), `buildingAssign.js`
  (83), `buildingFill.js` (145). Verified by
  `tests/buildings.test.mjs` 34/34 + `blockout` 40/40, and
  visually: every distinct mesh rendered at placed scale next
  to the true-scale El Camino plus 6 in-context zone renders
  (staging 98 `visuals/`).
