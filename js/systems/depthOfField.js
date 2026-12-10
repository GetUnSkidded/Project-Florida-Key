/* js/systems/depthOfField.js — distance blur / depth of field.
   GTA-style: car + near road sharp, distant scenery softly
   blurred. Subtle and cinematic, not a tilt-shift toy look.

   Technique (same family as motionBlur.js, Rev 13): a
   full-screen DOM overlay with backdrop-filter blur, masked by
   a VERTICAL gradient anchored to the projected horizon line.
   Below the horizon band the mask is transparent (near road /
   car sharp); it ramps to opaque just above the horizon
   (far road, skyline, bridge, terrain soft) and tapers toward
   the top of frame so the sky itself is not smeared.

   Why the horizon anchor works as a focus plane: with the low
   chase camera (~1.2 m, axis pitched down ~4 deg), ground
   distance maps monotonically to screen height near the
   horizon. REV 23 retune (user: DOF blurred traffic lights
   that should be readable): the Rev 16 ramp (sharp ~37 m,
   full ~65 m, 1.5-2.8 px) put a 5 m signal head at full
   blur from ~60 m. A vertical screen-space mask can never
   separate a tall signal from the horizon behind it, so the
   fix is threefold: rampBelow shrinks so GROUND stays sharp
   to ~200 m at rest / ~100 m at speed FOV, the sky taper
   starts almost at the horizon, and maxAlpha + smaller
   radii cap the effective blur on anything above the
   horizon at ~0.45 px rest / ~0.9 px at speed (was
   1.5/2.8 px) — signals at the next intersection
   (100-200 m) stay readable, only the true horizon
   (400 m+) softens. Mask is recomputed from live pitch +
   FOV every frame; constants below.

   Why not a real depth post chain: the vendor bundle has no
   ready DOF pass for either backend; a true depth-texture
   chain means two implementations (WebGPU TSL node graph vs
   WebGL2 shader), a render-loop rewrite (render targets,
   tone-mapping/grade ordering), and the WebGPU path cannot
   be verified in this environment's software renderer.
   backdrop-filter is compositor-side: IDENTICAL on WebGPU
   and WebGL2, blurs the already-graded canvas (CSS saturation
   grade untouched), DOM HUD sits above it unaffected, and
   unsupported browsers get a transparent no-op.

   Honest trade-off: this is screen-space, not true depth.
   A NEAR tall object crossing the horizon band (a lamp pole
   beside the car, a gantry) gets its upper part softened
   while its base stays sharp. At the subtle radii used here
   (<=0.9 px effective) that reads as atmospheric softness rather than
   an error, and it is the standard fake-DOF compromise.
   If it ever bothers, restBlurPx/maxBlurPx are the knobs.

   Cost: one compositor blur of radius <= maxBlurPx over the
   masked band only; style writes throttled to actual changes
   (blur px or horizon movement). Sits UNDER motionBlur
   (z 4 vs 5) so at speed the peripheral blur composites over
   the distance blur; combined corner strength stays subtle
   because both radii are small.
   Depends on: nothing (DOM only, created lazily). */

export var DOF_DEFAULTS = {
  /* Blur radius: always-on cinematic base at rest, rising
     gently with speed (distance streaks past faster). Speed
     range anticipates the sibling task's ~50 mph (22 m/s)
     top speed; if top speed stays 38 m/s it simply saturates
     earlier, which is fine. */
  restBlurPx: 0.7,
  maxBlurPx: 1.4,
  speedStart: 8,      /* m/s: speed contribution begins */
  speedFull: 24,      /* m/s: full strength */
  /* Mask geometry, as fractions of frame height relative to
     the projected horizon line (see header for metre mapping):
     transparent at horizon + rampBelow, fully blurred at
     horizon + fullAbove, tapering to skyAlpha at frame top. */
  rampBelow: 0.016,
  fullAbove: 0.0015,
  skyBand: 0.03,      /* full blur holds until horizon - skyBand */
  skyAlpha: 0.30,     /* mask alpha at very top (sky soft, not smeared) */
  maxAlpha: 0.65,     /* peak mask alpha: caps effective blur above
                         the horizon so signal heads stay readable */
  zIndex: 4           /* above canvas, below motionBlur (5) + HUD (>=10) */
};

function clamp(v, lo, hi){ return v < lo ? lo : v > hi ? hi : v; }
function clamp01(v){ return clamp(v, 0, 1); }
function smooth(v){ v = clamp01(v); return v * v * (3 - 2 * v); }
function finite(v, fb){ return Number.isFinite(v) ? v : fb; }

/* Blur radius (px) for a speed. Pure — unit-tested.
   restBlurPx parked, smoothstep to maxBlurPx at speedFull. */
export function dofBlurPxForSpeed(speed, cfg){
  cfg = cfg || DOF_DEFAULTS;
  var span = Math.max(1, cfg.speedFull - cfg.speedStart);
  var f = smooth((Math.abs(finite(speed, 0)) - cfg.speedStart) / span);
  return cfg.restBlurPx + (cfg.maxBlurPx - cfg.restBlurPx) * f;
}

/* Projected horizon line as a fraction of frame height from
   the TOP. pitchDownRad > 0 = camera axis pitched down;
   fovDeg = vertical FOV. Pure — unit-tested.
   Level camera -> 0.5; pitched down -> horizon rises (< 0.5). */
export function horizonFraction(pitchDownRad, fovDeg){
  var halfTan = Math.tan(clamp(finite(fovDeg, 42), 10, 120) *
    Math.PI / 360);
  var f = 0.5 - Math.tan(clamp(finite(pitchDownRad, 0), -1.2, 1.2)) /
    Math.max(0.05, halfTan);
  return clamp(f, -0.25, 1.25);
}

/* Screen fraction (from top) of a ground point `distM` metres
   ahead of a camera `camHeightM` above the ground. Pure;
   used by tests to pin the focus-distance mapping, and handy
   for retuning rampBelow/fullAbove in metres. */
export function groundFraction(distM, camHeightM, pitchDownRad, fovDeg){
  var depression = Math.atan2(Math.max(0, finite(camHeightM, 1.22)),
    Math.max(0.1, finite(distM, 50)));
  /* Point sits (pitch - depression) above the camera axis. */
  return horizonFraction(finite(pitchDownRad, 0) - depression, fovDeg);
}

/* Mask alpha (0 = sharp, 1 = full blur) at a screen fraction,
   given the horizon fraction. Pure — unit-tested; the CSS
   gradient below is built from the same stops. */
export function dofMaskAlpha(frac, horizonFrac, cfg){
  cfg = cfg || DOF_DEFAULTS;
  var h = finite(horizonFrac, 0.3);
  var y = finite(frac, 1);
  var maxA = cfg.maxAlpha === undefined ? 1 : clamp01(cfg.maxAlpha);
  var sharpY = h + cfg.rampBelow;    /* at/below: sharp */
  var fullY = h + cfg.fullAbove;     /* at/above: full (until sky) */
  if (y >= sharpY) return 0;
  if (y > fullY){
    /* Smooth ramp so the focus falloff has no visible edge. */
    return maxA * smooth((sharpY - y) / Math.max(0.001, sharpY - fullY));
  }
  var skyY = h - cfg.skyBand;
  if (y >= skyY) return maxA;
  /* Taper toward skyAlpha at frame top. */
  var t = clamp01((skyY - y) / Math.max(0.05, skyY));
  return maxA * (1 - (1 - cfg.skyAlpha) * smooth(t));
}

/* CSS mask gradient for a horizon fraction. Stops are clamped
   into [0,100]% and kept monotonic for extreme pitches
   (airtime nose-up, reverse swing, orbit-ish angles). */
export function dofMaskGradient(horizonFrac, cfg){
  cfg = cfg || DOF_DEFAULTS;
  var h = finite(horizonFrac, 0.3);
  function pct(f){ return (clamp(f, 0, 1) * 100).toFixed(1) + '%'; }
  function rgba(a){ return 'rgba(0,0,0,' + a.toFixed(2) + ')'; }
  var maxA = cfg.maxAlpha === undefined ? 1 : clamp01(cfg.maxAlpha);
  var stops = [
    [0, maxA * cfg.skyAlpha],
    [h - cfg.skyBand, maxA],
    [h + cfg.fullAbove, maxA],
    /* Mid-ramp stop at half peak approximates the smoothstep
       falloff of dofMaskAlpha with a linear CSS ramp. */
    [h + (cfg.rampBelow + cfg.fullAbove) / 2, maxA * 0.5],
    [h + cfg.rampBelow, 0],
    [1, 0]
  ];
  var last = 0, parts = [];
  for (var i = 0; i < stops.length; i++){
    var p = clamp(stops[i][0], last, 1);
    last = p;
    parts.push(rgba(stops[i][1]) + ' ' + pct(p));
  }
  return 'linear-gradient(to bottom, ' + parts.join(', ') + ')';
}

export function createDepthOfField(options){
  options = options || {};
  var cfg = {};
  var k;
  for (k in DOF_DEFAULTS) cfg[k] = DOF_DEFAULTS[k];
  if (options.config) for (k in options.config) cfg[k] = options.config[k];
  var el = null;
  var lastPx = -1, lastHorizon = -10;
  var enabled = options.enabled !== false;

  function ensureEl(){
    if (el || typeof document === 'undefined') return el;
    el = document.createElement('div');
    el.id = 'depthOfField';
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText =
      'position:fixed;inset:0;pointer-events:none;display:none;' +
      'z-index:' + cfg.zIndex + ';';
    (options.parent || document.body).appendChild(el);
    return el;
  }

  /* Call per frame in drive mode:
       update({ speed, pitchRad, fovDeg, active })
     pitchRad > 0 = axis pitched down (camera.js derives it
     from getWorldDirection). active=false (top/orbit modes)
     hides instantly. Returns the blur px applied. */
  function update(opts){
    opts = opts || {};
    if (!enabled || opts.active === false){ hide(); return 0; }
    var px = dofBlurPxForSpeed(opts.speed, cfg);
    if (px < 0.05){ hide(); return 0; }
    if (!ensureEl()) return px;
    var horizon = horizonFraction(opts.pitchRad, opts.fovDeg);
    var pxChanged = Math.abs(px - lastPx) > 0.05;
    var horizonMoved = Math.abs(horizon - lastHorizon) > 0.004;
    if (pxChanged || horizonMoved || el.style.display === 'none'){
      lastPx = px; lastHorizon = horizon;
      var f = 'blur(' + px.toFixed(2) + 'px)';
      el.style.backdropFilter = f;
      el.style.webkitBackdropFilter = f;
      var mask = dofMaskGradient(horizon, cfg);
      el.style.webkitMaskImage = mask;
      el.style.maskImage = mask;
      el.style.display = 'block';
    }
    return px;
  }
  function hide(){
    if (el && el.style.display !== 'none'){
      el.style.display = 'none';
      lastPx = -1; lastHorizon = -10;
    }
  }
  function setEnabled(v){ enabled = !!v; if (!enabled) hide(); }
  function isEnabled(){ return enabled; }
  function dispose(){
    if (el && el.parentNode) el.parentNode.removeChild(el);
    el = null; lastPx = -1; lastHorizon = -10;
  }
  return { update: update, hide: hide, setEnabled: setEnabled,
    isEnabled: isEnabled, dispose: dispose,
    element: function(){ return el; } };
}
