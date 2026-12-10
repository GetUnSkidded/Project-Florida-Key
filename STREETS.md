# Florida Key — Street Names

Every drivable road on the island has a name (Revision 29, task 82).
Names come from the zoning mockup proposed to the user
(`~/workspace/florida-key-zoning/ZONING.md`) wherever its routes fit
the real network; four short links the mockup left unnamed got new
names in the same Florida Keys style (marked \*). Assignment is by
traffic-path link (`L0`–`L64` in `js/data/trafficPathData.js`, the
65 road links between the 39 registry intersections `T1`–`T39`):
each link belongs to exactly one street, chosen so streets run
continuously through junctions along their natural through-route.
Data: `js/data/streetNames.js`. Lookup: `js/systems/streetLookup.js`
(`streetAt(x, z)`, `createStreetTracker()`).

**24 streets, 65/65 links named, ~12.2 km of centreline.**

| Street | Links | Length | Route (link: intersections) |
|---|---|---|---|
| Overseas Highway | 6 | 1,259 m | L0 T1→east terminus, L1 T1→T2, L7 T2→T10, L18 T10→T16, L26 T16→T19, L27 T17→T19 (joins Atlantic Ave at T17) |
| Atlantic Avenue | 9 | 1,576 m | L2 T1→T4, L9 T4→T8, L15 T8→T12, L22 T12→T17, L28 T17→T23, L41 T23→T29, L50 T29→T35, L59 T35→T37, L62 T37→T39 |
| Coral Causeway | 5 | 612 m | L35 T21→T26 (west landing), L34 T21→T22, L36 T22→T25, L40 T24→T25, L37 T23→T24 (elevated bridge, deck to ~13.8 m at T25) |
| Conch Street | 5 | 905 m | L33 T20→T25 (north ramp), L43 T25→T31, L52 T31→T33, L57 T33→T36, L61 T36→T39 |
| Flagler Avenue | 4 | 690 m | L32 T19→T24, L42 T24→T30, L51 T30→T34, L58 T34→T36 |
| Palm Avenue | 7 | 1,297 m | L10 T5→T9, L64 T9→T11, L19 T11→T15, L25 T15→T21, L39 T21→T27, L49 T27→T32, L56 T32→T38 |
| Mangrove Shore Drive | 3 | 1,623 m | L6 T5→T14, L23 T14→T26, L44 T26→T38 (west/south coast; spawn is on this street) |
| Sunset Boulevard | 2 | 311 m | L24 T15→T18, L29 T18→T20 |
| Harbor Street (1st) | 4 | 454 m | L45 T27→T28, L47 T28→T31, L48 T30→T31, L46 T29→T30 |
| Marina Way (2nd) | 3 | 410 m | L53 T32→T33, L54 T33→T34, L55 T34→T35 |
| Seagrape Street (3rd) | 1 | 141 m | L60 T36→T37 |
| South Beach Road (4th) | 1 | 272 m | L63 T38→T39 |
| North Shore Drive | 1 | 286 m | L3 T2→T5 |
| Turtleback Lane | 2 | 279 m | L12 T6→T7, L11 T7→T8 |
| Egret Street | 1 | 104 m | L20 T12→T13 |
| Hibiscus Lane | 2 | 279 m | L8 T3→T7, L14 T7→T13 |
| Bougainvillea Lane | 1 | 177 m | L16 T9→T10 |
| Coconut Palm Drive | 2 | 441 m | L31 T18→T22, L38 T22→T28 |
| Key Lime Court | 1 | 138 m | L17 T11→T14 |
| Tarpon Alley | 1 | 198 m | L21 T13→T16 |
| Sandpiper Lane \* | 1 | 268 m | L4 T3→T6 |
| Tradewinds Lane \* | 1 | 77 m | L5 T3→T4 |
| Gulfstream Drive \* | 1 | 325 m | L13 T6→T13 |
| Marlin Street \* | 1 | 112 m | L30 T19→T20 |

Notes / deviations from the mockup's approximate routes (its routes
were sketched, not link-exact):

- **Overseas Highway** follows the continuous through-route
  east entry → T1 → T2 → T10 → T16 → T19 → T17, joining Atlantic
  Avenue at T17 (mockup said "T10 → T18 → T20 → T19 → T17", but
  there is no T10–T18 link; T18/T20 sit on Sunset Blvd / Marlin St).
- **Sunset Boulevard** is the T15→T18→T20 diagonal (mockup sketched
  T15→T26; that path is Palm Ave + the causeway's west landing).
- **Flagler Avenue** extends north of the causeway to T19 (L32 is
  the same north–south line), and **Conch Street** runs from its
  T20 north ramp all the way south to T39.
- Downtown grid numbering from the mockup is kept in this doc
  (Harbor 1st, Marina 2nd, Seagrape 3rd, South Beach 4th); HUD
  display names are the plain names without the numbers.

## Lookup behaviour

- `streetAt(x, z)` returns `{ name, id }` for the nearest named
  street within 28 m of its centreline (covers the 9.5 m asphalt
  half-width, shoulders/sidewalks, intersection discs, and a
  nearest-name fallback just off-network), else `null`
  (grass/beach/ocean). At an intersection it is whichever
  centreline is closest.
- `createStreetTracker().update(x, z)` returns
  `{ name, id, changed }`. `changed` fires exactly once when the
  car has settled onto a different street: the candidate must be
  ≥3 m closer than the current street (so driving straight across
  an intersection never qualifies for more than ~2 m) and keep
  winning for 14 m of travel (so corner clips don't fire). The
  first street seen is adopted silently (`changed=false`, no toast
  at spawn); off-network keeps the last street.

## Coverage check (task 82, measured)

- Lane-offset samples (±4.2 m) every 4 m along every link
  centreline, mid-link: **4,682/4,682 named (100%), 100% the
  link's own street**.
- Asphalt deck grid (`js/data/roadGrid.js`) sampled every ~10 m:
  **4,358/4,358 samples named (100%)**.
- Index: 616 densified sub-segments in a 40 m spatial grid;
  20,000 `streetAt` calls ≈ 5 ms total (~0.25 µs each) — per-frame
  use is negligible.

Renaming a street = edit its row in `js/data/streetNames.js` (keep
`id` stable if anything keys off it). Reassigning a link = move its
index between rows; `tests/streetLookup.test.mjs` asserts every
link is assigned exactly once.
