/* js/systems/streetLookup.js — which named street is the car on?
   (Revision 29, task 82; names in js/data/streetNames.js, full
   route table in STREETS.md.)

   Public interface (agent 83's HUD + parent wiring depend on it):
     streetAt(x, z)        -> { name, id } | null
     createStreetTracker() -> { update(x, z) }
       update -> { name, id, changed }
   `changed` is true exactly once when the car has SETTLED onto a
   different street (see tracker notes below). The first street a
   tracker ever sees is adopted silently (changed=false), so no
   toast fires at spawn. Off-network far from any road, streetAt
   returns null and the tracker keeps its last street
   (name/id may be null only before any street was ever seen).

   How it works: the 65 traffic-path link centrelines
   (trafficPathData) are densified into <=25 m sub-segments, each
   tagged with its street, and registered in a 40 m spatial grid
   (every cell within MAX_DIST of the sub-segment). A query checks
   only its own cell's handful of sub-segments — cheap per frame,
   no scan of the whole network. MAX_DIST 28 m from a centreline
   covers the 9.5 m asphalt half-width, shoulders/sidewalks and
   intersection discs, plus a nearest-name fallback just
   off-network; farther away (grass, beach, ocean) returns null.
   Pure logic, no THREE/DOM. */

import { TRAFFIC_PATH_LINKS } from '../data/trafficPathData.js';
import { STREET_BY_LINK } from '../data/streetNames.js';

export var STREET_MAX_DIST = 28;   /* m from centreline */
var CELL = 40;                     /* spatial grid cell, m */
var MAX_SEG = 25;                  /* densify centrelines to this */
var SETTLE_DIST = 14;              /* m travelled on candidate */
var MARGIN = 3;                    /* candidate must beat current
                                      street's distance by this */

/* ---- build sub-segments + grid (once, at module load) ---- */
var grid = new Map();              /* "cx,cz" -> [seg, ...] */
var segCount = 0;

function addSeg(x1, z1, x2, z2, street) {
  var seg = { x1: x1, z1: z1, x2: x2, z2: z2, street: street };
  segCount++;
  var cx0 = Math.floor((Math.min(x1, x2) - STREET_MAX_DIST) / CELL);
  var cx1 = Math.floor((Math.max(x1, x2) + STREET_MAX_DIST) / CELL);
  var cz0 = Math.floor((Math.min(z1, z2) - STREET_MAX_DIST) / CELL);
  var cz1 = Math.floor((Math.max(z1, z2) + STREET_MAX_DIST) / CELL);
  for (var cx = cx0; cx <= cx1; cx++)
    for (var cz = cz0; cz <= cz1; cz++) {
      var k = cx + ',' + cz;
      var list = grid.get(k);
      if (!list) { list = []; grid.set(k, list); }
      list.push(seg);
    }
}

TRAFFIC_PATH_LINKS.forEach(function (link, i) {
  var street = STREET_BY_LINK[i];
  var pts = link[4];
  for (var j = 0; j < pts.length - 1; j++) {
    var a = pts[j], b = pts[j + 1];
    var len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    var n = Math.max(1, Math.ceil(len / MAX_SEG));
    for (var k = 0; k < n; k++)
      addSeg(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n,
             a[0] + (b[0] - a[0]) * (k + 1) / n,
             a[1] + (b[1] - a[1]) * (k + 1) / n, street);
  }
});

/* diagnostics for tests/docs: index size */
export var STREET_INDEX = { segments: segCount, cells: grid.size };

function segDist2(x, z, s) {
  var dx = s.x2 - s.x1, dz = s.z2 - s.z1;
  var L2 = dx * dx + dz * dz;
  var t = L2 ? ((x - s.x1) * dx + (z - s.z1) * dz) / L2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  var px = s.x1 + dx * t - x, pz = s.z1 + dz * t - z;
  return px * px + pz * pz;
}

/* Nearest street + its centreline distance, and the distance to
   one specific street id (Infinity if not nearby). Internal. */
function nearest(x, z, alsoId) {
  var list = grid.get(Math.floor(x / CELL) + ',' +
                      Math.floor(z / CELL));
  if (!list) return null;
  var best = null, bestD2 = STREET_MAX_DIST * STREET_MAX_DIST;
  var alsoD2 = Infinity;
  for (var i = 0; i < list.length; i++) {
    var d2 = segDist2(x, z, list[i]);
    if (d2 < bestD2) { bestD2 = d2; best = list[i].street; }
    if (alsoId && list[i].street.id === alsoId && d2 < alsoD2)
      alsoD2 = d2;
  }
  if (!best) return null;
  return { street: best, dist: Math.sqrt(bestD2),
           alsoDist: Math.sqrt(alsoD2) };
}

/* Nearest named street at a world position, or null when farther
   than STREET_MAX_DIST from every centreline (off-network). At an
   intersection this is whichever centreline is closest — the
   tracker below is what suppresses crossing flicker. */
export function streetAt(x, z) {
  var hit = nearest(x, z, null);
  return hit ? { name: hit.street.name, id: hit.street.id } : null;
}

/* Settled-street tracker for the "turned onto X" toast.
   A different street becomes a candidate only while it is at
   least MARGIN metres closer than the current street (driving
   straight across an intersection, the crossing street beats the
   current one by that much for only ~2 m of travel), and it is
   adopted — changed=true, once — only after the car has travelled
   SETTLE_DIST metres with that candidate continuously winning.
   Clipping a corner, crossing, or flicking back to the current
   street clears the candidate. Going off-network keeps the last
   street and clears any candidate. */
export function createStreetTracker() {
  var current = null;              /* street row or null */
  var cand = null, candX = 0, candZ = 0;
  return {
    update: function (x, z) {
      var hit = nearest(x, z, current && current.id);
      if (!hit) {                  /* off-network: hold last */
        cand = null;
      } else if (!current) {       /* first street: adopt quietly */
        current = hit.street;
      } else if (hit.street.id === current.id) {
        cand = null;
      } else if (hit.dist > hit.alsoDist - MARGIN) {
        cand = null;               /* crossing, not turning */
      } else if (!cand || cand.id !== hit.street.id) {
        cand = hit.street; candX = x; candZ = z;
      } else if (Math.hypot(x - candX, z - candZ) >= SETTLE_DIST) {
        current = cand; cand = null;
        return { name: current.name, id: current.id, changed: true };
      }
      return { name: current ? current.name : null,
               id: current ? current.id : null, changed: false };
    },
  };
}
