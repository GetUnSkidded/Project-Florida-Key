/* js/systems/nightAdaptation.js — directional eye adaptation
   (Rev 26 staging 71). Night only, subtle, analytic: no frame
   readback. Known bright sources (street lamps, signal heads,
   the car's own headlights) are scored by how centrally they
   sit in the camera view, how far away they are, and whether
   they actually emit toward the camera. Facing a lit road
   (sources off-centre / behind) keeps a small exposure lift so
   the direction of travel reads brighter; turning to look INTO
   a headlight/lamp (source centred, emitting at the camera)
   pulls exposure down so the surroundings darken, like real
   eyes adapting. Darkening is faster than brightening.
   Applied as renderer.toneMappingExposure = base * factor,
   after timeCycle's applyLightingKeyframe; HUD/minimap are DOM
   and unaffected, sky backgroundIntensity is untouched (the
   Rev 19 black sky stays black — factor range is modest).
   Depends on: nothing (pure math; renderer duck-typed). */

export var NIGHT_ADAPTATION = {
  lift: 1.17,          /* exposure factor facing dark/lit road */
  glarePenalty: 0.42,  /* max pull-down looking into a source */
  minFactor: 0.76, maxFactor: 1.18,
  gateStart: 0.25,     /* street factor where adaptation fades in */
  centreCos: 0.25,     /* cos(view angle) below this: no glare */
  centrePower: 2,      /* centre weighting exponent */
  falloffM: 16,        /* source distance falloff scale, m */
  glareScale: 6,       /* summed load -> 0..1 normalisation */
  tauDarken: 0.45,     /* s: adapting to bright (fast) */
  tauBrighten: 1.15,   /* s: recovering to dark (slow) */
  updateEvery: 0.08    /* s between source re-scores (12.5 Hz) */
};

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function smooth(v) { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); }

/* Camera forward (-Z) from a quaternion {x,y,z,w}, pure. */
export function cameraForward(q) {
  if (!q) return { x: 0, y: 0, z: -1 };
  var x = q.x || 0, y = q.y || 0, z = q.z || 0, w = q.w || 0;
  return {
    x: -2 * (x * z + w * y),
    y: -2 * (y * z - w * x),
    z: 2 * (x * x + y * y) - 1
  };
}

/* Pure: 0..1 glare load in view. sources: [{x,y,z,intensity,
   fx?,fz?}] — fx/fz = horizontal emission facing (signals,
   headlights); omitted = omni (street lamps). A source behind
   the camera, far off-axis, or emitting away contributes ~0. */
export function estimateViewGlare(camPos, forward, sources, opts) {
  var o = opts || NIGHT_ADAPTATION;
  if (!camPos || !forward || !sources || !sources.length) return 0;
  var fl = Math.hypot(forward.x, forward.y, forward.z) || 1;
  var fx = forward.x / fl, fy = forward.y / fl, fz = forward.z / fl;
  var sum = 0;
  for (var i = 0; i < sources.length; i++) {
    var s = sources[i];
    var dx = s.x - camPos.x, dy = (s.y || 0) - (camPos.y || 0),
        dz = s.z - camPos.z;
    var dist = Math.hypot(dx, dy, dz);
    if (dist < 0.5 || dist > 220) continue;
    var cosView = (dx * fx + dy * fy + dz * fz) / dist;
    if (cosView <= o.centreCos) continue;
    var centre = Math.pow(
      smooth((cosView - o.centreCos) / (1 - o.centreCos)),
      o.centrePower);
    var emission = 1;
    if (s.fx !== undefined || s.fz !== undefined) {
      var hd = Math.hypot(dx, dz) || 1;
      var facing = -((s.fx || 0) * dx + (s.fz || 0) * dz) / hd;
      emission = smooth((facing - 0.1) / 0.9);
      if (emission <= 0) continue;
    }
    var atten = 1 / (1 + Math.pow(dist / o.falloffM, 2));
    sum += (s.intensity || 1) * centre * emission * atten;
  }
  return 1 - Math.exp(-sum / o.glareScale);
}

/* Pure: target exposure factor. Day (street ~0) = exactly 1,
   so daytime/sunset grade is unchanged. */
export function adaptationTarget(night, glare, opts) {
  var o = opts || NIGHT_ADAPTATION;
  var gate = smooth(((night || 0) - o.gateStart) / (1 - o.gateStart));
  var f = 1 + gate * ((o.lift - 1) - o.glarePenalty * clamp(glare || 0, 0, 1));
  return clamp(f, o.minFactor, o.maxFactor);
}

/* createNightAdaptation({renderer, getSources})
   getSources() -> source array (cached by caller; may include a
   mutated dynamic headlight entry). update(dt, camera,
   {baseExposure, streetLevel, enabled}) sets exposure and
   returns {factor, glare, target}. */
export function createNightAdaptation(deps) {
  deps = deps || {};
  var renderer = deps.renderer || null;
  var getSources = deps.getSources || function () { return []; };
  var factor = 1, glare = 0, target = 1, timer = 0;

  return {
    update: function (dt, camera, opts) {
      opts = opts || {};
      var step = clamp(Number(dt) || 0, 0, 0.1);
      timer -= step;
      if (timer <= 0 && camera && camera.position) {
        timer = NIGHT_ADAPTATION.updateEvery;
        glare = opts.enabled === false ? 0 : estimateViewGlare(
          camera.position, cameraForward(camera.quaternion),
          getSources());
      }
      target = opts.enabled === false ? 1
        : adaptationTarget(opts.streetLevel, glare);
      var tau = target < factor ? NIGHT_ADAPTATION.tauDarken
                                : NIGHT_ADAPTATION.tauBrighten;
      factor += (target - factor) * (1 - Math.exp(-step / tau));
      factor = clamp(factor, NIGHT_ADAPTATION.minFactor,
                     NIGHT_ADAPTATION.maxFactor);
      if (renderer && opts.baseExposure > 0)
        renderer.toneMappingExposure = opts.baseExposure * factor;
      return { factor: factor, glare: glare, target: target };
    },
    getFactor: function () { return factor; },
    getGlare: function () { return glare; },
    reset: function () { factor = 1; glare = 0; target = 1; timer = 0; }
  };
}
