/* js/systems/gearing.js — GTA V-style endless gearing + power curve.
   Pure math, no THREE, no imports: shared by vehiclePhysics.js
   (engine force + shift torque cut) and engineAudio.js (gear
   selection + RPM sawtooth for RevForge) so physics, sound and
   HUD gear number can never disagree.

   THE GTA MODEL (user request): no fixed top gear and no hard
   rev-limiter wall. Acceleration decays asymptotically toward a
   top speed just above the Rev 16 ~50 mph cap; the car reaches
   ~45 mph reasonably, ~48-50 slowly, then creeps +1 mph at a
   time on long straights. Gear shifts keep occurring forever:
   shift speeds converge geometrically toward an asymptote, so
   each successive gear spans less speed but — because accel is
   decaying — takes LONGER in time than the one before.

   POWER CURVE (net accel, flat road, full throttle):
     HEAVY BOAT CAR (Rev 22): launch accel 15.5 -> 7.0 m/s^2
     (plus throttle tip-in ramp in driveForces.js) and tail
     softened tailC 0.026 -> 0.020; asymptote UNCHANGED.
     v <= 15.65 m/s (35 mph): 7.0*(1-v/38) - drag
     above: smoothstep blend into a power-law tail
       a = tailC * (vInf - v)^tailP ,  vInf = 24.2 m/s (54.1 mph)
     Measured through shipped physics (shift cuts + ramp):
     see tests/gearing.test.mjs / staging 55 INTEGRATION.md
     (Rev 21 was 0-30 1.25 s, 0-50 9.5 s).
   Engine force = net + aero drag, tapered to zero above vInf
   so downhill terminal speed stays drag/slope-limited. */

export var GEARING_DEFAULTS = {
  /* Shift-out speeds (m/s) for gears 1-4: identical to Rev 16
     (0.92 x gearTopSpeeds [6.5,10.5,15,19.5]) so low-gear
     shift points, sound and feel are unchanged. */
  baseShiftSpeeds: [5.98, 9.66, 13.8, 17.94],
  /* Gears 5+: shift speed converges to this asymptote (52.7 mph)
     by shiftDecay per gear: 20.07, 21.39, 22.21, 22.72, 23.04,
     23.23, 23.35 ... m/s (44.9, 47.9, 49.7, 50.8, 51.5 mph).
     Gear count is unbounded — HUD shows 6,7,8,9,... */
  shiftAsymptote: 23.55,
  shiftDecay: 0.62,
  /* RPM sawtooth: within a gear, rpm fraction runs floor->0.92
     of the idle..redline span. Floor rises with gear so high-gear
     shifts still drop ~1000 rpm (5580 -> ~4530) even though the
     speed span is tiny — the GTA fake that keeps shifts audible. */
  rpmFloorFrac: [0, 0, 0.55, 0.62, 0.70, 0.72], /* index = gear */
  rpmFloorHigh: 0.72,
  rpmShiftFrac: 0.92,
  /* Power curve (see header). */
  engineAccel: 7.0, taperRef: 38, /* Rev 22 heavy launch (was 15.5) */ dragCoef: 0.0038,
  blendStart: 15.65, blendWidth: 3.5,
  vInf: 24.2, tailC: 0.020, tailP: 2.8, /* Rev 22 tail (was 0.026) */
  /* Shift torque cut (physics): brief GTA-style power dip. */
  shiftCutS: 0.12, shiftCutFactor: 0.4
};

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function cfgOf(cfg) {
  if (!cfg) return GEARING_DEFAULTS;
  var out = {}, k;
  for (k in GEARING_DEFAULTS) out[k] = GEARING_DEFAULTS[k];
  for (k in cfg) out[k] = cfg[k];
  return out;
}

/* Speed (m/s) at which `gear` shifts UP into gear+1. */
export function shiftOutSpeed(gear, cfg) {
  cfg = cfgOf(cfg);
  if (gear <= cfg.baseShiftSpeeds.length) return cfg.baseShiftSpeeds[gear - 1];
  var last = cfg.baseShiftSpeeds[cfg.baseShiftSpeeds.length - 1];
  return cfg.shiftAsymptote -
    (cfg.shiftAsymptote - last) * Math.pow(cfg.shiftDecay, gear - cfg.baseShiftSpeeds.length);
}
/* Speed at which `gear` was entered from below (0 for 1st). */
export function shiftInSpeed(gear, cfg) {
  return gear <= 1 ? 0 : shiftOutSpeed(gear - 1, cfg);
}
/* Speed below which `gear` shifts DOWN (hysteresis so braking /
   coasting walks down the box without hunting). */
export function downshiftSpeed(gear, cfg) {
  var lo = shiftInSpeed(gear, cfg), hi = shiftOutSpeed(gear, cfg);
  return lo - Math.max(0.9, 0.3 * (hi - lo));
}
/* Gear selection with hysteresis. Unbounded above. */
export function selectGear(current, speed, cfg) {
  var g = Math.max(1, Math.floor(current) || 1);
  while (speed > shiftOutSpeed(g, cfg) && g < 99) g++;
  while (g > 1 && speed < downshiftSpeed(g, cfg)) g--;
  return g;
}
/* RPM as a fraction of idle..redline span for gear+speed. */
export function rpmFracForGear(gear, speed, cfg) {
  cfg = cfgOf(cfg);
  var lo = shiftInSpeed(gear, cfg), hi = shiftOutSpeed(gear, cfg);
  var t = clamp((speed - lo) / Math.max(0.01, hi - lo), 0, 1);
  var floor = gear < cfg.rpmFloorFrac.length
    ? cfg.rpmFloorFrac[gear] : cfg.rpmFloorHigh;
  return floor + (cfg.rpmShiftFrac - floor) * t;
}
/* Net full-throttle acceleration (m/s^2) on flat road, drag
   already subtracted. This is the curve quantified in tests. */
export function netAccelAt(v, cfg) {
  cfg = cfgOf(cfg);
  if (v <= 0) return cfg.engineAccel;
  var cur = cfg.engineAccel * Math.max(0, 1 - v / cfg.taperRef)
    - cfg.dragCoef * v * v;
  if (v < cfg.blendStart) return cur;
  var tail = cfg.tailC * Math.pow(Math.max(0, cfg.vInf - v), cfg.tailP);
  var s = clamp((v - cfg.blendStart) / cfg.blendWidth, 0, 1);
  s = s * s * (3 - 2 * s);
  return cur * (1 - s) + Math.min(tail, cur) * s;
}
/* Engine force (accel units) before throttle scaling. Physics
   subtracts aero drag separately, so force = net + drag; above
   vInf the force tapers to zero (downhill stays drag-limited,
   no engine push past the asymptote). Reverse keeps Rev 16. */
export function engineForceAt(v, cfg) {
  cfg = cfgOf(cfg);
  if (v < 0) return cfg.engineAccel * clamp(1 - v / cfg.taperRef, 0, 1);
  var f = netAccelAt(v, cfg) + cfg.dragCoef * v * v;
  if (v > cfg.vInf) f *= clamp(1 - (v - cfg.vInf) / 2.5, 0, 1);
  return Math.max(0, f);
}
