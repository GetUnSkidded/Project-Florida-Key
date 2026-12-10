/* js/entities/carLightsMath.js — car-light defaults, lamp
   positions + pure fade/level curves + glow texture
   (split from carLights.js Rev 18; re-exported there). */
export var CAR_LIGHTS_DEFAULTS = {
  /* auto-on remap of street factor (golden 0.15, sunset 0.85,
     night 1.0, dawn 0.35, day 0): below [0] off, above [1] full */
  autoOn: [0.10, 0.65],
  headColor: 0xffd9a0, tailColor: 0xff2213, reverseColor: 0xfff2dd,
  headEmissive: 2.4, tailEmissive: 1.7, tailBrakeEmissive: 3.4,
  reverseEmissive: 2.2,
  headGlareSize: 0.85, tailGlareSize: 0.66, tailBrakeGlareSize: 0.95,
  reverseGlareSize: 0.34,               /* sprite diameters, world m */
  headGlareOpacity: 0.9, tailGlareOpacity: 0.72,
  tailBrakeGlareOpacity: 0.95, reverseGlareOpacity: 0.6,
  spotIntensity: 115,                    /* candela/headlight, physical */
  spotDistance: 74, spotAngle: 0.46, spotPenumbra: 0.6, spotDecay: 1.65,
  spotAimY: -0.55, spotAimZ: 25,        /* Rev26 beam pool ~10-32 m ahead */
  tailPointIntensity: 2.2, tailBrakePointIntensity: 5.5,
  tailPointDistance: 10,
  fadeNear: [1.2, 2.5], fadeFar: [90, 200]  /* glare distance fade, m */
};

/* Lamp centres, shell space (+z nose), measured from the
   transformed El Camino plan: WhiteHalogens x +-0.360..0.574
   y 0.437..0.568 z 1.544..1.609; Tailight x +-0.286..0.618
   y 0.270..0.318 z -1.683..-1.401 (wraps corner; glare at
   rear face); ReverseLights x +-0.449..0.498 z -1.683. */
export var EL_CAMINO_LIGHT_POSITIONS = {
  head: [[0.462, 0.50, 1.60], [-0.462, 0.50, 1.60]],
  tail: [[0.50, 0.30, -1.67], [-0.50, 0.30, -1.67]],
  reverse: [[0.473, 0.294, -1.685], [-0.473, 0.294, -1.685]]
};
/* Red box car fallback (body 1.3875 x 0.435 x 3.45, front
   face z +1.725, body centre y 0.495). */
export var BOX_LIGHT_POSITIONS = {
  head: [[0.46, 0.52, 1.73], [-0.46, 0.52, 1.73]],
  tail: [[0.50, 0.48, -1.73], [-0.50, 0.48, -1.73]],
  reverse: [[0.30, 0.40, -1.73], [-0.30, 0.40, -1.73]]
};
export var CAR_LIGHT_PARTS = {
  head: 'WhiteHalogens', tail: 'Tailight', reverse: 'ReverseLights'
};

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function smooth(v) { v = clamp01(v); return v * v * (3 - 2 * v); }

/* Pure: street factor -> car-light level 0..1. */
export function autoLightLevel(street, opts) {
  var o = opts || CAR_LIGHTS_DEFAULTS;
  var s = Number(street);
  if (!isFinite(s)) return 0;
  return smooth((s - o.autoOn[0]) / (o.autoOn[1] - o.autoOn[0]));
}

/* Pure: glare visibility vs view direction. dotF = dot(unit
   vector car->camera, car forward +z): +1 camera dead ahead,
   -1 dead behind (chase cam). Head glare fades in as the
   camera comes round the front, tail glare the opposite;
   both partly visible from the side. */
export function angleFade(dotF, front) {
  var d = front ? dotF : -dotF;
  return smooth((d + 0.15) / 0.6);
}

/* Pure: distance fade for glare sprites. */
export function distanceFade(dist, opts) {
  var o = opts || CAR_LIGHTS_DEFAULTS;
  var near = smooth((dist - o.fadeNear[0]) / (o.fadeNear[1] - o.fadeNear[0]));
  var far = 1 - smooth((dist - o.fadeFar[0]) / (o.fadeFar[1] - o.fadeFar[0]));
  return near * far;
}

/* Same soft radial falloff as lightGlare.js (tiny bright
   core, long faint tail) so car glare matches street glare. */
export function makeGlowTexture(THREE) {
  if (typeof document === 'undefined') return null;
  var cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  var ctx = cv.getContext('2d');
  var grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0.0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.10, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.32, 'rgba(255,255,255,0.16)');
  grad.addColorStop(0.65, 'rgba(255,255,255,0.04)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  var tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

