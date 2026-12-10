/* js/systems/chaseCameraMath.js — chase-camera defaults + pure
   framing/FOV/wind-shake math (split from chaseCamera.js Rev 18;
   re-exported there for compatibility). No THREE, no state. */
export var CHASE_CAMERA_DEFAULTS = {
  /* Rev 15: even lower (1.22 m) per user. Rev 14: camera DOWN near the
     ground, GTA-reference style — Rev 13's 2.95 m height showed
     the El Camino roof/bed from above. Now 1.55 m up (roof is
     ~1.0 m), closer in, look point ahead at 0.55 m so the
     car sits low-centre with only a sliver of roof visible and
     the road/horizon still readable. Axis pitch ~5.4 deg at rest: the
     low height, not axis pitch, is what hides the roof.
     Distance = horizontal m from car centre. */
  /* Rev 16: even lower again (1.22 -> 1.00 m, roof ~1.0 m so the
     lens sits at roofline), a touch closer. Look height drops
     with it so the horizon stays readable and the road rushes.
     Camera raise (user, post-Rev 19): a LITTLE higher and a
     little further back — 1.00 -> 1.18 m, 4.3 -> 4.8 m. Lens
     sits just above roofline (~1.0 m), roof still a sliver;
     look height rises with it so pitch/framing stay GTA-low. */
  baseDistance: 4.8, baseHeight: 1.18, baseLookAhead: 6.0,
  baseLookHeight: 0.46, baseFov: 42, /* vertical deg, longer focal */
  targetHorizontalFov: 68, maxFov: 74, /* preserved on narrow aspects */
  /* Speed: slight pull back/up (still low). Rev 16: top speed is
     now ~50 mph (22.35 m/s) and the FOV effect is DRAMATIC:
     42 -> 70 deg at top speed (was 56 at 38 m/s). Deadzone +
     smoothstep + fovRate damping still stop pumping. */
  speedDistance: 5.1, speedHeight: 1.30, speedLookAhead: 7.5,
  speedLookHeight: 0.50, speedFov: 70, speedForFullEffect: 22.35,
  fovStartSpeed: 4, /* m/s below which FOV stays at baseFov */
  yawRate: 3.4, heightRate: 5.0, distanceRate: 2.6, /* exp damping /s */
  lookRate: 10.0, fovRate: 2.0, /* slow ease: no FOV pumping */
  driftBlend: 0.35, maxDriftYawOffset: 0.49, /* 28 degrees */
  turnLookOffset: 0.10, maxTurnLookOffset: 0.16,
  reverseDelay: 0.45, reverseSpeed: -2.0, /* sustained reverse swing */
  reverseDistance: 5.8, reverseHeight: 1.55, reverseLookAhead: 3.6,
  reverseYawRate: 1.75, /* rad/s cap, about 100 deg/s */
  /* Low camera => ground/deck clamp matters: clearance 0.45 m
     (no road clipping on crests/descents); above-car floor
     0.95 m stays below the 1.18 m base height so the clamp
     never forces a higher framing on flat ground. */
  minGroundClearance: 0.45, minHeightAboveCar: 0.95,
  minHeightAboveLook: 0.45, minDistance: 2.6,
  /* Wind shake (Rev 16): fast, ALMOST NO magnitude — a few mm of
     high-frequency tremor that only appears at speed, so the
     frame feels alive in the slipstream without reading as a
     camera fault. Zero below windShakeStartSpeed. */
  windShakeAmp: 0.006,      /* m peak positional tremor at top speed */
  windShakeStartSpeed: 8,   /* m/s (~18 mph) */
  windShakeFreq: 13.7,      /* Hz base; second harmonic detuned */
  airHeightBonus: 0.18, /* slight rise in air to frame landing */
  /* Incline tilt (Rev 20): camera frame rotates with the car's
     ground-alignment pitch on ramps/bridge so framing relative
     to the slope is preserved instead of the horizon staying
     level while the car climbs into the top of frame. Factor
     <1 leaves a little world reference (full 1.0 can feel
     seasick on crests); rate = exp damping /s for the tilt. */
  inclinePitchFactor: 0.85, inclinePitchRate: 3.0,
  maxInclinePitch: 0.60, /* rad cap (~34 deg) */
  teleportSnapDistance: 25, nearPlane: 0.08,
  zoomScale: 1, minZoomScale: 0.82, maxZoomScale: 1.35, zoomStep: 0.07
};

export function clamp(v, lo, hi){ return v < lo ? lo : v > hi ? hi : v; }
export function clamp01(v){ return clamp(v, 0, 1); }
export function lerp(a, b, f){ return a + (b - a) * f; }
export function smooth(v){ v = clamp01(v); return v * v * (3 - 2 * v); }
export function damp(current, target, rate, dt){
  return lerp(current, target, 1 - Math.exp(-rate * Math.max(0, dt)));
}
export function wrapAngle(a){
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
export function dampAngle(current, target, rate, dt){
  return current + wrapAngle(target - current) *
    (1 - Math.exp(-rate * Math.max(0, dt)));
}
export function moveAngleToward(current, target, maxStep){
  var d = wrapAngle(target - current);
  return current + clamp(d, -maxStep, maxStep);
}
export function finite(v, fallback){ return Number.isFinite(v) ? v : fallback; }
/* Vertical FOV that preserves the reference horizontal framing.
   16:9 -> 42deg; 4:3 -> about 48.5deg; portrait is capped. */
export function chaseFovForAspect(baseFov, aspect, cfg){
  cfg = cfg || CHASE_CAMERA_DEFAULTS;
  aspect = finite(aspect, 16 / 9);
  if (aspect >= 16 / 9) return baseFov;
  var halfH = Math.tan((cfg.targetHorizontalFov * Math.PI / 180) / 2);
  var fov = 2 * Math.atan(halfH / Math.max(0.35, aspect)) * 180 / Math.PI;
  return clamp(Math.max(baseFov, fov), baseFov, cfg.maxFov);
}
/* Screen-width estimate for the rear plane of the 1.39m-wide car.
   At defaults/16:9 this is roughly 0.34 of frame width. */
export function estimateCarWidthFraction(distance, fovDeg, aspect, carWidth, carLength){
  var vfov = fovDeg * Math.PI / 180;
  var hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
  var rearDistance = Math.max(0.5, distance - (carLength || 3.45) / 2);
  return (carWidth || 1.39) / (2 * rearDistance * Math.tan(hfov / 2));
}

/* Downward pitch (deg) of a framing triple (test-pinned). */
export function chasePitchDeg(distance, height, lookAhead, lookHeight){
  return Math.atan2(height - lookHeight, distance + lookAhead) *
    180 / Math.PI;
}
/* Desired vertical FOV for a speed (single FOV owner, drive):
   baseFov through deadzone, smoothstep to speedFov at top. */
export function chaseFovForSpeed(speed, cfg){
  cfg = cfg || CHASE_CAMERA_DEFAULTS;
  var span = Math.max(1, cfg.speedForFullEffect - cfg.fovStartSpeed);
  var f = smooth((Math.abs(finite(speed, 0)) - cfg.fovStartSpeed) / span);
  return lerp(cfg.baseFov, cfg.speedFov, f);
}

/* Wind-shake offset (m) at time t for a speed. Pure — tested.
   Sum of two detuned sines per axis: smooth, never steppy.
   Amplitude scales smoothstep from windShakeStartSpeed to
   speedForFullEffect; peak |offset| <= windShakeAmp per axis. */
export function windShakeOffset(t, speed, cfg){
  cfg = cfg || CHASE_CAMERA_DEFAULTS;
  var span = Math.max(1, cfg.speedForFullEffect - cfg.windShakeStartSpeed);
  var f = smooth((Math.abs(finite(speed, 0)) - cfg.windShakeStartSpeed) / span);
  var a = cfg.windShakeAmp * f;
  if (a <= 0) return { x: 0, y: 0, amount: 0 };
  var w = Math.PI * 2 * cfg.windShakeFreq;
  return {
    x: a * (0.7 * Math.sin(w * t) + 0.3 * Math.sin(w * 1.83 * t + 1.7)),
    y: a * (0.7 * Math.sin(w * 1.31 * t + 0.6) + 0.3 * Math.sin(w * 2.17 * t)),
    amount: f
  };
}


/* Camera incline tilt (rad, + = nose-up slope) from car pitch.
   Car pitch sign: rotation.x, nose up = NEGATIVE (suspension.js),
   so slope angle = -pitch. Pure — tested. */
export function chaseInclineAngle(carPitch, cfg){
  cfg = cfg || CHASE_CAMERA_DEFAULTS;
  var f = finite(cfg.inclinePitchFactor, 0.85);
  var cap = Math.abs(finite(cfg.maxInclinePitch, 0.60));
  return clamp(-finite(carPitch, 0) * f, -cap, cap);
}
