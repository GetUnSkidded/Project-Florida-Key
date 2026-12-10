/* js/systems/tyreSlip.js — per-wheel tyre slip estimation for
   the smoke + skid-mark effects (pure math, no THREE, no DOM).
   The physics model has no per-wheel tyre model (velocity-vector
   + lateral grip decay in vehiclePhysics.js), so slip is
   ESTIMATED from the signals that exist, generically, so the
   sibling burnout work can feed exact values later without the
   effects changing:

   sample = {
     speed,          // carState.speed (forward m/s, signed)
     lateralSpeed,   // carState.lateralSpeed (m/s, +local x)
     yawRate, steer, // carState
     throttle, brake, handbrake,   // 0..1 / bool, getDriveInput()
     grounded, surface,            // carState ('road'|'grass'|...)
     burnout,        // OPTIONAL sibling: bool or 0..1 intensity
     rearSlip,       // OPTIONAL sibling: 0..1 rear longitudinal slip
     wheelSlip,      // OPTIONAL sibling: [0..1 x4] exact, wins
     vx, vz, heading // optional, for smoke drift velocity
   }
   Wheel order matches suspension/vehicle.js everywhere:
   0:(+x,+z) 1:(-x,+z) 2:(+x,-z) 3:(-x,-z), +z = nose.
   Output per wheel: intensity 0..1 (0 = gripping, no effects),
   plus the components so callers can tell burnout from drift.
   Depends on: nothing. */

export var TYRE_SLIP_DEFAULTS = {
  /* lateral slip speed (m/s at the axle) where smoke/marks
     start, and where they reach full intensity. Normal cornering
     in this physics peaks ~1.5 m/s lateral; handbrake drift
     runs 4-9 m/s. */
  lateralStart: 2.1, lateralFull: 6.5,
  /* handbrake at speed locks the rears: rear intensity floor
     ramps in between these road speeds (m/s). */
  handbrakeStartSpeed: 3, handbrakeFullSpeed: 11,
  handbrakeRear: 0.85,
  /* hard launch wheelspin estimate (until sibling feeds exact):
     full throttle below this speed spins the rears a little. */
  launchSpeed: 5.5, launchRear: 0.45,
  /* front tyres smoke less than rears in a drift (less load
     transfer onto them once sliding, and it reads better). */
  frontFactor: 0.55,
  /* surfaces that take rubber / make white smoke. Grass/sand
     kick dirt, not tyre smoke — no effects there. */
  smokeSurfaces: { road: 1 },
  markSurfaces: { road: 1 }
};

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function ramp(v, a, b) { return clamp01((v - a) / (b - a)); }
function smooth(v) { v = clamp01(v); return v * v * (3 - 2 * v); }

/* computeWheelSlip(sample, dims?, opts?) -> {
     wheels: [{intensity, lateral, longitudinal, front} x4],
     max, burnout (0..1 resolved), active (any intensity > 0.02)
   }
   dims: {wheelbase} — only used for yaw-rate axle slip. */
export function computeWheelSlip(sample, dims, opts) {
  var o = {}, k;
  for (k in TYRE_SLIP_DEFAULTS) o[k] = TYRE_SLIP_DEFAULTS[k];
  if (opts) for (k in opts) o[k] = opts[k];
  sample = sample || {};
  var wheelbase = (dims && dims.wheelbase) || 2.25;
  var vf = Number(sample.speed) || 0;
  var vl = Number(sample.lateralSpeed) || 0;
  var yaw = Number(sample.yawRate) || 0;
  var grounded = sample.grounded !== false;
  var surface = sample.surface || 'road';
  var burnout = sample.burnout === true ? 1 : clamp01(Number(sample.burnout) || 0);
  var rearSlip = clamp01(Number(sample.rearSlip) || 0);
  var exact = Array.isArray(sample.wheelSlip) ? sample.wheelSlip : null;

  var wheels = [], max = 0;
  for (var i = 0; i < 4; i++) {
    var front = i < 2;
    var intensity = 0, lateral = 0, longitudinal = 0;
    if (grounded) {
      /* lateral slip speed at this axle: body lateral velocity
         plus yaw rotation sweeping the axle sideways. */
      var axleVl = vl + (front ? 1 : -1) * yaw * wheelbase / 2;
      lateral = smooth(ramp(Math.abs(axleVl), o.lateralStart, o.lateralFull));
      if (front) lateral *= o.frontFactor;
      if (!front) {
        if (sample.handbrake)
          longitudinal = Math.max(longitudinal,
            o.handbrakeRear * ramp(Math.abs(vf), o.handbrakeStartSpeed, o.handbrakeFullSpeed));
        if ((Number(sample.throttle) || 0) > 0.7 && Math.abs(vf) < o.launchSpeed)
          longitudinal = Math.max(longitudinal,
            o.launchRear * (1 - Math.abs(vf) / o.launchSpeed) * (Number(sample.throttle) || 0));
        longitudinal = Math.max(longitudinal, rearSlip, burnout);
      }
      intensity = Math.max(lateral, longitudinal);
      if (exact) intensity = clamp01(Number(exact[i]) || 0);
      if (!o.smokeSurfaces[surface] && !o.markSurfaces[surface]) intensity = 0;
    }
    wheels.push({ intensity: intensity, lateral: lateral,
      longitudinal: longitudinal, front: front });
    if (intensity > max) max = intensity;
  }
  return { wheels: wheels, max: max, burnout: burnout,
    active: max > 0.02, surface: surface, grounded: grounded };
}

/* World positions of the four contact patches.
   carState: {x,z,heading}; info: suspension info {wheelY[4],
   contacts[4]} or null; dims {track,wheelbase}.
   y = ground height at that wheel (deck/terrain), so skid
   segments laid between successive positions follow ramps. */
export function wheelWorldPositions(carState, info, dims) {
  var track = (dims && dims.track) || 1.29;
  var wheelbase = (dims && dims.wheelbase) || 2.25;
  var fx = Math.sin(carState.heading), fz = Math.cos(carState.heading);
  var lx = fz, lz = -fx; /* local +x axis in world (vehiclePhysics) */
  var local = [[track / 2, wheelbase / 2], [-track / 2, wheelbase / 2],
               [track / 2, -wheelbase / 2], [-track / 2, -wheelbase / 2]];
  return local.map(function (p, i) {
    return {
      x: carState.x + lx * p[0] + fx * p[1],
      z: carState.z + lz * p[0] + fz * p[1],
      y: info && info.wheelY ? info.wheelY[i] : (carState.y || 0),
      contact: !info || !info.contacts || !!info.contacts[i],
      front: i < 2
    };
  });
}
