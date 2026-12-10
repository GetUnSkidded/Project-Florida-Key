/* js/systems/motionBlur.js — slight speed motion blur (Rev 13).
   Technique: a full-screen DOM overlay with backdrop-filter blur,
   masked by a radial gradient that is transparent in the centre
   and opaque at the edges — GTA-style peripheral blur, centre
   (car + road ahead) stays sharp.

   Why not a post-processing pass: the vendor bundle has no post
   chain for either backend (see lightingPresets.js grade note),
   and a TSL/GLSL velocity-blur chain would be two implementations
   (WebGPU node path + WebGL2) with real regression risk to the
   v1.0 render path. backdrop-filter is compositor-side, so it is
   IDENTICAL on WebGPU and WebGL2, cannot break the canvas CSS
   saturation grade (it blurs the already-graded canvas), and the
   DOM HUD sits above it unaffected. If backdrop-filter is
   unsupported the overlay is a transparent no-op (graceful).
   Trade-off: it is a radial/peripheral blur, not true per-object
   velocity blur — passing poles won't streak directionally, but
   at the subtle strengths used here it reads as speed blur.

   Cost: one compositor blur of radius <= maxBlurPx, only while
   moving fast; display:none at rest/low speed so it costs zero
   when parked. Style writes are throttled to actual changes.
   Depends on: nothing (DOM only, created lazily). */

export var MOTION_BLUR_DEFAULTS = {
  startSpeed: 6,      /* m/s: blur begins (~13 mph, Rev 16 rescale) */
  fullSpeed: 22.35,   /* m/s: new ~50 mph top speed, full strength */
  maxBlurPx: 4.2,     /* Rev 16: a bit stronger with dramatic FOV;
                         still edges only, centre masked out */
  /* Radial mask: fully clear inside clearStop, fully blurred
     beyond blurStop (fractions of the ellipse radius). */
  clearStop: 0.52,
  blurStop: 0.98,
  zIndex: 5           /* above canvas, below HUD (HUD z >= 10) */
};

function clamp01(v){ return v < 0 ? 0 : v > 1 ? 1 : v; }
function smooth(v){ v = clamp01(v); return v * v * (3 - 2 * v); }

/* Blur radius (px) for a speed. Pure — unit-tested. Zero at rest
   and through town speeds, smoothstep ramp to maxBlurPx. */
export function blurPxForSpeed(speed, cfg){
  cfg = cfg || MOTION_BLUR_DEFAULTS;
  var span = Math.max(1, cfg.fullSpeed - cfg.startSpeed);
  var f = smooth((Math.abs(Number.isFinite(speed) ? speed : 0) -
    cfg.startSpeed) / span);
  return cfg.maxBlurPx * f;
}

export function createMotionBlur(options){
  options = options || {};
  var cfg = {};
  var k;
  for (k in MOTION_BLUR_DEFAULTS) cfg[k] = MOTION_BLUR_DEFAULTS[k];
  if (options.config) for (k in options.config) cfg[k] = options.config[k];
  var el = null;
  var lastPx = -1;
  var enabled = options.enabled !== false;

  function ensureEl(){
    if (el || typeof document === 'undefined') return el;
    el = document.createElement('div');
    el.id = 'motionBlur';
    el.setAttribute('aria-hidden', 'true');
    var mask = 'radial-gradient(ellipse at 50% 55%, ' +
      'transparent ' + Math.round(cfg.clearStop * 100) + '%, ' +
      'black ' + Math.round(cfg.blurStop * 100) + '%)';
    el.style.cssText =
      'position:fixed;inset:0;pointer-events:none;display:none;' +
      'z-index:' + cfg.zIndex + ';' +
      '-webkit-mask-image:' + mask + ';mask-image:' + mask + ';';
    (options.parent || document.body).appendChild(el);
    return el;
  }

  /* Call per frame in drive mode with signed speed (m/s).
     Pass enabled=false (top/orbit modes) to hide instantly. */
  function update(speed, active){
    if (!enabled || active === false){ hide(); return 0; }
    var px = blurPxForSpeed(speed, cfg);
    if (px < 0.05){ hide(); return 0; }
    if (!ensureEl()) return px;
    if (Math.abs(px - lastPx) > 0.05 || el.style.display === 'none'){
      lastPx = px;
      var f = 'blur(' + px.toFixed(2) + 'px)';
      el.style.backdropFilter = f;
      el.style.webkitBackdropFilter = f;
      el.style.display = 'block';
    }
    return px;
  }
  function hide(){
    if (el && el.style.display !== 'none'){
      el.style.display = 'none';
      lastPx = -1;
    }
  }
  function setEnabled(v){ enabled = !!v; if (!enabled) hide(); }
  function dispose(){
    if (el && el.parentNode) el.parentNode.removeChild(el);
    el = null; lastPx = -1;
  }
  return { update: update, hide: hide, setEnabled: setEnabled,
    dispose: dispose, element: function(){ return el; } };
}
