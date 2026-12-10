/* js/systems/buildingAssign.js — assign real building meshes
   to grey-blockout placements (Rev 33 staging 98). Pure, no
   THREE: seeded, deterministic. Fit policy per plot (w x d
   footprint, h massing height, all metres): scale X/Z to fill
   the footprint exactly (collider = plot box, unchanged),
   scale Y toward the massing height but clamped to
   [0.6, 1.45] x the footprint scale so storeys never squash
   or stretch absurdly. A candidate is rejected when its
   footprint aspect would distort  >1.75x or the clamped height
   lands outside [0.35, 1.7] (low motel/diner meshes sit
   well under their massing height, correctly vs the car) x plot height; if no candidate
   fits, the plot keeps its grey blockout (fill what we can).
   Front = mesh +Z rotated by the placement angle, which the
   blockout already aims at the street. Parking/driveway/
   sidewalk sitework is untouched: commercial/hotel plots keep
   their front pads + aprons, houses their side driveways,
   downtown its shared lots, the 33 parking lots stay lots.
   Depends on: js/data/buildingData.js. */

import { MESH_DIMS, TYPE_MESHES, TINTS, TINT_FAMILY, MIRROR_OK }
  from '../data/buildingData.js';

function rng(seed) {
  var s = seed >>> 0;
  return function () {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function fitMesh(key, b) {
  var m = MESH_DIMS[key];
  if (!m) return null;
  var sx = b.w / m[0], sz = b.d / m[1];
  var aspect = Math.max(sx, sz) / Math.min(sx, sz);
  if (aspect > 1.75) return null;
  var sxz = Math.sqrt(sx * sz);
  var sy = Math.max(0.6 * sxz, Math.min(1.45 * sxz, b.h / m[2]));
  var placedH = m[2] * sy;
  if (placedH < 0.35 * b.h || placedH > 1.7 * b.h) return null;
  return { key: key, sx: sx, sy: sy, sz: sz, placedH: placedH,
           aspect: aspect };
}

export function assignBuildings(buildings, seed) {
  var rand = rng(seed === undefined ? 20261209 : seed);
  var out = new Map(), stats = { filled: 0, grey: 0, byKey: {}, byType: {} };
  var lastKeyByZone = {};
  buildings.forEach(function (b) {
    if (b.type === 'parking') return; /* lots stay sitework */
    var cands = (TYPE_MESHES[b.type] || [])
      .map(function (k) { return fitMesh(k, b); })
      .filter(Boolean);
    if (!cands.length) {
      stats.grey++;
      stats.byType[b.type] = stats.byType[b.type] || { filled: 0, grey: 0 };
      stats.byType[b.type].grey++;
      return;
    }
    /* weighted pick, avoid repeating the previous mesh on the
       same street/zone run so frontages don't clone */
    var pool = cands.filter(function (c) {
      return c.key !== lastKeyByZone[b.zone] || cands.length === 1;
    });
    var pick = pool[Math.floor(rand() * pool.length)];
    lastKeyByZone[b.zone] = pick.key;
    var fam = TINT_FAMILY[pick.key];
    var tint = fam ? TINTS[fam][Math.floor(rand() * TINTS[fam].length)]
                   : [1, 1, 1];
    var mirror = MIRROR_OK[pick.key] && rand() < 0.5;
    out.set(b.id, {
      id: b.id, key: pick.key, type: b.type, zone: b.zone,
      x: b.x, z: b.z, y: b.baseY + 0.2, angle: b.angle,
      sx: pick.sx * (mirror ? -1 : 1), sy: pick.sy, sz: pick.sz,
      placedW: b.w, placedD: b.d, placedH: pick.placedH, tint: tint
    });
    stats.filled++;
    stats.byKey[pick.key] = (stats.byKey[pick.key] || 0) + 1;
    stats.byType[b.type] = stats.byType[b.type] || { filled: 0, grey: 0 };
    stats.byType[b.type].filled++;
  });
  return { assignments: out, stats: stats };
}
