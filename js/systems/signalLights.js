/* js/systems/signalLights.js — real light emission from lit
   traffic signals onto the ground and the car.
   One pooled SpotLight per signal APPROACH (not per head: the
   232 heads share 63 approaches, one display phase each),
   assigned to the nearest approaches to the camera. The spot
   sits at the movement's highest head and aims back toward
   its lane centre at the stop line — the direction a real
   signal throws its light — so the asphalt pool lands in
   front of the signal and a car stopped at the line gets
   the phase colour on its paint/roof. Clusters are per
   MOVEMENT (65, left-first 80): turn cluster emits
   movements.left colour, through cluster
   movements.through — turn green first (through red),
   then through green (turn red), never both green. Night
   strong, day subtle, driven by the same
   street-light factor as the glare halos.
   Perf: POOL spotlights, no shadows, fixed count created
   once (no per-frame allocation, no light-count changes for
   the shader). Existing rig: hemi + ambient + sun + car
   2 spots + 1 point = 6 lights; this adds POOL (6) = 12.
   Identical on WebGPU/WebGL2 (plain THREE lights, same as
   carLights). Assignment re-evaluates 4x/s with incumbent
   hysteresis; slots fade out in place before moving and
   fade in at the new approach, so pools never pop. Phase
   colour crossfades ~0.15 s.
   Depends on: trafficFurniture heads + trafficSignals
   getState, global THREE (injectable). */

export var SIGNAL_LIGHTS = {
  pool: 6,                 /* pooled spotlights */
  range: 125,               /* m: approaches considered */
  hysteresis: 1.3,         /* incumbent distance bonus */
  reassignEvery: 0.25,     /* s */
  fadeRate: 2.8,           /* level/s in+out (~0.36 s) */
  colourRate: 7,           /* rgb lerp /s */
  distance: 88,            /* spot cutoff m */
  angle: 0.80,             /* rad half-angle (~46 deg) */
  penumbra: 1.0,           /* fully soft edge = pool, no disc */
  decay: 1.55,
  aimAhead: 20,            /* m toward entry lanes from head */
  dayIntensity: 5,         /* candela-ish, subtle in daylight */
  nightIntensity: 82,      /* Rev26, under 115 cd headlights */
  phaseScale: { red: 1.0, yellow: 1.15, green: 0.9 }
};
export var SIGNAL_LIGHT_COLOURS = {
  red: [1.0, 0.10, 0.06], yellow: [1.0, 0.60, 0.08],
  green: [0.15, 1.0, 0.40]
};

/* Pure: spot intensity for a phase at a night factor 0..1.
   Day subtle (5), night strong (55), smooth in between. */
export function signalLightIntensity(night, phase) {
  var L = SIGNAL_LIGHTS;
  var n = Math.min(1, Math.max(0, night || 0));
  var base = L.dayIntensity + (L.nightIntensity - L.dayIntensity) * n;
  return base * (L.phaseScale[phase] || 1);
}

/* Pure: group furniture heads into one cluster per approach
   MOVEMENT (turn/through; heads without movement = through).
   Representative = highest head of that movement; aim point =
   that movement's lane centre at the stop line (registry
   laneCentres inner=left, outer=through), falling back to
   head + facing*aimAhead at deck height. */
export function clusterSignalHeads(heads) {
  var byKey = {}, out = [];
  (heads || []).forEach(function (h) {
    var movement = h.movement === 'turn' ? 'turn' : 'through';
    var key = h.inter.id + ':' + h.app.index + ':' + movement;
    var c = byKey[key];
    if (!c) {
      c = byKey[key] = { key: key, inter: h.inter, app: h.app,
        movement: movement,
        x: h.x, y: h.y, z: h.z, fx: h.fx, fz: h.fz };
      out.push(c);
    } else if (h.y > c.y) { c.x = h.x; c.y = h.y; c.z = h.z; }
  });
  out.forEach(function (c) {
    var lane = c.app.laneCentres &&
      c.app.laneCentres[c.movement === 'turn' ? 0 : 1];
    c.aimX = lane ? lane.x : c.x + c.fx * SIGNAL_LIGHTS.aimAhead;
    c.aimY = c.inter.y;
    c.aimZ = lane ? lane.z : c.z + c.fz * SIGNAL_LIGHTS.aimAhead;
  });
  return out;
}

/* Pure: which approach keys get a pooled light. Nearest
   first; incumbents keep their slot unless a challenger is
   hysteresis-times closer, so driving past a junction does
   not thrash assignments. Returns up to poolSize keys. */
export function chooseSignalClusters(clusters, cam, poolSize, incumbents) {
  var inc = {};
  (incumbents || []).forEach(function (k) { if (k) inc[k] = true; });
  return (clusters || [])
    .map(function (c) {
      var d = Math.hypot(cam.x - c.x, cam.y - c.y, cam.z - c.z);
      return { key: c.key, d: d,
        score: inc[c.key] ? d / SIGNAL_LIGHTS.hysteresis : d };
    })
    .filter(function (e) { return e.d <= SIGNAL_LIGHTS.range; })
    .sort(function (a, b) { return a.score - b.score; })
    .slice(0, poolSize)
    .map(function (e) { return e.key; });
}

/* createSignalLights({THREE?, heads, signals})
   -> {group, update(dt, camera, streetLevel), slots} */
export function createSignalLights(deps) {
  deps = deps || {};
  var THREE = deps.THREE || globalThis.THREE;
  if (!THREE) throw new Error('signalLights: THREE required');
  var signals = deps.signals;
  var clusters = clusterSignalHeads(deps.heads);
  var byKey = {};
  clusters.forEach(function (c) { byKey[c.key] = c; });
  var group = new THREE.Group(); group.name = 'signalLights';

  var slots = [];
  for (var i = 0; i < SIGNAL_LIGHTS.pool; i++) {
    var spot = new THREE.SpotLight(0xffffff, 0,
      SIGNAL_LIGHTS.distance, SIGNAL_LIGHTS.angle,
      SIGNAL_LIGHTS.penumbra, SIGNAL_LIGHTS.decay);
    spot.castShadow = false;
    group.add(spot); group.add(spot.target);
    slots.push({ spot: spot, key: null, cluster: null,
      level: 0, rgb: [1, 1, 1], phase: null });
  }
  var desired = [], timer = 0;

  function phaseOf(cluster) {
    if (!signals) return 'red';
    var st = signals.getState(cluster.inter.id, cluster.app.index,
      cluster.movement === 'turn' ? 'left' : 'through');
    return st ? st.phase : 'red';
  }
  function assign(slot, cluster) {
    slot.key = cluster.key; slot.cluster = cluster; slot.level = 0;
    slot.phase = phaseOf(cluster);
    slot.rgb = SIGNAL_LIGHT_COLOURS[slot.phase].slice();
    slot.spot.position.set(cluster.x, cluster.y, cluster.z);
    slot.spot.target.position.set(cluster.aimX, cluster.aimY, cluster.aimZ);
    if (slot.spot.target.updateMatrixWorld) slot.spot.target.updateMatrixWorld();
  }

  return {
    group: group, slots: slots, clusters: clusters,
    update: function (dt, camera, streetLevel) {
      if (!camera) return;
      var night = Math.min(1, Math.max(0, streetLevel || 0));
      timer -= dt;
      if (timer <= 0) {
        timer = SIGNAL_LIGHTS.reassignEvery;
        desired = chooseSignalClusters(clusters, camera.position,
          SIGNAL_LIGHTS.pool,
          slots.map(function (s) { return s.key; }));
      }
      var want = {};
      desired.forEach(function (k) { want[k] = true; });
      /* freed slots (faded out / never used) take pending keys */
      slots.forEach(function (slot) {
        if (slot.key && want[slot.key]) return;
        if (slot.level > 0.02) return;      /* still fading out */
        var taken = {};
        slots.forEach(function (s) { if (s.key) taken[s.key] = true; });
        var next = desired.filter(function (k) { return !taken[k]; })[0];
        if (next) assign(slot, byKey[next]);
        else { slot.key = null; slot.cluster = null; }
      });
      slots.forEach(function (slot) {
        var target = (slot.key && want[slot.key]) ? 1 : 0;
        var step = SIGNAL_LIGHTS.fadeRate * dt;
        slot.level += Math.max(-step, Math.min(step, target - slot.level));
        if (!slot.cluster) { slot.spot.intensity = 0; return; }
        slot.phase = phaseOf(slot.cluster);
        var wantRgb = SIGNAL_LIGHT_COLOURS[slot.phase] ||
          SIGNAL_LIGHT_COLOURS.red;
        var k = Math.min(1, SIGNAL_LIGHTS.colourRate * dt);
        for (var j = 0; j < 3; j++)
          slot.rgb[j] += (wantRgb[j] - slot.rgb[j]) * k;
        slot.spot.color.setRGB(slot.rgb[0], slot.rgb[1], slot.rgb[2]);
        slot.spot.intensity =
          signalLightIntensity(night, slot.phase) * slot.level;
      });
    }
  };
}
