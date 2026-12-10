/* js/systems/shadows.js — high-quality sunset shadows (task 4).
   Replaces the old setup in renderer.js (1024 map stretched over
   the whole 2000x2200 m island = ~2 m/texel, model receive-only)
   with ONE tight directional shadow camera that follows the car,
   texel-snapped so shadow edges don't shimmer while driving.

   Why not CSM (cascaded shadow maps)? Three's CSM lives in
   examples/jsm (not in the assets/three-webgpu.js vendor bundle)
   and is built on WebGL onBeforeCompile shader patching; it does
   not work with the r186 WebGPURenderer's node materials. A single
   car-following cascade at 4096 over a 480 m box gives ~12 cm
   texels where the player actually is, which beats 3 blurry
   cascades here. Distant island (>240 m from car) is unshadowed —
   at sunset with fog + HDRI ambient that reads fine; top-down mode
   widens the box (see update() extent argument).

   Why PCFSoft, not VSM? VSM needs every caster to also receive,
   leaks light under thin geometry (railings, bridge deck over
   water — exactly our scene), and its blur is another full-screen
   cost. PCFSoft is supported by both the WebGPU and WebGL2
   backends of WebGPURenderer in r186 and looks good at 4096.
   Note: shadow.radius is IGNORED by PCFSoft in Three (both
   backends); softness comes from map resolution + texel size.
   We still set radius so the 'low' PCF preset gets some softening.

   SUN DIRECTION — single source of truth for HDRI alignment.
   Compass azimuth: 0=N(-Z), 90=E(+X), 180=S(+Z), 270=W(-X).
   Default 282 deg / 12 deg elevation = Florida summer sunset
   (sun WNW, long shadows raking ESE across the roads).
   The HDRI sibling task should either rotate the environment
   (scene.environmentRotation.y / backgroundRotation.y in r186)
   so the HDRI's sun sits at azimuth 282, or the integrator sets
   these two constants to the HDRI sun's measured az/el. Do not
   leave them mismatched or shadows will fall the wrong way
   relative to the sky.
   Depends on: global THREE only. */

export var SUN_AZIMUTH_DEG = 290;   /* compass deg — aligned in Rev 10 to the rotated HDRI glow (sky.js: sun dir ≈ (-0.94, ·, -0.34) = WNW) */
export var SUN_ELEVATION_DEG = 11;  /* HDRI sun itself is ~3 deg; raised for readable long shadows */
export var SUN_COLOR = 0xffb36b;    /* sunset orange, matched to the Belfast Sunset glow */
export var SUN_INTENSITY = 2.6;     /* tuned WITH scene.environmentIntensity 0.55 (IBL) in place */

/* Quality presets. 'high' is the default even on the gaming PC:
   an 8192 depth map is 64-256 MB of VRAM (Depth32F on WebGPU)
   for texels going 12 cm -> 6 cm, barely visible past PCFSoft.
   Set SHADOW_QUALITY='ultra' to try 8192 anyway (falls back to
   4096 automatically if the GPU caps texture size below 8192). */
export var SHADOW_QUALITY = 'high';
var PRESETS = {
  ultra:  { mapSize: 8192, extent: 260 }, /* half-extent, metres */
  high:   { mapSize: 4096, extent: 240 },
  medium: { mapSize: 2048, extent: 200 },
  low:    { mapSize: 1024, extent: 160 }
};
var SUN_DISTANCE = 600; /* ortho: only sets near/far window */

export function sunDirection() {
  var az = SUN_AZIMUTH_DEG * Math.PI / 180;
  var el = SUN_ELEVATION_DEG * Math.PI / 180;
  return new THREE.Vector3(
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    -Math.cos(az) * Math.cos(el)).normalize();
}

/* Call once in renderer.js instead of the old shadowMap lines. */
export function configureShadowRenderer(renderer) {
  if (!renderer.shadowMap) return;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  /* autoUpdate OFF (integration change): the light follows the car
     but its focus is texel-snapped, so the shadow camera only
     actually moves in whole-texel steps. update() sets
     shadowMap.needsUpdate=true exactly when the snapped focus or
     extent changes — while driving that's most frames, but at a
     standstill the 4096 map is rendered once and reused instead
     of redrawing ~400k caster triangles every frame. */
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
}

function maxTextureSize(renderer) {
  if (renderer && renderer.capabilities &&
      renderer.capabilities.maxTextureSize)
    return renderer.capabilities.maxTextureSize;
  return 4096; /* WebGPU backend: assume >=4096, ultra opts in */
}

/* Create the sun + shadow rig. Add return value's update() to the
   main loop. Replaces the DirectionalLight block in renderer.js;
   hemisphere/ambient/HDRI lighting stays wherever it lives. */
export function createSunShadows(scene, renderer, quality) {
  var preset = PRESETS[quality || SHADOW_QUALITY] || PRESETS.high;
  var mapSize = Math.min(preset.mapSize, maxTextureSize(renderer));
  var dir = sunDirection();

  var sun = new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY);
  sun.castShadow = true;
  sun.shadow.mapSize.set(mapSize, mapSize);
  sun.shadow.radius = 4; /* PCF fallback only; see header */
  /* Bias: depth bias is in normalised depth over the near..far
     window (~700 m), so -0.00015 ~= -10 cm — enough to kill acne
     on flat asphalt at a 12 deg grazing angle without visibly
     detaching shadows. normalBias does most of the work and is
     scaled to texel size in applyExtent() (~1.2 texels): too
     small = acne stripes on roads/terrain, too big = peter-
     panning (street-light shadows detach from pole bases). */
  sun.shadow.bias = -0.00015;
  if ('intensity' in sun.shadow) sun.shadow.intensity = 1.0;
  scene.add(sun);
  scene.add(sun.target);

  var extent = 0;
  function applyExtent(e) {
    extent = e;
    var cam = sun.shadow.camera;
    cam.left = -e; cam.right = e; cam.top = e; cam.bottom = -e;
    cam.near = SUN_DISTANCE - 380;
    cam.far = SUN_DISTANCE + 380;
    cam.updateProjectionMatrix();
    var texel = (2 * e) / mapSize; /* metres per shadow texel */
    sun.shadow.normalBias = Math.min(0.5, Math.max(0.05, texel * 1.2));
  }
  applyExtent(preset.extent);

  /* Light-space basis for texel snapping. REVISION 11: the basis
     is mutable — the time cycle moves the sun (setSunDirection),
     and the basis must be recomputed or snapped edges shimmer as
     the sun swings. Sun movement also forces a shadow-map redraw
     (the focus may be parked while the sun creeps ~0.4 deg/s). */
  var up = new THREE.Vector3(0, 1, 0);
  var right = new THREE.Vector3().crossVectors(up, dir).normalize();
  var lightUp = new THREE.Vector3().crossVectors(dir, right).normalize();
  var snapped = new THREE.Vector3();
  var tmp = new THREE.Vector3();
  var curAz = SUN_AZIMUTH_DEG, curEl = SUN_ELEVATION_DEG;
  function setSunDirection(azDeg, elDeg) {
    if (Math.abs(azDeg - curAz) < 0.02 && Math.abs(elDeg - curEl) < 0.02) return;
    curAz = azDeg; curEl = elDeg;
    var az = azDeg * Math.PI / 180, el = elDeg * Math.PI / 180;
    dir.set(Math.sin(az) * Math.cos(el), Math.sin(el),
            -Math.cos(az) * Math.cos(el)).normalize();
    right.crossVectors(up, dir).normalize();
    lightUp.crossVectors(dir, right).normalize();
    lastU = NaN; /* force shadow-map redraw on next update() */
    if (renderer && renderer.shadowMap) renderer.shadowMap.needsUpdate = true;
  }

  /* Per-frame: focus = car position (THREE.Vector3 or {x,y,z}).
     Optional extentOverride: pass ~900 in top-down map mode so the
     whole island is shadowed (texels grow to ~44 cm at 4096 —
     fine from that height), omit in drive/orbit modes. Snapping
     the focus to whole texels in light space stops edge shimmer
     as the box tracks the car. */
  var lastU = NaN, lastV = NaN, lastExtent = 0;
  function update(focus, extentOverride) {
    var want = extentOverride || preset.extent;
    if (Math.abs(want - extent) > 1) applyExtent(want);
    var texel = (2 * extent) / mapSize;
    tmp.set(focus.x, focus.y || 0, focus.z);
    var u = Math.round(tmp.dot(right) / texel) * texel;
    var v = Math.round(tmp.dot(lightUp) / texel) * texel;
    var w = tmp.dot(dir);
    snapped.copy(right).multiplyScalar(u)
      .addScaledVector(lightUp, v)
      .addScaledVector(dir, w);
    sun.target.position.copy(snapped);
    sun.position.copy(snapped).addScaledVector(dir, SUN_DISTANCE);
    sun.target.updateMatrixWorld();
    /* Redraw the shadow map only when the snapped light rig
       actually moved (see configureShadowRenderer). */
    if (renderer && renderer.shadowMap &&
        (u !== lastU || v !== lastV || extent !== lastExtent)) {
      renderer.shadowMap.needsUpdate = true;
      lastU = u; lastV = v; lastExtent = extent;
    }
  }

  return { sun: sun, update: update, mapSize: mapSize,
           setSunDirection: setSunDirection,
           extent: function () { return extent; } };
}

/* ---- cast/receive policy --------------------------------------
   Model parts are named meshes (parts[i].name in importedMap.js —
   integrator must set mesh.name = parts[i].name, currently unset).
   Flat road surfaces receive only: casting from a flat plane at a
   12 deg sun angle only produces acne, and skipping them saves
   shadow-pass triangles. Anything with height casts, so street
   lights, railings, kerbs and the bridge throw the long sunset
   shadows this task exists for. */
var RECEIVE_ONLY = { Asphalt: 1, AsphaltSide: 1, LaneMarking: 1,
                     Crossing: 1 };
export function applyModelShadowPolicy(mesh, partName) {
  mesh.receiveShadow = true;
  mesh.castShadow = !RECEIVE_ONLY[partName];
}
/* Terrain: receive only. Self-shadowing hills at 12 deg would need
   cast=true on a 182k-tri mesh and mostly yields acne on smooth
   Perlin slopes; flip terrain.castShadow=true to try it.
   Ocean: receive (bridge shadow on water), never cast.
   Car: cast+receive on every mesh incl. wheels. */
export function applyCarShadowPolicy(car) {
  car.traverse(function (o) {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
  });
}

/* Optional fake contact shadow under the car: at a 12 deg sun the
   real shadow is thrown metres sideways, so without this the car
   can look floaty on bright asphalt. A soft radial-gradient blob
   parented to the car grounds it. Sizes default to the 0.75x car
   (1.39 x 3.45 m footprint, blob slightly larger). Cheap: one
   transparent quad. depthWrite off + polygonOffset vs z-fight. */
export function createCarContactShadow(car, width, length) {
  var c = document.createElement('canvas'); c.width = c.height = 128;
  var g = c.getContext('2d');
  var grad = g.createRadialGradient(64, 64, 8, 64, 64, 62);
  /* REVISION 11 (agent 5): gradient re-based to 1 / 0.52 / 0 and the
     material opacity is driven by the lighting keyframe
     (contactBlobOpacity, 0.55 at sunset) — centre alpha = opacity. */
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.7, 'rgba(0,0,0,0.52)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  var tex = new THREE.CanvasTexture(c);
  var mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  var blob = new THREE.Mesh(
    new THREE.PlaneGeometry(width || 1.9, length || 4.0), mat);
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.03; /* above deck, below wheel centres */
  blob.renderOrder = 1;
  car.add(blob);
  return blob;
}
