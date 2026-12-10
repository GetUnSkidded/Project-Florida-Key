/* js/systems/sky.js — HDRI sunset sky (Poly Haven "Belfast Sunset
   (Pure Sky)", CC0; see INTEGRATION.md in the staging folder).
   The vendor bundle (assets/three-webgpu.js, three r186) contains
   PMREMGenerator but NOT RGBELoader, so this module carries a small
   self-contained Radiance HDR (.hdr / RGBE) decoder instead of adding
   a second vendor bundle. The 4K file is 17,420,114 bytes — over this
   host's single-file serving cap (between 8 and 20 MiB) — so it ships
   split into three <=6 MiB parts under assets/sky/ and is reassembled
   in-browser, exactly like the road model in modelLoader.js.
   THREE is the global from assets/three-webgpu.js (loaded first);
   this module does not import Three.js.
   Depends on: global THREE, js/systems/skyOrientation.js. */

import { applyFixedSkyOrientation } from './skyOrientation.js';

/* Sun position measured from the HDRI itself (brightest-region
   centroid of the 2K file): equirect u=0.627, elevation ~+3 deg —
   the sun sits just above the horizon behind cloud, a golden strip.
   In three.js equirect mapping (u = atan2(dir.z, dir.x)/2PI + 0.5)
   that is the horizontal direction below, in the +X/+Z quadrant.
   SUN_DIRECTION is the unit vector TOWARD the sun in native
   (unrotated) orientation; the shadow system should place its
   DirectionalLight along it (position = dir * distance), raised to
   ~8-12 deg elevation for usable shadow length — see INTEGRATION.md. */
export var SUN_AZIMUTH_DEG = 45.9;   /* atan2(z, x) of the sun glow, native orientation */
export var SUN_ELEVATION_DEG = 3;    /* measured glow centroid; brightest pixel ~2.1 deg */
export var SUN_DIRECTION = { x: 0.695, y: 0.052, z: 0.717 }; /* unit vector toward sun, native */
/* Optional: rotate background+environment by this Y angle (radians)
   to swing the sunset to the west-northwest (-X, slightly -Z), the
   Florida-evening direction. Verify visually once integrated — if
   the glow lands mirrored, flip the sign. */
export var SUNSET_ROTATION_Y = -2.688; /* -154 deg — re-exported from skyOrientation.js (single owner) */

var SKY_PARTS = ['assets/sky/part-0.bin', 'assets/sky/part-1.bin', 'assets/sky/part-2.bin'];
var SKY_TOTAL_BYTES = 17420114; /* belfast_sunset_puresky_4k.hdr, md5 52d2339c16069a2aaa7fd37a320d8495 */

/* ---------- Radiance HDR (RGBE) decoder ----------
   Pure function, no THREE: ArrayBuffer -> {width, height, data}
   where data is Float32Array RGBA linear HDR values, top row first.
   Handles the standard RLE scanline format Poly Haven ships. */
export function parseRadianceHDR(buffer) {
  var bytes = new Uint8Array(buffer);
  var pos = 0;
  function readLine() {
    var start = pos;
    while (pos < bytes.length && bytes[pos] !== 10) pos++;
    var line = '';
    for (var i = start; i < pos; i++) line += String.fromCharCode(bytes[i]);
    pos++; /* skip \n */
    return line;
  }
  var magic = readLine();
  if (magic.indexOf('#?') !== 0) throw new Error('Not a Radiance HDR file');
  var line;
  do { line = readLine(); } while (line !== ''); /* header key=value lines */
  var res = readLine().split(/\s+/); /* "-Y <height> +X <width>" */
  if (res[0] !== '-Y' || res[2] !== '+X') throw new Error('Unsupported HDR orientation: ' + res.join(' '));
  var height = parseInt(res[1], 10), width = parseInt(res[3], 10);

  var rgbe = new Uint8Array(width * height * 4);
  var scan = new Uint8Array(width * 4);
  for (var y = 0; y < height; y++) {
    if (width >= 8 && width <= 32767 && bytes[pos] === 2 && bytes[pos + 1] === 2 && !(bytes[pos + 2] & 0x80)) {
      var w = (bytes[pos + 2] << 8) | bytes[pos + 3];
      if (w !== width) throw new Error('HDR scanline width mismatch');
      pos += 4;
      for (var c = 0; c < 4; c++) {
        var x = 0;
        while (x < width) {
          var n = bytes[pos++];
          if (n > 128) {
            var v = bytes[pos++];
            for (var k = 0; k < n - 128; k++) scan[(x + k) * 4 + c] = v;
            x += n - 128;
          } else {
            for (var j = 0; j < n; j++) scan[(x + j) * 4 + c] = bytes[pos++];
            x += n;
          }
        }
      }
    } else { /* flat (uncompressed) scanline */
      scan.set(bytes.subarray(pos, pos + width * 4));
      pos += width * 4;
    }
    rgbe.set(scan, y * width * 4);
  }

  var data = new Float32Array(width * height * 4);
  for (var p = 0; p < width * height; p++) {
    var e = rgbe[p * 4 + 3];
    if (e === 0) continue; /* black pixel, alpha stays 0 */
    var f = Math.pow(2, e - 136); /* (mantissa+0.5) * 2^(e-136) */
    data[p * 4]     = (rgbe[p * 4]     + 0.5) * f;
    data[p * 4 + 1] = (rgbe[p * 4 + 1] + 0.5) * f;
    data[p * 4 + 2] = (rgbe[p * 4 + 2] + 0.5) * f;
    data[p * 4 + 3] = 1;
  }
  return { width: width, height: height, data: data };
}

/* Fetch the three parts in order (same pattern as modelLoader.js),
   reporting cumulative progress via onProgress(frac, bytesGot). */
function fetchSkyBytes(onProgress) {
  var chunks = [], got = 0;
  var chain = Promise.resolve();
  SKY_PARTS.forEach(function (url) {
    chain = chain.then(function () {
      return fetch(url).then(function (r) {
        if (!r.ok) throw new Error(url + ' HTTP ' + r.status);
        return r.arrayBuffer();
      }).then(function (buf) {
        chunks.push(new Uint8Array(buf));
        got += buf.byteLength;
        if (onProgress) onProgress(got / SKY_TOTAL_BYTES, got);
      });
    });
  });
  return chain.then(function () {
    if (got !== SKY_TOTAL_BYTES) throw new Error('Sky download incomplete: ' + got + '/' + SKY_TOTAL_BYTES + ' bytes');
    var all = new Uint8Array(got), off = 0;
    chunks.forEach(function (ch) { all.set(ch, off); off += ch.length; });
    return all.buffer;
  });
}

/* Load the HDRI and apply it as scene background + IBL environment.
   Non-blocking: call after initRenderer; the flat sky colour from
   renderer.js stays up until this resolves, and stays permanently
   if anything fails (returns null, never throws). Fog colour and
   exposure are nudged to the sunset palette only on success, so the
   fallback look is untouched. Options:
     rotateToWest (default true) — swing sunset to WNW, see above.
     onProgress(frac, bytes)     — download progress, 0..1. */
export function createSky(scene, renderer, options) {
  options = options || {};
  return fetchSkyBytes(options.onProgress).then(function (buffer) {
    var img = parseRadianceHDR(buffer); /* 4096 x 2048 */

    /* HalfFloat DataTexture (mirrors what RGBELoader would produce:
       linear, flipY true, equirect mapping, no mipmaps). */
    var half = new Uint16Array(img.data.length);
    for (var i = 0; i < img.data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(img.data[i]);
    var tex = new THREE.DataTexture(half, img.width, img.height, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.LinearSRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.flipY = true;
    tex.needsUpdate = true;

    /* PMREM for image-based lighting/reflections (ocean, car paint).
       Works on both WebGPU and WebGL2 backends of WebGPURenderer.
       INTEGRATION CHANGE: options.useEnvironment===false skips the
       PMREM + IBL entirely (background sky still applies) — used on
       the WebGL2-fallback (software-rendered) path, where IBL's
       per-fragment PMREM sampling on every material makes frames
       cost seconds; the WebGPU gaming-PC path keeps full IBL. */
    var envTex = null;
    if (options.useEnvironment !== false) {
      var pmrem = new THREE.PMREMGenerator(renderer);
      var envRT = pmrem.fromEquirectangular(tex);
      pmrem.dispose();
      envTex = envRT.texture;
    }

    scene.background = tex;
    if (envTex) scene.environment = envTex;
    scene.backgroundBlurriness = 0.0;   /* 4K is sharp; raise to 0.05 only if banding */
    if (options.rotateToWest !== false) applyFixedSkyOrientation(scene);
    /* REVISION 11: background/environment intensity, fog and exposure
       are NO LONGER set here — the time cycle + lighting keyframes
       (main.js) own them and re-apply after this resolves, so the
       look can't be stomped when the HDRI finishes loading. */

    return { texture: tex, environment: envTex };
  }).catch(function (err) {
    if (window.console) console.warn('HDRI sky failed, keeping flat sky:', err && err.message);
    return null;
  });
}
