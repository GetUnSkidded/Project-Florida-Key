/* js/data/payloadManifest.js — shipped-payload sizes for the
   loading screen (Rev 23; single-denominator fix Rev 26).
   The old hard-coded weights in main.js summed to 150.8 MB
   ("151 MB") and had silently gone stale as traffic signals,
   sounds and textures were added. Rev 23 then showed TWO
   totals ("121 / 157 MB · 164 MB total · 77%") — technically
   honest (fetched-by-Ready vs shipped) but read as a bug.

   ONE DENOMINATOR NOW: LOAD_TOTAL_MB = bytes fetched by the
   time the screen says Ready. Bar %, MB loaded and the total
   in the label all divide by it, e.g. "121 / 156 MB · 78%".
   Lazy bytes (audio + RevForge wasm/worklet, fetched on first
   gesture per autoplay policy) are NOT in the denominator and
   NOT displayed; PAYLOAD_TOTAL_MB (shipped) exists only for
   the disk-drift test guard, never for the label.

   Measured 2026-12-09 against the Rev 25 tree (2b4218f),
   after deleting legacy assets/blueprint.png (1.45 MB; only
   referenced by unimported js/systems/blueprintPlane.js,
   absent from the bundle): index.html + assets/ =
   162,763,757 bytes = 162.8 MB shipped, of which 156.2 MB is
   fetched by Ready and 6.6 MB is lazy. Buckets are decimal MB.
   Rev 33 re-measure: + buildings chunks 15.95 MB + NPC cars
   4.26 MB (both fetched from boot) + horns 0.07 MB (lazy) +
   code growth — shipped 183.1 MB, fetched-by-Ready 176.4 MB.

   KEEPING IT CORRECT: tests/payloadManifest.test.mjs walks the
   real index.html + assets/ tree and fails if the shipped
   total drifts >0.75 MB from disk. When it fails, re-measure
   (du / staging 59 tools) and update the buckets — do not
   just widen the tolerance, and do not re-add a second total
   to the label.
   Depends on: nothing. */

export var PAYLOAD_BUCKETS = [
  /* key = progress key in main.js prog{}; mb = decimal MB */
  { key: 'model',   mb: 45.92, load: true  }, /* assets/map parts */
  { key: 'tex',     mb: 61.75, load: true  }, /* road PBR: asphalt/
    pavement/metal/concrete */
  { key: 'sky',     mb: 17.42, load: true  }, /* HDRI parts */
  { key: 'terrain', mb: 26.66, load: true  }, /* grass/dirtGrass/
    sand/water textures */
  { key: 'car',     mb: 0.39,  load: true  }, /* elcamino.glb,
    awaited before Ready (main.js) */
  { key: 'traffic', mb: 2.14,  load: true  }, /* signal-kit.glb,
    fetched in parallel, awaited for pole colliders */
  { key: 'buildings', mb: 17.57, load: true }, /* Rev33/101:
    buildings-0..3.bin chunks, fetched from boot in parallel,
    grey blockout covers until the fill lands */
  { key: 'npc',     mb: 4.47,  load: true  }, /* Rev33:
    traffic-cars/cars.glb, fetched from boot in parallel */
  { key: 'code',    mb: 1.95,  load: true  }, /* index.html, CSS,
    three bundle, main bundle (Rev33: 104 modules, 0.86 MB),
    tyre textures — already fetched before/at boot, counted as got */
  { key: 'audio',   mb: 6.66,  load: false }  /* ambient/creaks/
    crash/brakes/radio static + Rev33 horns (0.07) + RevForge
    wasm/worklet, fetched on first gesture; excluded from the
    loading denominator */
];

/* Shipped total — test guard only, never shown on screen. */
export var PAYLOAD_TOTAL_MB = PAYLOAD_BUCKETS.reduce(
  function(a, b){ return a + b.mb; }, 0);        /* ~184.9 Rev34-101 */
/* THE loading denominator: fetched by Ready. Bar, MB and %
   all use this one number. */
export var LOAD_TOTAL_MB = PAYLOAD_BUCKETS.reduce(
  function(a, b){ return a + (b.load ? b.mb : 0); }, 0); /* ~178.2 Rev34-101 */

/* MB fetched for a prog{} map of 0..1 fractions by bucket key.
   Missing keys count 0, except 'code' which defaults to 1
   (it is what is running). Lazy buckets never count. Pure —
   unit-tested. At all-ones this equals LOAD_TOTAL_MB exactly,
   so Ready is an honest 100%. */
export function loadedMB(prog){
  prog = prog || {};
  var got = 0;
  for (var i = 0; i < PAYLOAD_BUCKETS.length; i++){
    var b = PAYLOAD_BUCKETS[i];
    if (!b.load) continue;
    var f = prog[b.key];
    if (f === undefined) f = b.key === 'code' ? 1 : 0;
    got += Math.max(0, Math.min(1, f)) * b.mb;
  }
  return got;
}
