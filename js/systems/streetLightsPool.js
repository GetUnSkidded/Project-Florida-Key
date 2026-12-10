/* js/systems/streetLightsPool.js — pooled REAL point lights
   on the nearest street lamps (Rev 26 staging 71, split from
   lightGlare.js for the 300-line rule). Halo/pool decals alone
   don't light buildings or the car; 4 fixed shadowless point
   lights on the nearest lamp positions give real range at
   night for a fixed shader light count (rig 12 + 4 = 16).
   Rev33 (96): distance-weighted slots (streetLampWeights) —
   weight reaches 0 exactly where a lamp leaves the pool, so
   reassignment crossfades with no sequential-fade dip.
   Rev34 (103): pool 4->6. Lamps are PAIRS every ~14.3 m, so
   4 = 2 pairs: under a pair the other pair ties for slots
   3-4 with the pair beyond, their weights collapse to ~0,
   and ground illuminance at the CAR (5.6 m ahead of the
   camera 96 measured under) oscillated local min/max 0.49,
   road 35 m ahead got ~7% of all-lamps illuminance — the
   bright-bubble/patchy road the user still saw. 6 = 3 pairs
   (boundary pair ~29 m out, weights stay up) + fadeBand
   10->24 / decay 0.5->0.25 flattening the spatial field:
   car local min/max 0.49->0.77, +35 m 0.43->0.76 and
   median 0.27->0.44 at 16 m/s on real rows, mean at the
   car unchanged. Depends on: global THREE (injectable). */

export var STREET_LIGHTS_POOL = {
  pool: 6, range: 160,         /* Rev34 (103): 3 lamp pairs, not 2 */
  intensity: 1.89,              /* candela-ish at full night: 6 slots
                                  x flatter decay, mean at the car
                                  matched to Rev33 (2.51 both) */
  distance: 200, decay: 0.25,  /* cutoff + falloff (was 200 / 0.5):
                                  flatter, so road ahead and the
                                  midway point lift vs under-lamp */
  fadeBand: 24,                /* m: weight taper vs 7th lamp */
  hysteresis: 1.25,            /* chooseStreetLamps only (compat) */
  fadeStep: 0.25               /* emergency fade per update call,
                                  only if a slot must vacate while
                                  still lit (teleport/init) */
};
/* Rev30 (85): decay 1.8->1.15, cutoff 44->120 m, intensity
   30->9. Rev31 (91): decay 0.7 / cutoff 160 / intensity 4.2.
   Rev32 (94): user clarified the radius they meant is THIS
   scene-brightening system, not the ground pool decal (the
   Rev31 decal enlargement oranged the whole floor; reverted
   in lightGlare.js). Flatten again: decay 0.7->0.5, cutoff
   160->200, intensity 4.2->3.0 keeps 6 m illuminance ~flat
   (1.20->1.22, no hotspot) while 15 m 0.63->0.77,
   30 m 0.39->0.55, 60 m 0.23->0.38, 100 m 0.12->0.26.
   Lamp-row ground sum (4 nearest, incidence cos): under
   2.64->2.83, midway 2.18->2.45, min/max 0.82->0.86.
   Pool stays 4 (no extra shader lights); colour desaturated
   in lightGlare (realLightColor) so reach != orange wash.
   Night adaptation is NOT this system: it darkens exposure
   looking INTO lamps, so its radius was left alone.
   Rev33 (96) flicker root cause: assignment re-evaluated
   every 15 frames and a slot had to fade OUT (17 frames at
   fadeStep 0.06), wait for the next assignment tick, then
   fade IN (17 frames) — sequential, never overlapping. Lamp
   pairs pass every ~14.3 m, so at 16 m/s a swap takes up to
   ~0.8 s of the 0.9 s between pairs: slots were almost
   always mid-fade. Measured on a real lamp row (1,226-lamp
   field): ground illuminance vs instant nearest-4 ideal =
   mean 0.62, min 0.24, 90% of frames <0.9 at 16 m/s.
   Weighted slots: mean 0.99 of ideal, min/max along the row
   0.92 (ideal itself 0.82), max step 0.29% per 0.1 m. */

/* Pure: THREE point-light illuminance at dist (full night,
   slot faded in): pow(saturate(1-(d/cutoff)^4),2)/d^decay
   x intensity. Unit-tested curve, no THREE needed. */
export function streetLightIlluminance(dist, opts) {
  var o = opts || STREET_LIGHTS_POOL;
  if (!(dist > 0) || dist >= o.distance) return 0;
  var taper = 1 - Math.pow(dist / o.distance, 4);
  return o.intensity * taper * taper / Math.pow(dist, o.decay);
}

function smooth(v) {
  v = v < 0 ? 0 : v > 1 ? 1 : v;
  return v * v * (3 - 2 * v);
}

/* Pure: which lamp indices get a real light. Nearest first,
   incumbents keep slots unless a challenger is hysteresis-
   times closer. */
export function chooseStreetLamps(positions, camPos, poolSize,
                                  incumbents, opts) {
  var o = opts || STREET_LIGHTS_POOL;
  var inc = {};
  (incumbents || []).forEach(function (i) { if (i >= 0) inc[i] = true; });
  return (positions || []).map(function (p, i) {
    var d = Math.hypot(p.x - camPos.x, p.y - camPos.y, p.z - camPos.z);
    return { i: i, d: d, score: inc[i] ? d / o.hysteresis : d };
  }).filter(function (e) { return e.d <= o.range; })
    .sort(function (a, b) { return a.score - b.score; })
    .slice(0, poolSize)
    .map(function (e) { return e.i; });
}

/* Pure: nearest poolSize lamps with CONTINUOUS weights.
   w_i = smooth((dNext - d_i) / fadeBand), dNext = distance
   of the first lamp NOT in the pool (range if none), then
   normalised so the nearest lamp is ~full (dense clusters
   where even d_1 is close to dNext stay lit). A lamp at the
   pool boundary has d_i = dNext, hence w = 0: slots only
   ever change lamp at zero level, and the incoming lamp's
   weight grows from 0 as it approaches — an overlapping
   crossfade every frame, no hysteresis, no assignment tick.
   Single pass, top-(poolSize+1) by squared distance. */
export function streetLampWeights(positions, camPos, poolSize,
                                  opts) {
  var o = opts || STREET_LIGHTS_POOL;
  var keep = poolSize + 1, range2 = o.range * o.range, top = [];
  for (var i = 0; i < (positions || []).length; i++) {
    var p = positions[i];
    var dx = p.x - camPos.x, dy = p.y - camPos.y, dz = p.z - camPos.z;
    var d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > range2) continue;
    var j = top.length;
    if (j === keep && d2 >= top[j - 1].d2) continue;
    while (j > 0 && top[j - 1].d2 > d2) j--;
    top.splice(j, 0, { index: i, d2: d2 });
    if (top.length > keep) top.length = keep;
  }
  var dNext = top.length > poolSize
    ? Math.sqrt(top[poolSize].d2) : o.range;
  var out = top.slice(0, poolSize).map(function (e) {
    var d = Math.sqrt(e.d2);
    return { index: e.index, dist: d,
      weight: smooth((dNext - d) / o.fadeBand) };
  });
  if (out.length) {
    var norm = Math.max(out[0].weight, 0.55);
    out.forEach(function (e) {
      e.weight = Math.min(1, e.weight / norm); });
  }
  return out;
}

/* createStreetLightsPool({THREE?, positions, color, ...opts})
   -> {slots, update(camPos, level01), setOff(), dispose()}
   Caller adds each slot.light to the scene/group and calls
   update per frame (weights re-evaluate every call). */
export function createStreetLightsPool(deps) {
  deps = deps || {};
  var THREE = deps.THREE || globalThis.THREE;
  var o = {}, k;
  for (k in STREET_LIGHTS_POOL) o[k] = STREET_LIGHTS_POOL[k];
  for (k in deps) if (k in o) o[k] = deps[k];
  var positions = deps.positions || [];
  var slots = [];
  if (THREE && THREE.PointLight) {
    for (var i = 0; i < o.pool; i++) {
      var pl = new THREE.PointLight(deps.color || 0xffd9b3, 0,
        o.distance, o.decay);
      pl.castShadow = false;
      slots.push({ light: pl, index: -1, level: 0 });
    }
  }
  return {
    slots: slots,
    /* Per frame: weights are a continuous function of camPos,
       so slot level = weight directly (no fade lag). A slot
       whose lamp left the pool was already at ~0 weight, so
       it can move to the incoming lamp (also ~0) instantly. */
    update: function (camPos, level01) {
      if (!slots.length || !camPos) return;
      var desired = streetLampWeights(positions, camPos,
        slots.length, o);
      var want = {};
      desired.forEach(function (e) { want[e.index] = e.weight; });
      var taken = {};
      slots.forEach(function (slot) {
        if (slot.index >= 0 && slot.index in want) {
          slot.level = want[slot.index];
          taken[slot.index] = true;
        }
      });
      slots.forEach(function (slot) {
        if (slot.index >= 0 && slot.index in want) return;
        var next = desired.filter(function (e) {
          return !taken[e.index]; })[0];
        if (next && slot.level <= 0.02) {
          slot.index = next.index;
          slot.level = next.weight;
          taken[next.index] = true;
          var p = positions[slot.index];
          slot.light.position.set(p.x, p.y - 0.3, p.z);
        } else {
          /* Still lit but unwanted (teleport/init only: in
             continuous driving weight reaches 0 first). */
          slot.level = Math.max(0, slot.level - o.fadeStep);
          if (!next && slot.level === 0) slot.index = -1;
        }
      });
      var night = smooth(level01 || 0);
      slots.forEach(function (slot) {
        slot.light.intensity = o.intensity * night * slot.level;
      });
    },
    setOff: function () {
      slots.forEach(function (s) { s.light.intensity = 0; });
    },
    dispose: function () {
      slots.forEach(function (s) {
        if (s.light.dispose) s.light.dispose();
        if (s.light.removeFromParent) s.light.removeFromParent();
      });
    }
  };
}
