/* lightingPresets.js — named lighting keyframes for the time cycle.
   Agent 5 (sunset look) owns SUNSET_KEYFRAME values; agent 6 (time
   cycle) owns WHEN to be at each keyframe and interpolates between
   keyframes of this exact shape. One system per file, global THREE
   only, no imports — matches house style.

   KEYFRAME INTERFACE (every keyframe agent 6 defines MUST carry all
   fields below; interpolateLighting() lerps numbers and hex colours,
   copies strings/booleans from the nearer keyframe):
     name                  string label, e.g. 'sunset'
     sunAzimuthDeg         compass deg, 0=N(-Z) 90=E(+X) 270=W
     sunElevationDeg       deg above horizon (negative = below)
     sunColor              hex int, directional light colour
     sunIntensity          directional light intensity
     shadowIntensity       0..1, sun.shadow.intensity if supported
     contactBlobOpacity    0..1, car contact-blob centre alpha scale
     backgroundIntensity   scene.backgroundIntensity (HDRI sky)
     environmentIntensity  scene.environmentIntensity (IBL fill) —
                           THE shadow-contrast knob: lower = darker
                           shadows, because shadowed areas are lit
                           only by this fill
     hemisphereIntensity   hemisphere light intensity (0 = off)
     hemisphereSkyColor    hex int
     hemisphereGroundColor hex int
     ambientIntensity      ambient light intensity (0 = off)
     exposure              renderer.toneMappingExposure
     toneMapping           'ACESFilmic' | 'AgX' | 'Neutral' | 'None'
     fogColor              hex int
     fogNear / fogFar      metres, for THREE.Fog (linear)
     fogDensity            for THREE.FogExp2 (use one or the other)
     saturation            CSS-filter grade on canvas, 1 = neutral
     contrast              CSS-filter grade on canvas, 1 = neutral
     lampEmissive          0..1 normalised street-lamp emissive level
                           (agent 4's material interface scales this)
     oceanEnvIntensity     ocean material envMapIntensity (glint)
     oceanRoughness        ocean material roughness (glint tightness)
   Colours are sRGB hex ints, as everywhere else in the game. */

export var LIGHTING_KEYFRAME_FIELDS = [
  'name', 'sunAzimuthDeg', 'sunElevationDeg', 'sunColor',
  'sunIntensity', 'shadowIntensity', 'contactBlobOpacity',
  'backgroundIntensity', 'environmentIntensity',
  'hemisphereIntensity', 'hemisphereSkyColor',
  'hemisphereGroundColor', 'ambientIntensity', 'exposure',
  'toneMapping', 'fogColor', 'fogNear', 'fogFar', 'fogDensity',
  'saturation', 'contrast', 'lampEmissive', 'oceanEnvIntensity',
  'oceanRoughness'
];

var COLOR_FIELDS = {
  sunColor: true, hemisphereSkyColor: true,
  hemisphereGroundColor: true, fogColor: true
};

/* SUNSET — GTA-VI-style Florida golden hour, tuned against the
   reference stills (pink/purple sky, orange sun core, warm haze,
   long hard shadows, roads warm grey with pink bounce).
   Why the old look washed out: shadow.intensity was already 1.0
   (max); shadows looked weak because environmentIntensity 0.55
   filled them. Lit-vs-shadowed road contrast was ~3:1. Here the
   sun is lower + stronger and fill is cut, giving ~6:1.
   Sun azimuth 290 keeps the HDRI glow alignment from Revision 10;
   elevation 7.5deg is truly sunset (a ~11 m street light throws a
   ~84 m shadow) without going so grazing that flat asphalt gets
   almost no direct light (dot = sin(el) = 0.13, compensated by
   sunIntensity 5.2 vs the old 3.0 at ~11deg). */
export var SUNSET_KEYFRAME = {
  name: 'sunset',
  sunAzimuthDeg: 290,        /* WNW, aligned to HDRI glow */
  sunElevationDeg: 7.5,      /* was ~11: longer, harder shadows */
  sunColor: 0xff8f4d,        /* was 0xffb36b: deeper sunset orange */
  sunIntensity: 5.2,         /* was 3.0: compensates grazing angle */
  shadowIntensity: 1.0,      /* already max; contrast comes from fill cut */
  contactBlobOpacity: 0.55,  /* was 0.42 centre alpha */
  backgroundIntensity: 1.15, /* was 0.85: saturated pink/orange sky */
  environmentIntensity: 0.28,/* was 0.55: THE shadow-darkness fix */
  hemisphereIntensity: 0.12, /* faint pink sky / mauve ground bounce */
  hemisphereSkyColor: 0xe390ae,
  hemisphereGroundColor: 0x4a2c3a,
  ambientIntensity: 0.0,     /* flat ambient kills shadow contrast */
  exposure: 1.12,            /* was 1.0 */
  toneMapping: 'ACESFilmic', /* AgX desaturates pinks by design;
                                Neutral is too flat for this grade;
                                ACES keeps orange/pink saturation
                                and rolls the sun core off gently */
  fogColor: 0xd98a92,        /* was 0xc9a0a8 pale mauve -> warm haze */
  fogNear: 260,
  fogFar: 1650,
  fogDensity: 0.00055,       /* FogExp2 equivalent if cycle uses it */
  saturation: 1.16,          /* canvas CSS grade, see apply fn */
  contrast: 1.05,
  lampEmissive: 0.85,        /* street lights on, warm, at dusk */
  oceanEnvIntensity: 1.25,   /* sun-glint path on the water */
  oceanRoughness: 0.14
};

export var LIGHTING_PRESETS = { sunset: SUNSET_KEYFRAME };

function lerp(a, b, t) { return a + (b - a) * t; }

function lerpColor(a, b, t) {
  var ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  var br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  var r = Math.round(lerp(ar, br, t));
  var g = Math.round(lerp(ag, bg, t));
  var bl = Math.round(lerp(ab, bb, t));
  return (r << 16) | (g << 8) | bl;
}

/* Interpolate two keyframes. t=0 -> a, t=1 -> b. Returns a fresh
   keyframe object; agent 6 calls this per frame (cheap, ~24 fields)
   or whenever the cycle time changes materially. */
export function interpolateLighting(a, b, t) {
  t = Math.min(1, Math.max(0, t));
  var out = {};
  for (var i = 0; i < LIGHTING_KEYFRAME_FIELDS.length; i++) {
    var k = LIGHTING_KEYFRAME_FIELDS[i];
    if (COLOR_FIELDS[k]) out[k] = lerpColor(a[k], b[k], t);
    else if (typeof a[k] === 'number' && typeof b[k] === 'number')
      out[k] = lerp(a[k], b[k], t);
    else out[k] = t < 0.5 ? a[k] : b[k]; /* name, toneMapping */
  }
  return out;
}

var TONE_MAPPING = {
  ACESFilmic: 'ACESFilmicToneMapping',
  AgX: 'AgXToneMapping',
  Neutral: 'NeutralToneMapping',
  None: 'NoToneMapping'
};

/* Sun direction (unit vector pointing FROM scene TOWARD sun) for a
   keyframe — same compass convention as shadows.js sunDirection(),
   but parameterised so the cycle can move the sun. shadows.js
   should position its light at focus + dir * SUN_DISTANCE. */
export function keyframeSunDirection(frame) {
  var az = frame.sunAzimuthDeg * Math.PI / 180;
  var el = frame.sunElevationDeg * Math.PI / 180;
  return new THREE.Vector3(
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    -Math.cos(az) * Math.cos(el)).normalize();
}

/* Apply a (possibly interpolated) keyframe. refs is a bag of live
   objects the integrator supplies; every entry is optional and
   guarded, so partial wiring degrades instead of throwing:
     refs = { scene, renderer, sun, hemisphere, ambient,
              contactBlob, oceanMaterial, canvas, setLampEmissive }
   setLampEmissive(level01) is agent 4's lamp-material hook.
   NOTE: does not move the sun light — shadows.js owns light
   position/target/texel snapping; it should read
   keyframeSunDirection(frame) each update. This sets colours,
   intensities, fog, exposure, grade. */
export function applyLightingKeyframe(frame, refs) {
  refs = refs || {};
  var scene = refs.scene, renderer = refs.renderer;
  if (scene) {
    if ('backgroundIntensity' in scene)
      scene.backgroundIntensity = frame.backgroundIntensity;
    if ('environmentIntensity' in scene)
      scene.environmentIntensity = frame.environmentIntensity;
    if (scene.fog) {
      scene.fog.color.setHex(frame.fogColor);
      if (scene.fog.isFogExp2) scene.fog.density = frame.fogDensity;
      else { scene.fog.near = frame.fogNear; scene.fog.far = frame.fogFar; }
    }
  }
  if (renderer) {
    var tm = TONE_MAPPING[frame.toneMapping];
    if (tm && THREE[tm] !== undefined &&
        renderer.toneMapping !== THREE[tm])
      renderer.toneMapping = THREE[tm];
    renderer.toneMappingExposure = frame.exposure;
  }
  if (refs.sun) {
    refs.sun.color.setHex(frame.sunColor);
    refs.sun.intensity = frame.sunIntensity;
    if (refs.sun.shadow && 'intensity' in refs.sun.shadow)
      refs.sun.shadow.intensity = frame.shadowIntensity;
  }
  if (refs.hemisphere) {
    refs.hemisphere.intensity = frame.hemisphereIntensity;
    refs.hemisphere.color.setHex(frame.hemisphereSkyColor);
    refs.hemisphere.groundColor.setHex(frame.hemisphereGroundColor);
  }
  if (refs.ambient) refs.ambient.intensity = frame.ambientIntensity;
  if (refs.contactBlob && refs.contactBlob.material)
    refs.contactBlob.material.opacity = frame.contactBlobOpacity;
  if (refs.oceanMaterial) {
    if ('envMapIntensity' in refs.oceanMaterial)
      refs.oceanMaterial.envMapIntensity = frame.oceanEnvIntensity;
    if ('roughness' in refs.oceanMaterial)
      refs.oceanMaterial.roughness = frame.oceanRoughness;
  }
  if (typeof refs.setLampEmissive === 'function')
    refs.setLampEmissive(frame.lampEmissive);
  /* Saturation/contrast grade: no post chain exists in the vendor
     bundle for either backend, so grade the canvas element only
     (HUD DOM is unaffected). Identical on WebGPU and WebGL2.
     If a TSL post chain lands later, move these two numbers there
     and drop the filter. */
  if (refs.canvas && refs.canvas.style) {
    refs.canvas.style.filter =
      'saturate(' + frame.saturation.toFixed(3) + ') ' +
      'contrast(' + frame.contrast.toFixed(3) + ')';
  }
  return frame;
}
