/* js/systems/roadPatches.js — asphalt continuity patches under
   controlled junctions (Revision 23; reworked Revision 24).
   Audit (staging 63, user: "at all intersections theres gaps"):
   the imported asphalt is continuous, but three things read as
   gaps at every junction:
   1. Intersection pads are flat sheets (no side faces) coplanar
      with the lane asphalt (1.595 world) that were lifted
      +0.10 m — a floating slab with a straight 10 cm step edge
      and a see-through gap under it. Fixed in partMaterials.js
      (lift 0.025); pads are 74% of junction-disc area.
   2. THIS module's Rev 23 underlay interpolated corner heights
      across that step: cells spanning pad edge became flat-grey
      ramps sloping from pad-0.03 down over the lane — measured
      5.8% of patch area ABOVE the deck, ~144 m2 of visible
      untextured skirt per junction. Fixed below: cells whose
      corner heights are not planar (a step, not a slope) are
      flattened to the lowest corner, so the patch never rises
      over the lower surface; genuine slopes (bridge ramps) are
      planar and keep their shape.
   3. The patch was flat 0x37373b with default envMapIntensity
      next to textured PBR asphalt — any visible fill read as a
      different material. Now it uses the SHARED asphalt PBR
      material (deps.material, cloned for polygon offset) with
      world-space UVs at the road's own 4 m tile
      (roadMaterials applyWorldUVs: uv = world / tileMetres), so
      fill texture scale/rotation/env match the road exactly.
   Grid: 1 m cells in the junction box (r<=16 m, was 2 m/r15)
   so corner wedges on diagonals are covered finely, 2 m cells
   in approach corridors. Vertices sampled on the raycast
   ground index, 3 cm under the exact deck. Cells need >=2
   corners on road/pavement (no aprons over grass).
   Visual only: NOT in ground index or colliders — drivable
   surface unchanged, no step, no tyre snag.
   Depends on: trafficSignals registry, THREE. */

var PATCH_DROP = 0.03;
var TILE_METRES = 4.0; /* roadMaterials asphalt tileMetres */
var STEP_RESIDUAL = 0.03; /* quad non-planarity = height step */

export function createRoadPatches(deps) {
  deps = deps || {};
  var THREE = deps.THREE || globalThis.THREE;
  if (!THREE) throw new Error('roadPatches: THREE required');
  var signals = deps.signals;
  var ray = deps.ground && deps.ground.index
    ? deps.ground.index.raycastDown : null;
  var pos = [], uv = [];
  var counts = { cells: 0, filledCorners: 0, skipped: 0,
                 stepCells: 0, exact: !!ray };
  var material = patchMaterial(THREE, deps.material);
  if (!ray) { /* no exact index: no patches rather than wrong ones */
    var empty = new THREE.Mesh(new THREE.BufferGeometry(), material);
    empty.name = 'roadPatches';
    return { mesh: empty, counts: counts, triangles: 0 };
  }
  var hit = {}, sampleCache = new Map();
  function deckY(x, z, refY) {
    var key = Math.round(x * 4) + ',' + Math.round(z * 4) + ',' + refY;
    if (sampleCache.has(key)) return sampleCache.get(key);
    ray(x, z, refY, hit);
    var y = hit.hit ? hit.y : null;
    sampleCache.set(key, y);
    return y;
  }
  signals.registry().forEach(function (inter) {
    var refY = inter.y + 2.5;
    /* junction box grid (world-aligned, 1 m, r<=16 m) */
    for (var gx = -16; gx < 16; gx += 1) {
      for (var gz = -16; gz < 16; gz += 1) {
        if (Math.hypot(gx + 0.5, gz + 0.5) > 16) continue;
        cell([[inter.x + gx, inter.z + gz], [inter.x + gx + 1, inter.z + gz],
              [inter.x + gx + 1, inter.z + gz + 1], [inter.x + gx, inter.z + gz + 1]]);
      }
    }
    /* approach corridors d=14..32, s=-8..8 (inside the shoulder
         edge: wider corridors only sheeted over the lane/shoulder
         step along the whole approach, staging 63) */
    inter.approaches.forEach(function (app) {
      function pt(d, s) {
        return [inter.x + app.ux * d + app.rx * s,
                inter.z + app.uz * d + app.rz * s];
      }
      for (var d = 14; d < 32; d += 2) {
        for (var s = -8; s < 8; s += 2) {
          cell([pt(d, s), pt(d, s + 2), pt(d + 2, s + 2), pt(d + 2, s)]);
        }
      }
    });
    function cell(corners, depth) {
      depth = depth || 0;
      var ys = [], hits = 0, minY = Infinity, maxY = -Infinity;
      for (var i = 0; i < 4; i++) {
        var y = deckY(corners[i][0], corners[i][1], refY);
        ys.push(y);
        if (y !== null) { hits++; if (y < minY) minY = y; if (y > maxY) maxY = y; }
      }
      if (hits < 2) { counts.skipped++; return; }
      var f = ys.map(function (v) { return v === null ? minY : v; });
      /* Step test: a planar quad (flat or uniformly sloped, e.g.
         bridge ramp) satisfies y0+y2 == y1+y3. A cell spanning
         the pad/kerb step does not. Also probe the centre: a
         step edge crossing the cell interior (corners all on the
         high side, lane dipping through the middle) is invisible
         to corner tests but leaves patch sheet above the lane.
         Either way, subdivide (1 m -> 0.125 m) so the patch edge
         hugs the step; at max depth flatten to the lowest corner
         so no ramp rises over the lower road. */
      var residual = Math.abs((f[0] + f[2]) - (f[1] + f[3]));
      var cx = (corners[0][0] + corners[2][0]) / 2;
      var cz = (corners[0][1] + corners[2][1]) / 2;
      var cy = deckY(cx, cz, refY);
      var centreDip = cy !== null &&
        cy < (f[0] + f[1] + f[2] + f[3]) / 4 - 0.04;
      if ((residual > STEP_RESIDUAL || centreDip) && depth < 3) {
        var mid = function (a, b) {
          return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
        var e01 = mid(corners[0], corners[1]), e12 = mid(corners[1], corners[2]);
        var e23 = mid(corners[2], corners[3]), e30 = mid(corners[3], corners[0]);
        var c = [cx, cz];
        cell([corners[0], e01, c, e30], depth + 1);
        cell([e01, corners[1], e12, c], depth + 1);
        cell([c, e12, corners[2], e23], depth + 1);
        cell([e30, c, e23, corners[3]], depth + 1);
        return;
      }
      var step = residual > STEP_RESIDUAL || centreDip;
      if (step) counts.stepCells++;
      /* Flatten step leaves to the lowest surface in the cell,
         centre included — never sheet over the dipping lane. */
      var baseY = cy === null ? minY : Math.min(minY, cy);
      var order = [0, 1, 2, 0, 2, 3];
      for (var k = 0; k < 6; k++) {
        var m = order[k];
        var yv = step ? baseY : f[m];
        pos.push(corners[m][0], yv - PATCH_DROP, corners[m][1]);
        uv.push(corners[m][0] / TILE_METRES, corners[m][1] / TILE_METRES);
      }
      counts.cells++;
      counts.filledCorners += 4 - hits;
    }
  });
  var geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  geo.computeVertexNormals();
  var mesh = new THREE.Mesh(geo, material);
  mesh.name = 'roadPatches';
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return { mesh: mesh, counts: counts, triangles: pos.length / 9 };
}

/* Shared asphalt PBR if provided (clone: polygon offset must not
   leak into the road material; textures stay shared). Fallback
   flat colour = asphalt texture mean x AO (0.338/0.321/0.281
   sRGB x 0.805) with the road's roughness/env response. */
function patchMaterial(THREE, shared) {
  var mat = shared && shared.clone ? shared.clone() : shared;
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color: 0x45413a, roughness: 1.0, metalness: 0,
      envMapIntensity: 0.55 });
  }
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = 1;
  mat.polygonOffsetUnits = 1;
  return mat;
}
