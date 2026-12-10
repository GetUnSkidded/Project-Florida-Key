/* js/data/streetNames.js — street names for every drivable road
   (Revision 29, task 82). Pure data, depends on nothing.

   Names reuse the zoning mockup proposed to the user
   (~/workspace/florida-key-zoning/ZONING.md) wherever its routes
   fit the real network; four short links the mockup left unnamed
   got new names in the same Florida Keys style (marked * below).
   Assignment is by traffic-path LINK index: `links` lists indices
   into TRAFFIC_PATH_LINKS (js/data/trafficPathData.js, L0..L64,
   the 65 road links between the 39 registry intersections).
   Every link belongs to exactly one street, so every drivable
   segment is named — there is no unnamed fallback on-network.
   Geometry/lookup lives in js/systems/streetLookup.js; the full
   route table + rationale is in STREETS.md (artifact root).

   Row: { id (stable slug), name (HUD display), links: [...] } */

export var STREETS = [
  /* Main routes */
  { id: 'overseas-highway', name: 'Overseas Highway',
    links: [0, 1, 7, 18, 26, 27] },
  { id: 'atlantic-avenue', name: 'Atlantic Avenue',
    links: [2, 9, 15, 22, 28, 41, 50, 59, 62] },
  { id: 'coral-causeway', name: 'Coral Causeway',
    links: [35, 34, 36, 40, 37] },
  { id: 'conch-street', name: 'Conch Street',
    links: [33, 43, 52, 57, 61] },
  { id: 'flagler-avenue', name: 'Flagler Avenue',
    links: [32, 42, 51, 58] },
  { id: 'palm-avenue', name: 'Palm Avenue',
    links: [10, 64, 19, 25, 39, 49, 56] },
  { id: 'mangrove-shore-drive', name: 'Mangrove Shore Drive',
    links: [6, 23, 44] },
  { id: 'sunset-boulevard', name: 'Sunset Boulevard',
    links: [24, 29] },
  /* Downtown east-west grid (1st-4th, south of the causeway) */
  { id: 'harbor-street', name: 'Harbor Street',
    links: [45, 47, 48, 46] },
  { id: 'marina-way', name: 'Marina Way',
    links: [53, 54, 55] },
  { id: 'seagrape-street', name: 'Seagrape Street',
    links: [60] },
  { id: 'south-beach-road', name: 'South Beach Road',
    links: [63] },
  /* Neighbourhood streets (zoning mockup) */
  { id: 'north-shore-drive', name: 'North Shore Drive',
    links: [3] },
  { id: 'turtleback-lane', name: 'Turtleback Lane',
    links: [12, 11] },
  { id: 'egret-street', name: 'Egret Street',
    links: [20] },
  { id: 'hibiscus-lane', name: 'Hibiscus Lane',
    links: [8, 14] },
  { id: 'bougainvillea-lane', name: 'Bougainvillea Lane',
    links: [16] },
  { id: 'coconut-palm-drive', name: 'Coconut Palm Drive',
    links: [31, 38] },
  { id: 'key-lime-court', name: 'Key Lime Court',
    links: [17] },
  { id: 'tarpon-alley', name: 'Tarpon Alley',
    links: [21] },
  /* * New names for links the mockup left unnamed */
  { id: 'sandpiper-lane', name: 'Sandpiper Lane',
    links: [4] },
  { id: 'tradewinds-lane', name: 'Tradewinds Lane',
    links: [5] },
  { id: 'gulfstream-drive', name: 'Gulfstream Drive',
    links: [13] },
  { id: 'marlin-street', name: 'Marlin Street',
    links: [30] },
];

/* link index -> street row (built once; 65 entries, L0..L64) */
export var STREET_BY_LINK = [];
STREETS.forEach(function (s) {
  s.links.forEach(function (l) { STREET_BY_LINK[l] = s; });
});
